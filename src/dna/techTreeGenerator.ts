import { AgeTier, CoreBase, FactionProfile, ParsedCodon } from './genomeTypes';

export type TechDomain =
  | 'farming'
  | 'extraction'
  | 'processing'
  | 'roads'
  | 'education'
  | 'trade'
  | 'defense'
  | 'prosperity';

export type TechBranchId = 'A' | 'B';

export type TechIconKey =
  | 'wheat'
  | 'pickaxe'
  | 'cog'
  | 'route'
  | 'graduation'
  | 'coins'
  | 'shield'
  | 'sparkles';

export interface TechEffectDelta {
  domain: TechDomain;
  /** Signed percentage points, e.g. +18 or -10 */
  percent: number;
}

export interface TechBranchOption {
  branch: TechBranchId;
  name: string;
  subtitle: string;
  focusLabel: string;
  sourceBase: CoreBase;
  effects: TechEffectDelta[];
  /** Net point budget (strictly clamped to era guardrail [15..22]) */
  netBudget: number;
}

export interface TechNode {
  id: string;
  codonIndexGlobal: number; // 0..15
  chromosome: 1 | 2 | 3 | 4;
  codonSlot: 1 | 2 | 3 | 4;
  codonCode: string; // e.g. "Codon C2.1: O-V-A"
  codonRaw: string;
  resolvedBases: [CoreBase, CoreBase, CoreBase];
  hasOverdrive: boolean;
  hasAnomaly: boolean;
  isTriplet: boolean;
  era: AgeTier;
  knowledgeCost: number;
  name: string;
  flavor: string;
  icon: TechIconKey;
  primaryDomain: TechDomain;
  branchA: TechBranchOption;
  branchB: TechBranchOption;
}

export interface FactionTechTree {
  dna: string;
  factionName: string;
  nodes: TechNode[];
  nodesByEra: Record<AgeTier, TechNode[]>;
  eraBudgetCap: Record<AgeTier, number>;
  /** Verified true when every single node satisfies the zero-sum balance guardrail */
  balanceVerified: boolean;
}

export interface TechModifiers {
  farming: number;
  extraction: number;
  processing: number;
  roads: number;
  education: number;
  trade: number;
  defense: number;
  prosperity: number;
}

export const TECH_DOMAIN_LABELS: Record<TechDomain, string> = {
  farming: 'Landbouw',
  extraction: 'Grondstofwinning',
  processing: 'Verwerking',
  roads: 'Wegen & Logistiek',
  education: 'Scholing & Kennis',
  trade: 'Handel & Belasting',
  defense: 'Defensie & Krijgsmacht',
  prosperity: 'Welvaart & Bouw',
};

export const TECH_DOMAIN_ICONS: Record<TechDomain, TechIconKey> = {
  farming: 'wheat',
  extraction: 'pickaxe',
  processing: 'cog',
  roads: 'route',
  education: 'graduation',
  trade: 'coins',
  defense: 'shield',
  prosperity: 'sparkles',
};

/** Fixed normalized point budget per era (strictly within +15%..+22%) */
export const ERA_TECH_BUDGET: Record<AgeTier, number> = {
  1: 16,
  2: 18,
  3: 19,
  4: 20,
  5: 22,
};

/** Standardized knowledge cost per era */
export const ERA_KNOWLEDGE_COST: Record<AgeTier, number> = {
  1: 35,
  2: 75,
  3: 135,
  4: 220,
  5: 340,
};

/**
 * Deterministic mapping of all 16 codons (chromosome 1..4, slot 0..3) across the 5 historical eras:
 * Era I: 3 | Era II: 3 | Era III: 4 | Era IV: 3 | Era V: 3  (Total = 16)
 */
