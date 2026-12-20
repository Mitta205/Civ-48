import {
  ALL_RESOURCE_KEYS,
  BuildingClass,
  ResourceCost,
  ResourcePool,
} from '../dna/genomeTypes';
import {
  TECH_DOMAIN_LABELS,
  TechBranchId,
  TechModifiers,
  computeTechModifiers,
} from '../dna/techTreeGenerator';
import { TILE_SIZE } from './mapGen';
import { BuildingEntity, GameWorldState, toPixelsPerSecond } from './gameState';

export type SpecializableBuildingClass =
  | 'school'
  | 'workshop'
  | 'foundry'
  | 'artisan'
  | 'market'
  | 'farm'
  | 'barracks';

export type BuildingDoctrineId = 'A' | 'B';

export interface BuildingDoctrineSpec {
  id: BuildingDoctrineId;
  name: string;
  shortLabel: string;
  summary: string;
  pros: string;
  cons?: string;
  /** Multiplier on production speed / output rate (default 1.0) */
  speedMult: number;
  /** Multiplier on raw material input cost for processors (default 1.0, e.g. 0.75 = -25% consumption) */
  inputCostMult: number;
  /** Continuous gold upkeep per second (default 0) */
  goldUpkeepPerSec: number;
  /** Local happiness bonus/penalty on nearby houses within aura radius */
  localHappinessDelta: number;
  /** School knowledge multiplier (default 1.0) */
  knowledgeMult: number;
  /** Nearby house tax multiplier bonus (e.g. 0.18 = +18%) */
  houseTaxBonus: number;
  /** Market direct gold output multiplier */
  directGoldMult: number;
  /** Farm food output multiplier */
  foodOutputMult: number;
  /** Barracks unit training speed multiplier */
  trainSpeedMult: number;
  /** Barracks newly trained unit HP multiplier */
  unitHpMult: number;
}

const SPECIALIZABLE_SET = new Set<BuildingClass>([
  'school',
  'workshop',
  'foundry',
  'artisan',
  'market',
  'farm',
  'barracks',
]);

export const SCHOOL_AURA_TILES = 9;

export const BUILDING_LEVEL_NAMES: Record<
  SpecializableBuildingClass,
  Record<1 | 2 | 3, string>
> = {
  school: {
    1: 'Dorpsschool',
    2: 'Gilde-Academie',
    3: 'Modern Onderzoeksinstituut',
  },
  workshop: {
    1: 'Werkplaats',
    2: 'Gilde-Zagerij',
    3: 'Precisie-Fabriek',
  },
  foundry: {
    1: 'Smelterij',
    2: 'Hoogoven',
    3: 'Composiet-Raffinaderij',
  },
  artisan: {
    1: 'Ambachtshuis',
    2: 'Meester-Atelier',
    3: 'Cultuur-Manufactuur',
  },
  market: {
    1: 'Marktplaats',
    2: 'Handelsbeurs',
    3: 'Wereld-Handelscentrum',
  },
  farm: {
    1: 'Boerderij',
    2: 'Hoeve-Domein',
    3: 'Agro-Biokoepel',
  },
  barracks: {
    1: 'Kazerne',
    2: 'Wapenacademie',
    3: 'Tactisch Commando',
  },
};

export const BUILDING_UPGRADE_COSTS: Record<
  SpecializableBuildingClass,
  Record<1 | 2, ResourceCost>
> = {
  school: {
    1: { materials: 38, gold: 45 },
    2: { materials: 55, alloys: 32, gold: 80 },
  },
  workshop: {
    1: { materials: 34, stone: 25 },
    2: { materials: 52, alloys: 28, gold: 50 },
  },
  foundry: {
    1: { materials: 50, alloys: 18 },
    2: { materials: 68, alloys: 42, aether: 25 },
  },
  artisan: {
    1: { materials: 34, gold: 40 },
    2: { materials: 50, alloys: 26, gold: 70 },
  },
  market: {
    1: { materials: 38, gold: 50 },
    2: { materials: 56, alloys: 24, gold: 85 },
  },
  farm: {
    1: { materials: 26, timber: 20 },
    2: { materials: 40, alloys: 20, gold: 40 },
  },
  barracks: {
    1: { materials: 38, ore: 28 },
    2: { materials: 54, alloys: 34, gold: 65 },
  },
};

