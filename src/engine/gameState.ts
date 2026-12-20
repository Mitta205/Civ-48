import {
  AgeTier,
  BuildingClass,
  GameSpeed,
  MatchParticipant,
  ResourceCost,
  ResourcePool,
  UnitClass,
  WorldState,
} from '../dna/genomeTypes';
import {
  FactionTechTree,
  TechBranchId,
  TechModifiers,
  createDefaultTechModifiers,
  generateFactionTechTree,
} from '../dna/techTreeGenerator';
import {
  GameMap,
  ResourceKind,
  TILE_SIZE,
  findNearestWalkableTile,
  generateMap,
  tileToWorldCenter,
  worldToTile,
} from './mapGen';
import { SpatialHash } from './spatialHash';
import { MovableUnit, computeFormationTargets, findPathAStar } from './pathfinding';
import {
  FactionEconomyFlow,
  FactionFlowAccumulator,
  MarketTradeAccess,
  WorldMarketState,
  cloneMarketState,
  createDefaultEconomyFlow,
  createDefaultFlowAccumulator,
  createInitialMarketState,
  getFactionMarketAccess,
} from './marketSim';
import {
  AdoptedGuestPatent,
  DiplomacyWorldState,
  HudDiplomacySnapshot,
  areFactionsAllied,
  createHudDiplomacySnapshot,
  createInitialDiplomacyState,
} from './diplomacyAndTrade';

export enum FogState {
  Unexplored = 0,
  Explored = 1,
  Visible = 2,
}

export type WorkerOrderType = 'idle' | 'move' | 'gather' | 'return' | 'build' | 'attack';

export interface ProductionItem {
  id: number;
  unitClass: UnitClass;
  name: string;
  cost: ResourceCost;
  elapsed: number;
  totalTime: number;
}

export interface AgeUpgradeTask {
  targetAge: AgeTier;
  cost: ResourceCost;
  elapsed: number;
  totalTime: number;
}

export interface MutationToast {
  age: AgeTier;
  title: string;
  detail: string;
  remaining: number;
}

export interface DecodeToast {
  id: number;
  factionId: string;
  factionName: string;
  teamColor: string;
  message: string;
  codonRaw: string;
  chromosome: 1 | 2 | 3 | 4;
  remaining: number;
}

export interface EnemyGeneticIntel {
  spottedAny: boolean;
  spottedUnitClasses: string[];
  spottedBuildingClasses: string[];
  visualContactSeconds: number;
  combatSeconds: number;
  killsAgainst: number;
  buildingsDamaged: number;
  buildingsDestroyed: number;
  spottedFort: boolean;
  observedAges: number[];
}

export interface ProjectileEntity {
  id: number;
  factionId: string;
  sourceId: number;
  sourceClass: UnitClass | 'tower' | 'fort' | 'nexus';
  targetId: number;
  targetKind: 'unit' | 'building';
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  targetX: number;
  targetY: number;
  speed: number;
  damage: number;
  armorPierce: number;
  isCrit: boolean;
  isAmbush: boolean;
  color: string;
  radius: number;
  splashRadius: number;
  chainRemaining: number;
  hitIds: number[];
}

export interface CombatEffect {
  id: number;
  kind: 'slash' | 'impact' | 'lightning' | 'nova' | 'scan' | 'floatText';
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  angle?: number;
  color: string;
  text?: string;
  radius?: number;
  age: number;
  duration: number;
}

export interface UnitEntity extends MovableUnit {
  kind: 'unit';
  factionId: string;
  unitClass: UnitClass;
  name: string;
  hp: number;
  maxHp: number;
  visionTiles: number;
  selected: boolean;
  order: WorkerOrderType;
  targetResourceId: number | null;
  targetBuildingId: number | null;
  carryKind: ResourceKind | null;
  carryAmount: number;
  carryCapacity: number;
  gatherRemainder: number;
  mutationPulse: number;
  workPulse: number;
  attackTargetId: number | null;
  attackTargetKind: 'unit' | 'building' | null;
  attackCooldown: number;
  repathCooldown: number;
  idleTime: number;
  stealthed: boolean;
  ambushReady: boolean;
  chargeReady: boolean;
  attackSwing: number;
  hitFlash: number;
}

