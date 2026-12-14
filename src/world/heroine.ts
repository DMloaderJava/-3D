import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface HeroProjectile {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  radius: number;
  life: number;
  element: 'arcane' | 'fire' | 'lightning' | 'frost';
  mesh: THREE.Mesh;
}

type AnimState = 'idle' | 'walk' | 'sprint' | 'jump' | 'swim' | 'mounted';

const HEROINE_GLB_URL = '/assets/commander_girl_3d_face_legs_fixed.glb';
// Compact, realistic anime commander proportions (1.62m tall, boot soles at y = 0)
const TARGET_HEIGHT = 1.62;

const BONE_ROOT = 0;
const BONE_PELVIS = 1;
const BONE_SPINE = 2;
const BONE_CHEST = 3;
const BONE_HEAD = 4;
const BONE_HAIR_BACK = 5;
const BONE_UPPER_ARM_L = 6;
const BONE_FOREARM_L = 7;
const BONE_UPPER_ARM_R = 8;
const BONE_FOREARM_R = 9;
const BONE_THIGH_L = 10;
const BONE_SHIN_L = 11;
const BONE_THIGH_R = 12;
const BONE_SHIN_R = 13;

const _tmpV = new THREE.Vector3();
const _tmpEuler = new THREE.Euler();
const _tmpQuat = new THREE.Quaternion();

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function quatTrack(
  boneName: string,
  times: number[],
  eulers: Array<[number, number, number]>,
): THREE.QuaternionKeyframeTrack {
  const values: number[] = [];
  for (let i = 0; i < eulers.length; i++) {
    _tmpEuler.set(eulers[i][0], eulers[i][1], eulers[i][2], 'XYZ');
    _tmpQuat.setFromEuler(_tmpEuler);
    values.push(_tmpQuat.x, _tmpQuat.y, _tmpQuat.z, _tmpQuat.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values);
}

function posTrack(
  boneName: string,
  times: number[],
  positions: Array<[number, number, number]>,
): THREE.VectorKeyframeTrack {
  const values: number[] = [];
  for (let i = 0; i < positions.length; i++) {
    values.push(positions[i][0], positions[i][1], positions[i][2]);
  }
  return new THREE.VectorKeyframeTrack(`${boneName}.position`, times, values);
}

/**
 * Playable 3D Commander Heroine powered by `/assets/commander_girl_3d_face_legs_fixed.glb`.
 * Normalizes the GLB cleanly to 1.62m (+Z forward, boot soles at y = 0),
 * repairs Tripo PBR material darkening, binds a 14-bone skeletal rig AFTER
 * world matrices are initialized (preventing skin explosion/giant scaling),
 * and drives cross-faded AnimationMixer locomotion + Runic Shield FX.
 */
export class ProceduralCommanderHeroine {
  public readonly root = new THREE.Group();
  public readonly modelGroup = new THREE.Group();
  public readonly projectileGroup = new THREE.Group();

  private readonly isSoftwareGl: boolean;
  private disposed = false;

  private mixer: THREE.AnimationMixer | null = null;
  private actions: Partial<Record<AnimState, THREE.AnimationAction>> = {};
  private currentAnim: AnimState = 'idle';
  private bones: THREE.Bone[] = [];

  private readonly castSigilMesh: THREE.Mesh;
  private readonly castSigilMat: THREE.MeshBasicMaterial;

  // Runic Shield 3D Barrier
  private readonly shieldGroup = new THREE.Group();
  private readonly shieldSphere: THREE.Mesh;
  private readonly shieldSphereMat: THREE.MeshBasicMaterial;
  private readonly shieldRingA: THREE.Mesh;
  private readonly shieldRingB: THREE.Mesh;
  private readonly shieldRingMat: THREE.MeshBasicMaterial;

  private shieldHitPulse = 0;
  private castAnimTimer = 0;
  private currentCastBlend = 0;
  private currentHairPitch = 0;

  // Pre-allocated projectile pool (zero GC)
  public readonly projectiles: HeroProjectile[] = [];
  private readonly projGeo: THREE.OctahedronGeometry;
  private readonly projMats: Record<'arcane' | 'fire' | 'lightning' | 'frost', THREE.MeshBasicMaterial>;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  constructor(isSoftwareGl: boolean) {
    this.isSoftwareGl = isSoftwareGl;
    this.root.add(this.modelGroup);

    const addGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.disposables.push(g);
      return g;
    };

    // Arcane casting sigil orb (re-parented to forearmR bone once GLB loads)
    this.castSigilMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposables.push(this.castSigilMat);
    this.castSigilMesh = new THREE.Mesh(
      addGeo(new THREE.TorusGeometry(0.12, 0.014, 8, 20)),
      this.castSigilMat,
    );
    this.castSigilMesh.position.set(0, -0.20, 0.14);
    this.castSigilMesh.visible = false;
    this.modelGroup.add(this.castSigilMesh);

    // Runic Shield Barrier scaled cleanly to 1.62m commander height
    this.shieldGroup.position.set(0, 0.86, 0);
    this.shieldSphereMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposables.push(this.shieldSphereMat);
    this.shieldSphere = new THREE.Mesh(
      addGeo(new THREE.IcosahedronGeometry(1.04, 1)),
      this.shieldSphereMat,
    );
    this.shieldGroup.add(this.shieldSphere);

    this.shieldRingMat = new THREE.MeshBasicMaterial({
      color: 0xfde68a,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.disposables.push(this.shieldRingMat);
    this.shieldRingA = new THREE.Mesh(
      addGeo(new THREE.TorusGeometry(1.02, 0.022, 6, 36)),
      this.shieldRingMat,
    );
    this.shieldRingB = new THREE.Mesh(
      addGeo(new THREE.TorusGeometry(0.94, 0.019, 6, 36)),
      this.shieldRingMat,
    );
    this.shieldRingA.rotation.x = Math.PI * 0.35;
    this.shieldRingB.rotation.y = Math.PI * 0.42;
    this.shieldGroup.add(this.shieldRingA, this.shieldRingB);
    this.shieldGroup.visible = false;
    this.root.add(this.shieldGroup);

    // Pre-allocated Arcane/Elemental Projectile Pool
    this.projGeo = addGeo(new THREE.OctahedronGeometry(0.22, 0));
    this.projMats = {
      arcane: new THREE.MeshBasicMaterial({ color: 0x67e8f9 }),
      fire: new THREE.MeshBasicMaterial({ color: 0xfb923c }),
      lightning: new THREE.MeshBasicMaterial({ color: 0x93c5fd }),
      frost: new THREE.MeshBasicMaterial({ color: 0xa5f3fc }),
    };
    Object.values(this.projMats).forEach((m) => this.disposables.push(m));

    for (let i = 0; i < 24; i++) {
      const mesh = new THREE.Mesh(this.projGeo, this.projMats.arcane);
      mesh.visible = false;
      this.projectileGroup.add(mesh);
      this.projectiles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        damage: 28,
        radius: 1.0,
        life: 0,
        element: 'arcane',
        mesh,
      });
    }

    this.loadHeroineGlb();
  }

  private loadHeroineGlb(): void {
    const loader = new GLTFLoader();
    loader.load(
      HEROINE_GLB_URL,
      (gltf) => {
        if (this.disposed) return;

        const sourceMeshes: THREE.Mesh[] = [];
        gltf.scene.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            sourceMeshes.push(obj as THREE.Mesh);
          }
        });
        if (sourceMeshes.length === 0) return;

        // Compute raw geometry bounding box directly (independent of GLB scene node transforms)
        const rawBox = new THREE.Box3();
        for (const m of sourceMeshes) {
          m.geometry.computeBoundingBox();
          if (m.geometry.boundingBox) {
            rawBox.union(m.geometry.boundingBox);
          }
        }
        const rawHeight = Math.max(0.01, rawBox.max.y - rawBox.min.y);
        const scale = TARGET_HEIGHT / rawHeight;
        const minY = rawBox.min.y;

        // Build 14-bone skeletal hierarchy matching normalized 1.62m space (+Z forward)
        const bones = this.createHumanoidSkeleton();
        this.bones = bones;

        const rigGroup = new THREE.Group();
        rigGroup.add(bones[BONE_ROOT]);

        // Attach cast sigil right to the right forearm casting hand
        bones[BONE_FOREARM_R].add(this.castSigilMesh);
        this.castSigilMesh.position.set(-0.02, -0.20, 0.13);

        const skinnedMeshes: THREE.SkinnedMesh[] = [];
        for (const src of sourceMeshes) {
          const geo = this.normalizeAndSkinGeometry(src.geometry, minY, scale);
          this.disposables.push(geo);

          const srcMat = src.material;
          if (Array.isArray(srcMat)) {
            srcMat.forEach((m) => {
              this.tunePbrMaterial(m);
              this.disposables.push(m);
            });
          } else if (srcMat) {
            this.tunePbrMaterial(srcMat);
            this.disposables.push(srcMat);
          }

          const skinned = new THREE.SkinnedMesh(geo, srcMat);
          skinned.castShadow = !this.isSoftwareGl;
          skinned.receiveShadow = !this.isSoftwareGl;
          skinned.frustumCulled = false;
          rigGroup.add(skinned);
          skinnedMeshes.push(skinned);
        }

        // CRITICAL: Update bind-pose matrices & bind Skeleton in local Identity space BEFORE attaching to modelGroup!
        // Because GLB loads asynchronously after spawn, modelGroup may already be translated/rotated in world space.
        rigGroup.updateMatrixWorld(true);

        const sharedSkeleton = new THREE.Skeleton(bones);
        for (const skinned of skinnedMeshes) {
          skinned.bind(sharedSkeleton, skinned.matrixWorld);
        }
        this.modelGroup.add(rigGroup);

        // Setup AnimationMixer & Procedural Keyframe Clips
        const mixer = new THREE.AnimationMixer(rigGroup);
        this.mixer = mixer;
        const clips = this.buildAnimationClips();
        for (const [state, clip] of Object.entries(clips) as Array<[AnimState, THREE.AnimationClip]>) {
          const action = mixer.clipAction(clip);
          action.enabled = true;
          action.setEffectiveWeight(state === 'idle' ? 1 : 0);
          action.play();
          this.actions[state] = action;
        }
        this.currentAnim = 'idle';
      },
      undefined,
      (err) => {
        console.error('Failed to load heroine GLB model:', err);
      },
    );
  }

  private tunePbrMaterial(mat: THREE.Material): void {
    const std = mat as THREE.MeshStandardMaterial;
    if (!std.isMeshStandardMaterial) return;

    // Preserve crisp anime albedo colors and remove Tripo's metallicFactor: 1 darkening
    std.color.setHex(0xffffff);
    std.metalness = 0.04;
    std.metalnessMap = null;
    std.roughness = 0.84;
    std.envMapIntensity = 1.05;
    std.side = THREE.DoubleSide;

    if (std.map) {
      std.map.colorSpace = THREE.SRGBColorSpace;
      std.map.anisotropy = 8;
      std.map.needsUpdate = true;
    }
    if (std.normalMap) {
      std.normalScale.set(0.55, 0.55);
    }
    std.needsUpdate = true;
  }

  private createHumanoidSkeleton(): THREE.Bone[] {
    const root = new THREE.Bone();
    root.name = 'hero_root';

    const pelvis = new THREE.Bone();
    pelvis.name = 'hero_pelvis';
    pelvis.position.set(0, 0.81, 0);
    root.add(pelvis);

    const spine = new THREE.Bone();
    spine.name = 'hero_spine';
    spine.position.set(0, 0.15, 0);
    pelvis.add(spine);

    const chest = new THREE.Bone();
    chest.name = 'hero_chest';
    chest.position.set(0, 0.18, 0);
    spine.add(chest);

    const head = new THREE.Bone();
    head.name = 'hero_head';
    head.position.set(0, 0.17, 0);
    chest.add(head);

    const hairBack = new THREE.Bone();
    hairBack.name = 'hero_hairBack';
    hairBack.position.set(0, 0.10, -0.09);
    chest.add(hairBack);

    const upperArmL = new THREE.Bone();
    upperArmL.name = 'hero_upperArmL';
    upperArmL.position.set(0.138, 0.06, 0.01);
    chest.add(upperArmL);

    const forearmL = new THREE.Bone();
    forearmL.name = 'hero_forearmL';
    forearmL.position.set(0.028, -0.21, 0.01);
    upperArmL.add(forearmL);

    const upperArmR = new THREE.Bone();
    upperArmR.name = 'hero_upperArmR';
    upperArmR.position.set(-0.138, 0.06, 0.01);
    chest.add(upperArmR);

    const forearmR = new THREE.Bone();
    forearmR.name = 'hero_forearmR';
    forearmR.position.set(-0.028, -0.21, 0.01);
    upperArmR.add(forearmR);

    const thighL = new THREE.Bone();
    thighL.name = 'hero_thighL';
    thighL.position.set(0.082, -0.04, 0.0);
    pelvis.add(thighL);

    const shinL = new THREE.Bone();
    shinL.name = 'hero_shinL';
    shinL.position.set(0, -0.35, 0.0);
    thighL.add(shinL);

    const thighR = new THREE.Bone();
    thighR.name = 'hero_thighR';
    thighR.position.set(-0.082, -0.04, 0.0);
    pelvis.add(thighR);

    const shinR = new THREE.Bone();
    shinR.name = 'hero_shinR';
    shinR.position.set(0, -0.35, 0.0);
    thighR.add(shinR);

    return [
      root,
      pelvis,
      spine,
      chest,
      head,
      hairBack,
      upperArmL,
      forearmL,
      upperArmR,
      forearmR,
      thighL,
      shinL,
      thighR,
      shinR,
    ];
  }

  private normalizeAndSkinGeometry(
    sourceGeo: THREE.BufferGeometry,
    minY: number,
    scale: number,
  ): THREE.BufferGeometry {
    const geo = sourceGeo.clone();
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const norm = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const count = pos.count;

    const skinIndices = new Uint16Array(count * 4);
    const skinWeights = new Float32Array(count * 4);

    for (let i = 0; i < count; i++) {
      const ox = pos.getX(i);
      const oy = pos.getY(i);
      const oz = pos.getZ(i);

      // Rotate -PI/2 around Y & recenter so +X raw becomes +Z forward, -Z becomes +X left, soles rest at y = 0
      const x = -(oz + 0.022) * scale;
      const y = (oy - minY) * scale;
      const z = (ox - 0.016) * scale;
      pos.setXYZ(i, x, y, z);

      if (norm) {
        const nx = norm.getX(i);
        const ny = norm.getY(i);
        const nz = norm.getZ(i);
        _tmpV.set(-nz, ny, nx).normalize();
        norm.setXYZ(i, _tmpV.x, _tmpV.y, _tmpV.z);
      }

      // Compute up to 4 smooth anatomical bone weights in 1.62m space
      const influences: Array<[number, number]> = [];

      if (y < 0.84) {
        const isLeft = x >= 0;
        const thigh = isLeft ? BONE_THIGH_L : BONE_THIGH_R;
        const shin = isLeft ? BONE_SHIN_L : BONE_SHIN_R;

        const kneeBlend = smoothstep(0.48, 0.37, y);
        const legWeight = 1 - smoothstep(0.71, 0.84, y);
        const pelvisWeight = 1 - legWeight;

        const wThigh = legWeight * (1 - kneeBlend);
        const wShin = legWeight * kneeBlend;

        if (pelvisWeight > 0.001) influences.push([BONE_PELVIS, pelvisWeight]);
        if (wThigh > 0.001) influences.push([thigh, wThigh]);
        if (wShin > 0.001) influences.push([shin, wShin]);
      } else {
        const wHead = smoothstep(1.26, 1.35, y) * (1 - smoothstep(-0.06, -0.10, z) * smoothstep(1.35, 1.26, y));
        const wHair =
          smoothstep(-0.055, -0.10, z) *
          smoothstep(0.86, 0.94, y) *
          smoothstep(1.36, 1.26, y);

        const armGate =
          smoothstep(0.11, 0.155, Math.abs(x)) *
          smoothstep(0.89, 0.96, y) *
          smoothstep(1.30, 1.22, y) *
          smoothstep(-0.075, -0.025, z);

        const torsoRemain = Math.max(0, 1 - wHead - wHair - armGate);

        if (wHead > 0.001) influences.push([BONE_HEAD, wHead]);
        if (wHair > 0.001) influences.push([BONE_HAIR_BACK, wHair]);

        if (armGate > 0.001) {
          const isLeft = x >= 0;
          const upper = isLeft ? BONE_UPPER_ARM_L : BONE_UPPER_ARM_R;
          const fore = isLeft ? BONE_FOREARM_L : BONE_FOREARM_R;
          const foreBlend = smoothstep(1.08, 0.97, y);
          const wUpper = armGate * (1 - foreBlend);
          const wFore = armGate * foreBlend;
          if (wUpper > 0.001) influences.push([upper, wUpper]);
          if (wFore > 0.001) influences.push([fore, wFore]);
        }

        if (torsoRemain > 0.001) {
          const wChest = smoothstep(0.98, 1.18, y);
          const wPelvis = smoothstep(0.98, 0.84, y);
          const wSpine = Math.max(0, 1 - wChest - wPelvis);
          const sumT = Math.max(0.0001, wChest + wSpine + wPelvis);
          if (wChest > 0.001) influences.push([BONE_CHEST, torsoRemain * (wChest / sumT)]);
          if (wSpine > 0.001) influences.push([BONE_SPINE, torsoRemain * (wSpine / sumT)]);
          if (wPelvis > 0.001) influences.push([BONE_PELVIS, torsoRemain * (wPelvis / sumT)]);
        }
      }

      if (influences.length === 0) {
        influences.push([BONE_PELVIS, 1]);
      }

      influences.sort((a, b) => b[1] - a[1]);
      const top = influences.slice(0, 4);
      let sum = 0;
      for (let j = 0; j < top.length; j++) sum += top[j][1];
      if (sum <= 0.0001) {
        top[0] = [BONE_PELVIS, 1];
        sum = 1;
      }

      const base = i * 4;
      for (let j = 0; j < 4; j++) {
        if (j < top.length) {
          skinIndices[base + j] = top[j][0];
          skinWeights[base + j] = top[j][1] / sum;
        } else {
          skinIndices[base + j] = 0;
          skinWeights[base + j] = 0;
        }
      }
    }

    pos.needsUpdate = true;
    if (norm) norm.needsUpdate = true;
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  }

  private buildAnimationClips(): Record<AnimState, THREE.AnimationClip> {
    // 1. Calm Military Stance (Idle)
    const idle = new THREE.AnimationClip('idle', 2.4, [
      posTrack('hero_pelvis', [0, 1.2, 2.4], [
        [0, 0.81, 0],
        [0, 0.822, 0],
        [0, 0.81, 0],
      ]),
      quatTrack('hero_pelvis', [0, 1.2, 2.4], [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ]),
      quatTrack('hero_chest', [0, 1.2, 2.4], [
        [-0.01, 0, 0],
        [0.02, 0, 0],
        [-0.01, 0, 0],
      ]),
      quatTrack('hero_head', [0, 1.2, 2.4], [
        [0.01, -0.035, 0],
        [-0.01, 0.035, 0],
        [0.01, -0.035, 0],
      ]),
      quatTrack('hero_upperArmL', [0, 1.2, 2.4], [
        [0.02, 0, 0.03],
        [-0.01, 0, 0.05],
        [0.02, 0, 0.03],
      ]),
      quatTrack('hero_upperArmR', [0, 1.2, 2.4], [
        [0.02, 0, -0.03],
        [-0.01, 0, -0.05],
        [0.02, 0, -0.03],
      ]),
      quatTrack('hero_forearmL', [0, 2.4], [[0, 0, 0], [0, 0, 0]]),
      quatTrack('hero_forearmR', [0, 2.4], [[0, 0, 0], [0, 0, 0]]),
      quatTrack('hero_thighL', [0, 2.4], [[0, 0, 0.02], [0, 0, 0.02]]),
      quatTrack('hero_thighR', [0, 2.4], [[0, 0, -0.02], [0, 0, -0.02]]),
      quatTrack('hero_shinL', [0, 2.4], [[0, 0, 0], [0, 0, 0]]),
      quatTrack('hero_shinR', [0, 2.4], [[0, 0, 0], [0, 0, 0]]),
    ]);

    // 2. Smooth Walk Cycle (0.8s loop)
    const walkT = [0, 0.2, 0.4, 0.6, 0.8];
    const walk = new THREE.AnimationClip('walk', 0.8, [
      posTrack('hero_pelvis', walkT, [
        [0, 0.80, 0],
        [0, 0.83, 0],
        [0, 0.80, 0],
        [0, 0.83, 0],
        [0, 0.80, 0],
      ]),
      quatTrack('hero_pelvis', walkT, [
        [0.03, 0.05, 0],
        [0.02, 0, -0.02],
        [0.03, -0.05, 0],
        [0.02, 0, 0.02],
        [0.03, 0.05, 0],
      ]),
      quatTrack('hero_chest', walkT, [
        [0.04, -0.05, 0],
        [0.04, 0, 0],
        [0.04, 0.05, 0],
        [0.04, 0, 0],
        [0.04, -0.05, 0],
      ]),
      quatTrack('hero_head', walkT, [
        [-0.03, 0.02, 0],
        [-0.02, 0, 0],
        [-0.03, -0.02, 0],
        [-0.02, 0, 0],
        [-0.03, 0.02, 0],
      ]),
      quatTrack('hero_thighL', walkT, [
        [-0.40, 0, 0.02],
        [-0.12, 0, 0.02],
        [0.40, 0, 0.02],
        [0.05, 0, 0.02],
        [-0.40, 0, 0.02],
      ]),
      quatTrack('hero_shinL', walkT, [
        [0.10, 0, 0],
        [0.46, 0, 0],
        [0.12, 0, 0],
        [0.05, 0, 0],
        [0.10, 0, 0],
      ]),
      quatTrack('hero_thighR', walkT, [
        [0.40, 0, -0.02],
        [0.05, 0, -0.02],
        [-0.40, 0, -0.02],
        [-0.12, 0, -0.02],
        [0.40, 0, -0.02],
      ]),
      quatTrack('hero_shinR', walkT, [
        [0.12, 0, 0],
        [0.05, 0, 0],
        [0.10, 0, 0],
        [0.46, 0, 0],
        [0.12, 0, 0],
      ]),
      quatTrack('hero_upperArmL', walkT, [
        [0.32, 0, 0.04],
        [0, 0, 0.04],
        [-0.32, 0, 0.04],
        [0, 0, 0.04],
        [0.32, 0, 0.04],
      ]),
      quatTrack('hero_upperArmR', walkT, [
        [-0.32, 0, -0.04],
        [0, 0, -0.04],
        [0.32, 0, -0.04],
        [0, 0, -0.04],
        [-0.32, 0, -0.04],
      ]),
      quatTrack('hero_forearmL', walkT, [
        [-0.15, 0, 0],
        [-0.25, 0, 0],
        [-0.35, 0, 0],
        [-0.20, 0, 0],
        [-0.15, 0, 0],
      ]),
      quatTrack('hero_forearmR', walkT, [
        [-0.35, 0, 0],
        [-0.20, 0, 0],
        [-0.15, 0, 0],
        [-0.25, 0, 0],
        [-0.35, 0, 0],
      ]),
    ]);

    // 3. Energetic Sprint Cycle (0.56s loop)
    const runT = [0, 0.14, 0.28, 0.42, 0.56];
    const sprint = new THREE.AnimationClip('sprint', 0.56, [
      posTrack('hero_pelvis', runT, [
        [0, 0.77, 0],
        [0, 0.84, 0],
        [0, 0.77, 0],
        [0, 0.84, 0],
        [0, 0.77, 0],
      ]),
      quatTrack('hero_pelvis', runT, [
        [0.12, 0.08, 0],
        [0.10, 0, -0.03],
        [0.12, -0.08, 0],
        [0.10, 0, 0.03],
        [0.12, 0.08, 0],
      ]),
      quatTrack('hero_chest', runT, [
        [0.10, -0.08, 0],
        [0.09, 0, 0],
        [0.10, 0.08, 0],
        [0.09, 0, 0],
        [0.10, -0.08, 0],
      ]),
      quatTrack('hero_head', runT, [
        [-0.14, 0.03, 0],
        [-0.12, 0, 0],
        [-0.14, -0.03, 0],
        [-0.12, 0, 0],
        [-0.14, 0.03, 0],
      ]),
      quatTrack('hero_thighL', runT, [
        [-0.65, 0, 0.03],
        [-0.18, 0, 0.03],
        [0.62, 0, 0.03],
        [0.05, 0, 0.03],
        [-0.65, 0, 0.03],
      ]),
      quatTrack('hero_shinL', runT, [
        [0.18, 0, 0],
        [0.82, 0, 0],
        [0.24, 0, 0],
        [0.12, 0, 0],
        [0.18, 0, 0],
      ]),
      quatTrack('hero_thighR', runT, [
        [0.62, 0, -0.03],
        [0.05, 0, -0.03],
        [-0.65, 0, -0.03],
        [-0.18, 0, -0.03],
        [0.62, 0, -0.03],
      ]),
      quatTrack('hero_shinR', runT, [
        [0.24, 0, 0],
        [0.12, 0, 0],
        [0.18, 0, 0],
        [0.82, 0, 0],
        [0.24, 0, 0],
      ]),
      quatTrack('hero_upperArmL', runT, [
        [0.52, 0, 0.06],
        [0, 0, 0.06],
        [-0.55, 0, 0.06],
        [0, 0, 0.06],
        [0.52, 0, 0.06],
      ]),
      quatTrack('hero_upperArmR', runT, [
        [-0.55, 0, -0.06],
        [0, 0, -0.06],
        [0.52, 0, -0.06],
        [0, 0, -0.06],
        [-0.55, 0, -0.06],
      ]),
      quatTrack('hero_forearmL', runT, [
        [-0.65, 0, 0],
        [-0.75, 0, 0],
        [-0.85, 0, 0],
        [-0.70, 0, 0],
        [-0.65, 0, 0],
      ]),
      quatTrack('hero_forearmR', runT, [
        [-0.85, 0, 0],
        [-0.70, 0, 0],
        [-0.65, 0, 0],
        [-0.75, 0, 0],
        [-0.85, 0, 0],
      ]),
    ]);

    // 4. Mid-air Jump / Glide Pose
    const jump = new THREE.AnimationClip('jump', 1.0, [
      posTrack('hero_pelvis', [0, 1], [[0, 0.81, 0], [0, 0.81, 0]]),
      quatTrack('hero_pelvis', [0, 1], [[0.06, 0, 0], [0.06, 0, 0]]),
      quatTrack('hero_chest', [0, 1], [[0.05, 0, 0], [0.05, 0, 0]]),
      quatTrack('hero_head', [0, 1], [[-0.08, 0, 0], [-0.08, 0, 0]]),
      quatTrack('hero_thighL', [0, 0.5, 1], [[-0.42, 0, 0.06], [-0.34, 0, 0.06], [-0.42, 0, 0.06]]),
      quatTrack('hero_shinL', [0, 0.5, 1], [[0.58, 0, 0], [0.46, 0, 0], [0.58, 0, 0]]),
      quatTrack('hero_thighR', [0, 0.5, 1], [[0.18, 0, -0.06], [0.24, 0, -0.06], [0.18, 0, -0.06]]),
      quatTrack('hero_shinR', [0, 0.5, 1], [[0.28, 0, 0], [0.34, 0, 0], [0.28, 0, 0]]),
      quatTrack('hero_upperArmL', [0, 1], [[-0.25, 0, 0.24], [-0.25, 0, 0.24]]),
      quatTrack('hero_upperArmR', [0, 1], [[-0.25, 0, -0.24], [-0.25, 0, -0.24]]),
      quatTrack('hero_forearmL', [0, 1], [[-0.35, 0, 0], [-0.35, 0, 0]]),
      quatTrack('hero_forearmR', [0, 1], [[-0.35, 0, 0], [-0.35, 0, 0]]),
    ]);

    // 5. Swimming Stroke Pose
    const swimT = [0, 0.45, 0.9];
    const swim = new THREE.AnimationClip('swim', 0.9, [
      posTrack('hero_pelvis', swimT, [[0, 0.52, 0], [0, 0.56, 0], [0, 0.52, 0]]),
      quatTrack('hero_pelvis', swimT, [[1.05, 0, 0], [1.02, 0, 0], [1.05, 0, 0]]),
      quatTrack('hero_chest', swimT, [[-0.18, 0, 0], [-0.14, 0, 0], [-0.18, 0, 0]]),
      quatTrack('hero_head', swimT, [[-0.55, 0, 0], [-0.50, 0, 0], [-0.55, 0, 0]]),
      quatTrack('hero_thighL', swimT, [[0.35, 0, 0.05], [-0.35, 0, 0.05], [0.35, 0, 0.05]]),
      quatTrack('hero_thighR', swimT, [[-0.35, 0, -0.05], [0.35, 0, -0.05], [-0.35, 0, -0.05]]),
      quatTrack('hero_shinL', swimT, [[0.22, 0, 0], [0.12, 0, 0], [0.22, 0, 0]]),
      quatTrack('hero_shinR', swimT, [[0.12, 0, 0], [0.22, 0, 0], [0.12, 0, 0]]),
      quatTrack('hero_upperArmL', swimT, [[-0.85, 0, 0.25], [-0.15, 0, 0.48], [-0.85, 0, 0.25]]),
      quatTrack('hero_upperArmR', swimT, [[-0.15, 0, -0.48], [-0.85, 0, -0.25], [-0.15, 0, -0.48]]),
      quatTrack('hero_forearmL', swimT, [[-0.3, 0, 0], [-0.55, 0, 0], [-0.3, 0, 0]]),
      quatTrack('hero_forearmR', swimT, [[-0.55, 0, 0], [-0.3, 0, 0], [-0.55, 0, 0]]),
    ]);

    // 6. Dragon Saddle Mounted Pose
    const mounted = new THREE.AnimationClip('mounted', 1.6, [
      posTrack('hero_pelvis', [0, 0.8, 1.6], [
        [0, 0.16, 0],
        [0, 0.18, 0],
        [0, 0.16, 0],
      ]),
      quatTrack('hero_pelvis', [0, 0.8, 1.6], [[0.14, 0, 0], [0.16, 0, 0], [0.14, 0, 0]]),
      quatTrack('hero_chest', [0, 0.8, 1.6], [[0.08, 0, 0], [0.11, 0, 0], [0.08, 0, 0]]),
      quatTrack('hero_head', [0, 0.8, 1.6], [[-0.14, 0, 0], [-0.16, 0, 0], [-0.14, 0, 0]]),
      quatTrack('hero_thighL', [0, 1.6], [[-1.08, 0, 0.34], [-1.08, 0, 0.34]]),
      quatTrack('hero_thighR', [0, 1.6], [[-1.08, 0, -0.34], [-1.08, 0, -0.34]]),
      quatTrack('hero_shinL', [0, 1.6], [[1.15, 0, 0], [1.15, 0, 0]]),
      quatTrack('hero_shinR', [0, 1.6], [[1.15, 0, 0], [1.15, 0, 0]]),
      quatTrack('hero_upperArmL', [0, 1.6], [[-0.65, 0, 0.14], [-0.65, 0, 0.14]]),
      quatTrack('hero_upperArmR', [0, 1.6], [[-0.65, 0, -0.14], [-0.65, 0, -0.14]]),
      quatTrack('hero_forearmL', [0, 1.6], [[-0.45, 0, 0], [-0.45, 0, 0]]),
      quatTrack('hero_forearmR', [0, 1.6], [[-0.45, 0, 0], [-0.45, 0, 0]]),
    ]);

    return { idle, walk, sprint, jump, swim, mounted };
  }

  private switchAnimState(next: AnimState): void {
    if (this.currentAnim === next) return;
    const prevAction = this.actions[this.currentAnim];
    const nextAction = this.actions[next];
    if (!nextAction) return;

    nextAction.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    if (prevAction) {
      prevAction.crossFadeTo(nextAction, 0.18, true);
    }
    this.currentAnim = next;
  }

  public setFirstPersonHidden(hidden: boolean): void {
    this.modelGroup.visible = !hidden;
  }

  public triggerCastAnimation(): void {
    this.castAnimTimer = 0.42;
  }

  public triggerShieldHit(): void {
    this.shieldHitPulse = 1.0;
  }

  public fireProjectile(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    element: 'arcane' | 'fire' | 'lightning' | 'frost',
    damage: number,
    speed = 58,
  ): void {
    let slot = this.projectiles.find((p) => !p.active);
    if (!slot) slot = this.projectiles[0];
    slot.active = true;
    slot.element = element;
    slot.damage = damage;
    slot.radius = element === 'fire' ? 1.4 : 1.05;
    slot.life = 2.4;
    slot.pos.copy(origin);
    _tmpV.copy(direction).normalize();
    slot.vel.copy(_tmpV).multiplyScalar(speed);
    slot.mesh.material = this.projMats[element];
    slot.mesh.position.copy(origin);
    slot.mesh.scale.set(0.85, 0.85, 1.85);
    slot.mesh.lookAt(origin.x + _tmpV.x, origin.y + _tmpV.y, origin.z + _tmpV.z);
    slot.mesh.visible = true;
    this.triggerCastAnimation();
  }

  public updateProjectiles(dt: number): void {
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      p.mesh.rotation.z += dt * 10;
    }
  }

  public updateAnimation(
    dt: number,
    elapsed: number,
    opts: {
      mounted: boolean;
      moving: boolean;
      sprinting: boolean;
      swimming: boolean;
      onGround: boolean;
      shieldRatio: number;
      shieldActive: boolean;
      aegisLevel: number;
    },
  ): void {
    if (this.castAnimTimer > 0) this.castAnimTimer = Math.max(0, this.castAnimTimer - dt);
    if (this.shieldHitPulse > 0) this.shieldHitPulse = Math.max(0, this.shieldHitPulse - dt * 2.8);

    const showShield = opts.shieldActive && opts.shieldRatio > 0.01;
    this.shieldGroup.visible = showShield;
    if (showShield) {
      const baseColor = opts.aegisLevel >= 2 ? 0xfde68a : 0x38bdf8;
      this.shieldSphereMat.color.setHex(this.shieldHitPulse > 0.2 ? 0xffffff : baseColor);
      this.shieldSphereMat.opacity =
        (0.14 + opts.shieldRatio * 0.16 + this.shieldHitPulse * 0.45) *
        (0.9 + 0.1 * Math.sin(elapsed * 6));
      this.shieldRingMat.opacity = 0.28 + opts.shieldRatio * 0.35 + this.shieldHitPulse * 0.4;
      this.shieldSphere.rotation.y = elapsed * 0.55;
      this.shieldSphere.rotation.x = Math.sin(elapsed * 0.7) * 0.2;
      this.shieldRingA.rotation.z = elapsed * 1.4;
      this.shieldRingB.rotation.x = -elapsed * 1.1;
    }

    if (this.mixer && this.bones.length > 0) {
      const targetState: AnimState = opts.mounted
        ? 'mounted'
        : opts.swimming
          ? 'swim'
          : !opts.onGround
            ? 'jump'
            : opts.moving
              ? opts.sprinting
                ? 'sprint'
                : 'walk'
              : 'idle';

      this.switchAnimState(targetState);
      this.mixer.update(dt);

      const targetCastBlend = this.castAnimTimer > 0 ? 1 : 0;
      this.currentCastBlend = THREE.MathUtils.damp(this.currentCastBlend, targetCastBlend, 18, dt);
      if (this.currentCastBlend > 0.02) {
        _tmpEuler.set(-1.35, 0, -0.14, 'XYZ');
        _tmpQuat.setFromEuler(_tmpEuler);
        this.bones[BONE_UPPER_ARM_R].quaternion.slerp(_tmpQuat, this.currentCastBlend);

        _tmpEuler.set(-0.25, 0, 0, 'XYZ');
        _tmpQuat.setFromEuler(_tmpEuler);
        this.bones[BONE_FOREARM_R].quaternion.slerp(_tmpQuat, this.currentCastBlend);
      }

      const targetHairPitch = opts.mounted
        ? 0.38 + Math.sin(elapsed * 7) * 0.07
        : opts.sprinting
          ? 0.30 + Math.sin(elapsed * 11) * 0.06
          : opts.moving
            ? 0.14 + Math.sin(elapsed * 7) * 0.04
            : 0.03 + Math.sin(elapsed * 2) * 0.015;
      this.currentHairPitch = THREE.MathUtils.damp(this.currentHairPitch, targetHairPitch, 9, dt);
      this.bones[BONE_HAIR_BACK].rotation.set(this.currentHairPitch, 0, 0);
    }

    if (this.castAnimTimer > 0) {
      this.castSigilMesh.visible = true;
      this.castSigilMat.opacity = Math.min(0.95, this.castAnimTimer * 2.8);
      this.castSigilMesh.rotation.z = elapsed * 6;
    } else {
      this.castSigilMesh.visible = false;
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.mixer?.stopAllAction();
    for (const d of this.disposables) d.dispose();
  }
}
