import {
  ALL_RESOURCE_KEYS,
  AgeTier,
  BuildingBlueprint,
  BuildingClass,
  FactionProfile,
  ResourceCost,
  ResourcePool,
  UnitBlueprint,
  UnitClass,
} from '../dna/genomeTypes';
import {
  ResourceKind,
  ResourceNode,
  TILE_SIZE,
  TileType,
  findNearestWalkableTile,
  tileToWorldCenter,
  worldToTile,
} from './mapGen';
import { findPathAStar } from './pathfinding';
import {
  BuildingEntity,
  FogState,
  GameWorldState,
  UnitEntity,
  computeCarryCapacity,
  issueMoveOrder,
  toPixelsPerSecond,
  toVisionTiles,
  unitRadiusForClass,
} from './gameState';
import { issueAttackOrder, onFactionAgeTransition } from './combat';
import {
  getActiveDoctrineSpec,
  getBuildingLevelHpMult,
  getBuildingLevelName,
  getBuildingLevelOutputMult,
  stepSchoolKnowledgeGeneration,
} from './researchSystem';
import {
  getBuildingBaseUpkeepPerMin,
  recordConsumptionFlow,
  recordProductionFlow,
  stepMarketSimulation,
} from './marketSim';

export const TRAINABLE_UNITS_BY_BUILDING: Record<BuildingClass, readonly UnitClass[]> = {
  nexus: ['worker'],
  barracks: ['vanguard', 'flanker', 'ranged'],
  fort: ['apex'],
  house: [],
  road: [],
  monument: [],
  farm: [],
  lumberCamp: [],
  quarryMine: [],
  workshop: [],
  foundry: [],
  artisan: [],
  school: [],
  market: [],
  tower: [],
};

export const BUILDING_FOOTPRINT: Record<BuildingClass, 1 | 2 | 3 | 4> = {
  monument: 4,
  nexus: 3,
  fort: 3,
  market: 3,
  foundry: 3,
  barracks: 2,
  house: 2,
  farm: 2,
  lumberCamp: 2,
  quarryMine: 2,
  workshop: 2,
  artisan: 2,
  school: 2,
  tower: 2,
  road: 1,
};

export const BUILDING_RADIUS: Record<BuildingClass, number> = {
  monument: 50,
  nexus: 36,
  fort: 36,
  market: 34,
  foundry: 34,
  barracks: 28,
  house: 25,
  farm: 26,
  lumberCamp: 26,
  quarryMine: 26,
  workshop: 26,
  artisan: 26,
  school: 27,
  tower: 24,
  road: 14,
};

export const AURA_RADIUS_TILES = 9;
export const MAX_TRAIN_QUEUE = 5;

const DROP_OFF_CLASSES = new Set<BuildingClass>([
  'nexus',
  'market',
  'farm',
  'lumberCamp',
  'quarryMine',
]);

export function houseTierLabel(tier: 1 | 2 | 3): string {
  if (tier === 3) return 'Residentie (T3)';
  if (tier === 2) return 'Burgerhuis (T2)';
  return 'Hut (T1)';
}

const AGE_UPGRADE_BASE: Record<2 | 3 | 4 | 5, { cost: ResourceCost; duration: number }> = {
  2: {
    cost: { food: 160, timber: 140, stone: 100, materials: 40, gold: 80 },
    duration: 10,
  },
  3: {
    cost: { food: 220, stone: 150, materials: 85, consumerGoods: 40, gold: 180, knowledge: 50 },
    duration: 13,
  },
  4: {
    cost: {
      stone: 190,
      materials: 120,
      alloys: 65,
      consumerGoods: 70,
      aether: 85,
      gold: 300,
      knowledge: 130,
    },
    duration: 16,
  },
  5: {
    cost: {
      materials: 170,
      alloys: 120,
      consumerGoods: 100,
      aether: 165,
      gold: 480,
      knowledge: 240,
    },
    duration: 20,
  },
};

export interface AgeUpgradeInfo {
  targetAge: AgeTier;
  cost: ResourceCost;
  duration: number;
  unlockSummary: string;
}

export interface PlacementEvaluation {
  valid: boolean;
  reason: string | null;
  buildingClass: BuildingClass;
  tileX: number;
  tileY: number;
  footprint: 1 | 2 | 3 | 4;
  tiles: Array<{ tx: number; ty: number }>;
  worldX: number;
  worldY: number;
  radius: number;
}

export function getBuildingUnlockAge(bp: BuildingBlueprint): AgeTier {
  if (bp.buildingClass === 'monument') {
    return 5;
  }
  if (bp.buildingClass === 'fort' || bp.buildingClass === 'foundry') {
    return Math.max(3, bp.unlockAge) as AgeTier;
  }
  if (bp.buildingClass === 'artisan' || bp.buildingClass === 'tower') {
    return Math.max(2, bp.unlockAge) as AgeTier;
  }
  return bp.unlockAge;
}

export function getUnitUnlockAge(bp: UnitBlueprint): AgeTier {
  return bp.unitClass === 'apex' ? (Math.max(3, bp.unlockAge) as AgeTier) : bp.unlockAge;
}

export function canAfford(resources: ResourcePool, cost: ResourceCost): boolean {
  for (const key of ALL_RESOURCE_KEYS) {
    const need = cost[key] ?? 0;
    if (need > 0 && resources[key] < need) return false;
  }
  return true;
}

function deductCost(resources: ResourcePool, cost: ResourceCost): void {
  for (const key of ALL_RESOURCE_KEYS) {
    const need = cost[key] ?? 0;
    if (need > 0) {
      resources[key] = Math.max(0, resources[key] - need);
    }
  }
}

function refundCost(resources: ResourcePool, cost: ResourceCost): void {
  for (const key of ALL_RESOURCE_KEYS) {
    const need = cost[key] ?? 0;
    if (need > 0) {
      resources[key] += need;
    }
  }
}

export function getNextAgeUpgradeInfo(
  profile: FactionProfile,
  currentAge: AgeTier
): AgeUpgradeInfo | null {
  if (currentAge >= 5) return null;
  const targetAge = (currentAge + 1) as 2 | 3 | 4 | 5;
  const spec = AGE_UPGRADE_BASE[targetAge];
  const mult = profile.ages[currentAge].ageUpgradeCostMult || 1;
  const cost: ResourceCost = {};
  for (const key of ALL_RESOURCE_KEYS) {
    const val = spec.cost[key];
    if (val && val > 0) {
      cost[key] = Math.round(val * mult);
    }
  }

  const nextMod = profile.ages[targetAge];
  let unlockSummary = '';
  if (targetAge === 2) {
    unlockSummary = 'Bronstijd · Pos1 (50%) · Ontgrendelt Ambachtshuis, School & Grindwegen';
  } else if (targetAge === 3) {
    unlockSummary = 'Middeleeuwen · Pos1 (100%) · Ontgrendelt Smelterij, Fort & Kasseien';
  } else if (targetAge === 4) {
    const latent = nextMod.awakenedLatentBases.slice(0, 3).join('/');
    unlockSummary = `Industrieel · Ontwaakt Pos2 (${latent || 'Latent'} 50%) · Zware Industrie`;
  } else {
    const latent = nextMod.awakenedLatentBases.slice(0, 3).join('/');
    unlockSummary = `Modern · Volledige Pos2-evolutie (${latent || 'Latent'} 100%)`;
  }

  return { targetAge, cost, duration: spec.duration, unlockSummary };
}