export interface BuildingEntity {
  id: number;
  kind: 'building';
  factionId: string;
  buildingClass: BuildingClass;
  name: string;
  x: number;
  y: number;
  tileX: number;
  tileY: number;
  footprint: 1 | 2 | 3;
  radius: number;
  hp: number;
  maxHp: number;
  visionTiles: number;
  selected: boolean;
  isConstructed: boolean;
  buildProgress: number;
  buildTime: number;
  trainQueue: ProductionItem[];
  rallyPoint: { x: number; y: number } | null;
  mutationPulse: number;
  attackCooldown: number;
  attackTargetId: number | null;
  hitFlash: number;
  // Anno citybuilder, housing evolution, building tier & doctrine state
  houseTier: 1 | 2 | 3;
  buildingLevel: 1 | 2 | 3;
  doctrine: 'A' | 'B';
  nearbyHouses: number;
  upgradeProgress: number;
  needsMet: boolean;
  hasMarketAura: boolean;
  hasSchoolAura: boolean;
  productionTimer: number;
  isOperating: boolean;
  efficiency: number;
  taxPerSec: number;
}

export interface FactionRuntime {
  id: string;
  age: AgeTier;
  resources: ResourcePool;
  happiness: number; // 0..100
  popUsed: number;
  popCap: number;
  ageUpgrade: AgeUpgradeTask | null;
  knowledgePerSec: number;
  techTree: FactionTechTree;
  researchedTechs: Record<string, TechBranchId>;
  guestPatents: AdoptedGuestPatent[];
  techModifiers: TechModifiers;
  economyFlow: FactionEconomyFlow;
  flowAccumulator: FactionFlowAccumulator;
}

export interface MoveOrderMarker {
  id: number;
  x: number;
  y: number;
  age: number;
  duration: number;
  kind?: 'move' | 'gather' | 'build' | 'rally' | 'attack';
}

export type MatchResult = 'victory' | 'defeat' | null;

export interface FactionMatchStats {
  kills: number;
  unitsLost: number;
  unitsTrained: number;
  buildingsBuilt: number;
  buildingsDestroyed: number;
}

export interface MinimapAlert {
  x: number;
  y: number;
  age: number;
  duration: number;
}

export interface GameWorldState extends WorldState {
  playerFactionId: string;
  map: GameMap;
  units: UnitEntity[];
  buildings: BuildingEntity[];
  projectiles: ProjectileEntity[];
  combatEffects: CombatEffect[];
  unitHash: SpatialHash<UnitEntity>;
  factionRuntime: Record<string, FactionRuntime>;
  factionStats: Record<string, FactionMatchStats>;
  enemyIntel: Record<string, EnemyGeneticIntel>;
  fogGrid: Uint8Array;
  fogDirty: boolean;
  selectedUnitIds: Set<number>;
  selectedBuildingId: number | null;
  orderMarkers: MoveOrderMarker[];
  minimapAlerts: MinimapAlert[];
  nextEntityId: number;
  nextMarkerId: number;
  nextQueueId: number;
  nextProjectileId: number;
  nextEffectId: number;
  nextDecodeToastId: number;
  mutationToast: MutationToast | null;
  decodeToast: DecodeToast | null;
  decodeToastQueue: DecodeToast[];
  gameSpeed: GameSpeed;
  market: WorldMarketState;
  diplomacy: DiplomacyWorldState;
  matchResult: MatchResult;
  matchEndedAt: number | null;
}

export interface HudSelectedUnit {
  id: number;
  unitClass: UnitClass;
  name: string;
  hp: number;
  maxHp: number;
  speed: number;
  visionTiles: number;
  order: WorkerOrderType;
  carryKind: ResourceKind | null;
  carryAmount: number;
  carryCapacity: number;
  stealthed: boolean;
}

export interface HudQueueItem {
  id: number;
  unitClass: UnitClass;
  name: string;
  progress: number;
  remainingSeconds: number;
}

export interface HudSelectedBuilding {
  id: number;
  buildingClass: BuildingClass;
  name: string;
  hp: number;
  maxHp: number;
  visionTiles: number;
  isConstructed: boolean;
  buildProgress: number;
  trainQueue: HudQueueItem[];
  blockedByPop: boolean;
  houseTier: 1 | 2 | 3;
  buildingLevel: 1 | 2 | 3;
  doctrine: 'A' | 'B';
  nearbyHouses: number;
  upgradeProgress: number;
  needsMet: boolean;
  hasMarketAura: boolean;
  hasSchoolAura: boolean;
  isOperating: boolean;
  efficiency: number;
  taxPerSec: number;
}

export interface HudEnemyIntelSummary {
  factionId: string;
  decodedCount: number;
  spotted: boolean;
  combatSeconds: number;
  killsAgainst: number;
  age: AgeTier;
}

export interface HudFactionSummary {
  factionId: string;
  age: AgeTier;
  alive: boolean;
  unitsRemaining: number;
  buildingsRemaining: number;
  kills: number;
  unitsLost: number;
  unitsTrained: number;
  buildingsBuilt: number;
  buildingsDestroyed: number;
}