export const BUILDING_DOCTRINES: Record<
  SpecializableBuildingClass,
  { A: BuildingDoctrineSpec; B: BuildingDoctrineSpec }
> = {
  school: {
    A: {
      id: 'A',
      name: 'Volksonderwijs',
      shortLabel: 'Volksonderwijs',
      summary: '+Tevredenheid & +18% belasting bij nabije woonhuizen',
      pros: '+8 lokale tevredenheid · +18% huizenbelasting',
      speedMult: 1.0,
      inputCostMult: 1.0,
      goldUpkeepPerSec: 0,
      localHappinessDelta: 8,
      knowledgeMult: 1.0,
      houseTaxBonus: 0.18,
      directGoldMult: 1.0,
      foodOutputMult: 1.0,
      trainSpeedMult: 1.0,
      unitHpMult: 1.0,
    },
    B: {
      id: 'B',
      name: 'Genetisch Onderzoekslab',
      shortLabel: 'Genetisch Lab',
      summary: '+45% Kennis-generatie met licht goud-onderhoud',
      pros: '+45% Kennis / sec',
      cons: '-0.45 Goud/s onderhoud',
      speedMult: 1.0,
      inputCostMult: 1.0,
      goldUpkeepPerSec: 0.45,
      localHappinessDelta: 0,
      knowledgeMult: 1.45,
      houseTaxBonus: 0,
      directGoldMult: 1.0,
      foodOutputMult: 1.0,
      trainSpeedMult: 1.0,
      unitHpMult: 1.0,
    },
  },
  workshop: {
    A: {
      id: 'A',
      name: 'Duurzaam Gilde-Ambacht',
      shortLabel: 'Gilde-Ambacht',
      summary: '-25% grondstofverbruik & schone wijk',
      pros: '-25% grondstofverbruik · +3 tevredenheid',
      speedMult: 1.0,
      inputCostMult: 0.75,
      goldUpkeepPerSec: 0,
      localHappinessDelta: 3,
      knowledgeMult: 1.0,
      houseTaxBonus: 0,
      directGoldMult: 1.0,
      foodOutputMult: 1.0,
      trainSpeedMult: 1.0,
      unitHpMult: 1.0,
    },
    B: {
      id: 'B',
      name: 'Industriële Overdrive',
      shortLabel: 'Overdrive',
      summary: '+55% snelheid, maar extra goud-onderhoud & hinder ernaast',
      pros: '+55% productiesnelheid',
      cons: '-0.5 Goud/s · -10 woontevredenheid ernaast',
      speedMult: 1.55,
      inputCostMult: 1.0,
      goldUpkeepPerSec: 0.5,
      localHappinessDelta: -10,
      knowledgeMult: 1.0,
      houseTaxBonus: 0,
      directGoldMult: 1.0,
      foodOutputMult: 1.0,
      trainSpeedMult: 1.0,
      unitHpMult: 1.0,
    },
  },
  foundry: {
    A: {
      id: 'A',
      name: 'Duurzaam Gilde-Ambacht',
      shortLabel: 'Gilde-Ambacht',
      summary: '-25% erts/aether-verbruik & schone oven',
      pros: '-25% grondstofverbruik · schoon',
      speedMult: 1.0,
      inputCostMult: 0.75,
      goldUpkeepPerSec: 0,
      localHappinessDelta: 2,
      knowledgeMult: 1.0,
      houseTaxBonus: 0,
      directGoldMult: 1.0,
      foodOutputMult: 1.0,
      trainSpeedMult: 1.0,
      unitHpMult: 1.0,
    },
    B: {
      id: 'B',
      name: 'Industriële Overdrive',
      shortLabel: 'Overdrive',
      summary: '+55% smeltsnelheid, maar goud-onderhoud & zware rook',
      pros: '+55% productiesnelheid',
      cons: '-0.7 Goud/s · -12 woontevredenheid ernaast',
      speedMult: 1.55,
      inputCostMult: 1.0,
      goldUpkeepPerSec: 0.7,
      localHappinessDelta: -12,
      knowledgeMult: 1.0,
      houseTaxBonus: 0,
      directGoldMult: 1.0,
      foodOutputMult: 1.0,
      trainSpeedMult: 1.0,
      unitHpMult: 1.0,
    },
  },
  artisan: {
    A: {
      id: 'A',
      name: 'Meester-Handwerk',
      shortLabel: 'Meester-Handwerk',
      summary: '-25% grondstofverbruik & hoge wijktevredenheid',
      pros: '-25% grondstofverbruik · +6 tevredenheid',
      speedMult: 1.0,
      inputCostMult: 0.75,
      goldUpkeepPerSec: 0,
      localHappinessDelta: 6,
      knowledgeMult: 1.0,
      houseTaxBonus: 0,
      directGoldMult: 1.0,
      foodOutputMult: 1.0,
      trainSpeedMult: 1.0,
      unitHpMult: 1.0,
    },
    B: {
      id: 'B',
      name: 'Luxe Massaproductie',
      shortLabel: 'Massaproductie',
      summary: '+50% productiesnelheid, maar extra onderhoud & drukte',
      pros: '+50% welvaart-output',
      cons: '-0.45 Goud/s · -6 woontevredenheid ernaast',
      speedMult: 1.5,
      inputCostMult: 1.0,
      goldUpkeepPerSec: 0.45,
      localHappinessDelta: -6,
      knowledgeMult: 1.0,
      houseTaxBonus: 0,
      directGoldMult: 1.0,
      foodOutputMult: 1.0,
      trainSpeedMult: 1.0,
      unitHpMult: 1.0,
    },
  },
  market: {
    A: {
      id: 'A',
      name: 'Vrije Gildemarkt',
      shortLabel: 'Gildemarkt',
      summary: '+25% extra huizenbelasting & bloeiende woonwijk',
      pros: '+25% huizenbelasting · +6 tevredenheid',
      speedMult: 1.0,
      inputCostMult: 1.0,
      goldUpkeepPerSec: 0,
      localHappinessDelta: 6,
      knowledgeMult: 1.0,
      houseTaxBonus: 0.25,
      directGoldMult: 1.0,
      foodOutputMult: 1.0,
      trainSpeedMult: 1.0,
      unitHpMult: 1.0,
    },
    B: {
      id: 'B',
      name: 'Tol & Accijns-Beurs',
      shortLabel: 'Accijns-Beurs',
      summary: '+55% directe markt-goudopbrengst, maar lagere tevredenheid',
      pros: '+55% markt-inkomsten',
      cons: '-8 woontevredenheid ernaast',
      speedMult: 1.0,
      inputCostMult: 1.0,
      goldUpkeepPerSec: 0,
      localHappinessDelta: -8,
      knowledgeMult: 1.0,
      houseTaxBonus: 0,
      directGoldMult: 1.55,
      foodOutputMult: 1.0,
      trainSpeedMult: 1.0,
      unitHpMult: 1.0,
    },
  },
  farm: {
    A: {
      id: 'A',
      name: 'Ecologische Wisselbouw',
      shortLabel: 'Wisselbouw',
      summary: '+15% voedsel & groene buffer voor omliggende huizen',
      pros: '+15% voedsel · +5 lokale tevredenheid',
      speedMult: 1.0,
      inputCostMult: 1.0,
      goldUpkeepPerSec: 0,
      localHappinessDelta: 5,
      knowledgeMult: 1.0,
      houseTaxBonus: 0,
      directGoldMult: 1.0,
      foodOutputMult: 1.15,
      trainSpeedMult: 1.0,
      unitHpMult: 1.0,
    },
    B: {
      id: 'B',
      name: 'Intensieve Teelt',
      shortLabel: 'Intensieve Teelt',
      summary: '+50% voedselproductie, maar onderhoud & geuroverlast',
      pros: '+50% voedselproductie',
      cons: '-0.35 Goud/s · -7 woontevredenheid ernaast',
      speedMult: 1.0,
      inputCostMult: 1.0,
      goldUpkeepPerSec: 0.35,
      localHappinessDelta: -7,
      knowledgeMult: 1.0,
      houseTaxBonus: 0,
      directGoldMult: 1.0,
      foodOutputMult: 1.5,
      trainSpeedMult: 1.0,
      unitHpMult: 1.0,
    },
  },
  barracks: {
    A: {
      id: 'A',
      name: 'Gilde-Militie',
      shortLabel: 'Gilde-Militie',
      summary: '+20% eenheid-HP bij training & veilige stadswijk',
      pros: '+20% getrainde eenheid-HP · +4 tevredenheid',
      speedMult: 1.0,
      inputCostMult: 1.0,
      goldUpkeepPerSec: 0,
      localHappinessDelta: 4,
      knowledgeMult: 1.0,
      houseTaxBonus: 0,
      directGoldMult: 1.0,
      foodOutputMult: 1.0,
      trainSpeedMult: 1.0,
      unitHpMult: 1.2,
    },
    B: {
      id: 'B',
      name: 'Versnelde Dienstplicht',
      shortLabel: 'Dienstplicht',
      summary: '+45% trainingssnelheid, maar extra soldij & onrust ernaast',
      pros: '+45% trainingssnelheid',
      cons: '-0.5 Goud/s · -6 woontevredenheid ernaast',
      speedMult: 1.0,
      inputCostMult: 1.0,
      goldUpkeepPerSec: 0.5,
      localHappinessDelta: -6,
      knowledgeMult: 1.0,
      houseTaxBonus: 0,
      directGoldMult: 1.0,
      foodOutputMult: 1.0,
      trainSpeedMult: 1.45,
      unitHpMult: 1.0,
    },
  },
};

