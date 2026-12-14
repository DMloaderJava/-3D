import * as THREE from 'three';

const CELL_SIZE = 0.85; // 85cm world grid per trample texel -> crisp foot-width trail
const TEX_SIZE = 128; // Power-of-two 128x128 -> 108.8m x 108.8m active GPU trample window
const MAX_PERSISTENT_CELLS = 140000;
const GRID_OFFSET = 1048576;
const GRID_STRIDE = 2097152;

interface TrampleCell {
  amount: number; // 0..1 flattened factor
  dirX: number; // -1..1 bend X
  dirZ: number; // -1..1 bend Z
}

function packKey(gx: number, gz: number): number {
  return (gx + GRID_OFFSET) * GRID_STRIDE + (gz + GRID_OFFSET);
}

/**
 * Persistent world-space trample map.
 * Records where the player walks or the dragon lands/skims, keeping grass flattened
 * and slightly bent along the movement vector to form visible trails.
 */
export class TrampleTrailMap {
  public readonly texture: THREE.DataTexture;
  public readonly uOrigin = { value: new THREE.Vector2(-TEX_SIZE * CELL_SIZE * 0.5, -TEX_SIZE * CELL_SIZE * 0.5) };
  public readonly uSpan = { value: TEX_SIZE * CELL_SIZE };

  private readonly data: Uint8Array;
  private readonly cells = new Map<number, TrampleCell>();

  private windowStartGx = -TEX_SIZE / 2;
  private windowStartGz = -TEX_SIZE / 2;
  private windowInitialized = false;

  constructor() {
    this.data = new Uint8Array(TEX_SIZE * TEX_SIZE * 4);
    this.resetDataNeutral();

    this.texture = new THREE.DataTexture(
      this.data,
      TEX_SIZE,
      TEX_SIZE,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    );
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
  }

  private resetDataNeutral(): void {
    for (let i = 0; i < TEX_SIZE * TEX_SIZE; i++) {
      const idx = i * 4;
      this.data[idx] = 0;
      this.data[idx + 1] = 128;
      this.data[idx + 2] = 128;
      this.data[idx + 3] = 255;
    }
  }

  public updateWindowCenter(worldX: number, worldZ: number): void {
    const centerGx = Math.round(worldX / CELL_SIZE);
    const centerGz = Math.round(worldZ / CELL_SIZE);
    const targetStartGx = centerGx - Math.floor(TEX_SIZE / 2);
    const targetStartGz = centerGz - Math.floor(TEX_SIZE / 2);

    if (
      !this.windowInitialized ||
      Math.abs(targetStartGx - this.windowStartGx) >= 12 ||
      Math.abs(targetStartGz - this.windowStartGz) >= 12
    ) {
      this.windowStartGx = targetStartGx;
      this.windowStartGz = targetStartGz;
      this.windowInitialized = true;
      this.uOrigin.value.set(this.windowStartGx * CELL_SIZE, this.windowStartGz * CELL_SIZE);
      this.rebuildTextureWindow();
    }
  }

  private rebuildTextureWindow(): void {
    this.resetDataNeutral();
    for (let tz = 0; tz < TEX_SIZE; tz++) {
      const gz = this.windowStartGz + tz;
      for (let tx = 0; tx < TEX_SIZE; tx++) {
        const gx = this.windowStartGx + tx;
        const entry = this.cells.get(packKey(gx, gz));
        if (entry) {
          const idx = (tz * TEX_SIZE + tx) * 4;
          this.data[idx] = Math.round(entry.amount * 255);
          this.data[idx + 1] = Math.round((entry.dirX * 0.5 + 0.5) * 255);
          this.data[idx + 2] = Math.round((entry.dirZ * 0.5 + 0.5) * 255);
        }
      }
    }
    this.texture.needsUpdate = true;
  }

  /**
   * Stamps a persistent flattened imprint into the grass & soil at (worldX, worldZ).
   * Returns true if new grass cells were freshly trampled (useful for triggering rustle audio).
   */
  public stamp(
    worldX: number,
    worldZ: number,
    radiusMeters: number,
    strength = 1.0,
    dirX = 0,
    dirZ = 0,
  ): boolean {
    const minGx = Math.floor((worldX - radiusMeters) / CELL_SIZE);
    const maxGx = Math.ceil((worldX + radiusMeters) / CELL_SIZE);
    const minGz = Math.floor((worldZ - radiusMeters) / CELL_SIZE);
    const maxGz = Math.ceil((worldZ + radiusMeters) / CELL_SIZE);

    const dirLen = Math.hypot(dirX, dirZ);
    const ndx = dirLen > 0.001 ? dirX / dirLen : 0;
    const ndz = dirLen > 0.001 ? dirZ / dirLen : 0;

    let newlyTrampled = false;
    let texDirty = false;

    for (let gz = minGz; gz <= maxGz; gz++) {
      const cellCenterZ = (gz + 0.5) * CELL_SIZE;
      const dz = cellCenterZ - worldZ;
      for (let gx = minGx; gx <= maxGx; gx++) {
        const cellCenterX = (gx + 0.5) * CELL_SIZE;
        const dx = cellCenterX - worldX;
        const dist = Math.hypot(dx, dz);
        if (dist > radiusMeters) continue;

        const falloff = 1 - dist / radiusMeters;
        const targetAmt = Math.min(1, falloff * falloff * 1.45 * strength);
        if (targetAmt <= 0.04) continue;

        const key = packKey(gx, gz);
        const existing = this.cells.get(key);
        const prevAmt = existing ? existing.amount : 0;
        const nextAmt = Math.max(prevAmt, targetAmt);

        // Blend radial outward scatter with movement vector
        const radLen = dist > 0.001 ? dist : 1;
        const outX = dx / radLen;
        const outZ = dz / radLen;
        const bx = dirLen > 0.001 ? ndx * 0.65 + outX * 0.35 : outX;
        const bz = dirLen > 0.001 ? ndz * 0.65 + outZ * 0.35 : outZ;
        const bLen = Math.hypot(bx, bz) || 1;

        if (nextAmt > prevAmt + 0.02 || !existing) {
          if (prevAmt < 0.35 && nextAmt >= 0.35) {
            newlyTrampled = true;
          }

          if (!existing && this.cells.size >= MAX_PERSISTENT_CELLS) {
            const oldestKey = this.cells.keys().next().value;
            if (oldestKey !== undefined) {
              this.cells.delete(oldestKey);
            }
          }

          const cell: TrampleCell = existing ?? { amount: 0, dirX: 0, dirZ: 0 };
          cell.amount = nextAmt;
          cell.dirX = bx / bLen;
          cell.dirZ = bz / bLen;
          this.cells.set(key, cell);

          const tx = gx - this.windowStartGx;
          const tz = gz - this.windowStartGz;
          if (tx >= 0 && tx < TEX_SIZE && tz >= 0 && tz < TEX_SIZE) {
            const idx = (tz * TEX_SIZE + tx) * 4;
            this.data[idx] = Math.round(cell.amount * 255);
            this.data[idx + 1] = Math.round((cell.dirX * 0.5 + 0.5) * 255);
            this.data[idx + 2] = Math.round((cell.dirZ * 0.5 + 0.5) * 255);
            texDirty = true;
          }
        }
      }
    }

    if (texDirty) {
      this.texture.needsUpdate = true;
    }

    return newlyTrampled;
  }

  public dispose(): void {
    this.cells.clear();
    this.texture.dispose();
  }
}
