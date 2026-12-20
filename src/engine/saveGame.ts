import { restoreAiMemory, snapshotAiMemory, type SavedAiMemory } from '../ai/utilityAi';
import { buildFactionProfile } from '../dna/balancer';
import { validateCIV48 } from '../dna/entropy';
import { AGE_TIERS, ALL_BUILDING_CLASSES, ALL_RESOURCE_KEYS, type MatchParticipant } from '../dna/genomeTypes';
import { generateFactionTechTree, TECH_DOMAIN_LABELS } from '../dna/techTreeGenerator';
import { getPairKey, STANCE_LABELS, type DiplomacyWorldState, type DiplomaticRelationState } from './diplomacyAndTrade';
import type {
  BuildingEntity, CombatEffect, FactionRuntime, GameWorldState, ProjectileEntity, UnitEntity,
} from './gameState';
import { TileType, type GameMap } from './mapGen';
import { RAW_TRADABLE_GOODS, TRADABLE_GOODS, type WorldMarketState } from './marketSim';
import { SpatialHash } from './spatialHash';

const SAVE_VERSION = 1;
const MAP_GRIDS = ['tiles', 'blocked', 'roads', 'roadFaction', 'variant'] as const;
type SavedMap = Omit<GameMap, typeof MAP_GRIDS[number]> & Record<typeof MAP_GRIDS[number], number[]>;
type SavedParticipant = Omit<MatchParticipant, 'profile'>;
type SavedRuntime = Omit<FactionRuntime, 'techTree'>;
type SavedWorld = Omit<GameWorldState,
  'unitHash' | 'fogDirty' | 'fogGrid' | 'selectedUnitIds' | 'map' | 'factions' | 'factionRuntime'
> & {
  map: SavedMap;
  fogGrid: number[];
  selectedUnitIds: number[];
  factions: SavedParticipant[];
  factionRuntime: Record<string, SavedRuntime>;
};

type Check = (value: unknown) => boolean;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const number: Check = (value) => typeof value === 'number' && Number.isFinite(value);
const integer: Check = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const text: Check = (value) => typeof value === 'string';
const bool: Check = (value) => typeof value === 'boolean';

function shape<T>(fields: { [K in keyof T]-?: Check }): (value: unknown) => value is T {
  const entries = Object.entries<Check>(fields);
  return (value): value is T => isRecord(value) &&
    entries.every(([key, check]) => check(Object.hasOwn(value, key) ? value[key] : undefined));
}

const oneOf = (...choices: unknown[]): Check => (value) => choices.includes(value);
const arrayOf = (check: Check, length?: number): Check => (value) =>
  Array.isArray(value) && (length === undefined || value.length === length) && value.every(check);
const recordOf = (check: Check): Check => (value) => isRecord(value) && Object.values(value).every(check);
const namedValues = (keys: readonly string[], check: Check): Check => (value) =>
  isRecord(value) && keys.every((key) => Object.hasOwn(value, key) && check(value[key]));
const optional = (check: Check): Check => (value) => value === undefined || check(value);
const nullable = (check: Check): Check => (value) => value === null || check(value);
const intRange = (min: number, max: number): Check => (value) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;

const ages = oneOf(...AGE_TIERS);
const unitClass = oneOf('worker', 'vanguard', 'flanker', 'ranged', 'apex');
const targetKind = oneOf('unit', 'building');
const branch = oneOf('A', 'B');
const good = oneOf(...TRADABLE_GOODS);
const techDomain = oneOf(...Object.keys(TECH_DOMAIN_LABELS));
const position = shape<{ x: number; y: number }>({ x: number, y: number });
const cost: Check = (value) => isRecord(value) && Object.entries(value).every(
  ([key, amount]) => ALL_RESOURCE_KEYS.some((resource) => resource === key) && number(amount)
);

