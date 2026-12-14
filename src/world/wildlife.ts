import * as THREE from 'three';
import {
  WATER_LEVEL,
  dominantBiomeAt,
  hash2D,
  isLavaAt,
  terrainHeightAt,
} from './noise';
import { ProceduralTextures } from './textures';

interface BirdAgent {
  cx: number;
  cz: number;
  radius: number;
  altitude: number;
  angle: number;
  angularSpeed: number;
  flapRate: number;
  scale: number;
}

interface FishAgent {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  turnOffset: number;
  scale: number;
  valid: boolean;
}

interface StagAgent {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  wanderTimer: number;
  targetYaw: number;
  scale: number;
  valid: boolean;
}

interface ButterflyAgent {
  ox: number;
  oz: number;
  y: number;
  phase: number;
  speed: number;
  scale: number;
  valid: boolean;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

function appendGeometry(
  source: THREE.BufferGeometry,
  positions: number[],
  normals: number[],
  uvs: number[],
  rx = 0,
  ry = 0,
  rz = 0,
  tx = 0,
  ty = 0,
  tz = 0,
): void {
  if (rx !== 0) source.rotateX(rx);
  if (ry !== 0) source.rotateY(ry);
  if (rz !== 0) source.rotateZ(rz);
  source.translate(tx, ty, tz);

  const nonIdx = source.index ? source.toNonIndexed() : source;
  if (!nonIdx.attributes.normal) {
    nonIdx.computeVertexNormals();
  }
  const p = nonIdx.attributes.position;
  const n = nonIdx.attributes.normal;
  const u = nonIdx.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    positions.push(p.getX(i), p.getY(i), p.getZ(i));
    normals.push(n.getX(i), n.getY(i), n.getZ(i));
    if (u) {
      uvs.push(u.getX(i), u.getY(i));
    } else {
      uvs.push(p.getX(i) * 0.5 + 0.5, p.getZ(i) * 0.5 + 0.5);
    }
  }
  if (nonIdx !== source) nonIdx.dispose();
  source.dispose();
}

export class LivingWildlife {
  public readonly root = new THREE.Group();

  private readonly uTime = { value: 0 };

  private readonly birdMesh: THREE.InstancedMesh;
  private readonly birdGeo: THREE.BufferGeometry;
  private readonly birdMat: THREE.MeshStandardMaterial;
  private readonly birds: BirdAgent[] = [];

  private readonly fishMesh: THREE.InstancedMesh;
  private readonly fishGeo: THREE.BufferGeometry;
  private readonly fishMat: THREE.MeshStandardMaterial;
  private readonly fishes: FishAgent[] = [];

  private readonly stagMesh: THREE.InstancedMesh;
  private readonly stagGeo: THREE.BufferGeometry;
  private readonly stagMat: THREE.MeshStandardMaterial;
  private readonly stags: StagAgent[] = [];

  private readonly butterflyMesh: THREE.InstancedMesh;
  private readonly butterflyGeo: THREE.BufferGeometry;
  private readonly butterflyMat: THREE.MeshStandardMaterial;
  private readonly butterflies: ButterflyAgent[] = [];

