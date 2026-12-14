import { NpcArchetype } from '../audio/voiceDialogue';

export type CityTier = 'surface' | 'sky' | 'underground';

export interface CityNpcSpec {
  id: string;
  name: string;
  role: string;
  archetype: NpcArchetype;
  localX: number;
  localY: number;
  localZ: number;
  yaw: number;
  greeting: string;
}

export interface CitySpec {
  id: string;
  name: string;
  tier: CityTier;
  x: number;
  y: number;
  z: number;
  radius: number;
  entranceX: number;
  entranceY: number;
  entranceZ: number;
  accentColor: string;
  npcs: CityNpcSpec[];
}

export interface DungeonSpec {
  id: string;
  name: string;
  entranceX: number;
  entranceY: number;
  entranceZ: number;
  mazeCenterX: number;
  mazeFloorY: number;
  mazeCenterZ: number;
  gridSize: number;
  cellSize: number;
  seed: number;
  runeId: string;
}

/**
 * Curated major cities across all 3 tiers + Sanctuary Envoy.
 * Surface cities sit on guaranteed dry plateaus; Sky citadels float above clouds;
 * Underground cities sit in dry vaulted caverns at y = -34 with surface descent gatehouses.
 */
export const WORLD_CITIES: CitySpec[] = [
  {
    id: 'city_covenant_bastion',
    name: 'Светлоград Завета',
    tier: 'surface',
    x: 165,
    y: 13.5,
    z: -145,
    radius: 56,
    entranceX: 165,
    entranceY: 13.5,
    entranceZ: -95,
    accentColor: '#e0a952',
    npcs: [
      {
        id: 'npc_valen_knight',
        name: 'Командор Варен',
        role: 'Капитан городской стражи',
        archetype: 'knight',
        localX: -6,
        localY: 0,
        localZ: 18,
        yaw: 0.25,
        greeting:
          'Здравия желаю, командир. Стены Светлограда держат оборону, но в подземельях на востоке снова шевелятся тени.',
      },
      {
        id: 'npc_elira_mage',
        name: 'Архимаг Элира',
        role: 'Хранительница рунных барьеров',
        archetype: 'archmage',
        localX: 10,
        localY: 0,
        localZ: -6,
        yaw: -0.6,
        greeting:
          'Магические турели и купол города питаются от древних лей-линий. Не провоцируй стражу без нужды, и наши врата всегда будут открыты.',
      },
    ],
  },
  {
    id: 'city_aurum_citadel',
    name: 'Аурум-Форт Золотого Леса',
    tier: 'surface',
    x: -540,
    y: 16.0,
    z: 420,
    radius: 54,
    entranceX: -540,
    entranceY: 16.0,
    entranceZ: 472,
    accentColor: '#f59e0b',
    npcs: [
      {
        id: 'npc_rowan_envoy',
        name: 'Вестник Рован',
        role: 'Торговец и летописец янтарных лесов',
        archetype: 'envoy',
        localX: 4,
        localY: 0,
        localZ: 12,
        yaw: -0.4,
        greeting:
          'Добро пожаловать в Аурум-Форт! Наши стражи бдительны, а под корнями великих кедров скрыт вход в древний лабиринт.',
      },
    ],
  },
  {
    id: 'city_frost_keep',
    name: 'Твердыня Нордгар',
    tier: 'surface',
    x: 680,
    y: 18.0,
    z: 590,
    radius: 54,
    entranceX: 680,
    entranceY: 18.0,
    entranceZ: 642,
    accentColor: '#7dd3fc',
    npcs: [
      {
        id: 'npc_torin_knight',
        name: 'Ярл Торвальд',
        role: 'Защитник северных фьордов',
        archetype: 'knight',
        localX: 0,
        localY: 0,
        localZ: 14,
        yaw: 0,
        greeting:
          'Холод закаляет сталь и магию. Только достойный боец сможет вырвать руну у Хранителя ледяного лабиринта.',
      },
    ],
  },
  {
    id: 'city_aerion_sky',
    name: 'Небесный Свод Аэриона',
    tier: 'sky',
    x: -75,
    y: 96,
    z: -210,
    radius: 52,
    entranceX: -75,
    entranceY: 96,
    entranceZ: -165,
    accentColor: '#67e8f9',
    npcs: [
      {
        id: 'npc_seraphina_sky',
        name: 'Серафина Аэрис',
        role: 'Надзирательница Небесной Цитадели',
        archetype: 'sentinel',
        localX: 0,
        localY: 0,
        localZ: 14,
        yaw: 0.15,
        greeting:
          'С высоты облаков вся Эльдория видна как на ладони. Твой дракон и твоя рунная магия здесь желанны, пока ты хранишь мир на наших мостах.',
      },
      {
        id: 'npc_solon_sky',
        name: 'Магистр Солон',
        role: 'Звездочёт и создатель щитов',
        archetype: 'archmage',
        localX: -14,
        localY: 0,
        localZ: -8,
        yaw: 0.85,
        greeting:
          'Парящие якоря удерживают цитадель над морем. Укрепляй свой рунный эгис — внизу, в каменных лабиринтах, магия станет главным щитом.',
      },
    ],
  },
  {
    id: 'city_kazmora_underground',
    name: 'Подземный Чертог Каз-Мора',
    tier: 'underground',
    x: -145,
    y: -36,
    z: 130,
    radius: 54,
    entranceX: -145,
    entranceY: 14.5,
    entranceZ: 130,
    accentColor: '#fb923c',
    npcs: [
      {
        id: 'npc_dorgun_forge',
        name: 'Мастер Доргун',
        role: 'Главный кузнец Подземного Чертога',
        archetype: 'forgemaster',
        localX: -8,
        localY: 0,
        localZ: 12,
        yaw: 0.4,
        greeting:
          'Добро пожаловать под своды Каз-Мора! Наши каменные купола не пропускают ни капли океана сверху. Кузницы горят жаром недр, а големы берегут покой.',
      },
      {
        id: 'npc_mira_warden',
        name: 'Хранительница Мира',
        role: 'Страж подземных переходов',
        archetype: 'archmage',
        localX: 12,
        localY: 0,
        localZ: -6,
        yaw: -0.7,
        greeting:
          'В глубинных лабиринтах Эльдории спрятаны самые мощные руны силы. Без боевой магии и щита туда лучше не спускаться.',
      },
    ],
  },
];

