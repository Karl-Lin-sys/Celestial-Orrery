import * as THREE from 'three';
import type { CelestialBodyData, StarData, StarSystemData } from '../astronomy/types';
import { sampleOrbitPath } from '../astronomy/kepler';
import {
  createAstrometricDialTexture,
  createHabitableZoneTexture,
  createPlanetaryRingTexture,
  createPlanetTextureSet,
} from './proceduralTextures';

export interface MoonAssembly {
  id: string;
  pivot: THREE.Group;
  mesh: THREE.Mesh;
  orbitalPeriodDays: number;
  orbitDistance: number;
}

export interface PlanetAssembly {
  body: CelestialBodyData;
  rootGroup: THREE.Group;
  tiltGroup: THREE.Group;
  surfaceMesh: THREE.Mesh;
  cloudMesh: THREE.Mesh | null;
  reticleMesh: THREE.Mesh;
  hitProxy: THREE.Mesh;
  orbitLine: THREE.Line;
  moons: MoonAssembly[];
}

export interface StarAssembly {
  group: THREE.Group;
  photosphereMat: THREE.ShaderMaterial;
  coronaMat: THREE.ShaderMaterial;
  cradleGroup: THREE.Group;
  hitProxy: THREE.Mesh;
}

export interface BuiltSystemScene {
  root: THREE.Group;
  star: StarAssembly;
  planets: PlanetAssembly[];
  orbitLinesGroup: THREE.Group;
  habitableZoneMesh: THREE.Mesh;
  astrometricGroup: THREE.Group;
  asteroidBelt: THREE.InstancedMesh | null;
  clickableMeshes: THREE.Object3D[];
  dispose: () => void;
}

// Remap RingGeometry UVs so u=0 is inner radius and u=1 is outer radius for radial ring textures
function applyRadialRingUVs(geometry: THREE.RingGeometry, innerR: number, outerR: number) {
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  const v3 = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v3.fromBufferAttribute(pos, i);
    const r = v3.length();
    const t = THREE.MathUtils.clamp((r - innerR) / Math.max(0.0001, outerR - innerR), 0, 1);
    uv.setXY(i, t, 0.5);
  }
  uv.needsUpdate = true;
}

