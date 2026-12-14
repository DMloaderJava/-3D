import * as THREE from 'three';

const CELL_SIZE = 0.85;
const TEX_SIZE = 128; // 108.8m x 108.8m active GPU window matching TrampleTrailMap
const MAX_CELLS = 90000;
const GRID_OFFSET = 1048576;
const GRID_STRIDE = 2097152;

interface SurfaceCell {
  scorch: number; // R: charred earth / fire burn (0..1)
  frost: number; // G: crystalline frost / ice glaze (0..1)
  magma: number; // B: molten crater rim glow (0..1)
}

function packKey(gx: number, gz: number): number {
  return (gx + GRID_OFFSET) * GRID_STRIDE + (gz + GRID_OFFSET);
}

/**
 * Persistent world-space elemental surface overlay map.
 * Tracks dragonfire scorch, frost nova ice patches, and volcanic crater magma edges.
 */
export class SurfaceEffectsMap {
  public readonly texture: THREE.DataTexture;
  public readonly uOrigin = {
    value: new THREE.Vector2(-TEX_SIZE * CELL_SIZE * 0.5, -TEX_SIZE * CELL_SIZE * 0.5),
  };
  public readonly uSpan = { value: TEX_SIZE * CELL_SIZE };

  private readonly data: Uint8Array;
  private readonly cells = new Map<number, SurfaceCell>();

  private windowStartGx = -TEX_SIZE / 2;
  private windowStartGz = -TEX_SIZE / 2;
  private windowInitialized = false;

  constructor() {
    this.data = new Uint8Array(TEX_SIZE * TEX_SIZE * 4);
    this.resetNeutral();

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

  private resetNeutral(): void {
    for (let i = 0; i < TEX_SIZE * TEX_SIZE; i++) {
      const idx = i * 4;
      this.data[idx] = 0;
      this.data[idx + 1] = 0;
      this.data[idx + 2] = 0;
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
    this.resetNeutral();
    for (let tz = 0; tz < TEX_SIZE; tz++) {
      const gz = this.windowStartGz + tz;
      for (let tx = 0; tx < TEX_SIZE; tx++) {
        const gx = this.windowStartGx + tx;
        const entry = this.cells.get(packKey(gx, gz));
        if (entry) {
          const idx = (tz * TEX_SIZE + tx) * 4;
          this.data[idx] = Math.round(entry.scorch * 255);
          this.data[idx + 1] = Math.round(entry.frost * 255);
          this.data[idx + 2] = Math.round(entry.magma * 255);
        }
      }
    }
    this.texture.needsUpdate = true;
  }

  public stampEffect(
    worldX: number,
    worldZ: number,
    radiusMeters: number,
    kind: 'scorch' | 'frost' | 'magma',
    strength = 1.0,
  ): void {
    const minGx = Math.floor((worldX - radiusMeters) / CELL_SIZE);
    const maxGx = Math.ceil((worldX + radiusMeters) / CELL_SIZE);
    const minGz = Math.floor((worldZ - radiusMeters) / CELL_SIZE);
    const maxGz = Math.ceil((worldZ + radiusMeters) / CELL_SIZE);

    let dirty = false;

    for (let gz = minGz; gz <= maxGz; gz++) {
      const cz = (gz + 0.5) * CELL_SIZE;
      const dz = cz - worldZ;
      for (let gx = minGx; gx <= maxGx; gx++) {
        const cx = (gx + 0.5) * CELL_SIZE;
        const dx = cx - worldX;
        const dist = Math.hypot(dx, dz);
        if (dist > radiusMeters) continue;

        const falloff = 1 - dist / radiusMeters;
        const amt = Math.min(1, falloff * falloff * 1.35 * strength);
        if (amt <= 0.03) continue;

        const key = packKey(gx, gz);
        const existing = this.cells.get(key);
        if (!existing && this.cells.size >= MAX_CELLS) {
          const oldest = this.cells.keys().next().value;
          if (oldest !== undefined) this.cells.delete(oldest);
        }

        const cell: SurfaceCell = existing ?? { scorch: 0, frost: 0, magma: 0 };
        if (kind === 'scorch') {
          cell.scorch = Math.max(cell.scorch, amt);
          cell.frost = Math.max(0, cell.frost - amt * 0.9);
        } else if (kind === 'frost') {
          cell.frost = Math.max(cell.frost, amt);
          cell.scorch = Math.max(0, cell.scorch - amt * 0.4);
          cell.magma = Math.max(0, cell.magma - amt * 0.95);
        } else {
          cell.magma = Math.max(cell.magma, amt);
          cell.scorch = Math.max(cell.scorch, Math.min(1, amt * 0.85));
          cell.frost = 0;
        }
        this.cells.set(key, cell);

        const tx = gx - this.windowStartGx;
        const tz = gz - this.windowStartGz;
        if (tx >= 0 && tx < TEX_SIZE && tz >= 0 && tz < TEX_SIZE) {
          const idx = (tz * TEX_SIZE + tx) * 4;
          this.data[idx] = Math.round(cell.scorch * 255);
          this.data[idx + 1] = Math.round(cell.frost * 255);
          this.data[idx + 2] = Math.round(cell.magma * 255);
          dirty = true;
        }
      }
    }

    if (dirty) {
      this.texture.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.cells.clear();
    this.texture.dispose();
  }
}
