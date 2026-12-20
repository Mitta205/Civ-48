export type CoreBase = 'F' | 'V' | 'A' | 'K' | 'S' | 'X' | 'O' | 'N';
export type CatalystSymbol = '!' | '?';
export type GeneSymbol = CoreBase | CatalystSymbol;

export const CORE_BASES: readonly CoreBase[] = ['F', 'V', 'A', 'K', 'S', 'X', 'O', 'N'] as const;
export const CATALYSTS: readonly CatalystSymbol[] = ['!', '?'] as const;

export type AgeTier = 1 | 2 | 3 | 4 | 5;
export const AGE_TIERS: readonly AgeTier[] = [1, 2, 3, 4, 5] as const;
export const AGE_ROMAN: Record<AgeTier, string> = {
  1: 'I',
  2: 'II',
  3: 'III',
  4: 'IV',
  5: 'V',
};
export const AGE_LABELS: Record<AgeTier, string> = {
  1: 'Steentijd',
  2: 'Bronstijd',
  3: 'Middeleeuwen',
  4: 'Industrieel',
  5: 'Modern',
};
export const AGE_GENE_STATUS: Record<AgeTier, string> = {
  1: 'Pos0 100%',
  2: 'Pos1 50%',
  3: 'Pos1 100%',
  4: 'Pos2 50%',
  5: 'Pos2 100%',
};

export type GameSpeed = 0 | 1 | 2 | 4;

export type RawResourceKey = 'food' | 'timber' | 'stone' | 'ore' | 'aether';
export type ProcessedResourceKey = 'materials' | 'alloys' | 'consumerGoods';
export type MacroResourceKey = 'gold' | 'knowledge';
export type ResourceKey = RawResourceKey | ProcessedResourceKey | MacroResourceKey;

export const RAW_RESOURCE_KEYS: readonly RawResourceKey[] = [
  'food',
  'timber',
  'stone',
  'ore',
  'aether',
] as const;

export const PROCESSED_RESOURCE_KEYS: readonly ProcessedResourceKey[] = [
  'materials',
  'alloys',
  'consumerGoods',
] as const;

export const MACRO_RESOURCE_KEYS: readonly MacroResourceKey[] = ['gold', 'knowledge'] as const;

export const ALL_RESOURCE_KEYS: readonly ResourceKey[] = [
  ...RAW_RESOURCE_KEYS,
  ...PROCESSED_RESOURCE_KEYS,
  ...MACRO_RESOURCE_KEYS,
] as const;

export interface ResourcePool {
  food: number;
  timber: number;
  stone: number;
  ore: number;
  aether: number;
  materials: number;
  alloys: number;
  consumerGoods: number;
  gold: number;
  knowledge: number;
}

export type ResourceCost = Partial<ResourcePool>;

export type UnitClass = 'worker' | 'vanguard' | 'flanker' | 'ranged' | 'apex';
export type BuildingCategory = 'citizens' | 'industry' | 'scienceTrade' | 'defense';

export type BuildingClass =
  | 'nexus'
  | 'house'
  | 'road'
  | 'monument'
  | 'farm'
  | 'lumberCamp'
  | 'quarryMine'
  | 'workshop'
  | 'foundry'
  | 'artisan'
  | 'school'
  | 'market'
  | 'barracks'
  | 'tower'
  | 'fort';

export const ALL_BUILDING_CLASSES: readonly BuildingClass[] = [
  'nexus',
  'house',
  'road',
  'monument',
  'farm',
  'lumberCamp',
  'quarryMine',
  'workshop',
  'artisan',
  'foundry',
  'market',
  'school',
  'barracks',
  'tower',
  'fort',
] as const;

export type ChassisType = 'bipedal' | 'insectoid' | 'hover' | 'tracked';
export type CultureArchetypeId = 'universal_empire' | 'balanced_domain' | 'extremist_cult';
export type AiDoctrineId = 'rush' | 'boom' | 'turtle' | 'skirmish';

/** Format: XXX.XXX.XXX.XXX:XXX.XXX.XXX.XXX:XXX.XXX.XXX.XXX:XXX.XXX.XXX.XXX */
export type CIV48String = string;

export interface ParsedCodon {
  chromosome: 1 | 2 | 3 | 4;
  codonIndex: 0 | 1 | 2 | 3;
  raw: string;
  symbols: [GeneSymbol, GeneSymbol, GeneSymbol];
  resolved: [CoreBase, CoreBase, CoreBase];
  hasOverdrive: boolean;
  hasAnomaly: boolean;
  isTriplet: boolean;
  tripletBase: CoreBase | null;
  dominantBase: CoreBase;
}