const CODON_ERA_ASSIGNMENT: ReadonlyArray<{
  chromosome: 1 | 2 | 3 | 4;
  codonIndex: 0 | 1 | 2 | 3;
  era: AgeTier;
}> = [
  // Era I — Steentijd (3)
  { chromosome: 1, codonIndex: 0, era: 1 },
  { chromosome: 1, codonIndex: 1, era: 1 },
  { chromosome: 2, codonIndex: 0, era: 1 },
  // Era II — Bronstijd (3)
  { chromosome: 1, codonIndex: 2, era: 2 },
  { chromosome: 2, codonIndex: 1, era: 2 },
  { chromosome: 2, codonIndex: 2, era: 2 },
  // Era III — Middeleeuwen (4)
  { chromosome: 1, codonIndex: 3, era: 3 },
  { chromosome: 2, codonIndex: 3, era: 3 },
  { chromosome: 3, codonIndex: 0, era: 3 },
  { chromosome: 4, codonIndex: 0, era: 3 },
  // Era IV — Industrieel (3)
  { chromosome: 3, codonIndex: 1, era: 4 },
  { chromosome: 3, codonIndex: 2, era: 4 },
  { chromosome: 4, codonIndex: 1, era: 4 },
  // Era V — Modern (3)
  { chromosome: 3, codonIndex: 3, era: 5 },
  { chromosome: 4, codonIndex: 2, era: 5 },
  { chromosome: 4, codonIndex: 3, era: 5 },
];

const BASE_PRIMARY_DOMAIN: Record<CoreBase, TechDomain> = {
  V: 'farming',
  O: 'trade',
  F: 'processing',
  S: 'prosperity',
  K: 'roads',
  A: 'education',
  X: 'defense',
  N: 'extraction',
};

const BASE_SECONDARY_DOMAIN: Record<CoreBase, TechDomain> = {
  V: 'prosperity',
  O: 'extraction',
  F: 'defense',
  S: 'defense',
  K: 'extraction',
  A: 'processing',
  X: 'processing',
  N: 'education',
};

/** Contrasting trade-off domain for Pad B (+30% coupled with -10% elsewhere) */
const DOMAIN_TRADEOFF_MAP: Record<TechDomain, TechDomain> = {
  farming: 'defense',
  extraction: 'prosperity',
  processing: 'prosperity',
  roads: 'defense',
  education: 'farming',
  trade: 'defense',
  defense: 'trade',
  prosperity: 'extraction',
};

const BASE_ADJECTIVES: Record<CoreBase, [string, string, string]> = {
  F: ['Ferro-Gepantserde', 'Stalen', 'Gesmede'],
  V: ['Biogene', 'Symbiotische', 'Vita-Kiemende'],
  A: ['Aetherische', 'Resonante', 'Kristallijne'],
  K: ['Kinetische', 'Gestroomlijnde', 'Snelle'],
  S: ['Geometrische', 'Bastion-', 'Gilde-'],
  X: ['Volatiele', 'Mutagene', 'Breuklijn-'],
  O: ['Oikos-', 'Mercantiele', 'Gouden'],
  N: ['Nox-Precisie', 'Verborgen', 'Sluier-'],
};

const DOMAIN_NOUNS_BY_ERA: Record<TechDomain, Record<AgeTier, string>> = {
  farming: {
    1: 'Zaai-Cultuur',
    2: 'Irrigatie-Terrassen',
    3: 'Drieslag-Agronomie',
    4: 'Bio-Kassen',
    5: 'Genetische Agro-Koepels',
  },
  extraction: {
    1: 'Vuursteen-Groeves',
    2: 'Bronzen Schachten',
    3: 'Waterkracht-Zagerijen',
    4: 'Stoom-Delving',
    5: 'Moleculaire Extractie',
  },
  processing: {
    1: 'Werkbank-Techniek',
    2: 'Brons-Gieterij',
    3: 'Meester-Gildeketens',
    4: 'Geautomatiseerde Walse',
    5: 'Nano-Composiet Synthese',
  },
  roads: {
    1: 'Verharde Sporen',
    2: 'Grind-Knooppunten',
    3: 'Kasseien-Netwerk',
    4: 'Spoor- & Steenwegen',
    5: 'Maglev-Corridors',
  },
  education: {
    1: 'Mondelinge Kronieken',
    2: 'Schrijvers-Klas',
    3: 'Gilde-Bibliotheek',
    4: 'Polytechnisch Instituut',
    5: 'Neurale DNA-Academie',
  },
  trade: {
    1: 'Ruil-Bazaars',
    2: 'Munt- & Maatstelsel',
    3: 'Hanze-Handelsrecht',
    4: 'Beurs-Syndicaat',
    5: 'Hyper-Handelsprotocol',
  },
  defense: {
    1: 'Palissade-Tactiek',
    2: 'Falanx-Formatie',
    3: 'Vesting-Artillerie',
    4: 'Staal-Fortificatie',
    5: 'Aegis-Krijgsdoctrine',
  },
  prosperity: {
    1: 'Haard-Gemeenschap',
    2: 'Stads-Aquaduct',
    3: 'Gilde-Stadsrechten',
    4: 'Volkshuisvesting',
    5: 'Arcologie-Stadsplan',
  },
};

