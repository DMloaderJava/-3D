import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Castle,
  ChevronDown,
  ChevronUp,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Compass,
  Download,
  Droplets,
  Eye,
  EyeOff,
  Flame,
  Heart,
  HelpCircle,
  MapPin,
  MessageSquare,
  Moon,
  Mountain,
  Radio,
  RotateCcw,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Skull,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  Trees,
  Video,
  Volume2,
  VolumeX,
  Wind,
  Zap,
} from 'lucide-react';
import {
  BasinMode,
  ElementMode,
  GraphicsQuality,
  HeroUpgradeKey,
  HudSnapshot,
  NatureKind,
  TerraformMode,
  ToolId,
  UpgradeKey,
  WorldEngine,
} from './world/WorldEngine';
import { NpcArchetype } from './audio/voiceDialogue';
import { WeatherMode } from './world/skyAndWeather';
import { CityTier } from './world/worldSites';

const HEROINE_SHEET_SRC = '/assets/aistudio/_____-______________________-___________1__5c635f2b.png';

const INITIAL_HUD: HudSnapshot = {
  mode: 'walk',
  cameraView: 'third',
  altitude: 14,
  speedKmh: 0,
  headingDeg: 0,
  biomeLabel: 'Изумрудные луга',
  cityName: null,
  cityAlerted: false,
  dungeonName: null,
  activatedCount: 0,
  interactionPrompt: null,
  pointerLocked: false,
  compassMarkers: [],
  toastMessage: null,
  timeOfDayHours: 16.6,
  health: 100,
  maxHealth: 100,
  mana: 100,
  maxMana: 100,
  shield: 50,
  maxShield: 50,
  shieldActive: true,
  heroLevel: 1,
  heroXp: 0,
  heroNextXp: 100,
  oxygen: 100,
  inSpace: false,
  isSwimming: false,
  underwater: false,
  gravityLabel: '1.00g',
  runeCount: 0,
  upgrades: { wings: 0, fire: 0, oxygen: 0, fins: 0 },
  heroUpgrades: { arcana: 0, aegis: 0, mana: 0, vitality: 0 },
  discoveredBeacons: [],
  cities: [],
  dungeons: [],
  activeDialogue: null,
  damageFlash: 0,
  isDead: false,
  deathReason: null,
  activeTool: 'elements',
  terraformMode: 'raise',
  natureKind: 'tree',
  basinMode: 'water',
  elementMode: 'fire',
  brushRadius: 8,
  gravityMultiplier: 1.0,
  windMultiplier: 1.0,
  photoFov: 62,
  photoExposure: 1.08,
  spyglass: { distance: null, targetAlt: null, biomeLabel: null, zoom: 2.6 },
  scanResults: [],
  scanActiveSeconds: 0,
};

const CARDINALS: Array<{ deg: number; label: string }> = [
  { deg: 0, label: 'С' },
  { deg: 45, label: 'СВ' },
  { deg: 90, label: 'В' },
  { deg: 135, label: 'ЮВ' },
  { deg: 180, label: 'Ю' },
  { deg: 225, label: 'ЮЗ' },
  { deg: 270, label: 'З' },
  { deg: 315, label: 'СЗ' },
];

const TIME_PRESETS: Array<{ id: string; label: string; hours: number; Icon: typeof Sun }> = [
  { id: 'dawn', label: 'Рассвет', hours: 6.2, Icon: Sunrise },
  { id: 'noon', label: 'День', hours: 12.5, Icon: Sun },
  { id: 'sunset', label: 'Закат', hours: 17.8, Icon: Sunset },
  { id: 'night', label: 'Ночь', hours: 23.2, Icon: Moon },
];

const WEATHER_OPTIONS: Array<{ id: WeatherMode; label: string; Icon: typeof Sun }> = [
  { id: 'clear', label: 'Ясно', Icon: Sun },
  { id: 'fog', label: 'Туман', Icon: CloudFog },
  { id: 'rain', label: 'Дождь', Icon: CloudRain },
  { id: 'storm', label: 'Гроза', Icon: CloudLightning },
  { id: 'snow', label: 'Снег', Icon: CloudSnow },
];

const TOOLS: Array<{ id: ToolId; keyLabel: string; label: string; Icon: typeof Mountain }> = [
  { id: 'terraform', keyLabel: '1', label: 'Рельеф', Icon: Mountain },
  { id: 'nature', keyLabel: '2', label: 'Природа', Icon: Trees },
  { id: 'basin', keyLabel: '3', label: 'Водоём', Icon: Droplets },
  { id: 'elements', keyLabel: '4', label: 'Стихии', Icon: Flame },
  { id: 'scanner', keyLabel: '5', label: 'Сканер', Icon: Radio },
  { id: 'spyglass', keyLabel: '6', label: 'Труба', Icon: Eye },
  { id: 'photo', keyLabel: '7', label: 'Фото', Icon: Camera },
  { id: 'world', keyLabel: '8', label: 'Мир', Icon: SlidersHorizontal },
];

const HERO_UPGRADE_CARDS: Array<{
  key: HeroUpgradeKey;
  title: string;
  desc: string;
}> = [
  {
    key: 'arcana',
    title: 'Боевая аркана',
    desc: '+26% урон магических залпов огня, молнии, льда и эфира',
  },
  {
    key: 'aegis',
    title: 'Рунный эгис',
    desc: '+30 ёмкость рунного щита и ускоренная перезарядка барьера',
  },
  {
    key: 'mana',
    title: 'Источник маны',
    desc: '+30 максимум маны и +30% скорость восстановления',
  },
  {
    key: 'vitality',
    title: 'Закалка командира',
    desc: '+25 максимум здоровья и усиленная стойкость в бою',
  },
];

const DRAGON_UPGRADE_CARDS: Array<{
  key: UpgradeKey;
  title: string;
  desc: string;
}> = [
  {
    key: 'wings',
    title: 'Крылья бури',
    desc: '+18% скорость полёта, набора высоты и пикирования',
  },
  {
    key: 'fire',
    title: 'Огненное сердце',
    desc: 'Мощное и дальнобойное пламя дракона против стражей и осад',
  },
  {
    key: 'oxygen',
    title: 'Эфирный запас',
    desc: 'Замедляет расход кислорода в космосе и на глубине',
  },
  {
    key: 'fins',
    title: 'Покоритель глубин',
    desc: '+26% скорость плавания и задержка дыхания под водой',
  },
];

const TIER_LABELS: Record<CityTier | 'sanctuary', string> = {
  surface: 'Наземный город',
  sky: 'Небесная цитадель',
  underground: 'Подземный город',
  sanctuary: 'Святилище',
};