export function isSpecializableBuilding(
  buildingClass: BuildingClass
): buildingClass is SpecializableBuildingClass {
  return SPECIALIZABLE_SET.has(buildingClass);
}

export function getBuildingLevelName(
  buildingClass: BuildingClass,
  level: 1 | 2 | 3,
  fallbackName: string
): string {
  if (isSpecializableBuilding(buildingClass)) {
    return BUILDING_LEVEL_NAMES[buildingClass][level];
  }
  return fallbackName;
}

export function getBuildingLevelOutputMult(
  buildingClass: BuildingClass,
  level: 1 | 2 | 3
): number {
  if (buildingClass === 'school') {
    return level === 3 ? 2.25 : level === 2 ? 1.55 : 1.0;
  }
  return level === 3 ? 2.15 : level === 2 ? 1.5 : 1.0;
}

export function getBuildingLevelHpMult(level: 1 | 2 | 3): number {
  return level === 3 ? 1.75 : level === 2 ? 1.35 : 1.0;
}

export function getBuildingUpgradeCost(
  buildingClass: BuildingClass,
  currentLevel: 1 | 2 | 3
): ResourceCost | null {
  if (currentLevel === 3) return null;
  if (!isSpecializableBuilding(buildingClass)) return null;
  return BUILDING_UPGRADE_COSTS[buildingClass][currentLevel];
}