const CHROMOSOME_FLAVOR: Record<1 | 2 | 3 | 4, string> = {
  1: 'Morfologie & Fundament (Chromosoom 1)',
  2: 'Economie & Keten-Logistiek (Chromosoom 2)',
  3: 'Defensie & Strijdkracht (Chromosoom 3)',
  4: 'Bestuur & Wetenschap (Chromosoom 4)',
};

const BRANCH_A_PREFIX: Record<CoreBase, string> = {
  F: 'Degelijke',
  V: 'Organische',
  A: 'Harmonische',
  K: 'Vloeiende',
  S: 'Ordelijke',
  X: 'Gerichte',
  O: 'Zuinige',
  N: 'Methodische',
};

const BRANCH_B_PREFIX: Record<CoreBase, string> = {
  F: 'Zware Overklok:',
  V: 'Hyper-Mutatie:',
  A: 'Aether-Overbelasting:',
  K: 'Turbo-Versnelling:',
  S: 'Totale Concentratie:',
  X: 'Chaos-Katalyse:',
  O: 'Hoog-Rendement:',
  N: 'Schaduw-Expeditie:',
};

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function resolveBranchBDomain(pos0Domain: TechDomain, pos1: CoreBase, pos2: CoreBase): TechDomain {
  const cand1 = BASE_PRIMARY_DOMAIN[pos1];
  if (cand1 !== pos0Domain) return cand1;
  const cand2 = BASE_PRIMARY_DOMAIN[pos2];
  if (cand2 !== pos0Domain) return cand2;
  const sec1 = BASE_SECONDARY_DOMAIN[pos1];
  if (sec1 !== pos0Domain) return sec1;
  return BASE_SECONDARY_DOMAIN[pos2];
}

export function createDefaultTechModifiers(): TechModifiers {
  return {
    farming: 1,
    extraction: 1,
    processing: 1,
    roads: 1,
    education: 1,
    trade: 1,
    defense: 1,
    prosperity: 1,
  };
}

export function computeTechModifiers(
  tree: FactionTechTree,
  researched: Record<string, TechBranchId>,
  extraEffects: readonly TechEffectDelta[] = []
): TechModifiers {
  const sums: Record<TechDomain, number> = {
    farming: 0,
    extraction: 0,
    processing: 0,
    roads: 0,
    education: 0,
    trade: 0,
    defense: 0,
    prosperity: 0,
  };

  for (const node of tree.nodes) {
    const picked = researched[node.id];
    if (!picked) continue;
    const branch = picked === 'A' ? node.branchA : node.branchB;
    for (const eff of branch.effects) {
      sums[eff.domain] += eff.percent;
    }
  }

  for (const eff of extraEffects) {
    sums[eff.domain] += eff.percent;
  }

  return {
    farming: Number(Math.max(0.65, 1 + sums.farming / 100).toFixed(3)),
    extraction: Number(Math.max(0.65, 1 + sums.extraction / 100).toFixed(3)),
    processing: Number(Math.max(0.65, 1 + sums.processing / 100).toFixed(3)),
    roads: Number(Math.max(0.7, 1 + sums.roads / 100).toFixed(3)),
    education: Number(Math.max(0.65, 1 + sums.education / 100).toFixed(3)),
    trade: Number(Math.max(0.65, 1 + sums.trade / 100).toFixed(3)),
    defense: Number(Math.max(0.7, 1 + sums.defense / 100).toFixed(3)),
    prosperity: Number(Math.max(0.65, 1 + sums.prosperity / 100).toFixed(3)),
  };
}

