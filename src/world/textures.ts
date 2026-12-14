import * as THREE from 'three';

export interface ProceduralTextures {
  terrainDetail: THREE.CanvasTexture;
  terrainNormal: THREE.DataTexture;
  terrainRoughness: THREE.DataTexture;
  grassBlade: THREE.CanvasTexture;
  grassBladeNormal: THREE.DataTexture;
  grassBladeRoughness: THREE.DataTexture;
  pineNeedles: THREE.CanvasTexture;
  pineNeedlesNormal: THREE.DataTexture;
  bark: THREE.CanvasTexture;
  barkNormal: THREE.DataTexture;
  barkRoughness: THREE.DataTexture;
  rock: THREE.CanvasTexture;
  rockNormal: THREE.DataTexture;
  rockRoughness: THREE.DataTexture;
  runeStone: THREE.CanvasTexture;
  runeStoneNormal: THREE.DataTexture;
  runeStoneRoughness: THREE.DataTexture;
  dragonScale: THREE.CanvasTexture;
  dragonScaleNormal: THREE.DataTexture;
  dragonScaleRoughness: THREE.DataTexture;
  dragonWing: THREE.CanvasTexture;
  dragonWingNormal: THREE.DataTexture;
  dragonWingRoughness: THREE.DataTexture;
  dragonBelly: THREE.CanvasTexture;
  dragonBellyNormal: THREE.DataTexture;
  dragonBellyRoughness: THREE.DataTexture;
  dragonHorn: THREE.CanvasTexture;
  dragonHornNormal: THREE.DataTexture;
  wildlifeDetail: THREE.CanvasTexture;
  wildlifeNormal: THREE.DataTexture;
  moonRegolith: THREE.CanvasTexture;
  moonRegolithNormal: THREE.DataTexture;
  contactShadow: THREE.CanvasTexture;
  softParticle: THREE.CanvasTexture;
  dispose: () => void;
}

const RES = 1024;

function hashCell(x: number, y: number, seed = 17): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/**
 * Tileable periodic value noise on a [0, period) integer lattice.
 */
function tileNoise(u: number, v: number, period: number, seed: number): number {
  const px = ((u * period) % period + period) % period;
  const py = ((v * period) % period + period) % period;
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const fx = px - x0;
  const fy = py - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const a = hashCell(x0, y0, seed);
  const b = hashCell(x1, y0, seed);
  const c = hashCell(x0, y1, seed);
  const d = hashCell(x1, y1, seed);

  const top = a + (b - a) * sx;
  const bot = c + (d - c) * sx;
  return top + (bot - top) * sy;
}

/**
 * Multi-octave tileable FBM in [0, 1].
 */
function tileFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += amp * tileNoise(u, v, p, seed + i * 97);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function configureColorTexture(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1,
  clamp = false,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function buildNormalMapFromHeight(
  height: Float32Array,
  size: number,
  strength: number,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1,
  clamp = false,
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const mask = size - 1;
  const isPow2 = (size & mask) === 0;
  const wrap = (c: number) => (isPow2 ? c & mask : ((c % size) + size) % size);

  for (let y = 0; y < size; y++) {
    const ym = wrap(y - 1) * size;
    const y0 = y * size;
    const yp = wrap(y + 1) * size;
    for (let x = 0; x < size; x++) {
      const xm = wrap(x - 1);
      const xp = wrap(x + 1);

      const tl = height[ym + xm];
      const t = height[ym + x];
      const tr = height[ym + xp];
      const l = height[y0 + xm];
      const r = height[y0 + xp];
      const bl = height[yp + xm];
      const b = height[yp + x];
      const br = height[yp + xp];

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;

      let nx = -dX;
      let ny = -dY;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y0 + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function buildGrayscaleDataTex(
  bytes: Uint8Array,
  size: number,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1,
  clamp = false,
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = bytes[i];
    const idx = i * 4;
    data[idx] = v;
    data[idx + 1] = v;
    data[idx + 2] = v;
    data[idx + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D, ImageData] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx, ctx.createImageData(size, size)];
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextures {
  const size = RES;
  const invSize = 1 / size;

  // Reusable scratch buffers for 1024x1024 generation to keep memory footprint lean
  const heightBuf = new Float32Array(size * size);
  const roughBuf = new Uint8Array(size * size);

  // ---------------------------------------------------------------------------
  // 1. 1024x1024 Multi-Scale Terrain Soil, Pebbles & Mineral Micro-Relief
  // ---------------------------------------------------------------------------
  const [terrainCanvas, tCtx, tImg] = makeCanvas(size);
  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const macro = tileFbm(u, v, 8, 4, 101);
      const mid = tileFbm(u + 0.13, v - 0.07, 32, 3, 211);
      const pebble = tileNoise(u, v, 128, 307);
      const grit = hashCell(x, y, 409);

      const ridge = 1.0 - Math.abs(mid * 2 - 1);
      const pebbleBump = pebble > 0.72 ? (pebble - 0.72) * 1.65 : 0;
      const h = macro * 0.45 + ridge * 0.28 + pebbleBump * 0.22 + grit * 0.05;
      heightBuf[y * size + x] = h;

      // Quartz flecks smoother, soil pits rougher
      roughBuf[y * size + x] = Math.round(Math.max(95, Math.min(246, 232 - pebbleBump * 165 - ridge * 40)));

      const cBase = 192 + (h - 0.5) * 86 + (pebbleBump > 0.12 ? 18 : 0);
      const idx = (y * size + x) * 4;
      tImg.data[idx] = Math.min(255, Math.max(138, Math.round(cBase + 3)));
      tImg.data[idx + 1] = Math.min(255, Math.max(138, Math.round(cBase + 2)));
      tImg.data[idx + 2] = Math.min(255, Math.max(132, Math.round(cBase - 3)));
      tImg.data[idx + 3] = 255;
    }
  }
  tCtx.putImageData(tImg, 0, 0);
  const terrainDetail = configureColorTexture(terrainCanvas, maxAnisotropy, 18, 18);
  const terrainNormal = buildNormalMapFromHeight(heightBuf, size, 3.6, maxAnisotropy, 18, 18);
  const terrainRoughness = buildGrayscaleDataTex(roughBuf, size, maxAnisotropy, 18, 18);

  // ---------------------------------------------------------------------------
  // 2. 1024x1024 Ultra-Detailed Botanical Grass Blade + Midrib Vein + Dew Drops
  // ---------------------------------------------------------------------------
  const [grassCanvas, gCtx, gImg] = makeCanvas(size);
  for (let y = 0; y < size; y++) {
    // v = 0 at top tip, v = 1 at root base
    const v = y * invSize;
    const hFromBase = 1 - v;
    const taper = Math.max(0.02, Math.pow(Math.max(0, 1 - hFromBase * 0.96), 0.58));

    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const dxCenter = Math.abs(u - 0.5) * 2.0; // 0 at center, 1 at edges
      const edgeNoise = (tileNoise(u * 0.5, v * 4.0, 24, 511) - 0.5) * 0.04;
      const inBlade = dxCenter <= taper + edgeNoise;

      const idx = (y * size + x) * 4;
      if (!inBlade) {
        heightBuf[y * size + x] = 0.1;
        roughBuf[y * size + x] = 180;
        gImg.data[idx] = 128;
        gImg.data[idx + 1] = 158;
        gImg.data[idx + 2] = 98;
        gImg.data[idx + 3] = 0;
        continue;
      }

      const normAcross = Math.min(1, dxCenter / Math.max(0.04, taper));
      // Raised central midrib ridge + concave channel flanking it
      const midrib = Math.exp(-normAcross * normAcross * 22.0);
      // Parallel longitudinal vascular fibers
      const veins = (Math.sin(normAcross * 36.0) * 0.5 + 0.5) * 0.22;
      // Cellular cross-texture & micro-fuzz
      const cellGrain = tileFbm(u * 2, v * 6, 32, 3, 521);

      // Morning dew micro-droplets scattered along upper blade
      const dewNoise = tileNoise(u * 1.5, v * 3.0, 48, 547);
      const dewSpot = dewNoise > 0.965 && hFromBase > 0.22 && hFromBase < 0.92 ? (dewNoise - 0.965) * 28.0 : 0;

      const bladeHeight = 0.45 + midrib * 0.42 + veins * 0.14 + cellGrain * 0.08 + dewSpot * 0.25;
      heightBuf[y * size + x] = bladeHeight;

      // Dew drops are glossy (rough ~32), waxy blade ridges ~115, grooves ~165
      const roughVal = Math.round(
        Math.max(26, Math.min(210, 168 - midrib * 45 - veins * 22 - dewSpot * 130)),
      );
      roughBuf[y * size + x] = roughVal;

      // Bright neutral-tinted green/ivory base so instanced biome colors multiply cleanly
      const edgeRim = normAcross > 0.84 ? 1.08 : 1.0;
      const tipBright = 0.72 + hFromBase * 0.36;
      const midribLight = 1.0 + midrib * 0.18 + dewSpot * 0.22;

      gImg.data[idx] = Math.min(255, Math.round(212 * tipBright * midribLight * edgeRim));
      gImg.data[idx + 1] = Math.min(255, Math.round(238 * tipBright * midribLight * edgeRim));
      gImg.data[idx + 2] = Math.min(255, Math.round(196 * tipBright * midribLight * edgeRim));
      gImg.data[idx + 3] = 255;
    }
  }
  gCtx.putImageData(gImg, 0, 0);
  const grassBlade = configureColorTexture(grassCanvas, maxAnisotropy, 1, 1, true);
  const grassBladeNormal = buildNormalMapFromHeight(heightBuf, size, 3.2, maxAnisotropy, 1, 1, true);
  const grassBladeRoughness = buildGrayscaleDataTex(roughBuf, size, maxAnisotropy, 1, 1, true);

  // ---------------------------------------------------------------------------
  // 3. 1024x1024 Dense Botanical Pine & Autumn Foliage Bough Texture
  // ---------------------------------------------------------------------------
  const [pineCanvas, pCtx, pImg] = makeCanvas(size);
  pCtx.clearRect(0, 0, size, size);
  heightBuf.fill(0.15);

  // Soft shaded inner evergreen mass near bottom/center so cones never look hollow
  const coreGrad = pCtx.createLinearGradient(0, size, 0, 0);
  coreGrad.addColorStop(0, 'rgba(66, 86, 56, 0.96)');
  coreGrad.addColorStop(0.55, 'rgba(92, 114, 78, 0.90)');
  coreGrad.addColorStop(1, 'rgba(116, 140, 96, 0.45)');
  pCtx.fillStyle = coreGrad;
  pCtx.beginPath();
  pCtx.moveTo(size * 0.04, size);
  pCtx.lineTo(size * 0.96, size);
  pCtx.quadraticCurveTo(size * 0.86, size * 0.35, size * 0.5, size * 0.04);
  pCtx.quadraticCurveTo(size * 0.14, size * 0.35, size * 0.04, size);
  pCtx.closePath();
  pCtx.fill();

  // Woody bough ribs radiating across canopy UV width
  pCtx.strokeStyle = '#3d2c1e';
  pCtx.lineCap = 'round';
  for (let b = 0; b < 5; b++) {
    const bx = (0.14 + b * 0.18) * size;
    pCtx.lineWidth = size * 0.018;
    pCtx.beginPath();
    pCtx.moveTo(bx, size * 0.98);
    pCtx.lineTo(bx + (b - 2) * size * 0.03, size * 0.12);
    pCtx.stroke();
  }

  // Dense overlapping evergreen needle sprays (2,400 crisp layered needles)
  const needleCount = 2400;
  for (let i = 0; i < needleCount; i++) {
    const ry = hashCell(i, 1, 613);
    const rx = hashCell(i, 2, 619);
    const branchCol = Math.floor(rx * 5);
    const centerStemX = (0.14 + branchCol * 0.18) * size;
    const stemY = (0.06 + ry * 0.90) * size;
    const stemX = centerStemX + (hashCell(i, 7, 659) - 0.5) * size * 0.16;
    const side = i % 2 === 0 ? -1 : 1;
    const angle = side * (0.28 + hashCell(i, 3, 631) * 1.05) - Math.PI * 0.5;
    const len = (0.06 + hashCell(i, 4, 641) * 0.13) * size;
    const ex = stemX + Math.cos(angle) * len;
    const ey = stemY + Math.sin(angle) * len;

    // Brighter tips toward upper/outer edge, deeper forest tone underneath
    const tipLight = 1.0 - ry * 0.25;
    const shade = Math.min(250, Math.round((138 + hashCell(i, 5, 647) * 105) * tipLight));
    pCtx.strokeStyle = `rgb(${Math.round(shade * 0.84)}, ${shade}, ${Math.round(shade * 0.78)})`;
    pCtx.lineWidth = 3.0 + hashCell(i, 6, 653) * 4.2;
    pCtx.beginPath();
    pCtx.moveTo(stemX, stemY);
    pCtx.lineTo(ex, ey);
    pCtx.stroke();
  }

  const pRead = pCtx.getImageData(0, 0, size, size);
  for (let i = 0; i < size * size; i++) {
    const a = pRead.data[i * 4 + 3];
    if (a > 24) {
      const lum = (pRead.data[i * 4] + pRead.data[i * 4 + 1] + pRead.data[i * 4 + 2]) / (3 * 255);
      heightBuf[i] = 0.32 + lum * 0.68;
      pImg.data[i * 4] = pRead.data[i * 4];
      pImg.data[i * 4 + 1] = pRead.data[i * 4 + 1];
      pImg.data[i * 4 + 2] = pRead.data[i * 4 + 2];
      pImg.data[i * 4 + 3] = a;
    } else {
      heightBuf[i] = 0.05;
      pImg.data[i * 4 + 3] = 0;
    }
  }
  pCtx.putImageData(pImg, 0, 0);
  const pineNeedles = configureColorTexture(pineCanvas, maxAnisotropy, 1, 1);
  const pineNeedlesNormal = buildNormalMapFromHeight(heightBuf, size, 3.6, maxAnisotropy, 1, 1);

  // ---------------------------------------------------------------------------
  // 4. 1024x1024 Deep Furrowed Tree Bark + Moss + Lichen + Roughness
  // ---------------------------------------------------------------------------
  const [barkCanvas, bCtx, bImg] = makeCanvas(size);
  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const warp = tileFbm(u, v, 8, 3, 701) * 0.08;
      const ridge = Math.sin((u + warp) * Math.PI * 2 * 14) * 0.5 + 0.5;
      const plate = tileFbm(u * 1.5, v * 0.6, 16, 4, 719);
      const fine = tileNoise(u, v, 128, 733);
      const moss = Math.max(0, tileFbm(u + 0.3, v + 0.1, 12, 3, 751) - 0.58) * 2.4;

      const h = ridge * 0.54 + plate * 0.34 + fine * 0.12;
      heightBuf[y * size + x] = h;
      roughBuf[y * size + x] = Math.round(Math.max(145, Math.min(248, 236 - h * 58)));

      let r = 46 + h * 72;
      let g = 32 + h * 50;
      let b = 22 + h * 34;
      if (moss > 0.01 && h < 0.55) {
        const m = Math.min(0.65, moss);
        r = r * (1 - m) + 46 * m;
        g = g * (1 - m) + 74 * m;
        b = b * (1 - m) + 34 * m;
      }

      const idx = (y * size + x) * 4;
      bImg.data[idx] = Math.min(255, Math.round(r));
      bImg.data[idx + 1] = Math.min(255, Math.round(g));
      bImg.data[idx + 2] = Math.min(255, Math.round(b));
      bImg.data[idx + 3] = 255;
    }
  }
  bCtx.putImageData(bImg, 0, 0);
  const bark = configureColorTexture(barkCanvas, maxAnisotropy, 1, 2);
  const barkNormal = buildNormalMapFromHeight(heightBuf, size, 4.2, maxAnisotropy, 1, 2);
  const barkRoughness = buildGrayscaleDataTex(roughBuf, size, maxAnisotropy, 1, 2);

  // ---------------------------------------------------------------------------
  // 5. 1024x1024 Stratified Granite & Basalt Rock + Quartz Veins + Roughness
  // ---------------------------------------------------------------------------
  const [rockCanvas, rkCtx, rkImg] = makeCanvas(size);
  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const strata = tileFbm(u * 0.8, v * 2.4, 8, 4, 809);
      const fracture = 1.0 - Math.abs(tileFbm(u + 0.2, v - 0.1, 16, 3, 823) * 2 - 1);
      const micro = tileNoise(u, v, 96, 839);
      const quartzVein = fracture > 0.88 ? (fracture - 0.88) * 8.0 : 0;

      const h = strata * 0.55 + fracture * 0.32 + micro * 0.13;
      heightBuf[y * size + x] = h;
      roughBuf[y * size + x] = Math.round(Math.max(70, Math.min(242, 224 - fracture * 65 - quartzVein * 90)));

      const base = 148 + h * 74 + quartzVein * 46;
      const idx = (y * size + x) * 4;
      rkImg.data[idx] = Math.min(255, Math.round(base));
      rkImg.data[idx + 1] = Math.min(255, Math.round(base + 2));
      rkImg.data[idx + 2] = Math.min(255, Math.round(base + 6));
      rkImg.data[idx + 3] = 255;
    }
  }
  rkCtx.putImageData(rkImg, 0, 0);
  const rock = configureColorTexture(rockCanvas, maxAnisotropy, 2, 2);
  const rockNormal = buildNormalMapFromHeight(heightBuf, size, 4.4, maxAnisotropy, 2, 2);
  const rockRoughness = buildGrayscaleDataTex(roughBuf, size, maxAnisotropy, 2, 2);

  // ---------------------------------------------------------------------------
  // 6. 1024x1024 Carved Ancient Rune Stone Masonry + Normal + Roughness
  // ---------------------------------------------------------------------------
  const [stoneCanvas, sCtx, sImg] = makeCanvas(size);
  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    const row = Math.floor(y / 128);
    const yInRow = y % 128;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const shiftX = (row % 2) * 128;
      const xInCol = (x + shiftX) % 256;
      const mortar = yInRow < 6 || yInRow > 122 || xInCol < 6 || xInCol > 250;

      const grain = tileFbm(u, v, 16, 4, 907);
      const pit = tileNoise(u, v, 96, 919);
      let h = 0.56 + (grain - 0.5) * 0.28 + (pit < 0.2 ? -0.14 : 0.04);
      if (mortar) h -= 0.44;
      heightBuf[y * size + x] = h;
      roughBuf[y * size + x] = mortar ? 242 : Math.round(165 + (1 - grain) * 55);

      const shade = mortar ? 44 : 88 + h * 72;
      const idx = (y * size + x) * 4;
      sImg.data[idx] = Math.round(shade * 0.96);
      sImg.data[idx + 1] = Math.round(shade * 1.01);
      sImg.data[idx + 2] = Math.round(shade * 1.1);
      sImg.data[idx + 3] = 255;
    }
  }
  sCtx.putImageData(sImg, 0, 0);

  // Engrave glowing rune sigils into middle bands and carve normal recesses
  sCtx.strokeStyle = 'rgba(138, 212, 224, 0.58)';
  sCtx.lineWidth = 4;
  for (let bx = 128; bx < size; bx += 256) {
    for (let by = 192; by < size; by += 256) {
      sCtx.beginPath();
      sCtx.moveTo(bx, by - 38);
      sCtx.lineTo(bx + 28, by);
      sCtx.lineTo(bx, by + 38);
      sCtx.lineTo(bx - 28, by);
      sCtx.closePath();
      sCtx.moveTo(bx, by - 38);
      sCtx.lineTo(bx, by + 38);
      sCtx.stroke();

      for (let dy = -42; dy <= 42; dy++) {
        for (let dx = -32; dx <= 32; dx++) {
          const diamond = Math.abs(Math.abs(dx) / 28 + Math.abs(dy) / 38 - 1);
          const spine = Math.abs(dx) < 3 && Math.abs(dy) < 38;
          if (diamond < 0.14 || spine) {
            const px = (bx + dx + size) & (size - 1);
            const py = (by + dy + size) & (size - 1);
            heightBuf[py * size + px] -= 0.34;
          }
        }
      }
    }
  }
  const runeStone = configureColorTexture(stoneCanvas, maxAnisotropy, 1, 1);
  const runeStoneNormal = buildNormalMapFromHeight(heightBuf, size, 3.8, maxAnisotropy, 1, 1);
  const runeStoneRoughness = buildGrayscaleDataTex(roughBuf, size, maxAnisotropy, 1, 1);

  // ---------------------------------------------------------------------------
  // 7. 1024x1024 Overlapping Reptilian Dragon Scales (Osteoderm Plates + Keel)
  // ---------------------------------------------------------------------------
  const [scaleCanvas, dCtx, dImg] = makeCanvas(size);
  const cols = 14;
  const rows = 20;
  const cellW = size / cols;
  const cellH = size / rows;
  const invHalfW = 1 / (cellW * 0.56);
  const invHalfH = 1 / (cellH * 0.68);

  for (let y = 0; y < size; y++) {
    const baseRow = Math.floor(y / cellH);
    for (let x = 0; x < size; x++) {
      const baseCol = Math.floor(x / cellW);
      let bestH = 0;
      let bestKeel = 0;
      let bestEdge = 0;
      let bestSeed = 0.5;

      for (let dr = -1; dr <= 1; dr++) {
        const rr = baseRow + dr;
        const wrapR = ((rr % rows) + rows) % rows;
        const shiftX = (wrapR & 1) * 0.5;
        const cy = (rr + 0.5) * cellH;
        const dy = y - cy;
        const ny = dy * invHalfH;
        const taper = ny > 0 ? Math.max(0.45, 1.0 - ny * 0.28) : 1.0;
        const invTaperW = invHalfW / taper;

        for (let dc = -1; dc <= 1; dc++) {
          const cc = baseCol + dc;
          const wrapC = ((cc % cols) + cols) % cols;
          const cx = (cc + shiftX + 0.5) * cellW;
          let dx = x - cx;
          if (dx > size * 0.5) dx -= size;
          else if (dx < -size * 0.5) dx += size;

          const nx = dx * invTaperW;
          const distSq = nx * nx + (ny * 0.92) * (ny * 0.92);
          if (distSq < 1.0) {
            const dist = Math.sqrt(distSq);
            const dome = Math.sqrt(1 - distSq);
            const keel = (1 / (1 + nx * nx * 26)) * Math.max(0, 1 - Math.abs(ny) * 0.65) * 0.26;
            const overlapBoost = dr * 0.08;
            const plateH = dome * 0.86 + keel + overlapBoost;

            if (plateH > bestH) {
              bestH = plateH;
              bestKeel = keel;
              bestEdge = Math.max(0, 1 - Math.abs(dist - 0.88) * 10);
              bestSeed = hashCell(wrapC, wrapR, 421);
            }
          }
        }
      }

      const micro =
        Math.sin(x * 0.34 + Math.cos(y * 0.26) * 2.0) * 0.03 +
        Math.sin(x * 0.72 - y * 0.58) * 0.018 +
        (hashCell(x, y, 77) - 0.5) * 0.028;

      const finalH = Math.max(0, Math.min(1.25, bestH + micro));
      heightBuf[y * size + x] = finalH;
      roughBuf[y * size + x] = Math.round(Math.max(58, Math.min(234, 224 - bestH * 138 - bestKeel * 95)));

      const shade = 0.22 + bestH * 0.78;
      const tintShift = (bestSeed - 0.5) * 26;
      const rimGold = bestEdge * 0.36 + bestKeel * 0.82;

      const idx = (y * size + x) * 4;
      dImg.data[idx] = Math.min(255, Math.max(14, Math.round(34 + shade * 118 + tintShift + rimGold * 60)));
      dImg.data[idx + 1] = Math.min(255, Math.max(10, Math.round(16 + shade * 42 + tintShift * 0.4 + rimGold * 40)));
      dImg.data[idx + 2] = Math.min(255, Math.max(12, Math.round(18 + shade * 32 + rimGold * 16)));
      dImg.data[idx + 3] = 255;
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  const dragonScale = configureColorTexture(scaleCanvas, maxAnisotropy, 3.8, 3.8);
  const dragonScaleNormal = buildNormalMapFromHeight(heightBuf, size, 5.2, maxAnisotropy, 3.8, 3.8);
  const dragonScaleRoughness = buildGrayscaleDataTex(roughBuf, size, maxAnisotropy, 3.8, 3.8);

  // ---------------------------------------------------------------------------
  // 8. 1024x1024 Veined Translucent Dragon Wing Membrane + Normal + Roughness
  // ---------------------------------------------------------------------------
  const [wingCanvas, wCtx] = makeCanvas(size);
  const wGrad = wCtx.createRadialGradient(size * 0.44, size * 0.56, 40, size * 0.5, size * 0.5, size * 0.68);
  wGrad.addColorStop(0, '#a84323');
  wGrad.addColorStop(0.55, '#6b221b');
  wGrad.addColorStop(1, '#241013');
  wCtx.fillStyle = wGrad;
  wCtx.fillRect(0, 0, size, size);

  wCtx.strokeStyle = 'rgba(220, 124, 66, 0.14)';
  wCtx.lineWidth = 2;
  for (let i = 0; i < 64; i++) {
    const sy = (i / 64) * size;
    wCtx.beginPath();
    wCtx.moveTo(0, sy);
    wCtx.bezierCurveTo(size * 0.35, sy + Math.sin(i) * 44, size * 0.7, sy - Math.cos(i) * 38, size, sy + 24);
    wCtx.stroke();
  }

  const drawVein = (sx: number, sy: number, angle: number, len: number, width: number, depth: number) => {
    if (depth <= 0 || len < 22) return;
    const mx = sx + Math.cos(angle + 0.14) * (len * 0.5);
    const my = sy + Math.sin(angle + 0.14) * (len * 0.5);
    const ex = sx + Math.cos(angle) * len;
    const ey = sy + Math.sin(angle) * len;

    wCtx.strokeStyle = depth >= 3 ? 'rgba(34, 10, 12, 0.74)' : 'rgba(182, 68, 38, 0.48)';
    wCtx.lineWidth = width;
    wCtx.beginPath();
    wCtx.moveTo(sx, sy);
    wCtx.quadraticCurveTo(mx, my, ex, ey);
    wCtx.stroke();

    drawVein(ex, ey, angle - 0.34, len * 0.72, width * 0.66, depth - 1);
    drawVein(ex, ey, angle + 0.32, len * 0.68, width * 0.62, depth - 1);
  };

  drawVein(32, 54, 0.5, 250, 6.8, 5);
  drawVein(18, 280, 0.24, 275, 6.4, 5);
  drawVein(42, 570, -0.18, 255, 5.8, 5);
  drawVein(280, 26, 1.18, 240, 5.6, 4);
  drawVein(620, 32, 1.48, 220, 5.0, 4);

  const wImg = wCtx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const lum = (wImg.data[idx] + wImg.data[idx + 1] + wImg.data[idx + 2]) / (3 * 255);
      const ripple = Math.sin(x * 0.08 + Math.sin(y * 0.05) * 2.0) * 0.08;
      const leatherGrain = (hashCell(x, y, 509) - 0.5) * 0.065;
      const veinBump = Math.max(0, 0.35 - lum) * 1.45;
      heightBuf[y * size + x] = 0.45 + veinBump + ripple + leatherGrain;
      roughBuf[y * size + x] = Math.round(130 + (1 - lum) * 80);
    }
  }
  const dragonWing = configureColorTexture(wingCanvas, maxAnisotropy, 1, 1);
  const dragonWingNormal = buildNormalMapFromHeight(heightBuf, size, 3.2, maxAnisotropy, 1, 1);
  const dragonWingRoughness = buildGrayscaleDataTex(roughBuf, size, maxAnisotropy, 1, 1);

  // ---------------------------------------------------------------------------
  // 9. 1024x1024 Dragon Belly Transverse Scutes + Normal + Roughness
  // ---------------------------------------------------------------------------
  const [bellyCanvas, vCtx, vImg] = makeCanvas(size);
  const scuteH = 128;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const v = y * invSize;
      const centerU = (u - 0.5) * 2;
      const bandOffset = Math.cos(centerU * Math.PI * 0.5) * 32;
      const ly = ((y + bandOffset) % scuteH + scuteH) % scuteH;
      const t = ly / scuteH;
      const plate = Math.sin(t * Math.PI) * 0.72 + (1 - Math.abs(centerU)) * 0.18;
      const seam = t < 0.1 || t > 0.91 ? -0.36 : 0;
      const grain = tileFbm(u * 2, v * 4, 24, 3, 811) * 0.12 - 0.06;
      const h = Math.max(0, plate + seam + grain);
      heightBuf[y * size + x] = h;
      roughBuf[y * size + x] = Math.round(Math.max(85, Math.min(225, 195 - h * 85)));

      const idx = (y * size + x) * 4;
      vImg.data[idx] = Math.min(255, Math.round(92 + h * 118));
      vImg.data[idx + 1] = Math.min(255, Math.round(68 + h * 88));
      vImg.data[idx + 2] = Math.min(255, Math.round(42 + h * 50));
      vImg.data[idx + 3] = 255;
    }
  }
  vCtx.putImageData(vImg, 0, 0);
  const dragonBelly = configureColorTexture(bellyCanvas, maxAnisotropy, 2, 4);
  const dragonBellyNormal = buildNormalMapFromHeight(heightBuf, size, 3.8, maxAnisotropy, 2, 4);
  const dragonBellyRoughness = buildGrayscaleDataTex(roughBuf, size, maxAnisotropy, 2, 4);

  // ---------------------------------------------------------------------------
  // 10. 1024x1024 Fluted Keratin Dragon Horns & Claws
  // ---------------------------------------------------------------------------
  const [hornCanvas, hCtx, hImg] = makeCanvas(size);
  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const ring = Math.sin(u * Math.PI * 2 * 16 + Math.sin(v * Math.PI * 2 * 3) * 0.6) * 0.35 + 0.5;
      const flute = Math.cos(v * Math.PI * 2 * 22) * 0.22;
      const grain = tileNoise(u, v, 128, 919) * 0.09 - 0.045;
      const h = Math.max(0, Math.min(1, ring + flute + grain));
      heightBuf[y * size + x] = h;

      const idx = (y * size + x) * 4;
      hImg.data[idx] = Math.round(28 + h * 58);
      hImg.data[idx + 1] = Math.round(22 + h * 46);
      hImg.data[idx + 2] = Math.round(20 + h * 38);
      hImg.data[idx + 3] = 255;
    }
  }
  hCtx.putImageData(hImg, 0, 0);
  const dragonHorn = configureColorTexture(hornCanvas, maxAnisotropy, 1, 2);
  const dragonHornNormal = buildNormalMapFromHeight(heightBuf, size, 3.8, maxAnisotropy, 1, 2);

  // ---------------------------------------------------------------------------
  // 11. 1024x1024 Wildlife Coat / Plumage / Fish Scale Micro-Texture
  // ---------------------------------------------------------------------------
  const [wildCanvas, wlCtx, wlImg] = makeCanvas(size);
  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const strand = Math.sin(u * Math.PI * 2 * 64 + tileNoise(u, v, 32, 953) * 3.0) * 0.5 + 0.5;
      const barb = tileFbm(u * 2, v * 0.8, 32, 3, 967);
      const h = strand * 0.55 + barb * 0.45;
      heightBuf[y * size + x] = h;
      const c = Math.round(192 + (h - 0.5) * 84);
      const idx = (y * size + x) * 4;
      wlImg.data[idx] = c;
      wlImg.data[idx + 1] = c;
      wlImg.data[idx + 2] = c;
      wlImg.data[idx + 3] = 255;
    }
  }
  wlCtx.putImageData(wlImg, 0, 0);
  const wildlifeDetail = configureColorTexture(wildCanvas, maxAnisotropy, 2, 2);
  const wildlifeNormal = buildNormalMapFromHeight(heightBuf, size, 2.8, maxAnisotropy, 2, 2);

  // ---------------------------------------------------------------------------
  // 12. 1024x1024 Lunar Regolith & Cratered Space Moon Surface
  // ---------------------------------------------------------------------------
  const [moonCanvas, mCtx, mImg] = makeCanvas(size);
  for (let y = 0; y < size; y++) {
    const v = y * invSize;
    for (let x = 0; x < size; x++) {
      const u = x * invSize;
      const reg = tileFbm(u, v, 10, 4, 983);
      const fine = tileNoise(u, v, 128, 991);
      // Crater rings from periodic cell distances
      const cx = (u * 8) % 1 - 0.5;
      const cy = (v * 8) % 1 - 0.5;
      const d = Math.hypot(cx, cy);
      const crater = d < 0.32 ? -0.22 * (1 - d / 0.32) : d < 0.42 ? 0.14 * (1 - Math.abs(d - 0.36) / 0.06) : 0;
      const h = Math.max(0, Math.min(1, reg * 0.65 + fine * 0.18 + crater + 0.14));
      heightBuf[y * size + x] = h;
      const base = Math.round(155 + (h - 0.5) * 95);
      const idx = (y * size + x) * 4;
      mImg.data[idx] = Math.min(255, Math.max(60, base));
      mImg.data[idx + 1] = Math.min(255, Math.max(60, base + 4));
      mImg.data[idx + 2] = Math.min(255, Math.max(60, base + 12));
      mImg.data[idx + 3] = 255;
    }
  }
  mCtx.putImageData(mImg, 0, 0);
  const moonRegolith = configureColorTexture(moonCanvas, maxAnisotropy, 2, 2);
  const moonRegolithNormal = buildNormalMapFromHeight(heightBuf, size, 3.8, maxAnisotropy, 2, 2);

  // ---------------------------------------------------------------------------
  // 13. Soft Contact Shadow & Particle Sprites
  // ---------------------------------------------------------------------------
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const shCtx = shadowCanvas.getContext('2d')!;
  const shGrad = shCtx.createRadialGradient(128, 128, 12, 128, 128, 124);
  shGrad.addColorStop(0, 'rgba(6, 9, 14, 0.76)');
  shGrad.addColorStop(0.55, 'rgba(6, 9, 14, 0.32)');
  shGrad.addColorStop(1, 'rgba(6, 9, 14, 0)');
  shCtx.fillStyle = shGrad;
  shCtx.fillRect(0, 0, 256, 256);
  const contactShadow = new THREE.CanvasTexture(shadowCanvas);
  contactShadow.colorSpace = THREE.SRGBColorSpace;
  contactShadow.needsUpdate = true;

  const partCanvas = document.createElement('canvas');
  partCanvas.width = 128;
  partCanvas.height = 128;
  const partCtx = partCanvas.getContext('2d')!;
  const pGrad = partCtx.createRadialGradient(64, 64, 4, 64, 64, 60);
  pGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  pGrad.addColorStop(0.32, 'rgba(255, 255, 255, 0.78)');
  pGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  partCtx.fillStyle = pGrad;
  partCtx.fillRect(0, 0, 128, 128);
  const softParticle = new THREE.CanvasTexture(partCanvas);
  softParticle.colorSpace = THREE.SRGBColorSpace;
  softParticle.needsUpdate = true;

  return {
    terrainDetail,
    terrainNormal,
    terrainRoughness,
    grassBlade,
    grassBladeNormal,
    grassBladeRoughness,
    pineNeedles,
    pineNeedlesNormal,
    bark,
    barkNormal,
    barkRoughness,
    rock,
    rockNormal,
    rockRoughness,
    runeStone,
    runeStoneNormal,
    runeStoneRoughness,
    dragonScale,
    dragonScaleNormal,
    dragonScaleRoughness,
    dragonWing,
    dragonWingNormal,
    dragonWingRoughness,
    dragonBelly,
    dragonBellyNormal,
    dragonBellyRoughness,
    dragonHorn,
    dragonHornNormal,
    wildlifeDetail,
    wildlifeNormal,
    moonRegolith,
    moonRegolithNormal,
    contactShadow,
    softParticle,
    dispose: () => {
      terrainDetail.dispose();
      terrainNormal.dispose();
      terrainRoughness.dispose();
      grassBlade.dispose();
      grassBladeNormal.dispose();
      grassBladeRoughness.dispose();
      pineNeedles.dispose();
      pineNeedlesNormal.dispose();
      bark.dispose();
      barkNormal.dispose();
      barkRoughness.dispose();
      rock.dispose();
      rockNormal.dispose();
      rockRoughness.dispose();
      runeStone.dispose();
      runeStoneNormal.dispose();
      runeStoneRoughness.dispose();
      dragonScale.dispose();
      dragonScaleNormal.dispose();
      dragonScaleRoughness.dispose();
      dragonWing.dispose();
      dragonWingNormal.dispose();
      dragonWingRoughness.dispose();
      dragonBelly.dispose();
      dragonBellyNormal.dispose();
      dragonBellyRoughness.dispose();
      dragonHorn.dispose();
      dragonHornNormal.dispose();
      wildlifeDetail.dispose();
      wildlifeNormal.dispose();
      moonRegolith.dispose();
      moonRegolithNormal.dispose();
      contactShadow.dispose();
      softParticle.dispose();
    },
  };
}