export function recalculatePopulation(state: GameWorldState, factionId: string): void {
  const runtime = state.factionRuntime[factionId];
  const faction = state.factions.find((f) => f.id === factionId);
  if (!runtime || !faction) return;

  const ageMod = faction.profile.ages[runtime.age];
  let popUsed = 0;
  for (const u of state.units) {
    if (u.factionId === factionId && u.hp > 0) popUsed++;
  }

  let popCap = 0;
  for (const b of state.buildings) {
    if (b.factionId !== factionId || b.hp <= 0 || !b.isConstructed) continue;
    const bp = ageMod.buildings[b.buildingClass];
    if (b.buildingClass === 'nexus') {
      popCap += bp.populationProvided > 0 ? bp.populationProvided : 10;
    } else if (b.buildingClass === 'house') {
      const basePop = bp.populationProvided > 0 ? bp.populationProvided : 6;
      const tierBonus = b.houseTier === 3 ? 9 : b.houseTier === 2 ? 4 : 0;
      popCap += basePop + tierBonus;
    } else if (bp.populationProvided > 0) {
      popCap += bp.populationProvided;
    }
  }

  runtime.popUsed = popUsed;
  runtime.popCap = Math.min(250, popCap);
}

function getFootprintTiles(
  tileX: number,
  tileY: number,
  footprint: 1 | 2 | 3 | 4
): Array<{ tx: number; ty: number }> {
  const tiles: Array<{ tx: number; ty: number }> = [];
  if (footprint === 1) {
    tiles.push({ tx: tileX, ty: tileY });
  } else if (footprint === 4) {
    for (let dy = -1; dy <= 2; dy++) {
      for (let dx = -1; dx <= 2; dx++) {
        tiles.push({ tx: tileX + dx, ty: tileY + dy });
      }
    }
  } else if (footprint === 3) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        tiles.push({ tx: tileX + dx, ty: tileY + dy });
      }
    }
  } else {
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = 0; dx <= 1; dx++) {
        tiles.push({ tx: tileX + dx, ty: tileY + dy });
      }
    }
  }
  return tiles;
}

export function evaluateBuildingPlacement(
  state: GameWorldState,
  factionId: string,
  buildingClass: BuildingClass,
  worldX: number,
  worldY: number
): PlacementEvaluation {
  const faction = state.factions.find((f) => f.id === factionId);
  const runtime = state.factionRuntime[factionId];
  const footprint = BUILDING_FOOTPRINT[buildingClass];
  const radius = BUILDING_RADIUS[buildingClass];
  const isEvenFootprint = footprint === 2 || footprint === 4;

  const tileX = isEvenFootprint
    ? Math.floor(worldX / TILE_SIZE - 0.5)
    : Math.floor(worldX / TILE_SIZE);
  const tileY = isEvenFootprint
    ? Math.floor(worldY / TILE_SIZE - 0.5)
    : Math.floor(worldY / TILE_SIZE);

  const center = isEvenFootprint
    ? { x: (tileX + 1) * TILE_SIZE, y: (tileY + 1) * TILE_SIZE }
    : tileToWorldCenter(tileX, tileY, TILE_SIZE);

  const tiles = getFootprintTiles(tileX, tileY, footprint);

  const fail = (reason: string): PlacementEvaluation => ({
    valid: false,
    reason,
    buildingClass,
    tileX,
    tileY,
    footprint,
    tiles,
    worldX: center.x,
    worldY: center.y,
    radius,
  });

  if (!faction || !runtime) return fail('Onbekend volk');

  const bp = faction.profile.ages[runtime.age].buildings[buildingClass];
  const unlockAge = getBuildingUnlockAge(bp);
  if (runtime.age < unlockAge) {
    return fail(`Vereist Tijdperk ${unlockAge}`);
  }
  if (
    buildingClass === 'monument' &&
    state.buildings.some((b) => b.factionId === factionId && b.buildingClass === 'monument' && b.hp > 0)
  ) {
    return fail('Al 1 DNA-Wereldwonder aanwezig');
  }

  for (const t of tiles) {
    if (t.tx <= 0 || t.ty <= 0 || t.tx >= state.mapWidth - 1 || t.ty >= state.mapHeight - 1) {
      return fail('Buiten kaart');
    }
    const idx = t.ty * state.mapWidth + t.tx;
    if (factionId === state.playerFactionId && state.fogGrid[idx] === FogState.Unexplored) {
      return fail('Onverkend gebied');
    }
    if (state.map.blocked[idx] !== 0) {
      return fail('Terrein geblokkeerd');
    }
    if (buildingClass === 'road' && state.map.roads[idx] > 0) {
      return fail('Hier ligt al een weg');
    }
    if (buildingClass !== 'road' && state.map.roads[idx] > 0) {
      return fail('Gebouw kan niet op een weg');
    }
  }

  for (const res of state.map.resources) {
    if (res.amount <= 0) continue;
    if (tiles.some((t) => t.tx === res.tileX && t.ty === res.tileY)) {
      return fail('Grondstof op bouwplaats');
    }
  }

  if (buildingClass !== 'road') {
    for (const b of state.buildings) {
      if (b.hp <= 0) continue;
      if (Math.hypot(b.x - center.x, b.y - center.y) < b.radius + radius - 4) {
        return fail('Overlapt bestaand gebouw');
      }
    }
  }

  if (!canAfford(runtime.resources, bp.cost)) {
    return fail('Onvoldoende grondstoffen');
  }

  return {
    valid: true,
    reason: null,
    buildingClass,
    tileX,
    tileY,
    footprint,
    tiles,
    worldX: center.x,
    worldY: center.y,
    radius,
  };
}

export function placeRoadTile(
  state: GameWorldState,
  factionId: string,
  worldX: number,
  worldY: number
): boolean {
  const check = evaluateBuildingPlacement(state, factionId, 'road', worldX, worldY);
  if (!check.valid) return false;

  const factionIdx = state.factions.findIndex((f) => f.id === factionId);
  const faction = state.factions[factionIdx];
  const runtime = state.factionRuntime[factionId];
  if (!faction || !runtime) return false;

  const bp = faction.profile.ages[runtime.age].buildings.road;
  deductCost(runtime.resources, bp.cost);

  const idx = check.tileY * state.mapWidth + check.tileX;
  state.map.roads[idx] = 1;
  state.map.roadFaction[idx] = factionIdx;

  return true;
}

function findAdjacentWalkablePoint(
  state: GameWorldState,
  targetX: number,
  targetY: number,
  fromX: number,
  fromY: number,
  standoffDist: number
): { x: number; y: number } {
  const angle = Math.atan2(fromY - targetY, fromX - targetX);
  const rawX = targetX + Math.cos(angle) * standoffDist;
  const rawY = targetY + Math.sin(angle) * standoffDist;
  const t = worldToTile(rawX, rawY, state.map.tileSize);
  const walkable = findNearestWalkableTile(state.map, t.tx, t.ty, 6);
  return walkable ? tileToWorldCenter(walkable.tx, walkable.ty, state.map.tileSize) : { x: rawX, y: rawY };
}

function pathUnitToPoint(state: GameWorldState, u: UnitEntity, destX: number, destY: number): void {
  const path = findPathAStar(state.map, u.x, u.y, destX, destY, 1600);
  if (path.length > 0) {
    u.path = path;
    u.pathIndex = 0;
    u.moving = true;
  }
}

export function assignWorkersToBuild(
  state: GameWorldState,
  workers: UnitEntity[],
  building: BuildingEntity
): void {
  for (const w of workers) {
    w.order = 'build';
    w.targetBuildingId = building.id;
    w.targetResourceId = null;
    w.attackTargetId = null;
    w.attackTargetKind = null;
    const dest = findAdjacentWalkablePoint(
      state,
      building.x,
      building.y,
      w.x,
      w.y,
      building.radius + w.radius + 8
    );
    pathUnitToPoint(state, w, dest.x, dest.y);
  }
}

export function assignWorkersToResource(
  state: GameWorldState,
  workers: UnitEntity[],
  resource: ResourceNode
): void {
  for (const w of workers) {
    w.order = 'gather';
    w.targetResourceId = resource.id;
    w.targetBuildingId = null;
    w.attackTargetId = null;
    w.attackTargetKind = null;
    if (w.carryKind && w.carryKind !== resource.kind) {
      w.carryAmount = 0;
      w.gatherRemainder = 0;
      w.carryKind = resource.kind;
    } else if (!w.carryKind) {
      w.carryKind = resource.kind;
    }
    const dest = findAdjacentWalkablePoint(
      state,
      resource.x,
      resource.y,
      w.x,
      w.y,
      resource.radius + w.radius + 4
    );
    pathUnitToPoint(state, w, dest.x, dest.y);
  }
}

