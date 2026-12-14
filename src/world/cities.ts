import * as THREE from 'three';
import { NpcArchetype } from '../audio/voiceDialogue';
import { terrainHeightAt } from './noise';
import { ProceduralTextures } from './textures';
import { CityNpcSpec, CitySpec, SANCTUARY_NPC, WORLD_CITIES } from './worldSites';

export interface CityNpcInstance {
  spec: CityNpcSpec;
  cityId: string;
  cityName: string;
  x: number;
  y: number;
  z: number;
  group: THREE.Group;
  ring: THREE.Mesh;
}

export interface CityLiftPortal {
  cityId: string;
  cityName: string;
  direction: 'down' | 'up';
  x: number;
  y: number;
  z: number;
  destX: number;
  destY: number;
  destZ: number;
  padMesh: THREE.Mesh;
}

interface BoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
}

interface FloorDeck {
  type: 'circle' | 'box';
  cx: number;
  cz: number;
  y: number;
  radius?: number;
  halfW?: number;
  halfD?: number;
}

export interface CityDefenseAnchor {
  city: CitySpec;
  turretSpots: Array<{ x: number; y: number; z: number }>;
  barrierCenter: { x: number; y: number; z: number; radius: number };
}

export class CityWorldManager {
  public readonly root = new THREE.Group();
  public readonly npcs: CityNpcInstance[] = [];
  public readonly lifts: CityLiftPortal[] = [];
  public readonly defenseAnchors: CityDefenseAnchor[] = [];

  private readonly boxColliders: BoxCollider[] = [];
  private readonly floorDecks: FloorDeck[] = [];
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly darkStoneMat: THREE.MeshStandardMaterial;
  private readonly plasterMat: THREE.MeshStandardMaterial;
  private readonly roofWarmMat: THREE.MeshStandardMaterial;
  private readonly roofSlateMat: THREE.MeshStandardMaterial;
  private readonly marbleMat: THREE.MeshStandardMaterial;
  private readonly goldMat: THREE.MeshStandardMaterial;
  private readonly timberMat: THREE.MeshStandardMaterial;
  private readonly lanternMat: THREE.MeshStandardMaterial;
  private readonly crystalCyanMat: THREE.MeshStandardMaterial;
  private readonly emberMat: THREE.MeshStandardMaterial;