export function generateFactionTechTree(profile: FactionProfile): FactionTechTree {
  const nodes: TechNode[] = [];
  const nodesByEra: Record<AgeTier, TechNode[]> = {
    1: [],
    2: [],
    3: [],
    4: [],
    5: [],
  };

  let allBalanced = true;

  for (let i = 0; i < CODON_ERA_ASSIGNMENT.length; i++) {
    const slot = CODON_ERA_ASSIGNMENT[i];
    const codon: ParsedCodon = profile.chromosomes[slot.chromosome - 1][slot.codonIndex];
    const [b0, b1, b2] = codon.resolved;
    const era = slot.era;
    const budget = ERA_TECH_BUDGET[era]; // 16..22 (strictly within 15..22%)
    const cost = ERA_KNOWLEDGE_COST[era];
    const h = hashString(`${profile.dna}|${slot.chromosome}|${slot.codonIndex}|${codon.raw}`);

    const domainA = BASE_PRIMARY_DOMAIN[b0];
    const domainB = resolveBranchBDomain(domainA, b1, b2);
    let tradeoffDomain = DOMAIN_TRADEOFF_MAP[domainB];
    if (tradeoffDomain === domainB) {
      tradeoffDomain = domainA;
    }

    const adjList = BASE_ADJECTIVES[b0];
    const adj = adjList[h % adjList.length];
    const noun = DOMAIN_NOUNS_BY_ERA[domainA][era];
    const techName = `${adj} ${noun}`;

    // Strict Balance Guardrail:
    // Pad A: Pure capped bonus in [15%..22%] = era budget
    // Pad B: High-impact +30% coupled with -10% elsewhere (net = +20%, within balanced parity)
    const branchABonus = Math.max(15, Math.min(22, budget));
    const branchBBonus = 30;
    const branchBPenalty = -10;

    const branchA: TechBranchOption = {
      branch: 'A',
      name: `${BRANCH_A_PREFIX[b0]} ${TECH_DOMAIN_LABELS[domainA]}`,
      subtitle: `Stabiele Pos0-focus (${b0}) zonder neveneffect`,
      focusLabel: `Pos0: ${b0}`,
      sourceBase: b0,
      effects: [{ domain: domainA, percent: branchABonus }],
      netBudget: branchABonus,
    };

    const branchB: TechBranchOption = {
      branch: 'B',
      name: `${BRANCH_B_PREFIX[b1]} ${TECH_DOMAIN_LABELS[domainB]}`,
      subtitle: `Radicale Pos1/2-focus (${b1}/${b2}) met afruil op ${TECH_DOMAIN_LABELS[tradeoffDomain].toLowerCase()}`,
      focusLabel: `Pos1/2: ${b1}-${b2}`,
      sourceBase: b1,
      effects: [
        { domain: domainB, percent: branchBBonus },
        { domain: tradeoffDomain, percent: branchBPenalty },
      ],
      netBudget: branchBBonus + branchBPenalty,
    };

    if (
      branchA.netBudget < 15 ||
      branchA.netBudget > 22 ||
      branchB.netBudget < 15 ||
      branchB.netBudget > 22
    ) {
      allBalanced = false;
    }

    const codonLabelSlot = (slot.codonIndex + 1) as 1 | 2 | 3 | 4;
    const codonCode = `Codon C${slot.chromosome}.${codonLabelSlot}: ${b0}-${b1}-${b2}`;
    const id = `C${slot.chromosome}_${codonLabelSlot}`;

    const node: TechNode = {
      id,
      codonIndexGlobal: (slot.chromosome - 1) * 4 + slot.codonIndex,
      chromosome: slot.chromosome,
      codonSlot: codonLabelSlot,
      codonCode,
      codonRaw: codon.raw,
      resolvedBases: [b0, b1, b2],
      hasOverdrive: codon.hasOverdrive,
      hasAnomaly: codon.hasAnomaly,
      isTriplet: codon.isTriplet,
      era,
      knowledgeCost: cost,
      name: techName,
      flavor: CHROMOSOME_FLAVOR[slot.chromosome],
      icon: TECH_DOMAIN_ICONS[domainA],
      primaryDomain: domainA,
      branchA,
      branchB,
    };

    nodes.push(node);
    nodesByEra[era].push(node);
  }

  return {
    dna: profile.dna,
    factionName: profile.factionName,
    nodes,
    nodesByEra,
    eraBudgetCap: { ...ERA_TECH_BUDGET },
    balanceVerified: allBalanced,
  };
}