function computeBuildingEfficiency(state: GameWorldState, b: BuildingEntity): number {
  let eff = 1.0;

  // Road adjacency bonus (+15% logistics efficiency)
  let nearRoad = false;
  for (let dy = -2; dy <= 2 && !nearRoad; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const tx = b.tileX + dx;
      const ty = b.tileY + dy;
      if (tx >= 0 && ty >= 0 && tx < state.mapWidth && ty < state.mapHeight) {
        if (state.map.roads[ty * state.mapWidth + tx] > 0) {
          nearRoad = true;
          break;
        }
      }
    }
  }
  const runtime = state.factionRuntime[b.factionId];
  const roadBonus = 0.15 * (runtime?.techModifiers.roads ?? 1);
  if (nearRoad) eff += roadBonus;

  // Terrain/resource proximity bonus for primary extractors
  if (b.buildingClass === 'farm') {
    const nearFood = state.map.resources.some(
      (r) => r.kind === 'food' && r.amount > 0 && Math.hypot(r.x - b.x, r.y - b.y) <= TILE_SIZE * 7
    );
    if (nearFood) eff += 0.35;
  } else if (b.buildingClass === 'lumberCamp') {
    const nearTimber = state.map.resources.some(
      (r) => r.kind === 'timber' && r.amount > 0 && Math.hypot(r.x - b.x, r.y - b.y) <= TILE_SIZE * 7
    );
    const tile = state.map.tiles[b.tileY * state.mapWidth + b.tileX];
    if (nearTimber) eff += 0.35;
    else if (tile === TileType.ForestFloor) eff += 0.2;
  } else if (b.buildingClass === 'quarryMine') {
    const nearRock = state.map.resources.some(
      (r) =>
        (r.kind === 'stone' || r.kind === 'ore') &&
        r.amount > 0 &&
        Math.hypot(r.x - b.x, r.y - b.y) <= TILE_SIZE * 8
    );
    if (nearRock) eff += 0.35;
  }

  return Number(eff.toFixed(2));
}

export function placeBuildingBlueprint(
  state: GameWorldState,
  factionId: string,
  buildingClass: BuildingClass,
  worldX: number,
  worldY: number
): BuildingEntity | null {
  if (buildingClass === 'road') {
    placeRoadTile(state, factionId, worldX, worldY);
    return null;
  }

  const check = evaluateBuildingPlacement(state, factionId, buildingClass, worldX, worldY);
  if (!check.valid) return null;

  const faction = state.factions.find((f) => f.id === factionId)!;
  const runtime = state.factionRuntime[factionId];
  const bp = faction.profile.ages[runtime.age].buildings[buildingClass];

  deductCost(runtime.resources, bp.cost);

  for (const t of check.tiles) {
    state.map.blocked[t.ty * state.mapWidth + t.tx] = 1;
  }

  const scaledMaxHp = Math.round(bp.hp * runtime.techModifiers.defense);
  const building: BuildingEntity = {
    id: state.nextEntityId++,
    kind: 'building',
    factionId,
    buildingClass,
    name: getBuildingLevelName(buildingClass, 1, bp.name),
    x: check.worldX,
    y: check.worldY,
    tileX: check.tileX,
    tileY: check.tileY,
    footprint: check.footprint,
    radius: check.radius,
    hp: Math.max(1, Math.round(scaledMaxHp * 0.1)),
    maxHp: scaledMaxHp,
    visionTiles: toVisionTiles(bp.vision),
    selected: false,
    isConstructed: false,
    buildProgress: 0,
    buildTime: Math.max(4, bp.buildTime),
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
    efficiency: 1.0,
    taxPerSec: 0,
  };
  building.efficiency = computeBuildingEfficiency(state, building);
  state.buildings.push(building);

  // Send selected workers (or nearest idle/available worker) to construct the foundation
  let workers = state.units.filter(
    (u) => u.factionId === factionId && u.unitClass === 'worker' && u.selected && u.hp > 0
  );
  if (workers.length === 0) {
    const idleWorkers = state.units
      .filter((u) => u.factionId === factionId && u.unitClass === 'worker' && u.hp > 0)
      .sort((a, b) => {
        const scoreA = (a.order === 'idle' ? 0 : 10000) + Math.hypot(a.x - building.x, a.y - building.y);
        const scoreB = (b.order === 'idle' ? 0 : 10000) + Math.hypot(b.x - building.x, b.y - building.y);
        return scoreA - scoreB;
      });
    if (idleWorkers.length > 0) workers = [idleWorkers[0]];
  }
  if (workers.length > 0) {
    assignWorkersToBuild(state, workers, building);
  }

  if (factionId === state.playerFactionId) {
    state.orderMarkers.push({
      id: state.nextMarkerId++,
      x: building.x,
      y: building.y,
      age: 0,
      duration: 0.75,
      kind: 'build',
    });
  }
  state.fogDirty = true;
  return building;
}

export function issueContextRightClickOrder(
  state: GameWorldState,
  worldX: number,
  worldY: number
): boolean {
  const selectedUnits = state.units.filter(
    (u) => u.factionId === state.playerFactionId && u.selected && u.hp > 0
  );

  // If a friendly production building is selected, set its rally point
  if (selectedUnits.length === 0 && state.selectedBuildingId !== null) {
    const b = state.buildings.find(
      (item) =>
        item.id === state.selectedBuildingId &&
        item.factionId === state.playerFactionId &&
        item.hp > 0
    );
    if (b && TRAINABLE_UNITS_BY_BUILDING[b.buildingClass].length > 0) {
      const clampedX = Math.max(TILE_SIZE, Math.min(state.map.pixelWidth - TILE_SIZE, worldX));
      const clampedY = Math.max(TILE_SIZE, Math.min(state.map.pixelHeight - TILE_SIZE, worldY));
      b.rallyPoint = { x: clampedX, y: clampedY };
      state.orderMarkers.push({
        id: state.nextMarkerId++,
        x: clampedX,
        y: clampedY,
        age: 0,
        duration: 0.7,
        kind: 'rally',
      });
      return true;
    }
    return false;
  }

  if (selectedUnits.length === 0) return false;

  // 0. Check right-click on enemy unit or enemy building -> issue Attack order
  if (issueAttackOrder(state, worldX, worldY)) {
    return true;
  }

  const selectedWorkers = selectedUnits.filter((u) => u.unitClass === 'worker');

  if (selectedWorkers.length > 0) {
    // 1. Check click on Resource Node
    let clickedResource: ResourceNode | null = null;
    let bestResDist = Infinity;
    for (const res of state.map.resources) {
      if (res.amount <= 0) continue;
      const d = Math.hypot(res.x - worldX, res.y - worldY);
      if (d <= res.radius + 18 && d < bestResDist) {
        bestResDist = d;
        clickedResource = res;
      }
    }
    if (clickedResource) {
      assignWorkersToResource(state, selectedWorkers, clickedResource);
      const escort = selectedUnits.filter((u) => u.unitClass !== 'worker');
      for (const u of escort) {
        u.order = 'move';
        const dest = findAdjacentWalkablePoint(state, clickedResource.x, clickedResource.y, u.x, u.y, 44);
        pathUnitToPoint(state, u, dest.x, dest.y);
      }
      state.orderMarkers.push({
        id: state.nextMarkerId++,
        x: clickedResource.x,
        y: clickedResource.y,
        age: 0,
        duration: 0.7,
        kind: 'gather',
      });
      return true;
    }

    // 2. Check click on friendly unconstructed building or drop-off building
    const clickedBuilding = state.buildings.find(
      (b) =>
        b.factionId === state.playerFactionId &&
        b.hp > 0 &&
        Math.hypot(b.x - worldX, b.y - worldY) <= b.radius + 14
    );
    if (clickedBuilding) {
      if (!clickedBuilding.isConstructed) {
        assignWorkersToBuild(state, selectedWorkers, clickedBuilding);
        state.orderMarkers.push({
          id: state.nextMarkerId++,
          x: clickedBuilding.x,
          y: clickedBuilding.y,
          age: 0,
          duration: 0.7,
          kind: 'build',
        });
        return true;
      }
      if (DROP_OFF_CLASSES.has(clickedBuilding.buildingClass)) {
        let anyReturning = false;
        for (const w of selectedWorkers) {
          if (w.carryAmount > 0 && w.carryKind) {
            w.order = 'return';
            w.targetBuildingId = clickedBuilding.id;
            const dest = findAdjacentWalkablePoint(
              state,
              clickedBuilding.x,
              clickedBuilding.y,
              w.x,
              w.y,
              clickedBuilding.radius + w.radius + 8
            );
            pathUnitToPoint(state, w, dest.x, dest.y);
            anyReturning = true;
          }
        }
        if (anyReturning) {
          state.orderMarkers.push({
            id: state.nextMarkerId++,
            x: clickedBuilding.x,
            y: clickedBuilding.y,
            age: 0,
            duration: 0.65,
            kind: 'gather',
          });
          return true;
        }
      }
    }
  }

  return issueMoveOrder(state, worldX, worldY);
}