const participant = shape<SavedParticipant>({
  id: (value) => typeof value === 'string' && value.length > 0 && !Object.hasOwn(Object.prototype, value),
  label: text, isPlayer: bool, teamColor: text,
  dna: (value) => typeof value === 'string' && validateCIV48(value).valid,
});
const aiMemory = shape<SavedAiMemory>({
  lastWaveTick: integer, waveCount: integer, lastMarketTradeAt: number, lastProposalAt: number,
  lastRoadAt: number, lastUpgradeAt: number, roadCursor: integer,
});
const aiMemories = (value: unknown): value is Record<string, SavedAiMemory> =>
  isRecord(value) && Object.values(value).every(aiMemory);
const map = shape<SavedMap>({
  width: integer, height: integer, tileSize: integer, pixelWidth: integer, pixelHeight: integer,
  tiles: arrayOf(intRange(TileType.Grass, TileType.Rock)),
  blocked: arrayOf(oneOf(0, 1)), roads: arrayOf(oneOf(0, 1)),
  roadFaction: arrayOf(intRange(-1, 3)), variant: arrayOf(intRange(0, 255)),
  resources: arrayOf(shape<GameMap['resources'][number]>({
    id: integer, kind: oneOf(...RAW_TRADABLE_GOODS), tileX: integer, tileY: integer,
    x: number, y: number, radius: number, amount: number, maxAmount: number,
  })),
  spawns: arrayOf(shape<GameMap['spawns'][number]>({
    factionIndex: integer, tileX: integer, tileY: integer, x: number, y: number,
  })),
});

const unit = shape<UnitEntity>({
  id: integer, kind: oneOf('unit'), factionId: text, unitClass, name: text,
  x: number, y: number, radius: number, vx: number, vy: number, facing: number, speed: number,
  path: arrayOf(position), pathIndex: integer, moving: bool, hp: number, maxHp: number, visionTiles: number,
  selected: bool, order: oneOf('idle', 'move', 'gather', 'return', 'build', 'attack'),
  targetResourceId: nullable(integer), targetBuildingId: nullable(integer),
  carryKind: nullable(oneOf(...RAW_TRADABLE_GOODS)), carryAmount: number, carryCapacity: number,
  gatherRemainder: number, mutationPulse: number, workPulse: number, attackTargetId: nullable(integer),
  attackTargetKind: nullable(targetKind), attackCooldown: number, repathCooldown: number, idleTime: number,
  stealthed: bool, ambushReady: bool, chargeReady: bool, attackSwing: number, hitFlash: number,
});
const building = shape<BuildingEntity>({
  id: integer, kind: oneOf('building'), factionId: text, buildingClass: oneOf(...ALL_BUILDING_CLASSES),
  name: text, x: number, y: number, tileX: integer, tileY: integer, footprint: oneOf(1, 2, 3, 4),
  radius: number, hp: number, maxHp: number, visionTiles: number, selected: bool, isConstructed: bool,
  buildProgress: number, buildTime: number,
  trainQueue: arrayOf(shape<BuildingEntity['trainQueue'][number]>({
    id: integer, unitClass, name: text, cost, elapsed: number, totalTime: number,
  })),
  rallyPoint: nullable(position), mutationPulse: number, attackCooldown: number, attackTargetId: nullable(integer),
  hitFlash: number, houseTier: oneOf(1, 2, 3), buildingLevel: oneOf(1, 2, 3), doctrine: branch,
  nearbyHouses: number, upgradeProgress: number, needsMet: bool, hasMarketAura: bool, hasSchoolAura: bool,
  productionTimer: number, isOperating: bool, efficiency: number, taxPerSec: number,
});
const projectile = shape<ProjectileEntity>({
  id: integer, factionId: text, sourceId: integer,
  sourceClass: (value) => unitClass(value) || oneOf('tower', 'fort', 'nexus')(value),
  targetId: integer, targetKind, x: number, y: number, prevX: number, prevY: number,
  targetX: number, targetY: number, speed: number, damage: number, armorPierce: number,
  isCrit: bool, isAmbush: bool, color: text, radius: number, splashRadius: number,
  chainRemaining: integer, hitIds: arrayOf(integer),
});
const effect = shape<CombatEffect>({
  id: integer, kind: oneOf('slash', 'impact', 'lightning', 'nova', 'scan', 'floatText'),
  x: number, y: number, x2: optional(number), y2: optional(number), angle: optional(number),
  color: text, text: optional(text), radius: optional(number), age: number, duration: number,
});

