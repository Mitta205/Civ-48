import {
  AGE_TIERS,
  AgeModifiers,
  AgeTier,
  BaseVectorMap,
  BuildingBlueprint,
  BuildingClass,
  CIV48String,
  CORE_BASES,
  CoreBase,
  FactionProfile,
  ResourceCost,
  UnitBlueprint,
  UnitClass,
} from './genomeTypes';
import { getLatentFactor, getModulatorFactor, parseGenomeCore, ParsedGenomeCore } from './genomeParser';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function hashGenome(dna: string): number {
  let h = 2166136261;
  for (let i = 0; i < dna.length; i++) {
    h ^= dna.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const TITLE_PREFIXES: Record<CoreBase, [string, string, string]> = {
  F: ['IJzerlegioen', 'Staalvorsten', 'Ferro-Burcht'],
  V: ['Vita-Broederschap', 'Biokolonie', 'Levende Stam'],
  A: ['Aether-Conclaaf', 'Sterren-Orde', 'Plasma-Synode'],
  K: ['Kinetisch Verbond', 'Stormrijders', 'Bliksem-Horde'],
  S: ['Bastion-Rijk', 'Citadel-Raad', 'Archon-Dynastie'],
  X: ['Chaos-Zwerm', 'Breuklijn-Cultus', 'Vuurstorm-Klan'],
  O: ['Oikos-Gilde', 'Handels-Syndicaat', 'Oogst-Imperium'],
  N: ['Nox-Schaduwrijk', 'Nachtwacht-Orde', 'Sluier-Dominion'],
};

const NAME_SYLLABLES_A: Record<CoreBase, string[]> = {
  F: ['Fer', 'Krag', 'Thor', 'Bar'],
  V: ['Syl', 'Vyr', 'Bio', 'Mor'],
  A: ['Aet', 'Zeph', 'Lyr', 'Cel'],
  K: ['Vex', 'Kael', 'Rax', 'Zyn'],
  S: ['Sol', 'Val', 'Aeg', 'Kor'],
  X: ['Xar', 'Khor', 'Vra', 'Drak'],
  O: ['Oik', 'Aur', 'Mer', 'Tal'],
  N: ['Nox', 'Umb', 'Vael', 'Nyr'],
};

const NAME_SYLLABLES_B = ['is', 'on', 'ar', 'ek', 'ul', 'ath', 'or', 'en', 'ix', 'os'];

export function generateFactionName(
  dna: CIV48String,
  dominant: CoreBase,
  secondary: CoreBase
): string {
  const h = hashGenome(dna);
  const titleList = TITLE_PREFIXES[dominant];
  const title = titleList[h % titleList.length];
  const sylA = NAME_SYLLABLES_A[dominant][(h >>> 4) % 4];
  const sylMid = NAME_SYLLABLES_A[secondary][(h >>> 8) % 4].toLowerCase();
  const sylB = NAME_SYLLABLES_B[(h >>> 12) % NAME_SYLLABLES_B.length];
  const realm = `${sylA}${sylMid.slice(0, 2)}${sylB}`;
  return `${title} van ${realm}`;
}

/**
 * Zero-sum Z-score normalization across the 8 base vectors, clamped strictly to [0.70, 1.40].
 */
export function normalizeBaseVector(
  raw: BaseVectorMap,
  topStatBonus: number,
  topStatBase: CoreBase
): BaseVectorMap {
  const values = CORE_BASES.map((b) => raw[b]);
  const mean = values.reduce((sum, v) => sum + v, 0) / CORE_BASES.length;
  const variance =
    values.reduce((sum, v) => sum + (v - mean) * (v - mean), 0) / CORE_BASES.length;
  const sigma = Math.sqrt(variance);

  const result = {} as BaseVectorMap;
  for (const b of CORE_BASES) {
    const z = (raw[b] - mean) / (sigma + 0.001);
    let m = 1 + 0.18 * z;
    if (topStatBonus > 0 && b === topStatBase) {
      m += topStatBonus;
    }
    result[b] = Number(clamp(m, 0.7, 1.4).toFixed(3));
  }
  return result;
}

interface UnitBaseline {
  name: string;
  roleLabel: string;
  hp: number;
  damage: number;
  attackSpeed: number;
  armor: number;
  speed: number;
  range: number;
  vision: number;
  trainTime: number;
  cost: ResourceCost;
  countersText: string;
  unlockAge: AgeTier;
}

const UNIT_BASELINES: Record<UnitClass, UnitBaseline> = {
  worker: {
    name: 'Werker',
    roleLabel: 'Oogst & Bouw',
    hp: 45,
    damage: 5,
    attackSpeed: 0.8,
    armor: 0,
    speed: 3.2,
    range: 1.0,
    vision: 6.5,
    trainTime: 12,
    cost: { biomass: 45, ore: 5, aether: 0 },
    countersText: 'Oogst Biomassa, Erts & Aether; bouwt structuren',
    unlockAge: 1,
  },
  vanguard: {
    name: 'Vanguard',
    roleLabel: 'Zware Infanterie',
    hp: 120,
    damage: 14,
    attackSpeed: 0.9,
    armor: 3,
    speed: 2.7,
    range: 1.2,
    vision: 7.0,
    trainTime: 16,
    cost: { biomass: 45, ore: 35, aether: 0 },
    countersText: '+50% bonusschade tegen Flanker',
    unlockAge: 1,
  },
  flanker: {
    name: 'Flanker',
    roleLabel: 'Snelle Cavalerie',
    hp: 95,
    damage: 15,
    attackSpeed: 1.1,
    armor: 1,
    speed: 4.3,
    range: 1.3,
    vision: 8.5,
    trainTime: 18,
    cost: { biomass: 50, ore: 30, aether: 10 },
    countersText: '+50% bonusschade tegen Ranged & Apex',
    unlockAge: 2,
  },
  ranged: {
    name: 'Schutter',
    roleLabel: 'Afstandseenheid',
    hp: 65,
    damage: 13,
    attackSpeed: 1.05,
    armor: 0,
    speed: 3.1,
    range: 5.5,
    vision: 9.0,
    trainTime: 17,
    cost: { biomass: 30, ore: 25, aether: 25 },
    countersText: 'Kite-voordeel & +35% bonusschade tegen Vanguard',
    unlockAge: 1,
  },
  apex: {
    name: 'Apex Kolos',
    roleLabel: 'Fort Uniek & Belegering',
    hp: 280,
    damage: 32,
    attackSpeed: 0.8,
    armor: 5,
    speed: 2.6,
    range: 2.6,
    vision: 9.5,
    trainTime: 32,
    cost: { biomass: 75, ore: 90, aether: 65 },
    countersText: '+80% tegen gebouwen · Unieke Chromosoom-3 eigenschap',
    unlockAge: 3,
  },
};

const AGE_STAT_SCALE: Record<AgeTier, number> = {
  1: 1.0,
  2: 1.08,
  3: 1.18,
  4: 1.3,
  5: 1.44,
};

function buildUnitBlueprint(
  unitClass: UnitClass,
  age: AgeTier,
  m: BaseVectorMap,
  core: ParsedGenomeCore,
  overdrivePenalty: number
): UnitBlueprint {
  const base = UNIT_BASELINES[unitClass];
  const ageScale = AGE_STAT_SCALE[age];

  const baseHp = base.hp * ageScale;
  const baseDmg = base.damage * ageScale;
  const baseAs = base.attackSpeed;
  const baseDps = baseDmg * baseAs;

  // Map genetic multipliers to each unit class while respecting universal 60/40 RTS foundation
  let hpMult = 0.6 + 0.4 * ((m.F * 0.55 + m.V * 0.45) * (1 - overdrivePenalty * 0.35));
  let dmgMult = 0.6 + 0.4 * (m.F * 0.4 + m.X * 0.35 + m.A * 0.25);
  let asMult = 0.7 + 0.3 * m.K;
  let speedMult = 0.75 + 0.25 * m.K;
  let rangeMult = 1.0;

  if (unitClass === 'vanguard') {
    hpMult = 0.55 + 0.45 * (m.F * 0.7 + m.S * 0.3) * (1 - overdrivePenalty * 0.3);
    dmgMult = 0.65 + 0.35 * (m.F * 0.65 + m.X * 0.35);
  } else if (unitClass === 'flanker') {
    speedMult = 0.65 + 0.35 * m.K;
    dmgMult = 0.6 + 0.4 * (m.K * 0.5 + m.N * 0.25 + m.X * 0.25);
  } else if (unitClass === 'ranged') {
    rangeMult = 0.82 + 0.18 * (m.A * 0.7 + m.N * 0.3);
    dmgMult = 0.6 + 0.4 * (m.A * 0.65 + m.X * 0.35);
  } else if (unitClass === 'apex') {
    const ab = core.apexTrait.base;
    hpMult = 0.55 + 0.45 * (m.F * 0.5 + m[ab] * 0.5);
    dmgMult = 0.55 + 0.45 * (m[ab] * 0.65 + m.X * 0.35);
    if (ab === 'A' || ab === 'N') rangeMult = 1.28 * (0.85 + 0.15 * m.A);
    if (ab === 'K') speedMult = 1.15 * (0.75 + 0.25 * m.K);
  } else if (unitClass === 'worker') {
    hpMult = 0.75 + 0.25 * m.V;
    speedMult = 0.8 + 0.2 * (m.O * 0.5 + m.K * 0.5);
  }

  const hp = Math.round(baseHp * hpMult);
  const damage = round1(baseDmg * dmgMult);
  const attackSpeed = Number((baseAs * asMult).toFixed(2));
  const dps = round1(damage * attackSpeed);
  const armor = Math.max(0, Math.round(base.armor * (0.65 + 0.35 * m.F) + (m.F > 1.15 ? 1 : 0)));
  const speed = Number((base.speed * speedMult).toFixed(2));
  const range = Number((base.range * rangeMult).toFixed(1));
  const vision = Number((base.vision * (0.8 + 0.2 * m.N)).toFixed(1));
  const hpRegen = Number((0.25 * m.V + (unitClass === 'apex' && core.apexTrait.base === 'V' ? 4.5 : 0)).toFixed(2));
  const critChance = Number(
    clamp(0.05 * m.X + core.anomalyCount * 0.05, 0.02, 0.45).toFixed(2)
  );
  const trainTime = Math.max(6, Math.round(base.trainTime / (0.75 + 0.25 * m.V)));

  // Lanchester Cost Damper
  const hpRatio = hp / baseHp;
  const dpsRatio = dps / baseDps;
  const speedFactor = Math.pow(speed / base.speed, 0.45);
  const rangeFactor = Math.pow(range / base.range, 0.35);
  const powerIndex = Number((hpRatio * dpsRatio * speedFactor * rangeFactor).toFixed(3));
  const oikosDiscount = 1 - (m.O - 1) * 0.18;
  const costMultiplier = Number(
    clamp(Math.pow(powerIndex, 0.65) * oikosDiscount, 0.8, 1.45).toFixed(3)
  );

  // Subtle economy resource affinity skew (V -> Biomass, F -> Ore, A -> Aether)
  const cost: ResourceCost = {
    biomass: Math.round(base.cost.biomass * costMultiplier * (0.9 + 0.1 * m.V)),
    ore: Math.round(base.cost.ore * costMultiplier * (0.9 + 0.1 * m.F)),
    aether: Math.round(base.cost.aether * costMultiplier * (0.9 + 0.1 * m.A)),
  };

  return {
    unitClass,
    name: unitClass === 'apex' ? core.apexTrait.name : base.name,
    roleLabel: base.roleLabel,
    hp,
    hpRegen,
    damage,
    attackSpeed,
    dps,
    armor,
    speed,
    range,
    vision,
    critChance,
    trainTime,
    powerIndex,
    costMultiplier,
    cost,
    countersText: base.countersText,
    unlockAge: base.unlockAge,
  };
}

function buildBuildings(
  age: AgeTier,
  m: BaseVectorMap,
  core: ParsedGenomeCore
): Record<BuildingClass, BuildingBlueprint> {
  const s = AGE_STAT_SCALE[age];
  const hpFactor = 0.65 + 0.35 * (m.S * 0.65 + m.F * 0.35);
  const buildSpeed = 0.75 + 0.25 * (m.O * 0.55 + m.S * 0.45);
  const wallMult = core.culture.wallCostMult;

  const mk = (
    buildingClass: BuildingClass,
    name: string,
    roleLabel: string,
    hp: number,
    armor: number,
    buildTime: number,
    vision: number,
    pop: number,
    atk: number,
    range: number,
    cost: ResourceCost,
    unlockAge: AgeTier
  ): BuildingBlueprint => ({
    buildingClass,
    name,
    roleLabel,
    hp: Math.round(hp * s * hpFactor),
    armor: Math.round(armor * (0.75 + 0.25 * m.F)),
    buildTime: Math.max(8, Math.round(buildTime / buildSpeed)),
    vision: Number((vision * (0.85 + 0.15 * m.N)).toFixed(1)),
    populationProvided: pop,
    attackDamage: atk > 0 ? Math.round(atk * s * (0.75 + 0.25 * m.A)) : 0,
    attackRange: range > 0 ? Number((range * (0.85 + 0.15 * m.S)).toFixed(1)) : 0,
    cost,
    unlockAge,
  });

  const housePop = 5 + (m.O > 1.12 || m.V > 1.15 ? 2 : 0);

  return {
    nexus: mk('nexus', 'Nexus Citadel', 'Hoofdgebouw & Opslag', 1400, 6, 60, 12, 10, 12, 6, { biomass: 0, ore: 300, aether: 100 }, 1),
    house: mk('house', 'Woonkwartier', `+${housePop} Populatie`, 320, 2, 16, 6, housePop, 0, 0, { biomass: 35, ore: 25, aether: 0 }, 1),
    barracks: mk('barracks', 'Kazerne', 'Traint Infanterie & Cavalerie', 750, 4, 28, 8, 0, 0, 0, { biomass: 40, ore: 110, aether: 20 }, 1),
    tower: mk('tower', 'Wachttoren', 'Verdediging & Zicht', 540, 5, 24, 13, 0, 18, 7.5, { biomass: 0, ore: Math.round(85 * wallMult), aether: Math.round(35 * wallMult) }, 2),
    fort: mk('fort', 'Fort Bastion', 'Apex-Productie & Vesting', 1850, 9, 55, 13, 5, 30, 8.5, { biomass: 50, ore: Math.round(240 * wallMult), aether: Math.round(130 * wallMult) }, 3),
  };
}

export function buildFactionProfile(dnaInput: CIV48String): FactionProfile {
  const core = parseGenomeCore(dnaInput);
  const factionName = generateFactionName(core.dna, core.dominantBase, core.secondaryBase);
  const overdrivePenalty = Number(Math.min(0.3, core.overdriveCount * 0.15).toFixed(2));
  const anomalyCritBonus = Number((core.anomalyCount * 0.05).toFixed(2));

  const ages = {} as Record<AgeTier, AgeModifiers>;

  AGE_TIERS.forEach((age) => {
    const rawWeights = core.ageRawWeights[age];
    const multipliers = normalizeBaseVector(
      rawWeights,
      core.culture.topStatBonus,
      core.culture.topStatBase
    );

    const units = {
      worker: buildUnitBlueprint('worker', age, multipliers, core, overdrivePenalty),
      vanguard: buildUnitBlueprint('vanguard', age, multipliers, core, overdrivePenalty),
      flanker: buildUnitBlueprint('flanker', age, multipliers, core, overdrivePenalty),
      ranged: buildUnitBlueprint('ranged', age, multipliers, core, overdrivePenalty),
      apex: buildUnitBlueprint('apex', age, multipliers, core, overdrivePenalty),
    };

    const buildings = buildBuildings(age, multipliers, core);
    const econPenalty = 1 - overdrivePenalty * 0.35;

    ages[age] = {
      age,
      rawWeights,
      multipliers,
      modulatorWeightFactor: getModulatorFactor(age),
      latentWeightFactor: getLatentFactor(age),
      awakenedLatentBases: core.ageAwakenedLatent[age],
      gatherRateMult: Number((multipliers.O * econPenalty).toFixed(2)),
      carryCapacityBonus: Math.round((multipliers.O - 0.85) * 10),
      buildSpeedMult: Number((0.75 + 0.25 * (multipliers.S * 0.5 + multipliers.O * 0.5)).toFixed(2)),
      housePopBonus: buildings.house.populationProvided - 5,
      ageUpgradeCostMult: Number(
        clamp(core.culture.ageUpgradeCostMult * (1.1 - 0.1 * multipliers.A), 0.75, 1.2).toFixed(2)
      ),
      overdriveCount: core.overdriveCount,
      overdrivePenalty,
      anomalyCritBonus,
      units,
      buildings,
    };
  });

  return {
    dna: core.dna,
    factionName,
    dominantBase: core.dominantBase,
    secondaryBase: core.secondaryBase,
    chromosomes: core.chromosomes,
    triplets: core.triplets,
    apexTrait: core.apexTrait,
    resonances: core.resonances,
    culture: core.culture,
    morphology: core.morphology,
    aiPersonality: core.aiPersonality,
    overdriveCount: core.overdriveCount,
    anomalyCount: core.anomalyCount,
    ages,
  };
}