export function enqueueUnitProduction(
  state: GameWorldState,
  buildingId: number,
  unitClass: UnitClass
): boolean {
  const b = state.buildings.find((item) => item.id === buildingId);
  if (!b || !b.isConstructed || b.hp <= 0) return false;
  if (!TRAINABLE_UNITS_BY_BUILDING[b.buildingClass].includes(unitClass)) return false;
  if (b.trainQueue.length >= MAX_TRAIN_QUEUE) return false;

  const faction = state.factions.find((f) => f.id === b.factionId);
  const runtime = state.factionRuntime[b.factionId];
  if (!faction || !runtime) return false;

  const unitBp = faction.profile.ages[runtime.age].units[unitClass];
  if (runtime.age < getUnitUnlockAge(unitBp)) return false;
  if (!canAfford(runtime.resources, unitBp.cost)) return false;

  deductCost(runtime.resources, unitBp.cost);
  const doc = getActiveDoctrineSpec(b);
  const levelTrainMult =
    b.buildingClass === 'barracks'
      ? b.buildingLevel === 3
        ? 1.38
        : b.buildingLevel === 2
        ? 1.2
        : 1.0
      : 1.0;
  const trainSpeedMult =
    (doc?.trainSpeedMult ?? 1.0) * levelTrainMult * Math.max(0.75, runtime.techModifiers.defense);
  b.trainQueue.push({
    id: state.nextQueueId++,
    unitClass,
    name: unitBp.name,
    cost: { ...unitBp.cost },
    elapsed: 0,
    totalTime: Math.max(2, Number((unitBp.trainTime / trainSpeedMult).toFixed(2))),
  });
  return true;
}

export function cancelUnitProduction(
  state: GameWorldState,
  buildingId: number,
  queueItemId: number
): boolean {
  const b = state.buildings.find((item) => item.id === buildingId);
  if (!b) return false;
  const idx = b.trainQueue.findIndex((item) => item.id === queueItemId);
  if (idx === -1) return false;
  const [removed] = b.trainQueue.splice(idx, 1);
  const runtime = state.factionRuntime[b.factionId];
  if (runtime) refundCost(runtime.resources, removed.cost);
  return true;
}

export function startAgeUpgrade(state: GameWorldState, factionId: string): boolean {
  const faction = state.factions.find((f) => f.id === factionId);
  const runtime = state.factionRuntime[factionId];
  if (!faction || !runtime || runtime.ageUpgrade || runtime.age >= 5) return false;

  const hasNexus = state.buildings.some(
    (b) => b.factionId === factionId && b.buildingClass === 'nexus' && b.isConstructed && b.hp > 0
  );
  if (!hasNexus) return false;

  const info = getNextAgeUpgradeInfo(faction.profile, runtime.age);
  if (!info || !canAfford(runtime.resources, info.cost)) return false;

  deductCost(runtime.resources, info.cost);
  runtime.ageUpgrade = {
    targetAge: info.targetAge,
    cost: { ...info.cost },
    elapsed: 0,
    totalTime: info.duration,
  };
  return true;
}

export function cancelAgeUpgrade(state: GameWorldState, factionId: string): boolean {
  const runtime = state.factionRuntime[factionId];
  if (!runtime || !runtime.ageUpgrade) return false;
  refundCost(runtime.resources, runtime.ageUpgrade.cost);
  runtime.ageUpgrade = null;
  return true;
}

function applyAgeTransition(state: GameWorldState, factionId: string, newAge: AgeTier): void {
  const faction = state.factions.find((f) => f.id === factionId);
  const runtime = state.factionRuntime[factionId];
  if (!faction || !runtime) return;

  runtime.age = newAge;
  runtime.ageUpgrade = null;

  const newAgeMod = faction.profile.ages[newAge];
  const workerCap = computeCarryCapacity(newAgeMod.carryCapacityBonus);

  // Mutate all existing units with the new AgeModifiers & trigger visual mutation pulse
  const techMods = runtime.techModifiers;
  for (const u of state.units) {
    if (u.factionId !== factionId || u.hp <= 0) continue;
    const bp = newAgeMod.units[u.unitClass];
    const ratio = u.maxHp > 0 ? u.hp / u.maxHp : 1;
    const scaledHp = Math.round(bp.hp * techMods.defense);
    u.name = bp.name;
    u.maxHp = scaledHp;
    u.hp = Math.min(scaledHp, Math.max(1, Math.round(scaledHp * ratio)));
    u.speed = toPixelsPerSecond(bp.speed * techMods.roads);
    u.visionTiles = toVisionTiles(bp.vision);
    if (u.unitClass === 'worker') {
      u.carryCapacity = workerCap;
    }
    u.mutationPulse = 1.0;
  }

  // Mutate all existing buildings & trigger visual mutation pulse
  for (const b of state.buildings) {
    if (b.factionId !== factionId || b.hp <= 0) continue;
    const bp = newAgeMod.buildings[b.buildingClass];
    const ratio = b.maxHp > 0 ? b.hp / b.maxHp : 1;
    const tierHpMult =
      b.buildingClass === 'house'
        ? b.houseTier === 3
          ? 1.55
          : b.houseTier === 2
          ? 1.25
          : 1
        : getBuildingLevelHpMult(b.buildingLevel);
    b.name =
      b.buildingClass === 'house'
        ? houseTierLabel(b.houseTier)
        : getBuildingLevelName(b.buildingClass, b.buildingLevel, bp.name);
    b.maxHp = Math.round(bp.hp * tierHpMult * techMods.defense);
    b.hp = Math.min(b.maxHp, Math.max(1, Math.round(b.maxHp * ratio)));
    b.visionTiles = toVisionTiles(bp.vision);
    b.mutationPulse = 1.0;
  }

  recalculatePopulation(state, factionId);
  state.fogDirty = true;

  if (factionId === state.playerFactionId) {
    const eraMeta: Record<AgeTier, { roman: string; name: string }> = {
      1: { roman: 'I', name: 'Steentijd' },
      2: { roman: 'II', name: 'Bronstijd' },
      3: { roman: 'III', name: 'Middeleeuwen' },
      4: { roman: 'IV', name: 'Industrieel' },
      5: { roman: 'V', name: 'Modern' },
    };
    const meta = eraMeta[newAge];
    const latent = newAgeMod.awakenedLatentBases.slice(0, 3).join('/');
    const detail =
      newAge === 2
        ? 'Pos1 Modulator (50%) · Wegen worden grindwegen · Ambachtshuis & School vrijgespeeld.'
        : newAge === 3
        ? `Pos1 Modulator (100%) · Kasseienwegen · Smelterij, Fort & ${faction.profile.apexTrait.title} ontgrendeld.`
        : newAge === 4
        ? `Latente Pos2-genen (${latent || 'DNA'}) op 50% ontwaakt · Industriële revolutie.`
        : `Latente Pos2-genen (${latent || 'DNA'}) op 100% ontwaakt · Moderne biogenetische topfase.`;
    state.mutationToast = {
      age: newAge,
      title: `Tijdperk ${meta.roman} · ${meta.name}`,
      detail,
      remaining: 5.5,
    };
  } else {
    onFactionAgeTransition(state, factionId, newAge);
  }
}