export interface HudSnapshot {
  elapsedSeconds: number;
  gameSpeed: GameSpeed;
  playerFactionId: string;
  playerFactionName: string;
  playerTeamColor: string;
  resources: ResourcePool;
  knowledgePerSec: number;
  researchedTechs: Record<string, TechBranchId>;
  techModifiers: TechModifiers;
  happiness: number;
  popUsed: number;
  popCap: number;
  age: AgeTier;
  ageUpgrade: {
    targetAge: AgeTier;
    progress: number;
    remainingSeconds: number;
  } | null;
  hasConstructedNexus: boolean;
  hasWorkerSelected: boolean;
  activeMutations: string[];
  mutationToast: MutationToast | null;
  decodeToast: DecodeToast | null;
  decryptedCodonsByFaction: Record<string, boolean[]>;
  enemyIntelByFaction: Record<string, HudEnemyIntelSummary>;
  zoom: number;
  exploredPercent: number;
  selectedUnits: HudSelectedUnit[];
  selectedBuilding: HudSelectedBuilding | null;
  market: WorldMarketState;
  economyFlow: FactionEconomyFlow;
  marketAccess: MarketTradeAccess;
  diplomacy: HudDiplomacySnapshot;
  matchResult: MatchResult;
  matchEndedAt: number | null;
  factionSummaries: Record<string, HudFactionSummary>;
}

export function toPixelsPerSecond(bpSpeed: number): number {
  const px = bpSpeed <= 20 ? bpSpeed * TILE_SIZE : bpSpeed;
  return Math.max(58, Math.min(240, px));
}

export function toVisionTiles(bpVision: number): number {
  const tiles = bpVision > 28 ? bpVision / TILE_SIZE : bpVision;
  return Math.max(4, Math.min(16, tiles));
}

export function unitRadiusForClass(unitClass: UnitClass): number {
  if (unitClass === 'apex') return 17;
  if (unitClass === 'worker') return 11;
  return 13;
}

export function computeCarryCapacity(carryCapacityBonus: number): number {
  return Math.max(6, Math.round(10 + carryCapacityBonus));
}

