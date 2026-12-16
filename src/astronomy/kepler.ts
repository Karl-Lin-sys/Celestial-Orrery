import type { CelestialBodyData, OrbitalTelemetrySnapshot } from './types';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const TWO_PI = Math.PI * 2;
const EARTH_ORBITAL_VELOCITY_KMS = 29.7847;

/**
 * Normalize an angle in radians into [0, 2*PI).
 */
export function normalizeRadians(angle: number): number {
  const mod = angle % TWO_PI;
  return mod < 0 ? mod + TWO_PI : mod;
}

/**
 * Solve Kepler's Equation: M = E - e * sin(E) using Newton-Raphson iteration.
 */
export function solveKepler(meanAnomalyRad: number, eccentricity: number): number {
  const M = normalizeRadians(meanAnomalyRad);
  const e = Math.max(0, Math.min(0.98, eccentricity));

  // Initial guess: for high eccentricity start at PI, else M + e*sin(M)
  let E = e > 0.8 ? Math.PI : M + e * Math.sin(M);

  for (let iter = 0; iter < 16; iter++) {
    const f = E - e * Math.sin(E) - M;
    const fPrime = 1 - e * Math.cos(E);
    const delta = f / fPrime;
    E -= delta;
    if (Math.abs(delta) < 1e-10) {
      break;
    }
  }
  return E;
}

/**
 * Transform orbital-plane coordinates (xOrb, zOrb) using 3D Keplerian orientation:
 * Longitude of ascending node (Omega), Inclination (i), Argument of periapsis (omega).
 * Uses Three.js Y-up right-handed convention (ecliptic lies in X-Z plane).
 */
export function orbitalPlaneToThreeJS(
  r: number,
  trueAnomalyRad: number,
  inclinationDeg: number,
  lonAscendingNodeDeg: number,
  argPeriapsisDeg: number,
): { x: number; y: number; z: number } {
  const i = inclinationDeg * DEG_TO_RAD;
  const omega = argPeriapsisDeg * DEG_TO_RAD;
  const Omega = lonAscendingNodeDeg * DEG_TO_RAD;

  const u = omega + trueAnomalyRad;
  const cosO = Math.cos(Omega);
  const sinO = Math.sin(Omega);
  const cosU = Math.cos(u);
  const sinU = Math.sin(u);
  const cosI = Math.cos(i);
  const sinI = Math.sin(i);

  // Standard ecliptic coordinates (X_ecl, Y_ecl, Z_ecl)
  const xEcl = r * (cosO * cosU - sinO * sinU * cosI);
  const yEcl = r * (sinO * cosU + cosO * sinU * cosI);
  const zEcl = r * (sinU * sinI);

  // Map ecliptic (X, Y, Z) -> Three.js (X, Z_up, -Y) so prograde orbits counter-clockwise from +Y view
  return {
    x: xEcl,
    y: zEcl,
    z: -yEcl,
  };
}

/**
 * Compute instantaneous Keplerian telemetry and 3D scene position for a celestial body.
 */
