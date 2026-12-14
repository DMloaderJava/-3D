import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ProceduralSoundEngine } from '../audio/soundEngine';
import { NpcArchetype, VoiceDialogueClient } from '../audio/voiceDialogue';
import { InfiniteWorldChunks, ScanTargetMarker } from './chunks';
import { CityWorldManager } from './cities';
import { CombatAndGuardsManager, CombatFrameResult } from './combatAndGuards';
import { BreathElement, ProceduralDragon } from './dragon';
import { DungeonMazeManager } from './dungeons';
import { ProceduralCommanderHeroine } from './heroine';
import {
  BIOME_LABELS,
  WATER_LEVEL,
  dominantBiomeAt,
  getNearbyBeacons,
  isLavaAt,
  registerSculptedWaterBasin,
  terrainHeightAt,
  waterSurfaceAt,
} from './noise';
import { CinematicPostProcessing } from './postprocessing';
import { SkyAndWeather, WeatherMode } from './skyAndWeather';
import { SpaceLayer, SpaceSurfaceSupport } from './space';
import { SurfaceEffectsMap } from './surfaceEffects';
import { createProceduralTextures } from './textures';
import { TrampleTrailMap } from './trampleTrail';
import { LivingWildlife } from './wildlife';
import { CityTier, WORLD_CITIES, WORLD_DUNGEONS, isInsideSubterraneanZone } from './worldSites';

export type GraphicsQuality = 'cinema' | 'standard';
export type CameraViewMode = 'third' | 'first';
export type UpgradeKey = 'wings' | 'fire' | 'oxygen' | 'fins';
export type UpgradeLevels = Record<UpgradeKey, number>;
export type HeroUpgradeKey = 'arcana' | 'aegis' | 'mana' | 'vitality';
export type HeroUpgradeLevels = Record<HeroUpgradeKey, number>;

export type ToolId =
  | 'terraform'
  | 'nature'
  | 'basin'
  | 'elements'
  | 'scanner'
  | 'spyglass'
  | 'photo'
  | 'world';
export type TerraformMode = 'raise' | 'lower';
export type NatureKind = 'grass' | 'flower' | 'tree' | 'rock';
export type BasinMode = 'water' | 'lava';
export type ElementMode = BreathElement;

export interface SpyglassReadout {
  distance: number | null;
  targetAlt: number | null;
  biomeLabel: string | null;
  zoom: number;
}

export interface ScannerPingItem {
  id: string;
  kind: 'rune' | 'heal' | 'beacon';
  label: string;
  distance: number;
  relAngleDeg: number;
}

export interface DiscoveredBeacon {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  biomeLabel: string;
}

export interface CityTravelTarget {
  id: string;
  name: string;
  tier: CityTier;
}

export interface DungeonTravelTarget {
  id: string;
  name: string;
}

export interface ActiveDialogueSnapshot {
  npcId: string;
  npcName: string;
  npcRole: string;
  npcArchetype: NpcArchetype;
  cityId: string;
  cityName: string;
  cityTier: CityTier | 'sanctuary';
  history: Array<{ speaker: string; text: string }>;
  choices: string[];
  mood: string;
  speaking: boolean;
  loading: boolean;
  voiceError: string | null;
}

export interface CompassMarker {
  id: string;
  name: string;
  angleDeg: number;
  distance: number;
  activated: boolean;
}

export interface HudSnapshot {
  mode: 'walk' | 'dragon';
  cameraView: CameraViewMode;
  altitude: number;
  speedKmh: number;
  headingDeg: number;
  biomeLabel: string;
  cityName: string | null;
  cityAlerted: boolean;
  dungeonName: string | null;
  activatedCount: number;
  interactionPrompt: string | null;
  pointerLocked: boolean;
  compassMarkers: CompassMarker[];
  toastMessage: string | null;
  timeOfDayHours: number;
  health: number;
  maxHealth: number;
  mana: number;
  maxMana: number;
  shield: number;
  maxShield: number;
  shieldActive: boolean;
  heroLevel: number;
  heroXp: number;
  heroNextXp: number;
  oxygen: number;
  inSpace: boolean;
  isSwimming: boolean;
  underwater: boolean;
  gravityLabel: string;
  runeCount: number;
  upgrades: UpgradeLevels;
  heroUpgrades: HeroUpgradeLevels;
  discoveredBeacons: DiscoveredBeacon[];
  cities: CityTravelTarget[];
  dungeons: DungeonTravelTarget[];
  activeDialogue: ActiveDialogueSnapshot | null;
  damageFlash: number;
  isDead: boolean;
  deathReason: string | null;
  activeTool: ToolId;
  terraformMode: TerraformMode;
  natureKind: NatureKind;
  basinMode: BasinMode;
  elementMode: ElementMode;
  brushRadius: number;
  gravityMultiplier: number;
  windMultiplier: number;
  photoFov: number;
  photoExposure: number;
  spyglass: SpyglassReadout;
  scanResults: ScannerPingItem[];
  scanActiveSeconds: number;
}

const STORAGE_KEY_BEACONS = 'eldoria_activated_beacons_v1';
const STORAGE_KEY_DISCOVERED = 'eldoria_discovered_beacons_v1';
const STORAGE_KEY_PROGRESSION = 'eldoria_progression_v2';
const EYE_HEIGHT = 1.62;

