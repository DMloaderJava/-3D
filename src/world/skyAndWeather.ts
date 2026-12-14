import * as THREE from 'three';
import { WATER_LEVEL, hash2D } from './noise';
import { ProceduralTextures } from './textures';
import { isInsideSubterraneanZone } from './worldSites';

export type WeatherMode = 'clear' | 'fog' | 'rain' | 'storm' | 'snow';

interface CloudCluster {
  ox: number;
  oy: number;
  oz: number;
  sx: number;
  sy: number;
  sz: number;
  ry: number;
  driftSpeed: number;
}

interface MeteorStreak {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
}

const CLOUD_SECTOR = 360;
const _sunDir = new THREE.Vector3();
const _moonDir = new THREE.Vector3();
const _fogColor = new THREE.Color();
const _zenithDay = new THREE.Color('#21558f');
const _horizonDay = new THREE.Color('#9ec4db');
const _zenithSunset = new THREE.Color('#222446');
const _horizonSunset = new THREE.Color('#e38148');
const _zenithNight = new THREE.Color('#060a16');
const _horizonNight = new THREE.Color('#121d33');
const _spaceVoid = new THREE.Color('#02040a');
const _spaceHorizon = new THREE.Color('#071022');
const _fogRainTint = new THREE.Color('#3b4a58');
const _fogStormTint = new THREE.Color('#1f2834');
const _fogSnowTint = new THREE.Color('#8e9dad');
const _underwaterFog = new THREE.Color('#0b3b4c');
const _dummy = new THREE.Object3D();

export class SkyAndWeather {
  public readonly skyMesh: THREE.Mesh;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly fog: THREE.FogExp2;

  public readonly currentSunDir = new THREE.Vector3(0.4, 0.7, -0.5);
  public readonly currentHorizonColor = new THREE.Color('#9ec4db');
  public currentDayFactor = 1.0;
  public currentSunsetFactor = 0.0;
  public currentSunIntensity = 1.0;
  public currentSpaceFactor = 0.0;
  public currentWetness = 0.0;
  public currentStormFactor = 0.0;
  public currentLightningFlash = 0.0;
  public inCloudFactor = 0.0;
  public onThunderStrike?: (intensity: number) => void;

  private readonly skyMaterial: THREE.ShaderMaterial;
  private readonly cloudMesh: THREE.InstancedMesh;
  private readonly cloudMaterial: THREE.ShaderMaterial;
  private readonly clouds: CloudCluster[] = [];

  private readonly lightningLine: THREE.Line;
  private readonly lightningMat: THREE.LineBasicMaterial;
  private readonly lightningPositions: Float32Array;
  private nextLightningTimer = 2.8;

  private readonly meteorLines: THREE.LineSegments;
  private readonly meteorMat: THREE.LineBasicMaterial;
  private readonly meteorPositions: Float32Array;
  private readonly meteors: MeteorStreak[] = [];
  private meteorSpawnTimer = 0.8;

  private readonly weatherPoints: THREE.Points;
  private readonly weatherMat: THREE.PointsMaterial;
  private readonly weatherPositions: Float32Array;
  private readonly weatherCount = 1400;
  private readonly weatherBoxX = 90;
  private readonly weatherBoxY = 54;
  private readonly weatherBoxZ = 90;

  private currentFogDensity = 0.003;