export function getBuildingDoctrines(
  buildingClass: BuildingClass
): { A: BuildingDoctrineSpec; B: BuildingDoctrineSpec } | null {
  if (!isSpecializableBuilding(buildingClass)) return null;
  return BUILDING_DOCTRINES[buildingClass];
}

export function getActiveDoctrineSpec(b: BuildingEntity): BuildingDoctrineSpec | null {
  const pair = getBuildingDoctrines(b.buildingClass);
  if (!pair) return null;
  return b.doctrine === 'B' ? pair.B : pair.A;
}

function canAffordCost(resources: ResourcePool, cost: ResourceCost): boolean {
  for (const key of ALL_RESOURCE_KEYS) {
    const need = cost[key] ?? 0;
    if (need > 0 && resources[key] < need) return false;
  }
  return true;
}

function spendCost(resources: ResourcePool, cost: ResourceCost): void {
  for (const key of ALL_RESOURCE_KEYS) {
    const need = cost[key] ?? 0;
    if (need > 0) {
      resources[key] = Math.max(0, resources[key] - need);
    }
  }
}

/**
 * Computes continuous knowledge/second output for a single constructed School
 * scaled by surrounding residential houses, house tiers, building level
 * (L1 Dorpsschool -> L2 Gilde-Academie -> L3 Modern Onderzoeksinstituut),
 * school doctrine (Volksonderwijs vs Genetisch Onderzoekslab), DNA A-factor, and tech bonuses.
 */
export function computeSchoolKnowledgeRate(
  school: BuildingEntity,
  houses: BuildingEntity[],
  dnaTechRate: number,
  techMods: TechModifiers
): { rate: number; nearbyHouseCount: number } {
  const auraPx = SCHOOL_AURA_TILES * TILE_SIZE;
  let nearbyHouseCount = 0;
  let tierWeightedScore = 0;

  for (let i = 0; i < houses.length; i++) {
    const h = houses[i];
    if (Math.hypot(h.x - school.x, h.y - school.y) <= auraPx) {
      nearbyHouseCount++;
      tierWeightedScore += h.houseTier;
    }
  }

  const levelMult = getBuildingLevelOutputMult('school', school.buildingLevel);
  const doctrine = getActiveDoctrineSpec(school);
  const doctrineMult = doctrine?.knowledgeMult ?? 1.0;
  const eff = school.efficiency || 1.0;

  // Base 0.9 + strong scaling from nearby houses (+0.65 per house + 0.35 per house tier)
  const rawRate = (0.9 + nearbyHouseCount * 0.65 + tierWeightedScore * 0.35) * levelMult;
  const totalRate = rawRate * doctrineMult * dnaTechRate * techMods.education * eff;

  return {
    rate: Number(totalRate.toFixed(2)),
    nearbyHouseCount,
  };
}

