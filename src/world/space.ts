import * as THREE from 'three';
import { hash2D } from './noise';
import { ProceduralTextures } from './textures';

interface AsteroidItem {
  ox: number;
  oy: number;
  oz: number;
  scale: number;
  rx: number;
  ry: number;
  rz: number;
  spinX: number;
  spinY: number;
  orbitSpeed: number;
  tint: number;
  wx: number;
  wy: number;
  wz: number;
}

interface OxygenNode {
  ox: number;
  oy: number;
  oz: number;
  mesh: THREE.Mesh;
  ring: THREE.Mesh;
  cooldownUntil: number;
}

export interface CelestialBodySpec {
  id: string;
  name: string;
  ox: number;
  oy: number;
  oz: number;
  radius: number;
  gravity: number;
  group: THREE.Group;
  runeMesh: THREE.Group | null;
}

export interface SpaceSurfaceSupport {
  name: string;
  centerX: number;
  centerY: number;
  centerZ: number;
  radius: number;
  gravity: number;
  isMoon: boolean;
}

const SECTOR_SPAN = 320;
const PLANET_RADIUS = 620;
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

/**
 * High-altitude space & orbital layer:
 * - Curved planetary surface + glowing atmospheric rim visible from orbit
 * - 3 walkable moons/planetoids with distinct gravity multipliers (0.28g, 0.42g, 0.58g)
 * - 64 tumbling asteroids (large ones also support landing/walking)
 * - Orbital ruins, Space Ancient Runes & glowing Oxygen Crystals
 */
export class SpaceLayer {
  public readonly root = new THREE.Group();

  private readonly asteroidMesh: THREE.InstancedMesh;
  private readonly asteroids: AsteroidItem[] = [];
  private readonly oxygenNodes: OxygenNode[] = [];
  private readonly celestialBodies: CelestialBodySpec[] = [];
  private readonly ruinGroup = new THREE.Group();

  private readonly planetGroup = new THREE.Group();
  private readonly planetMat: THREE.ShaderMaterial;
  private readonly atmoHaloMat: THREE.ShaderMaterial;

  private readonly collectedRuneIds: Set<string>;
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private lastSectorX = 0;
  private lastSectorZ = 0;

