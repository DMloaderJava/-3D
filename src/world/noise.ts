import { WORLD_CITIES, WORLD_DUNGEONS } from './worldSites';

export const WATER_LEVEL = 0;
export const CHUNK_SIZE = 96;
export const CHUNK_SEGMENTS = 36;
export const BEACON_CELL_SIZE = 320;

export type BiomeId = 'meadow' | 'autumn' | 'crystal' | 'frost' | 'volcanic';

export interface BiomeWeights {
  meadow: number;
  autumn: number;
  crystal: number;
  frost: number;
  volcanic: number;
}

export const BIOME_LABELS: Record<BiomeId, string> = {
  meadow: 'Изумрудные луга',
  autumn: 'Золотой лес',
  crystal: 'Кристальная роща',
  frost: 'Ледяные фьорды',
  volcanic: 'Вулканическая пустошь',
};

export interface BeaconSite {
  id: string;
  gx: number;
  gz: number;
  x: number;
  y: number;
  z: number;
  name: string;
}

export interface LocalWaterBasin {
  x: number;
  z: number;
  radius: number;
  surfaceY: number;
}

// Deterministic 2D hash -> [0, 1)
export function hash2D(ix: number, iz: number, seed = 1337): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function grad(hash: number, x: number, z: number): number {
  const h = hash & 7;
  const u = h < 4 ? x : z;
  const v = h < 4 ? z : x;
  return ((h & 1) !== 0 ? -u : u) + ((h & 2) !== 0 ? -2.0 * v : 2.0 * v);
}

export function valueNoise2D(x: number, z: number, seed = 101): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fade(fx);
  const v = fade(fz);

  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);

  return lerp(lerp(a, b, u), lerp(c, d, u), v) * 2 - 1;
}

export function gradientNoise2D(x: number, z: number, seed = 202): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fade(fx);
  const v = fade(fz);

  const h00 = Math.floor(hash2D(ix, iz, seed) * 256);
  const h10 = Math.floor(hash2D(ix + 1, iz, seed) * 256);
  const h01 = Math.floor(hash2D(ix, iz + 1, seed) * 256);
  const h11 = Math.floor(hash2D(ix + 1, iz + 1, seed) * 256);

  const n00 = grad(h00, fx, fz);
  const n10 = grad(h10, fx - 1, fz);
  const n01 = grad(h01, fx, fz - 1);
  const n11 = grad(h11, fx - 1, fz - 1);

  return lerp(lerp(n00, n10, u), lerp(n01, n11, u), v) * 0.45;
}

export function fbm2D(
  x: number,
  z: number,
  octaves = 5,
  lacunarity = 2.03,
  gain = 0.5,
  seed = 303,
): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * gradientNoise2D(x * freq, z * freq, seed + i * 37);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

export function ridgedNoise2D(x: number, z: number, octaves = 4, seed = 707): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let weight = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    let signal = 1 - Math.abs(gradientNoise2D(x * freq, z * freq, seed + i * 53));
    signal = signal * signal * weight;
    weight = Math.min(1, Math.max(0, signal * 1.8));
    sum += signal * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.1;
  }
  return sum / norm;
}

/**
 * Macro-continent biome weights across massive 1.2–2.2 km natural regions.
 */
export function biomeWeightsAt(x: number, z: number): BiomeWeights {
  const distSpawn = Math.hypot(x, z);
  const spawnLock = smoothstep(220, 520, distSpawn);

  // Continent-scale climate frequencies (~5x larger biomes than before)
  const rawTemp = fbm2D(x * 0.00046 + 4.3, z * 0.00046 - 2.1, 3, 2.0, 0.5, 919) * 2.4;
  const rawHumid = fbm2D(x * 0.00050 - 5.7, z * 0.00050 + 3.4, 3, 2.0, 0.5, 977) * 2.4;
  const rawArcane = fbm2D(x * 0.00058 + 9.2, z * 0.00058 + 7.5, 3, 2.0, 0.5, 1031) * 2.4;

  const temp = lerp(-0.08, rawTemp, spawnLock);
  const humid = lerp(0.12, rawHumid, spawnLock);
  const arcane = lerp(-0.35, rawArcane, spawnLock);

  const wFrost = Math.max(0, smoothstep(-0.05, -0.42, temp) * 1.35);
  const wVolcanic = Math.max(0, smoothstep(0.12, 0.48, temp) * smoothstep(0.15, -0.22, humid) * 1.45);
  const wAutumn = Math.max(0, smoothstep(0.02, 0.34, temp) * smoothstep(-0.14, 0.3, humid) * 1.25);
  const wCrystal = Math.max(0, smoothstep(0.12, 0.45, arcane) * smoothstep(-0.22, 0.25, humid) * 1.35);
  const wMeadow = Math.max(0.06, 0.72 - (wFrost + wVolcanic + wAutumn + wCrystal) * 0.45);

  const sum = wMeadow + wAutumn + wCrystal + wFrost + wVolcanic;
  return {
    meadow: wMeadow / sum,
    autumn: wAutumn / sum,
    crystal: wCrystal / sum,
    frost: wFrost / sum,
    volcanic: wVolcanic / sum,
  };
}