export function createWorldState(participants: MatchParticipant[]): GameWorldState {
  const seed = participants.map((p) => p.dna).join('|') + '|' + Date.now();
  const map = generateMap(participants.length, seed);
  const player = participants.find((p) => p.isPlayer) ?? participants[0];

  const decryptedCodonsByFaction: Record<string, boolean[]> = {};
  const factionRuntime: Record<string, FactionRuntime> = {};
  const factionStats: Record<string, FactionMatchStats> = {};
  const enemyIntel: Record<string, EnemyGeneticIntel> = {};
  const units: UnitEntity[] = [];
  const buildings: BuildingEntity[] = [];
  let nextEntityId = 1;

  for (let i = 0; i < participants.length; i++) {
    const p = participants[i];
    const spawn = map.spawns[i];
    const age1 = p.profile.ages[1];

    decryptedCodonsByFaction[p.id] = Array.from({ length: 16 }, () => p.isPlayer);
    factionStats[p.id] = {
      kills: 0,
      unitsLost: 0,
      unitsTrained: 0,
      buildingsBuilt: 0,
      buildingsDestroyed: 0,
    };
    enemyIntel[p.id] = {
      spottedAny: p.isPlayer,
      spottedUnitClasses: [],
      spottedBuildingClasses: [],
      visualContactSeconds: 0,
      combatSeconds: 0,
      killsAgainst: 0,
      buildingsDamaged: 0,
      buildingsDestroyed: 0,
      spottedFort: false,
      observedAges: [1],
    };
    factionRuntime[p.id] = {
      id: p.id,
      age: 1,
      resources: {
        food: 220,
        timber: 240,
        stone: 180,
        ore: 120,
        aether: 60,
        materials: 40,
        alloys: 0,
        consumerGoods: 25,
        gold: 150,
        knowledge: 0,
      },
      happiness: 72,
      popUsed: 5,
      popCap: age1.buildings.nexus.populationProvided || 10,
      ageUpgrade: null,
      knowledgePerSec: 0,
      techTree: generateFactionTechTree(p.profile),
      researchedTechs: {},
      guestPatents: [],
      techModifiers: createDefaultTechModifiers(),
      economyFlow: createDefaultEconomyFlow(),
      flowAccumulator: createDefaultFlowAccumulator(),
    };

    // Place starting Town Hall (Nexus) and mark 3x3 tile footprint blocked
    const nexusBp = age1.buildings.nexus;
    const nexusPos = tileToWorldCenter(spawn.tileX, spawn.tileY, map.tileSize);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bx = spawn.tileX + dx;
        const by = spawn.tileY + dy;
        if (bx >= 0 && by >= 0 && bx < map.width && by < map.height) {
          map.blocked[by * map.width + bx] = 1;
        }
      }
    }

    buildings.push({
      id: nextEntityId++,
      kind: 'building',
      factionId: p.id,
      buildingClass: 'nexus',
      name: nexusBp.name,
      x: nexusPos.x,
      y: nexusPos.y,
      tileX: spawn.tileX,
      tileY: spawn.tileY,
      footprint: 3,
      radius: 36,
      hp: nexusBp.hp,
      maxHp: nexusBp.hp,
      visionTiles: toVisionTiles(nexusBp.vision),
      selected: false,
      isConstructed: true,
      buildProgress: 1,
      buildTime: nexusBp.buildTime,
      trainQueue: [],
      rallyPoint: null,
      mutationPulse: 0,
      attackCooldown: 0,
      attackTargetId: null,
      hitFlash: 0,
      houseTier: 1,
      buildingLevel: 1,
      doctrine: 'A',
      nearbyHouses: 0,
      upgradeProgress: 0,
      needsMet: true,
      hasMarketAura: false,
      hasSchoolAura: false,
      productionTimer: 0,
      isOperating: true,
      efficiency: 1,
      taxPerSec: 0,
    });

    const toCenter = Math.atan2(map.height / 2 - spawn.tileY, map.width / 2 - spawn.tileX);
    const workerCap = computeCarryCapacity(age1.carryCapacityBonus);

    // Spawn 4 workers in an arc in front of the Nexus
    const workerBp = age1.units.worker;
    const workerOffsets = [-0.85, -0.28, 0.28, 0.85];
    for (let w = 0; w < 4; w++) {
      const angle = toCenter + workerOffsets[w];
      const rawTx = Math.round(spawn.tileX + Math.cos(angle) * 2.8);
      const rawTy = Math.round(spawn.tileY + Math.sin(angle) * 2.8);
      const tile = findNearestWalkableTile(map, rawTx, rawTy, 5) ?? { tx: spawn.tileX + 2, ty: spawn.tileY };
      const pos = tileToWorldCenter(tile.tx, tile.ty, map.tileSize);
      units.push({
        id: nextEntityId++,
        kind: 'unit',
        factionId: p.id,
        unitClass: 'worker',
        name: workerBp.name,
        x: pos.x,
        y: pos.y,
        vx: 0,
        vy: 0,
        facing: toCenter,
        radius: unitRadiusForClass('worker'),
        hp: workerBp.hp,
        maxHp: workerBp.hp,
        speed: toPixelsPerSecond(workerBp.speed),
        visionTiles: toVisionTiles(workerBp.vision),
        path: [],
        pathIndex: 0,
        moving: false,
        selected: false,
        order: 'idle',
        targetResourceId: null,
        targetBuildingId: null,
        carryKind: null,
        carryAmount: 0,
        carryCapacity: workerCap,
        gatherRemainder: 0,
        mutationPulse: 0,
        workPulse: 0,
        attackTargetId: null,
        attackTargetKind: null,
        attackCooldown: 0,
        repathCooldown: 0,
        idleTime: 0,
        stealthed: false,
        ambushReady: false,
        chargeReady: true,
        attackSwing: 0,
        hitFlash: 0,
      });
    }

    // Spawn 1 fast flanker scout ahead toward map center
    const flankerBp = age1.units.flanker;
    const scoutTx = Math.round(spawn.tileX + Math.cos(toCenter) * 4.2);
    const scoutTy = Math.round(spawn.tileY + Math.sin(toCenter) * 4.2);
    const scoutTile = findNearestWalkableTile(map, scoutTx, scoutTy, 6) ?? { tx: spawn.tileX + 3, ty: spawn.tileY };
    const scoutPos = tileToWorldCenter(scoutTile.tx, scoutTile.ty, map.tileSize);
    units.push({
      id: nextEntityId++,
      kind: 'unit',
      factionId: p.id,
      unitClass: 'flanker',
      name: flankerBp.name,
      x: scoutPos.x,
      y: scoutPos.y,
      vx: 0,
      vy: 0,
      facing: toCenter,
      radius: unitRadiusForClass('flanker'),
      hp: flankerBp.hp,
      maxHp: flankerBp.hp,
      speed: toPixelsPerSecond(flankerBp.speed),
      visionTiles: toVisionTiles(flankerBp.vision),
      path: [],
      pathIndex: 0,
      moving: false,
      selected: false,
      order: 'idle',
      targetResourceId: null,
      targetBuildingId: null,
      carryKind: null,
      carryAmount: 0,
      carryCapacity: 0,
      gatherRemainder: 0,
      mutationPulse: 0,
      workPulse: 0,
      attackTargetId: null,
      attackTargetKind: null,
      attackCooldown: 0,
      repathCooldown: 0,
      idleTime: 0,
      stealthed: false,
      ambushReady: false,
      chargeReady: true,
      attackSwing: 0,
      hitFlash: 0,
    });
  }

  const unitHash = new SpatialHash<UnitEntity>(96);
  unitHash.rebuild(units);

  const state: GameWorldState = {
    tick: 0,
    elapsedSeconds: 0,
    mapWidth: map.width,
    mapHeight: map.height,
    factions: participants,
    decryptedCodonsByFaction,
    playerFactionId: player.id,
    map,
    units,
    buildings,
    projectiles: [],
    combatEffects: [],
    unitHash,
    factionRuntime,
    factionStats,
    enemyIntel,
    fogGrid: new Uint8Array(map.width * map.height),
    fogDirty: true,
    selectedUnitIds: new Set<number>(),
    selectedBuildingId: null,
    orderMarkers: [],
    minimapAlerts: [],
    nextEntityId,
    nextMarkerId: 1,
    nextQueueId: 1,
    nextProjectileId: 1,
    nextEffectId: 1,
    nextDecodeToastId: 1,
    mutationToast: null,
    decodeToast: null,
    decodeToastQueue: [],
    gameSpeed: 1,
    market: createInitialMarketState(map),
    diplomacy: createInitialDiplomacyState(participants),
    matchResult: null,
    matchEndedAt: null,
  };

  updateFogOfWar(state);
  return state;
}