function formatHours(hours: number): string {
  const normalized = ((hours % 24) + 24) % 24;
  const hh = Math.floor(normalized);
  const mm = Math.floor((normalized - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function wrapAngleDeg(deg: number): number {
  let d = (((deg + 180) % 360) + 360) % 360 - 180;
  if (d === -180) d = 180;
  return d;
}

function formatRelDir(angle: number): string {
  if (Math.abs(angle) <= 22) return '↑';
  if (angle > 22 && angle <= 115) return '→';
  if (angle < -22 && angle >= -115) return '←';
  return '↓';
}

function HeroinePortrait({ className = 'w-14 h-[70px]' }: { className?: string }) {
  return (
    <div
      className={`relative overflow-hidden rounded-lg border border-[#e0a952]/55 bg-[#121821] shrink-0 ${className}`}
    >
      <img
        src={HEROINE_SHEET_SRC}
        alt="Командир Эльдории"
        draggable={false}
        className="absolute max-w-none w-[760%] h-auto -left-[462%] -top-[9%] select-none pointer-events-none"
      />
    </div>
  );
}

function NpcSpeakerAvatar({ archetype }: { archetype: NpcArchetype }) {
  const cfg: Record<
    NpcArchetype,
    { label: string; border: string; bg: string; iconColor: string; Icon: typeof Shield }
  > = {
    knight: {
      label: 'Рыцарь',
      border: 'border-[#e0a952]/55',
      bg: 'bg-[#e0a952]/14',
      iconColor: 'text-[#e0a952]',
      Icon: Shield,
    },
    archmage: {
      label: 'Верховный маг',
      border: 'border-[#67e8f9]/55',
      bg: 'bg-[#67e8f9]/14',
      iconColor: 'text-[#67e8f9]',
      Icon: Sparkles,
    },
    forgemaster: {
      label: 'Мастер кузни',
      border: 'border-[#fb923c]/55',
      bg: 'bg-[#fb923c]/14',
      iconColor: 'text-[#fb923c]',
      Icon: Flame,
    },
    sentinel: {
      label: 'Страж неба',
      border: 'border-[#93c5fd]/55',
      bg: 'bg-[#93c5fd]/14',
      iconColor: 'text-[#93c5fd]',
      Icon: Castle,
    },
    envoy: {
      label: 'Вестник',
      border: 'border-[#86efac]/55',
      bg: 'bg-[#86efac]/14',
      iconColor: 'text-[#86efac]',
      Icon: Compass,
    },
  };
  const { label, border, bg, iconColor, Icon } = cfg[archetype];
  return (
    <div
      className={`w-16 h-20 md:w-24 md:h-[112px] rounded-lg border ${border} ${bg} flex flex-col items-center justify-center gap-1.5 shrink-0`}
    >
      <Icon className={`w-8 h-8 md:w-10 md:h-10 ${iconColor}`} />
      <span className="text-[10px] font-medium text-[#d4dce6] text-center px-1 leading-tight">
        {label}
      </span>
    </div>
  );
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<WorldEngine | null>(null);
  const dialogueEndRef = useRef<HTMLDivElement | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [activePanel, setActivePanel] = useState<'none' | 'help' | 'map' | 'upgrades'>('none');
  const [upgradeTab, setUpgradeTab] = useState<'hero' | 'dragon'>('hero');
  const [mapTab, setMapTab] = useState<'cities' | 'dungeons' | 'beacons'>('cities');
  const [dialogueInput, setDialogueInput] = useState('');
  const [photoHideHud, setPhotoHideHud] = useState(false);

  const [timeHours, setTimeHours] = useState(16.6);
  const [autoTime, setAutoTime] = useState(false);
  const [weather, setWeather] = useState<WeatherMode>('clear');
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>('cinema');

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    try {
      const engine = new WorldEngine(
        container,
        (snapshot) => {
          setHud(snapshot);
          setTimeHours(snapshot.timeOfDayHours);
        },
        (reason) => setWebglError(reason),
      );
      engineRef.current = engine;
    } catch {
      setWebglError('Не удалось инициализировать WebGL 3D-сцену в этом браузере.');
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        if (e.code === 'Escape' && !e.repeat) {
          target.blur();
        }
        return;
      }

      if (e.code === 'Escape' && !e.repeat) {
        engineRef.current?.closeDialogue();
        setActivePanel('none');
        setPhotoHideHud(false);
        return;
      }

      if (e.code === 'KeyH' && !e.repeat) {
        setDockCollapsed((prev) => !prev);
      } else if (e.code === 'KeyM' && !e.repeat) {
        engineRef.current?.exitPointerLock();
        setActivePanel((prev) => (prev === 'map' ? 'none' : 'map'));
      } else if (e.code === 'KeyU' && !e.repeat) {
        engineRef.current?.exitPointerLock();
        setActivePanel((prev) => (prev === 'upgrades' ? 'none' : 'upgrades'));
      }
    };

    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    dialogueEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [hud.activeDialogue?.history.length]);

  const handleTimeChange = (hours: number) => {
    setTimeHours(hours);
    engineRef.current?.setTimeOfDay(hours);
  };

  const handleToggleAutoTime = () => {
    const next = !autoTime;
    setAutoTime(next);
    engineRef.current?.setAutoCycleTime(next);
  };

  const handleWeatherChange = (mode: WeatherMode) => {
    setWeather(mode);
    engineRef.current?.setWeather(mode);
  };

  const handleToggleAudio = () => {
    const next = !audioEnabled;
    setAudioEnabled(next);
    engineRef.current?.setAudioEnabled(next);
  };

  const handleToggleQuality = () => {
    const next: GraphicsQuality = graphicsQuality === 'cinema' ? 'standard' : 'cinema';
    setGraphicsQuality(next);
    engineRef.current?.setGraphicsQuality(next);
  };

  const togglePanel = (panel: 'help' | 'map' | 'upgrades') => {
    if (activePanel !== panel) {
      engineRef.current?.exitPointerLock();
    }
    setActivePanel((prev) => (prev === panel ? 'none' : panel));
  };

  const handleDialogueSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = dialogueInput.trim();
    if (!clean || !hud.activeDialogue || hud.activeDialogue.loading) return;
    setDialogueInput('');
    void engineRef.current?.sendDialogueMessage(clean);
  };

  const visibleCardinals = useMemo(() => {
    return CARDINALS.map((c) => ({
      ...c,
      rel: wrapAngleDeg(c.deg - hud.headingDeg),
    })).filter((c) => Math.abs(c.rel) <= 78);
  }, [hud.headingDeg]);

  const visibleBeacons = useMemo(() => {
    return hud.compassMarkers.filter((m) => Math.abs(m.angleDeg) <= 78);
  }, [hud.compassMarkers]);

  const damageOverlayOpacity = Math.min(
    0.72,
    Math.max(hud.damageFlash * 0.65, (hud.inSpace || hud.underwater) && hud.oxygen <= 22 ? 0.36 : 0),
  );

  const showOxygenBar = hud.inSpace || hud.underwater || hud.oxygen < 100;
  const isPhotoMode = hud.activeTool === 'photo';
  const showFullHud = !(isPhotoMode && photoHideHud);

  const modeLabel =
    hud.mode === 'dragon'
      ? 'Полёт на драконе'
      : hud.underwater
        ? 'Под водой'
        : hud.isSwimming
          ? 'Плавание'
          : 'Пешком';

  const isBrushTool =
    hud.activeTool === 'terraform' ||
    hud.activeTool === 'nature' ||
    hud.activeTool === 'basin' ||
    hud.activeTool === 'elements';

  const hpPct = Math.max(0, Math.min(100, (hud.health / Math.max(1, hud.maxHealth)) * 100));
  const manaPct = Math.max(0, Math.min(100, (hud.mana / Math.max(1, hud.maxMana)) * 100));
  const shieldPct = Math.max(0, Math.min(100, (hud.shield / Math.max(1, hud.maxShield)) * 100));
  const xpPct = Math.max(0, Math.min(100, (hud.heroXp / Math.max(1, hud.heroNextXp)) * 100));

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0b0f14] text-[#f3efe6]">
      {/* Dedicated WebGL Mount Container */}
      <div ref={mountRef} className="absolute inset-0 z-0 cursor-crosshair" />

      {/* Photo Mode Minimal Restore Button when HUD hidden */}
      {isPhotoMode && photoHideHud && !hud.isDead && (
        <button
          type="button"
          onClick={() => setPhotoHideHud(false)}
          className="absolute top-5 right-6 z-30 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0b0f14]/88 border border-white/15 text-xs text-[#f3efe6] hover:bg-[#161e29] cursor-pointer whitespace-nowrap"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>Показать интерфейс</span>
        </button>
      )}

      {/* Subtle Underwater Depth Vignette */}
      {hud.underwater && !hud.isDead && (
        <div
          aria-hidden="true"
          style={{
            background:
              'radial-gradient(circle at center, rgba(11, 59, 76, 0.08) 45%, rgba(6, 36, 48, 0.56) 100%)',
          }}
          className="pointer-events-none absolute inset-0 z-10"
        />
      )}

      {/* Damage & Oxygen Suffocation Edge Vignette */}
      {damageOverlayOpacity > 0.01 && (
        <div
          aria-hidden="true"
          style={{
            opacity: damageOverlayOpacity,
            background:
              'radial-gradient(circle at center, transparent 48%, rgba(168, 24, 24, 0.85) 100%)',
          }}
          className="pointer-events-none absolute inset-0 z-10 transition-opacity duration-150"
        />
      )}

      {/* Spyglass Optical Frame Overlay */}
      {hud.activeTool === 'spyglass' && !hud.isDead && showFullHud && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="w-[min(86vh,86vw)] h-[min(86vh,86vw)] rounded-full border border-[#e0a952]/35 shadow-[0_0_0_9999px_rgba(4,7,11,0.52)] relative flex items-center justify-center">
            <div className="w-8 h-[1px] bg-[#e0a952]/70" />
            <div className="h-8 w-[1px] bg-[#e0a952]/70 absolute" />
            <div className="absolute bottom-8 px-4 py-2 rounded-lg bg-[#0b0f14]/90 border border-white/15 flex items-center gap-3 text-xs pointer-events-auto">
              <span className="font-mono-tabular text-[#e0a952] font-semibold">
                {hud.spyglass.zoom.toFixed(1)}×
              </span>
              <span className="text-white/30">·</span>
              <span className="font-mono-tabular text-[#f3efe6]">
                {hud.spyglass.distance !== null ? `${hud.spyglass.distance} м` : 'Вне дальности'}
              </span>
              {hud.spyglass.targetAlt !== null && (
                <>
                  <span className="text-white/30">·</span>
                  <span className="font-mono-tabular text-[#9fb0c4]">
                    {hud.spyglass.targetAlt} м над у.м.
                  </span>
                </>
              )}
              {hud.spyglass.biomeLabel && (
                <>
                  <span className="text-white/30">·</span>
                  <span className="text-[#8ee3e0]">{hud.spyglass.biomeLabel}</span>
                </>
              )}
              <div className="flex items-center gap-1 ml-1">
                {[1.5, 2.6, 4.0, 5.0].map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => engineRef.current?.setSpyglassZoom(z)}
                    className={`px-1.5 py-0.5 rounded text-[11px] font-mono-tabular cursor-pointer whitespace-nowrap ${
                      Math.abs(hud.spyglass.zoom - z) < 0.35
                        ? 'bg-[#e0a952] text-[#0b0f14] font-semibold'
                        : 'bg-white/10 text-[#d4dce6] hover:bg-white/20'
                    }`}
                  >
                    {z}x
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Graceful WebGL Fallback */}
      {webglError && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#0b0f14] p-6">
          <div className="max-w-md border border-white/15 bg-[#121821] p-6 text-center rounded-xl">
            <h1 className="font-display text-3xl font-semibold text-[#f3efe6]">Эльдория</h1>
            <p className="mt-3 text-sm text-[#a6b0be] leading-relaxed">{webglError}</p>
          </div>
        </div>
      )}

      {/* Death & Respawn Overlay */}
      {hud.isDead && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#070a0f]/86 p-6">
          <div className="max-w-md w-full rounded-xl border border-white/15 bg-[#0b0f14] p-7 text-center">
            <h2 className="font-display text-3xl font-semibold text-[#f3efe6]">Вы погибли</h2>
            <p className="mt-2.5 text-sm text-[#c9d2de]">
              {hud.deathReason ?? 'Путешествие прервалось в опасных землях.'}
            </p>
            <button
              type="button"
              onClick={() => engineRef.current?.respawn()}
              className="mt-6 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#e0a952] hover:bg-[#ebb966] text-[#0b0f14] text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Возродиться у Святилища (R)</span>
            </button>
          </div>
        </div>
      )}

      {/* Top-Left Heroine Card, Biome Telemetry, City Status & Survival/Magic Bars */}
      {showFullHud && (
        <header className="pointer-events-none absolute top-4 left-5 z-10 flex flex-col gap-2 max-w-[340px]">
          <div className="rounded-xl bg-[#0b0f14]/84 border border-white/12 px-3 py-2.5 flex flex-col gap-2">
            <div className="flex items-center gap-3">
              <HeroinePortrait className="w-12 h-[60px]" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <h1 className="font-display text-[22px] leading-none font-semibold tracking-wide text-[#f3efe6]">
                    Эльдория
                  </h1>
                  <span className="font-mono-tabular text-[11px] font-medium text-[#e0a952]">
                    Командир · Ур. {hud.heroLevel}
                  </span>
                </div>

                {/* Hero XP Progress */}
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="flex-1 h-1 rounded-full bg-white/10 overflow-hidden">
                    <div
                      style={{ width: `${xpPct}%` }}
                      className="h-full bg-[#e0a952] transition-all duration-200"
                    />
                  </div>
                  <span className="font-mono-tabular text-[10px] text-[#9fb0c4]">
                    {hud.heroXp}/{hud.heroNextXp} XP
                  </span>
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#d6dce5]">
                  <span className="font-medium text-[#e0a952]">{modeLabel}</span>
                  <span className="text-white/35">·</span>
                  <span className="font-mono-tabular">{hud.altitude} м</span>
                  <span className="text-white/35">·</span>
                  <span className="font-mono-tabular">{hud.speedKmh} км/ч</span>
                  {hud.gravityLabel !== '1.00g' && (
                    <>
                      <span className="text-white/35">·</span>
                      <span className="font-mono-tabular text-[#c4b5fd]">{hud.gravityLabel}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Region, City Guard Status, Dungeon & Counters */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] pt-1 border-t border-white/10">
              <span
                className={
                  hud.inSpace
                    ? 'text-[#7dd3fc] font-medium truncate'
                    : hud.underwater
                      ? 'text-[#5eead4] font-medium truncate'
                      : hud.dungeonName
                        ? 'text-[#c4b5fd] font-medium truncate'
                        : 'text-[#d6dce5] truncate'
                }
              >
                {hud.biomeLabel}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono-tabular text-[#8ee3e0]">Маяки {hud.activatedCount}</span>
                <span className="font-mono-tabular text-[#fde68a]">Руны {hud.runeCount}</span>
              </div>
            </div>

            {hud.cityName && (
              <div
                className={`flex items-center justify-between gap-2 px-2 py-1 rounded-md text-[11px] border ${
                  hud.cityAlerted
                    ? 'bg-[#ef4444]/16 border-[#ef4444]/45 text-[#fca5a5]'
                    : 'bg-[#5bc0be]/14 border-[#5bc0be]/35 text-[#99f6e4]'
                }`}
              >
                <span className="flex items-center gap-1.5 font-medium truncate">
                  {hud.cityAlerted ? (
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Castle className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="truncate">{hud.cityName}</span>
                </span>
                <span className="text-[10px] font-semibold uppercase tracking-wide shrink-0">
                  {hud.cityAlerted ? 'Тревога!' : 'Нейтрален'}
                </span>
              </div>
            )}

            {hud.dungeonName && (
              <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-md text-[11px] border bg-[#8b5cf6]/16 border-[#a78bfa]/40 text-[#ddd6fe]">
                <span className="flex items-center gap-1.5 font-medium truncate">
                  <Skull className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{hud.dungeonName}</span>
                </span>
                <span className="text-[10px] shrink-0">Лабиринт</span>
              </div>
            )}

            {/* Health, Mana, Runic Shield & Oxygen Bars */}
            <div className="flex flex-col gap-1.5 pt-0.5">
              <div className="flex items-center gap-2">
                <Heart
                  className={`w-3.5 h-3.5 shrink-0 ${
                    hud.health <= 30 ? 'text-[#f87171]' : 'text-[#e06c65]'
                  }`}
                />
                <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    style={{ width: `${hpPct}%` }}
                    className={`h-full transition-all duration-150 ${
                      hud.health <= 30 ? 'bg-[#ef4444]' : 'bg-[#e06c65]'
                    }`}
                  />
                </div>
                <span className="font-mono-tabular text-[11px] text-[#f3efe6] w-14 text-right">
                  {hud.health}/{hud.maxHealth}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#38bdf8]" />
                <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    style={{ width: `${manaPct}%` }}
                    className="h-full bg-[#38bdf8] transition-all duration-150"
                  />
                </div>
                <span className="font-mono-tabular text-[11px] text-[#bae6fd] w-14 text-right">
                  {hud.mana}/{hud.maxMana}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => engineRef.current?.toggleRunicShield()}
                  title="Включить / усилить рунный щит (R или ПКМ)"
                  className="pointer-events-auto flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {hud.shieldActive ? (
                    <ShieldCheck className="w-3.5 h-3.5 text-[#a78bfa]" />
                  ) : (
                    <Shield className="w-3.5 h-3.5 text-[#7c8798]" />
                  )}
                </button>
                <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    style={{ width: `${shieldPct}%` }}
                    className={`h-full transition-all duration-150 ${
                      hud.shieldActive ? 'bg-[#a78bfa]' : 'bg-[#64748b]'
                    }`}
                  />
                </div>
                <span className="font-mono-tabular text-[11px] text-[#ddd6fe] w-14 text-right">
                  {hud.shield}/{hud.maxShield}
                </span>
              </div>

              {showOxygenBar && (
                <div className="flex items-center gap-2">
                  <Wind
                    className={`w-3.5 h-3.5 shrink-0 ${
                      hud.oxygen <= 25 ? 'text-[#f87171]' : 'text-[#7dd3fc]'
                    }`}
                  />
                  <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      style={{ width: `${Math.max(0, Math.min(100, hud.oxygen))}%` }}
                      className={`h-full transition-all duration-150 ${
                        hud.oxygen <= 25 ? 'bg-[#f87171]' : 'bg-[#6cd4ff]'
                      }`}
                    />
                  </div>
                  <span className="font-mono-tabular text-[11px] text-[#cfefff] w-14 text-right">
                    {hud.oxygen}%
                  </span>
                </div>
              )}
            </div>
          </div>
        </header>
      )}

      {/* Top-Center Live Compass Strip */}
      {showFullHud && (
        <div
          aria-label="Компас и маяки"
          className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-10 w-[min(420px,82vw)] h-11 overflow-hidden"
        >
          <div className="relative w-full h-full border-b border-white/15 bg-[#0b0f14]/76 rounded-lg px-2">
            <div className="absolute left-1/2 top-0 -translate-x-1/2 w-[1px] h-2 bg-[#e0a952]" />

            {visibleCardinals.map((c) => {
              const pct = 50 + (c.rel / 78) * 46;
              return (
                <div
                  key={c.label}
                  style={{ left: `${pct}%` }}
                  className="absolute top-2 -translate-x-1/2 text-[11px] font-medium tracking-wider text-[#d4dce6]"
                >
                  {c.label}
                </div>
              );
            })}

            {visibleBeacons.map((b) => {
              const pct = 50 + (b.angleDeg / 78) * 46;
              return (
                <div
                  key={b.id}
                  style={{ left: `${pct}%` }}
                  className="absolute bottom-1 -translate-x-1/2 flex items-center gap-1 whitespace-nowrap"
                >
                  <span
                    className={`inline-block w-2 h-2 rotate-45 ${
                      b.activated ? 'bg-[#5bc0be]' : 'bg-[#e0a952]'
                    }`}
                  />
                  <span className="font-mono-tabular text-[10px] text-[#f3efe6]/90">
                    {b.distance}м
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Top-Right Scanner Results Panel when Scanner Ping Active */}
      {showFullHud && hud.scanActiveSeconds > 0 && !hud.isDead && !hud.activeDialogue && (
        <aside className="absolute top-5 right-6 z-20 w-68 rounded-xl bg-[#0b0f14]/92 border border-[#5bc0be]/35 p-3 text-xs">
          <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-white/10">
            <div className="flex items-center gap-1.5 font-medium text-[#8ee3e0]">
              <Radio className="w-3.5 h-3.5" />
              <span>Сканер рун ({hud.scanActiveSeconds}с)</span>
            </div>
            <button
              type="button"
              onClick={() => engineRef.current?.triggerScannerPulse()}
              className="px-2 py-0.5 rounded bg-[#5bc0be]/20 hover:bg-[#5bc0be]/30 text-[#8ee3e0] text-[11px] cursor-pointer whitespace-nowrap"
            >
              Импульс
            </button>
          </div>
          {hud.scanResults.length === 0 ? (
            <p className="text-[11px] text-[#9fb0c4]">Поблизости нет несобранных рун или кристаллов.</p>
          ) : (
            <div className="space-y-1.5">
              {hud.scanResults.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="truncate text-[#f3efe6]">
                    {item.kind === 'rune' ? '◆' : item.kind === 'heal' ? '✚' : '◈'} {item.label}
                  </span>
                  <span className="font-mono-tabular text-[#e0a952] whitespace-nowrap shrink-0">
                    {formatRelDir(item.relAngleDeg)} {item.distance} м
                  </span>
                </div>
              ))}
            </div>
          )}
        </aside>
      )}

      {/* Subtle Center Crosshair when Pointer Locked */}
      {showFullHud &&
        hud.pointerLocked &&
        !hud.isDead &&
        !hud.activeDialogue &&
        activePanel === 'none' &&
        hud.activeTool !== 'spyglass' && (
          <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10">
            <div className="w-1.5 h-1.5 rounded-full bg-white/80 shadow-[0_0_4px_rgba(0,0,0,0.8)]" />
          </div>
        )}

      {/* Non-blocking Toast Banner */}
      {showFullHud && hud.toastMessage && !hud.isDead && (
        <div className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 z-20 px-4 py-2 rounded-lg bg-[#0b0f14]/90 border border-[#e0a952]/35 text-xs font-medium text-[#f3efe6] whitespace-nowrap">
          {hud.toastMessage}
        </div>
      )}

      {/* Context Action Prompt / Pointer Lock Entry */}
      {showFullHud && !hud.isDead && !hud.activeDialogue && (
        <div className="pointer-events-none absolute bottom-32 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-2">
          {hud.interactionPrompt && (
            <div className="px-4 py-2 rounded-lg bg-[#0b0f14]/90 border border-[#e0a952]/50 text-sm font-medium text-[#f3efe6] whitespace-nowrap">
              {hud.interactionPrompt}
            </div>
          )}

          {!hud.pointerLocked && !webglError && activePanel === 'none' && (
            <button
              type="button"
              onClick={() => engineRef.current?.requestPointerLock()}
              className="pointer-events-auto px-4 py-1.5 rounded-lg bg-[#0b0f14]/88 hover:bg-[#161e29] border border-white/15 text-xs font-medium text-[#f3efe6] transition-colors cursor-pointer whitespace-nowrap"
            >
              Нажмите на мир для обзора мышью · ЛКМ / Q — магия и инструменты · R — щит · V — камера
            </button>
          )}
        </div>
      )}

      {/* Voiced NPC Dialogue Modal (Gemini + TTS) */}
      {hud.activeDialogue && !hud.isDead && (
        <div className="absolute inset-0 z-30 flex items-end md:items-center justify-center bg-[#06090e]/60 p-4">
          <div className="w-full max-w-2xl rounded-xl bg-[#0b0f14]/96 border border-[#e0a952]/40 p-4 md:p-5 text-xs text-[#e2e8f0] flex flex-col md:flex-row gap-4 max-h-[82vh]">
            {/* Left NPC Character Summary */}
            <div className="md:w-44 shrink-0 flex md:flex-col items-center md:items-start gap-3 md:gap-2.5 pb-3 md:pb-0 md:pr-4 border-b md:border-b-0 md:border-r border-white/10">
              <NpcSpeakerAvatar archetype={hud.activeDialogue.npcArchetype} />
              <div className="min-w-0">
                <div className="font-display text-lg leading-tight font-semibold text-[#f3efe6]">
                  {hud.activeDialogue.npcName}
                </div>
                <div className="text-[11px] text-[#9fb0c4] mt-0.5">{hud.activeDialogue.npcRole}</div>
                <div className="mt-2 inline-block px-2 py-0.5 rounded bg-white/8 text-[10px] text-[#8ee3e0]">
                  {hud.activeDialogue.cityName} · {TIER_LABELS[hud.activeDialogue.cityTier]}
                </div>
                <div className="mt-1.5 text-[10px] text-[#9fb0c4]">
                  Настрой: <span className="text-[#fde68a]">{hud.activeDialogue.mood}</span>
                </div>
              </div>
            </div>

            {/* Right Conversation & Voice Controls */}
            <div className="flex-1 min-w-0 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
                <div className="flex items-center gap-2 min-w-0">
                  <MessageSquare className="w-4 h-4 text-[#e0a952] shrink-0" />
                  <span className="font-medium text-[#f3efe6] truncate">
                    Диалог в мире Эльдории
                  </span>
                  {hud.activeDialogue.speaking && (
                    <span className="px-2 py-0.5 rounded bg-[#5bc0be]/20 text-[#8ee3e0] text-[10px] font-medium shrink-0">
                      Озвучка...
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => engineRef.current?.replayDialogueVoice()}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/8 hover:bg-white/15 text-[#d4dce6] cursor-pointer whitespace-nowrap"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-[#5bc0be]" />
                    <span>Повторить голос</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.closeDialogue()}
                    className="px-2.5 py-1 rounded-md bg-white/8 hover:bg-white/15 text-[#cbd5e1] cursor-pointer whitespace-nowrap"
                  >
                    Закрыть (Esc)
                  </button>
                </div>
              </div>

              {hud.activeDialogue.voiceError && (
                <div className="px-3 py-2 rounded-lg bg-[#ef4444]/15 border border-[#ef4444]/40 text-[11px] text-[#fecaca]">
                  Ошибка озвучки или диалога: {hud.activeDialogue.voiceError}
                </div>
              )}

              <div className="flex-1 min-h-[140px] max-h-[230px] overflow-y-auto space-y-2 pr-1">
                {hud.activeDialogue.history.map((entry, idx) => {
                  const isHero = entry.speaker === 'Командир';
                  return (
                    <div
                      key={`${entry.speaker}-${idx}`}
                      className={`rounded-lg px-3 py-2 text-xs leading-relaxed flex items-start gap-2.5 ${
                        isHero
                          ? 'bg-[#e0a952]/14 border border-[#e0a952]/30 text-[#fef3c7] ml-6'
                          : 'bg-white/6 border border-white/10 text-[#f1f5f9] mr-6'
                      }`}
                    >
                      {isHero && <HeroinePortrait className="w-7 h-9 mt-0.5" />}
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] font-semibold uppercase tracking-wide opacity-75 mb-0.5">
                          {entry.speaker}
                        </div>
                        <div>{entry.text}</div>
                      </div>
                    </div>
                  );
                })}
                {hud.activeDialogue.loading && (
                  <div className="rounded-lg px-3 py-2 bg-white/5 border border-white/10 text-[#9fb0c4] mr-6">
                    Собеседник обдумывает ответ...
                  </div>
                )}
                <div ref={dialogueEndRef} />
              </div>

              {/* Quick Reply Choices */}
              <div className="flex flex-wrap gap-1.5">
                {hud.activeDialogue.choices.map((choice, idx) => (
                  <button
                    key={`${idx}-${choice}`}
                    type="button"
                    disabled={hud.activeDialogue?.loading}
                    onClick={() => void engineRef.current?.sendDialogueMessage(choice)}
                    className="px-2.5 py-1.5 rounded-md bg-white/8 hover:bg-[#e0a952]/25 hover:border-[#e0a952]/50 border border-white/12 text-left text-[11px] text-[#f3efe6] disabled:opacity-50 cursor-pointer"
                  >
                    {choice}
                  </button>
                ))}
              </div>

              {/* Custom Message Form */}
              <form onSubmit={handleDialogueSubmit} className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={dialogueInput}
                  onChange={(e) => setDialogueInput(e.target.value)}
                  placeholder="Спросить о городе, рунах, страже или лабиринтах..."
                  disabled={hud.activeDialogue.loading}
                  className="flex-1 rounded-lg bg-[#121821] border border-white/15 px-3 py-2 text-xs text-[#f3efe6] placeholder:text-[#7c8a9d] focus:outline-none focus:border-[#e0a952]/60"
                />
                <button
                  type="submit"
                  disabled={hud.activeDialogue.loading || !dialogueInput.trim()}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#e0a952] hover:bg-[#ebb966] disabled:opacity-45 text-[#0b0f14] text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Сказать</span>
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* World Atlas: Cities, Underground Mazes & Beacons Popover (M) */}
      {showFullHud && activePanel === 'map' && !dockCollapsed && !hud.activeDialogue && (
        <div className="absolute bottom-32 right-6 z-20 w-96 max-w-[92vw] max-h-[60vh] flex flex-col rounded-xl bg-[#0b0f14]/94 border border-white/15 p-4 text-xs text-[#d4dce6]">
          <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-white/10">
            <span className="font-medium text-[#f3efe6]">Карта Эльдории · Перемещение</span>
            <button
              type="button"
              onClick={() => setActivePanel('none')}
              className="text-[#a6b0be] hover:text-white cursor-pointer"
            >
              Закрыть
            </button>
          </div>

          <div className="flex items-center gap-1 mb-2.5 bg-white/5 p-1 rounded-lg">
            {(
              [
                { id: 'cities', label: 'Города' },
                { id: 'dungeons', label: 'Лабиринты' },
                { id: 'beacons', label: 'Маяки' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMapTab(tab.id)}
                className={`flex-1 py-1 rounded-md text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                  mapTab === tab.id
                    ? 'bg-[#5bc0be] text-[#0b0f14] font-semibold'
                    : 'text-[#cbd5e1] hover:bg-white/10'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="space-y-2 overflow-y-auto pr-1">
            {mapTab === 'cities' &&
              hud.cities.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-white/5 border border-white/10 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[#f3efe6] truncate">{c.name}</div>
                    <div className="text-[11px] text-[#9fb0c4] truncate">
                      {TIER_LABELS[c.tier]}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      engineRef.current?.teleportToCity(c.id);
                      setActivePanel('none');
                    }}
                    className="px-2.5 py-1.5 rounded-md bg-[#e0a952] hover:bg-[#ebb966] text-[#0b0f14] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    К городу
                  </button>
                </div>
              ))}

            {mapTab === 'dungeons' &&
              hud.dungeons.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-white/5 border border-white/10 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[#f3efe6] truncate">{d.name}</div>
                    <div className="text-[11px] text-[#c4b5fd] truncate">
                      Подземный лабиринт · Опасность
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      engineRef.current?.teleportToDungeon(d.id);
                      setActivePanel('none');
                    }}
                    className="px-2.5 py-1.5 rounded-md bg-[#a78bfa] hover:bg-[#c4b5fd] text-[#0b0f14] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Ко входу
                  </button>
                </div>
              ))}

            {mapTab === 'beacons' &&
              hud.discoveredBeacons.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-white/5 border border-white/10 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[#f3efe6] truncate">{b.name}</div>
                    <div className="text-[11px] text-[#9fb0c4] truncate">{b.biomeLabel}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      engineRef.current?.teleportToBeacon(b.id);
                      setActivePanel('none');
                    }}
                    className="px-2.5 py-1.5 rounded-md bg-[#5bc0be] hover:bg-[#70d1cf] text-[#0b0f14] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Перелёт
                  </button>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Heroine & Dragon Upgrades Popover (U) */}
      {showFullHud && activePanel === 'upgrades' && !dockCollapsed && !hud.activeDialogue && (
        <div className="absolute bottom-32 right-6 z-20 w-96 max-w-[92vw] rounded-xl bg-[#0b0f14]/94 border border-white/15 p-4 text-xs text-[#d4dce6]">
          <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-white/10">
            <div className="flex items-center gap-2">
              <span className="font-medium text-[#f3efe6]">Прокачка за древние руны</span>
              <span className="font-mono-tabular text-[#fde68a]">Руны: {hud.runeCount}</span>
            </div>
            <button
              type="button"
              onClick={() => setActivePanel('none')}
              className="text-[#a6b0be] hover:text-white cursor-pointer"
            >
              Закрыть
            </button>
          </div>

          <div className="flex items-center gap-1 mb-2.5 bg-white/5 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setUpgradeTab('hero')}
              className={`flex-1 py-1 rounded-md text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                upgradeTab === 'hero'
                  ? 'bg-[#a78bfa] text-[#0b0f14] font-semibold'
                  : 'text-[#cbd5e1] hover:bg-white/10'
              }`}
            >
              Героиня (Магия и щит)
            </button>
            <button
              type="button"
              onClick={() => setUpgradeTab('dragon')}
              className={`flex-1 py-1 rounded-md text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                upgradeTab === 'dragon'
                  ? 'bg-[#e0a952] text-[#0b0f14] font-semibold'
                  : 'text-[#cbd5e1] hover:bg-white/10'
              }`}
            >
              Дракон
            </button>
          </div>

          <div className="space-y-2">
            {upgradeTab === 'hero' &&
              HERO_UPGRADE_CARDS.map((card) => {
                const lvl = hud.heroUpgrades[card.key];
                const maxed = lvl >= 3;
                const cost = 1 + lvl;
                const canAfford = !maxed && hud.runeCount >= cost;
                return (
                  <div
                    key={card.key}
                    className="rounded-lg bg-white/5 border border-white/10 px-3 py-2 flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[#f3efe6]">{card.title}</span>
                        <span className="flex items-center gap-0.5">
                          {[0, 1, 2].map((i) => (
                            <span
                              key={i}
                              className={`inline-block w-2 h-1.5 rounded-sm ${
                                i < lvl ? 'bg-[#a78bfa]' : 'bg-white/15'
                              }`}
                            />
                          ))}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#9fb0c4] mt-0.5 leading-snug">{card.desc}</p>
                    </div>
                    <button
                      type="button"
                      disabled={!canAfford}
                      onClick={() => engineRef.current?.buyHeroUpgrade(card.key)}
                      className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        maxed
                          ? 'bg-white/10 text-[#c4b5fd] cursor-default'
                          : canAfford
                            ? 'bg-[#a78bfa] hover:bg-[#c4b5fd] text-[#0b0f14] cursor-pointer'
                            : 'bg-white/8 text-[#7d8b9c] cursor-not-allowed'
                      }`}
                    >
                      {maxed ? 'Макс.' : `${cost} р.`}
                    </button>
                  </div>
                );
              })}

            {upgradeTab === 'dragon' &&
              DRAGON_UPGRADE_CARDS.map((card) => {
                const lvl = hud.upgrades[card.key];
                const maxed = lvl >= 3;
                const cost = 1 + lvl;
                const canAfford = !maxed && hud.runeCount >= cost;
                return (
                  <div
                    key={card.key}
                    className="rounded-lg bg-white/5 border border-white/10 px-3 py-2 flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[#f3efe6]">{card.title}</span>
                        <span className="flex items-center gap-0.5">
                          {[0, 1, 2].map((i) => (
                            <span
                              key={i}
                              className={`inline-block w-2 h-1.5 rounded-sm ${
                                i < lvl ? 'bg-[#e0a952]' : 'bg-white/15'
                              }`}
                            />
                          ))}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#9fb0c4] mt-0.5 leading-snug">{card.desc}</p>
                    </div>
                    <button
                      type="button"
                      disabled={!canAfford}
                      onClick={() => engineRef.current?.buyUpgrade(card.key)}
                      className={`px-2.5 py-1.5 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        maxed
                          ? 'bg-white/10 text-[#8ee3e0] cursor-default'
                          : canAfford
                            ? 'bg-[#e0a952] hover:bg-[#ebb966] text-[#0b0f14] cursor-pointer'
                            : 'bg-white/8 text-[#7d8b9c] cursor-not-allowed'
                      }`}
                    >
                      {maxed ? 'Макс.' : `${cost} р.`}
                    </button>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* World & Gravity Controller Popover (Tool 8) */}
      {showFullHud &&
        hud.activeTool === 'world' &&
        !dockCollapsed &&
        activePanel === 'none' &&
        !hud.activeDialogue && (
          <div className="absolute bottom-32 left-1/2 -translate-x-1/2 z-20 w-[min(640px,95vw)] rounded-xl bg-[#0b0f14]/94 border border-white/15 p-4 text-xs text-[#d4dce6]">
            <div className="flex items-center justify-between pb-2 mb-3 border-b border-white/10">
              <span className="font-medium text-[#f3efe6]">Управление миром, погодой и физикой</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleQuality}
                  className="flex items-center gap-1 px-2 py-1 rounded bg-white/8 hover:bg-white/15 text-[#e0a952] cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Графика: {graphicsQuality === 'cinema' ? 'Макс. Кино' : 'Стандарт'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.setActiveTool('elements')}
                  className="text-[#a6b0be] hover:text-white cursor-pointer"
                >
                  Закрыть
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Time & Cycle */}
              <div className="space-y-2">
                <div className="text-[11px] text-[#9fb0c4]">Время суток</div>
                <div className="flex items-center gap-1">
                  {TIME_PRESETS.map(({ id, label, hours, Icon }) => {
                    const active = Math.abs(timeHours - hours) < 1.2 && !autoTime;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setAutoTime(false);
                          engineRef.current?.setAutoCycleTime(false);
                          handleTimeChange(hours);
                        }}
                        className={`flex items-center gap-1 px-2 py-1 rounded-md cursor-pointer whitespace-nowrap ${
                          active ? 'bg-[#e0a952] text-[#0b0f14] font-medium' : 'bg-white/5 hover:bg-white/10'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    aria-label="Время суток"
                    type="range"
                    min={0}
                    max={24}
                    step={0.1}
                    value={timeHours}
                    onChange={(e) => handleTimeChange(parseFloat(e.target.value))}
                    className="eldoria-slider flex-1"
                  />
                  <span className="font-mono-tabular w-11">{formatHours(timeHours)}</span>
                  <button
                    type="button"
                    onClick={handleToggleAutoTime}
                    className={`px-2 py-1 rounded text-[11px] cursor-pointer whitespace-nowrap ${
                      autoTime
                        ? 'bg-[#5bc0be]/25 text-[#8ee3e0] border border-[#5bc0be]/50'
                        : 'bg-white/5 text-[#a6b0be]'
                    }`}
                  >
                    Цикл
                  </button>
                </div>
              </div>

              {/* Weather */}
              <div className="space-y-2">
                <div className="text-[11px] text-[#9fb0c4]">Погода</div>
                <div className="flex flex-wrap items-center gap-1">
                  {WEATHER_OPTIONS.map(({ id, label, Icon }) => {
                    const active = weather === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleWeatherChange(id)}
                        className={`flex items-center gap-1 px-2 py-1 rounded-md cursor-pointer whitespace-nowrap ${
                          active ? 'bg-[#5bc0be] text-[#0b0f14] font-medium' : 'bg-white/5 hover:bg-white/10'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Gravity */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#9fb0c4]">Гравитация мира</span>
                  <span className="font-mono-tabular text-[#c4b5fd]">{hud.gravityMultiplier.toFixed(2)}g</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    aria-label="Гравитация"
                    type="range"
                    min={0.15}
                    max={2.0}
                    step={0.05}
                    value={hud.gravityMultiplier}
                    onChange={(e) => engineRef.current?.setGravityMultiplier(parseFloat(e.target.value))}
                    className="eldoria-slider flex-1"
                  />
                  {[0.25, 0.5, 1.0, 1.6].map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => engineRef.current?.setGravityMultiplier(g)}
                      className="px-1.5 py-0.5 rounded bg-white/8 hover:bg-white/15 font-mono-tabular text-[10px] cursor-pointer whitespace-nowrap"
                    >
                      {g}g
                    </button>
                  ))}
                </div>
              </div>

              {/* Wind */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#9fb0c4]">Сила ветра и облаков</span>
                  <span className="font-mono-tabular text-[#8ee3e0]">{hud.windMultiplier.toFixed(1)}×</span>
                </div>
                <input
                  aria-label="Сила ветра"
                  type="range"
                  min={0}
                  max={2.5}
                  step={0.1}
                  value={hud.windMultiplier}
                  onChange={(e) => engineRef.current?.setWindMultiplier(parseFloat(e.target.value))}
                  className="eldoria-slider w-full"
                />
              </div>
            </div>
          </div>
        )}

      {/* Photo Mode Floating Studio Bar (Tool 7) */}
      {showFullHud && isPhotoMode && !hud.isDead && !hud.activeDialogue && (
        <div className="absolute bottom-32 left-1/2 -translate-x-1/2 z-20 rounded-xl bg-[#0b0f14]/92 border border-white/15 px-4 py-2.5 flex flex-wrap items-center gap-3 text-xs">
          <span className="font-medium text-[#e0a952] whitespace-nowrap">Фото-режим</span>
          <div className="flex items-center gap-1.5">
            <span className="text-[#9fb0c4] text-[11px]">FOV</span>
            <input
              aria-label="Угол обзора фото"
              type="range"
              min={28}
              max={105}
              step={1}
              value={hud.photoFov}
              onChange={(e) => engineRef.current?.setPhotoSettings(parseInt(e.target.value, 10), hud.photoExposure)}
              className="eldoria-slider w-20"
            />
            <span className="font-mono-tabular w-8 text-[11px]">{hud.photoFov}°</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[#9fb0c4] text-[11px]">Свет</span>
            <input
              aria-label="Экспозиция"
              type="range"
              min={0.5}
              max={1.8}
              step={0.05}
              value={hud.photoExposure}
              onChange={(e) => engineRef.current?.setPhotoSettings(hud.photoFov, parseFloat(e.target.value))}
              className="eldoria-slider w-20"
            />
            <span className="font-mono-tabular w-8 text-[11px]">{hud.photoExposure.toFixed(1)}</span>
          </div>
          <button
            type="button"
            onClick={() => setPhotoHideHud(true)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-white/8 hover:bg-white/15 text-[#d4dce6] cursor-pointer whitespace-nowrap"
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>Скрыть HUD</span>
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.capturePhotoScreenshot()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#e0a952] hover:bg-[#ebb966] text-[#0b0f14] font-semibold cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Снимок PNG</span>
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.setActiveTool('elements')}
            className="px-2.5 py-1.5 rounded-md bg-white/8 hover:bg-white/15 text-[#d4dce6] cursor-pointer whitespace-nowrap"
          >
            Выйти
          </button>
        </div>
      )}

      {/* Controls Help Popover */}
      {showFullHud && activePanel === 'help' && !dockCollapsed && !hud.activeDialogue && (
        <div className="absolute bottom-32 right-6 z-20 w-96 max-w-[92vw] rounded-xl bg-[#0b0f14]/94 border border-white/15 p-4 text-xs text-[#d4dce6]">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-white/10">
            <span className="font-medium text-[#f3efe6]">Управление, магия и города</span>
            <button
              type="button"
              onClick={() => setActivePanel('none')}
              className="text-[#a6b0be] hover:text-white cursor-pointer"
            >
              Закрыть
            </button>
          </div>
          <div className="space-y-1.5 leading-relaxed">
            <p>
              <span className="font-mono-tabular text-[#e0a952]">1–8</span> — инструменты: рельеф, природа, водоёмы, стихии (боевая магия), сканер, труба, фото, мир
            </p>
            <p>
              <span className="font-mono-tabular text-[#e0a952]">ЛКМ / Q</span> — боевой магический залп или применение инструмента (на драконе — дыхание)
            </p>
            <p>
              <span className="font-mono-tabular text-[#e0a952]">R / ПКМ</span> — рунный щит командира (блокирует урон за счёт маны)
            </p>
            <p>
              <span className="font-mono-tabular text-[#e0a952]">V</span> — переключение камеры: от 3-го лица / от 1-го лица
            </p>
            <p>
              <span className="font-mono-tabular text-[#e0a952]">E</span> — диалог с жителями (с озвучкой), подъёмник в подземный город, вход в лабиринт, маяк или дракон
            </p>
            <p>
              <span className="font-mono-tabular text-[#e0a952]">WASD / Space / C</span> — бег, плавание, ныряние и полёт на драконе · <span className="font-mono-tabular text-[#e0a952]">M / U</span> — города, лабиринты и прокачка
            </p>
          </div>
        </div>
      )}

      {/* Collapsible Bottom Toolbelt & Command Dock */}
      {showFullHud && !hud.activeDialogue && (
        <div
          className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center transition-transform duration-300 ease-out ${
            dockCollapsed ? 'translate-y-[calc(100%-16px)]' : 'translate-y-0'
          }`}
        >
          {/* Contextual Sub-mode Bar for Active Brush/Element Tool */}
          {!dockCollapsed && isBrushTool && (
            <div className="mb-1.5 px-3 py-1.5 rounded-lg bg-[#0b0f14]/90 border border-white/14 flex flex-wrap items-center gap-2 text-xs">
              {hud.activeTool === 'terraform' && (
                <>
                  {(
                    [
                      { id: 'raise', label: 'Поднять', Icon: ArrowUp },
                      { id: 'lower', label: 'Опустить', Icon: ArrowDown },
                    ] as Array<{ id: TerraformMode; label: string; Icon: typeof ArrowUp }>
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => engineRef.current?.setTerraformMode(id)}
                      className={`flex items-center gap-1 px-2 py-1 rounded-md cursor-pointer whitespace-nowrap ${
                        hud.terraformMode === id
                          ? 'bg-[#e0a952] text-[#0b0f14] font-medium'
                          : 'bg-white/6 text-[#d4dce6] hover:bg-white/12'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </>
              )}

              {hud.activeTool === 'nature' && (
                <>
                  {(
                    [
                      { id: 'grass', label: 'Трава' },
                      { id: 'flower', label: 'Цветы' },
                      { id: 'tree', label: 'Дерево' },
                      { id: 'rock', label: 'Валун' },
                    ] as Array<{ id: NatureKind; label: string }>
                  ).map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => engineRef.current?.setNatureKind(id)}
                      className={`px-2 py-1 rounded-md cursor-pointer whitespace-nowrap ${
                        hud.natureKind === id
                          ? 'bg-[#4ade80] text-[#0b0f14] font-medium'
                          : 'bg-white/6 text-[#d4dce6] hover:bg-white/12'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </>
              )}

              {hud.activeTool === 'basin' && (
                <>
                  {(
                    [
                      { id: 'water', label: 'Озеро' },
                      { id: 'lava', label: 'Лавовый кратер' },
                    ] as Array<{ id: BasinMode; label: string }>
                  ).map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => engineRef.current?.setBasinMode(id)}
                      className={`px-2 py-1 rounded-md cursor-pointer whitespace-nowrap ${
                        hud.basinMode === id
                          ? id === 'water'
                            ? 'bg-[#38bdf8] text-[#0b0f14] font-medium'
                            : 'bg-[#f97316] text-[#0b0f14] font-medium'
                          : 'bg-white/6 text-[#d4dce6] hover:bg-white/12'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </>
              )}

              {hud.activeTool === 'elements' && (
                <>
                  {(
                    [
                      { id: 'fire', label: 'Огонь', Icon: Flame },
                      { id: 'lightning', label: 'Молния', Icon: CloudLightning },
                      { id: 'frost', label: 'Лёд', Icon: Snowflake },
                    ] as Array<{ id: ElementMode; label: string; Icon: typeof Flame }>
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => engineRef.current?.setElementMode(id)}
                      className={`flex items-center gap-1 px-2 py-1 rounded-md cursor-pointer whitespace-nowrap ${
                        hud.elementMode === id
                          ? id === 'fire'
                            ? 'bg-[#fb923c] text-[#0b0f14] font-medium'
                            : 'bg-[#67e8f9] text-[#0b0f14] font-medium'
                          : 'bg-white/6 text-[#d4dce6] hover:bg-white/12'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </>
              )}

              <span className="text-white/25">|</span>
              <div className="flex items-center gap-1">
                <span className="text-[11px] text-[#9fb0c4]">Радиус</span>
                {[
                  { label: 'S', val: 4 },
                  { label: 'M', val: 8 },
                  { label: 'L', val: 14 },
                ].map((sz) => (
                  <button
                    key={sz.label}
                    type="button"
                    onClick={() => engineRef.current?.setBrushRadius(sz.val)}
                    className={`px-1.5 py-0.5 rounded font-mono-tabular text-[11px] cursor-pointer ${
                      Math.abs(hud.brushRadius - sz.val) <= 2
                        ? 'bg-white/22 text-white font-semibold'
                        : 'bg-white/6 text-[#a6b0be] hover:text-white'
                    }`}
                  >
                    {sz.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => engineRef.current?.triggerToolSingleUse()}
                className="px-2 py-1 rounded-md bg-white/12 hover:bg-white/20 text-[#f3efe6] text-[11px] cursor-pointer whitespace-nowrap"
              >
                Применить (Q)
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="mb-1 flex items-center gap-1.5 px-3 py-0.5 rounded-md bg-[#0b0f14]/88 border border-white/14 text-[11px] font-medium text-[#d4dce6] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>{dockCollapsed ? 'Панель (H)' : 'Скрыть (H)'}</span>
          </button>

          <div className="w-[min(1220px,97vw)] rounded-xl bg-[#0b0f14]/92 border border-white/14 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            {/* 8-Slot Interactive Toolbelt */}
            <div className="flex items-center gap-1 bg-white/5 p-1 rounded-lg overflow-x-auto">
              {TOOLS.map(({ id, keyLabel, label, Icon }) => {
                const active = hud.activeTool === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => engineRef.current?.setActiveTool(id)}
                    title={`${label} (${keyLabel})`}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#e0a952] text-[#0b0f14] font-semibold'
                        : 'text-[#c9d2de] hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <span
                      className={`font-mono-tabular text-[10px] ${
                        active ? 'text-[#0b0f14]/75' : 'text-[#8c9aad]'
                      }`}
                    >
                      {keyLabel}
                    </span>
                    <Icon className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">{label}</span>
                  </button>
                );
              })}
            </div>

            {/* Camera, Shield, Dragon, Map, Upgrades, Audio & Help */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => engineRef.current?.toggleCameraView()}
                title="Переключить вид камеры (V)"
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/6 hover:bg-white/12 text-[#d4dce6] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Video className="w-3.5 h-3.5 text-[#8ee3e0]" />
                <span className="hidden xl:inline">
                  {hud.cameraView === 'third' ? '3-е лицо' : '1-е лицо'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => engineRef.current?.toggleRunicShield()}
                title="Рунный щит (R)"
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  hud.shieldActive
                    ? 'bg-[#a78bfa]/25 text-[#ddd6fe] border border-[#a78bfa]/50'
                    : 'bg-white/5 hover:bg-white/10 text-[#9fb0c4]'
                }`}
              >
                <Shield className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">Щит</span>
              </button>

              <button
                type="button"
                onClick={() => engineRef.current?.toggleDragonMount()}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#e0a952] hover:bg-[#ebb966] text-[#0b0f14] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {hud.mode === 'dragon' ? (
                  <>
                    <Compass className="w-3.5 h-3.5" />
                    <span>Спешиться</span>
                  </>
                ) : (
                  <>
                    <Flame className="w-3.5 h-3.5" />
                    <span>Дракон</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => togglePanel('map')}
                title="Города, лабиринты и маяки (M)"
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activePanel === 'map'
                    ? 'bg-[#5bc0be]/25 text-[#8ee3e0] border border-[#5bc0be]/50'
                    : 'bg-white/5 hover:bg-white/10 text-[#d4dce6]'
                }`}
              >
                <MapPin className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Карта</span>
              </button>

              <button
                type="button"
                onClick={() => togglePanel('upgrades')}
                title="Прокачка героини и дракона (U)"
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activePanel === 'upgrades'
                    ? 'bg-[#e0a952]/25 text-[#fde68a] border border-[#e0a952]/50'
                    : 'bg-white/5 hover:bg-white/10 text-[#d4dce6]'
                }`}
              >
                <Zap className="w-3.5 h-3.5 text-[#fde68a]" />
                <span className="font-mono-tabular text-[#fde68a]">{hud.runeCount}</span>
              </button>

              <button
                type="button"
                onClick={handleToggleAudio}
                aria-label={audioEnabled ? 'Выключить звук' : 'Включить звук'}
                className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-[#d4dce6] hover:text-white transition-colors cursor-pointer shrink-0"
              >
                {audioEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-[#a6b0be]" />}
              </button>

              <button
                type="button"
                onClick={() => togglePanel('help')}
                aria-label="Справка по управлению"
                className={`p-2 rounded-lg transition-colors cursor-pointer shrink-0 ${
                  activePanel === 'help'
                    ? 'bg-white/15 text-white'
                    : 'bg-white/5 hover:bg-white/10 text-[#d4dce6] hover:text-white'
                }`}
              >
                <HelpCircle className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