export function dominantBiomeAt(x: number, z: number): BiomeId {
  const w = biomeWeightsAt(x, z);
  let best: BiomeId = 'meadow';
  let bestVal = w.meadow;
  if (w.autumn > bestVal) {
    best = 'autumn';
    bestVal = w.autumn;
  }
  if (w.crystal > bestVal) {
    best = 'crystal';
    bestVal = w.crystal;
  }
  if (w.frost > bestVal) {
    best = 'frost';
    bestVal = w.frost;
  }
  if (w.volcanic > bestVal) {
    best = 'volcanic';
  }
  return best;
}

const SCULPT_CELL_SIZE = 2.0;
const SCULPT_GRID_OFFSET = 524288;
const SCULPT_GRID_STRIDE = 1048576;
const MAX_SCULPT_CELLS = 24000;

const sculptedHeights = new Map<number, number>();
const sculptedLavaCenters: Array<{ x: number; z: number; r: number }> = [];
const sculptedWaterBasins: LocalWaterBasin[] = [];

function sculptKey(gx: number, gz: number): number {
  return (gx + SCULPT_GRID_OFFSET) * SCULPT_GRID_STRIDE + (gz + SCULPT_GRID_OFFSET);
}

export function addTerrainSculptStamp(
  worldX: number,
  worldZ: number,
  radius: number,
  deltaHeight: number,
  markLavaPool = false,
): boolean {
  const minGx = Math.floor((worldX - radius) / SCULPT_CELL_SIZE);
  const maxGx = Math.ceil((worldX + radius) / SCULPT_CELL_SIZE);
  const minGz = Math.floor((worldZ - radius) / SCULPT_CELL_SIZE);
  const maxGz = Math.ceil((worldZ + radius) / SCULPT_CELL_SIZE);

  let changed = false;
  for (let gz = minGz; gz <= maxGz; gz++) {
    const cz = gz * SCULPT_CELL_SIZE;
    const dz = cz - worldZ;
    for (let gx = minGx; gx <= maxGx; gx++) {
      const cx = gx * SCULPT_CELL_SIZE;
      const dx = cx - worldX;
      const dist = Math.hypot(dx, dz);
      if (dist >= radius) continue;

      const t = 1 - dist / radius;
      const weight = t * t * (3 - 2 * t);
      const key = sculptKey(gx, gz);
      const prev = sculptedHeights.get(key) ?? 0;
      const next = Math.max(-42, Math.min(68, prev + deltaHeight * weight));

      if (!sculptedHeights.has(key) && sculptedHeights.size >= MAX_SCULPT_CELLS) {
        const oldest = sculptedHeights.keys().next().value;
        if (oldest !== undefined) sculptedHeights.delete(oldest);
      }
      sculptedHeights.set(key, next);
      changed = true;
    }
  }

  if (markLavaPool) {
    if (sculptedLavaCenters.length > 64) sculptedLavaCenters.shift();
    sculptedLavaCenters.push({ x: worldX, z: worldZ, r: radius * 0.72 });
  }

  return changed;
}

/**
 * Registers or deepens a sculpted highland lake so the Basin water tool forms real swim-ready lakes at any altitude.
 */
export function registerSculptedWaterBasin(x: number, z: number, radius: number, rimHeight: number): LocalWaterBasin {
  const surfaceY = Math.max(WATER_LEVEL, rimHeight - 0.65);
  for (let i = 0; i < sculptedWaterBasins.length; i++) {
    const b = sculptedWaterBasins[i];
    if (Math.hypot(b.x - x, b.z - z) < Math.max(b.radius, radius) * 0.65) {
      b.radius = Math.max(b.radius, radius * 0.86);
      b.surfaceY = Math.min(b.surfaceY, surfaceY);
      return b;
    }
  }
  const created: LocalWaterBasin = { x, z, radius: radius * 0.86, surfaceY };
  if (sculptedWaterBasins.length > 48) sculptedWaterBasins.shift();
  sculptedWaterBasins.push(created);
  return created;
}

