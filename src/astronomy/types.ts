export type StarSystemId = 'solar' | 'trappist1' | 'kepler186' | 'cancri55';

export type PlanetSurfaceType =
  | 'rocky'
  | 'terrestrial'
  | 'ocean'
  | 'desert'
  | 'gas_banded'
  | 'ice_giant'
  | 'lava'
  | 'eyeball'
  | 'ice_world';

export interface MoonData {
  id: string;
  name: string;
  radiusScene: number;
  orbitDistanceScene: number;
  orbitalPeriodDays: number;
  colorHex: string;
  inclinationDeg: number;
}

export interface RingConfig {
  innerScale: number;
  outerScale: number;
  colorA: string;
  colorB: string;
  opacity: number;
}

export interface CelestialBodyData {
  id: string;
  name: string;
  designation: string;
  classification: string;
  semiMajorAxisAU: number;
  eccentricity: number;
  inclinationDeg: number;
  lonAscendingNodeDeg: number;
  argPeriapsisDeg: number;
  meanAnomalyAtEpochDeg: number;
  orbitalPeriodDays: number;
  rotationPeriodHours: number;
  axialTiltDeg: number;
  radiusEarth: number;
  massEarth: number;
  meanTempK: number;
  atmosphereSummary: string;
  discoveryNote: string;
  habitableZoneStatus: 'inside' | 'inner-edge' | 'outer-edge' | 'outside';
  surfaceType: PlanetSurfaceType;
  primaryColor: string;
  secondaryColor: string;
  atmosphereColor: string;
  atmosphereStrength: number;
  sceneRadius: number;
  sceneSemiMajor: number;
  ringConfig?: RingConfig;
  moons?: MoonData[];
}

export interface StarData {
  id: string;
  name: string;
  shortName: string;
  spectralType: string;
  massSolar: number;
  radiusSolar: number;
  luminositySolar: number;
  tempK: number;
  colorHex: string;
  coronaHex: string;
  sceneRadius: number;
  description: string;
}

export interface StarSystemData {
  id: StarSystemId;
  name: string;
  shortLabel: string;
  constellation: string;
  distanceLightYears: number;
  discoveryMethod: string;
  star: StarData;
  habitableZoneScene: {
    innerRadius: number;
    outerRadius: number;
  };
  astrometricMaxRadius: number;
  defaultCameraDistance: number;
  asteroidBelt?: {
    innerScene: number;
    outerScene: number;
    count: number;
  };
  bodies: CelestialBodyData[];
}

export interface OrbitalTelemetrySnapshot {
  bodyId: string;
  x: number;
  y: number;
  z: number;
  distanceAU: number;
  sceneRadius: number;
  velocityKmS: number;
  trueAnomalyDeg: number;
  meanAnomalyDeg: number;
  eccentricAnomalyDeg: number;
  orbitalPhase: number;
  insolationEarth: number;
  perihelionAU: number;
  aphelionAU: number;
}
