import {
  AGE_TIERS,
  AgeTier,
  AiDoctrineId,
  AiPersonality,
  ApexTrait,
  BaseVectorMap,
  ChassisType,
  CIV48String,
  CORE_BASES,
  CoreBase,
  CultureProfile,
  GeneSymbol,
  MorphologySpec,
  ParsedCodon,
  ResonanceTrait,
} from './genomeTypes';
import { validateCIV48 } from './entropy';

export interface ParsedGenomeCore {
  dna: CIV48String;
  chromosomes: [ParsedCodon[], ParsedCodon[], ParsedCodon[], ParsedCodon[]];
  triplets: ParsedCodon[];
  apexTrait: ApexTrait;
  resonances: ResonanceTrait[];
  culture: CultureProfile;
  morphology: MorphologySpec;
  aiPersonality: AiPersonality;
  overdriveCount: number;
  anomalyCount: number;
  dominantBase: CoreBase;
  secondaryBase: CoreBase;
  ageRawWeights: Record<AgeTier, BaseVectorMap>;
  ageAwakenedLatent: Record<AgeTier, CoreBase[]>;
  domainWeights: [BaseVectorMap, BaseVectorMap, BaseVectorMap, BaseVectorMap];
}

const BASE_PALETTES: Record<CoreBase, { primary: string; secondary: string; accent: string; glow: string }> = {
  F: { primary: '#64748B', secondary: '#334155', accent: '#CBD5E1', glow: '#94A3B8' },
  V: { primary: '#2D6A4F', secondary: '#1B4332', accent: '#74C69D', glow: '#40916C' },
  A: { primary: '#1D4ED8', secondary: '#1E293B', accent: '#38BDF8', glow: '#60A5FA' },
  K: { primary: '#B45309', secondary: '#451A03', accent: '#FBBF24', glow: '#F59E0B' },
  S: { primary: '#92400E', secondary: '#292524', accent: '#E7C582', glow: '#D97706' },
  X: { primary: '#9F1239', secondary: '#3B0718', accent: '#FB7185', glow: '#F43F5E' },
  O: { primary: '#0F766E', secondary: '#134E4A', accent: '#5EEAD4', glow: '#14B8A6' },
  N: { primary: '#4C1D95', secondary: '#1E1B4B', accent: '#A78BFA', glow: '#8B5CF6' },
};

const APEX_TRAIT_TABLE: Record<CoreBase, Omit<ApexTrait, 'base' | 'source'>> = {
  F: { name: 'IJzeren Juggernaut', title: 'Pantser-Reflectie', description: 'Weerkaatst 25% van inkomende melee-schade en breekt poorten.', specialMechanic: '25% schade-reflectie + belegeringsram' },
  V: { name: 'Biokolos', title: 'Cel-Regeneratie', description: 'Genereert +6 HP/s en herstelt nabije eenheden bij gevecht.', specialMechanic: 'Hoge regeneratie + regeneratie-aura' },
  A: { name: 'Aether-Artillerie', title: 'Kettingbliksem', description: 'Vuurt lange-afstand plasma dat overspringt op 2 doelen.', specialMechanic: 'Kettingbliksem (3 doelen) + splash' },
  K: { name: 'Kinetische Raider', title: 'Blink-Aanval', description: 'Sprint naar vijandelijke linies met verwoestende charge-impact.', specialMechanic: 'Charge-dash + 2x eerste slag' },
  S: { name: 'Bastion-Strider', title: 'Formatie-Citadel', description: 'Projecteert een schildveld dat omliggende eenheden +20% pantser geeft.', specialMechanic: '+20% pantser-aura in straal' },
  X: { name: 'Chaos-Breker', title: 'Instabiele Nova', description: 'Explodeert bij kritieke treffers en deelt gebiedsschade uit.', specialMechanic: 'Explosieve crits + sterf-nova' },
  O: { name: 'Oikos-Reaver', title: 'Veld-Oogster', description: 'Zet verwoeste muren en torens direct om in grondstoffen.', specialMechanic: 'Grondstof-terugwinning op sloop' },
  N: { name: 'Nox-Stalker', title: 'Schaduw-Hinderlaag', description: 'Onzichtbaar bij stilstand; eerste schot negeert 50% pantser.', specialMechanic: 'Stealth-hinderlaag + pantserbreuk' },
};