export function getSculptedWaterBasins(): readonly LocalWaterBasin[] {
  return sculptedWaterBasins;
}

export function getTerrainDeltaAt(x: number, z: number): number {
  if (sculptedHeights.size === 0) return 0;
  const fx = x / SCULPT_CELL_SIZE;
  const fz = z / SCULPT_CELL_SIZE;
  const gx = Math.floor(fx);
  const gz = Math.floor(fz);
  const tx = fx - gx;
  const tz = fz - gz;

  const h00 = sculptedHeights.get(sculptKey(gx, gz)) ?? 0;
  const h10 = sculptedHeights.get(sculptKey(gx + 1, gz)) ?? 0;
  const h01 = sculptedHeights.get(sculptKey(gx, gz + 1)) ?? 0;
  const h11 = sculptedHeights.get(sculptKey(gx + 1, gz + 1)) ?? 0;
  if (h00 === 0 && h10 === 0 && h01 === 0 && h11 === 0) return 0;

  const top = h00 + (h10 - h00) * tx;
  const bot = h01 + (h11 - h01) * tx;
  return top + (bot - top) * tz;
}

/**
 * Continuous, deterministic fantasy terrain height at world coordinates (x, z),
 * layered with flat city/dungeon entrance foundations and real-time player terraforming edits.
 */
export function terrainHeightAt(x: number, z: number, biomeHint?: BiomeWeights): number {
  const continent = fbm2D(x * 0.00072, z * 0.00072, 4, 2.0, 0.52, 17);
  const ridges = ridgedNoise2D(x * 0.0015 + 11.4, z * 0.0015 - 7.1, 4, 91);
  const hills = fbm2D(x * 0.0075, z * 0.0075, 4, 2.05, 0.48, 211);
  const detail = fbm2D(x * 0.036, z * 0.036, 2, 2.1, 0.45, 509);

  const w = biomeHint ?? biomeWeightsAt(x, z);

  // Biome-driven mountain & canyon shaping
  const mountainMask = Math.max(0, (continent + 0.18 + w.frost * 0.28 + w.volcanic * 0.24) * 1.35);
  const mountainHeight =
    Math.pow(ridges, 1.55) * (88 + w.frost * 32 + w.volcanic * 24) * Math.min(1.45, mountainMask);

  const lakeWave = fbm2D(x * 0.0019 - 4.2, z * 0.0019 + 8.6, 3, 2.0, 0.5, 419);
  let baseElevation = continent * 24 + lakeWave * 15 + hills * 11 + detail * 1.8 + 4.8;

  // Volcanic calderas carve dramatic magma basins near low elevations
  if (w.volcanic > 0.25) {
    const caldera = fbm2D(x * 0.0055 + 2.2, z * 0.0055 - 6.3, 3, 2.0, 0.5, 653);
    if (caldera < -0.1) {
      baseElevation -= Math.abs(caldera + 0.1) * 28 * w.volcanic;
    }
  }

  let h = baseElevation + mountainHeight;

  // Scenic starting sanctuary plateau at (0,0) overlooking alpine lake at z = -78
  const distSpawn = Math.hypot(x, z);
  if (distSpawn < 36) {
    const t = Math.max(0, Math.min(1, (distSpawn - 14) / 22));
    const smoothT = t * t * (3 - 2 * t);
    const plateauH = 12.2 + detail * 0.24;
    h = lerp(plateauH, h, smoothT);
  }

  const dxLake = (x - 10) / 58;
  const dzLake = (z + 78) / 46;
  const distLake = Math.hypot(dxLake, dzLake);
  if (distLake < 1.25) {
    const t = Math.max(0, Math.min(1, distLake / 1.25));
    const basin = (1 - t * t * (3 - 2 * t)) * 18;
    h -= basin;
  }

  // Smooth plateau foundations for Surface Cities & Underground Gatehouses
  for (let i = 0; i < WORLD_CITIES.length; i++) {
    const c = WORLD_CITIES[i];
    if (c.tier === 'sky') continue;
    const flatR = c.tier === 'surface' ? c.radius + 8 : 22;
    const blendR = flatR + 24;
    const targetY = c.tier === 'surface' ? c.y : c.entranceY;
    const cx = c.tier === 'surface' ? c.x : c.entranceX;
    const cz = c.tier === 'surface' ? c.z : c.entranceZ;
    const d = Math.hypot(x - cx, z - cz);
    if (d < blendR) {
      const t = Math.max(0, Math.min(1, (d - flatR) / (blendR - flatR)));
      const smoothT = t * t * (3 - 2 * t);
      h = lerp(targetY, h, smoothT);
    }
  }

  // Smooth clearing pads for Underground Maze Dungeon surface crypt portals
  for (let i = 0; i < WORLD_DUNGEONS.length; i++) {
    const dng = WORLD_DUNGEONS[i];
    const flatR = 16;
    const blendR = 36;
    const d = Math.hypot(x - dng.entranceX, z - dng.entranceZ);
    if (d < blendR) {
      const t = Math.max(0, Math.min(1, (d - flatR) / (blendR - flatR)));
      const smoothT = t * t * (3 - 2 * t);
      h = lerp(dng.entranceY, h, smoothT);
    }
  }

  return h + getTerrainDeltaAt(x, z);
}