export function hasVitalBuildings(state: GameWorldState, factionId: string): boolean {
  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i];
    if (
      b.factionId === factionId &&
      b.hp > 0 &&
      (b.buildingClass === 'nexus' || b.buildingClass === 'barracks' || b.buildingClass === 'fort')
    ) {
      return true;
    }
  }
  return false;
}

export function checkMatchOutcome(state: GameWorldState): boolean {
  if (state.matchResult !== null) return false;

  const playerAlive = hasVitalBuildings(state, state.playerFactionId);
  if (!playerAlive) {
    state.matchResult = 'defeat';
  } else {
    const anyEnemyAlive = state.factions.some(
      (f) => !f.isPlayer && hasVitalBuildings(state, f.id)
    );
    if (!anyEnemyAlive) {
      state.matchResult = 'victory';
    }
  }

  if (state.matchResult !== null) {
    state.matchEndedAt = state.elapsedSeconds;
    for (const f of state.factions) {
      state.decryptedCodonsByFaction[f.id] = Array.from({ length: 16 }, () => true);
    }
    state.fogGrid.fill(FogState.Visible);
    state.fogDirty = true;
    return true;
  }
  return false;
}

function revealCircle(fog: Uint8Array, width: number, height: number, cx: number, cy: number, radiusTiles: number) {
  const rCeil = Math.ceil(radiusTiles);
  const r2 = radiusTiles * radiusTiles;
  const minY = Math.max(0, cy - rCeil);
  const maxY = Math.min(height - 1, cy + rCeil);
  const minX = Math.max(0, cx - rCeil);
  const maxX = Math.min(width - 1, cx + rCeil);

  for (let ty = minY; ty <= maxY; ty++) {
    const dy = ty - cy;
    const rowOffset = ty * width;
    for (let tx = minX; tx <= maxX; tx++) {
      const dx = tx - cx;
      if (dx * dx + dy * dy <= r2) {
        fog[rowOffset + tx] = FogState.Visible;
      }
    }
  }
}

export function updateFogOfWar(state: GameWorldState): void {
  const fog = state.fogGrid;
  const w = state.mapWidth;
  const h = state.mapHeight;

  // Demote active vision -> explored memory
  for (let i = 0; i < fog.length; i++) {
    if (fog[i] === FogState.Visible) fog[i] = FogState.Explored;
  }

  const player = state.factions.find((f) => f.id === state.playerFactionId);
  const hasEcoVision = Boolean(
    player?.profile.resonances.some((r) => r.effectKey === 'eco_vision')
  );

  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i];
    if (b.hp <= 0) continue;
    const isPlayerOwn = b.factionId === state.playerFactionId;
    const isAlly = !isPlayerOwn && areFactionsAllied(state, state.playerFactionId, b.factionId);
    if (!isPlayerOwn && !isAlly) continue;
    const ecoBoost =
      isPlayerOwn && hasEcoVision && (b.buildingClass === 'nexus' || b.buildingClass === 'house')
        ? 1.2
        : 1;
    revealCircle(fog, w, h, b.tileX, b.tileY, b.visionTiles * ecoBoost);
  }

  for (let i = 0; i < state.units.length; i++) {
    const u = state.units[i];
    if (u.hp <= 0) continue;
    if (
      u.factionId !== state.playerFactionId &&
      !areFactionsAllied(state, state.playerFactionId, u.factionId)
    ) {
      continue;
    }
    const tile = worldToTile(u.x, u.y, state.map.tileSize);
    revealCircle(fog, w, h, tile.tx, tile.ty, u.visionTiles);
  }

  // Reveal around active player trade caravans
  for (let i = 0; i < state.diplomacy.caravans.length; i++) {
    const c = state.diplomacy.caravans[i];
    if (c.ownerFactionId !== state.playerFactionId) continue;
    const tile = worldToTile(c.x, c.y, state.map.tileSize);
    revealCircle(fog, w, h, tile.tx, tile.ty, 4.5);
  }

  state.fogDirty = true;
}

