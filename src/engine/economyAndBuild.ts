import {
  AgeTier,
  BuildingBlueprint,
  BuildingClass,
  FactionProfile,
  ResourceCost,
  UnitBlueprint,
  UnitClass,
} from '../dna/genomeTypes';
import {
  ResourceKind,
  ResourceNode,
  TILE_SIZE,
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

export const TRAINABLE_UNITS_BY_BUILDING: Record<BuildingClass, readonly UnitClass[]> = {
  nexus: ['worker'],
  barracks: ['vanguard', 'flanker', 'ranged'],
  fort: ['apex'],
  house: [],
  tower: [],
};

export const BUILDING_FOOTPRINT: Record<BuildingClass, 2 | 3> = {
  nexus: 3,
  fort: 3,
  barracks: 2,
  house: 2,
  tower: 2,
};

export const BUILDING_RADIUS: Record<BuildingClass, number> = {
  nexus: 36,
  fort: 36,
  barracks: 28,
  house: 25,
  tower: 24,
};

export const MAX_TRAIN_QUEUE = 5;

const AGE_UPGRADE_BASE: Record<2 | 3 | 4 | 5, { cost: ResourceCost; duration: number }> = {
  2: { cost: { biomass: 210, ore: 140, aether: 60 }, duration: 9 },
  3: { cost: { biomass: 320, ore: 230, aether: 130 }, duration: 12 },
  4: { cost: { biomass: 440, ore: 340, aether: 220 }, duration: 15 },
  5: { cost: { biomass: 580, ore: 460, aether: 340 }, duration: 19 },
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
  footprint: 2 | 3;
  tiles: Array<{ tx: number; ty: number }>;
  worldX: number;
  worldY: number;
  radius: number;
}

export function getBuildingUnlockAge(bp: BuildingBlueprint): AgeTier {
  return bp.buildingClass === 'fort' ? (Math.max(3, bp.unlockAge) as AgeTier) : bp.unlockAge;
}

export function getUnitUnlockAge(bp: UnitBlueprint): AgeTier {
  return bp.unitClass === 'apex' ? (Math.max(3, bp.unlockAge) as AgeTier) : bp.unlockAge;
}

export function canAfford(resources: ResourceCost, cost: ResourceCost): boolean {
  return (
    resources.biomass >= cost.biomass &&
    resources.ore >= cost.ore &&
    resources.aether >= cost.aether
  );
}

function deductCost(resources: ResourceCost, cost: ResourceCost): void {
  resources.biomass = Math.max(0, resources.biomass - cost.biomass);
  resources.ore = Math.max(0, resources.ore - cost.ore);
  resources.aether = Math.max(0, resources.aether - cost.aether);
}

function refundCost(resources: ResourceCost, cost: ResourceCost): void {
  resources.biomass += cost.biomass;
  resources.ore += cost.ore;
  resources.aether += cost.aether;
}

export function getNextAgeUpgradeInfo(
  profile: FactionProfile,
  currentAge: AgeTier
): AgeUpgradeInfo | null {
  if (currentAge >= 5) return null;
  const targetAge = (currentAge + 1) as 2 | 3 | 4 | 5;
  const spec = AGE_UPGRADE_BASE[targetAge];
  const mult = profile.ages[currentAge].ageUpgradeCostMult || 1;
  const cost: ResourceCost = {
    biomass: Math.round(spec.cost.biomass * mult),
    ore: Math.round(spec.cost.ore * mult),
    aether: Math.round(spec.cost.aether * mult),
  };

  const nextMod = profile.ages[targetAge];
  let unlockSummary = '';
  if (targetAge === 2) {
    unlockSummary = 'Bronstijd · Activeert Pos1 Modulator (50%) op eenheden & gebouwen';
  } else if (targetAge === 3) {
    unlockSummary = 'Middeleeuwen · Volledige Pos1 (100%) · Ontgrendelt Fort & Apex';
  } else if (targetAge === 4) {
    const latent = nextMod.awakenedLatentBases.slice(0, 3).join('/');
    unlockSummary = `Industrieel · Ontwaakt Pos2 (${latent || 'Latent'} 50%)`;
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
      popCap += bp.populationProvided > 0 ? bp.populationProvided : 5;
    } else if (bp.populationProvided > 0) {
      popCap += bp.populationProvided;
    }
  }

  runtime.popUsed = popUsed;
  runtime.popCap = Math.min(200, popCap);
}

