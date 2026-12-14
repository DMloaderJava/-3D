import * as THREE from 'three';
import { CityDefenseAnchor } from './cities';
import { RuneVisual } from './chunks';
import { HeroProjectile } from './heroine';
import { terrainHeightAt } from './noise';

export type EnemyFaction = 'city_guard' | 'shrine_sentinel' | 'dungeon_guardian';
export type GuardArchetype = 'knight' | 'mage' | 'golem' | 'warden';

export interface CombatUnit {
  id: string;
  faction: EnemyFaction;
  archetype: GuardArchetype;
  cityId?: string;
  runeId?: string;
  dungeonId?: string;
  isBoss?: boolean;
  homeX: number;
  homeY: number;
  homeZ: number;
  pos: THREE.Vector3;
  yaw: number;
  patrolAngle: number;
  patrolRadius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  attackCooldown: number;
  hitFlash: number;
  xpReward: number;
  group: THREE.Group;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  hpBarFill: THREE.Mesh;
  hpBarGroup: THREE.Group;
}

export interface ArcaneTurret {
  id: string;
  cityId: string;
  pos: THREE.Vector3;
  hp: number;
  maxHp: number;
  alive: boolean;
  cooldown: number;
  group: THREE.Group;
  head: THREE.Group;
  orbMat: THREE.MeshBasicMaterial;
}

export interface CityBarrierDome {
  cityId: string;
  cityName: string;
  center: THREE.Vector3;
  radius: number;
  hp: number;
  maxHp: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
}

interface EnemyProjectile {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  life: number;
  mesh: THREE.Mesh;
}

export interface CombatFrameResult {
  playerDamageTaken: number;
  damageSource: string | null;
  xpGained: number;
  unlockedRuneIds: string[];
  defeatedDungeonBosses: Array<{ dungeonId: string; runeId: string }>;
  defeatedCount: number;
  provokedCityName: string | null;
}

const _dir = new THREE.Vector3();

export class CombatAndGuardsManager {
  public readonly root = new THREE.Group();
  public readonly units: CombatUnit[] = [];
  public readonly turrets: ArcaneTurret[] = [];
  public readonly barriers = new Map<string, CityBarrierDome>();
  public readonly alertedCities = new Map<string, number>(); // cityId -> remaining aggro seconds

  private readonly enemyBolts: EnemyProjectile[] = [];
  private readonly spawnedRuneIds = new Set<string>();
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private readonly knightArmorMat: THREE.MeshStandardMaterial;
  private readonly mageRobeMat: THREE.MeshStandardMaterial;
  private readonly golemStoneMat: THREE.MeshStandardMaterial;
  private readonly wardenDarkMat: THREE.MeshStandardMaterial;
  private readonly crimsonTrimMat: THREE.MeshStandardMaterial;
  private readonly goldMat: THREE.MeshStandardMaterial;
  private readonly coreCyanMat: THREE.MeshBasicMaterial;
  private readonly coreCrimsonMat: THREE.MeshBasicMaterial;
  private readonly boltGeo: THREE.SphereGeometry;
  private readonly boltMat: THREE.MeshBasicMaterial;
  private readonly hpBgMat: THREE.MeshBasicMaterial;
  private readonly hpFillMat: THREE.MeshBasicMaterial;