export function getFogAtWorld(state: GameWorldState, x: number, y: number): FogState {
  const { tx, ty } = worldToTile(x, y, state.map.tileSize);
  if (tx < 0 || ty < 0 || tx >= state.mapWidth || ty >= state.mapHeight) {
    return FogState.Unexplored;
  }
  return state.fogGrid[ty * state.mapWidth + tx] as FogState;
}

export function clearSelection(state: GameWorldState): void {
  for (const u of state.units) u.selected = false;
  for (const b of state.buildings) b.selected = false;
  state.selectedUnitIds.clear();
  state.selectedBuildingId = null;
}

export function selectAtPoint(
  state: GameWorldState,
  worldX: number,
  worldY: number,
  additive: boolean
): void {
  let hitUnit: UnitEntity | null = null;
  let bestDist = Infinity;

  for (const u of state.units) {
    if (u.factionId !== state.playerFactionId || u.hp <= 0) continue;
    const d = Math.hypot(u.x - worldX, u.y - worldY);
    if (d <= u.radius + 9 && d < bestDist) {
      bestDist = d;
      hitUnit = u;
    }
  }

  if (hitUnit) {
    if (!additive) {
      clearSelection(state);
      hitUnit.selected = true;
      state.selectedUnitIds.add(hitUnit.id);
    } else {
      state.selectedBuildingId = null;
      for (const b of state.buildings) b.selected = false;
      if (state.selectedUnitIds.has(hitUnit.id)) {
        hitUnit.selected = false;
        state.selectedUnitIds.delete(hitUnit.id);
      } else {
        hitUnit.selected = true;
        state.selectedUnitIds.add(hitUnit.id);
      }
    }
    return;
  }

  // Otherwise check player buildings
  let hitBuilding: BuildingEntity | null = null;
  for (const b of state.buildings) {
    if (b.factionId !== state.playerFactionId || b.hp <= 0) continue;
    if (Math.hypot(b.x - worldX, b.y - worldY) <= b.radius + 8) {
      hitBuilding = b;
      break;
    }
  }

  clearSelection(state);
  if (hitBuilding) {
    hitBuilding.selected = true;
    state.selectedBuildingId = hitBuilding.id;
  }
}

export function selectUnitsOfClassInView(
  state: GameWorldState,
  worldX: number,
  worldY: number,
  viewMinX: number,
  viewMinY: number,
  viewMaxX: number,
  viewMaxY: number
): void {
  const clicked = state.units.find(
    (u) =>
      u.factionId === state.playerFactionId &&
      u.hp > 0 &&
      Math.hypot(u.x - worldX, u.y - worldY) <= u.radius + 10
  );
  if (!clicked) return;

  clearSelection(state);
  for (const u of state.units) {
    if (
      u.factionId === state.playerFactionId &&
      u.unitClass === clicked.unitClass &&
      u.x >= viewMinX &&
      u.x <= viewMaxX &&
      u.y >= viewMinY &&
      u.y <= viewMaxY
    ) {
      u.selected = true;
      state.selectedUnitIds.add(u.id);
    }
  }
}

export function selectInBox(
  state: GameWorldState,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  additive: boolean
): void {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);

  if (!additive) {
    clearSelection(state);
  } else {
    state.selectedBuildingId = null;
    for (const b of state.buildings) b.selected = false;
  }

  const hits = state.unitHash.queryRect(minX, minY, maxX, maxY);
  for (const u of hits) {
    if (u.factionId !== state.playerFactionId || u.hp <= 0) continue;
    if (u.x >= minX && u.x <= maxX && u.y >= minY && u.y <= maxY) {
      u.selected = true;
      state.selectedUnitIds.add(u.id);
    }
  }
}