  constructor(textures: ProceduralTextures, collectedRuneIds: Set<string>, isSoftwareGl: boolean) {
    this.collectedRuneIds = collectedRuneIds;
    this.root.visible = false;

    // 1. Curved Planet Surface + Blue Rayleigh Atmosphere Limb seen from Orbit
    const planetGeo = new THREE.SphereGeometry(PLANET_RADIUS, 48, 36);
    this.planetMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: true,
      fog: false,
      uniforms: {
        uSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5) },
        uFade: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vNormalW;
        varying vec3 vLocalPos;
        varying vec3 vWorldPos;
        void main() {
          vLocalPos = normalize(position);
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform float uFade;
        uniform float uTime;
        varying vec3 vNormalW;
        varying vec3 vLocalPos;
        varying vec3 vWorldPos;

        float hash21P(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }
        float noise2P(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21P(i), hash21P(i + vec2(1.0, 0.0)), f.x),
            mix(hash21P(i + vec2(0.0, 1.0)), hash21P(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        float fbmP(vec2 p) {
          float s = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            s += a * noise2P(p);
            p *= 2.1;
            a *= 0.5;
          }
          return s;
        }

        void main() {
          if (uFade < 0.01) discard;
          vec3 n = normalize(vNormalW);
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          vec2 uv = vec2(vLocalPos.x * 7.5 + vLocalPos.z * 2.5, vLocalPos.z * 7.5 - vLocalPos.x * 2.5);

          float cont = fbmP(uv);
          float detail = fbmP(uv * 3.1 + 4.2);
          float landMask = smoothstep(0.47, 0.54, cont);

          vec3 oceanCol = mix(vec3(0.03, 0.14, 0.30), vec3(0.06, 0.29, 0.42), detail);
          vec3 landCol = mix(vec3(0.16, 0.38, 0.21), vec3(0.54, 0.43, 0.23), smoothstep(0.55, 0.78, detail));
          landCol = mix(landCol, vec3(0.84, 0.90, 0.95), smoothstep(0.68, 0.85, cont));
          vec3 surface = mix(oceanCol, landCol, landMask);

          // Swirling planetary cloud bands
          float clouds = smoothstep(0.50, 0.76, fbmP(uv * 1.45 + vec2(uTime * 0.015, -uTime * 0.008)));
          surface = mix(surface, vec3(0.95, 0.97, 1.0), clouds * 0.65);

          float ndotl = clamp(dot(n, normalize(uSunDir)) * 0.8 + 0.25, 0.06, 1.0);
          float rim = pow(max(1e-4, 1.0 - clamp(dot(viewDir, n), 0.0, 1.0)), 3.0);
          vec3 col = surface * ndotl + vec3(0.28, 0.62, 0.98) * rim * 0.85;

          gl_FragColor = vec4(col, uFade);
        }
      `,
    });

    const atmoGeo = new THREE.SphereGeometry(PLANET_RADIUS * 1.028, 48, 36);
    this.atmoHaloMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: {
        uFade: { value: 0 },
      },
      vertexShader: `
        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        void main() {
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uFade;
        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        void main() {
          if (uFade < 0.01) discard;
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float rim = pow(max(1e-4, clamp(0.65 - dot(viewDir, -normalize(vNormalW)), 0.0, 1.0)), 3.4);
          gl_FragColor = vec4(vec3(0.28, 0.68, 1.0) * rim * 1.15, rim * uFade * 0.85);
        }
      `,
    });
    this.disposables.push(planetGeo, this.planetMat, atmoGeo, this.atmoHaloMat);

    const planetMesh = new THREE.Mesh(planetGeo, this.planetMat);
    const atmoMesh = new THREE.Mesh(atmoGeo, this.atmoHaloMat);
    this.planetGroup.add(planetMesh, atmoMesh);
    this.planetGroup.position.set(0, -PLANET_RADIUS - 38, 0);
    this.root.add(this.planetGroup);

    // 2. Three Walkable Cosmic Moons / Planetoids with Distinct Gravity
    this.buildWalkableMoons(textures, isSoftwareGl);

    // 3. Jagged Tumbling Asteroids (64 instanced bodies; large ones support landing)
    const astGeo = new THREE.DodecahedronGeometry(3.2, 1);
    const pos = astGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const crag = 0.72 + 0.36 * Math.sin(vx * 1.4 + vy * 1.9 - vz * 1.2);
      pos.setXYZ(i, vx * crag, vy * crag * 0.85, vz * crag);
    }
    astGeo.computeVertexNormals();

    const astMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.moonRegolith,
      normalMap: textures.moonRegolithNormal,
      normalScale: new THREE.Vector2(1.45, 1.45),
      roughness: 0.86,
      metalness: 0.22,
      flatShading: true,
    });
    this.disposables.push(astGeo, astMat);

    const astCount = 64;
    this.asteroidMesh = new THREE.InstancedMesh(astGeo, astMat, astCount);
    this.asteroidMesh.castShadow = !isSoftwareGl;
    this.asteroidMesh.receiveShadow = !isSoftwareGl;
    this.asteroidMesh.frustumCulled = false;

    const cDark = new THREE.Color('#3b4152');
    const cOre = new THREE.Color('#6c6f82');

    for (let i = 0; i < astCount; i++) {
      const rx = (hash2D(i * 17, i * 31, 5101) - 0.5) * SECTOR_SPAN;
      const rz = (hash2D(i * 23, i * 41, 5209) - 0.5) * SECTOR_SPAN;
      const ry = 205 + hash2D(i * 13, i * 29, 5303) * 145;
      const scale = 0.6 + hash2D(i, i * 7, 5407) * 2.25;
      const tint = hash2D(i * 3, i * 5, 5501);

      this.asteroids.push({
        ox: rx,
        oy: ry,
        oz: rz,
        scale,
        rx: tint * Math.PI,
        ry: rx * 0.05,
        rz: rz * 0.05,
        spinX: (tint - 0.5) * 0.32,
        spinY: (0.22 + tint * 0.3) * (i % 2 === 0 ? 1 : -1),
        orbitSpeed: 0.35 + tint * 0.8,
        tint,
        wx: rx,
        wy: ry,
        wz: rz,
      });

      _color.copy(cDark).lerp(cOre, tint);
      this.asteroidMesh.setColorAt(i, _color);
    }
    if (this.asteroidMesh.instanceColor) this.asteroidMesh.instanceColor.needsUpdate = true;
    this.root.add(this.asteroidMesh);

    // 4. Ancient Orbital Ring & Ruined Pillars
    const ringGeo = new THREE.TorusGeometry(24, 1.15, 10, 40);
    const ringMat = new THREE.MeshStandardMaterial({
      map: textures.runeStone,
      normalMap: textures.runeStoneNormal,
      color: 0x707d94,
      roughness: 0.55,
      metalness: 0.45,
    });
    const runeTrimMat = new THREE.MeshStandardMaterial({
      color: 0x6cd4ff,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    });
    this.disposables.push(ringGeo, ringMat, runeTrimMat);

    const outerRing = new THREE.Mesh(ringGeo, ringMat);
    outerRing.rotation.x = Math.PI * 0.36;
    outerRing.rotation.y = 0.42;
    this.ruinGroup.add(outerRing);

    const innerRingGeo = new THREE.TorusGeometry(19, 0.28, 8, 36);
    this.disposables.push(innerRingGeo);
    const innerRing = new THREE.Mesh(innerRingGeo, runeTrimMat);
    innerRing.rotation.x = Math.PI * 0.36;
    innerRing.rotation.y = 0.42;
    this.ruinGroup.add(innerRing);

    this.ruinGroup.position.set(0, 265, -45);
    this.root.add(this.ruinGroup);

    // 5. Glowing Orbital Oxygen Crystals (restore O₂ when flown through in space)
    const oxyGeo = new THREE.OctahedronGeometry(1.4, 0);
    oxyGeo.scale(0.75, 1.65, 0.75);
    const oxyMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x0ea5e9,
      emissiveIntensity: 2.3,
      roughness: 0.1,
      metalness: 0.25,
    });
    const haloGeo = new THREE.TorusGeometry(2.6, 0.12, 8, 24);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.62,
    });
    this.disposables.push(oxyGeo, oxyMat, haloGeo, haloMat);

    for (let i = 0; i < 16; i++) {
      const ox = (hash2D(i * 31, i * 19, 6101) - 0.5) * (SECTOR_SPAN * 0.85);
      const oz = (hash2D(i * 43, i * 11, 6203) - 0.5) * (SECTOR_SPAN * 0.85);
      const oy = 212 + hash2D(i * 7, i * 29, 6301) * 98;

      const mesh = new THREE.Mesh(oxyGeo, oxyMat);
      mesh.position.set(ox, oy, oz);
      const ring = new THREE.Mesh(haloGeo, haloMat);
      ring.rotation.x = Math.PI * 0.45;
      mesh.add(ring);

      this.root.add(mesh);
      this.oxygenNodes.push({ ox, oy, oz, mesh, ring, cooldownUntil: 0 });
    }
  }

  private buildWalkableMoons(textures: ProceduralTextures, isSoftwareGl: boolean): void {
    const moonConfigs = [
      {
        id: 'selena',
        name: 'Селена (0.28g)',
        ox: 58,
        oy: 238,
        oz: -58,
        radius: 24,
        gravity: 0.28,
        color: 0xa5aebc,
        accent: 0x6cd4ff,
      },
      {
        id: 'cryos',
        name: 'Криос (0.42g)',
        ox: -74,
        oy: 274,
        oz: -32,
        radius: 20,
        gravity: 0.42,
        color: 0x89c4e0,
        accent: 0x7dd3fc,
      },
      {
        id: 'aetherion',
        name: 'Эфирион (0.58g)',
        ox: 14,
        oy: 312,
        oz: 72,
        radius: 22,
        gravity: 0.58,
        color: 0x6f5b8f,
        accent: 0xf59e0b,
      },
    ];

    const spaceRuneCoreGeo = new THREE.OctahedronGeometry(0.8, 0);
    spaceRuneCoreGeo.scale(0.75, 1.45, 0.75);
    const spaceRuneRingGeo = new THREE.TorusGeometry(1.4, 0.1, 8, 24);
    const spaceRuneMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xf59e0b,
      emissiveIntensity: 2.3,
      roughness: 0.14,
      metalness: 0.65,
    });
    const spaceRuneRingMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.75,
      roughness: 0.2,
      metalness: 0.75,
    });
    this.disposables.push(spaceRuneCoreGeo, spaceRuneRingGeo, spaceRuneMat, spaceRuneRingMat);

    for (const cfg of moonConfigs) {
      const group = new THREE.Group();
      group.position.set(cfg.ox, cfg.oy, cfg.oz);

      const sphereGeo = new THREE.IcosahedronGeometry(cfg.radius, 3);
      const pos = sphereGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        const dirLen = Math.hypot(vx, vy, vz) || 1;
        const nx = vx / dirLen;
        const ny = vy / dirLen;
        const nz = vz / dirLen;
        // Subtle cratered micro-relief while preserving predictable spherical walk radius
        const relief = 1 + 0.028 * Math.sin(nx * 7 + nz * 5) * Math.cos(ny * 6);
        pos.setXYZ(i, vx * relief, vy * relief, vz * relief);
      }
      sphereGeo.computeVertexNormals();

      const moonMat = new THREE.MeshStandardMaterial({
        color: cfg.color,
        map: textures.moonRegolith,
        normalMap: textures.moonRegolithNormal,
        normalScale: new THREE.Vector2(1.65, 1.65),
        roughness: cfg.id === 'cryos' ? 0.34 : 0.88,
        metalness: cfg.id === 'aetherion' ? 0.26 : 0.08,
      });

      const moonMesh = new THREE.Mesh(sphereGeo, moonMat);
      moonMesh.receiveShadow = !isSoftwareGl;
      moonMesh.castShadow = !isSoftwareGl;
      group.add(moonMesh);

      // Subtle glowing orbital gravity ring around each moon
      const gravRingGeo = new THREE.TorusGeometry(cfg.radius + 3.2, 0.18, 8, 48);
      const gravRingMat = new THREE.MeshBasicMaterial({
        color: cfg.accent,
        transparent: true,
        opacity: 0.38,
      });
      const gravRing = new THREE.Mesh(gravRingGeo, gravRingMat);
      gravRing.rotation.x = Math.PI * 0.48;
      group.add(gravRing);

      // Crown crystal / monument on top pole of the moon
      const spireGeo = new THREE.OctahedronGeometry(1.6, 0);
      spireGeo.scale(0.6, 1.9, 0.6);
      const spireMat = new THREE.MeshStandardMaterial({
        color: cfg.accent,
        emissive: cfg.accent,
        emissiveIntensity: 1.4,
        roughness: 0.2,
      });
      const spire = new THREE.Mesh(spireGeo, spireMat);
      spire.position.set(0, cfg.radius + 1.4, 0);
      group.add(spire);

      // Collectible Space Ancient Rune on each moon's crest
      const runeId = `rune_space_${cfg.id}`;
      const runeMesh = new THREE.Group();
      runeMesh.position.set(3.2, cfg.radius + 1.7, 0);
      runeMesh.add(
        new THREE.Mesh(spaceRuneCoreGeo, spaceRuneMat),
        new THREE.Mesh(spaceRuneRingGeo, spaceRuneRingMat),
      );
      runeMesh.visible = !this.collectedRuneIds.has(runeId);
      group.add(runeMesh);

      this.disposables.push(sphereGeo, moonMat, gravRingGeo, gravRingMat, spireGeo, spireMat);
      this.root.add(group);

      this.celestialBodies.push({
        id: cfg.id,
        name: cfg.name,
        ox: cfg.ox,
        oy: cfg.oy,
        oz: cfg.oz,
        radius: cfg.radius,
        gravity: cfg.gravity,
        group,
        runeMesh,
      });
    }
  }

  public update(
    playerX: number,
    playerY: number,
    playerZ: number,
    elapsed: number,
    sunDir?: THREE.Vector3,
  ): void {
    const visible = playerY > 115;
    this.root.visible = visible;
    if (!visible) return;

    this.lastSectorX = Math.round(playerX / SECTOR_SPAN) * SECTOR_SPAN;
    this.lastSectorZ = Math.round(playerZ / SECTOR_SPAN) * SECTOR_SPAN;

    // Curved Planet below player smoothly fades in above 140m
    const planetFade = THREE.MathUtils.clamp((playerY - 140) / 75, 0, 1);
    this.planetGroup.visible = planetFade > 0.01;
    if (this.planetGroup.visible) {
      this.planetGroup.position.set(playerX, -PLANET_RADIUS - 38, playerZ);
      this.planetMat.uniforms.uFade.value = planetFade;
      this.planetMat.uniforms.uTime.value = elapsed;
      if (sunDir) this.planetMat.uniforms.uSunDir.value.copy(sunDir);
      this.atmoHaloMat.uniforms.uFade.value = planetFade;
    }

    this.ruinGroup.position.set(this.lastSectorX, 265, this.lastSectorZ - 55);
    this.ruinGroup.rotation.z = elapsed * 0.08;

    // Position walkable moons in current orbital sector
    for (const body of this.celestialBodies) {
      body.group.position.set(this.lastSectorX + body.ox, body.oy, this.lastSectorZ + body.oz);
      if (body.runeMesh) {
        const runeId = `rune_space_${body.id}`;
        const collected = this.collectedRuneIds.has(runeId);
        body.runeMesh.visible = !collected;
        if (!collected) {
          body.runeMesh.rotation.y = elapsed * 1.4;
          body.runeMesh.position.y = body.radius + 1.8 + Math.sin(elapsed * 2.1) * 0.25;
        }
      }
    }

    for (let i = 0; i < this.asteroids.length; i++) {
      const a = this.asteroids[i];
      const wx = this.lastSectorX + a.ox + Math.sin(elapsed * 0.06 * a.orbitSpeed + i) * 6;
      const wy = a.oy + Math.cos(elapsed * 0.14 + i) * 1.2;
      const wz = this.lastSectorZ + a.oz + Math.cos(elapsed * 0.06 * a.orbitSpeed + i) * 6;
      a.wx = wx;
      a.wy = wy;
      a.wz = wz;

      _dummy.position.set(wx, wy, wz);
      _dummy.rotation.set(a.rx + elapsed * a.spinX, a.ry + elapsed * a.spinY, a.rz);
      _dummy.scale.setScalar(a.scale);
      _dummy.updateMatrix();
      this.asteroidMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.asteroidMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.oxygenNodes.length; i++) {
      const node = this.oxygenNodes[i];
      const ready = elapsed >= node.cooldownUntil;
      node.mesh.visible = ready;
      if (ready) {
        node.mesh.position.set(
          this.lastSectorX + node.ox,
          node.oy + Math.sin(elapsed * 1.6 + i) * 1.4,
          this.lastSectorZ + node.oz,
        );
        node.mesh.rotation.y = elapsed * 1.3;
        node.ring.rotation.z = elapsed * 1.9;
      }
    }
  }

  /**
   * Checks if player/dragon is near a walkable Moon or large Asteroid surface.
   */
  public getSpaceSurfaceSupport(x: number, y: number, z: number): SpaceSurfaceSupport | null {
    if (!this.root.visible) return null;

    for (const body of this.celestialBodies) {
      const cx = body.group.position.x;
      const cy = body.group.position.y;
      const cz = body.group.position.z;
      const dist = Math.hypot(x - cx, y - cy, z - cz);
      if (dist <= body.radius + 14) {
        return {
          name: body.name,
          centerX: cx,
          centerY: cy,
          centerZ: cz,
          radius: body.radius,
          gravity: body.gravity,
          isMoon: true,
        };
      }
    }

    for (const a of this.asteroids) {
      if (a.scale < 1.55) continue;
      const r = a.scale * 2.85;
      const dist = Math.hypot(x - a.wx, y - a.wy, z - a.wz);
      if (dist <= r + 4.5) {
        return {
          name: 'Астероидный пояс (0.18g)',
          centerX: a.wx,
          centerY: a.wy,
          centerZ: a.wz,
          radius: r,
          gravity: 0.18,
          isMoon: false,
        };
      }
    }

    return null;
  }

  public tryCollectSpaceRune(x: number, y: number, z: number): string | null {
    if (!this.root.visible) return null;
    for (const body of this.celestialBodies) {
      if (!body.runeMesh || !body.runeMesh.visible) continue;
      const rx = body.group.position.x + body.runeMesh.position.x;
      const ry = body.group.position.y + body.runeMesh.position.y;
      const rz = body.group.position.z + body.runeMesh.position.z;
      if (Math.hypot(rx - x, ry - y, rz - z) < 6.5) {
        const id = `rune_space_${body.id}`;
        this.collectedRuneIds.add(id);
        body.runeMesh.visible = false;
        return id;
      }
    }
    return null;
  }

  public tryCollectOxygenCrystal(x: number, y: number, z: number, elapsed: number): boolean {
    if (!this.root.visible) return false;
    for (const node of this.oxygenNodes) {
      if (elapsed < node.cooldownUntil) continue;
      const pos = node.mesh.position;
      const d = Math.hypot(pos.x - x, pos.y - y, pos.z - z);
      if (d < 10.5) {
        node.cooldownUntil = elapsed + 22;
        node.mesh.visible = false;
        return true;
      }
    }
    return false;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