function findNearestDropOff(
  state: GameWorldState,
  factionId: string,
  x: number,
  y: number
): BuildingEntity | null {
  let best: BuildingEntity | null = null;
  let bestDist = Infinity;
  for (const b of state.buildings) {
    if (
      b.factionId !== factionId ||
      !DROP_OFF_CLASSES.has(b.buildingClass) ||
      !b.isConstructed ||
      b.hp <= 0
    ) {
      continue;
    }
    const d = Math.hypot(b.x - x, b.y - y);
    if (d < bestDist) {
      bestDist = d;
      best = b;
    }
  }
  return best;
}

function findNearestResourceOfKind(
  state: GameWorldState,
  kind: ResourceKind,
  x: number,
  y: number,
  maxDistPx: number
): ResourceNode | null {
  let best: ResourceNode | null = null;
  let bestDist = maxDistPx;
  for (const res of state.map.resources) {
    if (res.kind !== kind || res.amount <= 0) continue;
    const d = Math.hypot(res.x - x, res.y - y);
    if (d < bestDist) {
      bestDist = d;
      best = res;
    }
  }
  return best;
}

function spawnTrainedUnit(
  state: GameWorldState,
  building: BuildingEntity,
  unitClass: UnitClass
): UnitEntity | null {
  const faction = state.factions.find((f) => f.id === building.factionId);
  const runtime = state.factionRuntime[building.factionId];
  if (!faction || !runtime) return null;

  const ageMod = faction.profile.ages[runtime.age];
  const bp = ageMod.units[unitClass];

  const dirX = building.rallyPoint ? building.rallyPoint.x - building.x : state.map.pixelWidth / 2 - building.x;
  const dirY = building.rallyPoint ? building.rallyPoint.y - building.y : state.map.pixelHeight / 2 - building.y;
  const angle = Math.atan2(dirY, dirX);
  const spawnX = building.x + Math.cos(angle) * (building.radius + 20);
  const spawnY = building.y + Math.sin(angle) * (building.radius + 20);
  const rawTile = worldToTile(spawnX, spawnY, state.map.tileSize);
  const tile = findNearestWalkableTile(state.map, rawTile.tx, rawTile.ty, 6);
  if (!tile) return null;

  const pos = tileToWorldCenter(tile.tx, tile.ty, state.map.tileSize);
  const trainDoc = getActiveDoctrineSpec(building);
  const unitHpMult = (trainDoc?.unitHpMult ?? 1.0) * runtime.techModifiers.defense;
  const scaledUnitHp = Math.round(bp.hp * unitHpMult);
  const unit: UnitEntity = {
    id: state.nextEntityId++,
    kind: 'unit',
    factionId: building.factionId,
    unitClass,
    name: bp.name,
    x: pos.x,
    y: pos.y,
    vx: 0,
    vy: 0,
    facing: angle,
    radius: unitRadiusForClass(unitClass),
    hp: scaledUnitHp,
    maxHp: scaledUnitHp,
    speed: toPixelsPerSecond(bp.speed * runtime.techModifiers.roads),
    visionTiles: toVisionTiles(bp.vision),
    path: [],
    pathIndex: 0,
    moving: false,
    selected: false,
    order: 'idle',
    targetResourceId: null,
    targetBuildingId: null,
    carryKind: null,
    carryAmount: 0,
    carryCapacity: unitClass === 'worker' ? computeCarryCapacity(ageMod.carryCapacityBonus) : 0,
    gatherRemainder: 0,
    mutationPulse: runtime.age >= 2 ? 0.65 : 0.35,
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
  };
  state.units.push(unit);
  const stats = state.factionStats[building.factionId];
  if (stats) stats.unitsTrained += 1;
  recalculatePopulation(state, building.factionId);
  state.fogDirty = true;

  if (building.rallyPoint) {
    if (unitClass === 'worker') {
      const ralliedRes = state.map.resources.find(
        (r) =>
          r.amount > 0 &&
          Math.hypot(r.x - building.rallyPoint!.x, r.y - building.rallyPoint!.y) <= r.radius + 20
      );
      if (ralliedRes) {
        assignWorkersToResource(state, [unit], ralliedRes);
        return unit;
      }
    }
    unit.order = 'move';
    pathUnitToPoint(state, unit, building.rallyPoint.x, building.rallyPoint.y);
  }
  return unit;
}

/**
 * Steps Anno-style primary extractors, multi-stage processing chains,
 * school knowledge generation, market auras, and citizen prosperity / house evolution.
 */
