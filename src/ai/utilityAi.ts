import { BuildingClass, CoreBase, FactionProfile, UnitClass } from '../dna/genomeTypes';
import {
  BuildingEntity,
  GameWorldState,
  UnitEntity,
} from '../engine/gameState';
import { ResourceKind, ResourceNode, TILE_SIZE } from '../engine/mapGen';
import {
  assignWorkersToBuild,
  assignWorkersToResource,
  canAfford,
  enqueueUnitProduction,
  evaluateBuildingPlacement,
  getNextAgeUpgradeInfo,
  placeBuildingBlueprint,
  startAgeUpgrade,
} from '../engine/economyAndBuild';
import { canFactionDetectUnit } from '../engine/combat';
import { areFactionsAtWar } from '../engine/diplomacyAndTrade';

export type AiArchetypeId = 'raider' | 'fortress' | 'boomer';

export interface AiArchetypeInfo {
  id: AiArchetypeId;
  label: string;
  summary: string;
  chr4Drivers: CoreBase[];
}

interface AiFactionMemory {
  archetype: AiArchetypeInfo;
  lastWaveTick: number;
  waveCount: number;
}

const aiMemoryMap = new WeakMap<GameWorldState, Map<string, AiFactionMemory>>();

/**
 * Derive NPC strategic archetype directly from Chromosome 4 codons,
 * dominant genes, and latent Pos2 awakening strength.
 */
export function classifyFactionArchetype(profile: FactionProfile): AiArchetypeInfo {
  const chr4 = profile.chromosomes[3] ?? [];
  const counts: Record<CoreBase, number> = { F: 0, V: 0, A: 0, K: 0, S: 0, X: 0, O: 0, N: 0 };

  for (const codon of chr4) {
    const w = codon.hasOverdrive ? 1.6 : 1.0;
    counts[codon.resolved[0]] += 3 * w;
    counts[codon.resolved[1]] += 2 * w;
    counts[codon.resolved[2]] += 2.5 * w;
  }

  // Factor in global dominant/secondary genes
  counts[profile.dominantBase] += 4;
  counts[profile.secondaryBase] += 2;

  // Measure latent Pos2 potential across all 16 codons
  let latentPower = 0;
  for (const chr of profile.chromosomes) {
    for (const codon of chr) {
      const pos2 = codon.resolved[2];
      if (pos2 !== codon.resolved[0]) latentPower += 0.9;
      if (pos2 === 'A' || pos2 === 'O' || pos2 === 'X' || pos2 === 'F') latentPower += 0.45;
      if (codon.isTriplet) latentPower += 1.4;
    }
  }

  let raiderScore = counts.K + counts.X + counts.N * 0.35;
  let fortressScore = counts.S + counts.F + counts.V * 0.25;
  let boomerScore = counts.O + counts.A + latentPower * 0.65;

  if (profile.aiPersonality.doctrine === 'rush') raiderScore += 3;
  if (profile.aiPersonality.doctrine === 'turtle') fortressScore += 3;
  if (profile.aiPersonality.doctrine === 'boom') boomerScore += 3;

  const chr4Drivers = (Object.entries(counts) as Array<[CoreBase, number]>)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([base]) => base);

  if (raiderScore >= fortressScore && raiderScore >= boomerScore) {
    return {
      id: 'raider',
      label: 'Agressieve Raider',
      summary: 'Vroege kazerne, snelle Flankers/Vanguards en vroege aanvalsgolven in Tijdperk I/II.',
      chr4Drivers,
    };
  }
  if (fortressScore >= raiderScore && fortressScore >= boomerScore) {
    return {
      id: 'fortress',
      label: 'Vestingbouwer',
      summary: 'Torens rond grondstoffen en zware Vanguard + Apex belegeringslegers.',
      chr4Drivers,
    };
  }
  return {
    id: 'boomer',
    label: 'Late-Game Boomer',
    summary: 'Extra werkers, snelle klim naar Tijdperk III/IV en gemuteerde Fort-legers.',
    chr4Drivers,
  };
}

function getMemory(state: GameWorldState, factionId: string, profile: FactionProfile): AiFactionMemory {
  let perState = aiMemoryMap.get(state);
  if (!perState) {
    perState = new Map();
    aiMemoryMap.set(state, perState);
  }
  let mem = perState.get(factionId);
  if (!mem) {
    mem = { archetype: classifyFactionArchetype(profile), lastWaveTick: 0, waveCount: 0 };
    perState.set(factionId, mem);
  }
  return mem;
}