export interface ResonanceTrait {
  id: string;
  base: CoreBase;
  relativeIndex: number;
  name: string;
  description: string;
  effectKey: string;
  value: number;
}

export interface ApexTrait {
  base: CoreBase;
  source: 'triplet' | 'chromosome3';
  name: string;
  title: string;
  description: string;
  specialMechanic: string;
}

export interface CultureProfile {
  id: CultureArchetypeId;
  label: string;
  entropy: number;
  ageUpgradeCostMult: number;
  topStatBonus: number;
  topStatBase: CoreBase;
  wallCostMult: number;
  summary: string;
}

export interface MorphologySpec {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  glowColor: string;
  chassis: ChassisType;
  symmetryScore: number; // 0 (chaos/jagged X) to 1 (strict symmetry S)
  jaggedness: number; // 0 to 1
  organicCurve: number; // 0 to 1
  armorBulk: number; // 0 to 1
  dominantBase: CoreBase;
}

export interface AiPersonality {
  doctrine: AiDoctrineId;
  label: string;
  aggression: number; // 0..1
  economyFocus: number; // 0..1
  fortification: number; // 0..1
  techGreed: number; // 0..1
}

export interface BaseVectorMap {
  F: number;
  V: number;
  A: number;
  K: number;
  S: number;
  X: number;
  O: number;
  N: number;
}

export interface UnitBlueprint {
  unitClass: UnitClass;
  name: string;
  roleLabel: string;
  hp: number;
  hpRegen: number;
  damage: number;
  attackSpeed: number; // attacks per second
  dps: number;
  armor: number;
  speed: number;
  range: number;
  vision: number;
  critChance: number;
  trainTime: number;
  powerIndex: number;
  costMultiplier: number;
  cost: ResourceCost;
  countersText: string;
  unlockAge: AgeTier;
}

export interface BuildingBlueprint {
  buildingClass: BuildingClass;
  category: BuildingCategory;
  name: string;
  roleLabel: string;
  chainLabel?: string;
  hp: number;
  armor: number;
  buildTime: number;
  vision: number;
  populationProvided: number;
  attackDamage: number;
  attackRange: number;
  cost: ResourceCost;
  unlockAge: AgeTier;
}

export interface AgeModifiers {
  age: AgeTier;
  rawWeights: BaseVectorMap;
  multipliers: BaseVectorMap; // Z-score normalized [0.70, 1.40]
  modulatorWeightFactor: number; // 0 in T1, 0.5 in T2, 1.0 in T3-T5
  latentWeightFactor: number; // 0 in T1-T3, 0.5 in T4, 1.0 in T5
  awakenedLatentBases: CoreBase[];
  gatherRateMult: number;
  carryCapacityBonus: number;
  buildSpeedMult: number;
  housePopBonus: number;
  ageUpgradeCostMult: number;
  overdriveCount: number;
  overdrivePenalty: number; // -0.15 per overdrive on opposing stat (capped)
  anomalyCritBonus: number;
  units: Record<UnitClass, UnitBlueprint>;
  buildings: Record<BuildingClass, BuildingBlueprint>;
}

export interface FactionProfile {
  dna: CIV48String;
  factionName: string;
  dominantBase: CoreBase;
  secondaryBase: CoreBase;
  chromosomes: [ParsedCodon[], ParsedCodon[], ParsedCodon[], ParsedCodon[]];
  triplets: ParsedCodon[];
  apexTrait: ApexTrait;
  resonances: ResonanceTrait[];
  culture: CultureProfile;
  morphology: MorphologySpec;
  aiPersonality: AiPersonality;
  overdriveCount: number;
  anomalyCount: number;
  ages: Record<AgeTier, AgeModifiers>;
}

/** Shared types prepared for Milestone 2+ WorldState integration */
export interface MatchParticipant {
  id: string;
  label: string;
  isPlayer: boolean;
  teamColor: string;
  dna: CIV48String;
  profile: FactionProfile;
}

export interface WorldState {
  tick: number;
  elapsedSeconds: number;
  mapWidth: number;
  mapHeight: number;
  factions: MatchParticipant[];
  decryptedCodonsByFaction: Record<string, boolean[]>;
}