export const SANCTUARY_NPC: CityNpcSpec = {
  id: 'npc_sanctuary_elder',
  name: 'Наставница Лира',
  role: 'Хранительница Первого Завета',
  archetype: 'archmage',
  localX: 6.8,
  localY: 0,
  localZ: -5.5,
  yaw: -0.75,
  greeting:
    'Командир, мир Эльдории огромен. Посещай наземные, небесные и подземные города, говори со стражами и спускайся в лабиринты за древними рунами.',
};

/**
 * Curated Underground Maze Dungeons with surface stone crypt portals and sealed dry stone mazes below y = -46.
 */
export const WORLD_DUNGEONS: DungeonSpec[] = [
  {
    id: 'dungeon_eastern_crypt',
    name: 'Лабиринт Забытого Бастиона',
    entranceX: 98,
    entranceY: 13.0,
    entranceZ: 52,
    mazeCenterX: 98,
    mazeFloorY: -46,
    mazeCenterZ: 52,
    gridSize: 11,
    cellSize: 7.5,
    seed: 4201,
    runeId: 'dungeon_rune_eastern_crypt',
  },
  {
    id: 'dungeon_crystal_vault',
    name: 'Катакомбы Кристального Сердца',
    entranceX: -275,
    entranceY: 14.5,
    entranceZ: -260,
    mazeCenterX: -275,
    mazeFloorY: -46,
    mazeCenterZ: -260,
    gridSize: 11,
    cellSize: 7.5,
    seed: 7319,
    runeId: 'dungeon_rune_crystal_vault',
  },
  {
    id: 'dungeon_obsidian_labyrinth',
    name: 'Обсидиановый Лабиринт Теней',
    entranceX: 460,
    entranceY: 16.0,
    entranceZ: -380,
    mazeCenterX: 460,
    mazeFloorY: -46,
    mazeCenterZ: -380,
    gridSize: 13,
    cellSize: 7.5,
    seed: 9187,
    runeId: 'dungeon_rune_obsidian_labyrinth',
  },
];

/**
 * Returns true if the world position sits inside any dry subterranean city cavern or underground labyrinth.
 * Used to disable surface ocean rendering, underwater fog, swimming, and drowning below y = 0.
 */
export function isInsideSubterraneanZone(x: number, y: number, z: number): boolean {
  if (y > -10) return false;

  for (let i = 0; i < WORLD_CITIES.length; i++) {
    const c = WORLD_CITIES[i];
    if (c.tier !== 'underground') continue;
    const dist = Math.hypot(x - c.x, z - c.z);
    if (dist <= c.radius + 14 && y >= c.y - 6 && y <= c.y + 30) {
      return true;
    }
  }

  for (let i = 0; i < WORLD_DUNGEONS.length; i++) {
    const d = WORLD_DUNGEONS[i];
    const halfSpan = (d.gridSize * d.cellSize) * 0.5 + 12;
    if (
      Math.abs(x - d.mazeCenterX) <= halfSpan &&
      Math.abs(z - d.mazeCenterZ) <= halfSpan &&
      y >= d.mazeFloorY - 4 &&
      y <= d.mazeFloorY + 18
    ) {
      return true;
    }
  }

  return false;
}