function findPlacementNear(
  state: GameWorldState,
  factionId: string,
  buildingClass: BuildingClass,
  anchorX: number,
  anchorY: number,
  preferAngle: number,
  minRadiusTiles: number,
  maxRadiusTiles: number
): { x: number; y: number } | null {
  for (let r = minRadiusTiles; r <= maxRadiusTiles; r += 1.5) {
    const steps = 12;
    for (let s = 0; s < steps; s++) {
      const sign = s % 2 === 0 ? 1 : -1;
      const offset = Math.ceil(s / 2) * ((Math.PI * 2) / steps) * sign;
      const angle = preferAngle + offset;
      const wx = anchorX + Math.cos(angle) * r * TILE_SIZE;
      const wy = anchorY + Math.sin(angle) * r * TILE_SIZE;
      const check = evaluateBuildingPlacement(state, factionId, buildingClass, wx, wy);
      if (check.valid) return { x: check.worldX, y: check.worldY };
    }
  }
  return null;
}

function pickResourceKindForWorker(
  state: GameWorldState,
  factionId: string,
  archetype: AiArchetypeId,
  workers: UnitEntity[],
  age: number
): ResourceKind {
  const rt = state.factionRuntime[factionId];
  const desired: Record<ResourceKind, number> =
    archetype === 'boomer'
      ? { food: 0.24, timber: 0.24, stone: 0.2, ore: 0.16, aether: 0.16 }
      : archetype === 'fortress'
      ? { food: 0.2, timber: 0.2, stone: 0.24, ore: 0.22, aether: 0.14 }
      : { food: 0.26, timber: 0.24, stone: 0.18, ore: 0.2, aether: 0.12 };

  if (age >= 2) {
    desired.aether += 0.04;
    desired.timber -= 0.04;
  }

  const assigned: Record<ResourceKind, number> = {
    food: 0,
    timber: 0,
    stone: 0,
    ore: 0,
    aether: 0,
  };
  for (const w of workers) {
    if ((w.order === 'gather' || w.order === 'return') && w.carryKind) {
      assigned[w.carryKind]++;
    }
  }

  const totalWorkers = Math.max(1, workers.length);
  const kinds: ResourceKind[] = ['food', 'timber', 'stone', 'ore', 'aether'];
  let bestKind: ResourceKind = 'timber';
  let bestNeed = -Infinity;

  for (const kind of kinds) {
    const workerDeficit = desired[kind] - assigned[kind] / totalWorkers;
    const stockPenalty = rt.resources[kind] / 520;
    const score = workerDeficit * 2.2 - stockPenalty;
    if (score > bestNeed) {
      bestNeed = score;
      bestKind = kind;
    }
  }
  return bestKind;
}

function findNearestNode(
  state: GameWorldState,
  kind: ResourceKind,
  x: number,
  y: number
): ResourceNode | null {
  let best: ResourceNode | null = null;
  let bestDist = Infinity;
  for (const r of state.map.resources) {
    if (r.amount <= 0 || r.kind !== kind) continue;
    const d = Math.hypot(r.x - x, r.y - y);
    if (d < bestDist) {
      bestDist = d;
      best = r;
    }
  }
  if (best) return best;
  // Fallback to any available resource node
  for (const r of state.map.resources) {
    if (r.amount <= 0) continue;
    const d = Math.hypot(r.x - x, r.y - y);
    if (d < bestDist) {
      bestDist = d;
      best = r;
    }
  }
  return best;
}

function findTowerAnchor(
  state: GameWorldState,
  nexus: BuildingEntity,
  existingTowers: BuildingEntity[]
): { x: number; y: number } {
  // Fortress AI protects its nearest unguarded resource clusters first
  const nearbyRes = state.map.resources
    .filter((r) => r.amount > 0 && Math.hypot(r.x - nexus.x, r.y - nexus.y) <= TILE_SIZE * 14)
    .sort((a, b) => Math.hypot(a.x - nexus.x, a.y - nexus.y) - Math.hypot(b.x - nexus.x, b.y - nexus.y));

  for (const res of nearbyRes) {
    const alreadyGuarded = existingTowers.some(
      (t) => Math.hypot(t.x - res.x, t.y - res.y) <= TILE_SIZE * 5.5
    );
    if (!alreadyGuarded) {
      return { x: (res.x + nexus.x) * 0.5 + (res.x - nexus.x) * 0.35, y: (res.y + nexus.y) * 0.5 + (res.y - nexus.y) * 0.35 };
    }
  }
  return { x: nexus.x, y: nexus.y };
}