function stepCitybuilderChainsAndProsperity(state: GameWorldState, dt: number): void {
  const auraPx = AURA_RADIUS_TILES * TILE_SIZE;
  const refreshAuras = state.tick % 10 === 0;

  for (const faction of state.factions) {
    const runtime = state.factionRuntime[faction.id];
    if (!runtime) continue;
    const ageMod = faction.profile.ages[runtime.age];
    const techMods = runtime.techModifiers;
    const econRate = Math.max(0.7, ageMod.gatherRateMult);
    const tradeRate = Math.max(0.75, 0.7 + 0.3 * ageMod.multipliers.O) * techMods.trade;

    const myBuildings = state.buildings.filter(
      (b) => b.factionId === faction.id && b.isConstructed && b.hp > 0
    );
    const markets = myBuildings.filter((b) => b.buildingClass === 'market');
    const schools = myBuildings.filter((b) => b.buildingClass === 'school');
    const houses = myBuildings.filter((b) => b.buildingClass === 'house');

    // Refresh efficiency & aura flags periodically
    if (refreshAuras) {
      for (const b of myBuildings) {
        b.efficiency = computeBuildingEfficiency(state, b);
        if (b.buildingClass === 'house') {
          b.hasMarketAura = markets.some((m) => Math.hypot(m.x - b.x, m.y - b.y) <= auraPx);
          b.hasSchoolAura = schools.some((sc) => Math.hypot(sc.x - b.x, sc.y - b.y) <= auraPx);
        }
      }
    }

    // 1. Primary Extractors, Processing Chains, Upkeep & Trade (School knowledge handled by researchSystem)
    let marketGoldPerSec = 0;
    let upkeepGoldPerSec = 0;

    for (const b of myBuildings) {
      const eff = b.efficiency || 1;
      const lvlMult = getBuildingLevelOutputMult(b.buildingClass, b.buildingLevel);
      const doc = getActiveDoctrineSpec(b);

      // Apply structural gold/min upkeep for advanced Era III-V factories & forts
      const baseUpkeepPerSec =
        getBuildingBaseUpkeepPerMin(b.buildingClass, b.buildingLevel, runtime.age) / 60;
      if (baseUpkeepPerSec > 0) {
        runtime.resources.gold = Math.max(0, runtime.resources.gold - baseUpkeepPerSec * dt);
        upkeepGoldPerSec += baseUpkeepPerSec;
      }

      // Apply doctrine gold upkeep (school deducts its own doctrine upkeep inside stepSchoolKnowledgeGeneration)
      if (doc && doc.goldUpkeepPerSec > 0) {
        upkeepGoldPerSec += doc.goldUpkeepPerSec;
        if (b.buildingClass !== 'school') {
          runtime.resources.gold = Math.max(0, runtime.resources.gold - doc.goldUpkeepPerSec * dt);
        }
      }

      if (b.buildingClass === 'farm') {
        const docFood = doc?.foodOutputMult ?? 1.0;
        const rate = 3.0 * eff * econRate * lvlMult * docFood * techMods.farming;
        const produced = rate * dt;
        runtime.resources.food += produced;
        recordProductionFlow(runtime, 'food', produced);
        b.taxPerSec = rate;
        b.isOperating = true;
      } else if (b.buildingClass === 'lumberCamp') {
        const produced = 2.7 * eff * econRate * techMods.extraction * dt;
        runtime.resources.timber += produced;
        recordProductionFlow(runtime, 'timber', produced);
        b.isOperating = true;
      } else if (b.buildingClass === 'quarryMine') {
        const stoneProduced = 2.1 * eff * econRate * techMods.extraction * dt;
        const oreProduced = 1.5 * eff * econRate * techMods.extraction * dt;
        runtime.resources.stone += stoneProduced;
        runtime.resources.ore += oreProduced;
        recordProductionFlow(runtime, 'stone', stoneProduced);
        recordProductionFlow(runtime, 'ore', oreProduced);
        b.isOperating = true;
      } else if (b.buildingClass === 'market') {
        const coveredHouses = houses.filter((h) => Math.hypot(h.x - b.x, h.y - b.y) <= auraPx).length;
        b.nearbyHouses = coveredHouses;
        const docGold = doc?.directGoldMult ?? 1.0;
        const tradeGold = (0.9 + coveredHouses * 0.28) * tradeRate * eff * lvlMult * docGold;
        runtime.resources.gold += tradeGold * dt;
        marketGoldPerSec += tradeGold;
        b.taxPerSec = tradeGold;
        b.isOperating = true;
      } else if (b.buildingClass === 'workshop') {
        // timber + stone/ore -> materials
        const docSpeed = doc?.speedMult ?? 1.0;
        const inputMult = doc?.inputCostMult ?? 1.0;
        b.productionTimer += dt * econRate * eff * lvlMult * docSpeed * techMods.processing;
        if (b.productionTimer >= 2.5) {
          b.productionTimer -= 2.5;
          const needTimber = Math.max(1, Math.round(5 * inputMult));
          const needStone = Math.max(1, Math.round(4 * inputMult));
          const needOre = Math.max(1, Math.round(3 * inputMult));
          if (runtime.resources.timber >= needTimber && runtime.resources.stone >= needStone) {
            runtime.resources.timber -= needTimber;
            runtime.resources.stone -= needStone;
            runtime.resources.materials += 4;
            recordConsumptionFlow(runtime, 'timber', needTimber);
            recordConsumptionFlow(runtime, 'stone', needStone);
            recordProductionFlow(runtime, 'materials', 4);
            b.isOperating = true;
          } else if (runtime.resources.timber >= needTimber && runtime.resources.ore >= needOre) {
            runtime.resources.timber -= needTimber;
            runtime.resources.ore -= needOre;
            runtime.resources.materials += 4;
            recordConsumptionFlow(runtime, 'timber', needTimber);
            recordConsumptionFlow(runtime, 'ore', needOre);
            recordProductionFlow(runtime, 'materials', 4);
            b.isOperating = true;
          } else {
            b.isOperating = false;
          }
        }
      } else if (b.buildingClass === 'artisan') {
        // food + timber/aether -> consumerGoods
        const docSpeed = doc?.speedMult ?? 1.0;
        const inputMult = doc?.inputCostMult ?? 1.0;
        b.productionTimer += dt * econRate * eff * lvlMult * docSpeed * techMods.processing;
        if (b.productionTimer >= 2.6) {
          b.productionTimer -= 2.6;
          const needFood = Math.max(1, Math.round(4 * inputMult));
          const needAether = Math.max(1, Math.round(2 * inputMult));
          const needTimber = Math.max(1, Math.round(4 * inputMult));
          if (runtime.resources.food >= needFood && runtime.resources.aether >= needAether) {
            runtime.resources.food -= needFood;
            runtime.resources.aether -= needAether;
            runtime.resources.consumerGoods += 5;
            recordConsumptionFlow(runtime, 'food', needFood);
            recordConsumptionFlow(runtime, 'aether', needAether);
            recordProductionFlow(runtime, 'consumerGoods', 5);
            b.isOperating = true;
          } else if (runtime.resources.food >= needFood && runtime.resources.timber >= needTimber) {
            runtime.resources.food -= needFood;
            runtime.resources.timber -= needTimber;
            runtime.resources.consumerGoods += 4;
            recordConsumptionFlow(runtime, 'food', needFood);
            recordConsumptionFlow(runtime, 'timber', needTimber);
            recordProductionFlow(runtime, 'consumerGoods', 4);
            b.isOperating = true;
          } else {
            b.isOperating = false;
          }
        }
      } else if (b.buildingClass === 'foundry') {
        // ore + aether/timber -> alloys
        const docSpeed = doc?.speedMult ?? 1.0;
        const inputMult = doc?.inputCostMult ?? 1.0;
        b.productionTimer += dt * econRate * eff * lvlMult * docSpeed * techMods.processing;
        if (b.productionTimer >= 2.8) {
          b.productionTimer -= 2.8;
          const needOreA = Math.max(1, Math.round(5 * inputMult));
          const needAether = Math.max(1, Math.round(2 * inputMult));
          const needOreB = Math.max(1, Math.round(6 * inputMult));
          const needTimber = Math.max(1, Math.round(5 * inputMult));
          if (runtime.resources.ore >= needOreA && runtime.resources.aether >= needAether) {
            runtime.resources.ore -= needOreA;
            runtime.resources.aether -= needAether;
            runtime.resources.alloys += 4;
            recordConsumptionFlow(runtime, 'ore', needOreA);
            recordConsumptionFlow(runtime, 'aether', needAether);
            recordProductionFlow(runtime, 'alloys', 4);
            b.isOperating = true;
          } else if (runtime.resources.ore >= needOreB && runtime.resources.timber >= needTimber) {
            runtime.resources.ore -= needOreB;
            runtime.resources.timber -= needTimber;
            runtime.resources.alloys += 3;
            recordConsumptionFlow(runtime, 'ore', needOreB);
            recordConsumptionFlow(runtime, 'timber', needTimber);
            recordProductionFlow(runtime, 'alloys', 3);
            b.isOperating = true;
          } else {
            b.isOperating = false;
          }
        }
      }
    }

    // 2. Anno Citizen Prosperity: House consumption, Gold tax, Doctrine Local Aura & T1->T3 evolution
    let fedHouses = 0;
    let goodsHouses = 0;
    let marketCovered = 0;
    let schoolCovered = 0;
    let tierSum = 0;
    let localDoctrineHappinessSum = 0;
    let taxGoldPerSec = 0;

    for (const h of houses) {
      const foodNeed = (0.28 + h.houseTier * 0.14) * dt;
      const hasFood = runtime.resources.food >= foodNeed;
      if (hasFood) {
        runtime.resources.food -= foodNeed;
        recordConsumptionFlow(runtime, 'food', foodNeed);
        fedHouses++;
      }

      const goodsNeed = (h.houseTier === 1 ? 0.12 : h.houseTier === 2 ? 0.24 : 0.36) * dt;
      const hasGoods = runtime.resources.consumerGoods >= goodsNeed;
      if (hasGoods) {
        runtime.resources.consumerGoods -= goodsNeed;
        recordConsumptionFlow(runtime, 'consumerGoods', goodsNeed);
        goodsHouses++;
      }

      if (h.hasMarketAura) marketCovered++;
      if (h.hasSchoolAura) schoolCovered++;
      tierSum += h.houseTier;

      // Local doctrine effects from nearby specializable buildings (pollution penalty or civic bonus)
      let houseTaxDoctrineBonus = 0;
      let houseHappinessDelta = 0;
      for (const nb of myBuildings) {
        if (nb.id === h.id) continue;
        const nbDoc = getActiveDoctrineSpec(nb);
        if (!nbDoc) continue;
        if (nbDoc.localHappinessDelta === 0 && nbDoc.houseTaxBonus === 0) continue;
        if (Math.hypot(nb.x - h.x, nb.y - h.y) <= auraPx) {
          houseHappinessDelta += nbDoc.localHappinessDelta;
          houseTaxDoctrineBonus += nbDoc.houseTaxBonus;
        }
      }
      localDoctrineHappinessSum += Math.max(-22, Math.min(18, houseHappinessDelta));

      const tierSatisfied = h.houseTier === 1 ? hasFood : hasFood && hasGoods;
      h.needsMet = tierSatisfied;
      h.isOperating = hasFood;

      // Gold tax income scales with houseTier, Market aura, Doctrine tax bonus, and City Happiness
      // Satisfied residential districts around a Market earn a dependable prosperity tax bonus
      const baseTax = h.houseTier === 3 ? 2.85 : h.houseTier === 2 ? 1.6 : 0.7;
      const marketMult = (h.hasMarketAura ? 1.35 : 1.0) + Math.min(0.45, houseTaxDoctrineBonus);
      const happyMult = 0.55 + 0.65 * (runtime.happiness / 100);
      const satisfiedMarketBonus =
        h.hasMarketAura && tierSatisfied && runtime.happiness >= 65
          ? 1.16 + ((runtime.happiness - 65) / 35) * 0.14
          : 1.0;
      const fedMult = hasFood ? 1.0 : 0.35;
      const taxRate = baseTax * marketMult * happyMult * satisfiedMarketBonus * fedMult * tradeRate;
      h.taxPerSec = taxRate;
      taxGoldPerSec += taxRate;
      runtime.resources.gold += taxRate * dt;

      // Automatic House Tier Evolution (T1 Hut -> T2 Burgerhuis -> T3 Residentie)
      const evolveTechSpeed = techMods.prosperity;
      if (h.houseTier === 1) {
        const canEvolveTo2 = hasFood && (h.hasMarketAura || h.hasSchoolAura) && (hasGoods || runtime.happiness >= 68);
        if (canEvolveTo2) {
          const speed = (hasGoods && h.hasMarketAura ? 1 / 16 : 1 / 24) * evolveTechSpeed;
          h.upgradeProgress = Math.min(1, h.upgradeProgress + dt * speed);
          if (h.upgradeProgress >= 1) {
            h.houseTier = 2;
            h.upgradeProgress = 0;
            h.name = houseTierLabel(2);
            const bp = ageMod.buildings.house;
            h.maxHp = Math.round(bp.hp * 1.25 * techMods.defense);
            h.hp = h.maxHp;
            h.mutationPulse = 0.9;
            recalculatePopulation(state, faction.id);
            if (faction.id === state.playerFactionId) {
              state.combatEffects.push({
                id: state.nextEffectId++,
                kind: 'floatText',
                x: h.x,
                y: h.y - 26,
                color: '#E5B869',
                text: 'Burgerhuis (T2)!',
                age: 0,
                duration: 1.5,
              });
            }
          }
        } else {
          h.upgradeProgress = Math.max(0, h.upgradeProgress - dt * 0.04);
        }
      } else if (h.houseTier === 2) {
        const canEvolveTo3 = hasFood && hasGoods && h.hasMarketAura && h.hasSchoolAura;
        if (canEvolveTo3) {
          h.upgradeProgress = Math.min(1, h.upgradeProgress + dt * (1 / 22) * evolveTechSpeed);
          if (h.upgradeProgress >= 1) {
            h.houseTier = 3;
            h.upgradeProgress = 0;
            h.name = houseTierLabel(3);
            const bp = ageMod.buildings.house;
            h.maxHp = Math.round(bp.hp * 1.55 * techMods.defense);
            h.hp = h.maxHp;
            h.mutationPulse = 1.0;
            recalculatePopulation(state, faction.id);
            if (faction.id === state.playerFactionId) {
              state.combatEffects.push({
                id: state.nextEffectId++,
                kind: 'floatText',
                x: h.x,
                y: h.y - 28,
                color: '#38BDF8',
                text: 'Residentie (T3)!',
                age: 0,
                duration: 1.7,
              });
            }
          }
        } else {
          h.upgradeProgress = Math.max(0, h.upgradeProgress - dt * 0.03);
        }
      }
    }

    // 3. Smooth City Happiness calculation (includes doctrine local aura & DNA prosperity tech)
    const techHappyBonus = (techMods.prosperity - 1) * 28;
    let targetHappiness = 68 + techHappyBonus;
    if (houses.length > 0) {
      const fedFrac = fedHouses / houses.length;
      const goodsFrac = goodsHouses / houses.length;
      const marketFrac = marketCovered / houses.length;
      const schoolFrac = schoolCovered / houses.length;
      const avgTierBonus = Math.max(0, tierSum / houses.length - 1) * 5;
      const avgDoctrineAura = localDoctrineHappinessSum / houses.length;
      targetHappiness =
        46 +
        fedFrac * 24 -
        (1 - fedFrac) * 20 +
        goodsFrac * 14 +
        marketFrac * 10 +
        schoolFrac * 8 +
        avgTierBonus +
        avgDoctrineAura +
        techHappyBonus;
    } else if (runtime.resources.food < 20) {
      targetHappiness = 55;
    }
    targetHappiness = Math.max(15, Math.min(100, targetHappiness));
    runtime.happiness += (targetHappiness - runtime.happiness) * Math.min(1, dt * 0.65);

    // 4. Record live gold cashflow breakdown (per minute) for Economy & Exchange Dashboard
    runtime.economyFlow.taxGoldPerMin = Number((taxGoldPerSec * 60).toFixed(1));
    runtime.economyFlow.marketGoldPerMin = Number((marketGoldPerSec * 60).toFixed(1));
    runtime.economyFlow.upkeepGoldPerMin = Number((upkeepGoldPerSec * 60).toFixed(1));
    runtime.economyFlow.netGoldPerMin = Number(
      ((taxGoldPerSec + marketGoldPerSec - upkeepGoldPerSec) * 60).toFixed(1)
    );
  }
}