function getFootprintTiles(
  tileX: number,
  tileY: number,
  footprint: 2 | 3
): Array<{ tx: number; ty: number }> {
  const tiles: Array<{ tx: number; ty: number }> = [];
  if (footprint === 3) {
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

  const tileX =
    footprint === 3
      ? Math.floor(worldX / TILE_SIZE)
      : Math.floor(worldX / TILE_SIZE - 0.5);
  const tileY =
    footprint === 3
      ? Math.floor(worldY / TILE_SIZE)
      : Math.floor(worldY / TILE_SIZE - 0.5);

  const center =
    footprint === 3
      ? tileToWorldCenter(tileX, tileY, TILE_SIZE)
      : { x: (tileX + 1) * TILE_SIZE, y: (tileY + 1) * TILE_SIZE };

  const tiles = getFootprintTiles(tileX, tileY, footprint);

  if (!faction || !runtime) {
    return {
      valid: false,
      reason: 'Onbekend volk',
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

  const bp = faction.profile.ages[runtime.age].buildings[buildingClass];
  const unlockAge = getBuildingUnlockAge(bp);
  if (runtime.age < unlockAge) {
    return {
      valid: false,
      reason: `Vereist Tijdperk ${unlockAge}`,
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

  for (const t of tiles) {
    if (t.tx <= 0 || t.ty <= 0 || t.tx >= state.mapWidth - 1 || t.ty >= state.mapHeight - 1) {
      return {
        valid: false,
        reason: 'Buiten kaart',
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
    const idx = t.ty * state.mapWidth + t.tx;
    if (factionId === state.playerFactionId && state.fogGrid[idx] === FogState.Unexplored) {
      return {
        valid: false,
        reason: 'Onverkend gebied',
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
    if (state.map.blocked[idx] !== 0) {
      return {
        valid: false,
        reason: 'Terrein geblokkeerd',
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
  }

  for (const res of state.map.resources) {
    if (tiles.some((t) => t.tx === res.tileX && t.ty === res.tileY)) {
      return {
        valid: false,
        reason: 'Grondstof op bouwplaats',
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
  }

  for (const b of state.buildings) {
    if (b.hp <= 0) continue;
    if (Math.hypot(b.x - center.x, b.y - center.y) < b.radius + radius - 4) {
      return {
        valid: false,
        reason: 'Overlapt bestaand gebouw',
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
  }

  if (!canAfford(runtime.resources, bp.cost)) {
    return {
      valid: false,
      reason: 'Onvoldoende grondstoffen',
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
  const path = findPathAStar(state.map, u.x, u.y, destX, destY, 1200);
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

export function placeBuildingBlueprint(
  state: GameWorldState,
  factionId: string,
  buildingClass: BuildingClass,
  worldX: number,
  worldY: number
): BuildingEntity | null {
  const check = evaluateBuildingPlacement(state, factionId, buildingClass, worldX, worldY);
  if (!check.valid) return null;

  const faction = state.factions.find((f) => f.id === factionId)!;
  const runtime = state.factionRuntime[factionId];
  const bp = faction.profile.ages[runtime.age].buildings[buildingClass];

  deductCost(runtime.resources, bp.cost);

  for (const t of check.tiles) {
    state.map.blocked[t.ty * state.mapWidth + t.tx] = 1;
  }

  const building: BuildingEntity = {
    id: state.nextEntityId++,
    kind: 'building',
    factionId,
    buildingClass,
    name: bp.name,
    x: check.worldX,
    y: check.worldY,
    tileX: check.tileX,
    tileY: check.tileY,
    footprint: check.footprint,
    radius: check.radius,
    hp: Math.max(1, Math.round(bp.hp * 0.1)),
    maxHp: bp.hp,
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
  };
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
      // Move any non-worker units in selection alongside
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

    // 2. Check click on friendly unconstructed building (assist construction) or friendly Nexus (drop off)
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
      if (clickedBuilding.buildingClass === 'nexus') {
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
  b.trainQueue.push({
    id: state.nextQueueId++,
    unitClass,
    name: unitBp.name,
    cost: { ...unitBp.cost },
    elapsed: 0,
    totalTime: Math.max(2, unitBp.trainTime),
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
  for (const u of state.units) {
    if (u.factionId !== factionId || u.hp <= 0) continue;
    const bp = newAgeMod.units[u.unitClass];
    const ratio = u.maxHp > 0 ? u.hp / u.maxHp : 1;
    u.name = bp.name;
    u.maxHp = bp.hp;
    u.hp = Math.min(bp.hp, Math.max(1, Math.round(bp.hp * ratio)));
    u.speed = toPixelsPerSecond(bp.speed);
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
    b.name = bp.name;
    b.maxHp = bp.hp;
    b.hp = Math.min(bp.hp, Math.max(1, Math.round(bp.hp * ratio)));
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
        ? 'Pos1 Modulator-genen (50%) geactiveerd op werkkrachten en architectuur.'
        : newAge === 3
        ? `Pos1 Modulator (100%) actief · Fort & ${faction.profile.apexTrait.title} ontgrendeld.`
        : newAge === 4
        ? `Latente Pos2-genen (${latent || 'DNA'}) op 50% ontwaakt · Industriele evolutie.`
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

function findNearestConstructedNexus(
  state: GameWorldState,
  factionId: string,
  x: number,
  y: number
): BuildingEntity | null {
  let best: BuildingEntity | null = null;
  let bestDist = Infinity;
  for (const b of state.buildings) {
    if (b.factionId !== factionId || b.buildingClass !== 'nexus' || !b.isConstructed || b.hp <= 0) {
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
    hp: bp.hp,
    maxHp: bp.hp,
    speed: toPixelsPerSecond(bp.speed),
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
        const searchKind = u.carryKind ?? 'biomass';
        res = findNearestResourceOfKind(state, searchKind, u.x, u.y, TILE_SIZE * 14);
        if (res) {
          u.targetResourceId = res.id;
          const dest = findAdjacentWalkablePoint(state, res.x, res.y, u.x, u.y, res.radius + u.radius + 4);
          pathUnitToPoint(state, u, dest.x, dest.y);
        } else if (u.carryAmount > 0 && u.carryKind) {
          const nexus = findNearestConstructedNexus(state, u.factionId, u.x, u.y);
          if (nexus) {
            u.order = 'return';
            u.targetBuildingId = nexus.id;
            const dest = findAdjacentWalkablePoint(state, nexus.x, nexus.y, u.x, u.y, nexus.radius + u.radius + 8);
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

        const gatherRate = 3.6 * Math.max(0.6, ageMod.gatherRateMult);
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
          const nexus = findNearestConstructedNexus(state, u.factionId, u.x, u.y);
          if (nexus && u.carryAmount > 0) {
            u.order = 'return';
            u.targetBuildingId = nexus.id;
            const dest = findAdjacentWalkablePoint(
              state,
              nexus.x,
              nexus.y,
              u.x,
              u.y,
              nexus.radius + u.radius + 8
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
      let nexus =
        state.buildings.find(
          (b) => b.id === u.targetBuildingId && b.isConstructed && b.hp > 0
        ) ?? findNearestConstructedNexus(state, u.factionId, u.x, u.y);

      if (!nexus) {
        u.order = 'idle';
        u.targetBuildingId = null;
        continue;
      }
      u.targetBuildingId = nexus.id;

      const dist = Math.hypot(nexus.x - u.x, nexus.y - u.y);
      if (dist <= nexus.radius + u.radius + 20) {
        if (u.carryKind && u.carryAmount > 0) {
          runtime.resources[u.carryKind] += u.carryAmount;
          u.carryAmount = 0;
          u.gatherRemainder = 0;
        }
        // Automatically return to the resource node (or nearest of same kind)
        let res = state.map.resources.find((r) => r.id === u.targetResourceId && r.amount > 0) ?? null;
        if (!res && u.carryKind) {
          res = findNearestResourceOfKind(state, u.carryKind, nexus.x, nexus.y, TILE_SIZE * 18);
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
          nexus.x,
          nexus.y,
          u.x,
          u.y,
          nexus.radius + u.radius + 8
        );
        pathUnitToPoint(state, u, dest.x, dest.y);
      }
    } else if (u.order === 'build') {
      const building = state.buildings.find((b) => b.id === u.targetBuildingId && b.hp > 0);
      if (!building || building.isConstructed) {
        // Check for another unfinished friendly building nearby
        const nextSite = state.buildings.find(
          (b) =>
            b.factionId === u.factionId &&
            !b.isConstructed &&
            b.hp > 0 &&
            Math.hypot(b.x - u.x, b.y - u.y) <= TILE_SIZE * 10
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

        const speedMult = Math.max(0.6, ageMod.buildSpeedMult);
        const delta = (dt * speedMult) / Math.max(3, building.buildTime);
        building.buildProgress = Math.min(1, building.buildProgress + delta);
        building.hp = Math.min(building.maxHp, building.hp + building.maxHp * 0.9 * delta);

        if (building.buildProgress >= 1) {
          building.isConstructed = true;
          building.buildProgress = 1;
          building.hp = building.maxHp;
          building.mutationPulse = 0.65;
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

  // 3. Step Age I -> IV upgrades per faction
  for (const faction of state.factions) {
    const runtime = state.factionRuntime[faction.id];
    if (!runtime || !runtime.ageUpgrade) continue;

    runtime.ageUpgrade.elapsed += dt;
    if (runtime.ageUpgrade.elapsed >= runtime.ageUpgrade.totalTime) {
      applyAgeTransition(state, faction.id, runtime.ageUpgrade.targetAge);
    }
  }
}
