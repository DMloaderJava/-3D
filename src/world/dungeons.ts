import * as THREE from 'three';
import { CombatAndGuardsManager } from './combatAndGuards';
import { hash2D } from './noise';
import { ProceduralTextures } from './textures';
import { DungeonSpec, WORLD_DUNGEONS } from './worldSites';

export interface DungeonPortal {
  dungeonId: string;
  dungeonName: string;
  direction: 'enter' | 'exit';
  x: number;
  y: number;
  z: number;
  destX: number;
  destY: number;
  destZ: number;
  padMesh: THREE.Mesh;
}

interface MazeBoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
}

interface FloorTrap {
  x: number;
  y: number;
  z: number;
  radius: number;
  phase: number;
  cooldown: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
}

interface DungeonRuneAltar {
  dungeonId: string;
  runeId: string;
  x: number;
  y: number;
  z: number;
  unlocked: boolean;
  collected: boolean;
  group: THREE.Group;
  ring: THREE.Mesh;
  wardDome: THREE.Mesh;
}

export class DungeonMazeManager {
  public readonly root = new THREE.Group();
  public readonly portals: DungeonPortal[] = [];

  private readonly wallColliders: MazeBoxCollider[] = [];
  private readonly floorTraps: FloorTrap[] = [];
  private readonly dungeonRunes: DungeonRuneAltar[] = [];
  private readonly collectedRuneIds: Set<string>;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private readonly cryptStoneMat: THREE.MeshStandardMaterial;
  private readonly floorSlateMat: THREE.MeshStandardMaterial;
  private readonly torchMat: THREE.MeshBasicMaterial;
  private readonly portalEnterMat: THREE.MeshStandardMaterial;
  private readonly portalExitMat: THREE.MeshStandardMaterial;
  private readonly runeCoreMat: THREE.MeshStandardMaterial;
  private readonly runeRingMat: THREE.MeshStandardMaterial;
  private readonly wardMat: THREE.MeshBasicMaterial;