/**
 * Exact Gerstner wave height matching the water shader in chunks.ts so swimming & splashes stay synced with visible waves.
 */
function evalGerstnerY(x: number, z: number, dirX: number, dirZ: number, steepness: number, wavelength: number, speedScale: number, time: number, stormFactor: number): number {
  const k = 6.2831853 / wavelength;
  const c = Math.sqrt(9.8 / k) * speedScale;
  const len = Math.hypot(dirX, dirZ) || 1;
  const dx = dirX / len;
  const dz = dirZ / len;
  const f = k * (dx * x + dz * z - c * time);
  const st = steepness * (1.0 + stormFactor * 0.85);
  return (st / k) * Math.sin(f);
}

export function waterWaveOffsetAt(x: number, z: number, time: number, stormFactor: number): number {
  return (
    evalGerstnerY(x, z, 1.0, 0.35, 0.13, 18.0, 0.65, time, stormFactor) +
    evalGerstnerY(x, z, -0.6, 0.8, 0.10, 11.0, 0.85, time, stormFactor) +
    evalGerstnerY(x, z, 0.3, -0.95, 0.07, 6.5, 1.05, time, stormFactor) +
    evalGerstnerY(x, z, -0.9, -0.4, 0.05, 3.8, 1.2, time, stormFactor)
  );
}

/**
 * Unified water lookup covering global sea level AND sculpted highland lakes.
 */
export function waterSurfaceAt(
  x: number,
  z: number,
  terrainY: number,
  time: number,
  stormFactor: number,
): { present: boolean; surfaceY: number; depth: number } {
  // Check sculpted highland basins first
  for (let i = 0; i < sculptedWaterBasins.length; i++) {
    const b = sculptedWaterBasins[i];
    const dist = Math.hypot(x - b.x, z - b.z);
    if (dist <= b.radius && terrainY < b.surfaceY - 0.12) {
      const wave = waterWaveOffsetAt(x, z, time, stormFactor) * 0.35;
      const surfaceY = b.surfaceY + wave;
      return {
        present: true,
        surfaceY,
        depth: Math.max(0, surfaceY - terrainY),
      };
    }
  }

  if (terrainY < WATER_LEVEL - 0.12 && !isLavaAt(x, z, terrainY)) {
    const surfaceY = WATER_LEVEL + waterWaveOffsetAt(x, z, time, stormFactor);
    return {
      present: true,
      surfaceY,
      depth: Math.max(0, surfaceY - terrainY),
    };
  }

  return { present: false, surfaceY: WATER_LEVEL, depth: 0 };
}

/**
 * Returns true if (x, z) lies inside an active volcanic magma basin or sculpted lava crater.
 */
export function isLavaAt(x: number, z: number, heightHint?: number): boolean {
  const h = heightHint ?? terrainHeightAt(x, z);
  for (let i = 0; i < sculptedLavaCenters.length; i++) {
    const c = sculptedLavaCenters[i];
    if (Math.hypot(x - c.x, z - c.z) <= c.r && h <= WATER_LEVEL + 0.45) {
      return true;
    }
  }
  const w = biomeWeightsAt(x, z);
  if (w.volcanic <= 0.42) return false;
  return h <= WATER_LEVEL + 0.35;
}

/**
 * Returns approximate slope (0 = flat, 1 = vertical cliff) for biome texturing & tree placement.
 */