const goodNumbers = namedValues(TRADABLE_GOODS, number);
const runtime = shape<SavedRuntime>({
  id: text, age: ages, resources: namedValues(ALL_RESOURCE_KEYS, number),
  happiness: number, popUsed: number, popCap: number, knowledgePerSec: number, tradeVolumeGold: number,
  ageUpgrade: nullable(shape<NonNullable<SavedRuntime['ageUpgrade']>>({
    targetAge: ages, cost, elapsed: number, totalTime: number,
  })),
  researchedTechs: recordOf(branch), techModifiers: namedValues(Object.keys(TECH_DOMAIN_LABELS), number),
  guestPatents: arrayOf(shape<SavedRuntime['guestPatents'][number]>({
    partnerFactionId: text, partnerFactionName: text, partnerTeamColor: text,
    nodeId: text, nodeName: text, codonCode: text, era: ages, branchName: text,
    effects: arrayOf(shape<SavedRuntime['guestPatents'][number]['effects'][number]>({
      domain: techDomain, percent: number,
    })),
  })),
  economyFlow: shape<SavedRuntime['economyFlow']>({
    netPerMin: goodNumbers, productionPerMin: goodNumbers, consumptionPerMin: goodNumbers,
    taxGoldPerMin: number, marketGoldPerMin: number, upkeepGoldPerMin: number, netGoldPerMin: number,
  }),
  flowAccumulator: shape<SavedRuntime['flowAccumulator']>({
    elapsed: number, produced: goodNumbers, consumed: goodNumbers, hasSamples: bool,
  }),
});
const market = shape<WorldMarketState>({
  sampleTimer: number, lastUpdatedAt: number, initialMapTotals: namedValues(RAW_TRADABLE_GOODS, number),
  goods: namedValues(TRADABLE_GOODS, shape<WorldMarketState['goods'][keyof WorldMarketState['goods']]>({
    key: good, basePrice: number, price: number, prevPrice: number, trend: oneOf('rising', 'stable', 'falling'),
    scarcityMultiplier: number, scarcityLevel: oneOf('abundant', 'balanced', 'scarce', 'critical'),
    demandScore: number, supplyScore: number, tradePressure: number, history: arrayOf(number),
  })),
});
const relation = shape<DiplomaticRelationState>({
  factionA: text, factionB: text, score: number, stance: oneOf(...Object.keys(STANCE_LABELS)), atWar: bool,
  treaties: shape<DiplomaticRelationState['treaties']>({
    nonAggression: bool, trade: bool, science: bool, alliance: bool, embargo: bool,
  }),
  factors: arrayOf(shape<DiplomaticRelationState['factors'][number]>({ id: text, label: text, delta: number })),
  actionDelta: number, tradeTripsCompleted: integer, lastGiftAt: number, truceUntil: number, warDeclaredAt: number,
  scienceDecodeTimer: number, tributeCooldownUntil: number,
  autoTradeRules: namedValues(TRADABLE_GOODS,
    shape<DiplomaticRelationState['autoTradeRules'][keyof DiplomaticRelationState['autoTradeRules']]>({
      good, autoExport: bool, exportThreshold: number, autoImport: bool, importThreshold: number,
    })),
});
const diplomacyToast = shape<NonNullable<DiplomacyWorldState['activeToast']>>({
  id: integer, factionId: text, factionName: text, teamColor: text, title: text, detail: text,
  kind: oneOf('peace', 'war', 'treaty', 'trade', 'tribute', 'science'), remaining: number,
});
const diplomacy = shape<DiplomacyWorldState>({
  relations: recordOf(relation),
  caravans: arrayOf(shape<DiplomacyWorldState['caravans'][number]>({
    id: integer, ownerFactionId: text, partnerFactionId: text, direction: oneOf('export', 'import'),
    phase: oneOf('outbound', 'returning'), good, amount: number, agreedGold: number, unitPrice: number,
    originBuildingId: integer, targetBuildingId: integer, originX: number, originY: number,
    targetX: number, targetY: number, x: number, y: number, facing: number, speed: number,
    path: arrayOf(position), pathIndex: integer, age: ages, teamColor: text, partnerColor: text,
    settled: bool, totalDist: number, traveledDist: number,
  })),
  pendingTributes: arrayOf(shape<DiplomacyWorldState['pendingTributes'][number]>({
    id: integer, fromFactionId: text, fromFactionName: text, fromTeamColor: text,
    goldAmount: number, createdAt: number, expiresAt: number, reason: text,
  })),
  pendingProposals: arrayOf(shape<DiplomacyWorldState['pendingProposals'][number]>({
    id: integer, kind: oneOf('trade_treaty', 'science_treaty', 'border_warning'),
    fromFactionId: text, fromFactionName: text, fromTeamColor: text, title: text, message: text,
    goldCost: number, acceptLabel: text, declineLabel: text, createdAt: number, expiresAt: number,
  })),
  activeToast: nullable(diplomacyToast), toastQueue: arrayOf(diplomacyToast),
  evalTimer: number, caravanDispatchTimer: number, nextCaravanId: integer,
  nextTributeId: integer, nextProposalId: integer, nextToastId: integer,
});