const RESONANCE_TABLE: Record<CoreBase, { name: string; description: string; effectKey: string; value: number }> = {
  F: { name: 'Smeedijzeren Schroot', description: 'Verloren eenheden leveren +3 Erts terug aan de voorraad.', effectKey: 'ore_salvage', value: 3 },
  V: { name: 'Parasitaire Oogst', description: '+4 Biomassa direct bij elke uitgeschakelde vijand.', effectKey: 'biomass_on_kill', value: 4 },
  A: { name: 'Aether-Condensator', description: 'Schade met afstandseenheden laadt +2 Aether op per salvo.', effectKey: 'aether_siphon', value: 2 },
  K: { name: 'Blitz-Logistiek', description: 'Werkers lopen +12% sneller zodra gevechtseenheden trainen.', effectKey: 'worker_haste', value: 0.12 },
  S: { name: 'Versterkte Wijk', description: 'Huizen nabij torens krijgen +25% pantser en +15% HP.', effectKey: 'house_tower_armor', value: 0.25 },
  X: { name: 'Chaotische Plundering', description: '+12% kritieke schade tegen vijandelijke opslag- en nexusgebouwen.', effectKey: 'raider_crit_buildings', value: 0.12 },
  O: { name: 'Oorlogsbuit', description: '+4 Erts per voltreffer bij schade aan vijandelijke gebouwen.', effectKey: 'ore_on_building_hit', value: 4 },
  N: { name: 'Nachtwacht-Netwerk', description: 'Economische gebouwen verlenen +20% zichtbereik (Line of Sight).', effectKey: 'eco_vision', value: 0.2 },
};

export function createZeroVector(): BaseVectorMap {
  return { F: 0, V: 0, A: 0, K: 0, S: 0, X: 0, O: 0, N: 0 };
}

function isCoreBase(sym: GeneSymbol): sym is CoreBase {
  return sym !== '!' && sym !== '?';
}

function pickFirstCore(symbols: GeneSymbol[], fallback: CoreBase): CoreBase {
  for (const s of symbols) {
    if (isCoreBase(s)) return s;
  }
  return fallback;
}

function dominantInList(bases: CoreBase[]): CoreBase {
  const counts = createZeroVector();
  for (const b of bases) counts[b] += 1;
  let best: CoreBase = bases[0] ?? 'F';
  for (const b of CORE_BASES) {
    if (counts[b] > counts[best]) best = b;
  }
  return best;
}

export function getModulatorFactor(age: AgeTier): number {
  if (age === 1) return 0;
  if (age === 2) return 0.5;
  return 1.0;
}

export function getLatentFactor(age: AgeTier): number {
  if (age <= 3) return 0;
  if (age === 4) return 0.5;
  return 1.0;
}