  constructor(
    textures: ProceduralTextures,
    combat: CombatAndGuardsManager,
    collectedRuneIds: Set<string>,
    isSoftwareGl: boolean,
  ) {
    this.collectedRuneIds = collectedRuneIds;

    this.cryptStoneMat = new THREE.MeshStandardMaterial({
      map: textures.rock,
      normalMap: textures.rockNormal,
      roughnessMap: textures.rockRoughness,
      color: 0x454b58,
      roughness: 0.9,
      metalness: 0.14,
    });
    this.floorSlateMat = new THREE.MeshStandardMaterial({
      map: textures.runeStone,
      normalMap: textures.runeStoneNormal,
      color: 0x353b45,
      roughness: 0.86,
      metalness: 0.18,
    });
    this.torchMat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
    this.portalEnterMat = new THREE.MeshStandardMaterial({
      color: 0xa78bfa,
      emissive: 0x7c3aed,
      emissiveIntensity: 2.1,
      roughness: 0.2,
    });
    this.portalExitMat = new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: 0x06b6d4,
      emissiveIntensity: 2.0,
      roughness: 0.2,
    });
    this.runeCoreMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.4,
      roughness: 0.16,
      metalness: 0.65,
    });
    this.runeRingMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.7,
      roughness: 0.2,
    });
    this.wardMat = new THREE.MeshBasicMaterial({
      color: 0xf87171,
      wireframe: true,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });

    this.disposables.push(
      this.cryptStoneMat,
      this.floorSlateMat,
      this.torchMat,
      this.portalEnterMat,
      this.portalExitMat,
      this.runeCoreMat,
      this.runeRingMat,
      this.wardMat,
    );

    for (const dng of WORLD_DUNGEONS) {
      this.buildDungeonSite(dng, combat, isSoftwareGl);
    }
  }

  private addGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.disposables.push(g);
    return g;
  }

  private generateMazeGrid(n: number, seed: number): number[][] {
    // 1 = solid stone wall, 0 = walkable corridor
    const grid: number[][] = Array.from({ length: n }, () => Array<number>(n).fill(1));
    let rng = seed;
    const nextRand = () => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng / 4294967296;
    };

    const stack: Array<[number, number]> = [[1, 1]];
    grid[1][1] = 0;

    const dirs: Array<[number, number]> = [
      [0, -2],
      [2, 0],
      [0, 2],
      [-2, 0],
    ];

    while (stack.length > 0) {
      const [cx, cz] = stack[stack.length - 1];
      const candidates: Array<[number, number, number, number]> = [];
      for (const [dx, dz] of dirs) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx > 0 && nx < n - 1 && nz > 0 && nz < n - 1 && grid[nz][nx] === 1) {
          candidates.push([nx, nz, cx + dx / 2, cz + dz / 2]);
        }
      }
      if (candidates.length === 0) {
        stack.pop();
      } else {
        const pick = candidates[Math.floor(nextRand() * candidates.length)];
        grid[pick[3]][pick[2]] = 0;
        grid[pick[1]][pick[0]] = 0;
        stack.push([pick[0], pick[1]]);
      }
    }

    // Carve small Boss Chamber around (n - 2, n - 2) and add 2 extra loops so maze feels playable
    for (let z = n - 3; z <= n - 2; z++) {
      for (let x = n - 3; x <= n - 2; x++) {
        grid[z][x] = 0;
      }
    }
    for (let i = 0; i < 4; i++) {
      const rx = 2 + Math.floor(nextRand() * (n - 4));
      const rz = 2 + Math.floor(nextRand() * (n - 4));
      if ((rx % 2 === 1 || rz % 2 === 1) && rx > 0 && rz > 0 && rx < n - 1 && rz < n - 1) {
        grid[rz][rx] = 0;
      }
    }

    return grid;
  }

  private buildDungeonSite(
    dng: DungeonSpec,
    combat: CombatAndGuardsManager,
    isSoftwareGl: boolean,
  ): void {
    // 1. Surface Stone Crypt Portal Gatehouse
    const surf = new THREE.Group();
    surf.position.set(dng.entranceX, dng.entranceY, dng.entranceZ);
    this.root.add(surf);

    const plinth = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(6.5, 7.6, 0.75, 10)), this.cryptStoneMat);
    plinth.position.y = 0.25;
    surf.add(plinth);

    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(1.5, 5.4, 1.5)), this.cryptStoneMat);
      pillar.position.set(side * 3.2, 2.7, -1.6);
      pillar.castShadow = !isSoftwareGl;
      surf.add(pillar);
      const px = dng.entranceX + side * 3.2;
      const py = dng.entranceY + 2.7;
      const pz = dng.entranceZ - 1.6;
      this.wallColliders.push({
        minX: px - 0.75,
        maxX: px + 0.75,
        minY: py - 2.7,
        maxY: py + 2.7,
        minZ: pz - 0.75,
        maxZ: pz + 0.75,
      });
    }
    const arch = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(8.4, 1.5, 2.0)), this.cryptStoneMat);
    arch.position.set(0, 5.6, -1.6);
    surf.add(arch);

    const enterPad = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(2.1, 2.4, 0.25, 20)), this.portalEnterMat);
    enterPad.position.set(0, 0.65, 0);
    surf.add(enterPad);

    // 2. Subterranean Maze Structure
    const grid = this.generateMazeGrid(dng.gridSize, dng.seed);
    const totalSpan = dng.gridSize * dng.cellSize;
    const halfSpan = totalSpan * 0.5;
    const wallH = 6.2;

    const mazeGroup = new THREE.Group();
    mazeGroup.position.set(dng.mazeCenterX, dng.mazeFloorY, dng.mazeCenterZ);
    this.root.add(mazeGroup);

    // Sealed Floor & Ceiling Slabs
    const floor = new THREE.Mesh(
      this.addGeo(new THREE.BoxGeometry(totalSpan + 6, 1.4, totalSpan + 6)),
      this.floorSlateMat,
    );
    floor.position.y = -0.7;
    floor.receiveShadow = !isSoftwareGl;
    mazeGroup.add(floor);

    const ceiling = new THREE.Mesh(
      this.addGeo(new THREE.BoxGeometry(totalSpan + 6, 1.4, totalSpan + 6)),
      this.cryptStoneMat,
    );
    ceiling.position.y = wallH + 0.7;
    mazeGroup.add(ceiling);

    const cellToWorld = (gx: number, gz: number) => ({
      x: dng.mazeCenterX - halfSpan + (gx + 0.5) * dng.cellSize,
      z: dng.mazeCenterZ - halfSpan + (gz + 0.5) * dng.cellSize,
      lx: -halfSpan + (gx + 0.5) * dng.cellSize,
      lz: -halfSpan + (gz + 0.5) * dng.cellSize,
    });

    const wallGeo = this.addGeo(new THREE.BoxGeometry(dng.cellSize, wallH, dng.cellSize));
    const torchGeo = this.addGeo(new THREE.SphereGeometry(0.22, 6, 6));
    const trapGeo = this.addGeo(new THREE.CylinderGeometry(1.75, 1.85, 0.08, 16));

    let openCount = 0;
    for (let gz = 0; gz < dng.gridSize; gz++) {
      for (let gx = 0; gx < dng.gridSize; gx++) {
        const pos = cellToWorld(gx, gz);
        if (grid[gz][gx] === 1) {
          const wall = new THREE.Mesh(wallGeo, this.cryptStoneMat);
          wall.position.set(pos.lx, wallH * 0.5, pos.lz);
          mazeGroup.add(wall);
          this.wallColliders.push({
            minX: pos.x - dng.cellSize * 0.5,
            maxX: pos.x + dng.cellSize * 0.5,
            minZ: pos.z - dng.cellSize * 0.5,
            maxZ: pos.z + dng.cellSize * 0.5,
            minY: dng.mazeFloorY - 1,
            maxY: dng.mazeFloorY + wallH,
          });
        } else {
          openCount++;
          const isStart = gx === 1 && gz === 1;
          const isBossRoom = gx >= dng.gridSize - 3 && gz >= dng.gridSize - 3;

          if (openCount % 4 === 0) {
            const torch = new THREE.Mesh(torchGeo, this.torchMat);
            torch.position.set(pos.lx, 3.8, pos.lz);
            mazeGroup.add(torch);
            if (!isSoftwareGl && openCount % 12 === 0) {
              const pt = new THREE.PointLight(0xffa94d, 10, 22, 1.5);
              pt.position.set(pos.lx, 4.2, pos.lz);
              mazeGroup.add(pt);
            }
          }

          // Floor Rune Traps in mid corridors
          if (!isStart && !isBossRoom && hash2D(gx + dng.seed, gz, 519) > 0.84) {
            const tMat = new THREE.MeshBasicMaterial({ color: 0xf87171, transparent: true, opacity: 0.72 });
            this.disposables.push(tMat);
            const tMesh = new THREE.Mesh(trapGeo, tMat);
            tMesh.position.set(pos.lx, 0.05, pos.lz);
            mazeGroup.add(tMesh);
            this.floorTraps.push({
              x: pos.x,
              y: dng.mazeFloorY,
              z: pos.z,
              radius: 1.85,
              phase: hash2D(gx, gz, 99) * Math.PI * 2,
              cooldown: 0,
              mesh: tMesh,
              mat: tMat,
            });
          }

          // Corridor Guardians (Knights & Mages)
          if (!isStart && !isBossRoom && hash2D(gx, gz + dng.seed, 811) > 0.83) {
            combat.spawnUnit({
              id: `dng_guard_${dng.id}_${gx}_${gz}`,
              faction: 'dungeon_guardian',
              archetype: openCount % 2 === 0 ? 'knight' : 'mage',
              dungeonId: dng.id,
              x: pos.x,
              y: dng.mazeFloorY,
              z: pos.z,
              patrolRadius: 2.2,
              isSoftwareGl,
            });
          }
        }
      }
    }

    // Entry Chamber Return Portal at (1, 1)
    const startCell = cellToWorld(1, 1);
    const exitPad = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(1.9, 2.2, 0.25, 20)), this.portalExitMat);
    exitPad.position.set(startCell.lx, 0.12, startCell.lz);
    mazeGroup.add(exitPad);

    this.portals.push({
      dungeonId: dng.id,
      dungeonName: dng.name,
      direction: 'enter',
      x: dng.entranceX,
      y: dng.entranceY + 0.65,
      z: dng.entranceZ,
      destX: startCell.x,
      destY: dng.mazeFloorY + 1.85,
      destZ: startCell.z,
      padMesh: enterPad,
    });
    this.portals.push({
      dungeonId: dng.id,
      dungeonName: dng.name,
      direction: 'exit',
      x: startCell.x,
      y: dng.mazeFloorY,
      z: startCell.z,
      destX: dng.entranceX,
      destY: dng.entranceY + 2.3,
      destZ: dng.entranceZ + 4.8,
      padMesh: exitPad,
    });

    // Boss Chamber Warden & Vault Rune at (n - 2, n - 2)
    const bossCell = cellToWorld(dng.gridSize - 2, dng.gridSize - 2);
    const bossCollected = this.collectedRuneIds.has(dng.runeId);

    const rGroup = new THREE.Group();
    rGroup.position.set(bossCell.lx, 1.5, bossCell.lz);
    const core = new THREE.Mesh(this.addGeo(new THREE.OctahedronGeometry(0.68, 0)), this.runeCoreMat);
    const ring = new THREE.Mesh(this.addGeo(new THREE.TorusGeometry(1.18, 0.09, 8, 24)), this.runeRingMat);
    const wardDome = new THREE.Mesh(this.addGeo(new THREE.OctahedronGeometry(2.15, 1)), this.wardMat);
    rGroup.add(core, ring, wardDome);
    rGroup.visible = !bossCollected;
    mazeGroup.add(rGroup);

    if (!isSoftwareGl) {
      const bossLight = new THREE.PointLight(0xf59e0b, 16, 26, 1.4);
      bossLight.position.set(bossCell.lx, 4.4, bossCell.lz);
      mazeGroup.add(bossLight);
    }

    this.dungeonRunes.push({
      dungeonId: dng.id,
      runeId: dng.runeId,
      x: bossCell.x,
      y: dng.mazeFloorY,
      z: bossCell.z,
      unlocked: false,
      collected: bossCollected,
      group: rGroup,
      ring,
      wardDome,
    });

    if (!bossCollected) {
      combat.spawnUnit({
        id: `dng_boss_${dng.id}`,
        faction: 'dungeon_guardian',
        archetype: 'warden',
        dungeonId: dng.id,
        runeId: dng.runeId,
        isBoss: true,
        x: bossCell.x - 2.6,
        y: dng.mazeFloorY,
        z: bossCell.z - 2.6,
        patrolRadius: 2.8,
        isSoftwareGl,
      });
    }
  }

  public unlockDungeonRune(dungeonId: string): void {
    const r = this.dungeonRunes.find((dr) => dr.dungeonId === dungeonId);
    if (r) {
      r.unlocked = true;
      r.wardDome.visible = false;
    }
  }

  public tryCollectDungeonRune(x: number, y: number, z: number): { status: 'none' | 'locked' | 'collected'; id?: string } {
    for (const r of this.dungeonRunes) {
      if (r.collected) continue;
      if (Math.hypot(r.x - x, r.z - z) < 4.0 && Math.abs(r.y + 1.5 - y) < 4.5) {
        if (!r.unlocked) return { status: 'locked', id: r.runeId };
        r.collected = true;
        r.group.visible = false;
        this.collectedRuneIds.add(r.runeId);
        return { status: 'collected', id: r.runeId };
      }
    }
    return { status: 'none' };
  }

  public getNearestPortal(x: number, y: number, z: number, maxDist = 4.2): DungeonPortal | null {
    let best: DungeonPortal | null = null;
    let bestD = maxDist;
    for (const p of this.portals) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestD && Math.abs(p.y + 1.2 - y) < 4.5) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  public getWalkableFloorAt(x: number, y: number, z: number): number | null {
    for (const dng of WORLD_DUNGEONS) {
      if (y < dng.mazeFloorY - 4 || y > dng.mazeFloorY + 9) continue;
      const halfSpan = dng.gridSize * dng.cellSize * 0.5 + 3;
      if (Math.abs(x - dng.mazeCenterX) <= halfSpan && Math.abs(z - dng.mazeCenterZ) <= halfSpan) {
        return dng.mazeFloorY;
      }
    }
    return null;
  }

  public getDungeonAt(x: number, y: number, z: number): DungeonSpec | null {
    for (const dng of WORLD_DUNGEONS) {
      if (y < dng.mazeFloorY - 4 || y > dng.mazeFloorY + 9) continue;
      const halfSpan = dng.gridSize * dng.cellSize * 0.5 + 3;
      if (Math.abs(x - dng.mazeCenterX) <= halfSpan && Math.abs(z - dng.mazeCenterZ) <= halfSpan) {
        return dng;
      }
    }
    return null;
  }

  public resolveHorizontalCollision(pos: THREE.Vector3, radius: number): void {
    const feetY = pos.y - 1.55;
    const headY = pos.y + 0.12;
    for (let i = 0; i < this.wallColliders.length; i++) {
      const b = this.wallColliders[i];
      if (headY < b.minY || feetY > b.maxY) continue;
      const minX = b.minX - radius;
      const maxX = b.maxX + radius;
      const minZ = b.minZ - radius;
      const maxZ = b.maxZ + radius;
      if (pos.x > minX && pos.x < maxX && pos.z > minZ && pos.z < maxZ) {
        const dl = pos.x - minX;
        const dr = maxX - pos.x;
        const dt = pos.z - minZ;
        const db = maxZ - pos.z;
        const m = Math.min(dl, dr, dt, db);
        if (m === dl) pos.x = minX;
        else if (m === dr) pos.x = maxX;
        else if (m === dt) pos.z = minZ;
        else pos.z = maxZ;
      }
    }
  }

  public isPointBlocked(x: number, y: number, z: number, pad = 0.25): boolean {
    for (let i = 0; i < this.wallColliders.length; i++) {
      const b = this.wallColliders[i];
      if (
        x >= b.minX - pad &&
        x <= b.maxX + pad &&
        y >= b.minY - pad &&
        y <= b.maxY + pad &&
        z >= b.minZ - pad &&
        z <= b.maxZ + pad
      ) {
        return true;
      }
    }
    return false;
  }

  public update(dt: number, elapsed: number, playerPos: THREE.Vector3): { trapDamage: number } {
    let trapDamage = 0;

    for (const p of this.portals) {
      p.padMesh.rotation.y = elapsed * 1.1;
    }

    for (const r of this.dungeonRunes) {
      if (r.collected) continue;
      r.group.position.y = 1.5 + Math.sin(elapsed * 2.2) * 0.2;
      r.group.rotation.y = elapsed * 1.1;
      r.ring.rotation.z = elapsed * 1.6;
      r.wardDome.visible = !r.unlocked;
      r.wardDome.rotation.y = -elapsed * 0.7;
    }

    for (const trap of this.floorTraps) {
      if (trap.cooldown > 0) trap.cooldown -= dt;
      const pulse = Math.sin(elapsed * 3.2 + trap.phase) * 0.5 + 0.5;
      const armed = pulse > 0.38;
      trap.mat.color.setHex(armed ? 0xf87171 : 0x78350f);
      trap.mat.opacity = armed ? 0.85 : 0.32;

      if (
        armed &&
        trap.cooldown <= 0 &&
        Math.hypot(playerPos.x - trap.x, playerPos.z - trap.z) <= trap.radius &&
        Math.abs(playerPos.y - 1.62 - trap.y) < 1.8
      ) {
        trap.cooldown = 1.6;
        trapDamage += 14;
      }
    }

    return { trapDamage };
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