const decodeToast = shape<SavedWorld['decodeToastQueue'][number]>({
  id: integer, factionId: text, factionName: text, teamColor: text, message: text, codonRaw: text,
  chromosome: oneOf(1, 2, 3, 4), remaining: number,
});
const savedWorld = shape<SavedWorld>({
  seed: text, randomState: intRange(0, 0xffffffff), tick: integer, elapsedSeconds: number,
  mapWidth: integer, mapHeight: integer, factions: arrayOf(participant), playerFactionId: text, map,
  decryptedCodonsByFaction: recordOf(arrayOf(bool, 16)),
  units: arrayOf(unit), buildings: arrayOf(building), projectiles: arrayOf(projectile),
  combatEffects: arrayOf(effect), factionRuntime: recordOf(runtime),
  factionStats: recordOf(shape<SavedWorld['factionStats'][string]>({
    kills: integer, unitsLost: integer, unitsTrained: integer, buildingsBuilt: integer, buildingsDestroyed: integer,
  })),
  enemyIntel: recordOf(shape<SavedWorld['enemyIntel'][string]>({
    spottedAny: bool, spottedUnitClasses: arrayOf(text), spottedBuildingClasses: arrayOf(text),
    visualContactSeconds: number, combatSeconds: number, killsAgainst: integer,
    buildingsDamaged: integer, buildingsDestroyed: integer, spottedFort: bool, observedAges: arrayOf(ages),
  })),
  fogGrid: arrayOf(oneOf(0, 1, 2)), selectedUnitIds: arrayOf(integer), selectedBuildingId: nullable(integer),
  orderMarkers: arrayOf(shape<SavedWorld['orderMarkers'][number]>({
    id: integer, x: number, y: number, age: number, duration: number,
    kind: optional(oneOf('move', 'gather', 'build', 'rally', 'attack')),
  })),
  minimapAlerts: arrayOf(shape<SavedWorld['minimapAlerts'][number]>({
    x: number, y: number, age: number, duration: number,
  })),
  nextEntityId: integer, nextMarkerId: integer, nextQueueId: integer,
  nextProjectileId: integer, nextEffectId: integer, nextDecodeToastId: integer,
  mutationToast: nullable(shape<NonNullable<SavedWorld['mutationToast']>>({
    age: ages, title: text, detail: text, remaining: number,
  })),
  decodeToast: nullable(decodeToast), decodeToastQueue: arrayOf(decodeToast),
  gameSpeed: oneOf(0, 1, 2, 4), market, diplomacy,
  matchResult: nullable(oneOf('victory', 'defeat')),
  victoryRoute: nullable(oneOf('wonder', 'economic', 'diplomatic', 'military')),
  endlessMode: bool, matchEndedAt: nullable(number),
});