export function stepEconomyAndBuild(state: GameWorldState, dt: number): void {
  if (state.mutationToast) {
    state.mutationToast.remaining -= dt;
    if (state.mutationToast.remaining <= 0) {
      state.mutationToast = null;
    }
  }

  // 1. Step worker harvesting, returning, and construction
  for (let i = 0; i < state.units.length; i++) {
    const u = state.units[i];
    if (u.hp <= 0) continue;

    if (u.mutationPulse > 0) {
      u.mutationPulse = Math.max(0, u.mutationPulse - dt * 0.72);
    }
    if (u.workPulse > 0) {
      u.workPulse = Math.max(0, u.workPulse - dt * 2.2);
    }

    if (u.order === 'move' && !u.moving) {
      u.order = 'idle';
      continue;
    }
    if (u.unitClass !== 'worker') continue;

    const faction = state.factions.find((f) => f.id === u.factionId);
    const runtime = state.factionRuntime[u.factionId];
    if (!faction || !runtime) continue;
    const ageMod = faction.profile.ages[runtime.age];

    if (u.order === 'gather') {
      let res = state.map.resources.find((r) => r.id === u.targetResourceId && r.amount > 0) ?? null;
      if (!res) {
        const searchKind = u.carryKind ?? 'timber';
        res = findNearestResourceOfKind(state, searchKind, u.x, u.y, TILE_SIZE * 16);
        if (res) {
          u.targetResourceId = res.id;
          const dest = findAdjacentWalkablePoint(state, res.x, res.y, u.x, u.y, res.radius + u.radius + 4);
          pathUnitToPoint(state, u, dest.x, dest.y);
        } else if (u.carryAmount > 0 && u.carryKind) {
          const drop = findNearestDropOff(state, u.factionId, u.x, u.y);
          if (drop) {
            u.order = 'return';
            u.targetBuildingId = drop.id;
            const dest = findAdjacentWalkablePoint(state, drop.x, drop.y, u.x, u.y, drop.radius + u.radius + 8);
            pathUnitToPoint(state, u, dest.x, dest.y);
          } else {
            u.order = 'idle';
          }
          continue;
        } else {
          u.order = 'idle';
          u.targetResourceId = null;
          continue;
        }
      }

      const dist = Math.hypot(res.x - u.x, res.y - u.y);
      if (dist <= res.radius + u.radius + 18) {
        u.moving = false;
        u.path = [];
        u.facing = Math.atan2(res.y - u.y, res.x - u.x);
        u.workPulse = 1;
        if (u.carryKind !== res.kind) {
          u.carryKind = res.kind;
          u.carryAmount = 0;
          u.gatherRemainder = 0;
        }

        const techGatherMult =
          res.kind === 'food' ? runtime.techModifiers.farming : runtime.techModifiers.extraction;
        const gatherRate = 3.8 * Math.max(0.6, ageMod.gatherRateMult) * techGatherMult;
        u.gatherRemainder += gatherRate * dt;
        const whole = Math.floor(u.gatherRemainder);
        if (whole > 0) {
          const spaceLeft = Math.max(0, u.carryCapacity - u.carryAmount);
          const taken = Math.min(whole, spaceLeft, res.amount);
          u.carryAmount += taken;
          res.amount -= taken;
          u.gatherRemainder -= whole;
        }

        if (res.amount <= 0) {
          const rIdx = state.map.resources.indexOf(res);
          if (rIdx !== -1) state.map.resources.splice(rIdx, 1);
        }

        if (u.carryAmount >= u.carryCapacity || res.amount <= 0) {
          const drop = findNearestDropOff(state, u.factionId, u.x, u.y);
          if (drop && u.carryAmount > 0) {
            u.order = 'return';
            u.targetBuildingId = drop.id;
            const dest = findAdjacentWalkablePoint(
              state,
              drop.x,
              drop.y,
              u.x,
              u.y,
              drop.radius + u.radius + 8
            );
            pathUnitToPoint(state, u, dest.x, dest.y);
          } else if (res.amount <= 0) {
            u.targetResourceId = null;
          }
        }
      } else if (!u.moving) {
        const dest = findAdjacentWalkablePoint(state, res.x, res.y, u.x, u.y, res.radius + u.radius + 4);
        pathUnitToPoint(state, u, dest.x, dest.y);
      }
    } else if (u.order === 'return') {
      let drop =
        state.buildings.find(
          (b) => b.id === u.targetBuildingId && b.isConstructed && b.hp > 0
        ) ?? findNearestDropOff(state, u.factionId, u.x, u.y);

      if (!drop) {
        u.order = 'idle';
        u.targetBuildingId = null;
        continue;
      }
      u.targetBuildingId = drop.id;

      const dist = Math.hypot(drop.x - u.x, drop.y - u.y);
      if (dist <= drop.radius + u.radius + 20) {
        if (u.carryKind && u.carryAmount > 0) {
          runtime.resources[u.carryKind] += u.carryAmount;
          recordProductionFlow(runtime, u.carryKind, u.carryAmount);
          u.carryAmount = 0;
          u.gatherRemainder = 0;
        }
        let res = state.map.resources.find((r) => r.id === u.targetResourceId && r.amount > 0) ?? null;
        if (!res && u.carryKind) {
          res = findNearestResourceOfKind(state, u.carryKind, drop.x, drop.y, TILE_SIZE * 20);
        }
        if (res) {
          u.order = 'gather';
          u.targetResourceId = res.id;
          u.targetBuildingId = null;
          const dest = findAdjacentWalkablePoint(state, res.x, res.y, u.x, u.y, res.radius + u.radius + 4);
          pathUnitToPoint(state, u, dest.x, dest.y);
        } else {
          u.order = 'idle';
          u.targetBuildingId = null;
        }
      } else if (!u.moving) {
        const dest = findAdjacentWalkablePoint(
          state,
          drop.x,
          drop.y,
          u.x,
          u.y,
          drop.radius + u.radius + 8
        );
        pathUnitToPoint(state, u, dest.x, dest.y);
      }
    } else if (u.order === 'build') {
      const building = state.buildings.find((b) => b.id === u.targetBuildingId && b.hp > 0);
      if (!building || building.isConstructed) {
        const nextSite = state.buildings.find(
          (b) =>
            b.factionId === u.factionId &&
            !b.isConstructed &&
            b.hp > 0 &&
            Math.hypot(b.x - u.x, b.y - u.y) <= TILE_SIZE * 12
        );
        if (nextSite) {
          assignWorkersToBuild(state, [u], nextSite);
        } else {
          u.order = 'idle';
          u.targetBuildingId = null;
        }
        continue;
      }

      const dist = Math.hypot(building.x - u.x, building.y - u.y);
      if (dist <= building.radius + u.radius + 20) {
        u.moving = false;
        u.path = [];
        u.facing = Math.atan2(building.y - u.y, building.x - u.x);
        u.workPulse = 1;

        const speedMult = Math.max(0.6, ageMod.buildSpeedMult) * runtime.techModifiers.prosperity;
        const delta = (dt * speedMult) / Math.max(3, building.buildTime);
        building.buildProgress = Math.min(1, building.buildProgress + delta);
        building.hp = Math.min(building.maxHp, building.hp + building.maxHp * 0.9 * delta);

        if (building.buildProgress >= 1) {
          building.isConstructed = true;
          building.buildProgress = 1;
          building.hp = building.maxHp;
          building.mutationPulse = building.buildingClass === 'monument' ? 1.4 : 0.65;
          if (building.buildingClass === 'house') {
            building.name = houseTierLabel(building.houseTier);
          } else if (building.buildingClass === 'monument') {
            const glowCol = faction.profile.morphology.glowColor || '#E5B869';
            state.combatEffects.push({
              id: state.nextEffectId++,
              kind: 'nova',
              x: building.x,
              y: building.y,
              color: glowCol,
              radius: 96,
              age: 0,
              duration: 1.4,
            });
            state.combatEffects.push({
              id: state.nextEffectId++,
              kind: 'floatText',
              x: building.x,
              y: building.y - 44,
              color: '#FDE047',
              text: `${building.name} Voltooid!`,
              age: 0,
              duration: 2.5,
            });
            if (building.factionId === state.playerFactionId) {
              state.mutationToast = {
                age: 5,
                title: `DNA-Wereldwonder Voltooid · ${building.name}`,
                detail: 'Het genetische meesterwerk van jouw volk straalt over de hele wereld!',
                remaining: 6.0,
              };
            }
          }
          building.efficiency = computeBuildingEfficiency(state, building);
          const bStats = state.factionStats[building.factionId];
          if (bStats) bStats.buildingsBuilt += 1;
          recalculatePopulation(state, building.factionId);
          state.fogDirty = true;
        }
      } else if (!u.moving) {
        const dest = findAdjacentWalkablePoint(
          state,
          building.x,
          building.y,
          u.x,
          u.y,
          building.radius + u.radius + 8
        );
        pathUnitToPoint(state, u, dest.x, dest.y);
      }
    }
  }

  // 2. Step building production queues & mutation pulses
  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i];
    if (b.hp <= 0) continue;

    if (b.mutationPulse > 0) {
      b.mutationPulse = Math.max(0, b.mutationPulse - dt * 0.72);
    }

    if (!b.isConstructed || b.trainQueue.length === 0) continue;
    const runtime = state.factionRuntime[b.factionId];
    if (!runtime) continue;

    const front = b.trainQueue[0];
    front.elapsed = Math.min(front.totalTime, front.elapsed + dt);
    if (front.elapsed >= front.totalTime && runtime.popUsed < runtime.popCap) {
      b.trainQueue.shift();
      spawnTrainedUnit(state, b, front.unitClass);
    }
  }

  // 3. Step Anno-style production chains, taxes, house evolution, School knowledge & World Market
  stepCitybuilderChainsAndProsperity(state, dt);
  stepSchoolKnowledgeGeneration(state, dt);
  stepMarketSimulation(state, dt);

  // 4. Step Age I -> V upgrades per faction
  for (const faction of state.factions) {
    const runtime = state.factionRuntime[faction.id];
    if (!runtime || !runtime.ageUpgrade) continue;

    runtime.ageUpgrade.elapsed += dt;
    if (runtime.ageUpgrade.elapsed >= runtime.ageUpgrade.totalTime) {
      applyAgeTransition(state, faction.id, runtime.ageUpgrade.targetAge);
    }
  }
}