/**
 * Steps continuous knowledge generation for all factions' schools.
 * Called every simulation tick from stepEconomyAndBuild.
 */
export function stepSchoolKnowledgeGeneration(state: GameWorldState, dt: number): void {
  for (const faction of state.factions) {
    const runtime = state.factionRuntime[faction.id];
    if (!runtime) continue;

    const ageMod = faction.profile.ages[runtime.age];
    const dnaTechRate = Math.max(0.75, 0.7 + 0.3 * ageMod.multipliers.A);
    const schools: BuildingEntity[] = [];
    const houses: BuildingEntity[] = [];

    for (let i = 0; i < state.buildings.length; i++) {
      const b = state.buildings[i];
      if (b.factionId !== faction.id || !b.isConstructed || b.hp <= 0) continue;
      if (b.buildingClass === 'school') schools.push(b);
      else if (b.buildingClass === 'house') houses.push(b);
    }

    let factionKnowledgeRate = 0;
    for (let i = 0; i < schools.length; i++) {
      const sc = schools[i];
      const { rate, nearbyHouseCount } = computeSchoolKnowledgeRate(
        sc,
        houses,
        dnaTechRate,
        runtime.techModifiers
      );
      sc.nearbyHouses = nearbyHouseCount;
      sc.taxPerSec = rate;
      sc.isOperating = true;
      factionKnowledgeRate += rate;
      runtime.resources.knowledge += rate * dt;

      // Apply gold upkeep for Genetisch Onderzoekslab if active
      const doc = getActiveDoctrineSpec(sc);
      if (doc && doc.goldUpkeepPerSec > 0) {
        runtime.resources.gold = Math.max(0, runtime.resources.gold - doc.goldUpkeepPerSec * dt);
      }
    }

    runtime.knowledgePerSec = Number(factionKnowledgeRate.toFixed(2));
  }
}

/**
 * Upgrades a completed specializable building (Tier 1 -> Tier 2 -> Tier 3)
 * using processed materials / alloys.
 */
export function upgradeBuildingLevel(state: GameWorldState, buildingId: number): boolean {
  const b = state.buildings.find((item) => item.id === buildingId);
  if (!b || !b.isConstructed || b.hp <= 0 || b.buildingLevel >= 3) return false;
  if (!isSpecializableBuilding(b.buildingClass)) return false;

  const faction = state.factions.find((f) => f.id === b.factionId);
  const runtime = state.factionRuntime[b.factionId];
  if (!faction || !runtime) return false;

  const cost = getBuildingUpgradeCost(b.buildingClass, b.buildingLevel);
  if (!cost || !canAffordCost(runtime.resources, cost)) return false;

  spendCost(runtime.resources, cost);

  const nextLevel = (b.buildingLevel + 1) as 2 | 3;
  b.buildingLevel = nextLevel;
  const bp = faction.profile.ages[runtime.age].buildings[b.buildingClass];
  b.name = getBuildingLevelName(b.buildingClass, nextLevel, bp.name);

  const hpRatio = b.maxHp > 0 ? b.hp / b.maxHp : 1;
  const newMaxHp = Math.round(
    bp.hp * getBuildingLevelHpMult(nextLevel) * runtime.techModifiers.defense
  );
  b.maxHp = newMaxHp;
  b.hp = Math.min(newMaxHp, Math.max(1, Math.round(newMaxHp * Math.max(hpRatio, 0.85))));
  b.mutationPulse = 0.9;

  if (b.factionId === state.playerFactionId) {
    state.combatEffects.push({
      id: state.nextEffectId++,
      kind: 'floatText',
      x: b.x,
      y: b.y - 28,
      color: '#E5B869',
      text: `${b.name} (Tier ${nextLevel})!`,
      age: 0,
      duration: 1.6,
    });
  }

  return true;
}

