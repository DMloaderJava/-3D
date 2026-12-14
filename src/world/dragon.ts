import * as THREE from 'three';
import { ProceduralTextures } from './textures';

export type DragonMode = 'idle' | 'flying_to_player' | 'ridden' | 'landing';
export type BreathElement = 'fire' | 'lightning' | 'frost';

interface WingRig {
  innerPivot: THREE.Group;
  outerPivot: THREE.Group;
  tipAnchor: THREE.Object3D;
}

interface FireParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
  size: number;
}

const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _quatA = new THREE.Quaternion();

/**
 * Generates a curved, cambered, scalloped aerodynamic wing membrane panel
 * across 4 corner points (p00 = shoulder/wrist, p10 = outer finger tip,
 * p11 = trailing outer tip, p01 = inner trailing root).
 */
function buildCamberedWingPanel(
  p00: THREE.Vector3,
  p10: THREE.Vector3,
  p11: THREE.Vector3,
  p01: THREE.Vector3,
  cols = 6,
  rows = 4,
  camber = 0.24,
  scallopDepth = 0.22,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const tmpTop = new THREE.Vector3();
  const tmpBot = new THREE.Vector3();
  const pt = new THREE.Vector3();

  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      tmpTop.lerpVectors(p00, p10, u);
      tmpBot.lerpVectors(p01, p11, u);
      pt.lerpVectors(tmpTop, tmpBot, v);

      // Aerodynamic airfoil camber lift in middle of panel + scalloped trailing edge curve
      const arch = Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * camber;
      pt.y += arch;

      // Trailing edge scallop pulls gently forward between finger spars
      if (v > 0.45) {
        const edgeFactor = (v - 0.45) / 0.55;
        const scallop = Math.sin(u * Math.PI) * scallopDepth * edgeFactor;
        pt.z += scallop;
      }

      positions.push(pt.x, pt.y, pt.z);
      uvs.push(u, v);
    }
  }

  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * stride + c;
      const b = a + 1;
      const d = (r + 1) * stride + c;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export class ProceduralDragon {
  public readonly root = new THREE.Group();
  public readonly bodyPivot = new THREE.Group();
  public readonly saddleAnchor = new THREE.Object3D();

  public mode: DragonMode = 'idle';
  public velocity = new THREE.Vector3();
  public speed = 0;
  public yaw = 0;
  public pitch = 0;
  public bank = 0;
  public wingPhase = 0;
  public flapStrength = 0;
  public breathActive = false;
  public breathElement: BreathElement = 'fire';
  public fireScale = 1.0;

  private readonly neckSegments: THREE.Group[] = [];
  private readonly tailSegments: THREE.Group[] = [];
  private readonly jawPivot = new THREE.Group();
  private readonly headGroup = new THREE.Group();
  private readonly leftWing: WingRig;
  private readonly rightWing: WingRig;
  private readonly legs: THREE.Group[] = [];
  private readonly contactShadowMesh: THREE.Mesh;
  private readonly fireLight: THREE.PointLight;
  private readonly mouthOrigin = new THREE.Object3D();
  private readonly throatGlowMesh: THREE.Mesh;
  private readonly throatGlowMat: THREE.MeshBasicMaterial;

  // Pre-allocated fire breath particle system (zero GC)
  private readonly firePoints: THREE.Points;
  private readonly fireParticles: FireParticle[] = [];
  private readonly firePositions: Float32Array;
  private readonly fireColors: Float32Array;
  private fireSpawnCursor = 0;

  // Pre-allocated wingtip air-vortex trail particles
  private readonly trailPoints: THREE.Points;
  private readonly trailParticles: FireParticle[] = [];
  private readonly trailPositions: Float32Array;
  private readonly trailColors: Float32Array;
  private trailCursor = 0;

  private readonly disposables: Array<{ dispose: () => void }> = [];
  private prevSinWing = 0;
  public onWingDownstroke?: () => void;

  constructor(textures: ProceduralTextures, isSoftwareGl: boolean) {
    this.root.add(this.bodyPivot);

    const scaleMat = new THREE.MeshPhysicalMaterial({
      map: textures.dragonScale,
      normalMap: textures.dragonScaleNormal,
      normalScale: new THREE.Vector2(1.85, 1.85),
      roughnessMap: textures.dragonScaleRoughness,
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.22,
      clearcoat: 0.42,
      clearcoatRoughness: 0.26,
      iridescence: 0.48,
      iridescenceIOR: 1.38,
    });
    const underbellyMat = new THREE.MeshStandardMaterial({
      map: textures.dragonBelly,
      normalMap: textures.dragonBellyNormal,
      normalScale: new THREE.Vector2(1.5, 1.5),
      roughnessMap: textures.dragonBellyRoughness,
      color: 0xffffff,
      roughness: 0.65,
      metalness: 0.14,
    });
    const hornMat = new THREE.MeshStandardMaterial({
      map: textures.dragonHorn,
      normalMap: textures.dragonHornNormal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      color: 0xffffff,
      roughness: 0.28,
      metalness: 0.26,
    });
    const fangMat = new THREE.MeshStandardMaterial({
      color: 0xf4efe6,
      roughness: 0.25,
      metalness: 0.08,
    });
    const wingMembraneMat = new THREE.MeshPhysicalMaterial({
      map: textures.dragonWing,
      normalMap: textures.dragonWingNormal,
      normalScale: new THREE.Vector2(1.35, 1.35),
      roughnessMap: textures.dragonWingRoughness,
      color: 0xffffff,
      emissive: 0x3b120a,
      emissiveIntensity: 0.34,
      roughness: 0.62,
      metalness: 0.04,
      sheen: 1.0,
      sheenColor: new THREE.Color('#ff8c47'),
      sheenRoughness: 0.42,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.96,
    });
    const saddleMat = new THREE.MeshStandardMaterial({
      map: textures.dragonWing,
      normalMap: textures.dragonWingNormal,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: textures.dragonWingRoughness,
      color: 0x5c3a25,
      roughness: 0.72,
      metalness: 0.12,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4a450,
      roughness: 0.22,
      metalness: 0.88,
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: 0xffc145,
      emissive: 0xff8c1a,
      emissiveIntensity: 2.2,
      roughness: 0.1,
    });

    this.disposables.push(
      scaleMat,
      underbellyMat,
      hornMat,
      fangMat,
      wingMembraneMat,
      saddleMat,
      brassMat,
      eyeMat,
    );

    // 1. Sculpted Dragon Torso (broad chest, tapered muscular waist & haunches)
    const torsoPoints = [
      new THREE.Vector2(0.01, -2.55),
      new THREE.Vector2(0.52, -2.15),
      new THREE.Vector2(0.76, -1.25),
      new THREE.Vector2(0.92, -0.25),
      new THREE.Vector2(1.16, 0.82),
      new THREE.Vector2(1.02, 1.72),
      new THREE.Vector2(0.62, 2.35),
      new THREE.Vector2(0.01, 2.55),
    ];
    const torsoGeo = new THREE.LatheGeometry(torsoPoints, 20);
    torsoGeo.rotateX(Math.PI / 2);
    torsoGeo.scale(0.92, 0.94, 1.0);
    if (torsoGeo.index && torsoGeo.attributes.uv) {
      torsoGeo.computeTangents();
    }
    this.disposables.push(torsoGeo);

    const torsoMesh = new THREE.Mesh(torsoGeo, scaleMat);
    torsoMesh.position.y = 1.68;
    torsoMesh.castShadow = !isSoftwareGl;
    torsoMesh.receiveShadow = !isSoftwareGl;
    this.bodyPivot.add(torsoMesh);

    // Armored ribbed underbelly keel
    const keelGeo = new THREE.CapsuleGeometry(0.48, 2.85, 8, 12);
    keelGeo.rotateX(Math.PI / 2);
    keelGeo.scale(1.14, 0.54, 1.0);
    if (keelGeo.index && keelGeo.attributes.uv) {
      keelGeo.computeTangents();
    }
    this.disposables.push(keelGeo);
    const keelMesh = new THREE.Mesh(keelGeo, underbellyMat);
    keelMesh.position.set(0, 1.12, 0.18);
    this.bodyPivot.add(keelMesh);

    // Swept dorsal crest spines along spine
    const spikeGeo = new THREE.ConeGeometry(0.13, 0.56, 5);
    spikeGeo.scale(0.6, 1.0, 1.35);
    this.disposables.push(spikeGeo);
    for (let i = 0; i < 6; i++) {
      const spike = new THREE.Mesh(spikeGeo, hornMat);
      spike.position.set(0, 2.56 - Math.abs(i - 2) * 0.08, 1.55 - i * 0.68);
      spike.rotation.x = -0.45;
      this.bodyPivot.add(spike);
    }

    // 2. Sculpted Rider Saddle & Brass Pommel + Stirrups
    const saddleGeo = new THREE.BoxGeometry(0.90, 0.22, 1.12);
    const pommelGeo = new THREE.CylinderGeometry(0.13, 0.17, 0.34, 8);
    this.disposables.push(saddleGeo, pommelGeo);

    const saddle = new THREE.Mesh(saddleGeo, saddleMat);
    saddle.position.set(0, 2.60, 0.35);
    this.bodyPivot.add(saddle);

    const pommel = new THREE.Mesh(pommelGeo, brassMat);
    pommel.position.set(0, 2.78, 0.84);
    pommel.rotation.x = 0.32;
    this.bodyPivot.add(pommel);

    // Positioned cleanly so mounted 1.62m commander sits flush in saddle
    this.saddleAnchor.position.set(0, 2.64, 0.24);
    this.bodyPivot.add(this.saddleAnchor);

    // 3. Continuous Collar-Jointed Multi-Segment Neck & Sculpted Dragon Head (+Z forward)
    let parentNode: THREE.Object3D = this.bodyPivot;
    const neckLens = [0.88, 0.84, 0.78, 0.72];
    const neckRadii = [0.58, 0.48, 0.40, 0.33];

    for (let i = 0; i < neckLens.length; i++) {
      const segPivot = new THREE.Group();
      if (i === 0) {
        segPivot.position.set(0, 2.02, 2.05);
      } else {
        segPivot.position.set(0, 0, neckLens[i - 1] * 0.84);
      }

      // Smooth spherical joint collar eliminates cylinder cap seams when flexing
      const collarGeo = new THREE.SphereGeometry(neckRadii[i] * 0.96, 12, 10);
      collarGeo.scale(0.95, 0.92, 1.0);
      const segGeo = new THREE.CylinderGeometry(neckRadii[i] * 0.82, neckRadii[i], neckLens[i], 12);
      segGeo.rotateX(Math.PI / 2);
      segGeo.translate(0, 0, neckLens[i] * 0.44);
      this.disposables.push(collarGeo, segGeo);

      const collarMesh = new THREE.Mesh(collarGeo, scaleMat);
      segPivot.add(collarMesh);

      const segMesh = new THREE.Mesh(segGeo, scaleMat);
      segMesh.castShadow = !isSoftwareGl;
      segPivot.add(segMesh);

      const bellyPlateGeo = new THREE.SphereGeometry(neckRadii[i] * 0.65, 10, 8);
      bellyPlateGeo.scale(0.85, 0.55, 1.25);
      this.disposables.push(bellyPlateGeo);
      const bellyPlate = new THREE.Mesh(bellyPlateGeo, underbellyMat);
      bellyPlate.position.set(0, -neckRadii[i] * 0.48, neckLens[i] * 0.42);
      segPivot.add(bellyPlate);

      const neckSpike = new THREE.Mesh(spikeGeo, hornMat);
      neckSpike.position.set(0, neckRadii[i] * 0.92, neckLens[i] * 0.42);
      neckSpike.rotation.x = -0.52;
      neckSpike.scale.setScalar(0.75);
      segPivot.add(neckSpike);

      parentNode.add(segPivot);
      this.neckSegments.push(segPivot);
      parentNode = segPivot;
    }

    // Sculpted Dragon Head (tapered cranium, brow ridges, flared snout, fang jaw, twin horns)
    this.headGroup.position.set(0, 0.06, 0.62);
    parentNode.add(this.headGroup);

    const craniumGeo = new THREE.SphereGeometry(0.44, 14, 12);
    craniumGeo.scale(0.94, 0.78, 1.32);
    const snoutGeo = new THREE.CylinderGeometry(0.18, 0.34, 1.05, 10);
    snoutGeo.rotateX(Math.PI / 2);
    snoutGeo.scale(0.95, 0.68, 1.0);
    const noseBridgeGeo = new THREE.BoxGeometry(0.24, 0.14, 0.85);
    const browGeo = new THREE.BoxGeometry(0.16, 0.12, 0.52);
    const jawGeo = new THREE.CylinderGeometry(0.14, 0.28, 0.96, 8);
    jawGeo.rotateX(Math.PI / 2);
    jawGeo.scale(0.95, 0.42, 1.0);
    const eyeGeo = new THREE.SphereGeometry(0.085, 10, 8);
    const fangGeo = new THREE.ConeGeometry(0.032, 0.12, 5);
    this.disposables.push(craniumGeo, snoutGeo, noseBridgeGeo, browGeo, jawGeo, eyeGeo, fangGeo);

    const cranium = new THREE.Mesh(craniumGeo, scaleMat);
    cranium.position.set(0, 0.08, 0.25);
    cranium.castShadow = !isSoftwareGl;
    this.headGroup.add(cranium);

    const snout = new THREE.Mesh(snoutGeo, scaleMat);
    snout.position.set(0, 0.03, 1.06);
    snout.castShadow = !isSoftwareGl;
    this.headGroup.add(snout);

    const bridge = new THREE.Mesh(noseBridgeGeo, hornMat);
    bridge.position.set(0, 0.17, 0.96);
    bridge.rotation.x = 0.08;
    this.headGroup.add(bridge);

    // Swept horns, fierce angular brow crests, cheek spikes, and glowing amber eyes
    for (const side of [-1, 1]) {
      const hornCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.24, 0.26, 0.06),
        new THREE.Vector3(side * 0.52, 0.58, -0.52),
        new THREE.Vector3(side * 0.72, 0.78, -1.28),
      ]);
      const hornGeo = new THREE.TubeGeometry(hornCurve, 14, 0.085, 8, false);
      const cheekCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.34, -0.02, 0.18),
        new THREE.Vector3(side * 0.54, -0.04, -0.26),
        new THREE.Vector3(side * 0.64, 0.04, -0.62),
      ]);
      const cheekGeo = new THREE.TubeGeometry(cheekCurve, 8, 0.048, 6, false);
      this.disposables.push(hornGeo, cheekGeo);

      this.headGroup.add(new THREE.Mesh(hornGeo, hornMat));
      this.headGroup.add(new THREE.Mesh(cheekGeo, hornMat));

      const brow = new THREE.Mesh(browGeo, scaleMat);
      brow.position.set(side * 0.29, 0.22, 0.60);
      brow.rotation.set(0.1, side * 0.18, -side * 0.22);
      this.headGroup.add(brow);

      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(side * 0.31, 0.14, 0.62);
      eye.scale.set(0.7, 0.85, 1.25);
      this.headGroup.add(eye);

      // Upper fangs
      for (let f = 0; f < 2; f++) {
        const fang = new THREE.Mesh(fangGeo, fangMat);
        fang.rotation.x = Math.PI;
        fang.position.set(side * (0.14 - f * 0.02), -0.08, 1.28 - f * 0.28);
        this.headGroup.add(fang);
      }
    }

    // Articulated Tapered Lower Jaw + Lower Fangs
    this.jawPivot.position.set(0, -0.10, 0.42);
    const jawMesh = new THREE.Mesh(jawGeo, underbellyMat);
    jawMesh.position.set(0, -0.03, 0.54);
    this.jawPivot.add(jawMesh);
    for (const side of [-1, 1]) {
      const lFang = new THREE.Mesh(fangGeo, fangMat);
      lFang.position.set(side * 0.12, 0.03, 0.88);
      this.jawPivot.add(lFang);
    }
    this.headGroup.add(this.jawPivot);

    // Mouth fire origin + glowing inner throat ember + dynamic light
    this.mouthOrigin.position.set(0, -0.02, 1.48);
    this.headGroup.add(this.mouthOrigin);

    const throatGeo = new THREE.SphereGeometry(0.22, 10, 8);
    this.throatGlowMat = new THREE.MeshBasicMaterial({
      color: 0xff9b33,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposables.push(throatGeo, this.throatGlowMat);
    this.throatGlowMesh = new THREE.Mesh(throatGeo, this.throatGlowMat);
    this.throatGlowMesh.position.set(0, 0.0, -0.26);
    this.mouthOrigin.add(this.throatGlowMesh);

    this.fireLight = new THREE.PointLight(0xff7722, 0, 32, 1.6);
    this.mouthOrigin.add(this.fireLight);

    // 4. Sculpted Cambered Articulated Wings (Left & Right)
    this.leftWing = this.createWing(1, scaleMat, hornMat, wingMembraneMat, isSoftwareGl);
    this.rightWing = this.createWing(-1, scaleMat, hornMat, wingMembraneMat, isSoftwareGl);
    this.bodyPivot.add(this.leftWing.innerPivot, this.rightWing.innerPivot);

    // 5. Muscular Articulated 4 Legs + 3-Talon Feet
    const legSpecs = [
      { x: 0.74, y: 1.24, z: 1.12, isFront: true },
      { x: -0.74, y: 1.24, z: 1.12, isFront: true },
      { x: 0.78, y: 1.28, z: -1.32, isFront: false },
      { x: -0.78, y: 1.28, z: -1.32, isFront: false },
    ];
    const shoulderGeo = new THREE.SphereGeometry(0.28, 10, 8);
    const upperLegGeo = new THREE.CapsuleGeometry(0.18, 0.65, 6, 10);
    upperLegGeo.translate(0, -0.45, 0);
    const lowerLegGeo = new THREE.CapsuleGeometry(0.12, 0.62, 6, 8);
    lowerLegGeo.translate(0, -0.42, 0);
    const talonGeo = new THREE.ConeGeometry(0.06, 0.34, 5);
    talonGeo.rotateX(Math.PI * 0.45);
    this.disposables.push(shoulderGeo, upperLegGeo, lowerLegGeo, talonGeo);

    for (const spec of legSpecs) {
      const legPivot = new THREE.Group();
      legPivot.position.set(spec.x, spec.y, spec.z);

      const shoulder = new THREE.Mesh(shoulderGeo, scaleMat);
      shoulder.scale.set(0.95, 1.1, 1.2);
      legPivot.add(shoulder);

      const upper = new THREE.Mesh(upperLegGeo, scaleMat);
      upper.rotation.x = spec.isFront ? 0.16 : -0.28;
      upper.castShadow = !isSoftwareGl;
      legPivot.add(upper);

      const knee = new THREE.Group();
      knee.position.set(0, -0.82, spec.isFront ? -0.10 : 0.24);
      const lower = new THREE.Mesh(lowerLegGeo, scaleMat);
      lower.rotation.x = spec.isFront ? -0.22 : 0.32;
      knee.add(lower);

      for (const toe of [-1, 0, 1]) {
        const claw = new THREE.Mesh(talonGeo, hornMat);
        claw.position.set(toe * 0.11, -0.78, 0.16);
        claw.rotation.y = toe * 0.28;
        knee.add(claw);
      }

      legPivot.add(knee);
      this.bodyPivot.add(legPivot);
      this.legs.push(legPivot);
    }

    // 6. Continuous Collar-Jointed 6-Segment Tail + Twin-Lobed Spade Fin (-Z backward)
    let tailParent: THREE.Object3D = this.bodyPivot;
    const tailLens = [1.05, 1.0, 0.94, 0.88, 0.82, 0.75];
    const tailRadii = [0.44, 0.35, 0.27, 0.20, 0.14, 0.09];

    for (let i = 0; i < tailLens.length; i++) {
      const tPivot = new THREE.Group();
      if (i === 0) {
        tPivot.position.set(0, 1.54, -2.18);
      } else {
        tPivot.position.set(0, 0, -tailLens[i - 1] * 0.88);
      }

      const tCollarGeo = new THREE.SphereGeometry(tailRadii[i] * 0.94, 10, 8);
      const tGeo = new THREE.CylinderGeometry(tailRadii[i], tailRadii[i] * 0.76, tailLens[i], 10);
      tGeo.rotateX(Math.PI / 2);
      tGeo.translate(0, 0, -tailLens[i] * 0.45);
      this.disposables.push(tCollarGeo, tGeo);

      tPivot.add(new THREE.Mesh(tCollarGeo, scaleMat));
      const tMesh = new THREE.Mesh(tGeo, scaleMat);
      tMesh.castShadow = !isSoftwareGl;
      tPivot.add(tMesh);

      if (i < 4) {
        const tSpike = new THREE.Mesh(spikeGeo, hornMat);
        tSpike.position.set(0, tailRadii[i] * 0.9, -tailLens[i] * 0.45);
        tSpike.rotation.x = -0.5;
        tSpike.scale.setScalar(0.6 - i * 0.08);
        tPivot.add(tSpike);
      }

      if (i === tailLens.length - 1) {
        const spadeGeo = new THREE.ConeGeometry(0.46, 1.25, 4);
        spadeGeo.rotateX(-Math.PI / 2);
        spadeGeo.scale(1.35, 0.16, 1.0);
        this.disposables.push(spadeGeo);
        const spade = new THREE.Mesh(spadeGeo, hornMat);
        spade.position.set(0, 0, -tailLens[i] - 0.35);
        tPivot.add(spade);
      }

      tailParent.add(tPivot);
      this.tailSegments.push(tPivot);
      tailParent = tPivot;
    }

    // 7. Ground Contact Shadow Plane
    const shadowGeo = new THREE.PlaneGeometry(7.2, 8.8);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.disposables.push(shadowGeo, shadowMat);
    this.contactShadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    this.contactShadowMesh.position.y = 0.06;
    this.root.add(this.contactShadowMesh);

    // 8. Pre-allocated Fire Breath Particle Cloud (64 particles)
    const count = 64;
    this.firePositions = new Float32Array(count * 3);
    this.fireColors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.fireParticles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        life: 0.6,
        size: 1,
      });
      this.firePositions[i * 3 + 1] = -9999;
    }
    const fireGeo = new THREE.BufferGeometry();
    fireGeo.setAttribute('position', new THREE.BufferAttribute(this.firePositions, 3));
    fireGeo.setAttribute('color', new THREE.BufferAttribute(this.fireColors, 3));
    const fireMat = new THREE.PointsMaterial({
      size: 2.8,
      map: textures.softParticle,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.disposables.push(fireGeo, fireMat);
    this.firePoints = new THREE.Points(fireGeo, fireMat);
    this.firePoints.frustumCulled = false;

    // 9. Pre-allocated Wingtip Air-Vortex Trail Particles (72 particles)
    const trailCount = 72;
    this.trailPositions = new Float32Array(trailCount * 3);
    this.trailColors = new Float32Array(trailCount * 3);
    for (let i = 0; i < trailCount; i++) {
      this.trailParticles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        life: 0.45,
        size: 1,
      });
      this.trailPositions[i * 3 + 1] = -9999;
    }
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3));
    trailGeo.setAttribute('color', new THREE.BufferAttribute(this.trailColors, 3));
    const trailMat = new THREE.PointsMaterial({
      size: 1.05,
      map: textures.softParticle,
      vertexColors: true,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.disposables.push(trailGeo, trailMat);
    this.trailPoints = new THREE.Points(trailGeo, trailMat);
    this.trailPoints.frustumCulled = false;
  }

  public attachParticlesToScene(scene: THREE.Scene): void {
    scene.add(this.firePoints);
    scene.add(this.trailPoints);
  }

  private createWing(
    side: 1 | -1,
    scaleMat: THREE.Material,
    hornMat: THREE.Material,
    membraneMat: THREE.Material,
    isSoftwareGl: boolean,
  ): WingRig {
    const innerPivot = new THREE.Group();
    innerPivot.position.set(side * 0.74, 2.26, 1.08);

    // Muscular arched inner wing bone via smooth curve
    const innerArmCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(side * 1.45, 0.22, 0.24),
      new THREE.Vector3(side * 2.85, 0.04, 0.30),
    ]);
    const innerArmGeo = new THREE.TubeGeometry(innerArmCurve, 10, 0.16, 8, false);
    this.disposables.push(innerArmGeo);
    const innerArm = new THREE.Mesh(innerArmGeo, scaleMat);
    innerArm.castShadow = !isSoftwareGl;
    innerPivot.add(innerArm);

    // Cambered inner wing membrane panel
    const innerMemGeo = buildCamberedWingPanel(
      new THREE.Vector3(0, 0, 0.04),
      new THREE.Vector3(side * 2.85, 0.04, 0.30),
      new THREE.Vector3(side * 2.65, -0.06, -2.75),
      new THREE.Vector3(0, -0.14, -2.18),
      6,
      4,
      0.26,
      0.26,
    );
    this.disposables.push(innerMemGeo);
    const innerMem = new THREE.Mesh(innerMemGeo, membraneMat);
    innerMem.castShadow = !isSoftwareGl;
    innerPivot.add(innerMem);

    // Outer wing wrist joint + curved splayed phalanges + cambered scalloped membrane panels
    const outerPivot = new THREE.Group();
    outerPivot.position.set(side * 2.85, 0.04, 0.30);
    innerPivot.add(outerPivot);

    const wristGeo = new THREE.SphereGeometry(0.18, 10, 8);
    const spurGeo = new THREE.ConeGeometry(0.085, 0.44, 6);
    spurGeo.rotateX(Math.PI / 2);
    this.disposables.push(wristGeo, spurGeo);
    outerPivot.add(new THREE.Mesh(wristGeo, scaleMat));

    const spur = new THREE.Mesh(spurGeo, hornMat);
    spur.position.set(0, 0.06, 0.25);
    outerPivot.add(spur);

    const wristOrigin = new THREE.Vector3(0, 0, 0);
    const fingerTips = [
      new THREE.Vector3(side * 4.55, 0.10, 0.32),
      new THREE.Vector3(side * 3.95, -0.04, -1.78),
      new THREE.Vector3(side * 2.35, -0.08, -2.95),
      new THREE.Vector3(-side * 0.20, -0.10, -3.05),
    ];

    for (let f = 0; f < 3; f++) {
      const tip = fingerTips[f];
      const mid = new THREE.Vector3(tip.x * 0.5, tip.y * 0.5 + 0.14, tip.z * 0.5 + 0.08);
      const sparCurve = new THREE.CatmullRomCurve3([wristOrigin, mid, tip]);
      const sparGeo = new THREE.TubeGeometry(sparCurve, 10, 0.072 - f * 0.012, 7, false);
      this.disposables.push(sparGeo);
      const spar = new THREE.Mesh(sparGeo, hornMat);
      spar.castShadow = !isSoftwareGl;
      outerPivot.add(spar);
    }

    // 3 scalloped aerodynamic outer membrane bays between the 4 radial lines
    for (let p = 0; p < 3; p++) {
      const leadEnd = p === 0 ? fingerTips[0] : fingerTips[p];
      const trailEnd = fingerTips[p + 1];
      const panelGeo = buildCamberedWingPanel(
        wristOrigin,
        leadEnd,
        trailEnd,
        new THREE.Vector3(trailEnd.x * 0.08, trailEnd.y * 0.08, trailEnd.z * 0.28),
        5,
        4,
        0.22,
        0.24,
      );
      this.disposables.push(panelGeo);
      const panel = new THREE.Mesh(panelGeo, membraneMat);
      panel.castShadow = !isSoftwareGl;
      outerPivot.add(panel);
    }

    const tipAnchor = new THREE.Object3D();
    tipAnchor.position.copy(fingerTips[0]);
    outerPivot.add(tipAnchor);

    return { innerPivot, outerPivot, tipAnchor };
  }

  public update(dt: number, elapsed: number, groundY: number): void {
    const isAirborne = this.mode === 'ridden' || this.mode === 'flying_to_player' || this.mode === 'landing';

    this.bodyPivot.rotation.set(this.pitch, 0, this.bank, 'YXZ');
    this.root.rotation.y = this.yaw;

    if (isAirborne) {
      const freq = 2.6 + this.flapStrength * 2.4;
      this.wingPhase += dt * freq;
      const s = Math.sin(this.wingPhase);
      const c = Math.cos(this.wingPhase);

      if (this.prevSinWing > 0.2 && s <= 0.2 && (this.flapStrength > 0.25 || this.mode === 'flying_to_player')) {
        this.onWingDownstroke?.();
      }
      this.prevSinWing = s;

      const flapAmp = 0.28 + this.flapStrength * 0.44;
      const liftAngle = s * flapAmp + 0.08;
      const outerBend = c * (0.26 + this.flapStrength * 0.28) - 0.14;

      this.leftWing.innerPivot.rotation.set(0, 0, liftAngle);
      this.leftWing.outerPivot.rotation.set(0, -0.1, outerBend);

      this.rightWing.innerPivot.rotation.set(0, 0, -liftAngle);
      this.rightWing.outerPivot.rotation.set(0, 0.1, -outerBend);

      this.bodyPivot.position.y = -s * 0.22 * (0.4 + this.flapStrength);
    } else {
      const breath = Math.sin(elapsed * 1.6);
      this.leftWing.innerPivot.rotation.set(-0.22, -0.82, 0.72 + breath * 0.025);
      this.leftWing.outerPivot.rotation.set(0.1, -0.68, -1.25);

      this.rightWing.innerPivot.rotation.set(-0.22, 0.82, -0.72 - breath * 0.025);
      this.rightWing.outerPivot.rotation.set(0.1, 0.68, 1.25);

      this.bodyPivot.position.y = breath * 0.04;
    }

    const targetLegAngle = isAirborne ? -1.15 : 0;
    for (let i = 0; i < this.legs.length; i++) {
      this.legs[i].rotation.x = THREE.MathUtils.damp(this.legs[i].rotation.x, targetLegAngle, 6, dt);
    }

    const bankTurn = THREE.MathUtils.clamp(-this.bank * 0.45, -0.35, 0.35);
    for (let i = 0; i < this.neckSegments.length; i++) {
      const seg = this.neckSegments[i];
      const idlePitch = isAirborne ? -0.05 : -0.18 + Math.sin(elapsed * 1.3 + i * 0.5) * 0.03;
      seg.rotation.x = THREE.MathUtils.damp(seg.rotation.x, idlePitch, 5, dt);
      seg.rotation.y = THREE.MathUtils.damp(
        seg.rotation.y,
        bankTurn * 0.35 + (isAirborne ? 0 : Math.sin(elapsed * 0.7 + i * 0.4) * 0.06),
        5,
        dt,
      );
    }

    const targetJaw = this.breathActive ? 0.45 : 0.04 + Math.max(0, Math.sin(elapsed * 1.6)) * 0.03;
    this.jawPivot.rotation.x = THREE.MathUtils.damp(this.jawPivot.rotation.x, targetJaw, 14, dt);

    const tailFreq = isAirborne ? 3.2 : 1.5;
    const tailAmp = isAirborne ? 0.14 : 0.07;
    for (let i = 0; i < this.tailSegments.length; i++) {
      const tSeg = this.tailSegments[i];
      tSeg.rotation.y = Math.sin(elapsed * tailFreq - i * 0.65) * tailAmp + bankTurn * 0.25;
      tSeg.rotation.x = Math.cos(elapsed * tailFreq * 0.8 - i * 0.5) * (tailAmp * 0.45);
    }

    const altAboveGround = Math.max(0, this.root.position.y - groundY);
    const shadowAlpha = THREE.MathUtils.clamp(0.55 - altAboveGround * 0.025, 0, 0.55);
    const shadowMat = this.contactShadowMesh.material as THREE.MeshBasicMaterial;
    shadowMat.opacity = shadowAlpha;
    this.contactShadowMesh.position.y = groundY - this.root.position.y + 0.08;
    const shadowScale = 1 + altAboveGround * 0.03;
    this.contactShadowMesh.scale.setScalar(shadowScale);

    this.updateFireBreath(dt);
    this.updateWingtipTrails(dt, isAirborne);
  }

  private updateWingtipTrails(dt: number, isAirborne: boolean): void {
    if (isAirborne && this.speed > 32) {
      this.root.updateMatrixWorld(true);
      const intensity = THREE.MathUtils.clamp((this.speed - 32) / 34, 0.25, 1.0);
      for (const wing of [this.leftWing, this.rightWing]) {
        wing.tipAnchor.getWorldPosition(_vecA);
        const p = this.trailParticles[this.trailCursor];
        this.trailCursor = (this.trailCursor + 1) % this.trailParticles.length;
        p.active = true;
        p.age = 0;
        p.life = 0.36 + intensity * 0.24;
        p.pos.copy(_vecA);
        p.vel.set(
          (Math.random() - 0.5) * 0.8,
          0.35 + (Math.random() - 0.5) * 0.6,
          (Math.random() - 0.5) * 0.8,
        );
      }
    }

    for (let i = 0; i < this.trailParticles.length; i++) {
      const p = this.trailParticles[i];
      if (!p.active) {
        this.trailPositions[i * 3 + 1] = -9999;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.trailPositions[i * 3 + 1] = -9999;
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      const fade = 1 - p.age / p.life;
      this.trailPositions[i * 3] = p.pos.x;
      this.trailPositions[i * 3 + 1] = p.pos.y;
      this.trailPositions[i * 3 + 2] = p.pos.z;

      this.trailColors[i * 3] = 0.72 * fade;
      this.trailColors[i * 3 + 1] = 0.86 * fade;
      this.trailColors[i * 3 + 2] = 1.0 * fade;
    }

    this.trailPoints.geometry.attributes.position.needsUpdate = true;
    this.trailPoints.geometry.attributes.color.needsUpdate = true;
  }

  private updateFireBreath(dt: number): void {
    const fScale = Math.max(1.0, this.fireScale);
    (this.firePoints.material as THREE.PointsMaterial).size = 2.8 * (0.85 + fScale * 0.35);

    const elemHex =
      this.breathElement === 'lightning'
        ? 0x7dd3fc
        : this.breathElement === 'frost'
          ? 0xa5f3fc
          : 0xff7722;
    this.fireLight.color.setHex(elemHex);
    this.throatGlowMat.color.setHex(elemHex);
    this.throatGlowMat.opacity = THREE.MathUtils.damp(
      this.throatGlowMat.opacity,
      this.breathActive ? 0.92 : 0.0,
      14,
      dt,
    );
    const glowScale = this.breathActive ? 1.15 + Math.random() * 0.25 : 0.65;
    this.throatGlowMesh.scale.setScalar(glowScale);

    this.fireLight.distance = 32 * fScale;
    this.fireLight.intensity = THREE.MathUtils.damp(
      this.fireLight.intensity,
      this.breathActive ? 14 * fScale : 0,
      14,
      dt,
    );

    if (this.breathActive) {
      this.root.updateMatrixWorld(true);
      this.mouthOrigin.getWorldPosition(_vecA);
      _vecB.set(0, 0, 1).applyQuaternion(this.headGroup.getWorldQuaternion(_quatA)).normalize();

      for (let s = 0; s < 3; s++) {
        const p = this.fireParticles[this.fireSpawnCursor];
        this.fireSpawnCursor = (this.fireSpawnCursor + 1) % this.fireParticles.length;
        p.active = true;
        p.age = 0;
        p.life = (0.45 + Math.random() * 0.35) * (0.85 + fScale * 0.25);
        p.pos.copy(_vecA);
        p.vel
          .copy(_vecB)
          .multiplyScalar((36 + this.speed * 0.6) * (0.88 + fScale * 0.24))
          .add(this.velocity)
          .add(
            new THREE.Vector3(
              (Math.random() - 0.5) * 4.5,
              (Math.random() - 0.5) * 4.0 + 1.2,
              (Math.random() - 0.5) * 4.5,
            ),
          );
      }
    }

    for (let i = 0; i < this.fireParticles.length; i++) {
      const p = this.fireParticles[i];
      if (!p.active) {
        this.firePositions[i * 3 + 1] = -9999;
        continue;
      }
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.firePositions[i * 3 + 1] = -9999;
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      p.vel.y += (this.breathElement === 'frost' ? -2.0 : 4.5) * dt;
      p.vel.multiplyScalar(1 - 1.2 * dt);

      const t = p.age / p.life;
      this.firePositions[i * 3] = p.pos.x;
      this.firePositions[i * 3 + 1] = p.pos.y;
      this.firePositions[i * 3 + 2] = p.pos.z;

      if (this.breathElement === 'lightning') {
        this.fireColors[i * 3] = Math.max(0.25, 0.9 - t * 0.65);
        this.fireColors[i * 3 + 1] = Math.max(0.35, 0.95 - t * 0.45);
        this.fireColors[i * 3 + 2] = 1.0 - t * 0.15;
      } else if (this.breathElement === 'frost') {
        this.fireColors[i * 3] = Math.max(0.2, 0.85 - t * 0.6);
        this.fireColors[i * 3 + 1] = Math.max(0.55, 0.98 - t * 0.35);
        this.fireColors[i * 3 + 2] = 1.0;
      } else {
        this.fireColors[i * 3] = 1.0 - t * 0.25;
        this.fireColors[i * 3 + 1] = Math.max(0.08, 0.85 - t * 0.85);
        this.fireColors[i * 3 + 2] = Math.max(0.0, 0.45 - t * 0.7);
      }
    }

    this.firePoints.geometry.attributes.position.needsUpdate = true;
    this.firePoints.geometry.attributes.color.needsUpdate = true;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