  constructor(textures: ProceduralTextures, isSoftwareGl: boolean) {
    // 1. Soaring Birds (36 instanced falcons / gulls with GPU wing flap & 1024px feather normal)
    this.birdGeo = this.buildBirdGeo();
    this.birdMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.wildlifeDetail,
      normalMap: textures.wildlifeNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.65,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
    this.birdMat.customProgramCacheKey = () => 'eldoria-bird-v1';
    this.birdMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uTime;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;`,
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float wingSpan = abs(position.x);
        if (wingSpan > 0.14) {
          float phase = instanceMatrix[3][0] * 0.27 + instanceMatrix[3][2] * 0.19;
          float flap = sin(uTime * 8.2 + phase) * 0.42 * clamp((wingSpan - 0.14) / 0.85, 0.0, 1.0);
          transformed.y += flap;
          transformed.x *= 1.0 - abs(flap) * 0.14;
        }`,
      );
    };

    const birdCount = isSoftwareGl ? 20 : 36;
    this.birdMesh = new THREE.InstancedMesh(this.birdGeo, this.birdMat, birdCount);
    this.birdMesh.frustumCulled = false;
    this.birdMesh.castShadow = false;
    const birdA = new THREE.Color('#dbe4ef');
    const birdB = new THREE.Color('#6b5b4b');

    for (let i = 0; i < birdCount; i++) {
      const h1 = hash2D(i, 11, 8101);
      const h2 = hash2D(i, 23, 8209);
      const h3 = hash2D(i, 37, 8311);
      this.birds.push({
        cx: (h1 - 0.5) * 140,
        cz: (h2 - 0.5) * 140,
        radius: 22 + h3 * 44,
        altitude: 30 + h1 * 40,
        angle: h2 * Math.PI * 2,
        angularSpeed: (0.18 + h3 * 0.18) * (i % 2 === 0 ? 1 : -1),
        flapRate: 1 + h1 * 0.4,
        scale: 0.72 + h3 * 0.45,
      });
      _color.copy(birdA).lerp(birdB, i % 3 === 0 ? 0.85 : h1 * 0.35);
      this.birdMesh.setColorAt(i, _color);
    }
    if (this.birdMesh.instanceColor) this.birdMesh.instanceColor.needsUpdate = true;
    this.root.add(this.birdMesh);

    // 2. Underwater Fish Schools (64 instanced reef fish with GPU tail swim wave & 1024px scales)
    this.fishGeo = this.buildFishGeo();
    this.fishMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.wildlifeDetail,
      normalMap: textures.wildlifeNormal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughness: 0.24,
      metalness: 0.35,
      side: THREE.DoubleSide,
    });
    this.fishMat.customProgramCacheKey = () => 'eldoria-fish-v1';
    this.fishMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uTime;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;`,
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        if (position.z < -0.05) {
          float phase = instanceMatrix[3][0] * 0.5 + instanceMatrix[3][2] * 0.5;
          float tailFactor = clamp((-position.z - 0.05) / 0.55, 0.0, 1.0);
          transformed.x += sin(uTime * 11.5 + phase) * 0.13 * tailFactor;
        }`,
      );
    };

    const fishCount = isSoftwareGl ? 32 : 64;
    this.fishMesh = new THREE.InstancedMesh(this.fishGeo, this.fishMat, fishCount);
    this.fishMesh.frustumCulled = false;
    const fishColors = [
      new THREE.Color('#f59e0b'),
      new THREE.Color('#38bdf8'),
      new THREE.Color('#fb7185'),
      new THREE.Color('#34d399'),
    ];

    for (let i = 0; i < fishCount; i++) {
      const h1 = hash2D(i, 41, 8419);
      const h2 = hash2D(i, 53, 8501);
      const h3 = hash2D(i, 67, 8609);
      const tx = 10 + (h1 - 0.5) * 90;
      const tz = -78 + (h2 - 0.5) * 80;
      this.fishes.push({
        x: tx,
        y: WATER_LEVEL - (1.8 + h3 * 7.0),
        z: tz,
        yaw: h1 * Math.PI * 2,
        speed: 3.4 + h2 * 2.4,
        turnOffset: h3 * Math.PI * 2,
        scale: 0.72 + h3 * 0.58,
        valid: true,
      });
      this.fishMesh.setColorAt(i, fishColors[i % fishColors.length]);
    }
    if (this.fishMesh.instanceColor) this.fishMesh.instanceColor.needsUpdate = true;
    this.root.add(this.fishMesh);

    // 3. Woodland Stags / Wild Fauna (16 roaming deer grounded on meadow/autumn/crystal terrain)
    this.stagGeo = this.buildStagGeo();
    this.stagMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.wildlifeDetail,
      normalMap: textures.wildlifeNormal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughness: 0.78,
      metalness: 0.04,
    });
    const stagCount = isSoftwareGl ? 10 : 16;
    this.stagMesh = new THREE.InstancedMesh(this.stagGeo, this.stagMat, stagCount);
    this.stagMesh.frustumCulled = false;
    this.stagMesh.castShadow = !isSoftwareGl;
    this.stagMesh.receiveShadow = !isSoftwareGl;

    const stagA = new THREE.Color('#8f623e');
    const stagB = new THREE.Color('#b5895e');
    const stagSpirit = new THREE.Color('#a8dadc');

    for (let i = 0; i < stagCount; i++) {
      const h1 = hash2D(i, 71, 8707);
      const h2 = hash2D(i, 83, 8803);
      const sx = (h1 - 0.5) * 140;
      const sz = (h2 - 0.5) * 140;
      const sy = terrainHeightAt(sx, sz);
      this.stags.push({
        x: sx,
        y: sy,
        z: sz,
        yaw: h1 * Math.PI * 2,
        speed: 0,
        wanderTimer: 1 + h2 * 4,
        targetYaw: h1 * Math.PI * 2,
        scale: 0.88 + hash2D(i, 97, 8923) * 0.26,
        valid: sy > WATER_LEVEL + 1.5 && sy < 35,
      });
      _color.copy(stagA).lerp(i % 5 === 0 ? stagSpirit : stagB, h2);
      this.stagMesh.setColorAt(i, _color);
    }
    if (this.stagMesh.instanceColor) this.stagMesh.instanceColor.needsUpdate = true;
    this.root.add(this.stagMesh);

    // 4. Meadow Butterflies & Dusk Fireflies (instanced with rapid GPU wing flutter)
    this.butterflyGeo = this.buildButterflyGeo();
    this.butterflyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.35,
      metalness: 0.05,
      emissive: 0x332200,
      emissiveIntensity: 0.35,
      side: THREE.DoubleSide,
    });
    this.butterflyMat.customProgramCacheKey = () => 'eldoria-butterfly-v1';
    this.butterflyMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uTime;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;`,
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float bSpan = abs(position.x);
        if (bSpan > 0.015) {
          float bPhase = instanceMatrix[3][0] * 1.9 + instanceMatrix[3][2] * 1.3;
          float flutter = sin(uTime * 19.0 + bPhase) * 0.14 * clamp(bSpan / 0.18, 0.0, 1.0);
          transformed.y += flutter;
        }`,
      );
    };

    const bfCount = isSoftwareGl ? 36 : 84;
    this.butterflyMesh = new THREE.InstancedMesh(this.butterflyGeo, this.butterflyMat, bfCount);
    this.butterflyMesh.frustumCulled = false;
    const bfPalette = [
      new THREE.Color('#fbbf24'),
      new THREE.Color('#60a5fa'),
      new THREE.Color('#f472b6'),
      new THREE.Color('#a7f3d0'),
    ];
    for (let i = 0; i < bfCount; i++) {
      const h1 = hash2D(i, 101, 9101);
      const h2 = hash2D(i, 113, 9203);
      const bx = (h1 - 0.5) * 90;
      const bz = (h2 - 0.5) * 90;
      const by = terrainHeightAt(bx, bz);
      this.butterflies.push({
        ox: bx,
        oz: bz,
        y: by + 0.9 + h1 * 1.8,
        phase: h2 * Math.PI * 2,
        speed: 0.9 + h1 * 1.1,
        scale: 0.75 + h2 * 0.65,
        valid: by > WATER_LEVEL + 1.2 && by < 30,
      });
      this.butterflyMesh.setColorAt(i, bfPalette[i % bfPalette.length]);
    }
    if (this.butterflyMesh.instanceColor) this.butterflyMesh.instanceColor.needsUpdate = true;
    this.root.add(this.butterflyMesh);
  }

  private buildButterflyGeo(): THREE.BufferGeometry {
    const positions = new Float32Array([
      0, 0, 0.06, -0.18, 0.02, 0.14, -0.14, 0.01, -0.12,
      0, 0, 0.06, -0.14, 0.01, -0.12, 0, 0, -0.06,
      0, 0, 0.06, 0.14, 0.01, -0.12, 0.18, 0.02, 0.14,
      0, 0, 0.06, 0, 0, -0.06, 0.14, 0.01, -0.12,
    ]);
    const normals = new Float32Array([
      0, 1, 0, 0, 1, 0, 0, 1, 0,
      0, 1, 0, 0, 1, 0, 0, 1, 0,
      0, 1, 0, 0, 1, 0, 0, 1, 0,
      0, 1, 0, 0, 1, 0, 0, 1, 0,
    ]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    return geo;
  }

  private buildBirdGeo(): THREE.BufferGeometry {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];

    // Streamlined fuselage (+Z forward)
    const body = new THREE.ConeGeometry(0.12, 0.78, 5);
    appendGeometry(body, positions, normals, uvs, Math.PI / 2, 0, 0, 0, 0, 0.05);

    // Swept left & right wings (single double-sided triangle pair each)
    const wingVerts = [
      -0.06, 0.02, 0.16,
      -0.98, 0.06, -0.08,
      -0.06, 0.0, -0.2,
      0.06, 0.02, 0.16,
      0.06, 0.0, -0.2,
      0.98, 0.06, -0.08,
      0.0, 0.02, -0.22,
      -0.22, 0.04, -0.52,
      0.22, 0.04, -0.52,
    ];
    for (let i = 0; i < wingVerts.length; i += 3) {
      positions.push(wingVerts[i], wingVerts[i + 1], wingVerts[i + 2]);
      normals.push(0, 1, 0);
      uvs.push(wingVerts[i] * 0.5 + 0.5, wingVerts[i + 2] + 0.5);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    return geo;
  }

  private buildFishGeo(): THREE.BufferGeometry {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];

    const body = new THREE.OctahedronGeometry(0.24, 0);
    body.scale(0.55, 0.78, 1.85);
    appendGeometry(body, positions, normals, uvs, 0, 0, 0, 0, 0, 0.08);

    const tail = new THREE.ConeGeometry(0.18, 0.34, 4);
    tail.scale(0.35, 1.1, 1.0);
    appendGeometry(tail, positions, normals, uvs, -Math.PI / 2, 0, 0, 0, 0, -0.45);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    return geo;
  }

  private buildStagGeo(): THREE.BufferGeometry {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];

    // Torso
    appendGeometry(new THREE.BoxGeometry(0.52, 0.56, 1.28), positions, normals, uvs, 0, 0, 0, 0, 1.02, 0);
    // Neck
    appendGeometry(new THREE.CylinderGeometry(0.14, 0.2, 0.65, 6), positions, normals, uvs, 0.35, 0, 0, 0, 1.42, 0.56);
    // Head
    appendGeometry(new THREE.BoxGeometry(0.24, 0.24, 0.44), positions, normals, uvs, 0.15, 0, 0, 0, 1.72, 0.78);
    // Antlers
    appendGeometry(new THREE.CylinderGeometry(0.025, 0.04, 0.46, 5), positions, normals, uvs, -0.25, 0, 0.38, -0.14, 2.0, 0.68);
    appendGeometry(new THREE.CylinderGeometry(0.025, 0.04, 0.46, 5), positions, normals, uvs, -0.25, 0, -0.38, 0.14, 2.0, 0.68);

    // 4 Legs
    const legOffsets = [
      [-0.18, 0.44, 0.44],
      [0.18, 0.44, 0.44],
      [-0.18, 0.44, -0.44],
      [0.18, 0.44, -0.44],
    ];
    for (const [lx, ly, lz] of legOffsets) {
      appendGeometry(new THREE.CylinderGeometry(0.075, 0.055, 0.88, 5), positions, normals, uvs, 0, 0, 0, lx, ly, lz);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    return geo;
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    dragonPos: THREE.Vector3,
    isUnderwater: boolean,
    dayFactor = 1.0,
  ): void {
    this.uTime.value = elapsed;

    const altitude = playerPos.y - WATER_LEVEL;
    const showBirds = !isUnderwater && altitude < 165;
    this.birdMesh.visible = showBirds;

    if (showBirds) {
      for (let i = 0; i < this.birds.length; i++) {
        const b = this.birds[i];
        // Re-center bird patrol lazily when player travels far
        const distCenter = Math.hypot(b.cx - playerPos.x, b.cz - playerPos.z);
        if (distCenter > 190) {
          const ang = hash2D(Math.floor(playerPos.x + i), Math.floor(playerPos.z - i), 9103) * Math.PI * 2;
          b.cx = playerPos.x + Math.cos(ang) * 90;
          b.cz = playerPos.z + Math.sin(ang) * 90;
        }

        b.angle += b.angularSpeed * dt;
        const bx = b.cx + Math.cos(b.angle) * b.radius;
        const bz = b.cz + Math.sin(b.angle) * b.radius;
        const groundY = terrainHeightAt(bx, bz);
        const by = Math.max(groundY + 11, b.altitude + Math.sin(elapsed * 0.6 + i) * 3.5);

        // Flight heading tangent to circle
        const dirSign = b.angularSpeed >= 0 ? 1 : -1;
        const yaw = Math.atan2(-Math.sin(b.angle) * dirSign, Math.cos(b.angle) * dirSign);
        const bank = -dirSign * 0.24;

        _dummy.position.set(bx, by, bz);
        _dummy.rotation.set(0, yaw, bank, 'YXZ');
        _dummy.scale.setScalar(b.scale);
        _dummy.updateMatrix();
        this.birdMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.birdMesh.instanceMatrix.needsUpdate = true;
    }

    // Underwater Fish Schools (visible when near/below water or looking down near shore)
    const showFish = altitude < 42;
    this.fishMesh.visible = showFish;
    if (showFish) {
      for (let i = 0; i < this.fishes.length; i++) {
        const f = this.fishes[i];
        const distPlayer = Math.hypot(f.x - playerPos.x, f.z - playerPos.z);
        if (!f.valid || distPlayer > 145) {
          // Respawn fish near a water patch around player (or lake)
          const ang = hash2D(i * 19 + Math.floor(elapsed), Math.floor(playerPos.x), 9209) * Math.PI * 2;
          const r = 10 + hash2D(i * 31, Math.floor(playerPos.z), 9311) * 75;
          const nx = playerPos.x + Math.cos(ang) * r;
          const nz = playerPos.z + Math.sin(ang) * r;
          const bedY = terrainHeightAt(nx, nz);
          if (bedY < WATER_LEVEL - 1.8 && !isLavaAt(nx, nz, bedY)) {
            f.x = nx;
            f.z = nz;
            f.y = THREE.MathUtils.lerp(bedY + 0.7, WATER_LEVEL - 0.65, hash2D(i, 7, 9403));
            f.valid = true;
          } else {
            f.valid = false;
          }
        }

        if (!f.valid) {
          _dummy.position.set(0, -9999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          this.fishMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }

        // Swim & dart away from player if close underwater
        let speedMult = 1.0;
        if (isUnderwater && Math.hypot(f.x - playerPos.x, f.y - playerPos.y, f.z - playerPos.z) < 8.5) {
          const fleeYaw = Math.atan2(f.x - playerPos.x, f.z - playerPos.z);
          f.yaw += Math.sin(fleeYaw - f.yaw) * 4.5 * dt;
          speedMult = 2.1;
        } else {
          f.yaw += Math.sin(elapsed * 0.7 + f.turnOffset) * 0.55 * dt;
        }

        const nx = f.x + Math.sin(f.yaw) * f.speed * speedMult * dt;
        const nz = f.z + Math.cos(f.yaw) * f.speed * speedMult * dt;
        const bedY = terrainHeightAt(nx, nz);
        if (bedY < WATER_LEVEL - 1.3 && !isLavaAt(nx, nz, bedY)) {
          f.x = nx;
          f.z = nz;
          f.y = THREE.MathUtils.clamp(
            f.y + Math.sin(elapsed * 1.4 + i) * 0.25 * dt,
            bedY + 0.6,
            WATER_LEVEL - 0.55,
          );
        } else {
          f.yaw += Math.PI * 0.75;
        }

        _dummy.position.set(f.x, f.y, f.z);
        _dummy.rotation.set(0, f.yaw, 0);
        _dummy.scale.setScalar(f.scale);
        _dummy.updateMatrix();
        this.fishMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.fishMesh.instanceMatrix.needsUpdate = true;
    }

    // Woodland Stags (visible below 130m)
    const showStags = !isUnderwater && altitude < 130;
    this.stagMesh.visible = showStags;
    if (showStags) {
      for (let i = 0; i < this.stags.length; i++) {
        const s = this.stags[i];
        const distPlayer = Math.hypot(s.x - playerPos.x, s.z - playerPos.z);
        if (!s.valid || distPlayer > 155) {
          const ang = hash2D(i * 13 + Math.floor(elapsed), Math.floor(playerPos.z), 9511) * Math.PI * 2;
          const r = 24 + hash2D(i * 29, Math.floor(playerPos.x), 9601) * 90;
          const nx = playerPos.x + Math.cos(ang) * r;
          const nz = playerPos.z + Math.sin(ang) * r;
          const groundY = terrainHeightAt(nx, nz);
          const biome = dominantBiomeAt(nx, nz);
          if (groundY > WATER_LEVEL + 1.6 && groundY < 34 && biome !== 'volcanic') {
            s.x = nx;
            s.y = groundY;
            s.z = nz;
            s.valid = true;
          } else {
            s.valid = false;
          }
        }

        if (!s.valid) {
          _dummy.position.set(0, -9999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          this.stagMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }

        const distDragon = Math.hypot(s.x - dragonPos.x, s.z - dragonPos.z);
        const threat = distPlayer < 16 ? playerPos : distDragon < 22 ? dragonPos : null;

        if (threat) {
          s.targetYaw = Math.atan2(s.x - threat.x, s.z - threat.z);
          s.speed = THREE.MathUtils.damp(s.speed, 9.2, 4, dt);
        } else {
          s.wanderTimer -= dt;
          if (s.wanderTimer <= 0) {
            s.wanderTimer = 2.5 + Math.random() * 4.5;
            s.targetYaw += (Math.random() - 0.5) * 2.2;
          }
          s.speed = THREE.MathUtils.damp(s.speed, 1.8, 3, dt);
        }

        s.yaw += Math.sin(s.targetYaw - s.yaw) * 4.0 * dt;
        const nx = s.x + Math.sin(s.yaw) * s.speed * dt;
        const nz = s.z + Math.cos(s.yaw) * s.speed * dt;
        const ny = terrainHeightAt(nx, nz);

        if (ny > WATER_LEVEL + 1.3 && ny < 36 && Math.abs(ny - s.y) < 1.8 && !isLavaAt(nx, nz, ny)) {
          s.x = nx;
          s.y = ny;
          s.z = nz;
        } else {
          s.targetYaw += Math.PI * 0.8;
          s.yaw = s.targetYaw;
        }

        const gallopHop = s.speed > 3 ? Math.abs(Math.sin(elapsed * 11 + i)) * 0.16 : 0;
        _dummy.position.set(s.x, s.y + gallopHop, s.z);
        _dummy.rotation.set(0, s.yaw, 0);
        _dummy.scale.setScalar(s.scale);
        _dummy.updateMatrix();
        this.stagMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.stagMesh.instanceMatrix.needsUpdate = true;
    }

    // 4. Meadow Butterflies & Dusk Fireflies
    const showButterflies = !isUnderwater && altitude < 58;
    this.butterflyMesh.visible = showButterflies;
    if (showButterflies) {
      const nightGlow = 1 - THREE.MathUtils.clamp(dayFactor, 0, 1);
      this.butterflyMat.emissive.setHex(nightGlow > 0.45 ? 0xfbbf24 : 0x2a1f08);
      this.butterflyMat.emissiveIntensity = 0.28 + nightGlow * 1.65;

      for (let i = 0; i < this.butterflies.length; i++) {
        const bf = this.butterflies[i];
        const distP = Math.hypot(bf.ox - playerPos.x, bf.oz - playerPos.z);
        if (!bf.valid || distP > 65) {
          const ang = hash2D(i * 7 + Math.floor(elapsed), Math.floor(playerPos.x), 9719) * Math.PI * 2;
          const r = 6 + hash2D(i * 19, Math.floor(playerPos.z), 9803) * 44;
          const nx = playerPos.x + Math.cos(ang) * r;
          const nz = playerPos.z + Math.sin(ang) * r;
          const gy = terrainHeightAt(nx, nz);
          const biome = dominantBiomeAt(nx, nz);
          if (gy > WATER_LEVEL + 1.2 && gy < 32 && biome !== 'volcanic' && biome !== 'frost') {
            bf.ox = nx;
            bf.oz = nz;
            bf.y = gy + 0.8 + hash2D(i, 3, 9833) * 2.1;
            bf.valid = true;
          } else {
            bf.valid = false;
          }
        }

        if (!bf.valid) {
          _dummy.position.set(0, -9999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          this.butterflyMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }

        const t = elapsed * bf.speed + bf.phase;
        const bx = bf.ox + Math.sin(t) * 2.4 + Math.cos(t * 2.1) * 0.7;
        const bz = bf.oz + Math.cos(t * 0.85) * 2.4;
        const by = bf.y + Math.sin(t * 2.4) * 0.45;
        const yaw = Math.atan2(Math.cos(t) * 2.4, -Math.sin(t * 0.85) * 2.04);

        _dummy.position.set(bx, by, bz);
        _dummy.rotation.set(0, yaw, 0);
        _dummy.scale.setScalar(bf.scale);
        _dummy.updateMatrix();
        this.butterflyMesh.setMatrixAt(i, _dummy.matrix);
      }
      this.butterflyMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.birdGeo.dispose();
    this.birdMat.dispose();
    this.fishGeo.dispose();
    this.fishMat.dispose();
    this.stagGeo.dispose();
    this.stagMat.dispose();
    this.butterflyGeo.dispose();
    this.butterflyMat.dispose();
  }
}
