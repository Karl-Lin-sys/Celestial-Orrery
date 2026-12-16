import * as THREE from 'three';
import type { CelestialBodyData, PlanetSurfaceType } from '../astronomy/types';

// Deterministic seeded PRNG so planetary surfaces remain identical across reloads
function createRng(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Lightweight 2D periodic value noise for seamless equirectangular planetary maps
function makePeriodicNoise(seedStr: string) {
  const rng = createRng(seedStr);
  const size = 64;
  const grid = new Float32Array(size * size);
  for (let i = 0; i < grid.length; i++) {
    grid[i] = rng();
  }

  const sample = (x: number, y: number, freq: number): number => {
    const fx = ((x * freq) % freq + freq) % freq;
    const fy = ((y * freq) % freq + freq) % freq;
    const x0 = Math.floor(fx) % size;
    const y0 = Math.floor(fy) % size;
    const x1 = (x0 + 1) % freq % size;
    const y1 = (y0 + 1) % freq % size;
    const tx = fx - Math.floor(fx);
    const ty = fy - Math.floor(fy);
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);

    const n00 = grid[y0 * size + x0];
    const n10 = grid[y0 * size + x1];
    const n01 = grid[y1 * size + x0];
    const n11 = grid[y1 * size + x1];

    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  };

  return (u: number, v: number, octaves = 4): number => {
    let total = 0;
    let amp = 0.5;
    let norm = 0;
    let freq = 6;
    for (let o = 0; o < octaves; o++) {
      total += sample(u, v, freq) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return total / norm;
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const c = new THREE.Color(hex);
  return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)];
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

export interface PlanetTextureSet {
  albedoMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  cloudMap: THREE.CanvasTexture | null;
}

export function createPlanetTextureSet(
  body: CelestialBodyData,
  maxAnisotropy: number,
): PlanetTextureSet {
  const width = 512;
  const height = 256;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = width;
  albedoCanvas.height = height;
  const albedoCtx = albedoCanvas.getContext('2d')!;
  const albedoImg = albedoCtx.createImageData(width, height);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = width;
  bumpCanvas.height = height;
  const bumpCtx = bumpCanvas.getContext('2d')!;
  const bumpImg = bumpCtx.createImageData(width, height);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = width;
  roughCanvas.height = height;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(width, height);

  const fbm = makePeriodicNoise(body.id);
  const detailNoise = makePeriodicNoise(`${body.id}-detail`);
  const rng = createRng(`${body.id}-craters`);

  const primary = hexToRgb(body.primaryColor);
  const secondary = hexToRgb(body.secondaryColor);
  const iceCap: [number, number, number] = [235, 244, 255];
  const deepOcean: [number, number, number] = [14, 48, 108];
  const magmaGlow: [number, number, number] = [255, 138, 30];

  const surface: PlanetSurfaceType = body.surfaceType;

  // Pre-seed craters for rocky bodies
  const craters: Array<{ u: number; v: number; r: number }> = [];
  if (surface === 'rocky' || surface === 'desert') {
    const craterCount = surface === 'rocky' ? 28 : 14;
    for (let i = 0; i < craterCount; i++) {
      craters.push({
        u: rng(),
        v: 0.15 + rng() * 0.7,
        r: 0.02 + rng() * 0.055,
      });
    }
  }

  for (let y = 0; y < height; y++) {
    const v = y / height;
    const lat = Math.abs(v - 0.5) * 2; // 0 at equator, 1 at poles
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const idx = (y * width + x) * 4;

      const n1 = fbm(u, v, 4);
      const n2 = detailNoise(u * 2.1, v * 2.1, 3);

      let rgb: [number, number, number] = primary;
      let bumpVal = n1 * 0.65 + n2 * 0.35;
      let roughVal = 0.78;

      if (surface === 'terrestrial') {
        const landThreshold = 0.52;
        if (n1 < landThreshold) {
          const depthT = n1 / landThreshold;
          rgb = mixRgb(deepOcean, primary, depthT * 0.85);
          roughVal = 0.24; // specular ocean sheen
          bumpVal = 0.18;
        } else {
          const elev = (n1 - landThreshold) / (1 - landThreshold);
          rgb = mixRgb(secondary, [168, 148, 112], Math.min(1, elev * 1.4));
          roughVal = 0.84;
          bumpVal = 0.45 + elev * 0.55;
        }
        // Smooth polar ice cap blend (no stepped pixel edges)
        const iceEdge = 0.83 - n2 * 0.09;
        if (lat > iceEdge) {
          const iceT = Math.min(1, (lat - iceEdge) / 0.07);
          const smoothIce = iceT * iceT * (3 - 2 * iceT);
          rgb = mixRgb(rgb, iceCap, smoothIce);
          roughVal = roughVal + (0.45 - roughVal) * smoothIce;
          bumpVal = bumpVal + (0.72 - bumpVal) * smoothIce;
        }
      } else if (surface === 'ocean') {
        if (lat > 0.8 - n1 * 0.1) {
          rgb = iceCap;
          roughVal = 0.35;
        } else {
          rgb = mixRgb(deepOcean, primary, n1 * 0.8 + n2 * 0.2);
          roughVal = 0.2;
        }
        bumpVal = 0.2 + n2 * 0.2;
      } else if (surface === 'eyeball') {
        // Tidally locked world: substellar ocean facing u=0.5, frozen nightside
        const distFromSubstellar = Math.hypot((u - 0.5) * 1.6, v - 0.5);
        if (distFromSubstellar < 0.32 + (n1 - 0.5) * 0.14) {
          rgb = mixRgb([12, 74, 110], primary, n2);
          roughVal = 0.22;
          bumpVal = 0.2;
        } else if (distFromSubstellar < 0.48 + (n1 - 0.5) * 0.12) {
          rgb = mixRgb(secondary, primary, n1);
          roughVal = 0.82;
          bumpVal = 0.65;
        } else {
          rgb = mixRgb([195, 218, 240], iceCap, n2);
          roughVal = 0.48;
          bumpVal = 0.45;
        }
      } else if (surface === 'gas_banded' || surface === 'ice_giant') {
        const bandFreq = surface === 'gas_banded' ? 14 : 7;
        const turbulence = (n1 - 0.5) * 0.24 + (n2 - 0.5) * 0.08;
        const bandPhase = Math.sin((v + turbulence) * Math.PI * bandFreq) * 0.5 + 0.5;
        rgb = mixRgb(secondary, primary, bandPhase);
        // Great Red Spot on Jupiter only
        if (body.id === 'jupiter' && Math.hypot((u - 0.38) * 1.8, (v - 0.62) * 3.8) < 0.14) {
          rgb = mixRgb(rgb, [214, 98, 62], 0.68);
        }
        roughVal = surface === 'ice_giant' ? 0.48 : 0.62;
        bumpVal = 0.35 + bandPhase * 0.2;
      } else if (surface === 'lava') {
        const crack = Math.abs(n1 - 0.5) * 2;
        if (crack < 0.17) {
          const glowT = 1 - crack / 0.17;
          rgb = mixRgb(secondary, magmaGlow, glowT);
          roughVal = 0.32;
          bumpVal = 0.15;
        } else {
          rgb = mixRgb([28, 25, 23], primary, n2);
          roughVal = 0.9;
          bumpVal = 0.55 + n2 * 0.45;
        }
      } else if (surface === 'ice_world') {
        const ridge = Math.abs(n2 - 0.5) * 2;
        rgb = mixRgb(secondary, primary, ridge * 0.7 + n1 * 0.3);
        roughVal = 0.36;
        bumpVal = 0.35 + ridge * 0.55;
      } else {
        // rocky or desert
        let craterFactor = 0;
        for (const c of craters) {
          const du = Math.min(Math.abs(u - c.u), 1 - Math.abs(u - c.u));
          const d = Math.hypot(du, v - c.v);
          if (d < c.r) {
            const rim = d / c.r;
            craterFactor = rim > 0.78 ? 0.35 : -0.35 * (1 - rim);
            break;
          }
        }
        const shade = Math.max(0, Math.min(1, n1 * 0.7 + n2 * 0.3 + craterFactor));
        rgb = mixRgb(secondary, primary, shade);
        if (body.id === 'mars' && lat > 0.88 - n2 * 0.05) {
          rgb = iceCap;
        }
        roughVal = 0.88;
        bumpVal = Math.max(0, Math.min(1, 0.5 + craterFactor + (n2 - 0.5) * 0.4));
      }

      albedoImg.data[idx] = rgb[0];
      albedoImg.data[idx + 1] = rgb[1];
      albedoImg.data[idx + 2] = rgb[2];
      albedoImg.data[idx + 3] = 255;

      const bByte = Math.round(Math.max(0, Math.min(1, bumpVal)) * 255);
      bumpImg.data[idx] = bByte;
      bumpImg.data[idx + 1] = bByte;
      bumpImg.data[idx + 2] = bByte;
      bumpImg.data[idx + 3] = 255;

      const rByte = Math.round(Math.max(0.1, Math.min(1, roughVal)) * 255);
      roughImg.data[idx] = rByte;
      roughImg.data[idx + 1] = rByte;
      roughImg.data[idx + 2] = rByte;
      roughImg.data[idx + 3] = 255;
    }
  }

  albedoCtx.putImageData(albedoImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  const albedoMap = new THREE.CanvasTexture(albedoCanvas);
  albedoMap.colorSpace = THREE.SRGBColorSpace;
  albedoMap.wrapS = THREE.RepeatWrapping;
  albedoMap.wrapT = THREE.ClampToEdgeWrapping;
  albedoMap.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.anisotropy = maxAnisotropy;

  // Cloud layer for worlds with significant atmospheres
  let cloudMap: THREE.CanvasTexture | null = null;
  if (
    surface === 'terrestrial' ||
    surface === 'ocean' ||
    surface === 'eyeball' ||
    body.id === 'venus' ||
    body.id === 'k186-d'
  ) {
    const cloudCanvas = document.createElement('canvas');
    cloudCanvas.width = width;
    cloudCanvas.height = height;
    const cloudCtx = cloudCanvas.getContext('2d')!;
    const cloudImg = cloudCtx.createImageData(width, height);
    const cloudNoise = makePeriodicNoise(`${body.id}-clouds`);
    const isDenseCloud = body.id === 'venus' || body.id === 'k186-d';

    for (let y = 0; y < height; y++) {
      const v = y / height;
      for (let x = 0; x < width; x++) {
        const u = x / width;
        const idx = (y * width + x) * 4;
        const n = cloudNoise(u + Math.sin(v * Math.PI * 3) * 0.08, v, 4);
        const alpha = isDenseCloud
          ? Math.max(0, Math.min(1, (n - 0.2) * 1.1)) * 0.68
          : Math.max(0, Math.min(1, (n - 0.48) * 2.5)) * 0.85;

        cloudImg.data[idx] = isDenseCloud ? 250 : 244;
        cloudImg.data[idx + 1] = isDenseCloud ? 228 : 248;
        cloudImg.data[idx + 2] = isDenseCloud ? 185 : 255;
        cloudImg.data[idx + 3] = Math.round(alpha * 255);
      }
    }
    cloudCtx.putImageData(cloudImg, 0, 0);
    cloudMap = new THREE.CanvasTexture(cloudCanvas);
    cloudMap.colorSpace = THREE.SRGBColorSpace;
    cloudMap.wrapS = THREE.RepeatWrapping;
    cloudMap.wrapT = THREE.ClampToEdgeWrapping;
    cloudMap.anisotropy = maxAnisotropy;
  }

  return { albedoMap, bumpMap, roughnessMap, cloudMap };
}

export function createPlanetaryRingTexture(
  colorA: string,
  colorB: string,
  seed: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const width = 512;
  const height = 16;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const rng = createRng(`${seed}-ring`);

  const cA = hexToRgb(colorA);
  const cB = hexToRgb(colorB);

  for (let x = 0; x < width; x++) {
    const t = x / (width - 1); // 0 = inner radius, 1 = outer radius
    // Cassini-like division around 0.62 - 0.67 and inner Encke gap around 0.86
    let alpha = Math.sin(t * Math.PI) * 0.92;
    if (t > 0.61 && t < 0.675) alpha *= 0.08;
    if (t > 0.85 && t < 0.875) alpha *= 0.18;
    const fineBand = Math.sin(t * 95) * 0.18 + Math.sin(t * 210) * 0.1 + (rng() - 0.5) * 0.12;
    alpha = Math.max(0, Math.min(1, alpha + fineBand * 0.35));

    const rgb = mixRgb(cA, cB, (Math.sin(t * 36) * 0.5 + 0.5) * 0.75 + t * 0.25);
    ctx.fillStyle = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(3)})`;
    ctx.fillRect(x, 0, 1, height);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createAstrometricDialTexture(
  maxRadiusLabel: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = size * 0.48;

  ctx.clearRect(0, 0, size, size);

  // Subtle concentric calibration circles
  const ringFractions = [0.25, 0.5, 0.75, 0.94, 1.0];
  ringFractions.forEach((f, idx) => {
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * f, 0, Math.PI * 2);
    ctx.strokeStyle =
      idx === ringFractions.length - 1
        ? 'rgba(180, 146, 92, 0.38)'
        : 'rgba(148, 163, 184, 0.13)';
    ctx.lineWidth = idx === ringFractions.length - 1 ? 2.5 : 1.25;
    ctx.stroke();
  });

  // Degree tick marks around outer bezel
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg * Math.PI) / 180;
    const isMajor = deg % 30 === 0;
    const isMid = deg % 15 === 0;
    const r0 = maxR * (isMajor ? 0.91 : isMid ? 0.935 : 0.96);
    const r1 = maxR * 0.99;

    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * r0, cy + Math.sin(rad) * r0);
    ctx.lineTo(cx + Math.cos(rad) * r1, cy + Math.sin(rad) * r1);
    ctx.strokeStyle = isMajor
      ? 'rgba(212, 175, 110, 0.55)'
      : 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = isMajor ? 2.2 : 1.1;
    ctx.stroke();

    if (deg % 45 === 0) {
      ctx.save();
      ctx.translate(cx + Math.cos(rad) * (maxR * 0.865), cy + Math.sin(rad) * (maxR * 0.865));
      ctx.rotate(rad + Math.PI / 2);
      ctx.fillStyle = 'rgba(212, 175, 110, 0.65)';
      ctx.font = '600 17px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${deg}°`, 0, 0);
      ctx.restore();
    }
  }

  // Subtle cross-axis meridians
  for (let a = 0; a < 4; a++) {
    const rad = (a * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * (maxR * 0.14), cy + Math.sin(rad) * (maxR * 0.14));
    ctx.lineTo(cx + Math.cos(rad) * (maxR * 0.9), cy + Math.sin(rad) * (maxR * 0.9));
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.09)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Scale caption at 0 deg
  ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
  ctx.font = '500 15px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(maxRadiusLabel, cx, cy + maxR * 0.78);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createHabitableZoneTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = 8;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0.0, 'rgba(16, 185, 129, 0.0)');
  grad.addColorStop(0.18, 'rgba(16, 185, 129, 0.28)');
  grad.addColorStop(0.5, 'rgba(34, 211, 238, 0.34)');
  grad.addColorStop(0.82, 'rgba(16, 185, 129, 0.28)');
  grad.addColorStop(1.0, 'rgba(16, 185, 129, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, 8);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}