  constructor(defenseAnchors: CityDefenseAnchor[], isSoftwareGl: boolean) {
    this.knightArmorMat = new THREE.MeshStandardMaterial({ color: 0x8b95a5, roughness: 0.34, metalness: 0.78 });
    this.mageRobeMat = new THREE.MeshStandardMaterial({ color: 0x2b3e68, roughness: 0.72, metalness: 0.14 });
    this.golemStoneMat = new THREE.MeshStandardMaterial({ color: 0x4b515d, roughness: 0.86, metalness: 0.2 });
    this.wardenDarkMat = new THREE.MeshStandardMaterial({ color: 0x241b29, roughness: 0.52, metalness: 0.45 });
    this.crimsonTrimMat = new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.65, metalness: 0.12 });
    this.goldMat = new THREE.MeshStandardMaterial({ color: 0xd9ad50, roughness: 0.24, metalness: 0.85 });
    this.coreCyanMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    this.coreCrimsonMat = new THREE.MeshBasicMaterial({ color: 0xf87171 });
    this.boltGeo = new THREE.SphereGeometry(0.24, 8, 8);
    this.boltMat = new THREE.MeshBasicMaterial({ color: 0xfb7185 });
    this.hpBgMat = new THREE.MeshBasicMaterial({ color: 0x0b0f14 });
    this.hpFillMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

    this.disposables.push(
      this.knightArmorMat,
      this.mageRobeMat,
      this.golemStoneMat,
      this.wardenDarkMat,
      this.crimsonTrimMat,
      this.goldMat,
      this.coreCyanMat,
      this.coreCrimsonMat,
      this.boltGeo,
      this.boltMat,
      this.hpBgMat,
      this.hpFillMat,
    );

    for (let i = 0; i < 36; i++) {
      const m = new THREE.Mesh(this.boltGeo, this.boltMat);
      m.visible = false;
      this.root.add(m);
      this.enemyBolts.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        damage: 10,
        life: 0,
        mesh: m,
      });
    }

    // Populate City Guards (Knights, Archmages, Rune Golems), Arcane Turrets & Magic Barrier Domes
    for (const anchor of defenseAnchors) {
      const { city, turretSpots, barrierCenter } = anchor;

      // 4 City Guards patrolling plaza & gatehouse
      const guardSpecs: Array<{ arch: GuardArchetype; lx: number; lz: number; patrol: number }> = [
        { arch: 'knight', lx: city.tier === 'sky' ? -4.2 : -4.8, lz: city.tier === 'sky' ? 21 : 34, patrol: city.tier === 'sky' ? 2.4 : 4 },
        { arch: 'knight', lx: city.tier === 'sky' ? 4.2 : 4.8, lz: city.tier === 'sky' ? 21 : 34, patrol: city.tier === 'sky' ? 2.4 : 4 },
        { arch: 'mage', lx: -14, lz: 4, patrol: 6 },
        { arch: 'golem', lx: 14, lz: -8, patrol: 5 },
      ];
      guardSpecs.forEach((gs, idx) => {
        const wx = city.x + gs.lx;
        const wz = city.z + gs.lz;
        const wy = city.tier === 'surface' ? city.y + 0.4 : city.y;
        this.spawnUnit({
          id: `guard_${city.id}_${idx}`,
          faction: 'city_guard',
          archetype: gs.arch,
          cityId: city.id,
          x: wx,
          y: wy,
          z: wz,
          patrolRadius: gs.patrol,
          isSoftwareGl,
        });
      });

      // Tower Arcane Turrets
      turretSpots.forEach((spot, idx) => {
        this.spawnTurret(`turret_${city.id}_${idx}`, city.id, spot.x, spot.y, spot.z);
      });

      // City Magic Barrier Dome (calm cyan shimmer; flares crimson when provoked)
      const bGeo = this.addGeo(new THREE.IcosahedronGeometry(barrierCenter.radius, 2));
      const bMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        wireframe: true,
        transparent: true,
        opacity: 0.04,
        depthWrite: false,
      });
      this.disposables.push(bMat);
      const bMesh = new THREE.Mesh(bGeo, bMat);
      bMesh.position.set(barrierCenter.x, barrierCenter.y, barrierCenter.z);
      this.root.add(bMesh);

      this.barriers.set(city.id, {
        cityId: city.id,
        cityName: city.name,
        center: new THREE.Vector3(barrierCenter.x, barrierCenter.y, barrierCenter.z),
        radius: barrierCenter.radius,
        hp: 360,
        maxHp: 360,
        mesh: bMesh,
        mat: bMat,
      });
    }
  }

  private addGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.disposables.push(g);
    return g;
  }

  public spawnUnit(opts: {
    id: string;
    faction: EnemyFaction;
    archetype: GuardArchetype;
    cityId?: string;
    runeId?: string;
    dungeonId?: string;
    isBoss?: boolean;
    x: number;
    y: number;
    z: number;
    patrolRadius: number;
    isSoftwareGl: boolean;
  }): CombatUnit {
    const scale = opts.isBoss ? 1.48 : opts.archetype === 'golem' ? 1.32 : 1.0;
    const maxHp = opts.isBoss ? 220 : opts.archetype === 'golem' ? 135 : opts.archetype === 'knight' ? 85 : 70;
    const xpReward = opts.isBoss ? 140 : opts.archetype === 'golem' ? 60 : 35;

    const group = new THREE.Group();
    group.position.set(opts.x, opts.y, opts.z);
    group.scale.setScalar(scale);

    const bodyMat =
      opts.archetype === 'warden'
        ? this.wardenDarkMat
        : opts.archetype === 'golem'
          ? this.golemStoneMat
          : opts.archetype === 'mage'
            ? this.mageRobeMat
            : this.knightArmorMat;

    const legs = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(0.24, 0.28, 0.85, 8)), bodyMat);
    legs.position.y = 0.42;
    group.add(legs);

    const chest = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(0.62, 0.68, 0.38)), bodyMat);
    chest.position.y = 1.15;
    chest.castShadow = !opts.isSoftwareGl;
    group.add(chest);

    if (opts.archetype === 'golem' || opts.archetype === 'warden') {
      const core = new THREE.Mesh(
        this.addGeo(new THREE.OctahedronGeometry(0.18, 0)),
        opts.faction === 'city_guard' ? this.coreCyanMat : this.coreCrimsonMat,
      );
      core.position.set(0, 1.18, 0.22);
      group.add(core);
    }

    const head = new THREE.Mesh(this.addGeo(new THREE.SphereGeometry(0.2, 10, 10)), bodyMat);
    head.position.y = 1.68;
    group.add(head);

    if (opts.archetype === 'knight' || opts.archetype === 'warden') {
      const crest = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(0.08, 0.24, 0.3)), this.crimsonTrimMat);
      crest.position.set(0, 1.88, 0);
      group.add(crest);
    }

    const leftArm = new THREE.Group();
    leftArm.position.set(-0.42, 1.38, 0);
    const lArmMesh = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(0.18, 0.65, 0.18)), bodyMat);
    lArmMesh.position.y = -0.28;
    leftArm.add(lArmMesh);
    if (opts.archetype === 'knight') {
      const shield = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(0.08, 0.72, 0.5)), this.goldMat);
      shield.position.set(-0.1, -0.32, 0.12);
      leftArm.add(shield);
    }
    group.add(leftArm);

    const rightArm = new THREE.Group();
    rightArm.position.set(0.42, 1.38, 0);
    const rArmMesh = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(0.18, 0.65, 0.18)), bodyMat);
    rArmMesh.position.y = -0.28;
    rightArm.add(rArmMesh);
    if (opts.archetype === 'mage') {
      const staff = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(0.03, 0.03, 1.75, 6)), this.goldMat);
      staff.position.set(0, -0.1, 0.22);
      staff.rotation.x = 0.25;
      rightArm.add(staff);
      const orb = new THREE.Mesh(
        this.addGeo(new THREE.OctahedronGeometry(0.14, 0)),
        opts.faction === 'city_guard' ? this.coreCyanMat : this.coreCrimsonMat,
      );
      orb.position.set(0, 0.72, 0.44);
      rightArm.add(orb);
    } else {
      const blade = new THREE.Mesh(this.addGeo(new THREE.BoxGeometry(0.08, 0.95, 0.14)), this.knightArmorMat);
      blade.position.set(0, -0.55, 0.35);
      blade.rotation.x = Math.PI * 0.42;
      rightArm.add(blade);
    }
    group.add(rightArm);

    // Floating HP bar overhead (only visible when damaged or hostile)
    const hpBarGroup = new THREE.Group();
    hpBarGroup.position.set(0, 2.28, 0);
    const hpBg = new THREE.Mesh(this.addGeo(new THREE.PlaneGeometry(1.1, 0.12)), this.hpBgMat);
    const hpBarFill = new THREE.Mesh(this.addGeo(new THREE.PlaneGeometry(1.04, 0.08)), this.hpFillMat);
    hpBarFill.position.z = 0.01;
    hpBarGroup.add(hpBg, hpBarFill);
    hpBarGroup.visible = false;
    group.add(hpBarGroup);

    this.root.add(group);

    const unit: CombatUnit = {
      id: opts.id,
      faction: opts.faction,
      archetype: opts.archetype,
      cityId: opts.cityId,
      runeId: opts.runeId,
      dungeonId: opts.dungeonId,
      isBoss: opts.isBoss,
      homeX: opts.x,
      homeY: opts.y,
      homeZ: opts.z,
      pos: new THREE.Vector3(opts.x, opts.y, opts.z),
      yaw: 0,
      patrolAngle: Math.random() * Math.PI * 2,
      patrolRadius: opts.patrolRadius,
      hp: maxHp,
      maxHp,
      alive: true,
      respawnTimer: 0,
      attackCooldown: 0.6 + Math.random() * 0.8,
      hitFlash: 0,
      xpReward,
      group,
      leftArm,
      rightArm,
      hpBarFill,
      hpBarGroup,
    };
    this.units.push(unit);
    return unit;
  }

  private spawnTurret(id: string, cityId: string, x: number, y: number, z: number): void {
    const group = new THREE.Group();
    group.position.set(x, y, z);

    const base = new THREE.Mesh(this.addGeo(new THREE.CylinderGeometry(0.9, 1.15, 1.2, 8)), this.golemStoneMat);
    base.position.y = 0.6;
    group.add(base);

    const head = new THREE.Group();
    head.position.y = 1.65;
    const ring = new THREE.Mesh(this.addGeo(new THREE.TorusGeometry(0.75, 0.1, 6, 16)), this.goldMat);
    const orbMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    this.disposables.push(orbMat);
    const orb = new THREE.Mesh(this.addGeo(new THREE.OctahedronGeometry(0.45, 0)), orbMat);
    head.add(ring, orb);
    group.add(head);

    this.root.add(group);
    this.turrets.push({
      id,
      cityId,
      pos: new THREE.Vector3(x, y + 1.65, z),
      hp: 110,
      maxHp: 110,
      alive: true,
      cooldown: 1.0,
      group,
      head,
      orbMat,
    });
  }

  public syncShrineSentinels(activeRunes: Iterable<RuneVisual>, isSoftwareGl: boolean): void {
    for (const r of activeRunes) {
      if (r.collected || r.unlocked || this.spawnedRuneIds.has(r.id)) continue;
      this.spawnedRuneIds.add(r.id);

      const arch: GuardArchetype = r.y > 50 ? 'mage' : 'golem';
      this.spawnUnit({
        id: `shrine_guard_${r.id}`,
        faction: 'shrine_sentinel',
        archetype: arch,
        runeId: r.id,
        x: r.x + 4.2,
        y: r.y,
        z: r.z + 2.0,
        patrolRadius: 5.5,
        isSoftwareGl,
      });
    }
  }

  public provokeCity(cityId: string): string | null {
    const wasAlerted = (this.alertedCities.get(cityId) ?? 0) > 0;
    this.alertedCities.set(cityId, 28);
    if (!wasAlerted) {
      return this.barriers.get(cityId)?.cityName ?? null;
    }
    return null;
  }

  public clearCityAggro(): void {
    this.alertedCities.clear();
  }

  public applyElementalAoe(
    hitPos: THREE.Vector3,
    radius: number,
    damage: number,
    result: CombatFrameResult,
  ): void {
    for (const u of this.units) {
      if (!u.alive) continue;
      if (u.pos.distanceTo(hitPos) <= radius + 1.4) {
        this.damageUnit(u, damage, result);
      }
    }
    for (const t of this.turrets) {
      if (!t.alive) continue;
      if (t.pos.distanceTo(hitPos) <= radius + 1.6) {
        this.damageTurret(t, damage, result);
      }
    }
    for (const b of this.barriers.values()) {
      if (b.hp <= 0) continue;
      const d = b.center.distanceTo(hitPos);
      if (Math.abs(hitPos.y - b.center.y) < 24 && Math.abs(d - b.radius) <= radius * 0.45 + 1.2) {
        b.hp = Math.max(0, b.hp - damage);
        const name = this.provokeCity(b.cityId);
        if (name) result.provokedCityName = name;
      }
    }
  }

  private damageUnit(u: CombatUnit, amount: number, result: CombatFrameResult): void {
    u.hp -= amount;
    u.hitFlash = 0.25;
    if (u.faction === 'city_guard' && u.cityId) {
      const name = this.provokeCity(u.cityId);
      if (name) result.provokedCityName = name;
    }
    if (u.hp <= 0) {
      u.hp = 0;
      u.alive = false;
      u.group.visible = false;
      u.respawnTimer = u.faction === 'city_guard' ? 40 : 999999;
      result.xpGained += u.xpReward;
      result.defeatedCount += 1;

      if (u.faction === 'shrine_sentinel' && u.runeId) {
        const stillGuarded = this.units.some(
          (other) => other.alive && other.runeId === u.runeId && other.id !== u.id,
        );
        if (!stillGuarded) {
          result.unlockedRuneIds.push(u.runeId);
        }
      }
      if (u.faction === 'dungeon_guardian' && u.isBoss && u.dungeonId && u.runeId) {
        result.defeatedDungeonBosses.push({ dungeonId: u.dungeonId, runeId: u.runeId });
      }
    }
  }

  private damageTurret(t: ArcaneTurret, amount: number, result: CombatFrameResult): void {
    t.hp -= amount;
    const name = this.provokeCity(t.cityId);
    if (name) result.provokedCityName = name;
    if (t.hp <= 0) {
      t.hp = 0;
      t.alive = false;
      t.group.visible = false;
      result.xpGained += 45;
      result.defeatedCount += 1;
    }
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    cameraPos: THREE.Vector3,
    projectiles: HeroProjectile[],
    dragonPos: THREE.Vector3,
    dragonBreathActive: boolean,
    dragonYaw: number,
    dragonFireScale: number,
    worldCollision?: {
      resolveSolid?: (pos: THREE.Vector3, radius: number) => void;
      isBlockedPoint?: (x: number, y: number, z: number) => boolean;
    },
  ): CombatFrameResult {
    const result: CombatFrameResult = {
      playerDamageTaken: 0,
      damageSource: null,
      xpGained: 0,
      unlockedRuneIds: [],
      defeatedDungeonBosses: [],
      defeatedCount: 0,
      provokedCityName: null,
    };

    // Decay city alert timers
    for (const [cid, rem] of this.alertedCities.entries()) {
      const next = rem - dt;
      if (next <= 0) {
        this.alertedCities.delete(cid);
        const barrier = this.barriers.get(cid);
        if (barrier) barrier.hp = barrier.maxHp;
      } else {
        this.alertedCities.set(cid, next);
      }
    }

    // Dragon breath AOE damage against nearby hostiles
    if (dragonBreathActive) {
      const bx = dragonPos.x + Math.sin(dragonYaw) * 14;
      const bz = dragonPos.z + Math.cos(dragonYaw) * 14;
      _dir.set(bx, dragonPos.y, bz);
      this.applyElementalAoe(_dir, 7.5 * dragonFireScale, 42 * dt, result);
    }

    // Player Heroine Spell Projectile Collisions
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      if (!p.active) continue;

      let hit = false;
      for (const u of this.units) {
        if (!u.alive) continue;
        const hitY = u.pos.y + 1.05;
        const d = Math.hypot(p.pos.x - u.pos.x, p.pos.y - hitY, p.pos.z - u.pos.z);
        if (d <= p.radius + 0.85) {
          this.damageUnit(u, p.damage, result);
          hit = true;
          break;
        }
      }

      if (!hit) {
        for (const t of this.turrets) {
          if (!t.alive) continue;
          if (p.pos.distanceTo(t.pos) <= p.radius + 1.1) {
            this.damageTurret(t, p.damage, result);
            hit = true;
            break;
          }
        }
      }

      if (!hit) {
        for (const b of this.barriers.values()) {
          if (b.hp <= 0) continue;
          const alerted = (this.alertedCities.get(b.cityId) ?? 0) > 0;
          if (!alerted) continue;
          const d = p.pos.distanceTo(b.center);
          if (Math.abs(d - b.radius) < 1.8) {
            b.hp = Math.max(0, b.hp - p.damage);
            hit = true;
            break;
          }
        }
      }

      if (!hit && worldCollision?.isBlockedPoint?.(p.pos.x, p.pos.y, p.pos.z)) {
        hit = true;
      }

      if (!hit && p.pos.y > -8 && p.pos.y <= terrainHeightAt(p.pos.x, p.pos.z)) {
        hit = true;
      }

      if (hit) {
        p.active = false;
        p.mesh.visible = false;
      }
    }

    // Update Combat Units AI (Patrol vs Hostile)
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.alive) {
        if (u.faction === 'city_guard') {
          u.respawnTimer -= dt;
          if (u.respawnTimer <= 0) {
            u.alive = true;
            u.hp = u.maxHp;
            u.pos.set(u.homeX, u.homeY, u.homeZ);
            u.group.position.copy(u.pos);
            u.group.visible = true;
          }
        }
        continue;
      }

      if (u.hitFlash > 0) u.hitFlash -= dt;
      if (u.attackCooldown > 0) u.attackCooldown -= dt;

      const distToPlayer = u.pos.distanceTo(playerPos);
      if (distToPlayer > 140) {
        u.group.visible = false;
        continue;
      }
      u.group.visible = true;

      const isCityHostile = u.faction === 'city_guard' && u.cityId ? (this.alertedCities.get(u.cityId) ?? 0) > 0 : false;
      const isAlwaysHostile = u.faction === 'shrine_sentinel' || u.faction === 'dungeon_guardian';
      const aggroRange = u.faction === 'dungeon_guardian' ? 22 : 34;
      const shouldAttack = (isCityHostile || isAlwaysHostile) && distToPlayer <= aggroRange && Math.abs(u.pos.y - playerPos.y) < 16;

      if (shouldAttack) {
        const dx = playerPos.x - u.pos.x;
        const dz = playerPos.z - u.pos.z;
        const horizDist = Math.hypot(dx, dz) || 0.001;
        u.yaw = Math.atan2(dx, dz);

        const preferredRange = u.archetype === 'mage' ? 14 : 2.3;
        if (horizDist > preferredRange) {
          const spd = u.archetype === 'golem' ? 3.8 : u.isBoss ? 5.2 : 4.8;
          u.pos.x += (dx / horizDist) * spd * dt;
          u.pos.z += (dz / horizDist) * spd * dt;
          if (u.faction === 'shrine_sentinel' && u.homeY < 45) {
            u.pos.y = Math.max(1.2, terrainHeightAt(u.pos.x, u.pos.z));
          }
        }

        if (u.attackCooldown <= 0) {
          if (u.archetype === 'mage' || (u.isBoss && horizDist > 4.2)) {
            this.fireEnemyBolt(u.pos.x, u.pos.y + 1.35, u.pos.z, playerPos, u.isBoss ? 16 : 11);
            u.attackCooldown = u.isBoss ? 1.35 : 1.85;
          } else if (horizDist <= 3.1 && Math.abs(u.pos.y + 1.0 - playerPos.y) < 3.0) {
            result.playerDamageTaken += u.isBoss ? 18 : u.archetype === 'golem' ? 14 : 9;
            result.damageSource = u.isBoss ? 'Хранитель лабиринта' : u.faction === 'city_guard' ? 'Городская стража' : 'Страж руны';
            u.attackCooldown = 1.25;
            u.rightArm.rotation.x = -1.6;
          }
        }
      } else {
        // Calm patrol circle around post
        u.patrolAngle += dt * 0.45;
        const targetX = u.homeX + Math.cos(u.patrolAngle) * u.patrolRadius;
        const targetZ = u.homeZ + Math.sin(u.patrolAngle) * u.patrolRadius;
        const dx = targetX - u.pos.x;
        const dz = targetZ - u.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.25) {
          u.yaw = Math.atan2(dx, dz);
          u.pos.x += (dx / d) * 1.9 * dt;
          u.pos.z += (dz / d) * 1.9 * dt;
          if (u.faction === 'shrine_sentinel' && u.homeY < 45) {
            u.pos.y = Math.max(1.2, terrainHeightAt(u.pos.x, u.pos.z));
          }
        }
      }

      if (worldCollision?.resolveSolid) {
        _dir.set(u.pos.x, u.pos.y + 1.55, u.pos.z);
        worldCollision.resolveSolid(_dir, 0.55);
        u.pos.x = _dir.x;
        u.pos.z = _dir.z;
      }
      u.group.position.copy(u.pos);
      u.group.rotation.y = u.yaw;
      u.rightArm.rotation.x += (0 - u.rightArm.rotation.x) * Math.min(1, dt * 6);
      u.leftArm.rotation.x = Math.sin(elapsed * 4 + i) * 0.15;

      const showBar = u.hp < u.maxHp || shouldAttack;
      u.hpBarGroup.visible = showBar;
      if (showBar) {
        const ratio = Math.max(0.02, u.hp / u.maxHp);
        u.hpBarFill.scale.x = ratio;
        u.hpBarFill.position.x = -(1 - ratio) * 0.52;
        u.hpBarGroup.lookAt(cameraPos);
      }
    }

    // Update City Arcane Turrets
    for (const t of this.turrets) {
      if (!t.alive) continue;
      if (t.cooldown > 0) t.cooldown -= dt;
      const alerted = (this.alertedCities.get(t.cityId) ?? 0) > 0;
      t.orbMat.color.setHex(alerted ? 0xf87171 : 0x38bdf8);
      t.head.rotation.y += dt * (alerted ? 2.5 : 0.7);
      if (alerted && t.cooldown <= 0 && t.pos.distanceTo(playerPos) < 58) {
        this.fireEnemyBolt(t.pos.x, t.pos.y, t.pos.z, playerPos, 13);
        t.cooldown = 1.45;
      }
    }

    // Update City Magic Barrier Domes
    for (const b of this.barriers.values()) {
      const alerted = (this.alertedCities.get(b.cityId) ?? 0) > 0;
      b.mesh.visible = b.hp > 0;
      if (b.hp > 0) {
        b.mat.color.setHex(alerted ? 0xf87171 : 0x38bdf8);
        b.mat.opacity = alerted ? 0.18 + Math.sin(elapsed * 8) * 0.05 : 0.035;
        b.mesh.rotation.y = elapsed * 0.08;
      }
    }

    // Update Enemy Projectiles
    for (let i = 0; i < this.enemyBolts.length; i++) {
      const eb = this.enemyBolts[i];
      if (!eb.active) continue;
      eb.life -= dt;
      if (eb.life <= 0) {
        eb.active = false;
        eb.mesh.visible = false;
        continue;
      }
      eb.pos.addScaledVector(eb.vel, dt);
      eb.mesh.position.copy(eb.pos);

      if (worldCollision?.isBlockedPoint?.(eb.pos.x, eb.pos.y, eb.pos.z) || (eb.pos.y > -8 && eb.pos.y <= terrainHeightAt(eb.pos.x, eb.pos.z))) {
        eb.active = false;
        eb.mesh.visible = false;
        continue;
      }

      if (eb.pos.distanceTo(playerPos) <= 1.35) {
        result.playerDamageTaken += eb.damage;
        result.damageSource = 'Магический залп защиты';
        eb.active = false;
        eb.mesh.visible = false;
      }
    }

    return result;
  }

  private fireEnemyBolt(ox: number, oy: number, oz: number, target: THREE.Vector3, damage: number): void {
    let slot = this.enemyBolts.find((b) => !b.active);
    if (!slot) slot = this.enemyBolts[0];
    slot.active = true;
    slot.damage = damage;
    slot.life = 2.6;
    slot.pos.set(ox, oy, oz);
    _dir.set(target.x - ox, target.y - 0.3 - oy, target.z - oz).normalize();
    slot.vel.copy(_dir).multiplyScalar(28);
    slot.mesh.position.copy(slot.pos);
    slot.mesh.visible = true;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