/**
 * Switches a completed building's active Werkwijze-Doctrine (A vs B).
 */
export function setBuildingDoctrine(
  state: GameWorldState,
  buildingId: number,
  doctrine: BuildingDoctrineId
): boolean {
  const b = state.buildings.find((item) => item.id === buildingId);
  if (!b || !b.isConstructed || b.hp <= 0) return false;
  if (!isSpecializableBuilding(b.buildingClass)) return false;
  if (b.doctrine === doctrine) return false;

  b.doctrine = doctrine;
  b.mutationPulse = 0.55;

  const spec = getActiveDoctrineSpec(b);
  if (spec && b.factionId === state.playerFactionId) {
    state.combatEffects.push({
      id: state.nextEffectId++,
      kind: 'floatText',
      x: b.x,
      y: b.y - 24,
      color: doctrine === 'A' ? '#34D399' : '#F59E0B',
      text: spec.shortLabel,
      age: 0,
      duration: 1.25,
    });
  }

  return true;
}

/**
 * Researches a DNA-driven Tech-Tree node using accumulated knowledge and locks in Pad A or Pad B.
 * Immediately recalculates TechModifiers and applies live speed/HP updates to existing forces.
 */
export function researchTechNode(
  state: GameWorldState,
  factionId: string,
  nodeId: string,
  branch: TechBranchId
): boolean {
  const faction = state.factions.find((f) => f.id === factionId);
  const runtime = state.factionRuntime[factionId];
  if (!faction || !runtime) return false;

  if (runtime.researchedTechs[nodeId]) return false;

  const node = runtime.techTree.nodes.find((n) => n.id === nodeId);
  if (!node) return false;
  if (runtime.age < node.era) return false;
  if (runtime.resources.knowledge < node.knowledgeCost) return false;

  runtime.resources.knowledge = Math.max(0, runtime.resources.knowledge - node.knowledgeCost);
  runtime.researchedTechs[nodeId] = branch;

  const prevDefense = runtime.techModifiers.defense;
  const guestEffects = runtime.guestPatents.flatMap((p) => p.effects);
  const nextMods = computeTechModifiers(runtime.techTree, runtime.researchedTechs, guestEffects);
  runtime.techModifiers = nextMods;

  // Apply road speed & defense HP modifiers immediately to existing units and buildings
  const ageMod = faction.profile.ages[runtime.age];
  const defenseRatio = prevDefense > 0 ? nextMods.defense / prevDefense : 1;

  for (let i = 0; i < state.units.length; i++) {
    const u = state.units[i];
    if (u.factionId !== factionId || u.hp <= 0) continue;
    const bp = ageMod.units[u.unitClass];
    u.speed = toPixelsPerSecond(bp.speed * nextMods.roads);
    if (Math.abs(defenseRatio - 1) > 0.001) {
      const hpFrac = u.maxHp > 0 ? u.hp / u.maxHp : 1;
      u.maxHp = Math.max(10, Math.round(u.maxHp * defenseRatio));
      u.hp = Math.min(u.maxHp, Math.max(1, Math.round(u.maxHp * hpFrac)));
    }
    u.mutationPulse = 0.7;
  }

  if (Math.abs(defenseRatio - 1) > 0.001) {
    for (let i = 0; i < state.buildings.length; i++) {
      const b = state.buildings[i];
      if (b.factionId !== factionId || b.hp <= 0) continue;
      const hpFrac = b.maxHp > 0 ? b.hp / b.maxHp : 1;
      b.maxHp = Math.max(40, Math.round(b.maxHp * defenseRatio));
      b.hp = Math.min(b.maxHp, Math.max(1, Math.round(b.maxHp * hpFrac)));
      b.mutationPulse = 0.65;
    }
  }

  if (factionId === state.playerFactionId) {
    const picked = branch === 'A' ? node.branchA : node.branchB;
    const effectsSummary = picked.effects
      .map(
        (e) =>
          `${e.percent > 0 ? '+' : ''}${e.percent}% ${TECH_DOMAIN_LABELS[e.domain]}`
      )
      .join(' · ');

    state.mutationToast = {
      age: node.era,
      title: `Onderzoek voltooid · ${node.name}`,
      detail: `${node.codonCode} · Pad ${branch} (${picked.name}): ${effectsSummary}`,
      remaining: 4.5,
    };
  }

  return true;
}