  constructor(scene: THREE.Scene, textures: ProceduralTextures, isSoftwareGl: boolean) {
    this.fog = new THREE.FogExp2('#9ec4db', 0.003);
    scene.fog = this.fog;

    // 1. Procedural Sky Dome with Aurora, Storm Flashes, Stars & Deep Space Nebula
    const skyGeo = new THREE.SphereGeometry(950, 32, 24);
    this.skyMaterial = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5) },
        uMoonDir: { value: new THREE.Vector3(-0.4, -0.7, 0.5) },
        uZenithColor: { value: _zenithDay.clone() },
        uHorizonColor: { value: _horizonDay.clone() },
        uSunGlowColor: { value: new THREE.Color('#ffd08a') },
        uNightFactor: { value: 0 },
        uSunsetFactor: { value: 0 },
        uOvercast: { value: 0 },
        uStormFactor: { value: 0 },
        uLightningFlash: { value: 0 },
        uSpaceFactor: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform vec3 uMoonDir;
        uniform vec3 uZenithColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunGlowColor;
        uniform float uNightFactor;
        uniform float uSunsetFactor;
        uniform float uOvercast;
        uniform float uStormFactor;
        uniform float uLightningFlash;
        uniform float uSpaceFactor;
        uniform float uTime;

        varying vec3 vWorldDir;

        float hash31(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }

        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }

        float valueNoise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbmCloud(vec2 p) {
          float sum = 0.0;
          float amp = 0.5;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            sum += amp * valueNoise2(p);
            p = rot * p * 2.05;
            amp *= 0.5;
          }
          return sum;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);
          float horizonPow = pow(max(1e-4, 1.0 - h), 2.2);

          vec3 sky = mix(uZenithColor, uHorizonColor, horizonPow);

          if (uSpaceFactor > 0.05) {
            float limbBand = exp(-abs(dir.y + 0.04) * 14.0);
            sky += vec3(0.22, 0.56, 0.95) * limbBand * uSpaceFactor * 0.72;
          }

          vec3 sunNorm = normalize(uSunDir);
          vec3 moonNorm = normalize(uMoonDir);

          float sunDot = max(dot(dir, sunNorm), 1e-4);
          float scatterDamp = 1.0 - uSpaceFactor * 0.78;
          float sunScatter = pow(sunDot, 6.0) * 0.52 * (1.0 - uOvercast * 0.72) * scatterDamp;
          float sunHalo = pow(sunDot, 42.0) * 0.65 * (1.0 - uOvercast * 0.8);
          float sunDisc = smoothstep(0.9986, 0.9996, sunDot) * (1.0 - uOvercast * 0.85 * (1.0 - uSpaceFactor));
          sky += uSunGlowColor * (sunScatter + sunHalo + sunDisc * 2.6);

          float moonDot = max(dot(dir, moonNorm), 1e-4);
          float moonVis = max(uNightFactor, uSpaceFactor);
          float moonDisc = smoothstep(0.9988, 0.9995, moonDot) * moonVis * (1.0 - uOvercast * 0.85 * (1.0 - uSpaceFactor));
          float moonHalo = pow(moonDot, 30.0) * 0.28 * moonVis * (1.0 - uOvercast * 0.7 * (1.0 - uSpaceFactor));
          sky += vec3(0.76, 0.86, 1.0) * (moonDisc * 1.6 + moonHalo);

          // Stars, Nebula & Multi-Curtain Northern Lights (Aurora Borealis)
          float starVis = max(uNightFactor, uSpaceFactor);
          if (starVis > 0.02 && (dir.y > 0.01 || uSpaceFactor > 0.1)) {
            float starSkyMask = mix(smoothstep(0.02, 0.32, dir.y), smoothstep(-0.28, 0.08, dir.y), uSpaceFactor);
            float cloudCut = mix(1.0 - uOvercast, 1.0, uSpaceFactor);

            vec3 starGrid = floor(dir * 290.0);
            float starVal = hash31(starGrid);
            float starThreshold = mix(0.9942, 0.9885, uSpaceFactor);
            if (starVal > starThreshold) {
              float twinkle = 0.68 + 0.32 * sin(uTime * 2.5 + starVal * 120.0);
              vec3 starTint = mix(vec3(0.88, 0.94, 1.0), vec3(1.0, 0.86, 0.72), fract(starVal * 43.0));
              sky += starTint * twinkle * starSkyMask * starVis * cloudCut * (0.85 + uSpaceFactor * 0.65);
            }

            float nebulaStrength = max(uSpaceFactor * 0.85, uNightFactor * 0.18);
            if (nebulaStrength > 0.05) {
              float nebAzimuth = (abs(dir.x) + abs(dir.z)) > 0.0001 ? atan(dir.z, dir.x) : 0.0;
              vec2 nebUv = vec2(nebAzimuth * 1.6, dir.y * 3.0);
              float nA = fbmCloud(nebUv * 1.4 + vec2(0.0, uTime * 0.004));
              float nB = fbmCloud(nebUv * 2.8 - vec2(1.7, 2.3));
              float bandMask = exp(-pow((dir.y - 0.34 - sin(dir.x * 2.2) * 0.16) * 3.1, 2.0));
              vec3 nebCol = mix(vec3(0.18, 0.42, 0.82), vec3(0.58, 0.24, 0.68), nB);
              nebCol = mix(nebCol, vec3(0.92, 0.68, 0.36), smoothstep(0.58, 0.85, nA) * 0.45);
              sky += nebCol * nA * bandMask * nebulaStrength * starSkyMask * 0.72;
            }

            // Vivid undulating Aurora Borealis curtains on clear/partly-clear nights
            if (uNightFactor > 0.05 && uSpaceFactor < 0.75) {
              float aurAz = (abs(dir.x) + abs(dir.z)) > 0.0001 ? atan(dir.z, dir.x) : 0.0;
              float waveA = sin(aurAz * 4.5 + uTime * 0.22 + fbmCloud(vec2(aurAz * 1.5, uTime * 0.04)) * 3.2);
              float waveB = cos(aurAz * 7.0 - uTime * 0.17 + dir.y * 3.0);
              float curtain = smoothstep(0.05, 0.92, waveA * 0.6 + waveB * 0.4);
              float auroraMask = smoothstep(0.14, 0.42, dir.y) * (1.0 - smoothstep(0.52, 0.88, dir.y));
              float aurVis = curtain * auroraMask * uNightFactor * (1.0 - uOvercast * 0.82) * (1.0 - uSpaceFactor) * 0.48;
              vec3 aurCol = mix(vec3(0.14, 0.95, 0.65), vec3(0.54, 0.32, 0.96), smoothstep(0.25, 0.68, dir.y));
              sky += aurCol * aurVis;
            }
          }

          // Distant High-Altitude FBM Cloud Deck
          float cloudFadeSpace = 1.0 - smoothstep(0.05, 0.65, uSpaceFactor);
          if (dir.y > 0.015 && cloudFadeSpace > 0.01) {
            vec2 cloudUv = dir.xz / (dir.y + 0.16) * 0.85;
            vec2 windDrift = vec2(uTime * (0.014 + uStormFactor * 0.02), uTime * 0.007);
            float baseNoise = fbmCloud(cloudUv + windDrift);
            float detailNoise = fbmCloud(cloudUv * 2.4 - windDrift * 1.6);
            float coverage = mix(0.48, 0.20, uOvercast);
            float cloudDensity = smoothstep(coverage, coverage + 0.34, baseNoise * 0.78 + detailNoise * 0.22);

            vec2 sunStep = sunNorm.xz * 0.08;
            float litSample = fbmCloud(cloudUv + windDrift + sunStep);
            float selfShadow = clamp(1.0 - (litSample - baseNoise) * 3.2, 0.24, 1.0);

            vec3 dayCloudLit = mix(vec3(0.98, 0.97, 0.95), uSunGlowColor * 1.15, uSunsetFactor * 0.82);
            vec3 dayCloudDark = mix(vec3(0.46, 0.54, 0.65), vec3(0.36, 0.26, 0.36), uSunsetFactor * 0.7);
            vec3 stormDark = vec3(0.14, 0.18, 0.24);
            dayCloudLit = mix(dayCloudLit, vec3(0.42, 0.48, 0.58), uStormFactor * 0.85);
            dayCloudDark = mix(dayCloudDark, stormDark, uStormFactor * 0.92);

            vec3 nightCloudLit = vec3(0.17, 0.22, 0.32);
            vec3 nightCloudDark = vec3(0.06, 0.09, 0.16);

            vec3 cloudLit = mix(dayCloudLit, nightCloudLit, uNightFactor);
            vec3 cloudDark = mix(dayCloudDark, nightCloudDark, uNightFactor);
            vec3 cloudColor = mix(cloudDark, cloudLit, selfShadow);

            // Storm lightning flash illuminates cloud undersides from within
            cloudColor += vec3(0.75, 0.86, 1.0) * uLightningFlash * (1.2 - selfShadow * 0.5) * 1.35;

            float silverLining = pow(sunDot, 8.0) * (1.0 - cloudDensity * 0.5) * 0.55 * (1.0 - uNightFactor) * (1.0 - uStormFactor * 0.7);
            cloudColor += uSunGlowColor * silverLining;

            float horizonFade = smoothstep(0.015, 0.22, dir.y);
            sky = mix(sky, cloudColor, cloudDensity * horizonFade * mix(0.84, 0.96, uOvercast) * cloudFadeSpace);
          }

          sky = mix(sky, uHorizonColor * 0.9, uOvercast * 0.42 * cloudFadeSpace);
          sky += vec3(0.55, 0.68, 0.92) * uLightningFlash * 0.42 * cloudFadeSpace;

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(skyGeo, this.skyMaterial);
    scene.add(this.skyMesh);

    // 2. Volumetric-Style 3D Fly-Through Clouds (96 instanced multi-lobe soft puffs at y=78..126)
    const cloudGeo = this.buildCloudClusterGeo();
    this.cloudMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: true,
      uniforms: {
        uSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5) },
        uCloudColor: { value: new THREE.Color('#f7f9fc') },
        uShadowColor: { value: new THREE.Color('#6f8096') },
        uLightningFlash: { value: 0 },
        uSpaceFade: { value: 1 },
        uUnderwater: { value: 0 },
        fogColor: { value: new THREE.Color('#9ec4db') },
        fogDensity: { value: 0.003 },
      },
      vertexShader: `
        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        varying float vDistCam;

        void main() {
          vec4 worldPos = vec4(position, 1.0);
          #ifdef USE_INSTANCING
            worldPos = instanceMatrix * worldPos;
          #endif
          vec3 n = normal;
          #ifdef USE_INSTANCING
            n = mat3(instanceMatrix) * n;
          #endif
          vNormalW = normalize(n);
          vWorldPos = worldPos.xyz;
          vec4 mv = viewMatrix * worldPos;
          vDistCam = -mv.z;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        uniform vec3 uCloudColor;
        uniform vec3 uShadowColor;
        uniform float uLightningFlash;
        uniform float uSpaceFade;
        uniform float uUnderwater;
        uniform vec3 fogColor;
        uniform float fogDensity;

        varying vec3 vNormalW;
        varying vec3 vWorldPos;
        varying float vDistCam;

        void main() {
          if (uUnderwater > 0.5 || uSpaceFade < 0.02) discard;

          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float rimSoft = pow(max(1e-4, clamp(abs(dot(viewDir, normalize(vNormalW))), 0.0, 1.0)), 1.45);
          // Smooth fly-through dissolution right around camera
          float nearFade = smoothstep(1.8, 9.5, vDistCam);
          float farFade = 1.0 - smoothstep(155.0, 235.0, vDistCam);

          float sunTerm = clamp(dot(normalize(vNormalW), normalize(uSunDir)) * 0.5 + 0.5, 0.0, 1.0);
          vec3 col = mix(uShadowColor, uCloudColor, pow(max(1e-4, sunTerm), 0.85));

          // Forward silver-lining scatter when looking toward sun
          float fwd = pow(max(1e-4, dot(-viewDir, normalize(uSunDir))), 6.0);
          col += vec3(1.0, 0.92, 0.78) * fwd * 0.38;
          col += vec3(0.65, 0.78, 1.0) * uLightningFlash * 0.9;

          float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vDistCam * vDistCam);
          col = mix(col, fogColor, clamp(fogFactor * 0.72, 0.0, 0.85));

          float alpha = rimSoft * nearFade * farFade * uSpaceFade * 0.72;
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    const cloudCount = 72;
    this.cloudMesh = new THREE.InstancedMesh(cloudGeo, this.cloudMaterial, cloudCount);
    this.cloudMesh.frustumCulled = false;
    this.cloudMesh.renderOrder = 4;

    for (let i = 0; i < cloudCount; i++) {
      const ox = (hash2D(i * 19, i * 37, 8101) - 0.5) * CLOUD_SECTOR;
      const oz = (hash2D(i * 29, i * 43, 8209) - 0.5) * CLOUD_SECTOR;
      const oy = 76 + hash2D(i * 13, i * 23, 8311) * 52;
      const sx = 10 + hash2D(i, i * 5, 8419) * 14;
      const sy = 3.8 + hash2D(i * 7, i, 8501) * 3.6;
      const sz = 9 + hash2D(i * 11, i * 3, 8623) * 13;
      this.clouds.push({
        ox,
        oy,
        oz,
        sx,
        sy,
        sz,
        ry: hash2D(i, i * 9, 8713) * Math.PI * 2,
        driftSpeed: 1.1 + hash2D(i * 2, i * 17, 8803) * 1.4,
      });
    }
    scene.add(this.cloudMesh);

    // 3. Jagged Sky Lightning Bolt
    const boltSegments = 12;
    this.lightningPositions = new Float32Array(boltSegments * 3);
    const boltGeo = new THREE.BufferGeometry();
    boltGeo.setAttribute('position', new THREE.BufferAttribute(this.lightningPositions, 3));
    this.lightningMat = new THREE.LineBasicMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
    });
    this.lightningLine = new THREE.Line(boltGeo, this.lightningMat);
    this.lightningLine.frustumCulled = false;
    this.lightningLine.visible = false;
    scene.add(this.lightningLine);

    // 4. Night & Space Meteor Showers
    const meteorCount = 14;
    this.meteorPositions = new Float32Array(meteorCount * 2 * 3);
    for (let i = 0; i < meteorCount; i++) {
      this.meteors.push({ active: false, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1 });
    }
    const meteorGeo = new THREE.BufferGeometry();
    meteorGeo.setAttribute('position', new THREE.BufferAttribute(this.meteorPositions, 3));
    this.meteorMat = new THREE.LineBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
    });
    this.meteorLines = new THREE.LineSegments(meteorGeo, this.meteorMat);
    this.meteorLines.frustumCulled = false;
    scene.add(this.meteorLines);

    // 5. Three-Point Outdoor Lighting Rig (1 shadow caster, ultra-crisp 4096px shadows)
    this.sunLight = new THREE.DirectionalLight('#fff2da', 2.4);
    this.sunLight.castShadow = !isSoftwareGl;
    this.sunLight.shadow.mapSize.width = isSoftwareGl ? 1024 : 4096;
    this.sunLight.shadow.mapSize.height = isSoftwareGl ? 1024 : 4096;
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 220;
    const d = 64;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.02;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight('#8cb8e0', '#384632', 0.85);
    scene.add(this.hemiLight);

    this.rimLight = new THREE.DirectionalLight('#6b8eb8', 0.55);
    this.rimLight.position.set(-40, 25, -40);
    scene.add(this.rimLight);

    // 6. Weather, Underwater Bubbles & Cosmic Dust Particles
    this.weatherPositions = new Float32Array(this.weatherCount * 3);
    for (let i = 0; i < this.weatherCount; i++) {
      this.weatherPositions[i * 3] = (Math.random() - 0.5) * this.weatherBoxX;
      this.weatherPositions[i * 3 + 1] = Math.random() * this.weatherBoxY;
      this.weatherPositions[i * 3 + 2] = (Math.random() - 0.5) * this.weatherBoxZ;
    }

    const weatherGeo = new THREE.BufferGeometry();
    weatherGeo.setAttribute('position', new THREE.BufferAttribute(this.weatherPositions, 3));

    this.weatherMat = new THREE.PointsMaterial({
      color: 0xffffff,
      map: textures.softParticle,
      size: 0.35,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      sizeAttenuation: true,
    });

    this.weatherPoints = new THREE.Points(weatherGeo, this.weatherMat);
    this.weatherPoints.frustumCulled = false;
    scene.add(this.weatherPoints);
  }

  private buildCloudClusterGeo(): THREE.BufferGeometry {
    const lobes = [
      { x: 0, y: 0.15, z: 0, rx: 1.0, ry: 0.65, rz: 0.9 },
      { x: 0.72, y: -0.05, z: 0.25, rx: 0.72, ry: 0.5, rz: 0.68 },
      { x: -0.75, y: -0.08, z: -0.2, rx: 0.76, ry: 0.52, rz: 0.72 },
      { x: 0.18, y: -0.1, z: -0.68, rx: 0.65, ry: 0.45, rz: 0.62 },
      { x: -0.2, y: 0.28, z: 0.42, rx: 0.62, ry: 0.5, rz: 0.58 },
    ];
    const positions: number[] = [];
    const normals: number[] = [];
    for (const l of lobes) {
      const puff = new THREE.IcosahedronGeometry(1.0, 1);
      puff.scale(l.rx, l.ry, l.rz);
      puff.translate(l.x, l.y, l.z);
      const nonIdx = puff.toNonIndexed();
      const posAttr = nonIdx.attributes.position;
      const normAttr = nonIdx.attributes.normal;
      for (let i = 0; i < posAttr.count; i++) {
        positions.push(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i));
        normals.push(normAttr.getX(i), normAttr.getY(i), normAttr.getZ(i));
      }
      puff.dispose();
      nonIdx.dispose();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    return geo;
  }

  public update(
    dt: number,
    elapsed: number,
    timeOfDayHours: number,
    weather: WeatherMode,
    cameraPos: THREE.Vector3,
    targetPos: THREE.Vector3,
    windMultiplier = 1.0,
  ): void {
    this.skyMesh.position.copy(cameraPos);

    const inSubterranean =
      isInsideSubterraneanZone(cameraPos.x, cameraPos.y, cameraPos.z) ||
      isInsideSubterraneanZone(targetPos.x, targetPos.y, targetPos.z);
    const underwater = !inSubterranean && cameraPos.y < WATER_LEVEL - 0.05;
    this.skyMesh.visible = !inSubterranean;
    const spaceFactor = THREE.MathUtils.clamp((cameraPos.y - 165) / 75, 0, 1);
    this.currentSpaceFactor = spaceFactor;

    const targetStorm = weather === 'storm' && !inSubterranean ? 1 : 0;
    this.currentStormFactor = THREE.MathUtils.damp(this.currentStormFactor, targetStorm, 2.2, dt);

    const targetWet = !inSubterranean && weather === 'storm' ? 1.0 : !inSubterranean && weather === 'rain' ? 0.85 : 0.0;
    this.currentWetness = THREE.MathUtils.damp(this.currentWetness, targetWet, weather === 'rain' || weather === 'storm' ? 0.7 : 0.25, dt);

    // Lightning flash simulation in storm mode
    if (weather === 'storm' && spaceFactor < 0.4 && !underwater && !inSubterranean) {
      this.nextLightningTimer -= dt;
      if (this.nextLightningTimer <= 0) {
        this.currentLightningFlash = 0.85 + Math.random() * 0.45;
        this.nextLightningTimer = 3.2 + Math.random() * 5.8;
        this.spawnLightningBolt(cameraPos);
        this.onThunderStrike?.(0.65 + Math.random() * 0.35);
      }
    }
    this.currentLightningFlash = Math.max(0, this.currentLightningFlash - dt * 4.5);
    if (this.currentLightningFlash > 0.05) {
      this.lightningLine.visible = true;
      this.lightningMat.opacity = Math.min(1, this.currentLightningFlash * 1.15);
    } else {
      this.lightningLine.visible = false;
    }

    const angle = ((timeOfDayHours - 6) / 24) * Math.PI * 2;
    const sunY = Math.sin(angle);
    const sunX = Math.cos(angle) * 0.78;
    const sunZ = -0.62;
    _sunDir.set(sunX, sunY, sunZ).normalize();
    _moonDir.copy(_sunDir).negate();

    this.currentSunDir.copy(_sunDir);
    this.skyMaterial.uniforms.uSunDir.value.copy(_sunDir);
    this.skyMaterial.uniforms.uMoonDir.value.copy(_moonDir);
    this.skyMaterial.uniforms.uTime.value = elapsed;
    this.skyMaterial.uniforms.uSpaceFactor.value = spaceFactor;
    this.skyMaterial.uniforms.uStormFactor.value = this.currentStormFactor;
    this.skyMaterial.uniforms.uLightningFlash.value = this.currentLightningFlash;

    const dayFactor = THREE.MathUtils.clamp((sunY + 0.08) / 0.42, 0, 1);
    const sunsetFactor = THREE.MathUtils.clamp(1 - Math.abs(sunY - 0.06) / 0.26, 0, 1);
    const nightFactor = THREE.MathUtils.clamp((-sunY + 0.05) / 0.35, 0, 1);

    this.currentDayFactor = dayFactor;
    this.currentSunsetFactor = sunsetFactor;

    const overcast =
      weather === 'storm'
        ? 0.94
        : weather === 'rain'
          ? 0.78
          : weather === 'fog'
            ? 0.65
            : weather === 'snow'
              ? 0.6
              : 0.0;
    this.skyMaterial.uniforms.uNightFactor.value = nightFactor;
    this.skyMaterial.uniforms.uSunsetFactor.value = sunsetFactor;
    this.skyMaterial.uniforms.uOvercast.value = overcast;

    const zenith = this.skyMaterial.uniforms.uZenithColor.value as THREE.Color;
    const horizon = this.skyMaterial.uniforms.uHorizonColor.value as THREE.Color;
    const sunGlow = this.skyMaterial.uniforms.uSunGlowColor.value as THREE.Color;

    zenith
      .copy(_zenithNight)
      .lerp(_zenithDay, dayFactor)
      .lerp(_zenithSunset, sunsetFactor * 0.75)
      .lerp(_spaceVoid, spaceFactor);
    horizon
      .copy(_horizonNight)
      .lerp(_horizonDay, dayFactor)
      .lerp(_horizonSunset, sunsetFactor * 0.85)
      .lerp(_spaceHorizon, spaceFactor * 0.92);
    sunGlow.set('#ffe2ab').lerp(new THREE.Color('#ff8747'), sunsetFactor * 0.85 * (1 - spaceFactor));

    _fogColor.copy(horizon);
    if (weather === 'storm') {
      _fogColor.lerp(_fogStormTint, (0.72 * dayFactor + 0.35) * (1 - spaceFactor));
    } else if (weather === 'rain') {
      _fogColor.lerp(_fogRainTint, (0.55 * dayFactor + 0.25) * (1 - spaceFactor));
    } else if (weather === 'snow') {
      _fogColor.lerp(_fogSnowTint, (0.52 * dayFactor + 0.2) * (1 - spaceFactor));
    }
    if (this.currentLightningFlash > 0.05 && !underwater) {
      _fogColor.lerp(new THREE.Color('#a8c4eb'), this.currentLightningFlash * 0.45);
    }

    this.currentHorizonColor.copy(_fogColor);

    // Update 3D fly-through clouds and calculate cloud interior mist boost
    this.updateClouds(
      elapsed,
      cameraPos,
      dayFactor,
      sunsetFactor,
      nightFactor,
      spaceFactor,
      underwater || inSubterranean,
      windMultiplier,
    );

    if (inSubterranean) {
      this.fog.color.set('#141720');
      this.fog.density = 0.0085;
    } else if (underwater) {
      this.fog.color.copy(_underwaterFog);
      this.fog.density = 0.036;
    } else {
      this.fog.color.copy(_fogColor);
      const targetFog =
        weather === 'fog'
          ? 0.0145
          : weather === 'storm'
            ? 0.0105
            : weather === 'rain'
              ? 0.0082
              : weather === 'snow'
                ? 0.0092
                : 0.0029;
      this.currentFogDensity = THREE.MathUtils.damp(this.currentFogDensity, targetFog, 3.0, dt);
      this.fog.density = (this.currentFogDensity + this.inCloudFactor * 0.016) * (1 - spaceFactor * 0.94);
    }

    const activeLightDir = sunY > -0.05 ? _sunDir : _moonDir;
    this.sunLight.position.copy(targetPos).addScaledVector(activeLightDir, 95);
    this.sunLight.target.position.copy(targetPos);
    this.sunLight.target.updateMatrixWorld();

    if (inSubterranean) {
      this.sunLight.color.set('#b8c4d8');
      this.sunLight.intensity = 0.42;
      this.currentSunIntensity = 0.08;
    } else if (underwater) {
      this.sunLight.color.set('#55d1e0');
      this.sunLight.intensity = 1.05 + dayFactor * 0.7;
      this.currentSunIntensity = 0.15;
    } else if (sunY > -0.05) {
      this.sunLight.color.set('#fff3db').lerp(new THREE.Color('#ff8c47'), sunsetFactor * 0.8 * (1 - spaceFactor));
      this.sunLight.intensity =
        (0.45 + dayFactor * 2.35) * (1 - overcast * 0.55 * (1 - spaceFactor)) + this.currentLightningFlash * 2.4;
      this.currentSunIntensity =
        THREE.MathUtils.clamp((sunY + 0.04) / 0.35, 0, 1) * (1 - overcast * 0.75 * (1 - spaceFactor));
    } else {
      this.sunLight.color.set('#89a8d9');
      this.sunLight.intensity =
        (0.65 + spaceFactor * 0.45) * (1 - overcast * 0.45 * (1 - spaceFactor)) + this.currentLightningFlash * 2.2;
      this.currentSunIntensity = 0;
    }

    this.hemiLight.color.copy(inSubterranean ? this.fog.color : underwater ? _underwaterFog : horizon);
    this.hemiLight.groundColor
      .set(inSubterranean ? '#242228' : underwater ? '#051e28' : '#283024')
      .lerp(new THREE.Color('#0c1118'), inSubterranean ? 0.15 : Math.max(nightFactor, spaceFactor));
    this.hemiLight.intensity = inSubterranean
      ? 0.72
      : (0.38 + dayFactor * 0.58) * (1 - overcast * 0.25) * (1 - spaceFactor * 0.45) + this.currentLightningFlash * 0.9;

    this.rimLight.intensity = 0.25 + nightFactor * 0.35 + sunsetFactor * 0.32 + spaceFactor * 0.65;

    this.updateMeteors(dt, cameraPos, nightFactor, spaceFactor, overcast, underwater || inSubterranean);
    this.updateWeatherParticles(
      dt,
      elapsed,
      weather,
      cameraPos,
      dayFactor,
      spaceFactor,
      underwater || inSubterranean,
      windMultiplier,
    );
  }

  private spawnLightningBolt(cameraPos: THREE.Vector3): void {
    const angle = Math.random() * Math.PI * 2;
    const dist = 70 + Math.random() * 110;
    const bx = cameraPos.x + Math.cos(angle) * dist;
    const bz = cameraPos.z + Math.sin(angle) * dist;
    const topY = 125;
    const botY = 6;

    const segs = this.lightningPositions.length / 3;
    let cx = bx;
    let cz = bz;
    for (let i = 0; i < segs; i++) {
      const t = i / (segs - 1);
      const y = THREE.MathUtils.lerp(topY, botY, t);
      if (i > 0 && i < segs - 1) {
        cx += (Math.random() - 0.5) * 14;
        cz += (Math.random() - 0.5) * 14;
      }
      this.lightningPositions[i * 3] = cx;
      this.lightningPositions[i * 3 + 1] = y;
      this.lightningPositions[i * 3 + 2] = cz;
    }
    this.lightningLine.geometry.attributes.position.needsUpdate = true;
  }

  private updateClouds(
    elapsed: number,
    cameraPos: THREE.Vector3,
    dayFactor: number,
    sunsetFactor: number,
    nightFactor: number,
    spaceFactor: number,
    underwater: boolean,
    windMultiplier = 1.0,
  ): void {
    const spaceFade = 1 - THREE.MathUtils.smoothstep(spaceFactor, 0.35, 0.95);
    this.cloudMesh.visible = !underwater && spaceFade > 0.02;
    if (!this.cloudMesh.visible) {
      this.inCloudFactor = 0;
      return;
    }

    const u = this.cloudMaterial.uniforms;
    u.uSunDir.value.copy(this.currentSunDir);
    u.uLightningFlash.value = this.currentLightningFlash;
    u.uSpaceFade.value = spaceFade;
    u.uUnderwater.value = underwater ? 1 : 0;
    (u.fogColor.value as THREE.Color).copy(this.fog.color);
    u.fogDensity.value = this.fog.density;

    const cloudCol = u.uCloudColor.value as THREE.Color;
    const shadowCol = u.uShadowColor.value as THREE.Color;
    cloudCol
      .set('#f8fafc')
      .lerp(new THREE.Color('#ffbe85'), sunsetFactor * 0.75)
      .lerp(new THREE.Color('#273244'), nightFactor * 0.85)
      .lerp(new THREE.Color('#475569'), this.currentStormFactor * 0.78);
    shadowCol
      .set('#7c8fa6')
      .lerp(new THREE.Color('#4a3447'), sunsetFactor * 0.6)
      .lerp(new THREE.Color('#121826'), nightFactor * 0.85)
      .lerp(new THREE.Color('#1e2633'), this.currentStormFactor * 0.85);

    const half = CLOUD_SECTOR * 0.5;
    let maxInside = 0;

    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      const driftedX = c.ox + elapsed * c.driftSpeed * (1 + this.currentStormFactor * 1.4) * windMultiplier;
      let wx = driftedX - cameraPos.x;
      wx = ((((wx + half) % CLOUD_SECTOR) + CLOUD_SECTOR) % CLOUD_SECTOR) - half + cameraPos.x;
      let wz = c.oz - cameraPos.z;
      wz = ((((wz + half) % CLOUD_SECTOR) + CLOUD_SECTOR) % CLOUD_SECTOR) - half + cameraPos.z;

      _dummy.position.set(wx, c.oy, wz);
      _dummy.rotation.set(0, c.ry, 0);
      _dummy.scale.set(c.sx, c.sy, c.sz);
      _dummy.updateMatrix();
      this.cloudMesh.setMatrixAt(i, _dummy.matrix);

      // Check if camera is flying right inside this 3D cloud puff
      const dx = (cameraPos.x - wx) / (c.sx * 1.25);
      const dy = (cameraPos.y - c.oy) / (c.sy * 1.15);
      const dz = (cameraPos.z - wz) / (c.sz * 1.25);
      const normDist = Math.hypot(dx, dy, dz);
      if (normDist < 1.0) {
        maxInside = Math.max(maxInside, 1 - normDist);
      }
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;
    this.inCloudFactor = maxInside * (0.65 + dayFactor * 0.35);
  }

  private updateMeteors(
    dt: number,
    cameraPos: THREE.Vector3,
    nightFactor: number,
    spaceFactor: number,
    overcast: number,
    underwater: boolean,
  ): void {
    const canShow = !underwater && (nightFactor > 0.25 || spaceFactor > 0.2) && overcast < 0.8;
    this.meteorLines.visible = canShow;
    if (!canShow) return;

    this.meteorSpawnTimer -= dt;
    if (this.meteorSpawnTimer <= 0) {
      this.meteorSpawnTimer = spaceFactor > 0.3 ? 0.35 + Math.random() * 0.65 : 0.85 + Math.random() * 1.8;
      for (const m of this.meteors) {
        if (!m.active) {
          m.active = true;
          m.age = 0;
          m.life = 0.65 + Math.random() * 0.65;
          const a = Math.random() * Math.PI * 2;
          const r = 110 + Math.random() * 160;
          m.x = cameraPos.x + Math.cos(a) * r;
          m.z = cameraPos.z + Math.sin(a) * r;
          m.y = Math.max(150, cameraPos.y + 45) + Math.random() * 110;
          const speed = 130 + Math.random() * 110;
          const dirA = a + Math.PI * (0.55 + Math.random() * 0.6);
          m.vx = Math.cos(dirA) * speed;
          m.vy = -(28 + Math.random() * 48);
          m.vz = Math.sin(dirA) * speed;
          break;
        }
      }
    }

    for (let i = 0; i < this.meteors.length; i++) {
      const m = this.meteors[i];
      const base = i * 6;
      if (!m.active) {
        this.meteorPositions[base + 1] = -9999;
        this.meteorPositions[base + 4] = -9999;
        continue;
      }
      m.age += dt;
      if (m.age >= m.life) {
        m.active = false;
        this.meteorPositions[base + 1] = -9999;
        this.meteorPositions[base + 4] = -9999;
        continue;
      }
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.z += m.vz * dt;

      const tail = 0.14;
      this.meteorPositions[base] = m.x;
      this.meteorPositions[base + 1] = m.y;
      this.meteorPositions[base + 2] = m.z;
      this.meteorPositions[base + 3] = m.x - m.vx * tail;
      this.meteorPositions[base + 4] = m.y - m.vy * tail;
      this.meteorPositions[base + 5] = m.z - m.vz * tail;
    }
    this.meteorLines.geometry.attributes.position.needsUpdate = true;
  }

  private updateWeatherParticles(
    dt: number,
    elapsed: number,
    weather: WeatherMode,
    cameraPos: THREE.Vector3,
    dayFactor: number,
    spaceFactor: number,
    underwater: boolean,
    windMultiplier = 1.0,
  ): void {
    const posAttr = this.weatherPoints.geometry.attributes.position as THREE.BufferAttribute;
    const arr = this.weatherPositions;

    if (underwater) {
      this.weatherMat.color.setHex(0xbef2ff);
      this.weatherMat.size = 0.28;
      this.weatherMat.opacity = 0.65;
    } else if (spaceFactor > 0.55) {
      this.weatherMat.color.setHex(0xb8e6ff);
      this.weatherMat.size = 0.28;
      this.weatherMat.opacity = 0.55 * spaceFactor;
    } else if (weather === 'storm') {
      this.weatherMat.color.setHex(0xcbe0f0);
      this.weatherMat.size = 0.48;
      this.weatherMat.opacity = 0.65 * (1 - spaceFactor * 1.6);
    } else if (weather === 'rain') {
      this.weatherMat.color.setHex(0xbcd4e6);
      this.weatherMat.size = 0.42;
      this.weatherMat.opacity = 0.52 * (1 - spaceFactor * 1.6);
    } else if (weather === 'snow') {
      this.weatherMat.color.setHex(0xf2f7fc);
      this.weatherMat.size = 0.55;
      this.weatherMat.opacity = 0.82 * (1 - spaceFactor * 1.6);
    } else if (weather === 'fog') {
      this.weatherMat.color.setHex(0xd4dde5);
      this.weatherMat.size = 0.25;
      this.weatherMat.opacity = 0.22 * (1 - spaceFactor * 1.6);
    } else {
      this.weatherMat.color.setHex(dayFactor < 0.35 ? 0x8ef5dc : 0xf7dca6);
      this.weatherMat.size = dayFactor < 0.35 ? 0.34 : 0.22;
      this.weatherMat.opacity = dayFactor < 0.35 ? 0.68 : 0.34;
    }

    const halfX = this.weatherBoxX * 0.5;
    const halfZ = this.weatherBoxZ * 0.5;
    const boxY = this.weatherBoxY;

    const fallSpeed = underwater
      ? -3.2
      : spaceFactor > 0.55
        ? 0.15
        : weather === 'storm'
          ? 46
          : weather === 'rain'
            ? 38
            : weather === 'snow'
              ? 6.5
              : 0.4;
    const windX = (underwater ? 0.3 : spaceFactor > 0.55 ? 0.6 : weather === 'storm' ? 12.5 : weather === 'rain' ? 6.5 : weather === 'snow' ? 3.2 : 1.1) * windMultiplier;
    const windZ = (underwater ? 0.2 : spaceFactor > 0.55 ? 0.3 : weather === 'storm' ? 5.5 : weather === 'rain' ? 3.0 : weather === 'snow' ? 1.5 : 0.5) * windMultiplier;

    for (let i = 0; i < this.weatherCount; i++) {
      const ix = i * 3;
      let px = arr[ix] + windX * dt;
      let py = arr[ix + 1] - fallSpeed * dt;
      let pz = arr[ix + 2] + windZ * dt;

      if (underwater || spaceFactor > 0.55 || weather === 'snow' || weather === 'clear' || weather === 'fog') {
        px += Math.sin(elapsed * 1.4 + i) * 0.025;
        pz += Math.cos(elapsed * 1.2 + i * 0.7) * 0.025;
      }

      const dx = px - cameraPos.x;
      if (dx > halfX) px -= this.weatherBoxX;
      else if (dx < -halfX) px += this.weatherBoxX;

      const dz = pz - cameraPos.z;
      if (dz > halfZ) pz -= this.weatherBoxZ;
      else if (dz < -halfZ) pz += this.weatherBoxZ;

      const minY = cameraPos.y - boxY * 0.4;
      const maxY = cameraPos.y + boxY * 0.6;
      if (underwater && py > WATER_LEVEL - 0.15) {
        py = Math.min(WATER_LEVEL - 0.2, minY + Math.random() * 6);
      } else if (py < minY) {
        py += boxY;
      } else if (py > maxY) {
        py -= boxY;
      }

      arr[ix] = px;
      arr[ix + 1] = py;
      arr[ix + 2] = pz;
    }

    posAttr.needsUpdate = true;
  }

  public dispose(): void {
    this.skyMesh.geometry.dispose();
    this.skyMaterial.dispose();
    this.cloudMesh.geometry.dispose();
    this.cloudMaterial.dispose();
    this.lightningLine.geometry.dispose();
    this.lightningMat.dispose();
    this.meteorLines.geometry.dispose();
    this.meteorMat.dispose();
    this.weatherPoints.geometry.dispose();
    this.weatherMat.dispose();
  }
}