export function createStarAssembly(starData: StarData): StarAssembly {
  const group = new THREE.Group();
  group.name = `star-${starData.id}`;
  const r = starData.sceneRadius;

  const coreColor = new THREE.Color(starData.colorHex);
  const coronaColor = new THREE.Color(starData.coronaHex);

  // 1. Animated plasma granulation photosphere shader
  const photosphereGeo = new THREE.SphereGeometry(r, 48, 48);
  const photosphereMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCoreColor: { value: coreColor },
      uCoronaColor: { value: coronaColor },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vObjPos;
      varying vec3 vWorldPos;
      void main() {
        vObjPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uCoreColor;
      uniform vec3 uCoronaColor;
      varying vec3 vNormal;
      varying vec3 vObjPos;
      varying vec3 vWorldPos;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise3(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }

      void main() {
        vec3 p = vObjPos * 5.2 + vec3(uTime * 0.14, -uTime * 0.09, uTime * 0.11);
        float n = noise3(p) * 0.58 + noise3(p * 2.2) * 0.28 + noise3(p * 4.5) * 0.14;
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndotv = max(0.0, dot(normalize(vWorldPos), viewDir));
        float limb = pow(ndotv, 0.45);
        vec3 hotWhite = mix(uCoreColor, vec3(1.0, 0.98, 0.9), 0.55);
        vec3 surface = mix(uCoronaColor * 0.85, hotWhite, smoothstep(0.28, 0.78, n));
        surface = mix(uCoronaColor * 0.95, surface, limb);
        gl_FragColor = vec4(surface * 1.35, 1.0);
      }
    `,
  });
  const photosphereMesh = new THREE.Mesh(photosphereGeo, photosphereMat);
  group.add(photosphereMesh);

  // 2. Chromosphere & outer coronal soft feathering shell (BackSide fades smoothly to 0 at edge)
  const coronaGeo = new THREE.SphereGeometry(r * 1.38, 36, 36);
  const coronaMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: coronaColor },
      uCore: { value: coreColor },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform vec3 uCore;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float centerFactor = max(0.0, dot(-viewDir, normalize(vNormal)));
        float glow = pow(centerFactor, 3.4) * 0.78;
        vec3 col = mix(uColor, uCore, centerFactor * 0.5);
        gl_FragColor = vec4(col, glow);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
  });
  const coronaMesh = new THREE.Mesh(coronaGeo, coronaMat);
  group.add(coronaMesh);

  // 3. Magnetic prominence loops (3 TubeGeometry solar flare arcs)
  const flareMat = new THREE.MeshBasicMaterial({
    color: starData.colorHex,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (let i = 0; i < 3; i++) {
    const phi = (i * Math.PI * 2) / 3 + 0.4;
    const lat = (i - 1) * 0.35;
    const p0 = new THREE.Vector3(
      Math.cos(phi - 0.16) * Math.cos(lat) * r * 0.96,
      Math.sin(lat - 0.08) * r * 0.96,
      Math.sin(phi - 0.16) * Math.cos(lat) * r * 0.96,
    );
    const pMid = new THREE.Vector3(
      Math.cos(phi) * Math.cos(lat) * r * 1.18,
      Math.sin(lat + 0.04) * r * 1.18,
      Math.sin(phi) * Math.cos(lat) * r * 1.18,
    );
    const p1 = new THREE.Vector3(
      Math.cos(phi + 0.16) * Math.cos(lat) * r * 0.96,
      Math.sin(lat + 0.09) * r * 0.96,
      Math.sin(phi + 0.16) * Math.cos(lat) * r * 0.96,
    );
    const curve = new THREE.QuadraticBezierCurve3(p0, pMid, p1);
    const tubeGeo = new THREE.TubeGeometry(curve, 18, r * 0.022, 6, false);
    const flareMesh = new THREE.Mesh(tubeGeo, flareMat);
    group.add(flareMesh);
  }

  // 4. Precision Brass & Blued-Steel Orrery Gimbal Cradle around star base
  const cradleGroup = new THREE.Group();
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc9a25e,
    metalness: 0.9,
    roughness: 0.22,
  });
  const bluedSteelMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.78,
    roughness: 0.52,
  });

  const meridianRingGeo = new THREE.TorusGeometry(r * 1.38, r * 0.024, 12, 64);
  const meridianRing = new THREE.Mesh(meridianRingGeo, brassMat);
  meridianRing.rotation.x = Math.PI / 2;
  cradleGroup.add(meridianRing);

  const collarGeo = new THREE.TorusGeometry(r * 1.46, r * 0.014, 10, 64);
  const collarRing = new THREE.Mesh(collarGeo, bluedSteelMat);
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.y = -r * 0.18;
  cradleGroup.add(collarRing);

  // 4 cardinal vernier lugs connecting the two gimbal rings
  const lugGeo = new THREE.CylinderGeometry(r * 0.032, r * 0.04, r * 0.24, 10);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const lug = new THREE.Mesh(lugGeo, brassMat);
    lug.position.set(Math.cos(a) * r * 1.42, -r * 0.09, Math.sin(a) * r * 1.42);
    cradleGroup.add(lug);
  }

  group.add(cradleGroup);

  // 5. Invisible raycast hit proxy (layer 1)
  const hitProxy = new THREE.Mesh(
    new THREE.SphereGeometry(r * 1.35, 16, 16),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitProxy.layers.set(1);
  hitProxy.userData.bodyId = starData.id;
  group.add(hitProxy);

  return { group, photosphereMat, coronaMat, cradleGroup, hitProxy };
}

function createFresnelAtmosphere(colorHex: string, strength: number, radius: number): THREE.Mesh {
  const geo = new THREE.SphereGeometry(radius, 32, 32);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uStrength: { value: strength },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uStrength;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float rim = 1.0 - max(0.0, dot(viewDir, normalize(vNormal)));
        float alpha = pow(rim, 3.0) * uStrength;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  return new THREE.Mesh(geo, mat);
}

export function createPlanetAssembly(
  body: CelestialBodyData,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): PlanetAssembly {
  const rootGroup = new THREE.Group();
  rootGroup.name = `planet-${body.id}`;

  const tiltGroup = new THREE.Group();
  tiltGroup.rotation.z = THREE.MathUtils.degToRad(body.axialTiltDeg);
  rootGroup.add(tiltGroup);

  const texSet = createPlanetTextureSet(body, maxAnisotropy);
  const r = body.sceneRadius;

  // 1. Primary planetary globe with procedural PBR maps
  const isLava = body.surfaceType === 'lava';
  const surfaceGeo = new THREE.SphereGeometry(r, 36, 32);
  const surfaceMat = new THREE.MeshStandardMaterial({
    map: texSet.albedoMap,
    bumpMap: texSet.bumpMap,
    bumpScale: body.surfaceType === 'gas_banded' || body.surfaceType === 'ice_giant' ? 0.012 : 0.045,
    roughnessMap: texSet.roughnessMap,
    roughness: 1.0,
    metalness: body.surfaceType === 'terrestrial' || body.surfaceType === 'ocean' ? 0.14 : 0.04,
    emissive: isLava ? new THREE.Color('#ff5500') : new THREE.Color('#000000'),
    emissiveMap: isLava ? texSet.albedoMap : null,
    emissiveIntensity: isLava ? 0.72 : 0,
  });
  const surfaceMesh = new THREE.Mesh(surfaceGeo, surfaceMat);
  surfaceMesh.castShadow = !isSoftwareGl;
  surfaceMesh.receiveShadow = !isSoftwareGl;
  tiltGroup.add(surfaceMesh);

  // 2. Cloud layer (if atmospheric clouds generated)
  let cloudMesh: THREE.Mesh | null = null;
  if (texSet.cloudMap) {
    const cloudGeo = new THREE.SphereGeometry(r * 1.022, 32, 24);
    const cloudMat = new THREE.MeshStandardMaterial({
      map: texSet.cloudMap,
      transparent: true,
      depthWrite: false,
      roughness: 0.9,
      metalness: 0.0,
    });
    cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
    cloudMesh.renderOrder = 2;
    tiltGroup.add(cloudMesh);
  }

  // 3. Fresnel atmospheric limb scattering halo
  const atmoMesh = createFresnelAtmosphere(
    body.atmosphereColor,
    body.atmosphereStrength,
    r * 1.068,
  );
  atmoMesh.renderOrder = 3;
  tiltGroup.add(atmoMesh);

  // 4. Sleek brass polar axial spindle pins (mechanical Orrery signature detail)
  const spindleGeo = new THREE.CylinderGeometry(r * 0.013, r * 0.013, r * 2.24, 8);
  const spindleMat = new THREE.MeshStandardMaterial({
    color: 0xd4af6a,
    metalness: 0.92,
    roughness: 0.24,
  });
  const spindleMesh = new THREE.Mesh(spindleGeo, spindleMat);
  tiltGroup.add(spindleMesh);

  // 5. Optional Planetary Ring System (Saturn, Uranus, 55 Cancri f)
  if (body.ringConfig) {
    const innerR = r * body.ringConfig.innerScale;
    const outerR = r * body.ringConfig.outerScale;
    const ringGeo = new THREE.RingGeometry(innerR, outerR, 72, 2);
    applyRadialRingUVs(ringGeo, innerR, outerR);
    const ringTex = createPlanetaryRingTexture(
      body.ringConfig.colorA,
      body.ringConfig.colorB,
      body.id,
      maxAnisotropy,
    );
    const ringMat = new THREE.MeshStandardMaterial({
      map: ringTex,
      transparent: true,
      opacity: body.ringConfig.opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
      roughness: 0.72,
      metalness: 0.08,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.rotation.x = Math.PI / 2;
    ringMesh.renderOrder = 4;
    tiltGroup.add(ringMesh);
  }

  // 6. Focus/Hover Reticle Ring around planet
  const reticleInner = r * (body.ringConfig ? body.ringConfig.outerScale + 0.16 : 1.48);
  const reticleOuter = reticleInner + Math.max(0.06, r * 0.07);
  const reticleGeo = new THREE.RingGeometry(reticleInner, reticleOuter, 48);
  const reticleMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const reticleMesh = new THREE.Mesh(reticleGeo, reticleMat);
  reticleMesh.rotation.x = Math.PI / 2;
  rootGroup.add(reticleMesh);

  // 7. Moons (with mini orbit paths)
  const moons: MoonAssembly[] = [];
  if (body.moons) {
    for (const moonData of body.moons) {
      const moonOrbitGroup = new THREE.Group();
      moonOrbitGroup.rotation.z = THREE.MathUtils.degToRad(moonData.inclinationDeg);

      const moonPivot = new THREE.Group();
      moonOrbitGroup.add(moonPivot);

      const mGeo = new THREE.SphereGeometry(moonData.radiusScene, 18, 16);
      const mMat = new THREE.MeshStandardMaterial({
        color: moonData.colorHex,
        roughness: 0.85,
        metalness: 0.05,
      });
      const mMesh = new THREE.Mesh(mGeo, mMat);
      mMesh.position.set(moonData.orbitDistanceScene, 0, 0);
      moonPivot.add(mMesh);

      // Subtle lunar orbit ring
      const moonPathPts: THREE.Vector3[] = [];
      for (let s = 0; s <= 48; s++) {
        const a = (s / 48) * Math.PI * 2;
        moonPathPts.push(
          new THREE.Vector3(
            Math.cos(a) * moonData.orbitDistanceScene,
            0,
            Math.sin(a) * moonData.orbitDistanceScene,
          ),
        );
      }
      const moonPathGeo = new THREE.BufferGeometry().setFromPoints(moonPathPts);
      const moonPathMat = new THREE.LineBasicMaterial({
        color: 0x64748b,
        transparent: true,
        opacity: 0.28,
      });
      const moonPathLine = new THREE.LineLoop(moonPathGeo, moonPathMat);
      moonOrbitGroup.add(moonPathLine);

      rootGroup.add(moonOrbitGroup);
      moons.push({
        id: moonData.id,
        pivot: moonPivot,
        mesh: mMesh,
        orbitalPeriodDays: moonData.orbitalPeriodDays,
        orbitDistance: moonData.orbitDistanceScene,
      });
    }
  }

  // 8. Invisible raycast hit proxy (layer 1) sized comfortably for effortless clicking
  const hitRadius = Math.max(r * 1.75, 1.35);
  const hitProxy = new THREE.Mesh(
    new THREE.SphereGeometry(hitRadius, 12, 12),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitProxy.layers.set(1);
  hitProxy.userData.bodyId = body.id;
  rootGroup.add(hitProxy);

  // 9. Elliptical Orbit Line
  const sampled = sampleOrbitPath(body, 180);
  const orbitPts = sampled.map((p) => new THREE.Vector3(p.x, p.y, p.z));
  const orbitGeo = new THREE.BufferGeometry().setFromPoints(orbitPts);
  const orbitColor =
    body.habitableZoneStatus === 'inside'
      ? '#34D399'
      : body.habitableZoneStatus === 'inner-edge' || body.habitableZoneStatus === 'outer-edge'
        ? '#38BDF8'
        : '#64748B';
  const orbitMat = new THREE.LineBasicMaterial({
    color: orbitColor,
    transparent: true,
    opacity: 0.42,
  });
  const orbitLine = new THREE.Line(orbitGeo, orbitMat);
  orbitLine.userData.baseColor = orbitColor;

  return {
    body,
    rootGroup,
    tiltGroup,
    surfaceMesh,
    cloudMesh,
    reticleMesh,
    hitProxy,
    orbitLine,
    moons,
  };
}

export function buildSystemScene(
  system: StarSystemData,
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): BuiltSystemScene {
  const root = new THREE.Group();
  root.name = `system-${system.id}`;

  const star = createStarAssembly(system.star);
  root.add(star.group);

  const orbitLinesGroup = new THREE.Group();
  root.add(orbitLinesGroup);

  const clickableMeshes: THREE.Object3D[] = [star.hitProxy];
  const planets: PlanetAssembly[] = [];

  for (const body of system.bodies) {
    const assembly = createPlanetAssembly(body, maxAnisotropy, isSoftwareGl);
    root.add(assembly.rootGroup);
    orbitLinesGroup.add(assembly.orbitLine);
    clickableMeshes.push(assembly.hitProxy);
    planets.push(assembly);
  }

  // Habitable zone band
  const hzGeo = new THREE.RingGeometry(
    system.habitableZoneScene.innerRadius,
    system.habitableZoneScene.outerRadius,
    96,
    2,
  );
  applyRadialRingUVs(
    hzGeo,
    system.habitableZoneScene.innerRadius,
    system.habitableZoneScene.outerRadius,
  );
  const hzTex = createHabitableZoneTexture(maxAnisotropy);
  const hzMat = new THREE.MeshBasicMaterial({
    map: hzTex,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const habitableZoneMesh = new THREE.Mesh(hzGeo, hzMat);
  habitableZoneMesh.rotation.x = Math.PI / 2;
  habitableZoneMesh.position.y = -0.06;
  habitableZoneMesh.renderOrder = 1;
  root.add(habitableZoneMesh);

  // Astrometric Ecliptic Dial Plane + Brass Outer Bezel Ring
  const astrometricGroup = new THREE.Group();
  const maxR = system.astrometricMaxRadius;
  const maxAu = system.bodies[system.bodies.length - 1]?.semiMajorAxisAU ?? 1;
  const dialTex = createAstrometricDialTexture(
    `ECLIPTIC SCALE · OUTER ${maxAu.toFixed(2)} AU`,
    maxAnisotropy,
  );
  const dialGeo = new THREE.PlaneGeometry(maxR * 2.08, maxR * 2.08);
  const dialMat = new THREE.MeshBasicMaterial({
    map: dialTex,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const dialMesh = new THREE.Mesh(dialGeo, dialMat);
  dialMesh.rotation.x = -Math.PI / 2;
  dialMesh.position.y = -0.25;
  astrometricGroup.add(dialMesh);

  // Outer machined brass astrolabe bezel ring around ecliptic perimeter
  const outerBezelGeo = new THREE.TorusGeometry(maxR * 1.04, 0.14, 12, 128);
  const outerBezelMat = new THREE.MeshStandardMaterial({
    color: 0xb68d4c,
    metalness: 0.88,
    roughness: 0.28,
  });
  const outerBezel = new THREE.Mesh(outerBezelGeo, outerBezelMat);
  outerBezel.rotation.x = Math.PI / 2;
  outerBezel.position.y = -0.25;
  astrometricGroup.add(outerBezel);
  root.add(astrometricGroup);

  // Optional Main Asteroid Belt (InstancedMesh with per-instance tint + scale)
  let asteroidBelt: THREE.InstancedMesh | null = null;
  if (system.asteroidBelt) {
    const { innerScene, outerScene, count } = system.asteroidBelt;
    const rockGeo = new THREE.DodecahedronGeometry(0.11, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0.05,
    });
    asteroidBelt = new THREE.InstancedMesh(rockGeo, rockMat, count);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const t = i / count;
      const angle = t * Math.PI * 2 + Math.sin(i * 13.7) * 0.2;
      const radial =
        innerScene + ((Math.sin(i * 78.233) * 43758.5453) % 1 + 1) % 1 * (outerScene - innerScene);
      const yOffset = (Math.sin(i * 41.1) * 0.5 + Math.cos(i * 17.3) * 0.5) * 1.1;

      dummy.position.set(Math.cos(angle) * radial, yOffset, Math.sin(angle) * radial);
      dummy.rotation.set(i * 0.7, i * 1.3, i * 0.4);
      const s = 0.55 + ((i * 29) % 10) * 0.09;
      dummy.scale.set(s * 1.2, s * 0.8, s);
      dummy.updateMatrix();
      asteroidBelt.setMatrixAt(i, dummy.matrix);

      const shade = 0.16 + ((i * 17) % 10) * 0.022;
      color.setRGB(shade * 1.08, shade * 0.98, shade * 0.88);
      asteroidBelt.setColorAt(i, color);
    }
    asteroidBelt.instanceMatrix.needsUpdate = true;
    if (asteroidBelt.instanceColor) asteroidBelt.instanceColor.needsUpdate = true;
    asteroidBelt.computeBoundingSphere();
    root.add(asteroidBelt);
  }

  const dispose = () => {
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.Line).isLine) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (!mat) continue;
          const std = mat as THREE.MeshStandardMaterial;
          std.map?.dispose();
          std.bumpMap?.dispose();
          std.roughnessMap?.dispose();
          std.emissiveMap?.dispose();
          mat.dispose();
        }
      }
    });
  };

  return {
    root,
    star,
    planets,
    orbitLinesGroup,
    habitableZoneMesh,
    astrometricGroup,
    asteroidBelt,
    clickableMeshes,
    dispose,
  };
}

export function createStarfield(count = 1600): {
  mesh: THREE.InstancedMesh;
  dispose: () => void;
} {
  const geo = new THREE.OctahedronGeometry(0.32, 0);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  // Spectral palette: blue-white O/B, crisp white A/F, warm gold G/K, soft red M
  const spectralPalette = [
    new THREE.Color('#9BB8FF'),
    new THREE.Color('#CAD8FF'),
    new THREE.Color('#F8FAFC'),
    new THREE.Color('#FFF4D6'),
    new THREE.Color('#FFD2A1'),
    new THREE.Color('#FFAD70'),
  ];

  for (let i = 0; i < count; i++) {
    // True uniform Fibonacci sphere (linear u decoupled from golden-angle phi)
    const u = ((i + 0.5) / count) * 2 - 1;
    const phi = i * 2.399963229728653;
    const r = 240 + (i % 19) * 14;
    const sqrtOneMinusU2 = Math.sqrt(Math.max(0, 1 - u * u));

    dummy.position.set(
      r * sqrtOneMinusU2 * Math.cos(phi),
      r * u,
      r * sqrtOneMinusU2 * Math.sin(phi),
    );
    const scale = 0.45 + ((i * 37) % 100) / 85;
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);

    const baseCol = spectralPalette[i % spectralPalette.length];
    const brightness = 0.45 + ((i * 53) % 55) / 100;
    col.copy(baseCol).multiplyScalar(brightness);
    mesh.setColorAt(i, col);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();

  return {
    mesh,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