  constructor(textures: ProceduralTextures, isSoftwareGl: boolean) {
    this.stoneMat = new THREE.MeshStandardMaterial({
      map: textures.runeStone,
      normalMap: textures.runeStoneNormal,
      roughnessMap: textures.runeStoneRoughness,
      color: 0x9aa2ad,
      roughness: 0.84,
      metalness: 0.12,
    });
    this.darkStoneMat = new THREE.MeshStandardMaterial({
      map: textures.rock,
      normalMap: textures.rockNormal,
      roughnessMap: textures.rockRoughness,
      color: 0x434854,
      roughness: 0.88,
      metalness: 0.16,
    });
    this.plasterMat = new THREE.MeshStandardMaterial({
      color: 0xd9d2c5,
      roughness: 0.86,
      metalness: 0.03,
    });
    this.roofWarmMat = new THREE.MeshStandardMaterial({
      color: 0x7c362c,
      roughness: 0.72,
      metalness: 0.08,
    });
    this.roofSlateMat = new THREE.MeshStandardMaterial({
      color: 0x354557,
      roughness: 0.68,
      metalness: 0.18,
    });
    this.marbleMat = new THREE.MeshStandardMaterial({
      color: 0xe8edf2,
      roughness: 0.34,
      metalness: 0.12,
    });
    this.goldMat = new THREE.MeshStandardMaterial({
      color: 0xdcb25a,
      emissive: 0x5c4110,
      emissiveIntensity: 0.25,
      roughness: 0.24,
      metalness: 0.84,
    });
    this.timberMat = new THREE.MeshStandardMaterial({
      map: textures.bark,
      color: 0x5d412d,
      roughness: 0.88,
      metalness: 0.04,
    });
    this.lanternMat = new THREE.MeshStandardMaterial({
      color: 0xffe4a0,
      emissive: 0xffb74d,
      emissiveIntensity: 2.1,
      roughness: 0.2,
    });
    this.crystalCyanMat = new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.85,
      roughness: 0.16,
      metalness: 0.25,
    });
    this.emberMat = new THREE.MeshStandardMaterial({
      color: 0xfdba74,
      emissive: 0xea580c,
      emissiveIntensity: 2.0,
      roughness: 0.3,
    });

    this.disposables.push(
      this.stoneMat,
      this.darkStoneMat,
      this.plasterMat,
      this.roofWarmMat,
      this.roofSlateMat,
      this.marbleMat,
      this.goldMat,
      this.timberMat,
      this.lanternMat,
      this.crystalCyanMat,
      this.emberMat,
    );

    for (const city of WORLD_CITIES) {
      if (city.tier === 'surface') {
        this.buildSurfaceCity(city, isSoftwareGl);
      } else if (city.tier === 'sky') {
        this.buildSkyCitadel(city, isSoftwareGl);
      } else {
        this.buildUndergroundCity(city, isSoftwareGl);
      }
    }

    // Sanctuary Elder Mentor at spawn Sanctuary
    const sanctY = terrainHeightAt(0, 0) + 0.55;
    this.spawnNpc(SANCTUARY_NPC, 'sanctuary', 'Святилище Завета', SANCTUARY_NPC.localX, sanctY, SANCTUARY_NPC.localZ, isSoftwareGl);
  }

  private addGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.disposables.push(g);
    return g;
  }

  private addBoxCollider(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number): void {
    this.boxColliders.push({
      minX: cx - sx * 0.5,
      maxX: cx + sx * 0.5,
      minZ: cz - sz * 0.5,
      maxZ: cz + sz * 0.5,
      minY: cy - sy * 0.5,
      maxY: cy + sy * 0.5,
    });
  }

  private buildSurfaceCity(city: CitySpec, isSoftwareGl: boolean): void {
    const g = new THREE.Group();
    g.position.set(city.x, city.y, city.z);
    this.root.add(g);

    const isFrost = city.id === 'city_frost_keep';
    const roofMat = isFrost ? this.roofSlateMat : this.roofWarmMat;
    const wallMat = isFrost ? this.darkStoneMat : this.stoneMat;

    // 1. Cobblestone City Plaza Foundation
    const plaza = new THREE.Mesh(
      this.addGeo(new THREE.CylinderGeometry(city.radius - 2, city.radius, 0.7, 32)),
      wallMat,
    );
    plaza.position.y = 0.05;
    plaza.receiveShadow = !isSoftwareGl;
    g.add(plaza);

    this.floorDecks.push({ type: 'circle', cx: city.x, cz: city.z, y: city.y + 0.4, radius: city.radius - 1.5 });

    // Central Fountain / Arcane Conduit Plaza
    const basin = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(4.4, 5.0, 0.9, 16)), this.marbleMat);
    basin.position.set(0, 0.85, 0);
    basin.castShadow = !isSoftwareGl;
    g.add(basin);
    this.addBoxCollider(city.x, city.y + 1.2, city.z, 7.2, 3.0, 7.2);

    const obelisk = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(0.45, 0.95, 5.8, 6)), wallMat);
    obelisk.position.set(0, 3.6, 0);
    g.add(obelisk);
    const beaconGem = new THREE.Mesh(this.addGeo(new THREE.OctahedronGeometry(0.8, 0)), this.crystalCyanMat);
    beaconGem.position.set(0, 7.1, 0);
    g.add(beaconGem);

    // 2. Perimeter Curtain Walls & 8 Corner Watchtowers (leaving wide South Gate toward +Z)
    const wallRadius = city.radius - 4.5;
    const segments = 12;
    const turretSpots: Array<{ x: number; y: number; z: number }> = [];

    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const aMid = (a0 + a1) * 0.5;
      const mx = Math.sin(aMid) * wallRadius;
      const mz = Math.cos(aMid) * wallRadius;

      // Tower at vertex i
      const tx = Math.sin(a0) * wallRadius;
      const tz = Math.cos(a0) * wallRadius;
      const isGateTower = Math.abs(Math.sin(a0)) < 0.55 && Math.cos(a0) > 0.7;

      const towerH = isGateTower ? 11.5 : 9.2;
      const tower = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(2.5, 2.9, towerH, 10)), wallMat);
      tower.position.set(tx, towerH * 0.5, tz);
      tower.castShadow = !isSoftwareGl;
      tower.receiveShadow = !isSoftwareGl;
      g.add(tower);

      const cap = new THREE.Mesh(this.addGeo(new THREE.ConeGeometry(3.0, 3.1, 10)), roofMat);
      cap.position.set(tx, towerH + 1.5, tz);
      g.add(cap);
      this.addBoxCollider(city.x + tx, city.y + towerH * 0.5, city.z + tz, 5.0, towerH, 5.0);

      if (i % 3 === 0) {
        turretSpots.push({ x: city.x + tx, y: city.y + towerH + 0.3, z: city.z + tz });
      }

      // Skip main south gate segment (aMid near 0 rad where +Z is gate)
      const isGateGap = Math.abs(Math.sin(aMid)) < 0.35 && Math.cos(aMid) > 0.85;
      if (isGateGap) {
        // Gate Arch Lintel high enough for player & dragon clearance
        const arch = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(11.5, 2.4, 2.8)), wallMat);
        arch.position.set(mx, 8.6, mz);
        g.add(arch);
        const lanternL = new THREE.Mesh(this.addGeo(new THREE.SphereGeometry(0.45, 8, 8)), this.lanternMat);
        lanternL.position.set(mx - 4.4, 5.2, mz + 1.2);
        const lanternR = lanternL.clone();
        lanternR.position.x = mx + 4.4;
        g.add(lanternL, lanternR);
        continue;
      }

      const segLen = 2 * wallRadius * Math.sin(Math.PI / segments);
      const wall = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(segLen, 6.4, 2.1)), wallMat);
      wall.position.set(mx, 3.2, mz);
      wall.rotation.y = aMid;
      wall.castShadow = !isSoftwareGl;
      wall.receiveShadow = !isSoftwareGl;
      g.add(wall);

      // Axis-aligned wall collider steps (3 sub-boxes for diagonal wall segments)
      for (let s = -1; s <= 1; s++) {
        const subX = city.x + mx + Math.cos(aMid) * (s * segLen * 0.32);
        const subZ = city.z + mz - Math.sin(aMid) * (s * segLen * 0.32);
        this.addBoxCollider(subX, city.y + 3.2, subZ, 6.2, 6.4, 6.2);
      }
    }

    // 3. Living Districts: Guildhalls, Houses, Forge, Academy Spire, Market Stalls & Banners
    const buildings = [
      { lx: -20, lz: -14, w: 9.5, h: 6.2, d: 8.0, rot: 0.25, kind: 'hall' },
      { lx: 20, lz: -16, w: 8.8, h: 9.5, d: 8.8, rot: -0.35, kind: 'academy' },
      { lx: -22, lz: 10, w: 7.4, h: 5.0, d: 6.4, rot: 0.9, kind: 'forge' },
      { lx: 22, lz: 11, w: 7.5, h: 5.2, d: 6.5, rot: -0.8, kind: 'house' },
      { lx: -12, lz: -28, w: 8.0, h: 5.4, d: 6.8, rot: 0.1, kind: 'house' },
      { lx: 13, lz: -28, w: 7.8, h: 5.4, d: 6.8, rot: -0.15, kind: 'house' },
    ];

    for (const b of buildings) {
      const bg = new THREE.Group();
      bg.position.set(b.lx, 0.4, b.lz);
      bg.rotation.y = b.rot;

      const plinth = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(b.w + 0.6, 1.0, b.d + 0.6)), wallMat);
      plinth.position.y = 0.5;
      bg.add(plinth);

      const body = new THREE.Mesh(
        this.addGeo(new THREE.BoxGeometry(b.w, b.h, b.d)),
        b.kind === 'academy' ? this.marbleMat : this.plasterMat,
      );
      body.position.y = 1.0 + b.h * 0.5;
      body.castShadow = !isSoftwareGl;
      body.receiveShadow = !isSoftwareGl;
      bg.add(body);

      const roof = new THREE.Mesh(
        this.addGeo(new THREE.ConeGeometry(Math.max(b.w, b.d) * 0.78, 3.6, 4)),
        b.kind === 'academy' ? this.roofSlateMat : roofMat,
      );
      roof.position.y = 1.0 + b.h + 1.8;
      roof.rotation.y = Math.PI * 0.25;
      roof.castShadow = !isSoftwareGl;
      bg.add(roof);

      // Glowing windows & timber beams
      for (const side of [-1, 1]) {
        const win = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(1.1, 1.3, 0.15)), this.lanternMat);
        win.position.set(side * b.w * 0.24, 1.0 + b.h * 0.52, b.d * 0.5 + 0.05);
        bg.add(win);
      }

      if (b.kind === 'forge') {
        const hearth = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(2.4, 1.4, 2.0)), this.emberMat);
        hearth.position.set(b.w * 0.5 + 1.1, 0.9, 0);
        bg.add(hearth);
      } else if (b.kind === 'academy') {
        const spireCrystal = new THREE.Mesh(this.addGeo(new THREE.OctahedronGeometry(1.1, 0)), this.crystalCyanMat);
        spireCrystal.position.y = 1.0 + b.h + 4.4;
        bg.add(spireCrystal);
      }

      g.add(bg);
      const colSpan = Math.max(b.w, b.d) * 0.85;
      this.addBoxCollider(city.x + b.lx, city.y + b.h * 0.5, city.z + b.lz, colSpan, b.h + 2, colSpan);
    }

    // Market Stalls & Street Lanterns along central square
    const stallSpots = [
      { lx: -10, lz: 8 },
      { lx: 11, lz: 9 },
      { lx: -11, lz: -4 },
    ];
    for (const s of stallSpots) {
      const postGeo = this.addGeo(new THREE.CylinderGeometry(0.1, 0.1, 2.6, 6));
      for (const dx of [-1.4, 1.4]) {
        for (const dz of [-1.0, 1.0]) {
          const post = new THREE.Mesh(postGeo, this.timberMat);
          post.position.set(s.lx + dx, 1.7, s.lz + dz);
          g.add(post);
        }
      }
      const awning = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(3.4, 0.2, 2.5)), roofMat);
      awning.position.set(s.lx, 3.05, s.lz);
      awning.rotation.x = 0.14;
      g.add(awning);

      const lantern = new THREE.Mesh(this.addGeo(new THREE.SphereGeometry(0.26, 8, 8)), this.lanternMat);
      lantern.position.set(s.lx + 1.8, 3.2, s.lz);
      g.add(lantern);
    }

    if (!isSoftwareGl) {
      const cityLight = new THREE.PointLight(0xffcb80, 14, 48, 1.5);
      cityLight.position.set(0, 8, 0);
      g.add(cityLight);
    }

    // Spawn City NPCs
    for (const npc of city.npcs) {
      this.spawnNpc(npc, city.id, city.name, city.x + npc.localX, city.y + 0.4 + npc.localY, city.z + npc.localZ, isSoftwareGl);
    }

    this.defenseAnchors.push({
      city,
      turretSpots,
      barrierCenter: { x: city.x, y: city.y + 4, z: city.z, radius: city.radius - 3.5 },
    });
  }

  private buildSkyCitadel(city: CitySpec, isSoftwareGl: boolean): void {
    const g = new THREE.Group();
    g.position.set(city.x, city.y, city.z);
    this.root.add(g);

    // Main Marble Citadel Deck + Floating Crystal Spire Underside
    const mainDeck = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(28, 25, 2.2, 24)), this.marbleMat);
    mainDeck.position.y = -1.1;
    mainDeck.receiveShadow = !isSoftwareGl;
    g.add(mainDeck);
    this.floorDecks.push({ type: 'circle', cx: city.x, cz: city.z, y: city.y, radius: 28 });

    const underCone = new THREE.Mesh(this.addGeo(new THREE.ConeGeometry(24, 26, 14)), this.darkStoneMat);
    underCone.rotation.x = Math.PI;
    underCone.position.y = -15.2;
    g.add(underCone);

    const anchorCrystal = new THREE.Mesh(this.addGeo(new THREE.OctahedronGeometry(4.2, 0)), this.crystalCyanMat);
    anchorCrystal.scale.set(0.85, 1.8, 0.85);
    anchorCrystal.position.y = -28;
    g.add(anchorCrystal);

    // Gold Trim Ring & Perimeter Colonnade Pillars
    const trim = new THREE.Mesh(this.addGeo(new THREE.TorusGeometry(27.5, 0.45, 8, 48)), this.goldMat);
    trim.rotation.x = Math.PI * 0.5;
    trim.position.y = 0.05;
    g.add(trim);

    const turretSpots: Array<{ x: number; y: number; z: number }> = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      if (Math.abs(Math.sin(a)) < 0.35 && Math.cos(a) > 0.8) continue; // Keep South Dragon Pier open
      const px = Math.sin(a) * 24.5;
      const pz = Math.cos(a) * 24.5;
      const col = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(0.6, 0.72, 6.2, 10)), this.marbleMat);
      col.position.set(px, 3.1, pz);
      col.castShadow = !isSoftwareGl;
      g.add(col);
      this.addBoxCollider(city.x + px, city.y + 3.1, city.z + pz, 1.8, 6.2, 1.8);

      if (i % 3 === 0) {
        const cap = new THREE.Mesh(this.addGeo(new THREE.OctahedronGeometry(0.65, 0)), this.crystalCyanMat);
        cap.position.set(px, 6.8, pz);
        g.add(cap);
        turretSpots.push({ x: city.x + px, y: city.y + 6.5, z: city.z + pz });
      }
    }

    // Dragon Landing Pier extending South (+Z)
    const pier = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(10, 1.4, 22)), this.marbleMat);
    pier.position.set(0, -0.7, 36);
    pier.receiveShadow = !isSoftwareGl;
    g.add(pier);
    this.floorDecks.push({ type: 'box', cx: city.x, cz: city.z + 36, y: city.y, halfW: 5, halfD: 11.5 });

    // Central Observatory Astrolabe Pavilion
    const domeBase = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(8.2, 9.2, 1.0, 16)), this.marbleMat);
    domeBase.position.set(0, 0.5, -10);
    g.add(domeBase);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const px = Math.cos(a) * 7.2;
      const pz = -10 + Math.sin(a) * 7.2;
      const p = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(0.55, 0.55, 7.5, 8)), this.goldMat);
      p.position.set(px, 4.5, pz);
      g.add(p);
      this.addBoxCollider(city.x + px, city.y + 4.5, city.z + pz, 1.35, 7.5, 1.35);
    }
    const cupola = new THREE.Mesh(
      this.addGeo(new THREE.SphereGeometry(7.8, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5)),
      this.roofSlateMat,
    );
    cupola.position.set(0, 8.2, -10);
    g.add(cupola);

    // 2 Satellite Terraces with Arched Sky Bridges (East & West)
    for (const side of [-1, 1]) {
      const sx = side * 42;
      const satDeck = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(12, 9, 1.8, 16)), this.marbleMat);
      satDeck.position.set(sx, -0.9, -4);
      g.add(satDeck);
      this.floorDecks.push({ type: 'circle', cx: city.x + sx, cz: city.z - 4, y: city.y, radius: 12 });

      const satCone = new THREE.Mesh(this.addGeo(new THREE.ConeGeometry(9.5, 13, 10)), this.darkStoneMat);
      satCone.rotation.x = Math.PI;
      satCone.position.set(sx, -8.2, -4);
      g.add(satCone);

      const bridge = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(16, 1.1, 5.2)), this.marbleMat);
      bridge.position.set(side * 28.5, -0.55, -2);
      g.add(bridge);
      this.floorDecks.push({ type: 'box', cx: city.x + side * 28.5, cz: city.z - 2, y: city.y, halfW: 8.5, halfD: 2.8 });

      const pavilion = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(6.5, 5.2, 6.5)), this.plasterMat);
      pavilion.position.set(sx, 2.6, -6);
      g.add(pavilion);
      const pRoof = new THREE.Mesh(this.addGeo(new THREE.ConeGeometry(5.5, 3.2, 4)), this.roofSlateMat);
      pRoof.position.set(sx, 6.8, -6);
      pRoof.rotation.y = Math.PI * 0.25;
      g.add(pRoof);
      this.addBoxCollider(city.x + sx, city.y + 2.6, city.z - 6, 6.6, 5.2, 6.6);
    }

    for (const npc of city.npcs) {
      this.spawnNpc(npc, city.id, city.name, city.x + npc.localX, city.y + npc.localY, city.z + npc.localZ, isSoftwareGl);
    }

    this.defenseAnchors.push({
      city,
      turretSpots,
      barrierCenter: { x: city.x, y: city.y + 2, z: city.z, radius: city.radius - 4 },
    });
  }

  private buildUndergroundCity(city: CitySpec, isSoftwareGl: boolean): void {
    // A. Surface Gatehouse & Descent Rune Lift Pad at (entranceX, entranceY, entranceZ)
    const gate = new THREE.Group();
    gate.position.set(city.entranceX, city.entranceY, city.entranceZ);
    this.root.add(gate);

    const gatePlinth = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(8.5, 9.8, 0.8, 12)), this.darkStoneMat);
    gatePlinth.position.y = 0.2;
    gate.add(gatePlinth);
    this.floorDecks.push({ type: 'circle', cx: city.entranceX, cz: city.entranceZ, y: city.entranceY + 0.6, radius: 8.5 });

    for (const side of [-1, 1]) {
      const pylon = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(2.2, 7.5, 2.2)), this.darkStoneMat);
      pylon.position.set(side * 4.5, 3.8, -2.5);
      gate.add(pylon);
      this.addBoxCollider(city.entranceX + side * 4.5, city.entranceY + 3.8, city.entranceZ - 2.5, 2.2, 7.5, 2.2);
    }
    const lintel = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(11.8, 2.1, 2.6)), this.darkStoneMat);
    lintel.position.set(0, 7.9, -2.5);
    gate.add(lintel);

    const downPad = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(2.8, 3.1, 0.3, 20)), this.emberMat);
    downPad.position.set(0, 0.7, 0);
    gate.add(downPad);

    this.lifts.push({
      cityId: city.id,
      cityName: city.name,
      direction: 'down',
      x: city.entranceX,
      y: city.entranceY + 0.6,
      z: city.entranceZ,
      destX: city.x,
      destY: city.y + 1.85,
      destZ: city.z + 22,
      padMesh: downPad,
    });

    // B. Dry Vaulted Subterranean Cavern City at (city.x, city.y = -36, city.z)
    const ug = new THREE.Group();
    ug.position.set(city.x, city.y, city.z);
    this.root.add(ug);

    // Solid Dry Stone Cavern Floor (keeps ocean completely sealed out!)
    const floor = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(city.radius + 4, city.radius + 6, 2.4, 32)), this.darkStoneMat);
    floor.position.y = -1.2;
    floor.receiveShadow = !isSoftwareGl;
    ug.add(floor);
    this.floorDecks.push({ type: 'circle', cx: city.x, cz: city.z, y: city.y, radius: city.radius + 3 });

    // Vaulted Basalt Cavern Dome Overhead (BackSide & FrontSide DoubleSide enclosure)
    const domeMat = new THREE.MeshStandardMaterial({
      color: 0x222630,
      roughness: 0.92,
      metalness: 0.14,
      side: THREE.BackSide,
    });
    this.disposables.push(domeMat);
    const cavernDome = new THREE.Mesh(
      this.addGeo(new THREE.SphereGeometry(city.radius + 5, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.56)),
      domeMat,
    );
    cavernDome.scale.set(1, 0.52, 1);
    cavernDome.position.y = -1;
    ug.add(cavernDome);

    // Glowing Crystal Veins & Brazier Pillars supporting the Cavern Roof
    const turretSpots: Array<{ x: number; y: number; z: number }> = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const px = Math.cos(a) * (city.radius - 10);
      const pz = Math.sin(a) * (city.radius - 10);
      const col = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(1.4, 1.9, 25, 8)), this.darkStoneMat);
      col.position.set(px, 12.5, pz);
      ug.add(col);
      this.addBoxCollider(city.x + px, city.y + 12.5, city.z + pz, 3.6, 25, 3.6);

      const crystal = new THREE.Mesh(this.addGeo(new THREE.OctahedronGeometry(1.15, 0)), i % 2 === 0 ? this.emberMat : this.crystalCyanMat);
      crystal.scale.set(0.7, 1.8, 0.7);
      crystal.position.set(px * 0.92, 4.6, pz * 0.92);
      ug.add(crystal);

      if (i % 3 === 0) {
        turretSpots.push({ x: city.x + px * 0.85, y: city.y + 5.2, z: city.z + pz * 0.85 });
      }
    }

    // Dwarven Great Forge Hall & Stone Houses
    const ugBuildings = [
      { lx: -18, lz: -14, w: 10, h: 7.5, d: 8 },
      { lx: 18, lz: -12, w: 9, h: 6.5, d: 8 },
      { lx: 0, lz: -26, w: 14, h: 9.5, d: 10 },
    ];
    for (const b of ugBuildings) {
      const hall = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(b.w, b.h, b.d)), this.stoneMat);
      hall.position.set(b.lx, b.h * 0.5, b.lz);
      ug.add(hall);
      const glow = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(b.w * 0.45, 2.2, 0.3)), this.emberMat);
      glow.position.set(b.lx, 2.2, b.lz + b.d * 0.5 + 0.1);
      ug.add(glow);
      this.addBoxCollider(city.x + b.lx, city.y + b.h * 0.5, city.z + b.lz, b.w, b.h, b.d);
    }

    // Return Rune Lift Pad inside Underground City
    const upPad = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(2.8, 3.1, 0.3, 20)), this.crystalCyanMat);
    upPad.position.set(0, 0.16, 26);
    ug.add(upPad);
    this.lifts.push({
      cityId: city.id,
      cityName: city.name,
      direction: 'up',
      x: city.x,
      y: city.y,
      z: city.z + 26,
      destX: city.entranceX,
      destY: city.entranceY + 2.4,
      destZ: city.entranceZ + 5.5,
      padMesh: upPad,
    });

    if (!isSoftwareGl) {
      const warmVaultLight = new THREE.PointLight(0xff9248, 22, 75, 1.3);
      warmVaultLight.position.set(0, 14, 0);
      ug.add(warmVaultLight);
      const sideCrystalLight = new THREE.PointLight(0x38bdf8, 12, 55, 1.4);
      sideCrystalLight.position.set(14, 8, -10);
      ug.add(sideCrystalLight);
    }

    for (const npc of city.npcs) {
      this.spawnNpc(npc, city.id, city.name, city.x + npc.localX, city.y + npc.localY, city.z + npc.localZ, isSoftwareGl);
    }

    this.defenseAnchors.push({
      city,
      turretSpots,
      barrierCenter: { x: city.x, y: city.y + 4, z: city.z, radius: city.radius - 6 },
    });
  }

  private spawnNpc(
    spec: CityNpcSpec,
    cityId: string,
    cityName: string,
    x: number,
    y: number,
    z: number,
    isSoftwareGl: boolean,
  ): void {
    const npcGroup = this.buildNpcVisual(spec.archetype, isSoftwareGl);
    npcGroup.position.set(x, y, z);
    npcGroup.rotation.y = spec.yaw;
    this.root.add(npcGroup);

    const ring = new THREE.Mesh(
      this.addGeo(new THREE.TorusGeometry(0.45, 0.04, 6, 20)),
      this.crystalCyanMat,
    );
    ring.rotation.x = Math.PI * 0.5;
    ring.position.set(0, 2.25, 0);
    npcGroup.add(ring);

    this.npcs.push({
      spec,
      cityId,
      cityName,
      x,
      y,
      z,
      group: npcGroup,
      ring,
    });
  }

  private buildNpcVisual(archetype: NpcArchetype, isSoftwareGl: boolean): THREE.Group {
    const g = new THREE.Group();
    const robeColor =
      archetype === 'archmage'
        ? 0x254b6e
        : archetype === 'forgemaster'
          ? 0x5c3424
          : archetype === 'sentinel'
            ? 0x456078
            : archetype === 'envoy'
              ? 0x3b5c42
              : 0x5d6572;

    const bodyMat = new THREE.MeshStandardMaterial({
      color: robeColor,
      roughness: archetype === 'knight' ? 0.38 : 0.76,
      metalness: archetype === 'knight' ? 0.68 : 0.1,
    });
    const trimMat = archetype === 'archmage' || archetype === 'sentinel' ? this.goldMat : this.timberMat;
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xe6c7b8, roughness: 0.65 });
    this.disposables.push(bodyMat, skinMat);

    const skirt = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(0.22, 0.34, 0.85, 10)), bodyMat);
    skirt.position.y = 0.44;
    skirt.castShadow = !isSoftwareGl;
    g.add(skirt);

    const chest = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(0.24, 0.2, 0.55, 10)), bodyMat);
    chest.position.y = 1.12;
    chest.castShadow = !isSoftwareGl;
    g.add(chest);

    const head = new THREE.Mesh(this.addGeo(new THREE.SphereGeometry(0.16, 10, 10)), skinMat);
    head.position.y = 1.56;
    g.add(head);

    if (archetype === 'knight') {
      const helm = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(0.17, 0.18, 0.24, 10)), bodyMat);
      helm.position.y = 1.62;
      g.add(helm);
    } else {
      const crown = new THREE.Mesh(this.addGeo(new THREE.ConeGeometry(0.21, 0.35, 8)), trimMat);
      crown.position.y = 1.78;
      g.add(crown);
    }

    const staff = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(0.03, 0.03, 1.85, 6)), trimMat);
    staff.position.set(0.32, 0.95, 0.15);
    g.add(staff);

    const staffTip = new THREE.Mesh(
      this.addGeo(new THREE.OctahedronGeometry(0.12, 0)),
      archetype === 'forgemaster' ? this.emberMat : this.crystalCyanMat,
    );
    staffTip.position.set(0.32, 1.92, 0.15);
    g.add(staffTip);

    return g;
  }

  public getWalkableFloorAt(x: number, y: number, z: number): number | null {
    let bestY: number | null = null;
    for (let i = 0; i < this.floorDecks.length; i++) {
      const d = this.floorDecks[i];
      if (y < d.y - 3.5 || y > d.y + 18) continue;
      let inside = false;
      if (d.type === 'circle' && d.radius !== undefined) {
        inside = Math.hypot(x - d.cx, z - d.cz) <= d.radius;
      } else if (d.type === 'box' && d.halfW !== undefined && d.halfD !== undefined) {
        inside = Math.abs(x - d.cx) <= d.halfW && Math.abs(z - d.cz) <= d.halfD;
      }
      if (inside && (bestY === null || d.y > bestY)) {
        bestY = d.y;
      }
    }
    return bestY;
  }

  public resolveHorizontalCollision(pos: THREE.Vector3, radius: number): void {
    const feetY = pos.y - 1.55;
    const headY = pos.y + 0.12;
    for (let i = 0; i < this.boxColliders.length; i++) {
      const b = this.boxColliders[i];
      if (headY < b.minY || feetY > b.maxY - 0.35) continue;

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
    for (let i = 0; i < this.boxColliders.length; i++) {
      const b = this.boxColliders[i];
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

  public getNearestNpc(x: number, y: number, z: number, maxDist = 4.6): CityNpcInstance | null {
    let best: CityNpcInstance | null = null;
    let bestD = maxDist;
    for (const npc of this.npcs) {
      const d = Math.hypot(npc.x - x, npc.z - z);
      if (d < bestD && Math.abs(npc.y + 1.2 - y) < 3.5) {
        bestD = d;
        best = npc;
      }
    }
    return best;
  }

  public getNearestLift(x: number, y: number, z: number, maxDist = 4.5): CityLiftPortal | null {
    let best: CityLiftPortal | null = null;
    let bestD = maxDist;
    for (const lift of this.lifts) {
      const d = Math.hypot(lift.x - x, lift.z - z);
      if (d < bestD && Math.abs(lift.y + 1.2 - y) < 4.5) {
        bestD = d;
        best = lift;
      }
    }
    return best;
  }

  public getCityAt(x: number, y: number, z: number): CitySpec | null {
    for (const c of WORLD_CITIES) {
      const d = Math.hypot(x - c.x, z - c.z);
      if (d <= c.radius + 10 && Math.abs(y - c.y) < 32) {
        return c;
      }
    }
    return null;
  }

  public update(elapsed: number, playerPos: THREE.Vector3): void {
    for (const npc of this.npcs) {
      npc.ring.rotation.z = elapsed * 1.4;
      npc.ring.position.y = 2.25 + Math.sin(elapsed * 2.5 + npc.x) * 0.08;
      const dist = Math.hypot(npc.x - playerPos.x, npc.z - playerPos.z);
      if (dist < 10 && Math.abs(npc.y - playerPos.y) < 5) {
        const targetYaw = Math.atan2(playerPos.x - npc.x, playerPos.z - npc.z);
        npc.group.rotation.y += ((targetYaw - npc.group.rotation.y + Math.PI * 3) % (Math.PI * 2) - Math.PI) * 0.08;
      }
    }
    for (const lift of this.lifts) {
      lift.padMesh.rotation.y = elapsed * 0.9;
    }
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