export function parseGenomeCore(dnaInput: CIV48String): ParsedGenomeCore {
  const check = validateCIV48(dnaInput);
  if (!check.valid) {
    throw new Error(check.error ?? 'Ongeldige CIV-48 DNA-string.');
  }

  const dna = check.normalized;
  const rawChroms = dna.split(':').map((c) => c.split('.'));

  // First pass: find raw dominant core base per codon for '?' anomaly resolution
  const rawDominants: CoreBase[][] = rawChroms.map((codons) =>
    codons.map((raw) => {
      const syms = raw.split('') as GeneSymbol[];
      const cores = syms.filter(isCoreBase);
      return cores.length > 0 ? dominantInList(cores) : 'F';
    })
  );

  let overdriveCount = 0;
  let anomalyCount = 0;

  const chromosomes = rawChroms.map((codons, cIdx) =>
    codons.map((raw, kIdx) => {
      const syms = raw.split('') as [GeneSymbol, GeneSymbol, GeneSymbol];
      const hasOverdrive = syms.includes('!');
      const hasAnomaly = syms.includes('?');

      // Adjacent codon dominant symbol for '?' anomaly copying
      const neighborIdx = kIdx > 0 ? kIdx - 1 : 1;
      const neighborDom = rawDominants[cIdx][neighborIdx] ?? 'F';
      const localFallback = pickFirstCore(syms, neighborDom);

      const resolved = syms.map((s) => {
        if (s === '?') {
          anomalyCount += 1;
          return neighborDom;
        }
        if (s === '!') {
          overdriveCount += 1;
          return localFallback;
        }
        return s;
      }) as [CoreBase, CoreBase, CoreBase];

      const isTriplet =
        !hasOverdrive && !hasAnomaly && syms[0] === syms[1] && syms[1] === syms[2];
      const dominantBase = dominantInList(resolved);

      return {
        chromosome: (cIdx + 1) as 1 | 2 | 3 | 4,
        codonIndex: kIdx as 0 | 1 | 2 | 3,
        raw,
        symbols: syms,
        resolved,
        hasOverdrive,
        hasAnomaly,
        isTriplet,
        tripletBase: isTriplet ? resolved[0] : null,
        dominantBase,
      } satisfies ParsedCodon;
    })
  ) as [ParsedCodon[], ParsedCodon[], ParsedCodon[], ParsedCodon[]];

  // Domain weights (all loci summed at full strength) & overall frequency for Shannon entropy
  const totalCounts = createZeroVector();
  const domainWeights: [BaseVectorMap, BaseVectorMap, BaseVectorMap, BaseVectorMap] = [
    createZeroVector(),
    createZeroVector(),
    createZeroVector(),
    createZeroVector(),
  ];

  chromosomes.forEach((codons, cIdx) => {
    codons.forEach((codon) => {
      const mult = codon.hasOverdrive ? 2 : 1;
      codon.resolved.forEach((b, pos) => {
        totalCounts[b] += 1;
        const posWeight = pos === 0 ? 3 : pos === 1 ? 2 : 4;
        domainWeights[cIdx][b] += posWeight * mult;
      });
    });
  });

  // Age-specific raw base weights:
  // T1 Steentijd: Pos0 100% (w=3)
  // T2 Bronstijd: Pos1 50% (w=1)
  // T3 Middeleeuwen/Gildetijd: Pos1 100% (w=2)
  // T4 Industrieel: Pos2 50% (w=2)
  // T5 Modern/Biogenetisch: Pos2 100% (w=4)
  const ageRawWeights = {} as Record<AgeTier, BaseVectorMap>;
  const ageAwakenedLatent = {} as Record<AgeTier, CoreBase[]>;

  AGE_TIERS.forEach((age) => {
    const vec = createZeroVector();
    const latentList: CoreBase[] = [];
    const modulatorFactor = getModulatorFactor(age);
    const latentFactor = getLatentFactor(age);

    chromosomes.forEach((codons) => {
      codons.forEach((codon) => {
        const mult = codon.hasOverdrive ? 2 : 1;
        vec[codon.resolved[0]] += 3 * mult;
        if (modulatorFactor > 0) {
          vec[codon.resolved[1]] += 2 * modulatorFactor * mult;
        }
        if (latentFactor > 0) {
          vec[codon.resolved[2]] += 4 * latentFactor * mult;
          latentList.push(codon.resolved[2]);
        }
      });
    });

    ageRawWeights[age] = vec;
    ageAwakenedLatent[age] = latentList;
  });

  // Sort global bases by total weight in Age V (Modern) for dominant/secondary identity
  const sortedGlobal = [...CORE_BASES].sort(
    (a, b) => ageRawWeights[5][b] - ageRawWeights[5][a]
  );
  const dominantBase = sortedGlobal[0];
  const secondaryBase = sortedGlobal[1];

  // 1. Homozygote Triplets & Apex Trait
  const triplets = chromosomes.flat().filter((c) => c.isTriplet);
  let apexTrait: ApexTrait;
  if (triplets.length > 0) {
    const primaryTriplet =
      triplets.find((t) => t.chromosome === 3) ?? triplets[0];
    const b = primaryTriplet.tripletBase ?? dominantBase;
    apexTrait = { base: b, source: 'triplet', ...APEX_TRAIT_TABLE[b] };
  } else {
    const c3Sorted = [...CORE_BASES].sort(
      (a, b) => domainWeights[2][b] - domainWeights[2][a]
    );
    const b = c3Sorted[0];
    apexTrait = { base: b, source: 'chromosome3', ...APEX_TRAIT_TABLE[b] };
  }

  // 2. Cross-Chromosome Resonance (C2 vs C3 at identical relative index 0..11, max 2 active)
  const c2Flat = chromosomes[1].flatMap((c) => c.resolved);
  const c3Flat = chromosomes[2].flatMap((c) => c.resolved);
  const resonances: ResonanceTrait[] = [];
  const seenResBases = new Set<CoreBase>();

  for (let i = 0; i < 12; i++) {
    if (c2Flat[i] === c3Flat[i] && !seenResBases.has(c2Flat[i])) {
      const b = c2Flat[i];
      seenResBases.add(b);
      const spec = RESONANCE_TABLE[b];
      resonances.push({
        id: `res-${b}-${i}`,
        base: b,
        relativeIndex: i,
        ...spec,
      });
      if (resonances.length === 2) break;
    }
  }

  // 3. Shannon Entropy H = -sum(p_i * log2(p_i))
  let entropy = 0;
  for (const b of CORE_BASES) {
    const p = totalCounts[b] / 48;
    if (p > 0) entropy -= p * Math.log2(p);
  }
  entropy = Number(entropy.toFixed(3));

  const culture: CultureProfile =
    entropy > 2.65
      ? {
          id: 'universal_empire',
          label: 'Universeel Keizerrijk',
          entropy,
          ageUpgradeCostMult: 0.88,
          topStatBonus: 0,
          topStatBase: dominantBase,
          wallCostMult: 1.0,
          summary: '-12% Tijdperk-upgrade kosten · Evenwichtige technologie',
        }
      : entropy < 2.15
      ? {
          id: 'extremist_cult',
          label: 'Extremistische Zwerm/Cultus',
          entropy,
          ageUpgradeCostMult: 1.0,
          topStatBonus: 0.15,
          topStatBase: dominantBase,
          wallCostMult: 1.4,
          summary: `+15% op hoogste vector (${dominantBase}) · Muren & forten +40% duurder`,
        }
      : {
          id: 'balanced_domain',
          label: 'Gebalanceerd Domein',
          entropy,
          ageUpgradeCostMult: 1.0,
          topStatBonus: 0,
          topStatBase: dominantBase,
          wallCostMult: 1.0,
          summary: 'Stabiele genetische verdeling zonder extremen',
        };

  // Morphology derived from Chromosome 1
  const c1 = domainWeights[0];
  const c1Total = CORE_BASES.reduce((acc, b) => acc + c1[b], 0) || 1;
  const c1Sorted = [...CORE_BASES].sort((a, b) => c1[b] - c1[a]);
  const c1Dom = c1Sorted[0];
  const c1Sec = c1Sorted[1];

  const chassisScores: Record<ChassisType, number> = {
    bipedal: c1.K + c1.V,
    insectoid: c1.X + c1.N,
    hover: c1.A + c1.O,
    tracked: c1.F + c1.S,
  };
  const chassis = (Object.keys(chassisScores) as ChassisType[]).sort(
    (a, b) => chassisScores[b] - chassisScores[a]
  )[0];

  const sVsX = c1.S + c1.X;
  const symmetryScore = sVsX > 0 ? c1.S / sVsX : 0.55;
  const jaggedness = Math.min(1, (c1.X + c1.K * 0.4) / (c1Total * 0.45));
  const organicCurve = Math.min(1, (c1.V + c1.N * 0.3) / (c1Total * 0.45));
  const armorBulk = Math.min(1, (c1.F + c1.S * 0.5) / (c1Total * 0.45));

  const domPal = BASE_PALETTES[c1Dom];
  const secPal = BASE_PALETTES[c1Sec];
  const morphology: MorphologySpec = {
    primaryColor: domPal.primary,
    secondaryColor: domPal.secondary,
    accentColor: secPal.accent,
    glowColor: domPal.glow,
    chassis,
    symmetryScore,
    jaggedness,
    organicCurve,
    armorBulk,
    dominantBase: c1Dom,
  };

  // AI Personality derived from Chromosome 4
  const c4 = domainWeights[3];
  const c4Sum = CORE_BASES.reduce((acc, b) => acc + c4[b], 0) || 1;
  const aggression = Math.min(1, (c4.K + c4.X + c4.F * 0.5) / (c4Sum * 0.55));
  const economyFocus = Math.min(1, (c4.O + c4.V) / (c4Sum * 0.5));
  const fortification = Math.min(1, (c4.S + c4.F) / (c4Sum * 0.5));
  const techGreed = Math.min(1, (c4.A + c4.N * 0.5) / (c4Sum * 0.5));

  const doctrinePairs: [AiDoctrineId, number, string][] = [
    ['rush', aggression, 'Vroege Rush'],
    ['boom', economyFocus + techGreed * 0.35, 'Economische Boom'],
    ['turtle', fortification, 'Vesting-Turtle'],
    ['skirmish', (aggression + techGreed) * 0.55 + c4.N / c4Sum, 'Flank & Hinderlaag'],
  ];
  doctrinePairs.sort((a, b) => b[1] - a[1]);

  const aiPersonality: AiPersonality = {
    doctrine: doctrinePairs[0][0],
    label: doctrinePairs[0][2],
    aggression: Number(aggression.toFixed(2)),
    economyFocus: Number(economyFocus.toFixed(2)),
    fortification: Number(fortification.toFixed(2)),
    techGreed: Number(techGreed.toFixed(2)),
  };

  return {
    dna,
    chromosomes,
    triplets,
    apexTrait,
    resonances,
    culture,
    morphology,
    aiPersonality,
    overdriveCount,
    anomalyCount,
    dominantBase,
    secondaryBase,
    ageRawWeights,
    ageAwakenedLatent,
    domainWeights,
  };
}
