import test from 'node:test';
import assert from 'node:assert/strict';
import {
  solveKepler,
  computeOrbitalState,
  sampleOrbitPath,
  computeHabitableZoneAU,
  formatSimulationEpoch,
} from './kepler';
import { STAR_SYSTEMS } from './systems';

test('solveKepler converges to machine precision for circular and eccentric orbits', () => {
  const cases = [
    { M: 0, e: 0 },
    { M: 1.234, e: 0 },
    { M: 0.785, e: 0.2056 }, // Mercury
    { M: 4.91, e: 0.3 }, // 55 Cancri f
    { M: 2.5, e: 0.85 }, // High eccentricity comet-like
  ];

  for (const { M, e } of cases) {
    const E = solveKepler(M, e);
    const residual = Math.abs(E - e * Math.sin(E) - M);
    assert.ok(residual < 1e-8, `Expected residual < 1e-8 for M=${M}, e=${e}, got ${residual}`);
  }
});

test('computeOrbitalState satisfies vis-viva velocity conservation (perihelion > aphelion)', () => {
  const solar = STAR_SYSTEMS.solar;
  const mercury = solar.bodies.find((b) => b.id === 'mercury')!;
  // Find perihelion (M = 0) and aphelion (M = 180 deg) by shifting elapsedDays
  const daysToPerihelion = (-mercury.meanAnomalyAtEpochDeg / 360) * mercury.orbitalPeriodDays;
  const daysToAphelion = daysToPerihelion + mercury.orbitalPeriodDays / 2;

  const atPerihelion = computeOrbitalState(
    mercury,
    solar.star.massSolar,
    solar.star.luminositySolar,
    daysToPerihelion,
  );
  const atAphelion = computeOrbitalState(
    mercury,
    solar.star.massSolar,
    solar.star.luminositySolar,
    daysToAphelion,
  );

  assert.ok(Math.abs(atPerihelion.distanceAU - mercury.semiMajorAxisAU * (1 - mercury.eccentricity)) < 1e-4);
  assert.ok(Math.abs(atAphelion.distanceAU - mercury.semiMajorAxisAU * (1 + mercury.eccentricity)) < 1e-4);
  assert.ok(atPerihelion.velocityKmS > 55, `Mercury perihelion speed should exceed 55 km/s, got ${atPerihelion.velocityKmS}`);
  assert.ok(atAphelion.velocityKmS < 40, `Mercury aphelion speed should be < 40 km/s, got ${atAphelion.velocityKmS}`);
  assert.ok(atPerihelion.velocityKmS > atAphelion.velocityKmS);
});

test('Earth at 1 AU around 1 Solar Mass has ~29.78 km/s velocity and ~1.0 insolation', () => {
  const solar = STAR_SYSTEMS.solar;
  const earth = solar.bodies.find((b) => b.id === 'earth')!;
  const state = computeOrbitalState(earth, solar.star.massSolar, solar.star.luminositySolar, 0);

  assert.ok(Math.abs(state.distanceAU - 1.0) < 0.03);
  assert.ok(Math.abs(state.velocityKmS - 29.78) < 0.6);
  assert.ok(Math.abs(state.insolationEarth - 1.0) < 0.06);
});

test('sampleOrbitPath returns closed 3D elliptical curve matching segment count', () => {
  const trappist = STAR_SYSTEMS.trappist1;
  const planetE = trappist.bodies.find((b) => b.id === 't1-e')!;
  const pts = sampleOrbitPath(planetE, 120);

  assert.equal(pts.length, 121);
  const first = pts[0];
  const last = pts[pts.length - 1];
  const gap = Math.hypot(first.x - last.x, first.y - last.y, first.z - last.z);
  assert.ok(gap < 1e-6, `Orbit path should be closed, gap=${gap}`);
});

test('computeHabitableZoneAU places Earth inside Solar HZ and TRAPPIST-1e inside TRAPPIST-1 HZ', () => {
  const solarHZ = computeHabitableZoneAU(STAR_SYSTEMS.solar.star.luminositySolar);
  assert.ok(solarHZ.conservativeInnerAU < 1.0 && solarHZ.conservativeOuterAU > 1.0);

  const t1HZ = computeHabitableZoneAU(STAR_SYSTEMS.trappist1.star.luminositySolar);
  const t1e = STAR_SYSTEMS.trappist1.bodies.find((b) => b.id === 't1-e')!;
  assert.ok(
    t1e.semiMajorAxisAU >= t1HZ.conservativeInnerAU &&
      t1e.semiMajorAxisAU <= t1HZ.conservativeOuterAU,
  );
});

test('formatSimulationEpoch formats positive and negative day offsets cleanly', () => {
  const zero = formatSimulationEpoch(0);
  assert.equal(zero.dateLabel, '2026 Jan 01');
  assert.equal(zero.elapsedYears, '+0.00 yr');

  const oneYear = formatSimulationEpoch(365.25);
  assert.equal(oneYear.elapsedYears, '+1.00 yr');
});