function hasConsistentWorld(world: SavedWorld, memories: Record<string, SavedAiMemory>): boolean {
  const { factions, map } = world;
  const area = map.width * map.height;
  if (!area || !map.tileSize || world.mapWidth !== map.width || world.mapHeight !== map.height ||
      map.pixelWidth !== map.width * map.tileSize || map.pixelHeight !== map.height * map.tileSize ||
      world.fogGrid.length !== area || MAP_GRIDS.some((key) => map[key].length !== area)) return false;

  const ids = new Set(factions.map(({ id }) => id));
  if (factions.length < 2 || factions.length > 4 || ids.size !== factions.length ||
      map.spawns.length !== factions.length || !ids.has(world.playerFactionId) ||
      !Object.keys(memories).every((id) => ids.has(id))) return false;
  for (const [index, { id }] of factions.entries()) {
    if (![world.factionRuntime, world.factionStats, world.enemyIntel, world.decryptedCodonsByFaction]
      .every((record) => Object.hasOwn(record, id)) || world.factionRuntime[id].id !== id) return false;
    for (const other of factions.slice(index + 1)) {
      if (!Object.hasOwn(world.diplomacy.relations, getPairKey(id, other.id))) return false;
    }
  }
  return [...world.units, ...world.buildings, ...world.projectiles].every(({ factionId }) => ids.has(factionId));
}

/** Snapshot simulation state. Camera, renderer caches and the fractional frame clock are rebuilt on load. */
export function exportSave(world: GameWorldState): string {
  const { unitHash, fogDirty, fogGrid, selectedUnitIds, map, factions, factionRuntime, ...state } = world;
  const saved: SavedWorld = {
    ...state,
    map: {
      ...map, tiles: Array.from(map.tiles), blocked: Array.from(map.blocked), roads: Array.from(map.roads),
      roadFaction: Array.from(map.roadFaction), variant: Array.from(map.variant),
    },
    factions: factions.map(({ profile, ...faction }) => faction),
    factionRuntime: Object.fromEntries(Object.entries(factionRuntime).map(([id, { techTree, ...runtime }]) => [id, runtime])),
    fogGrid: Array.from(fogGrid),
    selectedUnitIds: Array.from(selectedUnitIds),
  };
  return JSON.stringify({ version: SAVE_VERSION, world: saved, aiMemory: snapshotAiMemory(world) });
}

export function importSave(json: string): GameWorldState {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('De opgeslagen wedstrijd bevat ongeldige JSON.');
  }
  if (!isRecord(data) || !Object.hasOwn(data, 'version')) {
    throw new Error('Het opslagformaat ontbreekt.');
  }
  if (data.version !== SAVE_VERSION) {
    throw new Error('Deze versie van de opgeslagen wedstrijd wordt niet ondersteund.');
  }
  const saved = data.world;
  const memories = data.aiMemory;
  if (!savedWorld(saved) || !aiMemories(memories) || !hasConsistentWorld(saved, memories)) {
    throw new Error('De opgeslagen wedstrijd bevat ontbrekende of ongeldige velden.');
  }
  const factions = saved.factions.map((faction) => ({ ...faction, profile: buildFactionProfile(faction.dna) }));
  const map = saved.map;
  const unitHash = new SpatialHash<UnitEntity>();
  unitHash.rebuild(saved.units);
  const world: GameWorldState = {
    ...saved, factions, unitHash,
    factionRuntime: Object.fromEntries(factions.map(({ id, profile }) => [id, {
      ...saved.factionRuntime[id], techTree: generateFactionTechTree(profile),
    }])),
    map: {
      ...map, tiles: Uint8Array.from(map.tiles), blocked: Uint8Array.from(map.blocked),
      roads: Uint8Array.from(map.roads), roadFaction: Int8Array.from(map.roadFaction),
      variant: Uint8Array.from(map.variant),
    },
    fogGrid: Uint8Array.from(saved.fogGrid), fogDirty: true,
    selectedUnitIds: new Set(saved.selectedUnitIds),
  };
  restoreAiMemory(world, memories);
  return world;
}