export function terrainSlopeAt(x: number, z: number, hCenter?: number, biomeHint?: BiomeWeights): number {
  const eps = 1.25;
  const w = biomeHint ?? biomeWeightsAt(x, z);
  const h0 = hCenter ?? terrainHeightAt(x, z, w);
  const hx = terrainHeightAt(x + eps, z, w);
  const hz = terrainHeightAt(x, z + eps, w);
  const dx = (hx - h0) / eps;
  const dz = (hz - h0) / eps;
  const gradMag = Math.hypot(dx, dz);
  return gradMag / Math.sqrt(1 + gradMag * gradMag);
}

const BEACON_PREFIXES = [
  'Аэрион',
  'Вальдор',
  'Сильмарис',
  'Келендра',
  'Таргос',
  'Люминар',
  'Оровель',
  'Драконис',
  'Звездный',
  'Соларион',
  'Митриэль',
  'Нордгар',
];

const BEACON_SUFFIXES = [
  'Предел',
  'Пик',
  'Утёс',
  'Шпиль',
  'Свод',
  'Алтарный Камень',
  'Край Облаков',
  'Святилище',
];

export function beaconForCell(gx: number, gz: number): BeaconSite | null {
  if (gx === 0 && gz === 0) {
    const bx = 54;
    const bz = -118;
    const by = Math.max(WATER_LEVEL + 3.5, terrainHeightAt(bx, bz));
    return {
      id: 'beacon_0_0',
      gx,
      gz,
      x: bx,
      y: by,
      z: bz,
      name: 'Маяк Первого Завета',
    };
  }

  const rx = hash2D(gx, gz, 881);
  const rz = hash2D(gx, gz, 991);
  const baseX = gx * BEACON_CELL_SIZE + (0.2 + rx * 0.6) * BEACON_CELL_SIZE;
  const baseZ = gz * BEACON_CELL_SIZE + (0.2 + rz * 0.6) * BEACON_CELL_SIZE;

  let bestX = baseX;
  let bestZ = baseZ;
  let bestH = terrainHeightAt(bestX, bestZ);
  if (bestH < WATER_LEVEL + 2.5) {
    for (let step = 1; step <= 6; step++) {
      const angle = step * 1.15;
      const rad = step * 18;
      const tx = baseX + Math.cos(angle) * rad;
      const tz = baseZ + Math.sin(angle) * rad;
      const th = terrainHeightAt(tx, tz);
      if (th > bestH) {
        bestH = th;
        bestX = tx;
        bestZ = tz;
      }
    }
  }

  const finalY = Math.max(WATER_LEVEL + 2.2, bestH);
  const pIdx = Math.floor(hash2D(gx, gz, 313) * BEACON_PREFIXES.length);
  const sIdx = Math.floor(hash2D(gx, gz, 617) * BEACON_SUFFIXES.length);

  return {
    id: `beacon_${gx}_${gz}`,
    gx,
    gz,
    x: bestX,
    y: finalY,
    z: bestZ,
    name: `${BEACON_PREFIXES[pIdx]} · ${BEACON_SUFFIXES[sIdx]}`,
  };
}

export function getNearbyBeacons(x: number, z: number, cellRadius = 2): BeaconSite[] {
  const cgx = Math.floor(x / BEACON_CELL_SIZE);
  const cgz = Math.floor(z / BEACON_CELL_SIZE);
  const list: BeaconSite[] = [];
  for (let dx = -cellRadius; dx <= cellRadius; dx++) {
    for (let dz = -cellRadius; dz <= cellRadius; dz++) {
      const b = beaconForCell(cgx + dx, cgz + dz);
      if (b) list.push(b);
    }
  }
  return list;
}

export interface FloatingIslandSite {
  id: string;
  cx: number;
  cz: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  topY: number;
}

/**
 * Deterministic floating sky island descriptor per chunk so both rendering and
 * player/dragon landing collision agree on exact coordinates and radius.
 */
export function floatingIslandForChunk(cx: number, cz: number): FloatingIslandSite | null {
  const islandRoll = hash2D(cx, cz, 4447);
  if (!(islandRoll > 0.72 || (cx === 0 && cz === -2))) {
    return null;
  }
  const startX = cx * CHUNK_SIZE;
  const startZ = cz * CHUNK_SIZE;
  const x = startX + CHUNK_SIZE * (0.3 + hash2D(cx, cz, 121) * 0.4);
  const z = startZ + CHUNK_SIZE * (0.3 + hash2D(cx, cz, 232) * 0.4);
  const y = 66 + hash2D(cx, cz, 343) * 30;
  const radius = 9 + hash2D(cx, cz, 454) * 6;
  return {
    id: `island_${cx}_${cz}`,
    cx,
    cz,
    x,
    y,
    z,
    radius,
    topY: y + 1.2,
  };
}