export function issueMoveOrder(state: GameWorldState, worldX: number, worldY: number): boolean {
  const selected = state.units.filter(
    (u) => u.factionId === state.playerFactionId && u.selected && u.hp > 0
  );
  if (selected.length === 0) return false;

  const clampedX = Math.max(TILE_SIZE, Math.min(state.map.pixelWidth - TILE_SIZE, worldX));
  const clampedY = Math.max(TILE_SIZE, Math.min(state.map.pixelHeight - TILE_SIZE, worldY));
  const targets = computeFormationTargets(state.map, clampedX, clampedY, selected.length, 30);

  for (let i = 0; i < selected.length; i++) {
    const u = selected[i];
    u.order = 'move';
    u.targetResourceId = null;
    u.targetBuildingId = null;
    u.attackTargetId = null;
    u.attackTargetKind = null;
    const target = targets[i];
    const path = findPathAStar(state.map, u.x, u.y, target.x, target.y, 1200);
    if (path.length > 0) {
      u.path = path;
      u.pathIndex = 0;
      u.moving = true;
    }
  }

  state.orderMarkers.push({
    id: state.nextMarkerId++,
    x: clampedX,
    y: clampedY,
    age: 0,
    duration: 0.65,
    kind: 'move',
  });
  return true;
}

export function createHudSnapshot(state: GameWorldState, zoom: number): HudSnapshot {
  const player = state.factions.find((f) => f.id === state.playerFactionId) ?? state.factions[0];
  const runtime = state.factionRuntime[player.id];
  const ageMod = player.profile.ages[runtime.age];

  let explored = 0;
  const fog = state.fogGrid;
  for (let i = 0; i < fog.length; i++) {
    if (fog[i] > FogState.Unexplored) explored++;
  }

  let hasWorkerSelected = false;
  const selectedUnits: HudSelectedUnit[] = [];
  for (const u of state.units) {
    if (u.selected && u.hp > 0) {
      if (u.unitClass === 'worker') hasWorkerSelected = true;
      selectedUnits.push({
        id: u.id,
        unitClass: u.unitClass,
        name: u.name,
        hp: Math.round(u.hp),
        maxHp: Math.round(u.maxHp),
        speed: Math.round(u.speed),
        visionTiles: Number(u.visionTiles.toFixed(1)),
        order: u.order,
        carryKind: u.carryKind,
        carryAmount: Math.floor(u.carryAmount),
        carryCapacity: u.carryCapacity,
        stealthed: u.stealthed,
      });
    }
  }

  let selectedBuilding: HudSelectedBuilding | null = null;
  if (state.selectedBuildingId !== null) {
    const b = state.buildings.find((item) => item.id === state.selectedBuildingId);
    if (b) {
      const blockedByPop =
        b.trainQueue.length > 0 &&
        b.trainQueue[0].elapsed >= b.trainQueue[0].totalTime &&
        runtime.popUsed >= runtime.popCap;
      selectedBuilding = {
        id: b.id,
        buildingClass: b.buildingClass,
        name: b.name,
        hp: Math.round(b.hp),
        maxHp: Math.round(b.maxHp),
        visionTiles: Number(b.visionTiles.toFixed(1)),
        isConstructed: b.isConstructed,
        buildProgress: b.buildProgress,
        trainQueue: b.trainQueue.map((q) => ({
          id: q.id,
          unitClass: q.unitClass,
          name: q.name,
          progress: q.totalTime > 0 ? Math.min(1, q.elapsed / q.totalTime) : 1,
          remainingSeconds: Math.max(0, Math.ceil(q.totalTime - q.elapsed)),
        })),
        blockedByPop,
        houseTier: b.houseTier,
        buildingLevel: b.buildingLevel,
        doctrine: b.doctrine,
        nearbyHouses: b.nearbyHouses,
        upgradeProgress: b.upgradeProgress,
        needsMet: b.needsMet,
        hasMarketAura: b.hasMarketAura,
        hasSchoolAura: b.hasSchoolAura,
        isOperating: b.isOperating,
        efficiency: b.efficiency,
        taxPerSec: Number(b.taxPerSec.toFixed(2)),
      };
    }
  }

  const hasConstructedNexus = state.buildings.some(
    (b) => b.factionId === player.id && b.buildingClass === 'nexus' && b.isConstructed && b.hp > 0
  );

  // Build concise list of active DNA mutations for top HUD
  const activeMutations: string[] = [];
  if (runtime.age === 1) {
    activeMutations.push('Pos0 Dominant 100%');
  } else if (runtime.age === 2) {
    activeMutations.push('Pos1 Modulator 50%');
  } else if (runtime.age === 3) {
    activeMutations.push('Pos1 Modulator 100%');
  } else if (runtime.age === 4) {
    const latent = ageMod.awakenedLatentBases.slice(0, 3).join('/');
    activeMutations.push(latent ? `Pos2 50% (${latent})` : 'Pos2 Latent 50%');
  } else {
    const latent = ageMod.awakenedLatentBases.slice(0, 3).join('/');
    activeMutations.push(latent ? `Pos2 100% (${latent})` : 'Pos2 Latent 100%');
  }
  for (const res of player.profile.resonances.slice(0, 2)) {
    activeMutations.push(`${res.base}+${res.base} ${res.name}`);
  }
  if (player.profile.culture.id !== 'balanced_domain') {
    activeMutations.push(player.profile.culture.label);
  }
  if (runtime.age >= 3) {
    activeMutations.push(`Apex: ${player.profile.apexTrait.title}`);
  }

  const decryptedCodonsByFaction: Record<string, boolean[]> = {};
  const enemyIntelByFaction: Record<string, HudEnemyIntelSummary> = {};
  const factionSummaries: Record<string, HudFactionSummary> = {};
  for (const f of state.factions) {
    const mask = state.decryptedCodonsByFaction[f.id] ?? Array.from({ length: 16 }, () => f.isPlayer);
    decryptedCodonsByFaction[f.id] = [...mask];
    const intel = state.enemyIntel[f.id];
    const fRuntime = state.factionRuntime[f.id];
    const stats = state.factionStats[f.id];
    enemyIntelByFaction[f.id] = {
      factionId: f.id,
      decodedCount: mask.filter(Boolean).length,
      spotted: Boolean(intel?.spottedAny),
      combatSeconds: intel ? Math.floor(intel.combatSeconds) : 0,
      killsAgainst: intel?.killsAgainst ?? 0,
      age: fRuntime?.age ?? 1,
    };
    factionSummaries[f.id] = {
      factionId: f.id,
      age: fRuntime?.age ?? 1,
      alive: hasVitalBuildings(state, f.id),
      unitsRemaining: state.units.filter((u) => u.factionId === f.id && u.hp > 0).length,
      buildingsRemaining: state.buildings.filter((b) => b.factionId === f.id && b.hp > 0).length,
      kills: stats?.kills ?? 0,
      unitsLost: stats?.unitsLost ?? 0,
      unitsTrained: stats?.unitsTrained ?? 0,
      buildingsBuilt: stats?.buildingsBuilt ?? 0,
      buildingsDestroyed: stats?.buildingsDestroyed ?? 0,
    };
  }

  return {
    elapsedSeconds: state.elapsedSeconds,
    gameSpeed: state.gameSpeed,
    playerFactionId: player.id,
    playerFactionName: player.profile.factionName,
    playerTeamColor: player.teamColor,
    resources: {
      food: Math.floor(runtime.resources.food),
      timber: Math.floor(runtime.resources.timber),
      stone: Math.floor(runtime.resources.stone),
      ore: Math.floor(runtime.resources.ore),
      aether: Math.floor(runtime.resources.aether),
      materials: Math.floor(runtime.resources.materials),
      alloys: Math.floor(runtime.resources.alloys),
      consumerGoods: Math.floor(runtime.resources.consumerGoods),
      gold: Math.floor(runtime.resources.gold),
      knowledge: Math.floor(runtime.resources.knowledge),
    },
    knowledgePerSec: Number(runtime.knowledgePerSec.toFixed(2)),
    researchedTechs: { ...runtime.researchedTechs },
    techModifiers: { ...runtime.techModifiers },
    happiness: Math.round(runtime.happiness),
    popUsed: runtime.popUsed,
    popCap: runtime.popCap,
    age: runtime.age,
    ageUpgrade: runtime.ageUpgrade
      ? {
          targetAge: runtime.ageUpgrade.targetAge,
          progress: Math.min(1, runtime.ageUpgrade.elapsed / runtime.ageUpgrade.totalTime),
          remainingSeconds: Math.max(
            0,
            Math.ceil(runtime.ageUpgrade.totalTime - runtime.ageUpgrade.elapsed)
          ),
        }
      : null,
    hasConstructedNexus,
    hasWorkerSelected,
    activeMutations,
    mutationToast: state.mutationToast ? { ...state.mutationToast } : null,
    decodeToast: state.decodeToast ? { ...state.decodeToast } : null,
    decryptedCodonsByFaction,
    enemyIntelByFaction,
    zoom,
    exploredPercent: Math.round((explored / fog.length) * 100),
    selectedUnits,
    selectedBuilding,
    market: cloneMarketState(state.market),
    economyFlow: {
      ...runtime.economyFlow,
      netPerMin: { ...runtime.economyFlow.netPerMin },
      productionPerMin: { ...runtime.economyFlow.productionPerMin },
      consumptionPerMin: { ...runtime.economyFlow.consumptionPerMin },
    },
    marketAccess: getFactionMarketAccess(state, player.id),
    diplomacy: createHudDiplomacySnapshot(state),
    matchResult: state.matchResult,
    matchEndedAt: state.matchEndedAt,
    factionSummaries,
  };
}