// Module-scope reusable math objects (zero GC in render loop)
const _forward = new THREE.Vector3();
const _forward3D = new THREE.Vector3();
const _right = new THREE.Vector3();
const _moveDir = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _touchPos = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _radialVec = new THREE.Vector3();
const _saddlePos = new THREE.Vector3();
const _saddleQuat = new THREE.Quaternion();
const _castOrigin = new THREE.Vector3();
const _castDir = new THREE.Vector3();
const _probeVec = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class WorldEngine {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly isSoftwareGl: boolean;

  private readonly textures: ReturnType<typeof createProceduralTextures>;
  private readonly trampleTrail: TrampleTrailMap;
  private readonly surfaceEffects: SurfaceEffectsMap;
  private readonly chunks: InfiniteWorldChunks;
  private readonly dragon: ProceduralDragon;
  private readonly heroine: ProceduralCommanderHeroine;
  private readonly cities: CityWorldManager;
  private readonly combat: CombatAndGuardsManager;
  private readonly dungeons: DungeonMazeManager;
  private readonly skyWeather: SkyAndWeather;
  private readonly spaceLayer: SpaceLayer;
  private readonly wildlife: LivingWildlife;
  private readonly postProcessing: CinematicPostProcessing | null = null;
  private readonly sound = new ProceduralSoundEngine();
  private readonly voiceDialogue = new VoiceDialogueClient();
  private envRT: THREE.WebGLRenderTarget | null = null;

  private readonly activatedBeaconIds: Set<string>;
  private readonly collectedRuneIds: Set<string>;
  private readonly discoveredBeacons: DiscoveredBeacon[] = [];
  private runeCount = 0;
  private upgrades: UpgradeLevels = { wings: 0, fire: 0, oxygen: 0, fins: 0 };
  private heroUpgrades: HeroUpgradeLevels = { arcana: 0, aegis: 0, mana: 0, vitality: 0 };
  private heroXp = 0;
  private readonly keys = new Set<string>();

  // Player & camera state
  private mode: 'walk' | 'dragon' = 'walk';
  private cameraView: CameraViewMode = 'third';
  private playerPos = new THREE.Vector3(0, 14, 4);
  private playerVelY = 0;
  private onGround = true;
  private isSwimming = false;
  private wasUnderwater = false;
  private currentSpaceSupport: SpaceSurfaceSupport | null = null;
  private onFloatingIsland = false;
  private walkYaw = 0;
  private walkPitch = -0.08;
  private walkBobPhase = 0;
  private prevSinBob = 0;
  private lastTramplePos = new THREE.Vector2(0, 4);

  // Survival, Magic & Runic Shield state
  private health = 100;
  private mana = 100;
  private shield = 50;
  private shieldActive = true;
  private outOfCombatTimer = 0;
  private oxygen = 100;
  private damageFlash = 0;
  private isDead = false;
  private deathReason: string | null = null;
  private hurtSoundTimer = 0;
  private spaceWarningTimer = 0;
  private wardHintTimer = 0;

  // Dragon flight & camera state
  private dragonCamYaw = Math.PI;
  private dragonCamPitch = 0.14;
  private currentCamPos = new THREE.Vector3();
  private currentLookAt = new THREE.Vector3();

  // Environment settings controlled from HUD
  private timeOfDayHours = 16.6;
  private autoCycleTime = false;
  private weather: WeatherMode = 'clear';
  private graphicsQuality: GraphicsQuality = 'cinema';

  // Interactive Tools, Brush FX, Photo Mode & World Physics Controls
  private activeTool: ToolId = 'elements';
  private terraformMode: TerraformMode = 'raise';
  private natureKind: NatureKind = 'tree';
  private basinMode: BasinMode = 'water';
  private elementMode: ElementMode = 'fire';
  private brushRadius = 8;
  private gravityMultiplier = 1.0;
  private windMultiplier = 1.0;
  private spyglassZoom = 2.6;
  private spyglassReadout: SpyglassReadout = { distance: null, targetAlt: null, biomeLabel: null, zoom: 2.6 };
  private photoFov = 62;
  private photoExposure = 1.08;
  private photoCamPos = new THREE.Vector3();
  private photoYaw = 0;
  private photoPitch = -0.08;
  private pendingScreenshot = false;

  private readonly raycaster = new THREE.Raycaster();
  private readonly aimCenter = new THREE.Vector2(0, 0);
  private aimHitPoint: THREE.Vector3 | null = null;
  private aimHitDist: number | null = null;
  private brushCooldown = 0;
  private spellCooldown = 0;
  private breathScorchTimer = 0;

  // Active Voiced NPC Dialogue State
  private activeDialogue: ActiveDialogueSnapshot | null = null;

  // 3D Brush Reticle, Elemental Strike & Scanner Visuals
  private readonly reticleMesh: THREE.Mesh;
  private readonly reticleMat: THREE.MeshBasicMaterial;
  private readonly strikeBoltLine: THREE.Line;
  private readonly strikeBoltMat: THREE.LineBasicMaterial;
  private readonly strikeBoltPositions = new Float32Array(14 * 3);
  private strikeBoltTimer = 0;
  private readonly fxRingMesh: THREE.Mesh;
  private readonly fxRingMat: THREE.MeshBasicMaterial;
  private fxRingTimer = 0;
  private fxRingMaxScale = 12;
  private readonly scannerRingMesh: THREE.Mesh;
  private readonly scannerRingMat: THREE.MeshBasicMaterial;
  private scannerWaveTimer = 0;
  private scanActiveSeconds = 0;
  private rawScanTargets: ScanTargetMarker[] = [];

  // Input & lifecycle
  private pointerLocked = false;
  private isDraggingLook = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private mousePrimaryDown = false;
  private frameId = 0;
  private disposed = false;
  private clock = new THREE.Clock();
  private hudTimer = 0;
  private toastMessage: string | null = null;
  private toastTimer = 0;

  private readonly onHudUpdate: (snapshot: HudSnapshot) => void;
  private readonly onWebGLError: (reason: string) => void;

  constructor(
    container: HTMLElement,
    onHudUpdate: (snapshot: HudSnapshot) => void,
    onWebGLError: (reason: string) => void,
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onWebGLError = onWebGLError;

    this.activatedBeaconIds = new Set<string>(this.loadSavedBeacons());
    this.discoveredBeacons = this.loadDiscoveredBeacons();

    const prog = this.loadProgression();
    this.runeCount = prog.runeCount;
    this.collectedRuneIds = new Set<string>(prog.collectedRuneIds);
    this.upgrades = prog.upgrades;
    this.heroUpgrades = prog.heroUpgrades;
    this.heroXp = prog.heroXp;
    this.health = this.getMaxHealth();
    this.mana = this.getMaxMana();
    this.shield = this.getMaxShield();

    this.isSoftwareGl = detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const initW = Math.max(1, container.clientWidth || window.innerWidth || 1280);
    const initH = Math.max(1, container.clientHeight || window.innerHeight || 720);
    this.renderer.setSize(initW, initH);

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    this.scene = new THREE.Scene();
    const aspect = initW / initH;
    this.camera = new THREE.PerspectiveCamera(68, aspect, 0.15, 1450);

    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
      this.scene.environment = this.envRT.texture;
      pmrem.dispose();
    } catch {
      this.envRT = null;
    }

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.trampleTrail = new TrampleTrailMap();
    this.surfaceEffects = new SurfaceEffectsMap();

    this.skyWeather = new SkyAndWeather(this.scene, this.textures, this.isSoftwareGl);
    this.skyWeather.onThunderStrike = (intensity: number) => {
      window.setTimeout(() => {
        if (!this.disposed) this.sound.playThunder(intensity);
      }, 240 + Math.random() * 520);
    };

    this.chunks = new InfiniteWorldChunks(
      this.textures,
      this.trampleTrail,
      this.surfaceEffects,
      this.activatedBeaconIds,
      this.collectedRuneIds,
      this.isSoftwareGl,
    );
    this.scene.add(this.chunks.root);

    this.spaceLayer = new SpaceLayer(this.textures, this.collectedRuneIds, this.isSoftwareGl);
    this.scene.add(this.spaceLayer.root);

    this.wildlife = new LivingWildlife(this.textures, this.isSoftwareGl);
    this.scene.add(this.wildlife.root);

    // 3-Tier Cities, Guards & Defenses, Underground Maze Dungeons, and 3D Commander Heroine
    this.cities = new CityWorldManager(this.textures, this.isSoftwareGl);
    this.scene.add(this.cities.root);

    this.combat = new CombatAndGuardsManager(this.cities.defenseAnchors, this.isSoftwareGl);
    this.scene.add(this.combat.root);

    this.dungeons = new DungeonMazeManager(
      this.textures,
      this.combat,
      this.collectedRuneIds,
      this.isSoftwareGl,
    );
    this.scene.add(this.dungeons.root);

    this.heroine = new ProceduralCommanderHeroine(this.isSoftwareGl);
    this.scene.add(this.heroine.root);
    this.scene.add(this.heroine.projectileGroup);

    // 3D Brush Reticle & Tool Visual FX
    const reticleGeo = new THREE.RingGeometry(0.9, 1.0, 48);
    reticleGeo.rotateX(-Math.PI / 2);
    this.reticleMat = new THREE.MeshBasicMaterial({
      color: 0xe0a952,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.reticleMesh = new THREE.Mesh(reticleGeo, this.reticleMat);
    this.reticleMesh.visible = false;
    this.reticleMesh.renderOrder = 6;
    this.scene.add(this.reticleMesh);

    const boltGeo = new THREE.BufferGeometry();
    boltGeo.setAttribute('position', new THREE.BufferAttribute(this.strikeBoltPositions, 3));
    this.strikeBoltMat = new THREE.LineBasicMaterial({
      color: 0xa5f3fc,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
    });
    this.strikeBoltLine = new THREE.Line(boltGeo, this.strikeBoltMat);
    this.strikeBoltLine.frustumCulled = false;
    this.strikeBoltLine.visible = false;
    this.scene.add(this.strikeBoltLine);

    const fxRingGeo = new THREE.RingGeometry(0.75, 1.0, 48);
    fxRingGeo.rotateX(-Math.PI / 2);
    this.fxRingMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.fxRingMesh = new THREE.Mesh(fxRingGeo, this.fxRingMat);
    this.fxRingMesh.visible = false;
    this.fxRingMesh.renderOrder = 7;
    this.scene.add(this.fxRingMesh);

    const scanGeo = new THREE.RingGeometry(0.88, 1.0, 64);
    scanGeo.rotateX(-Math.PI / 2);
    this.scannerRingMat = new THREE.MeshBasicMaterial({
      color: 0x5bc0be,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.scannerRingMesh = new THREE.Mesh(scanGeo, this.scannerRingMat);
    this.scannerRingMesh.visible = false;
    this.scannerRingMesh.renderOrder = 7;
    this.scene.add(this.scannerRingMesh);

    const spawnY = terrainHeightAt(0, 4) + EYE_HEIGHT;
    this.playerPos.set(0, spawnY, 4);
    this.lastTramplePos.set(0, 4);
    this.heroine.root.position.set(0, spawnY - EYE_HEIGHT, 4);

    this.dragon = new ProceduralDragon(this.textures, this.isSoftwareGl);
    this.dragon.fireScale = 1 + this.upgrades.fire * 0.35;
    const dragX = -8.5;
    const dragZ = -13.5;
    const dragY = terrainHeightAt(dragX, dragZ);
    this.dragon.root.position.set(dragX, dragY, dragZ);
    this.dragon.yaw = 2.15;
    this.dragon.onWingDownstroke = () => this.sound.playWingFlap();
    this.scene.add(this.dragon.root);
    this.dragon.attachParticlesToScene(this.scene);

    this.currentCamPos.set(0, spawnY + 0.45, 7.6);
    this.currentLookAt.set(0, spawnY - 0.2, -14);
    this.camera.position.copy(this.currentCamPos);
    this.camera.lookAt(this.currentLookAt);

    this.skyWeather.update(
      0.016,
      0,
      this.timeOfDayHours,
      this.weather,
      this.camera.position,
      this.playerPos,
      this.windMultiplier,
    );
    _touchPos.set(this.playerPos.x, this.playerPos.y - 1.56, this.playerPos.z);
    this.chunks.update(
      0,
      0,
      _touchPos,
      2.2,
      0,
      1.0,
      this.skyWeather.currentSunDir,
      this.skyWeather.currentHorizonColor,
      this.dragon.root.position,
      0,
      0,
      false,
      0,
      false,
    );

    if (!this.isSoftwareGl) {
      try {
        this.postProcessing = new CinematicPostProcessing(
          this.renderer,
          this.scene,
          this.camera,
          initW,
          initH,
        );
      } catch {
        this.postProcessing = null;
      }
      try {
        this.renderer.compile(this.scene, this.camera);
      } catch {
        // Fallback smoothly if pre-compile fails on restricted WebGL context
      }
    }

    this.bindEvents();
    this.emitHud();
    this.startLoop();
  }

  private getHeroLevel(): number {
    return 1 + Math.floor(this.heroXp / 100);
  }

  private getMaxHealth(): number {
    return 100 + this.heroUpgrades.vitality * 25;
  }

  private getMaxMana(): number {
    return 100 + this.heroUpgrades.mana * 30;
  }

  private getMaxShield(): number {
    return 50 + this.heroUpgrades.aegis * 30;
  }

  private loadSavedBeacons(): string[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_BEACONS);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return [];
    }
  }

  private saveBeacons(): void {
    try {
      localStorage.setItem(STORAGE_KEY_BEACONS, JSON.stringify(Array.from(this.activatedBeaconIds)));
    } catch {
      // Ignore storage quota errors
    }
  }

  private loadDiscoveredBeacons(): DiscoveredBeacon[] {
    const sanctuary: DiscoveredBeacon = {
      id: 'sanctuary',
      name: 'Святилище Завета (Дом)',
      x: 0,
      y: terrainHeightAt(0, 4),
      z: 4,
      biomeLabel: BIOME_LABELS[dominantBiomeAt(0, 4)],
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEY_DISCOVERED);
      if (!raw) return [sanctuary];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [sanctuary];
      const list = parsed.filter(
        (b): b is DiscoveredBeacon =>
          Boolean(b) && typeof b.id === 'string' && typeof b.name === 'string' && typeof b.x === 'number',
      );
      if (!list.some((b) => b.id === 'sanctuary')) {
        list.unshift(sanctuary);
      }
      return list;
    } catch {
      return [sanctuary];
    }
  }

  private saveDiscoveredBeacons(): void {
    try {
      localStorage.setItem(STORAGE_KEY_DISCOVERED, JSON.stringify(this.discoveredBeacons));
    } catch {
      // Ignore storage quota errors
    }
  }

  private loadProgression(): {
    runeCount: number;
    collectedRuneIds: string[];
    upgrades: UpgradeLevels;
    heroUpgrades: HeroUpgradeLevels;
    heroXp: number;
  } {
    const fallback = {
      runeCount: 0,
      collectedRuneIds: [] as string[],
      upgrades: { wings: 0, fire: 0, oxygen: 0, fins: 0 },
      heroUpgrades: { arcana: 0, aegis: 0, mana: 0, vitality: 0 },
      heroXp: 0,
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEY_PROGRESSION);
      if (!raw) return fallback;
      const p = JSON.parse(raw);
      if (!p || typeof p !== 'object') return fallback;
      return {
        runeCount: typeof p.runeCount === 'number' ? Math.max(0, p.runeCount) : 0,
        collectedRuneIds: Array.isArray(p.collectedRuneIds)
          ? p.collectedRuneIds.filter((v: unknown): v is string => typeof v === 'string')
          : [],
        upgrades: {
          wings: Math.min(3, Math.max(0, Number(p.upgrades?.wings ?? 0))),
          fire: Math.min(3, Math.max(0, Number(p.upgrades?.fire ?? 0))),
          oxygen: Math.min(3, Math.max(0, Number(p.upgrades?.oxygen ?? 0))),
          fins: Math.min(3, Math.max(0, Number(p.upgrades?.fins ?? 0))),
        },
        heroUpgrades: {
          arcana: Math.min(3, Math.max(0, Number(p.heroUpgrades?.arcana ?? 0))),
          aegis: Math.min(3, Math.max(0, Number(p.heroUpgrades?.aegis ?? 0))),
          mana: Math.min(3, Math.max(0, Number(p.heroUpgrades?.mana ?? 0))),
          vitality: Math.min(3, Math.max(0, Number(p.heroUpgrades?.vitality ?? 0))),
        },
        heroXp: typeof p.heroXp === 'number' ? Math.max(0, p.heroXp) : 0,
      };
    } catch {
      return fallback;
    }
  }

  private saveProgression(): void {
    try {
      localStorage.setItem(
        STORAGE_KEY_PROGRESSION,
        JSON.stringify({
          runeCount: this.runeCount,
          collectedRuneIds: Array.from(this.collectedRuneIds),
          upgrades: this.upgrades,
          heroUpgrades: this.heroUpgrades,
          heroXp: this.heroXp,
        }),
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('mousedown', this.handleMouseDown);
    canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private handleWindowBlur = (): void => {
    this.keys.clear();
    this.mousePrimaryDown = false;
    this.isDraggingLook = false;
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.keys.clear();
      this.mousePrimaryDown = false;
      this.isDraggingLook = false;
    }
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.onWebGLError('Контекст WebGL временно потерян');
  };

  private handleContextRestored = (): void => {
    this.startLoop();
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth || window.innerWidth || 1280);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight || 720);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.postProcessing?.resize(w, h);
  };

  private handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.emitHud();
  };

  private safeRequestPointerLock(): void {
    if (this.activeDialogue) return;
    try {
      const maybePromise = this.renderer.domElement.requestPointerLock?.() as unknown;
      if (maybePromise && typeof (maybePromise as Promise<void>).catch === 'function') {
        (maybePromise as Promise<void>).catch(() => {
          // Pointer lock may be declined in sandboxed iframes; drag-look fallback remains active
        });
      }
    } catch {
      // Ignore pointer lock errors
    }
  }

  private handleContextMenu = (e: MouseEvent): void => {
    if (this.pointerLocked || this.activeTool === 'terraform' || this.activeTool === 'spyglass') {
      e.preventDefault();
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.isDead || this.activeDialogue) return;
    if (this.activeTool === 'spyglass') {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.4 : -0.4;
      this.setSpyglassZoom(this.spyglassZoom + delta);
    } else if (
      this.activeTool === 'terraform' ||
      this.activeTool === 'nature' ||
      this.activeTool === 'basin' ||
      this.activeTool === 'elements'
    ) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 2 : -2;
      this.setBrushRadius(this.brushRadius + delta);
    }
  };

  private handleMouseDown = (e: MouseEvent): void => {
    this.sound.unlockAndInit();
    if (this.isDead || this.activeDialogue) return;
    if (e.button === 0) {
      if (!this.pointerLocked) {
        this.isDraggingLook = true;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        this.safeRequestPointerLock();
      } else {
        this.mousePrimaryDown = true;
        this.triggerToolSingleUse();
      }
    } else if (e.button === 2 && this.pointerLocked) {
      if (this.activeTool === 'terraform') {
        this.setTerraformMode(this.terraformMode === 'raise' ? 'lower' : 'raise');
      } else if (this.activeTool === 'spyglass') {
        this.setSpyglassZoom(this.spyglassZoom >= 4.5 ? 1.4 : this.spyglassZoom + 1.2);
      } else {
        this.toggleRunicShield();
      }
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.isDraggingLook = false;
      this.mousePrimaryDown = false;
    }
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (this.isDead || this.activeDialogue) return;
    let dx = 0;
    let dy = 0;

    if (this.pointerLocked) {
      dx = e.movementX;
      dy = e.movementY;
    } else if (this.isDraggingLook) {
      dx = e.clientX - this.lastMouseX;
      dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    } else {
      return;
    }

    const sensitivity = this.activeTool === 'spyglass' ? 0.0022 / Math.max(1, this.spyglassZoom * 0.72) : 0.0022;
    if (this.activeTool === 'photo') {
      this.photoYaw -= dx * sensitivity;
      this.photoPitch = THREE.MathUtils.clamp(this.photoPitch - dy * sensitivity, -1.35, 1.35);
    } else if (this.mode === 'walk') {
      this.walkYaw -= dx * sensitivity;
      this.walkPitch = THREE.MathUtils.clamp(this.walkPitch - dy * sensitivity, -1.35, 1.35);
    } else {
      this.dragonCamYaw -= dx * sensitivity;
      this.dragonCamPitch = THREE.MathUtils.clamp(this.dragonCamPitch + dy * sensitivity, -0.75, 0.85);
    }
  };

  private isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.isTypingTarget(e.target)) return;
    this.keys.add(e.code);

    if (this.isDead) {
      if ((e.code === 'KeyR' || e.code === 'Enter') && !e.repeat) {
        this.respawn();
      }
      return;
    }

    if (e.code === 'Escape' && !e.repeat && this.activeDialogue) {
      this.closeDialogue();
      return;
    }

    if (this.activeDialogue) return;

    if (e.code === 'KeyE' && !e.repeat) {
      this.sound.unlockAndInit();
      this.handleInteractAction();
    } else if (e.code === 'KeyF' && !e.repeat) {
      this.sound.unlockAndInit();
      this.summonDragon();
    } else if (e.code === 'KeyV' && !e.repeat) {
      this.toggleCameraView();
    } else if (e.code === 'KeyR' && !e.repeat) {
      this.sound.unlockAndInit();
      this.toggleRunicShield();
    } else if (e.code === 'KeyQ' && !e.repeat) {
      this.sound.unlockAndInit();
      if (this.mode === 'walk' || this.activeTool !== 'elements') {
        this.triggerToolSingleUse();
      }
    } else if (e.code === 'BracketLeft' && !e.repeat) {
      this.setBrushRadius(this.brushRadius - 2);
    } else if (e.code === 'BracketRight' && !e.repeat) {
      this.setBrushRadius(this.brushRadius + 2);
    } else if (!e.repeat) {
      const toolHotkeys: Record<string, ToolId> = {
        Digit1: 'terraform',
        Digit2: 'nature',
        Digit3: 'basin',
        Digit4: 'elements',
        Digit5: 'scanner',
        Digit6: 'spyglass',
        Digit7: 'photo',
        Digit8: 'world',
      };
      const picked = toolHotkeys[e.code];
      if (picked) {
        this.sound.unlockAndInit();
        this.setActiveTool(picked);
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  public requestPointerLock(): void {
    this.sound.unlockAndInit();
    this.safeRequestPointerLock();
  }

  public exitPointerLock(): void {
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
  }

  public toggleCameraView(): void {
    this.cameraView = this.cameraView === 'third' ? 'first' : 'third';
    this.showToast(
      this.cameraView === 'third' ? 'Камера: от третьего лица (V)' : 'Камера: от первого лица (V)',
    );
    this.emitHud();
  }

  public toggleRunicShield(): void {
    if (this.isDead) return;
    const maxS = this.getMaxShield();
    if (!this.shieldActive) {
      this.shieldActive = true;
      if (this.shield < maxS * 0.35 && this.mana >= 14) {
        this.mana -= 14;
        this.shield = Math.min(maxS, this.shield + maxS * 0.45);
      }
      this.sound.playShieldActivate();
      this.showToast('Рунный щит активирован');
    } else if (this.shield < maxS * 0.8 && this.mana >= 18) {
      this.mana -= 18;
      this.shield = Math.min(maxS, this.shield + maxS * 0.55);
      this.sound.playShieldActivate();
      this.showToast('Рунный щит усилен');
    } else {
      this.shieldActive = false;
      this.showToast('Рунный щит деактивирован');
    }
    this.emitHud();
  }

  public setTimeOfDay(hours: number): void {
    this.timeOfDayHours = ((hours % 24) + 24) % 24;
  }

  public setAutoCycleTime(auto: boolean): void {
    this.autoCycleTime = auto;
  }

  public setWeather(weather: WeatherMode): void {
    this.weather = weather;
  }

  public setAudioEnabled(enabled: boolean): void {
    this.sound.unlockAndInit();
    this.sound.setEnabled(enabled);
    if (!enabled) this.voiceDialogue.stop();
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    this.graphicsQuality = quality;
  }

  public setActiveTool(tool: ToolId): void {
    const prev = this.activeTool;
    this.activeTool = tool;
    if (tool === 'photo' && prev !== 'photo') {
      this.photoCamPos.copy(this.currentCamPos);
      this.photoYaw = this.mode === 'walk' ? this.walkYaw : this.dragonCamYaw + Math.PI;
      this.photoPitch = this.mode === 'walk' ? this.walkPitch : -0.1;
      this.renderer.toneMappingExposure = this.photoExposure;
      this.showToast('Фото-режим: свободная камера (WASD, Space/C, снимок PNG)');
    } else if (tool !== 'photo' && prev === 'photo') {
      this.renderer.toneMappingExposure = 1.08;
    }

    if (tool === 'scanner') {
      this.triggerScannerPulse();
    } else if (tool === 'spyglass') {
      this.showToast(`Подзорная труба: ${this.spyglassZoom.toFixed(1)}x (колёсико — масштаб)`);
    }
    this.emitHud();
  }

  public setTerraformMode(mode: TerraformMode): void {
    this.terraformMode = mode;
    this.emitHud();
  }

  public setNatureKind(kind: NatureKind): void {
    this.natureKind = kind;
    this.emitHud();
  }

  public setBasinMode(mode: BasinMode): void {
    this.basinMode = mode;
    this.emitHud();
  }

  public setElementMode(mode: ElementMode): void {
    this.elementMode = mode;
    this.dragon.breathElement = mode;
    this.emitHud();
  }

  public setBrushRadius(radius: number): void {
    this.brushRadius = THREE.MathUtils.clamp(Math.round(radius), 4, 18);
    this.emitHud();
  }

  public setGravityMultiplier(mult: number): void {
    this.gravityMultiplier = THREE.MathUtils.clamp(Number(mult.toFixed(2)), 0.15, 2.0);
    this.emitHud();
  }

  public setWindMultiplier(mult: number): void {
    this.windMultiplier = THREE.MathUtils.clamp(Number(mult.toFixed(2)), 0, 2.5);
    this.emitHud();
  }

  public setSpyglassZoom(zoom: number): void {
    this.spyglassZoom = THREE.MathUtils.clamp(Number(zoom.toFixed(1)), 1.0, 5.0);
    this.spyglassReadout = { ...this.spyglassReadout, zoom: this.spyglassZoom };
    this.emitHud();
  }

  public setPhotoSettings(fov: number, exposure: number): void {
    this.photoFov = THREE.MathUtils.clamp(Math.round(fov), 28, 105);
    this.photoExposure = THREE.MathUtils.clamp(Number(exposure.toFixed(2)), 0.5, 1.8);
    if (this.activeTool === 'photo') {
      this.renderer.toneMappingExposure = this.photoExposure;
    }
    this.emitHud();
  }

  public capturePhotoScreenshot(): void {
    this.sound.unlockAndInit();
    this.sound.playCameraShutter();
    this.pendingScreenshot = true;
  }

  public triggerScannerPulse(): void {
    this.sound.unlockAndInit();
    this.sound.playScannerPulse();
    this.scannerWaveTimer = 1.4;
    this.scanActiveSeconds = 15.0;
    const refPos = this.mode === 'dragon' ? this.dragon.root.position : this.playerPos;
    this.rawScanTargets = this.chunks.getScanTargetsNear(
      refPos.x,
      refPos.y,
      refPos.z,
      260,
      this.clock.elapsedTime,
    );
    this.scannerRingMesh.position.set(refPos.x, refPos.y + 0.35, refPos.z);
    this.scannerRingMesh.visible = true;
    this.showToast(
      this.rawScanTargets.length > 0
        ? `Сканер: обнаружено объектов (${this.rawScanTargets.length})`
        : 'Сканер: редких объектов поблизости не найдено',
    );
    this.emitHud();
  }

  public triggerToolSingleUse(): void {
    if (this.isDead || this.activeDialogue || this.activeTool === 'photo' || this.activeTool === 'world') return;

    if (this.activeTool === 'scanner') {
      this.triggerScannerPulse();
      return;
    }

    if (this.activeTool === 'spyglass') {
      this.setSpyglassZoom(this.spyglassZoom >= 4.5 ? 1.4 : this.spyglassZoom + 1.2);
      return;
    }

    // Combat magic projectile cast in Walk mode when using Elements tool
    if (this.activeTool === 'elements' && this.mode === 'walk') {
      this.castCombatMagicSpell();
    }

    const activePos = this.mode === 'dragon' ? this.dragon.root.position : this.playerPos;
    const offSurface =
      isInsideSubterraneanZone(activePos.x, activePos.y, activePos.z) ||
      activePos.y - WATER_LEVEL >= 175;
    if (offSurface) return;

    this.updateAimRaycast();
    const hit = this.aimHitPoint;
    if (!hit) return;

    if (this.activeTool === 'nature') {
      this.chunks.plantDetailAt(hit.x, hit.z, this.natureKind, this.brushRadius);
      if (this.natureKind === 'grass' || this.natureKind === 'flower') {
        this.sound.playGrassRustle();
      } else {
        this.sound.playSculptBrush();
      }
      return;
    }

    if (this.activeTool === 'elements') {
      if (this.aimHitDist !== null && this.aimHitDist <= 42) {
        this.applyElementalStrikeAt(hit);
      }
      return;
    }

    if (this.activeTool === 'terraform' || this.activeTool === 'basin') {
      this.applyBrushAt(hit);
    }
  }

  private castCombatMagicSpell(): void {
    if (this.spellCooldown > 0) return;
    this.spellCooldown = 0.24;

    const empowered = this.mana >= 10;
    if (empowered) {
      this.mana = Math.max(0, this.mana - 10);
    }

    const levelBonus = 1 + (this.getHeroLevel() - 1) * 0.08;
    const baseDmg = (26 + this.heroUpgrades.arcana * 12) * levelBonus;
    const finalDmg = empowered ? baseDmg : baseDmg * 0.55;

    const inSub = isInsideSubterraneanZone(this.playerPos.x, this.playerPos.y, this.playerPos.z);
    if (!inSub) {
      this.updateAimRaycast();
    } else {
      this.aimHitPoint = null;
      this.aimHitDist = null;
    }

    this.camera.getWorldDirection(_castDir);
    _right.crossVectors(_castDir, _worldUp).normalize();
    _castOrigin.copy(this.playerPos).addScaledVector(_right, 0.28).addScaledVector(_castDir, 0.55);
    _castOrigin.y -= 0.28;

    if (!inSub && this.aimHitPoint && (this.aimHitDist === null || this.aimHitDist > 1.8)) {
      _castDir.subVectors(this.aimHitPoint, _castOrigin).normalize();
    } else {
      _probeVec.copy(this.camera.position).addScaledVector(_castDir, 55);
      _castDir.subVectors(_probeVec, _castOrigin).normalize();
    }

    const elem = empowered ? this.elementMode : 'arcane';
    this.heroine.fireProjectile(_castOrigin, _castDir, elem, finalDmg, 64);
    this.sound.playArcaneCast(elem);
  }

  public buyUpgrade(key: UpgradeKey): boolean {
    const level = this.upgrades[key];
    if (level >= 3) return false;
    const cost = 1 + level;
    if (this.runeCount < cost) {
      this.showToast(`Недостаточно рун: нужно ${cost}`);
      return false;
    }
    this.runeCount -= cost;
    this.upgrades = { ...this.upgrades, [key]: level + 1 };
    this.dragon.fireScale = 1 + this.upgrades.fire * 0.35;
    this.saveProgression();
    this.sound.playBeaconChord();

    const names: Record<UpgradeKey, string> = {
      wings: 'Крылья бури',
      fire: 'Огненное сердце',
      oxygen: 'Эфирный запас',
      fins: 'Покоритель глубин и высот',
    };
    this.showToast(`${names[key]} · Уровень ${level + 1}`);
    this.emitHud();
    return true;
  }

  public buyHeroUpgrade(key: HeroUpgradeKey): boolean {
    const level = this.heroUpgrades[key];
    if (level >= 3) return false;
    const cost = 1 + level;
    if (this.runeCount < cost) {
      this.showToast(`Недостаточно рун: нужно ${cost}`);
      return false;
    }
    this.runeCount -= cost;
    this.heroUpgrades = { ...this.heroUpgrades, [key]: level + 1 };
    if (key === 'vitality') this.health = Math.min(this.getMaxHealth(), this.health + 25);
    if (key === 'mana') this.mana = Math.min(this.getMaxMana(), this.mana + 30);
    if (key === 'aegis') this.shield = Math.min(this.getMaxShield(), this.shield + 30);
    this.saveProgression();
    this.sound.playBeaconChord();

    const names: Record<HeroUpgradeKey, string> = {
      arcana: 'Боевая аркана',
      aegis: 'Рунный эгис',
      mana: 'Источник маны',
      vitality: 'Закалка командира',
    };
    this.showToast(`${names[key]} · Уровень ${level + 1}`);
    this.emitHud();
    return true;
  }

  public teleportToBeacon(id: string): void {
    if (this.isDead) return;
    const target = this.discoveredBeacons.find((b) => b.id === id);
    if (!target) return;
    const surfaceY = Math.max(WATER_LEVEL + 0.5, terrainHeightAt(target.x, target.z));
    this.teleportToPosition(target.x, surfaceY, target.z, `Перемещение: ${target.name}`, false);
  }

  public teleportToCity(cityId: string): void {
    if (this.isDead) return;
    const city = WORLD_CITIES.find((c) => c.id === cityId);
    if (!city) return;
    const tx = city.tier === 'underground' ? city.x : city.entranceX;
    const ty = city.tier === 'underground' ? city.y : city.entranceY;
    const tz = city.tier === 'underground' ? city.z + 18 : city.entranceZ + 4;
    this.teleportToPosition(tx, ty, tz, `Город: ${city.name}`, city.tier === 'sky');
  }

  public teleportToDungeon(dungeonId: string): void {
    if (this.isDead) return;
    const dng = WORLD_DUNGEONS.find((d) => d.id === dungeonId);
    if (!dng) return;
    this.teleportToPosition(dng.entranceX, dng.entranceY, dng.entranceZ + 5.5, `Вход: ${dng.name}`, false);
  }

  private teleportToPosition(x: number, surfaceY: number, z: number, toast: string, preferDragon = false): void {
    this.sound.unlockAndInit();
    this.playerVelY = 0;
    this.isSwimming = false;
    this.currentSpaceSupport = null;
    this.onFloatingIsland = false;
    this.closeDialogue();

    if (preferDragon || this.mode === 'dragon') {
      if (isInsideSubterraneanZone(x, surfaceY, z)) {
        this.mode = 'walk';
        this.dragon.mode = 'idle';
        this.playerPos.set(x, surfaceY + EYE_HEIGHT + 0.15, z);
        this.onGround = true;
      } else {
        this.mode = 'dragon';
        this.dragon.mode = 'ridden';
        this.dragon.root.position.set(x, surfaceY + 12, z);
        this.playerPos.set(x, surfaceY + 14.6, z);
      }
    } else {
      this.playerPos.set(x, surfaceY + EYE_HEIGHT + 0.2, z);
      this.onGround = true;
    }
    this.chunks.forceRefreshAt(x, z);
    this.sound.playTeleportWhoosh();
    this.showToast(toast);
    this.emitHud();
  }

  public toggleDragonMount(): void {
    if (this.isDead) return;
    this.sound.unlockAndInit();
    if (isInsideSubterraneanZone(this.playerPos.x, this.playerPos.y, this.playerPos.z)) {
      this.showToast('Под землёй слишком тесно для полёта дракона');
      return;
    }
    if (this.mode === 'dragon') {
      this.dismountDragon();
    } else {
      const dist = this.playerPos.distanceTo(this.dragon.root.position);
      if (dist <= 12) {
        this.mountDragon();
      } else {
        this.summonDragon();
      }
    }
  }

  public summonDragon(): void {
    if (this.isDead || this.mode === 'dragon') return;
    if (isInsideSubterraneanZone(this.playerPos.x, this.playerPos.y, this.playerPos.z)) {
      this.showToast('Дракон ждёт вас на поверхности');
      return;
    }
    this.dragon.mode = 'flying_to_player';
    this.showToast('Дракон услышал зов и летит к вам');
  }

  public respawn(): void {
    this.health = this.getMaxHealth();
    this.mana = this.getMaxMana();
    this.shield = this.getMaxShield();
    this.shieldActive = true;
    this.oxygen = 100;
    this.damageFlash = 0;
    this.isDead = false;
    this.deathReason = null;
    this.mode = 'walk';
    this.isSwimming = false;
    this.currentSpaceSupport = null;
    this.onFloatingIsland = false;
    this.dragon.mode = 'idle';
    this.dragon.breathActive = false;
    this.dragon.speed = 0;
    this.mousePrimaryDown = false;
    this.keys.clear();
    this.combat.clearCityAggro();
    this.closeDialogue();

    const spawnY = terrainHeightAt(0, 4) + EYE_HEIGHT;
    this.playerPos.set(0, spawnY, 4);
    this.playerVelY = 0;
    this.onGround = true;
    this.walkYaw = 0;
    this.walkPitch = -0.08;

    const dragX = -8.5;
    const dragZ = -13.5;
    const dragY = terrainHeightAt(dragX, dragZ);
    this.dragon.root.position.set(dragX, dragY, dragZ);
    this.dragon.yaw = 2.15;
    this.dragon.pitch = 0;
    this.dragon.bank = 0;

    this.chunks.forceRefreshAt(0, 4);
    this.showToast('Вы возродились у древнего Святилища');
    this.emitHud();
  }

  private recordBeaconDiscovery(id: string, name: string, x: number, y: number, z: number): void {
    if (!this.discoveredBeacons.some((b) => b.id === id)) {
      this.discoveredBeacons.push({
        id,
        name,
        x,
        y,
        z,
        biomeLabel: BIOME_LABELS[dominantBiomeAt(x, z)],
      });
      this.saveDiscoveredBeacons();
    }
  }

  public async sendDialogueMessage(playerMessage: string): Promise<void> {
    const dlg = this.activeDialogue;
    const clean = playerMessage.trim();
    if (!dlg || !clean || dlg.loading) return;

    const updatedHistory = [...dlg.history, { speaker: 'Командир', text: clean }];
    this.activeDialogue = {
      ...dlg,
      history: updatedHistory,
      loading: true,
      voiceError: null,
    };
    this.emitHud();

    try {
      const reply = await this.voiceDialogue.requestNpcReply({
        npcName: dlg.npcName,
        npcRole: dlg.npcRole,
        npcArchetype: dlg.npcArchetype,
        cityName: dlg.cityName,
        cityTier: dlg.cityTier,
        cityAlerted: (this.combat.alertedCities.get(dlg.cityId) ?? 0) > 0,
        heroineLevel: this.getHeroLevel(),
        runeCount: this.runeCount,
        beaconsCount: this.activatedBeaconIds.size,
        playerMessage: clean,
        history: updatedHistory,
      });

      if (!this.activeDialogue || this.activeDialogue.npcId !== dlg.npcId) return;
      this.activeDialogue = {
        ...this.activeDialogue,
        history: [...updatedHistory, { speaker: dlg.npcName, text: reply.replyText }],
        choices: reply.choices.length > 0 ? reply.choices : this.activeDialogue.choices,
        mood: reply.mood || 'уверенный',
        loading: false,
      };
      this.emitHud();

      void this.voiceDialogue.speakText(reply.replyText, dlg.npcArchetype, (speaking, err) => {
        if (!this.activeDialogue || this.activeDialogue.npcId !== dlg.npcId) return;
        this.activeDialogue = {
          ...this.activeDialogue,
          speaking,
          voiceError: err ?? null,
        };
        this.emitHud();
      });
    } catch (err) {
      if (!this.activeDialogue || this.activeDialogue.npcId !== dlg.npcId) return;
      this.activeDialogue = {
        ...this.activeDialogue,
        loading: false,
        voiceError: err instanceof Error ? err.message : 'Не удалось связаться с Gemini API',
      };
      this.emitHud();
    }
  }

  public replayDialogueVoice(): void {
    const dlg = this.activeDialogue;
    if (!dlg) return;
    const lastNpcEntry = [...dlg.history].reverse().find((h) => h.speaker !== 'Командир');
    if (!lastNpcEntry) return;
    void this.voiceDialogue.speakText(lastNpcEntry.text, dlg.npcArchetype, (speaking, err) => {
      if (!this.activeDialogue || this.activeDialogue.npcId !== dlg.npcId) return;
      this.activeDialogue = {
        ...this.activeDialogue,
        speaking,
        voiceError: err ?? null,
      };
      this.emitHud();
    });
  }

  public closeDialogue(): void {
    if (!this.activeDialogue) return;
    this.voiceDialogue.stop();
    this.activeDialogue = null;
    this.emitHud();
  }

  private openNpcDialogue(npcId: string): void {
    const npc = this.cities.npcs.find((n) => n.spec.id === npcId);
    if (!npc) return;
    this.exitPointerLock();
    this.keys.clear();
    this.mousePrimaryDown = false;
    const city = WORLD_CITIES.find((c) => c.id === npc.cityId);
    const tier: CityTier | 'sanctuary' = city ? city.tier : 'sanctuary';

    this.activeDialogue = {
      npcId: npc.spec.id,
      npcName: npc.spec.name,
      npcRole: npc.spec.role,
      npcArchetype: npc.spec.archetype,
      cityId: npc.cityId,
      cityName: npc.cityName,
      cityTier: tier,
      history: [{ speaker: npc.spec.name, text: npc.spec.greeting }],
      choices: [
        'Какая сейчас обстановка в городе?',
        'Где найти древние руны и подземелья?',
        'Как защищены ворота и барьер города?',
      ],
      mood: 'приветливый',
      speaking: false,
      loading: false,
      voiceError: null,
    };
    this.emitHud();

    void this.voiceDialogue.speakText(npc.spec.greeting, npc.spec.archetype, (speaking, err) => {
      if (!this.activeDialogue || this.activeDialogue.npcId !== npc.spec.id) return;
      this.activeDialogue = {
        ...this.activeDialogue,
        speaking,
        voiceError: err ?? null,
      };
      this.emitHud();
    });
  }

  private handleInteractAction(): void {
    const refPos = this.mode === 'dragon' ? this.dragon.root.position : this.playerPos;

    if (this.mode === 'walk') {
      const portal = this.dungeons.getNearestPortal(this.playerPos.x, this.playerPos.y, this.playerPos.z);
      if (portal) {
        this.playerPos.set(portal.destX, portal.destY, portal.destZ);
        this.playerVelY = 0;
        this.onGround = true;
        this.sound.playTeleportWhoosh();
        this.chunks.forceRefreshAt(portal.destX, portal.destZ);
        this.showToast(
          portal.direction === 'enter'
            ? `Вход в лабиринт: ${portal.dungeonName}`
            : 'Возвращение на поверхность',
        );
        this.emitHud();
        return;
      }

      const lift = this.cities.getNearestLift(this.playerPos.x, this.playerPos.y, this.playerPos.z);
      if (lift) {
        this.playerPos.set(lift.destX, lift.destY, lift.destZ);
        this.playerVelY = 0;
        this.onGround = true;
        this.sound.playTeleportWhoosh();
        this.chunks.forceRefreshAt(lift.destX, lift.destZ);
        this.showToast(
          lift.direction === 'down'
            ? `Спуск в город: ${lift.cityName}`
            : 'Подъём на поверхность',
        );
        this.emitHud();
        return;
      }

      const npc = this.cities.getNearestNpc(this.playerPos.x, this.playerPos.y, this.playerPos.z);
      if (npc) {
        this.openNpcDialogue(npc.spec.id);
        return;
      }
    }

    const nearestBeacon = this.chunks.getNearestUnactivatedOrAnyBeacon(refPos.x, refPos.z);
    if (nearestBeacon && !nearestBeacon.activated) {
      const dist = Math.hypot(nearestBeacon.site.x - refPos.x, nearestBeacon.site.z - refPos.z);
      const dy = Math.abs(nearestBeacon.site.y + 4 - refPos.y);
      if (dist < 10.5 && dy < 14) {
        const lit = this.chunks.activateBeacon(nearestBeacon.site.id);
        if (lit) {
          this.saveBeacons();
          this.recordBeaconDiscovery(lit.id, lit.name, lit.x, lit.y, lit.z);
          this.sound.playBeaconChord();
          this.showToast(`Маяк открыт: ${lit.name} (быстрый перелёт — M)`);
          this.emitHud();
          return;
        }
      }
    }

    if (this.mode === 'dragon') {
      this.dismountDragon();
    } else {
      const distToDragon = this.playerPos.distanceTo(this.dragon.root.position);
      if (distToDragon <= 11.5) {
        this.mountDragon();
      }
    }
  }

  private mountDragon(): void {
    this.mode = 'dragon';
    this.isSwimming = false;
    this.dragon.mode = 'ridden';
    this.dragonCamYaw = this.dragon.yaw;
    this.dragonCamPitch = 0.14;
    this.dragon.speed = Math.max(this.dragon.speed, 18);

    const groundY = this.getSurfaceHeightAt(
      this.dragon.root.position.x,
      this.dragon.root.position.y,
      this.dragon.root.position.z,
      false,
    );
    if (this.dragon.root.position.y < groundY + 4 && this.dragon.root.position.y < 140) {
      this.dragon.root.position.y = groundY + 4.5;
    }
    this.sound.playWingFlap();
    this.showToast('Вы верхом на драконе · Space — в космос, C — снижение, Q — огонь');
    this.emitHud();
  }

  private dismountDragon(): void {
    this.mode = 'walk';
    this.dragon.mode = 'landing';
    this.dragon.breathActive = false;

    const dx = this.dragon.root.position.x;
    const dz = this.dragon.root.position.z;
    const dy = this.dragon.root.position.y;

    let sideX = dx + Math.cos(this.dragon.yaw) * 4.5;
    let sideZ = dz - Math.sin(this.dragon.yaw) * 4.5;

    let spaceSupport = this.spaceLayer.getSpaceSurfaceSupport(sideX, dy, sideZ);
    let cityFloor = this.cities.getWalkableFloorAt(sideX, dy, sideZ);
    let island = this.chunks.getFloatingIslandSurfaceAt(sideX, sideZ);
    const centerCityFloor = this.cities.getWalkableFloorAt(dx, dy, dz);
    if (cityFloor === null && centerCityFloor !== null) {
      sideX = dx;
      sideZ = dz;
      cityFloor = centerCityFloor;
      spaceSupport = this.spaceLayer.getSpaceSurfaceSupport(sideX, dy, sideZ);
      island = this.chunks.getFloatingIslandSurfaceAt(sideX, sideZ);
    }
    const sideTerrain = terrainHeightAt(sideX, sideZ);

    let startY = dy + 1.0;
    let grounded = false;

    if (spaceSupport) {
      _radialVec.set(sideX - spaceSupport.centerX, dy - spaceSupport.centerY, sideZ - spaceSupport.centerZ).normalize();
      startY = spaceSupport.centerY + _radialVec.y * (spaceSupport.radius + EYE_HEIGHT);
      grounded = true;
    } else if (cityFloor !== null && Math.abs(dy - cityFloor) < 16) {
      startY = cityFloor + EYE_HEIGHT;
      grounded = true;
    } else if (island && dy >= island.topY - 2 && dy <= island.topY + 12) {
      startY = island.topY + EYE_HEIGHT;
      grounded = true;
    } else if (dy <= sideTerrain + 8) {
      startY = Math.max(WATER_LEVEL - 0.3, sideTerrain) + EYE_HEIGHT;
      grounded = true;
    }

    this.playerPos.set(sideX, startY, sideZ);
    this.cities.resolveHorizontalCollision(this.playerPos, 0.45);
    this.dungeons.resolveHorizontalCollision(this.playerPos, 0.45);
    this.playerVelY = 0;
    this.onGround = grounded;
    this.walkYaw = this.dragonCamYaw + Math.PI;
    this.walkPitch = -0.08;
    this.emitHud();
  }

  private getSurfaceHeightAt(x: number, y: number, z: number, allowUnderwater: boolean): number {
    const dngFloor = this.dungeons.getWalkableFloorAt(x, y, z);
    if (dngFloor !== null) return dngFloor;
    const cityFloor = this.cities.getWalkableFloorAt(x, y, z);
    if (cityFloor !== null) return cityFloor;
    const island = this.chunks.getFloatingIslandSurfaceAt(x, z);
    if (island && y >= island.topY - 1.5) {
      return island.topY;
    }
    const raw = terrainHeightAt(x, z);
    return allowUnderwater ? raw : Math.max(WATER_LEVEL + 0.4, raw);
  }

  private showToast(msg: string): void {
    this.toastMessage = msg;
    this.toastTimer = 3.8;
  }

  private applyIncomingDamage(amount: number, reason: string, playThud = true): void {
    if (this.isDead || amount <= 0) return;
    this.outOfCombatTimer = 0;

    let remaining = amount;
    if (this.shieldActive && this.shield > 0) {
      const absorbed = Math.min(this.shield, remaining);
      this.shield -= absorbed;
      remaining -= absorbed;
      this.heroine.triggerShieldHit();
      this.sound.playShieldHit();
      if (this.shield <= 0.1) {
        this.shield = 0;
        this.showToast('Рунный щит пробит!');
      }
    }

    if (remaining > 0) {
      this.applyDamage(remaining, reason, playThud);
    }
  }

  private applyDamage(amount: number, reason: string, playThud = true): void {
    if (this.isDead || amount <= 0) return;
    this.health = Math.max(0, this.health - amount);
    this.damageFlash = Math.min(1, this.damageFlash + Math.max(0.32, amount / 35));

    if (playThud && this.hurtSoundTimer <= 0) {
      this.sound.playDamageHit();
      this.hurtSoundTimer = 0.55;
    }

    if (this.health <= 0) {
      this.isDead = true;
      this.deathReason = reason;
      this.mousePrimaryDown = false;
      this.dragon.breathActive = false;
      this.exitPointerLock();
      this.emitHud();
    }
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      const dt = Math.min(0.05, this.clock.getDelta());
      const elapsed = this.clock.elapsedTime;

      this.stepSimulation(dt, elapsed);

      if (this.postProcessing && this.graphicsQuality === 'cinema' && !this.isSoftwareGl) {
        try {
          const flightSpeedNorm =
            this.mode === 'dragon'
              ? THREE.MathUtils.clamp((this.dragon.speed - 28) / 30, 0, 1)
              : 0;
          this.postProcessing.updateUniforms(
            this.camera,
            this.skyWeather.currentSunDir,
            this.skyWeather.currentSunIntensity,
            this.skyWeather.currentSunsetFactor,
            flightSpeedNorm,
          );
          this.postProcessing.render();
        } catch {
          this.renderer.render(this.scene, this.camera);
        }
      } else {
        this.renderer.render(this.scene, this.camera);
      }

      if (this.pendingScreenshot) {
        this.pendingScreenshot = false;
        this.exportCanvasPng();
      }

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.afterDraw(tick);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl && !gl.isContextLost() && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed || gl.isContextLost()) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private stepSimulation(dt: number, elapsed: number): void {
    if (this.autoCycleTime) {
      this.timeOfDayHours = (this.timeOfDayHours + dt * 0.25) % 24;
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastMessage = null;
    }
    if (this.damageFlash > 0) this.damageFlash = Math.max(0, this.damageFlash - dt * 1.9);
    if (this.hurtSoundTimer > 0) this.hurtSoundTimer -= dt;
    if (this.spaceWarningTimer > 0) this.spaceWarningTimer -= dt;
    if (this.wardHintTimer > 0) this.wardHintTimer -= dt;
    if (this.brushCooldown > 0) this.brushCooldown -= dt;
    if (this.spellCooldown > 0) this.spellCooldown -= dt;
    if (this.breathScorchTimer > 0) this.breathScorchTimer -= dt;
    if (this.scanActiveSeconds > 0) this.scanActiveSeconds = Math.max(0, this.scanActiveSeconds - dt);

    // Mana & Runic Shield recharge
    if (!this.isDead) {
      this.outOfCombatTimer += dt;
      const maxMana = this.getMaxMana();
      const manaRegen = 9 + this.heroUpgrades.mana * 3.8;
      this.mana = Math.min(maxMana, this.mana + manaRegen * dt);

      const maxShield = this.getMaxShield();
      if (this.outOfCombatTimer > 3.2 && this.shield < maxShield) {
        this.shield = Math.min(maxShield, this.shield + (5.5 + this.heroUpgrades.aegis * 2.5) * dt);
      }
    }

    let walkMoving = false;
    let walkSprinting = false;
    if (!this.isDead && !this.activeDialogue) {
      if (this.activeTool === 'photo') {
        this.updatePhotoCameraFlight(dt);
        if (this.mode === 'walk') {
          this.updateDragonAutonomous(dt, elapsed);
        } else {
          this.dragon.breathActive = false;
          this.dragon.update(dt, elapsed, terrainHeightAt(this.dragon.root.position.x, this.dragon.root.position.z));
        }
      } else if (this.mode === 'walk') {
        const moveState = this.updateWalkPhysics(dt, elapsed);
        walkMoving = moveState.moving;
        walkSprinting = moveState.sprinting;
        this.updateDragonAutonomous(dt, elapsed);
      } else {
        this.updateDragonFlight(dt, elapsed);
      }
    } else {
      this.dragon.breathActive = false;
      this.dragon.update(dt, elapsed, terrainHeightAt(this.dragon.root.position.x, this.dragon.root.position.z));
    }

    const activePos = this.mode === 'dragon' ? this.dragon.root.position : this.playerPos;
    const inSubterranean = isInsideSubterraneanZone(activePos.x, activePos.y, activePos.z);
    const rawGround = terrainHeightAt(activePos.x, activePos.z);
    const waterInfo = inSubterranean
      ? { present: false, surfaceY: WATER_LEVEL, depth: 0 }
      : waterSurfaceAt(activePos.x, activePos.z, rawGround, elapsed, this.skyWeather.currentStormFactor);

    const onWalkDeck =
      this.cities.getWalkableFloorAt(activePos.x, activePos.y, activePos.z) !== null ||
      this.onFloatingIsland;

    const underwater =
      !inSubterranean &&
      !onWalkDeck &&
      waterInfo.present &&
      activePos.y < waterInfo.surfaceY - 0.14;

    if (underwater !== this.wasUnderwater) {
      this.sound.playSplash();
      this.wasUnderwater = underwater;
    }

    // Update Heroine 3D Model Transform & Animations
    this.heroine.updateProjectiles(dt);
    const maxS = Math.max(1, this.getMaxShield());
    if (this.mode === 'dragon') {
      this.dragon.root.updateMatrixWorld(true);
      this.dragon.saddleAnchor.getWorldPosition(_saddlePos);
      this.dragon.bodyPivot.getWorldQuaternion(_saddleQuat);
      this.heroine.root.position.copy(_saddlePos);
      this.heroine.root.quaternion.copy(_saddleQuat);
      this.heroine.setFirstPersonHidden(this.cameraView === 'first' && this.activeTool !== 'photo');
      this.heroine.updateAnimation(dt, elapsed, {
        mounted: true,
        moving: false,
        sprinting: false,
        swimming: false,
        onGround: false,
        shieldRatio: this.shield / maxS,
        shieldActive: this.shieldActive,
        aegisLevel: this.heroUpgrades.aegis,
      });
    } else {
      const groundOffset = this.isSwimming ? 1.26 : EYE_HEIGHT;
      this.heroine.root.position.set(this.playerPos.x, this.playerPos.y - groundOffset, this.playerPos.z);
      this.heroine.root.rotation.set(0, this.walkYaw + Math.PI, 0);
      this.heroine.setFirstPersonHidden(this.cameraView === 'first' && this.activeTool !== 'photo');
      this.heroine.updateAnimation(dt, elapsed, {
        mounted: false,
        moving: walkMoving,
        sprinting: walkSprinting,
        swimming: this.isSwimming,
        onGround: this.onGround,
        shieldRatio: this.shield / maxS,
        shieldActive: this.shieldActive,
        aegisLevel: this.heroUpgrades.aegis,
      });
    }

    // Sync Shrine Sentinels, Combat AI, Turrets, Barriers & Dungeon Traps
    this.combat.syncShrineSentinels(this.chunks.getActiveRunes(), this.isSoftwareGl);
    this.cities.update(elapsed, activePos);
    const dungeonRes = this.dungeons.update(dt, elapsed, activePos);
    const combatRes = this.combat.update(
      dt,
      elapsed,
      activePos,
      this.camera.position,
      this.heroine.projectiles,
      this.dragon.root.position,
      this.dragon.breathActive,
      this.dragon.yaw,
      this.dragon.fireScale,
      {
        resolveSolid: (pos, r) => {
          this.cities.resolveHorizontalCollision(pos, r);
          this.dungeons.resolveHorizontalCollision(pos, r);
        },
        isBlockedPoint: (x, y, z) =>
          this.dungeons.isPointBlocked(x, y, z) || this.cities.isPointBlocked(x, y, z),
      },
    );

    if (!this.isDead) {
      this.processCombatOutcome(combatRes, dungeonRes.trapDamage);
      this.updateSurvivalAndPickups(dt, elapsed, activePos, underwater, inSubterranean);
    }

    // Auto-activate beacon when flying directly through its light beam ring
    if (!this.isDead && this.mode === 'dragon') {
      const nearest = this.chunks.getNearestUnactivatedOrAnyBeacon(activePos.x, activePos.z);
      if (nearest && !nearest.activated) {
        const dXZ = Math.hypot(nearest.site.x - activePos.x, nearest.site.z - activePos.z);
        if (dXZ < 8.5 && activePos.y > nearest.site.y && activePos.y < nearest.site.y + 40) {
          const lit = this.chunks.activateBeacon(nearest.site.id);
          if (lit) {
            this.saveBeacons();
            this.recordBeaconDiscovery(lit.id, lit.name, lit.x, lit.y, lit.z);
            this.sound.playBeaconChord();
            this.showToast(`Маяк открыт в полёте: ${lit.name}`);
          }
        }
      }
    }

    this.skyWeather.update(
      dt,
      elapsed,
      this.timeOfDayHours,
      this.weather,
      this.camera.position,
      activePos,
      this.windMultiplier,
    );
    this.spaceLayer.update(activePos.x, activePos.y, activePos.z, elapsed, this.skyWeather.currentSunDir);
    this.wildlife.update(
      dt,
      elapsed,
      activePos,
      this.dragon.root.position,
      underwater,
      this.skyWeather.currentDayFactor,
    );

    const baseWeatherWind =
      this.weather === 'storm'
        ? 2.4
        : this.weather === 'rain'
          ? 1.85
          : this.weather === 'snow'
            ? 1.45
            : this.weather === 'fog'
              ? 0.65
              : 1.0;
    const windStrength = baseWeatherWind * this.windMultiplier;

    if (this.mode === 'walk') {
      _touchPos.set(this.playerPos.x, this.playerPos.y - 1.56, this.playerPos.z);
    } else {
      _touchPos.copy(this.dragon.root.position);
    }
    const touchRadius = this.mode === 'walk' ? 2.1 : 4.2;

    this.chunks.update(
      activePos.x,
      activePos.z,
      _touchPos,
      touchRadius,
      elapsed,
      windStrength,
      this.skyWeather.currentSunDir,
      this.skyWeather.currentHorizonColor,
      this.dragon.root.position,
      this.skyWeather.currentWetness,
      this.skyWeather.currentStormFactor,
      underwater,
      this.skyWeather.currentLightningFlash,
      inSubterranean,
    );

    this.updateCamera(dt, underwater, inSubterranean);
    this.updateToolsAndVfx(dt, elapsed);

    const nearWater =
      !inSubterranean &&
      waterInfo.present &&
      activePos.y < waterInfo.surfaceY + 10
        ? THREE.MathUtils.clamp(1 - (activePos.y - waterInfo.surfaceY) / 10, 0, 1)
        : 0;
    const speedMps = this.mode === 'dragon' ? this.dragon.speed : this.onGround ? 5 : 0;
    this.sound.updateAmbience(
      Math.max(0, activePos.y - WATER_LEVEL),
      speedMps,
      nearWater,
      this.weather,
      this.dragon.breathActive,
      this.skyWeather.currentSpaceFactor,
      underwater,
    );

    this.hudTimer += dt;
    if (this.hudTimer >= 0.085) {
      this.hudTimer = 0;
      this.emitHud();
    }
  }

  private processCombatOutcome(res: CombatFrameResult, trapDamage: number): void {
    if (res.provokedCityName) {
      this.showToast(`Тревога! Стража города «${res.provokedCityName}» атакует!`);
    }
    if (res.defeatedCount > 0) {
      this.sound.playEnemyDefeat();
    }
    if (res.xpGained > 0) {
      const prevLvl = this.getHeroLevel();
      this.heroXp += res.xpGained;
      const newLvl = this.getHeroLevel();
      this.saveProgression();
      if (newLvl > prevLvl) {
        this.sound.playBeaconChord();
        this.showToast(`Уровень героини повышен: Уровень ${newLvl}!`);
      }
    }
    for (const rid of res.unlockedRuneIds) {
      this.chunks.unlockRune(rid);
      this.sound.playCrystalPickup();
      this.showToast('Страж повержен — печать руны снята!');
    }
    for (const b of res.defeatedDungeonBosses) {
      this.dungeons.unlockDungeonRune(b.dungeonId);
      this.sound.playBeaconChord();
      this.showToast('Хранитель лабиринта повержен! Заберите руну!');
    }

    const totalDmg = res.playerDamageTaken + trapDamage;
    if (totalDmg > 0) {
      const src = trapDamage > 0 && res.playerDamageTaken <= 0 ? 'Рунная ловушка лабиринта' : res.damageSource ?? 'Вражеская атака';
      this.applyIncomingDamage(totalDmg, src, true);
    }
  }

  private updateCamera(dt: number, underwater: boolean, inSubterranean: boolean): void {
    if (this.activeTool === 'photo') {
      const lookDist = 12;
      _lookTarget.set(
        this.photoCamPos.x - Math.sin(this.photoYaw) * Math.cos(this.photoPitch) * lookDist,
        this.photoCamPos.y + Math.sin(this.photoPitch) * lookDist,
        this.photoCamPos.z - Math.cos(this.photoYaw) * Math.cos(this.photoPitch) * lookDist,
      );
      this.currentCamPos.lerp(this.photoCamPos, 1 - Math.exp(-16 * dt));
      this.currentLookAt.lerp(_lookTarget, 1 - Math.exp(-20 * dt));
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, this.photoFov, 8, dt);
    } else if (this.mode === 'walk') {
      const bobOffset = this.onGround && !this.isSwimming ? Math.sin(this.walkBobPhase) * 0.055 : 0;

      if (this.cameraView === 'first' || this.activeTool === 'spyglass') {
        _camDesired.set(this.playerPos.x, this.playerPos.y + bobOffset, this.playerPos.z);
        const lookDist = 12;
        _lookTarget.set(
          _camDesired.x - Math.sin(this.walkYaw) * Math.cos(this.walkPitch) * lookDist,
          _camDesired.y + Math.sin(this.walkPitch) * lookDist,
          _camDesired.z - Math.cos(this.walkYaw) * Math.cos(this.walkPitch) * lookDist,
        );
      } else {
        // 3rd-person shoulder chase camera showing the full 3D Commander Heroine
        _forward.set(-Math.sin(this.walkYaw), 0, -Math.cos(this.walkYaw));
        _right.crossVectors(_forward, _worldUp).normalize();

        const dng = this.dungeons.getDungeonAt(this.playerPos.x, this.playerPos.y, this.playerPos.z);
        const baseDist = dng ? 2.65 : 3.55;
        let safeDist = baseDist;

        // Simple 3-step wall pull-in so 3rd-person camera never clips behind city/dungeon walls
        for (let step = 1; step <= 3; step++) {
          const testD = (baseDist * step) / 3;
          _probeVec.set(
            this.playerPos.x + Math.sin(this.walkYaw) * Math.cos(this.walkPitch) * testD + _right.x * 0.42,
            this.playerPos.y + 0.35 - Math.sin(this.walkPitch) * testD * 0.65,
            this.playerPos.z + Math.cos(this.walkYaw) * Math.cos(this.walkPitch) * testD + _right.z * 0.42,
          );
          const beforeX = _probeVec.x;
          const beforeZ = _probeVec.z;
          this.dungeons.resolveHorizontalCollision(_probeVec, 0.38);
          this.cities.resolveHorizontalCollision(_probeVec, 0.38);
          if (Math.hypot(_probeVec.x - beforeX, _probeVec.z - beforeZ) > 0.05) {
            safeDist = Math.max(0.85, testD - 0.55);
            break;
          }
        }

        _camDesired.set(
          this.playerPos.x + Math.sin(this.walkYaw) * Math.cos(this.walkPitch) * safeDist + _right.x * 0.42,
          this.playerPos.y + 0.35 + bobOffset * 0.4 - Math.sin(this.walkPitch) * safeDist * 0.68,
          this.playerPos.z + Math.cos(this.walkYaw) * Math.cos(this.walkPitch) * safeDist + _right.z * 0.42,
        );

        const floorHere = this.getSurfaceHeightAt(_camDesired.x, _camDesired.y, _camDesired.z, true);
        if (_camDesired.y < floorHere + 0.55) _camDesired.y = floorHere + 0.55;
        if (dng && _camDesired.y > dng.mazeFloorY + 5.1) _camDesired.y = dng.mazeFloorY + 5.1;

        const lookDist = 14;
        _lookTarget.set(
          this.playerPos.x - Math.sin(this.walkYaw) * Math.cos(this.walkPitch) * lookDist + _right.x * 0.25,
          this.playerPos.y - 0.1 + Math.sin(this.walkPitch) * lookDist,
          this.playerPos.z - Math.cos(this.walkYaw) * Math.cos(this.walkPitch) * lookDist + _right.z * 0.25,
        );
      }

      this.currentCamPos.lerp(_camDesired, 1 - Math.exp(-18 * dt));
      this.currentLookAt.lerp(_lookTarget, 1 - Math.exp(-22 * dt));
      const baseFov = this.activeTool === 'spyglass' ? 68 / this.spyglassZoom : 68 - this.skyWeather.inCloudFactor * 3;
      this.camera.fov = THREE.MathUtils.damp(
        this.camera.fov,
        underwater && this.activeTool !== 'spyglass' ? 62 : baseFov,
        10,
        dt,
      );
    } else {
      if (this.cameraView === 'first' || this.activeTool === 'spyglass') {
        this.dragon.saddleAnchor.getWorldPosition(_saddlePos);
        _camDesired.set(_saddlePos.x, _saddlePos.y + 1.48, _saddlePos.z);
        const lookDist = 18;
        _lookTarget.set(
          _camDesired.x + Math.sin(this.dragonCamYaw) * Math.cos(this.dragonCamPitch) * lookDist,
          _camDesired.y - Math.sin(this.dragonCamPitch) * lookDist * 0.65,
          _camDesired.z + Math.cos(this.dragonCamYaw) * Math.cos(this.dragonCamPitch) * lookDist,
        );
        this.currentCamPos.lerp(_camDesired, 1 - Math.exp(-18 * dt));
        this.currentLookAt.lerp(_lookTarget, 1 - Math.exp(-20 * dt));
      } else {
        const camDist = 13.5 + (this.dragon.speed / 65) * 3.5;
        const camHeight = 4.2;
        _camDesired.set(
          this.dragon.root.position.x - Math.sin(this.dragonCamYaw) * Math.cos(this.dragonCamPitch) * camDist,
          this.dragon.root.position.y + camHeight + Math.sin(this.dragonCamPitch) * camDist * 0.75,
          this.dragon.root.position.z - Math.cos(this.dragonCamYaw) * Math.cos(this.dragonCamPitch) * camDist,
        );
        const camGround = terrainHeightAt(_camDesired.x, _camDesired.z);
        if (!underwater && !inSubterranean && _camDesired.y < camGround + 1.8) {
          _camDesired.y = camGround + 1.8;
        }

        _lookTarget.set(
          this.dragon.root.position.x + Math.sin(this.dragon.yaw) * 7,
          this.dragon.root.position.y + 2.3,
          this.dragon.root.position.z + Math.cos(this.dragon.yaw) * 7,
        );

        this.currentCamPos.lerp(_camDesired, 1 - Math.exp(-8.5 * dt));
        this.currentLookAt.lerp(_lookTarget, 1 - Math.exp(-11 * dt));
      }

      const flightFov = 68 + THREE.MathUtils.clamp((this.dragon.speed - 20) * 0.35, 0, 14);
      const targetFov = this.activeTool === 'spyglass' ? 68 / this.spyglassZoom : flightFov;
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 8, dt);
    }

    this.camera.updateProjectionMatrix();
    this.camera.position.copy(this.currentCamPos);
    this.camera.lookAt(this.currentLookAt);
  }

  private updateSurvivalAndPickups(
    dt: number,
    elapsed: number,
    activePos: THREE.Vector3,
    underwater: boolean,
    inSubterranean: boolean,
  ): void {
    const altitude = activePos.y - WATER_LEVEL;
    const oxySaveMult = 1 / (1 + this.upgrades.oxygen * 0.28);
    const swimOxySave = 1 / (1 + (this.upgrades.oxygen * 0.25 + this.upgrades.fins * 0.35));

    if (altitude >= 210) {
      const drainRate = (7.2 + Math.max(0, altitude - 250) * 0.065) * oxySaveMult;
      this.oxygen = Math.max(0, this.oxygen - drainRate * dt);
      if (this.oxygen <= 25 && this.oxygen > 0 && this.spaceWarningTimer <= 0) {
        this.showToast('Мало кислорода! Снизьтесь или найдите небесный кристалл');
        this.spaceWarningTimer = 4.2;
      }
      if (this.oxygen <= 0) {
        this.applyDamage(12 * dt, 'Нехватка кислорода в открытом космосе', true);
      }
    } else if (underwater) {
      const underwaterDrain = 6.2 * swimOxySave;
      this.oxygen = Math.max(0, this.oxygen - underwaterDrain * dt);
      if (this.oxygen <= 25 && this.oxygen > 0 && this.spaceWarningTimer <= 0) {
        this.showToast('Мало воздуха под водой! Всплывайте (Space)');
        this.spaceWarningTimer = 3.8;
      }
      if (this.oxygen <= 0) {
        this.applyDamage(14 * dt, 'Нехватка воздуха на глубине', true);
      }
    } else if (altitude < 175) {
      this.oxygen = Math.min(100, this.oxygen + 28 * dt);
    }

    if (this.spaceLayer.tryCollectOxygenCrystal(activePos.x, activePos.y, activePos.z, elapsed)) {
      this.oxygen = Math.min(100, this.oxygen + 48);
      this.sound.playCrystalPickup();
      this.showToast('Небесный кристалл: +48% кислорода');
    }

    if (this.chunks.tryCollectHealingCrystal(activePos.x, activePos.y, activePos.z, elapsed)) {
      this.health = Math.min(this.getMaxHealth(), this.health + 34);
      this.sound.playCrystalPickup();
      this.showToast('Кристалл жизни: +34 HP');
    }

    const surfRune = inSubterranean
      ? { status: 'none' as const, id: null }
      : this.chunks.tryCollectRune(activePos.x, activePos.y, activePos.z);
    const dngRune = this.dungeons.tryCollectDungeonRune(activePos.x, activePos.y, activePos.z);
    const collectedSpaceRune = this.spaceLayer.tryCollectSpaceRune(activePos.x, activePos.y, activePos.z);

    if (
      (surfRune.status === 'locked' || dngRune.status === 'locked') &&
      this.wardHintTimer <= 0
    ) {
      this.wardHintTimer = 3.2;
      this.showToast('Руна под защитой! Победите стража поблизости (ЛКМ / Q)');
    }

    if (surfRune.status === 'collected' || dngRune.status === 'collected' || collectedSpaceRune) {
      this.runeCount += 1;
      this.heroXp += 50;
      this.saveProgression();
      this.sound.playRunePickup();
      this.showToast(`Древняя руна силы! Рун: ${this.runeCount} (улучшения — U)`);
      this.emitHud();
    }

    // Sanctuary Aura Gentle Healing
    if (this.mode === 'walk' && Math.hypot(this.playerPos.x, this.playerPos.z) < 9.5 && this.health < this.getMaxHealth()) {
      this.health = Math.min(this.getMaxHealth(), this.health + 6.5 * dt);
    }

    // Volcanic Lava Hazard (only outside subterranean vaults)
    if (!inSubterranean) {
      const groundY = terrainHeightAt(activePos.x, activePos.z);
      if (isLavaAt(activePos.x, activePos.z, groundY)) {
        if (this.mode === 'walk' && this.playerPos.y <= groundY + 2.4) {
          this.applyIncomingDamage(24 * dt, 'Жар вулканической лавы', true);
          if (this.spaceWarningTimer <= 0) {
            this.showToast('Осторожно: раскалённая лава!');
            this.spaceWarningTimer = 2.4;
          }
        } else if (this.mode === 'dragon' && this.dragon.root.position.y <= WATER_LEVEL + 1.45) {
          this.applyIncomingDamage(10 * dt, 'Жар вулканической лавы', true);
        }
      }
    }
  }

  private updateWalkPhysics(dt: number, elapsed: number): { moving: boolean; sprinting: boolean } {
    const moveFwd =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const moveSide =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);

    _forward.set(-Math.sin(this.walkYaw), 0, -Math.cos(this.walkYaw));
    _right.crossVectors(_forward, _worldUp).normalize();

    _moveDir.set(0, 0, 0).addScaledVector(_forward, moveFwd).addScaledVector(_right, moveSide);
    const moving = _moveDir.lengthSq() > 0.001;
    if (moving) _moveDir.normalize();

    const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    const spaceSupport = this.spaceLayer.getSpaceSurfaceSupport(
      this.playerPos.x,
      this.playerPos.y,
      this.playerPos.z,
    );
    this.currentSpaceSupport = spaceSupport;

    if (spaceSupport) {
      this.isSwimming = false;
      this.onFloatingIsland = false;
      const moveSpeed = sprinting ? 14.5 : 8.5;
      const nextX = this.playerPos.x + _moveDir.x * moveSpeed * dt;
      const nextZ = this.playerPos.z + _moveDir.z * moveSpeed * dt;

      const dx = nextX - spaceSupport.centerX;
      const dz = nextZ - spaceSupport.centerZ;
      const horizR = Math.hypot(dx, dz);
      const maxWalkR = spaceSupport.radius * 0.94;
      if (horizR <= maxWalkR) {
        this.playerPos.x = nextX;
        this.playerPos.z = nextZ;
      } else if (horizR > 0.001) {
        this.playerPos.x = spaceSupport.centerX + (dx / horizR) * maxWalkR;
        this.playerPos.z = spaceSupport.centerZ + (dz / horizR) * maxWalkR;
      }

      const curDx = this.playerPos.x - spaceSupport.centerX;
      const curDz = this.playerPos.z - spaceSupport.centerZ;
      const curHorizSq = curDx * curDx + curDz * curDz;
      const sphereR = spaceSupport.radius + EYE_HEIGHT;
      const surfaceOffsetY = Math.sqrt(Math.max(0.25, sphereR * sphereR - curHorizSq));
      const targetMoonY =
        this.playerPos.y >= spaceSupport.centerY - 1.5
          ? spaceSupport.centerY + surfaceOffsetY
          : spaceSupport.centerY - surfaceOffsetY;

      if (this.keys.has('Space') && this.onGround) {
        this.playerVelY = 8.4;
        this.onGround = false;
      }

      this.playerVelY -= 21 * spaceSupport.gravity * this.gravityMultiplier * dt;
      this.playerPos.y += this.playerVelY * dt;

      if (this.playerPos.y <= targetMoonY && this.playerPos.y >= spaceSupport.centerY - 2) {
        this.playerPos.y = targetMoonY;
        this.playerVelY = 0;
        this.onGround = true;
      } else {
        this.onGround = false;
      }
      return { moving, sprinting };
    }

    const inSubterranean = isInsideSubterraneanZone(this.playerPos.x, this.playerPos.y, this.playerPos.z);
    const dngFloor = this.dungeons.getWalkableFloorAt(this.playerPos.x, this.playerPos.y, this.playerPos.z);
    const cityFloor = this.cities.getWalkableFloorAt(this.playerPos.x, this.playerPos.y, this.playerPos.z);
    const island = this.chunks.getFloatingIslandSurfaceAt(this.playerPos.x, this.playerPos.z);
    const onIslandNow = Boolean(island && this.playerPos.y >= island.topY - 0.5 && this.playerPos.y <= island.topY + 12);
    this.onFloatingIsland = onIslandNow;

    const curTerrain = terrainHeightAt(this.playerPos.x, this.playerPos.z);
    const waterInfo = inSubterranean
      ? { present: false, surfaceY: WATER_LEVEL, depth: 0 }
      : waterSurfaceAt(this.playerPos.x, this.playerPos.z, curTerrain, elapsed, this.skyWeather.currentStormFactor);

    const inSwimWater =
      !inSubterranean &&
      dngFloor === null &&
      cityFloor === null &&
      !onIslandNow &&
      waterInfo.present &&
      waterInfo.depth >= 0.9 &&
      this.playerPos.y <= waterInfo.surfaceY + 0.55;

    if (inSwimWater) {
      this.isSwimming = true;
      this.onGround = false;

      const finBoost = 1 + this.upgrades.fins * 0.26;
      const swimSpeed = (sprinting ? 12.2 : 7.4) * finBoost;
      _forward3D.set(
        -Math.sin(this.walkYaw) * Math.cos(this.walkPitch),
        Math.sin(this.walkPitch),
        -Math.cos(this.walkYaw) * Math.cos(this.walkPitch),
      );
      _moveDir.set(0, 0, 0).addScaledVector(_forward3D, moveFwd).addScaledVector(_right, moveSide);
      if (_moveDir.lengthSq() > 0.001) _moveDir.normalize();

      const vertInput =
        (this.keys.has('Space') ? 1 : 0) -
        (this.keys.has('KeyC') || this.keys.has('ControlLeft') ? 1 : 0);

      const nextX = this.playerPos.x + _moveDir.x * swimSpeed * dt;
      const nextZ = this.playerPos.z + _moveDir.z * swimSpeed * dt;
      const nextBed = terrainHeightAt(nextX, nextZ);

      if (this.playerPos.y + 1.0 > nextBed || this.playerPos.y > nextBed) {
        this.playerPos.x = nextX;
        this.playerPos.z = nextZ;
      }

      let targetVy = _moveDir.y * swimSpeed + vertInput * (7.2 * finBoost);
      if (vertInput === 0 && moveFwd === 0 && this.playerPos.y < waterInfo.surfaceY - 0.15) {
        targetVy += 0.65;
      }
      this.playerVelY = THREE.MathUtils.damp(this.playerVelY, targetVy, 6.5, dt);
      this.playerPos.y += this.playerVelY * dt;

      if (this.keys.has('Space') && this.playerPos.y >= waterInfo.surfaceY - 0.1) {
        this.playerPos.y = Math.max(this.playerPos.y, waterInfo.surfaceY + 0.35);
        this.playerVelY = 8.2;
        this.isSwimming = false;
      }

      const seabed = terrainHeightAt(this.playerPos.x, this.playerPos.z);
      if (this.playerPos.y < seabed + 1.15) {
        this.playerPos.y = seabed + 1.15;
        if (this.playerVelY < 0) this.playerVelY = 0;
      }
      if (this.playerPos.y > waterInfo.surfaceY + 0.1 && vertInput <= 0 && _moveDir.y <= 0.15) {
        this.playerPos.y = THREE.MathUtils.damp(this.playerPos.y, waterInfo.surfaceY + 0.05, 8, dt);
      }
      return { moving, sprinting };
    }

    this.isSwimming = false;

    const moveSpeed = sprinting ? 14.5 : 8.2;
    const nextX = this.playerPos.x + _moveDir.x * moveSpeed * dt;
    const nextZ = this.playerPos.z + _moveDir.z * moveSpeed * dt;

    const nextSurface = this.getSurfaceHeightAt(nextX, this.playerPos.y, nextZ, true);
    const eyeHeight = EYE_HEIGHT;

    const heightDiff = nextSurface + eyeHeight - this.playerPos.y;
    if (heightDiff < 1.25 || dngFloor !== null || cityFloor !== null) {
      this.playerPos.x = nextX;
      this.playerPos.z = nextZ;
    }

    // Solid Wall Collisions for Cities and Underground Mazes
    this.cities.resolveHorizontalCollision(this.playerPos, 0.45);
    this.dungeons.resolveHorizontalCollision(this.playerPos, 0.45);

    const updatedSurface = this.getSurfaceHeightAt(this.playerPos.x, this.playerPos.y, this.playerPos.z, true);
    const targetEyeY = updatedSurface + eyeHeight;

    if (this.keys.has('Space') && this.onGround) {
      this.playerVelY = 8.4;
      this.onGround = false;
    }

    this.playerVelY -= 21 * this.gravityMultiplier * dt;
    this.playerPos.y += this.playerVelY * dt;

    if (this.playerPos.y <= targetEyeY) {
      const checkTerrain = terrainHeightAt(this.playerPos.x, this.playerPos.z);
      const nextDngFloor = this.dungeons.getWalkableFloorAt(this.playerPos.x, this.playerPos.y, this.playerPos.z);
      const nextCityFloor = this.cities.getWalkableFloorAt(this.playerPos.x, this.playerPos.y, this.playerPos.z);
      const nextIsland = this.chunks.getFloatingIslandSurfaceAt(this.playerPos.x, this.playerPos.z);
      const onNextIsland = Boolean(
        nextIsland && this.playerPos.y >= nextIsland.topY - 0.5 && this.playerPos.y <= nextIsland.topY + 12,
      );
      const landedWater =
        !inSubterranean &&
        nextDngFloor === null &&
        nextCityFloor === null &&
        !onNextIsland &&
        waterSurfaceAt(this.playerPos.x, this.playerPos.z, checkTerrain, elapsed, this.skyWeather.currentStormFactor);

      if (landedWater && landedWater.present && landedWater.depth >= 0.9) {
        this.isSwimming = true;
        this.onGround = false;
        this.playerVelY *= 0.35;
      } else {
        if (!this.onGround && this.playerVelY < -15.5) {
          const fallDmg = Math.min(90, Math.round((Math.abs(this.playerVelY) - 15.5) * 4.5));
          this.applyIncomingDamage(fallDmg, 'Падение с большой высоты', true);
        }
        this.playerPos.y = targetEyeY;
        this.playerVelY = 0;
        this.onGround = true;
      }
    } else {
      this.onGround = false;
    }

    if (this.onGround && !inSubterranean && !onIslandNow && curTerrain > WATER_LEVEL - 0.35) {
      const distMoved = Math.hypot(
        this.playerPos.x - this.lastTramplePos.x,
        this.playerPos.z - this.lastTramplePos.y,
      );
      if (distMoved > 0.28 || moving) {
        const freshlyPressed = this.trampleTrail.stamp(
          this.playerPos.x,
          this.playerPos.z,
          1.05,
          1.0,
          _moveDir.x,
          _moveDir.z,
        );
        this.lastTramplePos.set(this.playerPos.x, this.playerPos.z);
        const biome = dominantBiomeAt(this.playerPos.x, this.playerPos.z);
        if (
          freshlyPressed &&
          curTerrain > WATER_LEVEL + 1.4 &&
          curTerrain < 31 &&
          biome !== 'volcanic' &&
          biome !== 'frost'
        ) {
          this.sound.playGrassRustle();
        }
      }
    }

    if (moving && this.onGround) {
      this.walkBobPhase += dt * (sprinting ? 13 : 8.5);
      const s = Math.sin(this.walkBobPhase);
      if (this.prevSinBob > -0.7 && s <= -0.7) {
        const inShallow = !inSubterranean && dngFloor === null && cityFloor === null && curTerrain < WATER_LEVEL + 0.15;
        this.sound.playFootstep(inShallow);
      }
      this.prevSinBob = s;
    } else {
      this.walkBobPhase = 0;
    }

    return { moving, sprinting };
  }

  private updateDragonAutonomous(dt: number, elapsed: number): void {
    const pos = this.dragon.root.position;
    const spaceSupport = this.spaceLayer.getSpaceSurfaceSupport(pos.x, pos.y, pos.z);
    const groundY = spaceSupport
      ? spaceSupport.centerY + spaceSupport.radius
      : this.getSurfaceHeightAt(pos.x, pos.y, pos.z, false);

    if (this.dragon.mode === 'flying_to_player') {
      const landX = this.playerPos.x - Math.sin(this.walkYaw) * 7.5;
      const landZ = this.playerPos.z - Math.cos(this.walkYaw) * 7.5;
      const landY =
        this.playerPos.y > 140
          ? this.playerPos.y - 1.0
          : this.getSurfaceHeightAt(landX, this.playerPos.y, landZ, false);

      const dx = landX - pos.x;
      const dz = landZ - pos.z;
      const horizDist = Math.hypot(dx, dz);

      const targetYaw = Math.atan2(dx, dz);
      this.dragon.yaw = this.dampAngle(this.dragon.yaw, targetYaw, 3.5, dt);

      const desiredAlt = horizDist > 12 && this.playerPos.y < 140 ? landY + 12 : landY;
      const dy = desiredAlt - pos.y;
      const speed = horizDist > 10 ? 32 : Math.max(6, horizDist * 1.8);

      if (horizDist > 1.5 || Math.abs(dy) > 0.8) {
        const dir = _moveDir.set(dx, dy, dz).normalize();
        pos.addScaledVector(dir, speed * dt);
        this.dragon.flapStrength = 0.85;
        this.dragon.pitch = THREE.MathUtils.damp(this.dragon.pitch, -dy * 0.04, 4, dt);
        this.dragon.bank = THREE.MathUtils.damp(this.dragon.bank, 0, 4, dt);
      } else {
        pos.y = landY;
        this.dragon.mode = 'idle';
        this.dragon.flapStrength = 0;
        this.dragon.pitch = 0;
        this.dragon.bank = 0;
        this.trampleTrail.stamp(pos.x, pos.z, 3.1, 1.0, Math.sin(this.dragon.yaw), Math.cos(this.dragon.yaw));
      }
    } else if (this.dragon.mode === 'landing') {
      if (pos.y > 140 && !spaceSupport) {
        this.dragon.mode = 'idle';
        this.dragon.flapStrength = 0.45;
      } else if (pos.y > groundY + 0.25) {
        pos.y = THREE.MathUtils.damp(pos.y, groundY, 2.8, dt);
        this.dragon.flapStrength = 0.45;
        this.dragon.pitch = THREE.MathUtils.damp(this.dragon.pitch, 0.12, 4, dt);
        this.dragon.bank = THREE.MathUtils.damp(this.dragon.bank, 0, 4, dt);
      } else {
        pos.y = groundY;
        this.dragon.mode = 'idle';
        this.dragon.flapStrength = 0;
        this.dragon.pitch = 0;
        this.dragon.bank = 0;
        this.trampleTrail.stamp(pos.x, pos.z, 3.1, 1.0, Math.sin(this.dragon.yaw), Math.cos(this.dragon.yaw));
      }
    } else {
      if (pos.y < 140 || spaceSupport) {
        pos.y = THREE.MathUtils.damp(pos.y, groundY, 6, dt);
      }
      this.dragon.flapStrength = 0;
      this.dragon.pitch = THREE.MathUtils.damp(this.dragon.pitch, 0, 5, dt);
      this.dragon.bank = THREE.MathUtils.damp(this.dragon.bank, 0, 5, dt);
    }

    this.dragon.update(dt, elapsed, groundY);
  }

  private updateDragonFlight(dt: number, elapsed: number): void {
    const pos = this.dragon.root.position;
    const thrustInput =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const turnInput =
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) -
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0);
    const climbInput =
      (this.keys.has('Space') ? 1 : 0) -
      (this.keys.has('KeyC') || this.keys.has('ControlLeft') ? 1 : 0);
    const boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    if (turnInput !== 0) {
      this.dragonCamYaw += turnInput * 1.45 * dt;
    }

    const prevYaw = this.dragon.yaw;
    this.dragon.yaw = this.dampAngle(this.dragon.yaw, this.dragonCamYaw, 4.2, dt);
    const yawRate = this.angleDiff(prevYaw, this.dragon.yaw) / Math.max(0.001, dt);

    const targetBank = THREE.MathUtils.clamp(-yawRate * 0.42, -0.72, 0.72);
    this.dragon.bank = THREE.MathUtils.damp(this.dragon.bank, targetBank, 5.5, dt);

    const targetPitch = THREE.MathUtils.clamp(-this.dragonCamPitch * 0.85 - climbInput * 0.35, -0.75, 0.75);
    this.dragon.pitch = THREE.MathUtils.damp(this.dragon.pitch, targetPitch, 5.0, dt);

    const wingMult = 1 + this.upgrades.wings * 0.18;
    const diveBonus = this.dragon.pitch > 0.16 ? this.dragon.pitch * 18 * wingMult : 0;

    let targetSpeed = 24 * wingMult;
    if (thrustInput > 0) targetSpeed = (boost ? 66 : 42) * wingMult;
    else if (thrustInput < 0) targetSpeed = 8;
    else if (boost) targetSpeed = 54 * wingMult;
    targetSpeed += diveBonus;

    this.dragon.speed = THREE.MathUtils.damp(this.dragon.speed, targetSpeed, 2.8, dt);

    const cosPitch = Math.cos(this.dragon.pitch);
    _forward.set(
      Math.sin(this.dragon.yaw) * cosPitch,
      -Math.sin(this.dragon.pitch),
      Math.cos(this.dragon.yaw) * cosPitch,
    );

    this.dragon.velocity.copy(_forward).multiplyScalar(this.dragon.speed);
    this.dragon.velocity.y += climbInput * 22 * wingMult;

    pos.addScaledVector(this.dragon.velocity, dt);
    if (pos.y > 385) pos.y = 385;

    const spaceSupport = this.spaceLayer.getSpaceSurfaceSupport(pos.x, pos.y, pos.z);
    if (spaceSupport) {
      _radialVec.set(pos.x - spaceSupport.centerX, pos.y - spaceSupport.centerY, pos.z - spaceSupport.centerZ);
      const dist = _radialVec.length();
      const minOrbitR = spaceSupport.radius + 1.8;
      if (dist < minOrbitR) {
        if (dist > 0.001) _radialVec.divideScalar(dist);
        else _radialVec.set(0, 1, 0);
        pos.set(
          spaceSupport.centerX + _radialVec.x * minOrbitR,
          spaceSupport.centerY + _radialVec.y * minOrbitR,
          spaceSupport.centerZ + _radialVec.z * minOrbitR,
        );
      }
    }

    const rawGroundY = terrainHeightAt(pos.x, pos.z);
    const cityFloor = this.cities.getWalkableFloorAt(pos.x, pos.y, pos.z);
    const island = this.chunks.getFloatingIslandSurfaceAt(pos.x, pos.z);
    const minSurface =
      cityFloor !== null && pos.y >= cityFloor - 1.5
        ? cityFloor + 1.6
        : island && pos.y >= island.topY - 1.5
          ? island.topY + 1.4
          : Math.max(WATER_LEVEL + 0.9, rawGroundY + 1.6);

    if (pos.y < minSurface) {
      pos.y = minSurface;
      if (this.dragon.pitch > 0) {
        this.dragon.pitch = THREE.MathUtils.damp(this.dragon.pitch, 0, 8, dt);
      }
    }

    if (!island && pos.y - rawGroundY < 3.8 && rawGroundY > WATER_LEVEL) {
      this.trampleTrail.stamp(pos.x, pos.z, 2.5, 0.75, _forward.x, _forward.z);
    }

    const climbing = climbInput > 0 || this.dragon.velocity.y > 2.5 || this.dragon.speed < 18;
    const targetFlap = climbing ? 0.95 : boost ? 0.65 : 0.32;
    this.dragon.flapStrength = THREE.MathUtils.damp(this.dragon.flapStrength, targetFlap, 3.5, dt);

    this.dragon.breathElement = this.elementMode;
    this.dragon.breathActive =
      this.keys.has('KeyQ') ||
      (this.mousePrimaryDown && this.activeTool === 'elements');

    if (this.dragon.breathActive && this.breathScorchTimer <= 0) {
      this.breathScorchTimer = 0.09;
      const sx = pos.x + Math.sin(this.dragon.yaw) * 16;
      const sz = pos.z + Math.cos(this.dragon.yaw) * 16;
      const sy = terrainHeightAt(sx, sz);
      if (pos.y - sy < 24 && sy > WATER_LEVEL - 0.5) {
        const effKind = this.elementMode === 'frost' ? 'frost' : 'scorch';
        this.surfaceEffects.stampEffect(sx, sz, 4.5 + this.upgrades.fire * 1.4, effKind, 0.9);
      }
    }

    this.playerPos.copy(pos);
    this.playerPos.y += 2.6;

    this.dragon.update(dt, elapsed, rawGroundY);
  }

  private updatePhotoCameraFlight(dt: number): void {
    const moveFwd =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const moveSide =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const vert =
      (this.keys.has('Space') ? 1 : 0) -
      (this.keys.has('KeyC') || this.keys.has('ControlLeft') ? 1 : 0);
    const fast = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    _forward3D.set(
      -Math.sin(this.photoYaw) * Math.cos(this.photoPitch),
      Math.sin(this.photoPitch),
      -Math.cos(this.photoYaw) * Math.cos(this.photoPitch),
    );
    _right.crossVectors(_forward3D, _worldUp).normalize();
    _moveDir
      .set(0, 0, 0)
      .addScaledVector(_forward3D, moveFwd)
      .addScaledVector(_right, moveSide)
      .addScaledVector(_worldUp, vert);
    if (_moveDir.lengthSq() > 0.001) {
      _moveDir.normalize();
      this.photoCamPos.addScaledVector(_moveDir, (fast ? 34 : 15) * dt);
    }

    const anchor = this.mode === 'dragon' ? this.dragon.root.position : this.playerPos;
    const dist = this.photoCamPos.distanceTo(anchor);
    if (dist > 140) {
      _radialVec.subVectors(this.photoCamPos, anchor).normalize().multiplyScalar(140);
      this.photoCamPos.copy(anchor).add(_radialVec);
    }
    if (!isInsideSubterraneanZone(this.photoCamPos.x, this.photoCamPos.y, this.photoCamPos.z)) {
      const ground = terrainHeightAt(this.photoCamPos.x, this.photoCamPos.z);
      if (this.photoCamPos.y < ground + 1.0) {
        this.photoCamPos.y = ground + 1.0;
      }
    }
  }

  private updateAimRaycast(): void {
    const maxRange = this.activeTool === 'spyglass' ? 680 : 120;
    this.raycaster.setFromCamera(this.aimCenter, this.camera);
    this.raycaster.far = maxRange;
    const hits = this.raycaster.intersectObjects(this.chunks.getRaycastMeshes(), false);
    if (hits.length > 0) {
      this.aimHitPoint = hits[0].point.clone();
      this.aimHitDist = hits[0].distance;
    } else {
      this.aimHitPoint = null;
      this.aimHitDist = null;
    }
  }

  private applyBrushAt(hit: THREE.Vector3): void {
    if (this.activeTool === 'terraform') {
      const delta = this.terraformMode === 'raise' ? 1.55 : -1.55;
      this.chunks.sculptTerrainAt(hit.x, hit.z, this.brushRadius, delta, false);
      this.sound.playSculptBrush();
    } else if (this.activeTool === 'basin') {
      if (this.basinMode === 'water') {
        const rimHeight = terrainHeightAt(hit.x, hit.z);
        this.chunks.sculptTerrainAt(hit.x, hit.z, this.brushRadius, -2.2, false);
        registerSculptedWaterBasin(hit.x, hit.z, this.brushRadius, rimHeight);
        this.sound.playSculptBrush();
      } else {
        this.chunks.sculptTerrainAt(hit.x, hit.z, this.brushRadius, -1.65, true);
        this.surfaceEffects.stampEffect(hit.x, hit.z, this.brushRadius * 0.85, 'magma', 1.0);
        this.sound.playSculptBrush();
      }
    }
  }

  private applyElementalStrikeAt(hit: THREE.Vector3): void {
    const rad = Math.max(4, this.brushRadius);
    const dmg = 34 + this.heroUpgrades.arcana * 12;
    const aoeRes: CombatFrameResult = {
      playerDamageTaken: 0,
      damageSource: null,
      xpGained: 0,
      unlockedRuneIds: [],
      defeatedDungeonBosses: [],
      defeatedCount: 0,
      provokedCityName: null,
    };
    this.combat.applyElementalAoe(hit, rad * 0.72, dmg, aoeRes);
    this.processCombatOutcome(aoeRes, 0);

    if (this.elementMode === 'fire') {
      this.surfaceEffects.stampEffect(hit.x, hit.z, rad, 'scorch', 1.0);
      this.fxRingMesh.position.set(hit.x, hit.y + 0.25, hit.z);
      this.fxRingMat.color.setHex(0xff7722);
      this.fxRingMaxScale = rad * 1.25;
      this.fxRingTimer = 0.55;
      this.fxRingMesh.visible = true;
      this.sound.playDamageHit();
    } else if (this.elementMode === 'lightning') {
      this.surfaceEffects.stampEffect(hit.x, hit.z, rad * 0.9, 'scorch', 0.95);
      const segs = this.strikeBoltPositions.length / 3;
      let cx = hit.x;
      let cz = hit.z;
      const topY = hit.y + 85;
      for (let i = 0; i < segs; i++) {
        const t = i / (segs - 1);
        const y = THREE.MathUtils.lerp(topY, hit.y, t);
        if (i > 0 && i < segs - 1) {
          cx = hit.x + (Math.random() - 0.5) * 9.5;
          cz = hit.z + (Math.random() - 0.5) * 9.5;
        } else {
          cx = hit.x;
          cz = hit.z;
        }
        this.strikeBoltPositions[i * 3] = cx;
        this.strikeBoltPositions[i * 3 + 1] = y;
        this.strikeBoltPositions[i * 3 + 2] = cz;
      }
      this.strikeBoltLine.geometry.attributes.position.needsUpdate = true;
      this.strikeBoltLine.visible = true;
      this.strikeBoltTimer = 0.42;
      this.skyWeather.currentLightningFlash = 0.92;
      this.fxRingMesh.position.set(hit.x, hit.y + 0.28, hit.z);
      this.fxRingMat.color.setHex(0x7dd3fc);
      this.fxRingMaxScale = rad * 1.45;
      this.fxRingTimer = 0.65;
      this.fxRingMesh.visible = true;
      this.sound.playThunder(0.95);
    } else {
      this.surfaceEffects.stampEffect(hit.x, hit.z, rad * 1.15, 'frost', 1.0);
      this.fxRingMesh.position.set(hit.x, hit.y + 0.25, hit.z);
      this.fxRingMat.color.setHex(0x67e8f9);
      this.fxRingMaxScale = rad * 1.35;
      this.fxRingTimer = 0.72;
      this.fxRingMesh.visible = true;
      this.sound.playFrostNova();
    }
  }

  private updateToolsAndVfx(dt: number, elapsed: number): void {
    const activePos = this.mode === 'dragon' ? this.dragon.root.position : this.playerPos;
    const hideSurfaceReticle =
      isInsideSubterraneanZone(activePos.x, activePos.y, activePos.z) ||
      activePos.y - WATER_LEVEL >= 175;
    const showReticle =
      !this.isDead &&
      !this.activeDialogue &&
      !hideSurfaceReticle &&
      (this.activeTool === 'terraform' ||
        this.activeTool === 'nature' ||
        this.activeTool === 'basin' ||
        this.activeTool === 'elements');

    if (showReticle || this.activeTool === 'spyglass') {
      this.updateAimRaycast();
    } else {
      this.aimHitPoint = null;
      this.aimHitDist = null;
    }

    if (this.activeTool === 'spyglass') {
      if (this.aimHitPoint && this.aimHitDist !== null) {
        const biome = dominantBiomeAt(this.aimHitPoint.x, this.aimHitPoint.z);
        this.spyglassReadout = {
          distance: Math.round(this.aimHitDist),
          targetAlt: Math.round(this.aimHitPoint.y - WATER_LEVEL),
          biomeLabel: BIOME_LABELS[biome],
          zoom: this.spyglassZoom,
        };
      } else {
        this.spyglassReadout = {
          distance: null,
          targetAlt: null,
          biomeLabel: null,
          zoom: this.spyglassZoom,
        };
      }
    }

    if (showReticle && this.aimHitPoint) {
      this.reticleMesh.visible = true;
      this.reticleMesh.position.set(this.aimHitPoint.x, this.aimHitPoint.y + 0.2, this.aimHitPoint.z);
      const pulse = 1 + Math.sin(elapsed * 4.5) * 0.03;
      this.reticleMesh.scale.setScalar(this.brushRadius * pulse);
      const colorHex =
        this.activeTool === 'terraform'
          ? this.terraformMode === 'raise'
            ? 0xe0a952
            : 0xf87171
          : this.activeTool === 'nature'
            ? 0x4ade80
            : this.activeTool === 'basin'
              ? this.basinMode === 'water'
                ? 0x38bdf8
                : 0xf97316
              : this.elementMode === 'fire'
                ? 0xfb923c
                : this.elementMode === 'lightning'
                  ? 0x7dd3fc
                  : 0x67e8f9;
      this.reticleMat.color.setHex(colorHex);

      if (
        this.mousePrimaryDown &&
        this.pointerLocked &&
        this.brushCooldown <= 0 &&
        (this.activeTool === 'terraform' || this.activeTool === 'basin')
      ) {
        this.brushCooldown = 0.12;
        this.applyBrushAt(this.aimHitPoint);
      }
    } else {
      this.reticleMesh.visible = false;
    }

    if (this.strikeBoltTimer > 0) {
      this.strikeBoltTimer -= dt;
      this.strikeBoltMat.opacity = Math.max(0, this.strikeBoltTimer / 0.42);
      if (this.strikeBoltTimer <= 0) this.strikeBoltLine.visible = false;
    }

    if (this.fxRingTimer > 0) {
      this.fxRingTimer -= dt;
      const p = 1 - Math.max(0, this.fxRingTimer) / 0.72;
      this.fxRingMesh.scale.setScalar(1.5 + p * this.fxRingMaxScale);
      this.fxRingMat.opacity = (1 - p) * 0.85;
      if (this.fxRingTimer <= 0) this.fxRingMesh.visible = false;
    }

    if (this.scannerWaveTimer > 0) {
      this.scannerWaveTimer -= dt;
      const p = 1 - Math.max(0, this.scannerWaveTimer) / 1.4;
      this.scannerRingMesh.scale.setScalar(4 + p * 185);
      this.scannerRingMat.opacity = (1 - p) * 0.72;
      if (this.scannerWaveTimer <= 0) this.scannerRingMesh.visible = false;
    }
  }

  private exportCanvasPng(): void {
    try {
      const dataUrl = this.renderer.domElement.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `eldoria-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      this.showToast('Снимок экрана сохранён в PNG');
    } catch {
      this.showToast('Не удалось экспортировать PNG');
    }
  }

  private angleDiff(a: number, b: number): number {
    let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return diff;
  }

  private dampAngle(current: number, target: number, lambda: number, dt: number): number {
    const diff = this.angleDiff(current, target);
    return current + diff * (1 - Math.exp(-lambda * dt));
  }

  private emitHud(): void {
    const refPos = this.mode === 'dragon' ? this.dragon.root.position : this.playerPos;

    let lookForwardX: number;
    let lookForwardZ: number;
    if (this.mode === 'walk') {
      lookForwardX = -Math.sin(this.walkYaw);
      lookForwardZ = -Math.cos(this.walkYaw);
    } else {
      lookForwardX = Math.sin(this.dragonCamYaw);
      lookForwardZ = Math.cos(this.dragonCamYaw);
    }
    const headingRad = Math.atan2(lookForwardX, -lookForwardZ);
    const headingDeg = ((THREE.MathUtils.radToDeg(headingRad) % 360) + 360) % 360;

    const nearby = getNearbyBeacons(refPos.x, refPos.z, 1);
    const compassMarkers: CompassMarker[] = nearby.map((b) => {
      const dx = b.x - refPos.x;
      const dz = b.z - refPos.z;
      const dist = Math.round(Math.hypot(dx, dz));
      const bearingRad = Math.atan2(dx, -dz);
      const bearingDeg = ((THREE.MathUtils.radToDeg(bearingRad) % 360) + 360) % 360;
      let rel = bearingDeg - headingDeg;
      if (rel > 180) rel -= 360;
      if (rel < -180) rel += 360;
      return {
        id: b.id,
        name: b.name,
        angleDeg: rel,
        distance: dist,
        activated: this.activatedBeaconIds.has(b.id),
      };
    });

    let interactionPrompt: string | null = null;
    if (this.mode === 'walk' && !this.activeDialogue) {
      const portal = this.dungeons.getNearestPortal(this.playerPos.x, this.playerPos.y, this.playerPos.z);
      if (portal) {
        interactionPrompt =
          portal.direction === 'enter'
            ? `Нажмите E, чтобы войти в «${portal.dungeonName}»`
            : 'Нажмите E, чтобы вернуться на поверхность';
      }
      if (!interactionPrompt) {
        const lift = this.cities.getNearestLift(this.playerPos.x, this.playerPos.y, this.playerPos.z);
        if (lift) {
          interactionPrompt =
            lift.direction === 'down'
              ? `Нажмите E, чтобы спуститься в «${lift.cityName}»`
              : 'Нажмите E, чтобы подняться на поверхность';
        }
      }
      if (!interactionPrompt) {
        const npc = this.cities.getNearestNpc(this.playerPos.x, this.playerPos.y, this.playerPos.z);
        if (npc) {
          interactionPrompt = `Нажмите E, чтобы поговорить: ${npc.spec.name} (${npc.spec.role})`;
        }
      }
    }

    if (!interactionPrompt) {
      const nearestBeacon = this.chunks.getNearestUnactivatedOrAnyBeacon(refPos.x, refPos.z);
      if (nearestBeacon && !nearestBeacon.activated) {
        const d = Math.hypot(nearestBeacon.site.x - refPos.x, nearestBeacon.site.z - refPos.z);
        const dy = Math.abs(nearestBeacon.site.y + 4 - refPos.y);
        if (d < 10.5 && dy < 14) {
          interactionPrompt = `Нажмите E, чтобы зажечь маяк «${nearestBeacon.site.name}»`;
        }
      }
    }

    if (!interactionPrompt && this.mode === 'walk') {
      const distDragon = this.playerPos.distanceTo(this.dragon.root.position);
      if (distDragon <= 11.5) {
        interactionPrompt = 'Нажмите E, чтобы оседлать дракона';
      }
    }

    const speedKmh =
      this.mode === 'dragon'
        ? Math.round(this.dragon.speed * 3.2)
        : this.keys.has('KeyW') || this.keys.has('KeyS') || this.keys.has('KeyA') || this.keys.has('KeyD')
          ? this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')
            ? 24
            : 12
          : 0;

    const altitude = Math.round(refPos.y - WATER_LEVEL);
    const inSpace = altitude >= 175;
    const inSubterranean = isInsideSubterraneanZone(refPos.x, refPos.y, refPos.z);
    const rawGround = terrainHeightAt(refPos.x, refPos.z);
    const waterInfo = inSubterranean
      ? { present: false, surfaceY: WATER_LEVEL, depth: 0 }
      : waterSurfaceAt(refPos.x, refPos.z, rawGround, this.clock.elapsedTime, this.skyWeather.currentStormFactor);

    const onDeck =
      this.cities.getWalkableFloorAt(refPos.x, refPos.y, refPos.z) !== null || this.onFloatingIsland;

    const underwater = !inSubterranean && !onDeck && waterInfo.present && refPos.y < waterInfo.surfaceY - 0.14;

    const currentCity = this.cities.getCityAt(refPos.x, refPos.y, refPos.z);
    const currentDungeon = this.dungeons.getDungeonAt(refPos.x, refPos.y, refPos.z);

    const spaceSupport = this.currentSpaceSupport ?? this.spaceLayer.getSpaceSurfaceSupport(refPos.x, refPos.y, refPos.z);
    const effectiveGravity = spaceSupport
      ? spaceSupport.gravity * this.gravityMultiplier
      : altitude >= 210
        ? 0
        : this.gravityMultiplier;
    const gravityLabel =
      altitude >= 210 && !spaceSupport ? 'Невесомость' : `${effectiveGravity.toFixed(2)}g`;

    const biomeLabel = currentDungeon
      ? currentDungeon.name
      : currentCity
        ? currentCity.name
        : spaceSupport
          ? spaceSupport.name
          : altitude >= 210
            ? 'Открытый космос'
            : altitude >= 170
              ? 'Верхняя атмосфера'
              : underwater
                ? 'Подводные рифы'
                : this.onFloatingIsland
                  ? 'Небесные острова'
                  : BIOME_LABELS[dominantBiomeAt(refPos.x, refPos.z)];

    const scanResults: ScannerPingItem[] =
      this.scanActiveSeconds > 0
        ? this.rawScanTargets
            .map((t) => {
              const dx = t.x - refPos.x;
              const dz = t.z - refPos.z;
              const dist = Math.round(Math.hypot(dx, t.y - refPos.y, dz));
              const bearingRad = Math.atan2(dx, -dz);
              const bearingDeg = ((THREE.MathUtils.radToDeg(bearingRad) % 360) + 360) % 360;
              let rel = bearingDeg - headingDeg;
              if (rel > 180) rel -= 360;
              if (rel < -180) rel += 360;
              return {
                id: t.id,
                kind: t.kind,
                label: t.label,
                distance: dist,
                relAngleDeg: Math.round(rel),
              };
            })
            .sort((a, b) => a.distance - b.distance)
            .slice(0, 6)
        : [];

    const heroLevel = this.getHeroLevel();
    this.onHudUpdate({
      mode: this.mode,
      cameraView: this.cameraView,
      altitude,
      speedKmh,
      headingDeg: Math.round(headingDeg),
      biomeLabel,
      cityName: currentCity?.name ?? null,
      cityAlerted: currentCity ? (this.combat.alertedCities.get(currentCity.id) ?? 0) > 0 : false,
      dungeonName: currentDungeon?.name ?? null,
      activatedCount: this.activatedBeaconIds.size,
      interactionPrompt,
      pointerLocked: this.pointerLocked,
      compassMarkers,
      toastMessage: this.toastMessage,
      timeOfDayHours: this.timeOfDayHours,
      health: Math.round(this.health),
      maxHealth: this.getMaxHealth(),
      mana: Math.round(this.mana),
      maxMana: this.getMaxMana(),
      shield: Math.round(this.shield),
      maxShield: this.getMaxShield(),
      shieldActive: this.shieldActive,
      heroLevel,
      heroXp: this.heroXp,
      heroNextXp: heroLevel * 100,
      oxygen: Math.round(this.oxygen),
      inSpace,
      isSwimming: this.isSwimming,
      underwater,
      gravityLabel,
      runeCount: this.runeCount,
      upgrades: this.upgrades,
      heroUpgrades: this.heroUpgrades,
      discoveredBeacons: [...this.discoveredBeacons],
      cities: WORLD_CITIES.map((c) => ({ id: c.id, name: c.name, tier: c.tier })),
      dungeons: WORLD_DUNGEONS.map((d) => ({ id: d.id, name: d.name })),
      activeDialogue: this.activeDialogue,
      damageFlash: this.damageFlash,
      isDead: this.isDead,
      deathReason: this.deathReason,
      activeTool: this.activeTool,
      terraformMode: this.terraformMode,
      natureKind: this.natureKind,
      basinMode: this.basinMode,
      elementMode: this.elementMode,
      brushRadius: this.brushRadius,
      gravityMultiplier: this.gravityMultiplier,
      windMultiplier: this.windMultiplier,
      photoFov: this.photoFov,
      photoExposure: this.photoExposure,
      spyglass: this.spyglassReadout,
      scanResults,
      scanActiveSeconds: Math.round(this.scanActiveSeconds),
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.voiceDialogue.stop();

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('mousedown', this.handleMouseDown);
    canvas.removeEventListener('wheel', this.handleWheel);
    canvas.removeEventListener('contextmenu', this.handleContextMenu);
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.reticleMesh.geometry.dispose();
    this.reticleMat.dispose();
    this.strikeBoltLine.geometry.dispose();
    this.strikeBoltMat.dispose();
    this.fxRingMesh.geometry.dispose();
    this.fxRingMat.dispose();
    this.scannerRingMesh.geometry.dispose();
    this.scannerRingMat.dispose();

    this.postProcessing?.dispose();
    this.dungeons.dispose();
    this.combat.dispose();
    this.cities.dispose();
    this.heroine.dispose();
    this.chunks.dispose();
    this.spaceLayer.dispose();
    this.wildlife.dispose();
    this.surfaceEffects.dispose();
    this.trampleTrail.dispose();
    this.dragon.dispose();
    this.skyWeather.dispose();
    this.textures.dispose();
    this.sound.dispose();
    this.envRT?.dispose();
    this.renderer.dispose();

    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