export function computeOrbitalState(
  body: CelestialBodyData,
  starMassSolar: number,
  starLuminositySolar: number,
  elapsedDays: number,
): OrbitalTelemetrySnapshot {
  const period = Math.max(0.01, body.orbitalPeriodDays);
  const M0 = body.meanAnomalyAtEpochDeg * DEG_TO_RAD;
  const meanMotion = TWO_PI / period;
  const M = normalizeRadians(M0 + meanMotion * elapsedDays);

  const E = solveKepler(M, body.eccentricity);
  const e = body.eccentricity;

  // True anomaly nu
  const sinHalfE = Math.sin(E / 2);
  const cosHalfE = Math.cos(E / 2);
  const nu = normalizeRadians(
    2 * Math.atan2(Math.sqrt(1 + e) * sinHalfE, Math.sqrt(1 - e) * cosHalfE),
  );

  // Radial factor (1 - e cos E)
  const radialFactor = 1 - e * Math.cos(E);
  const distanceAU = body.semiMajorAxisAU * radialFactor;
  const sceneRadius = body.sceneSemiMajor * radialFactor;

  const pos = orbitalPlaneToThreeJS(
    sceneRadius,
    nu,
    body.inclinationDeg,
    body.lonAscendingNodeDeg,
    body.argPeriapsisDeg,
  );

  // Vis-viva equation: v = v_earth * sqrt(M_star * (2/r - 1/a))
  const visVivaArg = Math.max(0, starMassSolar * (2 / distanceAU - 1 / body.semiMajorAxisAU));
  const velocityKmS = EARTH_ORBITAL_VELOCITY_KMS * Math.sqrt(visVivaArg);

  const insolationEarth = starLuminositySolar / (distanceAU * distanceAU);
  const perihelionAU = body.semiMajorAxisAU * (1 - e);
  const aphelionAU = body.semiMajorAxisAU * (1 + e);

  return {
    bodyId: body.id,
    x: pos.x,
    y: pos.y,
    z: pos.z,
    distanceAU,
    sceneRadius,
    velocityKmS,
    trueAnomalyDeg: nu * RAD_TO_DEG,
    meanAnomalyDeg: M * RAD_TO_DEG,
    eccentricAnomalyDeg: normalizeRadians(E) * RAD_TO_DEG,
    orbitalPhase: M / TWO_PI,
    insolationEarth,
    perihelionAU,
    aphelionAU,
  };
}

/**
 * Sample closed 3D elliptical orbit coordinates for rendering orbital guide rings.
 */
export function sampleOrbitPath(
  body: CelestialBodyData,
  segments = 160,
): Array<{ x: number; y: number; z: number }> {
  const points: Array<{ x: number; y: number; z: number }> = [];
  const a = body.sceneSemiMajor;
  const e = body.eccentricity;

  for (let s = 0; s <= segments; s++) {
    const nu = (s / segments) * TWO_PI;
    const r = (a * (1 - e * e)) / (1 + e * Math.cos(nu));
    points.push(
      orbitalPlaneToThreeJS(
        r,
        nu,
        body.inclinationDeg,
        body.lonAscendingNodeDeg,
        body.argPeriapsisDeg,
      ),
    );
  }
  return points;
}

/**
 * Kopparapu et al. (2013) first-order habitable zone boundaries in AU from stellar luminosity.
 */
export function computeHabitableZoneAU(luminositySolar: number): {
  optimisticInnerAU: number;
  conservativeInnerAU: number;
  conservativeOuterAU: number;
  optimisticOuterAU: number;
} {
  const L = Math.max(1e-5, luminositySolar);
  return {
    optimisticInnerAU: Math.sqrt(L / 1.776),
    conservativeInnerAU: Math.sqrt(L / 1.107),
    conservativeOuterAU: Math.sqrt(L / 0.356),
    optimisticOuterAU: Math.sqrt(L / 0.32),
  };
}

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

// J2000.0 = 2000-01-01 12:00 UTC; anchor baseline to 2026-01-01 (+9497 days from J2000)
const BASE_UNIX_MS = Date.UTC(2026, 0, 1, 0, 0, 0);
const BASE_JD = 2461041.5;

export function formatSimulationEpoch(elapsedDays: number): {
  dateLabel: string;
  julianDay: string;
  elapsedYears: string;
} {
  const ms = BASE_UNIX_MS + elapsedDays * 86400000;
  const d = new Date(ms);
  const year = d.getUTCFullYear();
  const month = MONTH_NAMES[d.getUTCMonth()] ?? 'Jan';
  const day = String(d.getUTCDate()).padStart(2, '0');
  const jd = (BASE_JD + elapsedDays).toFixed(1);
  const years = (elapsedDays / 365.25).toFixed(2);
  const sign = elapsedDays >= 0 ? '+' : '';

  return {
    dateLabel: `${year} ${month} ${day}`,
    julianDay: `JD ${jd}`,
    elapsedYears: `${sign}${years} yr`,
  };
}