function chooseEnemyTargetBuilding(state: GameWorldState, factionId: string, fromX: number, fromY: number): BuildingEntity | null {
  let best: BuildingEntity | null = null;
  let bestScore = Infinity;
  for (const b of state.buildings) {
    if (b.factionId === factionId || b.hp <= 0) continue;
    if (!areFactionsAtWar(state, factionId, b.factionId)) continue;
    const dist = Math.hypot(b.x - fromX, b.y - fromY);
    const priorityBias =
      b.buildingClass === 'nexus' ? -220 : b.buildingClass === 'fort' || b.buildingClass === 'barracks' ? -120 : 0;
    const score = dist + priorityBias;
    if (score < bestScore) {
      bestScore = score;
      best = b;
    }
  }
  return best;
}

function dispatchCombatGroup(units: UnitEntity[], targetKind: 'unit' | 'building', targetId: number): void {
  for (const u of units) {
    u.order = 'attack';
    u.attackTargetKind = targetKind;
    u.attackTargetId = targetId;
    u.repathCooldown = 0;
  }
}

/**
 * Evaluate all living NPC factions every 25 simulation ticks (1.25s at 20 TPS).
 */
export function stepNpcUtilityAi(state: GameWorldState): void {
  if (state.tick !== 1 && state.tick % 25 !== 0) return;

  for (const faction of state.factions) {
    if (faction.isPlayer) continue;
    const runtime = state.factionRuntime[faction.id];
    if (!runtime) continue;

    const myBuildings = state.buildings.filter((b) => b.factionId === faction.id && b.hp > 0);
    const vitalBuildings = myBuildings.filter(
      (b) => b.buildingClass === 'nexus' || b.buildingClass === 'barracks' || b.buildingClass === 'fort'
    );
    if (vitalBuildings.length === 0) continue;

    const mem = getMemory(state, faction.id, faction.profile);
    const arch = mem.archetype.id;
    const age = runtime.age;
    const ageMod = faction.profile.ages[age];

    const nexus = myBuildings.find((b) => b.buildingClass === 'nexus' && b.isConstructed) ?? vitalBuildings[0];
    const myUnits = state.units.filter((u) => u.factionId === faction.id && u.hp > 0);
    const workers = myUnits.filter((u) => u.unitClass === 'worker');
    const combatUnits = myUnits.filter((u) => u.unitClass !== 'worker');
    const toCenter = Math.atan2(state.map.pixelHeight / 2 - nexus.y, state.map.pixelWidth / 2 - nexus.x);

    // 1. Ensure unfinished buildings have a builder & idle workers are harvesting
    const unfinished = myBuildings.filter((b) => !b.isConstructed);
    for (const site of unfinished) {
      const assignedBuilders = workers.filter((w) => w.order === 'build' && w.targetBuildingId === site.id);
      if (assignedBuilders.length === 0) {
        const helper = workers.find((w) => w.order === 'idle') ?? workers.find((w) => w.order === 'gather');
        if (helper) assignWorkersToBuild(state, [helper], site);
      }
    }

    for (const w of workers) {
      if (w.order === 'idle') {
        const kind = pickResourceKindForWorker(state, faction.id, arch, workers, age);
        const node = findNearestNode(state, kind, nexus.x, nexus.y);
        if (node) assignWorkersToResource(state, [w], node);
      }
    }

    // 2. Check base defense threat (only warring factions)
    let intruder: UnitEntity | null = null;
    let bestThreatDist = TILE_SIZE * 12;
    for (const u of state.units) {
      if (u.factionId === faction.id || u.hp <= 0) continue;
      if (!areFactionsAtWar(state, faction.id, u.factionId)) continue;
      if (!canFactionDetectUnit(state, faction.id, u)) continue;
      const d = Math.hypot(u.x - nexus.x, u.y - nexus.y);
      if (d < bestThreatDist) {
        bestThreatDist = d;
        intruder = u;
      }
    }

    if (intruder) {
      const defenders = combatUnits.filter((u) => u.order === 'idle' || Math.hypot(u.x - nexus.x, u.y - nexus.y) < TILE_SIZE * 14);
      if (defenders.length > 0) dispatchCombatGroup(defenders, 'unit', intruder.id);
    }

    // 3. Proactive Housing before hitting population cap
    const unfinishedHouse = unfinished.some((b) => b.buildingClass === 'house');
    if (runtime.popUsed >= runtime.popCap - 2 && runtime.popCap < 160 && !unfinishedHouse) {
      if (canAfford(runtime.resources, ageMod.buildings.house.cost)) {
        const pos = findPlacementNear(state, faction.id, 'house', nexus.x, nexus.y, toCenter + Math.PI * 0.75, 4, 11);
        if (pos) placeBuildingBlueprint(state, faction.id, 'house', pos.x, pos.y);
      }
    }

    // 4. Age Progression (Boomer prioritizes fast Age III/IV; others climb steadily)
    const nextAge = getNextAgeUpgradeInfo(faction.profile, age);
    const barracksList = myBuildings.filter((b) => b.buildingClass === 'barracks');
    const constructedBarracks = barracksList.filter((b) => b.isConstructed);
    const towerList = myBuildings.filter((b) => b.buildingClass === 'tower');
    const fortList = myBuildings.filter((b) => b.buildingClass === 'fort');
    const constructedForts = fortList.filter((b) => b.isConstructed);

    const wantsSaveForAge =
      nextAge !== null &&
      !runtime.ageUpgrade &&
      ((arch === 'boomer' && workers.length >= 7 && (age < 3 || fortList.length > 0)) ||
        (arch === 'fortress' && barracksList.length >= 1 && towerList.length >= 1 && age < 3) ||
        (arch === 'raider' && barracksList.length >= 1 && mem.waveCount >= 1 && age < 3));

    if (nextAge && !runtime.ageUpgrade && canAfford(runtime.resources, nextAge.cost)) {
      const allowAgeNow =
        arch === 'boomer' || barracksList.length > 0 || state.elapsedSeconds > 110;
      if (allowAgeNow) {
        startAgeUpgrade(state, faction.id);
      }
    }

    // 5. Archetype-Driven Citybuilder & Military Placement
    const savingHard =
      wantsSaveForAge &&
      !intruder &&
      nextAge !== null &&
      runtime.resources.food >= (nextAge.cost.food ?? 0) * 0.55;

    if (!savingHard) {
      // Citybuilder economy chain: Farm, LumberCamp, Workshop, Market, School, Artisan, Foundry
      const countOf = (cls: BuildingClass) => myBuildings.filter((b) => b.buildingClass === cls).length;
      const economyPlan: Array<{ cls: BuildingClass; target: number; minAge: number }> = [
        { cls: 'farm', target: 1, minAge: 1 },
        { cls: 'lumberCamp', target: 1, minAge: 1 },
        { cls: 'workshop', target: 1, minAge: 1 },
        { cls: 'market', target: 1, minAge: 1 },
        { cls: 'quarryMine', target: 1, minAge: 1 },
        { cls: 'school', target: 1, minAge: 2 },
        { cls: 'artisan', target: 1, minAge: 2 },
        { cls: 'foundry', target: 1, minAge: 3 },
      ];
      for (const item of economyPlan) {
        if (age < item.minAge) continue;
        if (countOf(item.cls) < item.target && canAfford(runtime.resources, ageMod.buildings[item.cls].cost)) {
          const pos = findPlacementNear(state, faction.id, item.cls, nexus.x, nexus.y, toCenter + Math.PI * 0.5, 4, 12);
          if (pos) {
            placeBuildingBlueprint(state, faction.id, item.cls, pos.x, pos.y);
            break;
          }
        }
      }

      // Fortress: prioritize defensive towers around resources
      const desiredTowers = arch === 'fortress' ? (age === 1 ? 0 : age === 2 ? 3 : 4) : arch === 'boomer' ? (age >= 2 ? 1 : 0) : 0;
      if (age >= 2 && towerList.length < desiredTowers && canAfford(runtime.resources, ageMod.buildings.tower.cost)) {
        const anchor = arch === 'fortress' ? findTowerAnchor(state, nexus, towerList) : { x: nexus.x, y: nexus.y };
        const pos = findPlacementNear(state, faction.id, 'tower', anchor.x, anchor.y, toCenter, 3, 9);
        if (pos) placeBuildingBlueprint(state, faction.id, 'tower', pos.x, pos.y);
      }

      // Barracks (Raider builds early & adds 2nd barracks in Age II+)
      const desiredBarracks = arch === 'raider' ? (age >= 2 ? 2 : 1) : arch === 'fortress' ? 1 : age >= 2 ? 1 : 0;
      if (barracksList.length < desiredBarracks && canAfford(runtime.resources, ageMod.buildings.barracks.cost)) {
        const pos = findPlacementNear(state, faction.id, 'barracks', nexus.x, nexus.y, toCenter, 4.5, 11);
        if (pos) placeBuildingBlueprint(state, faction.id, 'barracks', pos.x, pos.y);
      }

      // Fort in Age III+ (critical for Boomer & Fortress, helpful for Raider)
      if (age >= 3 && fortList.length < 1 && canAfford(runtime.resources, ageMod.buildings.fort.cost)) {
        const pos = findPlacementNear(state, faction.id, 'fort', nexus.x, nexus.y, toCenter, 5, 12);
        if (pos) placeBuildingBlueprint(state, faction.id, 'fort', pos.x, pos.y);
      }
    }

    // 6. Worker & Military Production
    const targetWorkers = arch === 'boomer' ? (age === 1 ? 10 : 13) : arch === 'fortress' ? (age === 1 ? 7 : 9) : age === 1 ? 6 : 8;
    const queuedWorkers = myBuildings.reduce(
      (sum, b) => sum + b.trainQueue.filter((q) => q.unitClass === 'worker').length,
      0
    );
    if (
      nexus.buildingClass === 'nexus' &&
      nexus.isConstructed &&
      nexus.trainQueue.length < 2 &&
      workers.length + queuedWorkers < targetWorkers
    ) {
      enqueueUnitProduction(state, nexus.id, 'worker');
    }

    if (!savingHard || intruder) {
      // Train Apex from Fort (Fortress & Boomer prioritize mutated Apex)
      for (const fort of constructedForts) {
        if (fort.trainQueue.length < 2) {
          enqueueUnitProduction(state, fort.id, 'apex');
        }
      }

      // Train Barracks units tailored by archetype
      const armyCap = arch === 'raider' ? 14 + age * 4 : arch === 'fortress' ? 12 + age * 4 : 16 + age * 5;
      if (combatUnits.length < armyCap) {
        for (const bks of constructedBarracks) {
          if (bks.trainQueue.length >= 2) continue;
          const pick = pickUnitClassForArchetype(arch, combatUnits.length + bks.trainQueue.length);
          enqueueUnitProduction(state, bks.id, pick);
        }
      }
    }

    // 7. Opportunistic engagement for marching attackers + Coordinated Attack Waves (War only)
    for (const u of combatUnits) {
      if (u.order === 'attack' && u.attackTargetKind === 'building') {
        const nearEnemy = state.unitHash
          .queryRadius(u.x, u.y, TILE_SIZE * 4.5)
          .find(
            (e) =>
              e.factionId !== faction.id &&
              e.hp > 0 &&
              areFactionsAtWar(state, faction.id, e.factionId) &&
              canFactionDetectUnit(state, faction.id, e)
          );
        if (nearEnemy) {
          u.attackTargetKind = 'unit';
          u.attackTargetId = nearEnemy.id;
          u.repathCooldown = 0;
        }
      }
    }

    const idleArmy = combatUnits.filter((u) => u.order === 'idle');
    const apexCount = combatUnits.filter((u) => u.unitClass === 'apex').length;
    const waveCooldownTicks = arch === 'raider' ? 320 : arch === 'fortress' ? 460 : 420;
    const readyByTime = state.tick - mem.lastWaveTick >= waveCooldownTicks || mem.waveCount === 0;

    let shouldLaunchWave = false;
    if (readyByTime && !intruder) {
      if (arch === 'raider') {
        const threshold = age === 1 ? 3 : age === 2 ? 5 : 6;
        shouldLaunchWave = idleArmy.length >= threshold;
      } else if (arch === 'fortress') {
        shouldLaunchWave = (age >= 3 && apexCount >= 1 && idleArmy.length >= 5) || idleArmy.length >= 7;
      } else {
        // Late-Game Boomer waits for Age III/IV mutated Fort army (or huge overflow)
        shouldLaunchWave =
          (age >= 3 && constructedForts.length > 0 && (apexCount >= 2 || idleArmy.length >= 7)) ||
          idleArmy.length >= 12;
      }
    }

    if (shouldLaunchWave) {
      const targetBld = chooseEnemyTargetBuilding(state, faction.id, nexus.x, nexus.y);
      if (targetBld) {
        dispatchCombatGroup(idleArmy, 'building', targetBld.id);
        mem.lastWaveTick = state.tick;
        mem.waveCount++;
      }
    }
  }
}

function pickUnitClassForArchetype(arch: AiArchetypeId, index: number): UnitClass {
  if (arch === 'raider') {
    const pattern: UnitClass[] = ['flanker', 'flanker', 'vanguard', 'flanker', 'vanguard', 'ranged'];
    return pattern[index % pattern.length];
  }
  if (arch === 'fortress') {
    const pattern: UnitClass[] = ['vanguard', 'vanguard', 'ranged', 'vanguard', 'ranged', 'flanker'];
    return pattern[index % pattern.length];
  }
  const pattern: UnitClass[] = ['ranged', 'vanguard', 'flanker', 'ranged', 'vanguard'];
  return pattern[index % pattern.length];
}
