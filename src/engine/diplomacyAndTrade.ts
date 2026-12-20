import {
  AgeTier,
  CORE_BASES,
  CoreBase,
  FactionProfile,
  MatchParticipant,
} from '../dna/genomeTypes';
import {
  TECH_DOMAIN_LABELS,
  TechEffectDelta,
  TechNode,
  computeTechModifiers,
} from '../dna/techTreeGenerator';
import {
  TILE_SIZE,
  findNearestWalkableTile,
  tileToWorldCenter,
  worldToTile,
} from './mapGen';
import { Vec2, findPathAStar } from './pathfinding';
import {
  TRADABLE_GOODS,
  TradableGoodKey,
  getFactionMarketAccess,
} from './marketSim';
import type { BuildingEntity, GameWorldState } from './gameState';

export type DiplomaticStance = 'ally' | 'friendly' | 'neutral' | 'wary' | 'war';

export const STANCE_LABELS: Record<DiplomaticStance, string> = {
  ally: 'Bondgenoot',
  friendly: 'Vriendelijk',
  neutral: 'Neutraal',
  wary: 'Wantrouwend',
  war: 'Oorlog',
};

export interface DnaTemperamentProfile {
  primaryBase: CoreBase;
  secondaryBase: CoreBase;
  title: string;
  traitTag: string;
  summary: string;
  lovesTrade: boolean;
  hatesBorderPollution: boolean;
  respectsStrength: boolean;
  valuesKnowledge: boolean;
  prefersOrder: boolean;
}

export interface RelationFactor {
  id: string;
  label: string;
  delta: number;
}

export interface ActiveTreaties {
  nonAggression: boolean;
  trade: boolean;
  science: boolean;
  alliance: boolean;
  embargo: boolean;
}

export interface AutoTradeGoodRule {
  good: TradableGoodKey;
  autoExport: boolean;
  exportThreshold: number; // X: export when player stock > X
  autoImport: boolean;
  importThreshold: number; // Y: import when player stock < Y
}

export interface AdoptedGuestPatent {
  partnerFactionId: string;
  partnerFactionName: string;
  partnerTeamColor: string;
  nodeId: string;
  nodeName: string;
  codonCode: string;
  era: AgeTier;
  branchName: string;
  effects: TechEffectDelta[];
}

export interface TributeDemand {
  id: number;
  fromFactionId: string;
  fromFactionName: string;
  fromTeamColor: string;
  goldAmount: number;
  createdAt: number;
  expiresAt: number;
  reason: string;
}

export type DiplomaticProposalKind = 'trade_treaty' | 'science_treaty' | 'border_warning';

export interface DiplomaticProposal {
  id: number;
  kind: DiplomaticProposalKind;
  fromFactionId: string;
  fromFactionName: string;
  fromTeamColor: string;
  title: string;
  message: string;
  goldCost: number;
  acceptLabel: string;
  declineLabel: string;
  createdAt: number;
  expiresAt: number;
}

export interface DiplomaticRelationState {
  factionA: string;
  factionB: string;
  score: number; // [-100..+100]
  stance: DiplomaticStance;
  atWar: boolean;
  treaties: ActiveTreaties;
  factors: RelationFactor[];
  actionDelta: number; // Gifts, tributes, incidents (slowly decays toward 0)
  tradeTripsCompleted: number; // Each successful caravan trip adds +1 relation (capped at +30)
  lastGiftAt: number;
  truceUntil: number;
  warDeclaredAt: number;
  scienceDecodeTimer: number;
  tributeCooldownUntil: number;
  autoTradeRules: Record<TradableGoodKey, AutoTradeGoodRule>;
}

export interface TradeCaravanEntity {
  id: number;
  ownerFactionId: string;
  partnerFactionId: string;
  direction: 'export' | 'import';
  phase: 'outbound' | 'returning';
  good: TradableGoodKey;
  amount: number;
  agreedGold: number;
  unitPrice: number;
  originBuildingId: number;
  targetBuildingId: number;
  originX: number;
  originY: number;
  targetX: number;
  targetY: number;
  x: number;
  y: number;
  facing: number;
  speed: number;
  path: Vec2[];
  pathIndex: number;
  age: AgeTier;
  teamColor: string;
  partnerColor: string;
  settled: boolean;
  totalDist: number;
  traveledDist: number;
}

export interface DiplomacyToast {
  id: number;
  factionId: string;
  factionName: string;
  teamColor: string;
  title: string;
  detail: string;
  kind: 'peace' | 'war' | 'treaty' | 'trade' | 'tribute' | 'science';
  remaining: number;
}

export interface DiplomacyWorldState {
  relations: Record<string, DiplomaticRelationState>;
  caravans: TradeCaravanEntity[];
  pendingTributes: TributeDemand[];
  pendingProposals: DiplomaticProposal[];
  activeToast: DiplomacyToast | null;
  toastQueue: DiplomacyToast[];
  evalTimer: number;
  caravanDispatchTimer: number;
  nextCaravanId: number;
  nextTributeId: number;
  nextProposalId: number;
  nextToastId: number;
}

export interface DiplomaticActionResult {
  ok: boolean;
  message: string;
}

export interface HudCaravanSummary {
  id: number;
  partnerFactionId: string;
  direction: 'export' | 'import';
  phase: 'outbound' | 'returning';
  good: TradableGoodKey;
  amount: number;
  agreedGold: number;
  age: AgeTier;
  progress: number;
}

export interface HudPartnerPatentOption {
  nodeId: string;
  name: string;
  codonCode: string;
  era: AgeTier;
  branchName: string;
  effects: TechEffectDelta[];
}

export interface HudDiplomacyFactionEntry {
  factionId: string;
  factionName: string;
  teamColor: string;
  age: AgeTier;
  alive: boolean;
  temperament: DnaTemperamentProfile;
  score: number;
  stance: DiplomaticStance;
  atWar: boolean;
  treaties: ActiveTreaties;
  factors: RelationFactor[];
  tradeTripsCompleted: number;
  giftCooldownRemaining: number;
  peaceCostGold: number;
  scienceDecodeProgress: number; // 0..1
  decodedCodons: number;
  partnerResources: Record<TradableGoodKey, number>;
  partnerHasMarket: boolean;
  autoTradeRules: Record<TradableGoodKey, AutoTradeGoodRule>;
  activeCaravans: HudCaravanSummary[];
  adoptedPatent: AdoptedGuestPatent | null;
  availablePatents: HudPartnerPatentOption[];
  pendingTribute: TributeDemand | null;
  pendingProposal: DiplomaticProposal | null;
}

export interface HudDiplomacySnapshot {
  factions: HudDiplomacyFactionEntry[];
  pendingTributes: TributeDemand[];
  pendingProposals: DiplomaticProposal[];
  activeToast: DiplomacyToast | null;
  activeWarCount: number;
  activeCaravanCount: number;
  adoptedPatents: AdoptedGuestPatent[];
  playerHasMarket: boolean;
}

export const GIFT_COST_GOLD = 60;
export const GIFT_COOLDOWN_SEC = 20;
export const NON_AGGRESSION_COST_GOLD = 40;
export const TRADE_TREATY_COST_GOLD = 50;
export const SCIENCE_TREATY_COST_GOLD = 80;
export const SCIENCE_TREATY_COST_KNOWLEDGE = 25;
export const ALLIANCE_COST_GOLD = 120;
export const SCIENCE_DECODE_INTERVAL_SEC = 10.0;
export const CARAVAN_BATCH_SIZE = 35;
export const PARTNER_SURPLUS_MIN = 55;
export const MAX_CARAVANS_PER_PARTNER = 2;

const GOOD_DUTCH_LABELS: Record<TradableGoodKey, string> = {
  food: 'Voedsel',
  timber: 'Hout',
  stone: 'Steen',
  ore: 'Erts',
  aether: 'Aether',
  materials: 'Materialen',
  alloys: 'Legeringen',
  consumerGoods: 'Welvaart',
};

const CHROM_LABELS: Record<1 | 2 | 3 | 4, string> = {
  1: 'Morfologie-Codon',
  2: 'Economie-Codon',
  3: 'Krijgs-Codon',
  4: 'Doctrine-Codon',
};

const DEFAULT_EXPORT_THRESHOLDS: Record<TradableGoodKey, number> = {
  food: 240,
  timber: 240,
  stone: 200,
  ore: 160,
  aether: 120,
  materials: 110,
  alloys: 90,
  consumerGoods: 100,
};

const DEFAULT_IMPORT_THRESHOLDS: Record<TradableGoodKey, number> = {
  food: 90,
  timber: 90,
  stone: 75,
  ore: 65,
  aether: 45,
  materials: 45,
  alloys: 35,
  consumerGoods: 45,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function getPairKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

export function getRelation(
  state: GameWorldState,
  factionA: string,
  factionB: string
): DiplomaticRelationState | undefined {
  if (factionA === factionB) return undefined;
  return state.diplomacy.relations[getPairKey(factionA, factionB)];
}

export function areFactionsAtWar(
  state: GameWorldState,
  factionA: string,
  factionB: string
): boolean {
  if (factionA === factionB) return false;
  const rel = getRelation(state, factionA, factionB);
  return Boolean(rel?.atWar);
}

export function areFactionsAllied(
  state: GameWorldState,
  factionA: string,
  factionB: string
): boolean {
  if (factionA === factionB) return true;
  const rel = getRelation(state, factionA, factionB);
  return Boolean(rel && !rel.atWar && (rel.treaties.alliance || rel.stance === 'ally'));
}

export function createDefaultAutoTradeRules(): Record<TradableGoodKey, AutoTradeGoodRule> {
  const rules = {} as Record<TradableGoodKey, AutoTradeGoodRule>;
  for (const good of TRADABLE_GOODS) {
    rules[good] = {
      good,
      autoExport: false,
      exportThreshold: DEFAULT_EXPORT_THRESHOLDS[good],
      autoImport: false,
      importThreshold: DEFAULT_IMPORT_THRESHOLDS[good],
    };
  }
  return rules;
}

/**
 * Extracts a faction's diplomatic temperament strictly from Chromosome 4 codons
 * blended with its global dominant gene.
 */
export function getDnaTemperament(profile: FactionProfile): DnaTemperamentProfile {
  const chr4 = profile.chromosomes[3] ?? [];
  const weights: Record<CoreBase, number> = {
    F: 0,
    V: 0,
    A: 0,
    K: 0,
    S: 0,
    X: 0,
    O: 0,
    N: 0,
  };

  for (const codon of chr4) {
    const mult = codon.hasOverdrive ? 1.5 : 1.0;
    weights[codon.resolved[0]] += 3.0 * mult;
    weights[codon.resolved[1]] += 1.9 * mult;
    weights[codon.resolved[2]] += 1.4 * mult;
  }
  weights[profile.dominantBase] += 2.2;
  weights[profile.secondaryBase] += 1.0;

  const ranked = [...CORE_BASES].sort((a, b) => weights[b] - weights[a]);
  const primaryBase = ranked[0];
  const secondaryBase = ranked[1];

  const hasBase = (b: CoreBase) => primaryBase === b || secondaryBase === b || weights[b] >= 5.0;

  const meta: Record<CoreBase, { title: string; traitTag: string; summary: string }> = {
    O: {
      title: 'Mercantiel Handelsvolk',
      traitTag: 'O · Handel & Vrede',
      summary: 'Koestert vrije handelsverdragen, karavanen en stabiele vrede; verafschuwt embargo’s.',
    },
    S: {
      title: 'Ordelijk Gilde-Domein',
      traitTag: 'S · Orde & Stabiliteit',
      summary: 'Waardeert verdragen, rustige grenzen en wederzijdse handel; wantrouwt grensopbouw.',
    },
    V: {
      title: 'Biogeen Eco-Hoederschap',
      traitTag: 'V · Eco-Gevoelig',
      summary: 'Bestraft vervuilende zware industrie nabij hun grens, maar waardeert schone buren.',
    },
    K: {
      title: 'Kinetisch Krijgsgilde',
      traitTag: 'K · Respecteert Kracht',
      summary: 'Respecteert een sterk staand leger en test zwakke buren met periodieke tribuut-eisen.',
    },
    X: {
      title: 'Mutagene Strijdclan',
      traitTag: 'X · Onvoorspelbaar & Kracht',
      summary: 'Daagt zwakkere buren uit met tribuut-eisen en eist militair respect voor vrede.',
    },
    A: {
      title: 'Aether-Academici',
      traitTag: 'A · Kennisdeling',
      summary: 'Waardeert scholen, onderzoek en wetenschapsverdragen met vreedzame DNA-uitwisseling.',
    },
    F: {
      title: 'Ferro-Industriëlen',
      traitTag: 'F · Vakmanschap & Bolwerk',
      summary: 'Respecteert solide defensie, stevige industrie en betrouwbare leveringsafspraken.',
    },
    N: {
      title: 'Nox-Schaduwdiplomaten',
      traitTag: 'N · Voorzichtig & Berekend',
      summary: 'Begint gereserveerd en waakzaam, maar beloont niet-aanvalsverdragen en discrete handel.',
    },
  };

  return {
    primaryBase,
    secondaryBase,
    ...meta[primaryBase],
    lovesTrade: hasBase('O') || hasBase('S'),
    hatesBorderPollution: hasBase('V'),
    respectsStrength: hasBase('K') || hasBase('X'),
    valuesKnowledge: hasBase('A'),
    prefersOrder: hasBase('S') || hasBase('O'),
  };
}

function computeDnaAndCultureAffinity(
  a: MatchParticipant,
  b: MatchParticipant
): { delta: number; label: string } {
  const vecA = a.profile.ages[1].rawWeights;
  const vecB = b.profile.ages[1].rawWeights;

  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (const base of CORE_BASES) {
    dot += vecA[base] * vecB[base];
    magA += vecA[base] * vecA[base];
    magB += vecB[base] * vecB[base];
  }
  const cosine = magA > 0 && magB > 0 ? dot / (Math.sqrt(magA) * Math.sqrt(magB)) : 0.5;

  let delta = Math.round((cosine - 0.62) * 28);

  if (a.profile.dominantBase === b.profile.dominantBase) {
    delta += 6;
  } else if (
    (a.profile.dominantBase === 'V' && (b.profile.dominantBase === 'F' || b.profile.dominantBase === 'X')) ||
    (b.profile.dominantBase === 'V' && (a.profile.dominantBase === 'F' || a.profile.dominantBase === 'X')) ||
    (a.profile.dominantBase === 'S' && b.profile.dominantBase === 'X') ||
    (b.profile.dominantBase === 'S' && a.profile.dominantBase === 'X')
  ) {
    delta -= 7;
  }

  if (a.profile.culture.id === b.profile.culture.id) {
    delta += 4;
  } else if (
    a.profile.culture.id === 'extremist_cult' ||
    b.profile.culture.id === 'extremist_cult'
  ) {
    delta -= 5;
  }

  delta = clamp(delta, -14, 16);
  const label =
    delta >= 5
      ? 'Genetische & culturele verwantschap'
      : delta <= -5
      ? 'Botsend DNA & cultuurprofiel'
      : 'Gematigde genetische verwantschap';

  return { delta, label };
}

function deriveStance(score: number, atWar: boolean, treaties: ActiveTreaties): DiplomaticStance {
  if (atWar) return 'war';
  if (treaties.alliance || score >= 75) return 'ally';
  if (score >= 25) return 'friendly';
  if (score >= -20) return 'neutral';
  return 'wary';
}

export function pushDiplomacyToast(
  state: GameWorldState,
  toast: Omit<DiplomacyToast, 'id'>
): void {
  const entry: DiplomacyToast = {
    id: state.diplomacy.nextToastId++,
    ...toast,
  };
  if (!state.diplomacy.activeToast) {
    state.diplomacy.activeToast = entry;
  } else {
    if (state.diplomacy.toastQueue.length < 4) {
      state.diplomacy.toastQueue.push(entry);
    }
  }
}

export function createInitialDiplomacyState(
  participants: MatchParticipant[]
): DiplomacyWorldState {
  const relations: Record<string, DiplomaticRelationState> = {};

  for (let i = 0; i < participants.length; i++) {
    for (let j = i + 1; j < participants.length; j++) {
      const a = participants[i];
      const b = participants[j];
      const key = getPairKey(a.id, b.id);
      const affinity = computeDnaAndCultureAffinity(a, b);
      const npc = a.isPlayer ? b : a;
      const temp = getDnaTemperament(npc.profile);

      const factors: RelationFactor[] = [];
      if (affinity.delta !== 0) {
        factors.push({ id: 'dna_affinity', label: affinity.label, delta: affinity.delta });
      }

      let baseMood = 0;
      if (temp.primaryBase === 'O' || temp.primaryBase === 'S') {
        baseMood = 6;
        factors.push({
          id: 'temperament_base',
          label: `Chr4-${temp.primaryBase} Vredelievende grondhouding`,
          delta: 6,
        });
      } else if (temp.primaryBase === 'N') {
        baseMood = -6;
        factors.push({
          id: 'temperament_base',
          label: 'Chr4-N Voorzichtige achterdocht',
          delta: -6,
        });
      } else if (temp.primaryBase === 'X') {
        baseMood = -4;
        factors.push({
          id: 'temperament_base',
          label: 'Chr4-X Strijdlustig temperament',
          delta: -4,
        });
      }

      const initialScore = clamp(affinity.delta + baseMood, -15, 22);
      const treaties: ActiveTreaties = {
        nonAggression: false,
        trade: false,
        science: false,
        alliance: false,
        embargo: false,
      };

      relations[key] = {
        factionA: a.id < b.id ? a.id : b.id,
        factionB: a.id < b.id ? b.id : a.id,
        score: initialScore,
        stance: deriveStance(initialScore, false, treaties),
        atWar: false,
        treaties,
        factors,
        actionDelta: 0,
        tradeTripsCompleted: 0,
        lastGiftAt: -999,
        truceUntil: 0,
        warDeclaredAt: 0,
        scienceDecodeTimer: 0,
        tributeCooldownUntil: 65,
        autoTradeRules: createDefaultAutoTradeRules(),
      };
    }
  }

  return {
    relations,
    caravans: [],
    pendingTributes: [],
    pendingProposals: [],
    activeToast: null,
    toastQueue: [],
    evalTimer: 0,
    caravanDispatchTimer: 0,
    nextCaravanId: 1,
    nextTributeId: 1,
    nextProposalId: 1,
    nextToastId: 1,
  };
}

function getFactionCenter(state: GameWorldState, factionId: string): { x: number; y: number } | null {
  const nexus = state.buildings.find(
    (b) => b.factionId === factionId && b.buildingClass === 'nexus' && b.hp > 0
  );
  if (nexus) return { x: nexus.x, y: nexus.y };
  const anyB = state.buildings.find((b) => b.factionId === factionId && b.hp > 0);
  return anyB ? { x: anyB.x, y: anyB.y } : null;
}

function computeMilitaryPower(state: GameWorldState, factionId: string): number {
  let power = 0;
  for (let i = 0; i < state.units.length; i++) {
    const u = state.units[i];
    if (u.factionId !== factionId || u.hp <= 0 || u.unitClass === 'worker') continue;
    power += u.unitClass === 'apex' ? 5.5 : u.unitClass === 'vanguard' ? 2.2 : 1.7;
  }
  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i];
    if (b.factionId !== factionId || b.hp <= 0 || !b.isConstructed) continue;
    if (b.buildingClass === 'tower') power += 2.5;
    else if (b.buildingClass === 'fort') power += 6.0;
  }
  return power;
}

function clearHostileOrdersBetween(
  state: GameWorldState,
  factionA: string,
  factionB: string
): void {
  const isPair = (f1: string, f2: string) =>
    (f1 === factionA && f2 === factionB) || (f1 === factionB && f2 === factionA);

  for (let i = 0; i < state.units.length; i++) {
    const u = state.units[i];
    if (u.order !== 'attack' || u.attackTargetId === null) continue;
    let targetFaction: string | null = null;
    if (u.attackTargetKind === 'unit') {
      targetFaction = state.units.find((t) => t.id === u.attackTargetId)?.factionId ?? null;
    } else if (u.attackTargetKind === 'building') {
      targetFaction = state.buildings.find((b) => b.id === u.attackTargetId)?.factionId ?? null;
    }
    if (targetFaction && isPair(u.factionId, targetFaction)) {
      u.order = 'idle';
      u.attackTargetId = null;
      u.attackTargetKind = null;
      u.moving = false;
      u.path = [];
    }
  }

  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i];
    if (b.attackTargetId === null) continue;
    const t = state.units.find((u) => u.id === b.attackTargetId);
    if (t && isPair(b.factionId, t.factionId)) {
      b.attackTargetId = null;
    }
  }
}

function cancelCaravansBetween(state: GameWorldState, factionA: string, factionB: string): void {
  for (let i = state.diplomacy.caravans.length - 1; i >= 0; i--) {
    const c = state.diplomacy.caravans[i];
    if (
      (c.ownerFactionId === factionA && c.partnerFactionId === factionB) ||
      (c.ownerFactionId === factionB && c.partnerFactionId === factionA)
    ) {
      // Refund unsettled cargo/gold if interrupted before delivery
      if (!c.settled) {
        const ownerRt = state.factionRuntime[c.ownerFactionId];
        if (ownerRt) {
          if (c.direction === 'export') {
            ownerRt.resources[c.good] += c.amount;
          } else {
            ownerRt.resources.gold += c.agreedGold;
          }
        }
      }
      state.diplomacy.caravans.splice(i, 1);
    }
  }
}

function recomputeRelationForPair(
  state: GameWorldState,
  rel: DiplomaticRelationState
): void {
  const fA = state.factions.find((f) => f.id === rel.factionA);
  const fB = state.factions.find((f) => f.id === rel.factionB);
  if (!fA || !fB) return;

  // Evaluate from NPC perspective toward Player (or symmetrical for NPC-NPC)
  const playerF = fA.isPlayer ? fA : fB.isPlayer ? fB : fA;
  const npcF = playerF.id === fA.id ? fB : fA;
  const temp = getDnaTemperament(npcF.profile);

  const factors: RelationFactor[] = [];

  // 1. Genetic & cultural affinity
  const affinity = computeDnaAndCultureAffinity(playerF, npcF);
  if (affinity.delta !== 0) {
    factors.push({ id: 'dna_affinity', label: affinity.label, delta: affinity.delta });
  }

  // 2. Active Trade & Caravan trips (+1 per completed trip up to +30)
  const tradePoints = Math.min(30, rel.tradeTripsCompleted) + (rel.treaties.trade ? 10 : 0);
  if (tradePoints > 0) {
    const tradeBonus = temp.lovesTrade ? Math.round(tradePoints * 1.2) : tradePoints;
    factors.push({
      id: 'active_trade',
      label:
        rel.tradeTripsCompleted > 0
          ? `Actieve handel (${rel.tradeTripsCompleted} karavanen)`
          : 'Actief Handelsverdrag',
      delta: Math.min(36, tradeBonus),
    });
  }

  // 3. Temperament-specific factors (Chromosome 4)
  const npcCenter = getFactionCenter(state, npcF.id);
  const playerBuildings = state.buildings.filter((b) => b.factionId === playerF.id && b.hp > 0);
  const npcBuildings = state.buildings.filter((b) => b.factionId === npcF.id && b.hp > 0);

  if (temp.prefersOrder && !rel.atWar && state.elapsedSeconds >= 45) {
    const peaceBonus = Math.min(10, 4 + Math.floor(state.elapsedSeconds / 90) * 2);
    factors.push({
      id: 'peaceful_order',
      label: `Vreedzame buur (Chr4-${temp.primaryBase})`,
      delta: peaceBonus,
    });
  }

  // V-temperament: penalizes polluting heavy industry near their border
  if (temp.hatesBorderPollution && npcBuildings.length > 0) {
    let pollutionPenalty = 0;
    let cleanBonus = 0;
    const borderDistPx = TILE_SIZE * 28;
    for (const pb of playerBuildings) {
      if (!pb.isConstructed) continue;
      let minDist = Infinity;
      for (const nb of npcBuildings) {
        const d = Math.hypot(pb.x - nb.x, pb.y - nb.y);
        if (d < minDist) minDist = d;
      }
      if (minDist <= borderDistPx) {
        if (pb.buildingClass === 'foundry') {
          pollutionPenalty += pb.doctrine === 'B' ? 10 : 6;
        } else if (pb.buildingClass === 'workshop' || pb.buildingClass === 'quarryMine') {
          pollutionPenalty += pb.doctrine === 'B' ? 7 : 4;
        } else if (pb.buildingClass === 'farm' && pb.doctrine === 'A') {
          cleanBonus += 3;
        }
      }
    }
    if (pollutionPenalty > 0) {
      factors.push({
        id: 'border_pollution',
        label: 'Vervuilende industrie nabij grens (V)',
        delta: -Math.min(26, pollutionPenalty),
      });
    } else if (cleanBonus > 0) {
      factors.push({
        id: 'eco_harmony',
        label: 'Schone landbouw nabij grens (V)',
        delta: Math.min(8, cleanBonus),
      });
    }
  }

  // K/X-temperament: respects strong military, scorns weak neighbors
  if (temp.respectsStrength) {
    const pMil = computeMilitaryPower(state, playerF.id);
    const nMil = Math.max(4, computeMilitaryPower(state, npcF.id));
    const ratio = pMil / nMil;
    if (ratio >= 0.95 && pMil >= 5) {
      const respect = clamp(Math.round(6 + (ratio - 0.9) * 10), 6, 16);
      factors.push({
        id: 'military_respect',
        label: `Respect voor sterk leger (${temp.primaryBase})`,
        delta: respect,
      });
    } else if (state.elapsedSeconds >= 40 && ratio < 0.55) {
      const scorn = -clamp(Math.round((0.6 - ratio) * 26), 6, 16);
      factors.push({
        id: 'military_weakness',
        label: `Zwak leger wekt minachting (${temp.primaryBase})`,
        delta: scorn,
      });
    }
  }

  // A-temperament: appreciates schools & knowledge sharing
  if (temp.valuesKnowledge) {
    const schoolCount = playerBuildings.filter(
      (b) => b.buildingClass === 'school' && b.isConstructed
    ).length;
    const sciBonus = Math.min(10, schoolCount * 4) + (rel.treaties.science ? 8 : 0);
    if (sciBonus > 0) {
      factors.push({
        id: 'knowledge_esteem',
        label: 'Waardeert scholing & kennisdeling (A)',
        delta: sciBonus,
      });
    }
  }

  // F-temperament: respects solid industry/fortifications; N-temperament: cautious baseline
  if (temp.primaryBase === 'F') {
    const fortOrFoundry = playerBuildings.filter(
      (b) =>
        b.isConstructed &&
        (b.buildingClass === 'foundry' || b.buildingClass === 'fort' || b.buildingClass === 'workshop')
    ).length;
    if (fortOrFoundry >= 2) {
      factors.push({
        id: 'ferro_respect',
        label: 'Respecteert degelijke maakindustrie (F)',
        delta: Math.min(10, fortOrFoundry * 3),
      });
    }
  } else if (temp.primaryBase === 'N' && !rel.treaties.nonAggression && !rel.treaties.alliance) {
    factors.push({
      id: 'nox_caution',
      label: 'Natuurlijke schaduw-waakzaamheid (N)',
      delta: -6,
    });
  }

  // 4. Border tension from military buildings / armies close to NPC center
  if (npcCenter && !rel.treaties.alliance) {
    let tension = 0;
    const milBorderPx = TILE_SIZE * 24;
    for (const pb of playerBuildings) {
      if (
        pb.buildingClass === 'tower' ||
        pb.buildingClass === 'fort' ||
        pb.buildingClass === 'barracks'
      ) {
        const d = Math.hypot(pb.x - npcCenter.x, pb.y - npcCenter.y);
        if (d <= milBorderPx) {
          tension += pb.buildingClass === 'fort' ? 9 : 5;
        }
      }
    }
    let nearbySoldiers = 0;
    for (let i = 0; i < state.units.length; i++) {
      const u = state.units[i];
      if (u.factionId !== playerF.id || u.hp <= 0 || u.unitClass === 'worker') continue;
      if (Math.hypot(u.x - npcCenter.x, u.y - npcCenter.y) <= TILE_SIZE * 20) {
        nearbySoldiers++;
      }
    }
    if (nearbySoldiers >= 3) {
      tension += Math.min(10, Math.floor(nearbySoldiers * 1.5));
    }
    if (tension > 0) {
      factors.push({
        id: 'border_tension',
        label: 'Grensspanning door troepen/vestingen',
        delta: -Math.min(18, tension),
      });
    }
  }

  // 5. Active treaties & sanctions
  if (rel.treaties.nonAggression) {
    factors.push({
      id: 'treaty_nap',
      label: 'Niet-Aanvalsverdrag',
      delta: temp.primaryBase === 'N' ? 14 : 10,
    });
  }
  if (rel.treaties.science) {
    factors.push({
      id: 'treaty_science',
      label: 'Wetenschapsverdrag',
      delta: 14,
    });
  }
  if (rel.treaties.alliance) {
    factors.push({
      id: 'treaty_alliance',
      label: 'Bondgenootschap',
      delta: 22,
    });
  }
  if (rel.treaties.embargo) {
    factors.push({
      id: 'treaty_embargo',
      label: 'Handelsembargo',
      delta: temp.lovesTrade ? -28 : -20,
    });
  }
  if (rel.atWar) {
    factors.push({
      id: 'at_war',
      label: 'Staat van Oorlog',
      delta: -55,
    });
  }

  // 6. Player diplomatic actions, gifts, tributes & incidents
  const roundedAction = Math.round(rel.actionDelta);
  if (roundedAction !== 0) {
    factors.push({
      id: 'diplomatic_actions',
      label:
        roundedAction > 0
          ? 'Geschenken & diplomatieke welwillendheid'
          : 'Diplomatieke incidenten & spanningen',
      delta: roundedAction,
    });
  }

  factors.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
  const totalScore = clamp(
    factors.reduce((sum, f) => sum + f.delta, 0),
    -100,
    100
  );

  rel.factors = factors;
  rel.score = totalScore;
  rel.stance = deriveStance(totalScore, rel.atWar, rel.treaties);
}

/**
 * Triggered when a direct attack order targets a non-warring faction!
 */
export function triggerDiplomaticAttackIncident(
  state: GameWorldState,
  attackerFactionId: string,
  victimFactionId: string
): void {
  if (attackerFactionId === victimFactionId) return;
  const rel = getRelation(state, attackerFactionId, victimFactionId);
  if (!rel || rel.atWar) return;

  const hadTreaties =
    rel.treaties.nonAggression ||
    rel.treaties.trade ||
    rel.treaties.science ||
    rel.treaties.alliance;

  rel.atWar = true;
  rel.warDeclaredAt = state.elapsedSeconds;
  rel.treaties.nonAggression = false;
  rel.treaties.trade = false;
  rel.treaties.science = false;
  rel.treaties.alliance = false;
  rel.actionDelta = clamp(rel.actionDelta - (hadTreaties ? 45 : 30), -75, 45);
  cancelCaravansBetween(state, attackerFactionId, victimFactionId);
  recomputeRelationForPair(state, rel);

  if (
    attackerFactionId === state.playerFactionId ||
    victimFactionId === state.playerFactionId
  ) {
    const otherId =
      attackerFactionId === state.playerFactionId ? victimFactionId : attackerFactionId;
    const other = state.factions.find((f) => f.id === otherId);
    if (other) {
      pushDiplomacyToast(state, {
        factionId: other.id,
        factionName: other.profile.factionName,
        teamColor: other.teamColor,
        title: `Diplomatiek Incident · Oorlog met ${other.profile.factionName}!`,
        detail: hadTreaties
          ? 'Ongeprovoceerde aanval verbrak lopende verdragen en opende de vijandelijkheden.'
          : 'Directe aanvalsorder leidde tot een directe oorlogsverklaring.',
        kind: 'war',
        remaining: 5.5,
      });
    }
  }
}

export function getTreatyQuotes(
  state: GameWorldState,
  factionId: string,
  good: TradableGoodKey
): { exportUnitPrice: number; importUnitPrice: number } {
  const marketPrice = state.market.goods[good]?.price ?? 1;
  const access = getFactionMarketAccess(state, factionId);
  const rt = state.factionRuntime[factionId];
  const tradeTech = rt?.techModifiers.trade ?? 1.0;

  // Favorable treaty rate: earn +12%..+22% above spot on export, pay 10%..18% below spot on import
  const bonus = clamp(
    0.12 + (access.oMultiplier - 1.0) * 0.08 + (tradeTech - 1.0) * 0.06 + access.highestMarketLevel * 0.018,
    0.08,
    0.24
  );
  return {
    exportUnitPrice: Number(Math.max(0.25, marketPrice * (1 + bonus)).toFixed(2)),
    importUnitPrice: Number(Math.max(0.2, marketPrice * (1 - bonus * 0.82)).toFixed(2)),
  };
}

export function sendDiplomaticGift(
  state: GameWorldState,
  targetFactionId: string
): DiplomaticActionResult {
  const playerId = state.playerFactionId;
  const rel = getRelation(state, playerId, targetFactionId);
  const rt = state.factionRuntime[playerId];
  const targetRt = state.factionRuntime[targetFactionId];
  const target = state.factions.find((f) => f.id === targetFactionId);
  if (!rel || !rt || !targetRt || !target) return { ok: false, message: 'Onbekende fractie' };
  if (rel.atWar) return { ok: false, message: 'Sluit eerst vrede voor een geschenk' };
  if (state.elapsedSeconds - rel.lastGiftAt < GIFT_COOLDOWN_SEC) {
    const wait = Math.ceil(GIFT_COOLDOWN_SEC - (state.elapsedSeconds - rel.lastGiftAt));
    return { ok: false, message: `Wacht nog ${wait}s voor nieuw geschenk` };
  }
  if (rt.resources.gold < GIFT_COST_GOLD) {
    return { ok: false, message: `Minimaal ${GIFT_COST_GOLD} Goud vereist` };
  }

  rt.resources.gold -= GIFT_COST_GOLD;
  targetRt.resources.gold += GIFT_COST_GOLD;
  rel.lastGiftAt = state.elapsedSeconds;
  rel.actionDelta = clamp(rel.actionDelta + 15, -75, 45);
  recomputeRelationForPair(state, rel);

  pushDiplomacyToast(state, {
    factionId: target.id,
    factionName: target.profile.factionName,
    teamColor: target.teamColor,
    title: `Geschenk ontvangen door ${target.profile.factionName}`,
    detail: `Relatie verbeterde met +15 (nu ${rel.score >= 0 ? '+' : ''}${rel.score}).`,
    kind: 'treaty',
    remaining: 3.5,
  });

  return { ok: true, message: '+15 relatie door diplomatiek geschenk' };
}

export function toggleNonAggressionPact(
  state: GameWorldState,
  targetFactionId: string
): DiplomaticActionResult {
  const playerId = state.playerFactionId;
  const rel = getRelation(state, playerId, targetFactionId);
  const rt = state.factionRuntime[playerId];
  const target = state.factions.find((f) => f.id === targetFactionId);
  if (!rel || !rt || !target) return { ok: false, message: 'Onbekende fractie' };
  if (rel.atWar) return { ok: false, message: 'Niet mogelijk tijdens oorlog' };

  if (rel.treaties.nonAggression) {
    rel.treaties.nonAggression = false;
    rel.actionDelta = clamp(rel.actionDelta - 10, -75, 45);
    recomputeRelationForPair(state, rel);
    return { ok: true, message: 'Niet-Aanvalsverdrag opgezegd' };
  }

  if (rel.score < 0) return { ok: false, message: 'Minimaal relatie 0 vereist' };
  if (rt.resources.gold < NON_AGGRESSION_COST_GOLD) {
    return { ok: false, message: `${NON_AGGRESSION_COST_GOLD} Goud vereist` };
  }

  rt.resources.gold -= NON_AGGRESSION_COST_GOLD;
  rel.treaties.nonAggression = true;
  recomputeRelationForPair(state, rel);
  pushDiplomacyToast(state, {
    factionId: target.id,
    factionName: target.profile.factionName,
    teamColor: target.teamColor,
    title: `Niet-Aanvalsverdrag met ${target.profile.factionName}`,
    detail: 'Wederzijdse grenzen gerespecteerd; geen tribuut-eisen of verrassingsaanvallen.',
    kind: 'treaty',
    remaining: 4.0,
  });
  return { ok: true, message: 'Niet-Aanvalsverdrag ondertekend' };
}

export function toggleTradeTreaty(
  state: GameWorldState,
  targetFactionId: string
): DiplomaticActionResult {
  const playerId = state.playerFactionId;
  const rel = getRelation(state, playerId, targetFactionId);
  const rt = state.factionRuntime[playerId];
  const target = state.factions.find((f) => f.id === targetFactionId);
  if (!rel || !rt || !target) return { ok: false, message: 'Onbekende fractie' };
  if (rel.atWar) return { ok: false, message: 'Niet mogelijk tijdens oorlog' };
  if (rel.treaties.embargo) return { ok: false, message: 'Hef eerst het handelsembargo op' };

  if (rel.treaties.trade) {
    rel.treaties.trade = false;
    cancelCaravansBetween(state, playerId, targetFactionId);
    rel.actionDelta = clamp(rel.actionDelta - 8, -75, 45);
    recomputeRelationForPair(state, rel);
    return { ok: true, message: 'Handelsverdrag beëindigd' };
  }

  if (rel.score < 20) return { ok: false, message: 'Minimaal relatie +20 vereist' };
  if (rt.resources.gold < TRADE_TREATY_COST_GOLD) {
    return { ok: false, message: `${TRADE_TREATY_COST_GOLD} Goud vereist` };
  }

  rt.resources.gold -= TRADE_TREATY_COST_GOLD;
  rel.treaties.trade = true;
  recomputeRelationForPair(state, rel);
  pushDiplomacyToast(state, {
    factionId: target.id,
    factionName: target.profile.factionName,
    teamColor: target.teamColor,
    title: `Handelsverdrag met ${target.profile.factionName}`,
    detail: 'Stel Auto-Export en Auto-Import in om handelskaravanen op pad te sturen.',
    kind: 'trade',
    remaining: 4.5,
  });
  return { ok: true, message: 'Handelsverdrag gesloten! Karavaanroutes ontgrendeld.' };
}

export function toggleScienceTreaty(
  state: GameWorldState,
  targetFactionId: string
): DiplomaticActionResult {
  const playerId = state.playerFactionId;
  const rel = getRelation(state, playerId, targetFactionId);
  const rt = state.factionRuntime[playerId];
  const target = state.factions.find((f) => f.id === targetFactionId);
  if (!rel || !rt || !target) return { ok: false, message: 'Onbekende fractie' };
  if (rel.atWar) return { ok: false, message: 'Niet mogelijk tijdens oorlog' };

  if (rel.treaties.science) {
    rel.treaties.science = false;
    rel.actionDelta = clamp(rel.actionDelta - 8, -75, 45);
    recomputeRelationForPair(state, rel);
    return { ok: true, message: 'Wetenschapsverdrag stopgezet' };
  }

  if (rel.score < 50) return { ok: false, message: 'Minimaal relatie +50 vereist' };
  if (rt.resources.gold < SCIENCE_TREATY_COST_GOLD) {
    return { ok: false, message: `${SCIENCE_TREATY_COST_GOLD} Goud vereist` };
  }
  if (rt.resources.knowledge < SCIENCE_TREATY_COST_KNOWLEDGE) {
    return { ok: false, message: `${SCIENCE_TREATY_COST_KNOWLEDGE} Kennis vereist` };
  }

  rt.resources.gold -= SCIENCE_TREATY_COST_GOLD;
  rt.resources.knowledge -= SCIENCE_TREATY_COST_KNOWLEDGE;
  rel.treaties.science = true;
  rel.scienceDecodeTimer = 0;
  recomputeRelationForPair(state, rel);
  pushDiplomacyToast(state, {
    factionId: target.id,
    factionName: target.profile.factionName,
    teamColor: target.teamColor,
    title: `Wetenschapsverdrag met ${target.profile.factionName}`,
    detail: 'DNA-codons worden vreedzaam gedecodeerd & 1 Xenogenetisch Gast-Patent vrijgegeven.',
    kind: 'science',
    remaining: 5.0,
  });
  return { ok: true, message: 'Wetenschapsverdrag actief!' };
}

export function toggleAllianceTreaty(
  state: GameWorldState,
  targetFactionId: string
): DiplomaticActionResult {
  const playerId = state.playerFactionId;
  const rel = getRelation(state, playerId, targetFactionId);
  const rt = state.factionRuntime[playerId];
  const target = state.factions.find((f) => f.id === targetFactionId);
  if (!rel || !rt || !target) return { ok: false, message: 'Onbekende fractie' };
  if (rel.atWar) return { ok: false, message: 'Niet mogelijk tijdens oorlog' };

  if (rel.treaties.alliance) {
    rel.treaties.alliance = false;
    rel.actionDelta = clamp(rel.actionDelta - 18, -75, 45);
    recomputeRelationForPair(state, rel);
    state.fogDirty = true;
    return { ok: true, message: 'Alliantie ontbonden' };
  }

  if (rel.score < 75) return { ok: false, message: 'Minimaal relatie +75 vereist' };
  if (rt.resources.gold < ALLIANCE_COST_GOLD) {
    return { ok: false, message: `${ALLIANCE_COST_GOLD} Goud vereist` };
  }

  rt.resources.gold -= ALLIANCE_COST_GOLD;
  rel.treaties.alliance = true;
  rel.treaties.nonAggression = true;
  rel.treaties.embargo = false;
  recomputeRelationForPair(state, rel);
  state.fogDirty = true;

  pushDiplomacyToast(state, {
    factionId: target.id,
    factionName: target.profile.factionName,
    teamColor: target.teamColor,
    title: `Alliantie gesloten met ${target.profile.factionName}!`,
    detail: 'Gedeeld kaartzicht geactiveerd en blijvend bondgenootschap bezegeld.',
    kind: 'treaty',
    remaining: 5.0,
  });
  return { ok: true, message: 'Alliantie gevormd! Kaartzicht wordt nu gedeeld.' };
}

export function toggleTradeEmbargo(
  state: GameWorldState,
  targetFactionId: string
): DiplomaticActionResult {
  const playerId = state.playerFactionId;
  const rel = getRelation(state, playerId, targetFactionId);
  if (!rel) return { ok: false, message: 'Onbekende fractie' };

  if (rel.treaties.embargo) {
    rel.treaties.embargo = false;
    recomputeRelationForPair(state, rel);
    return { ok: true, message: 'Handelsembargo opgeheven' };
  }

  rel.treaties.embargo = true;
  rel.treaties.trade = false;
  cancelCaravansBetween(state, playerId, targetFactionId);
  recomputeRelationForPair(state, rel);
  return { ok: true, message: 'Handelsembargo ingesteld' };
}

export function declareDiplomaticWar(
  state: GameWorldState,
  targetFactionId: string
): DiplomaticActionResult {
  const playerId = state.playerFactionId;
  const rel = getRelation(state, playerId, targetFactionId);
  const target = state.factions.find((f) => f.id === targetFactionId);
  if (!rel || !target) return { ok: false, message: 'Onbekende fractie' };
  if (rel.atWar) return { ok: false, message: 'Al in staat van oorlog' };

  rel.atWar = true;
  rel.warDeclaredAt = state.elapsedSeconds;
  rel.treaties.nonAggression = false;
  rel.treaties.trade = false;
  rel.treaties.science = false;
  rel.treaties.alliance = false;
  rel.actionDelta = clamp(rel.actionDelta - 25, -75, 45);
  cancelCaravansBetween(state, playerId, targetFactionId);
  recomputeRelationForPair(state, rel);
  state.fogDirty = true;

  pushDiplomacyToast(state, {
    factionId: target.id,
    factionName: target.profile.factionName,
    teamColor: target.teamColor,
    title: `Oorlog verklaard aan ${target.profile.factionName}`,
    detail: 'Troepen en verdedigingstorens openen nu het vuur op deze fractie.',
    kind: 'war',
    remaining: 4.5,
  });
  return { ok: true, message: 'Oorlog verklaard' };
}

export function getPeaceCostGold(state: GameWorldState, rel: DiplomaticRelationState): number {
  const warDuration = state.elapsedSeconds - rel.warDeclaredAt;
  if (warDuration >= 75) return 50;
  return 110;
}

export function proposePeaceTreaty(
  state: GameWorldState,
  targetFactionId: string
): DiplomaticActionResult {
  const playerId = state.playerFactionId;
  const rel = getRelation(state, playerId, targetFactionId);
  const rt = state.factionRuntime[playerId];
  const targetRt = state.factionRuntime[targetFactionId];
  const target = state.factions.find((f) => f.id === targetFactionId);
  if (!rel || !rt || !targetRt || !target) return { ok: false, message: 'Onbekende fractie' };
  if (!rel.atWar) return { ok: false, message: 'Geen actieve oorlog' };

  const peaceCost = getPeaceCostGold(state, rel);
  if (rt.resources.gold < peaceCost) {
    return { ok: false, message: `${peaceCost} Goud vredesbijdrage vereist` };
  }

  rt.resources.gold -= peaceCost;
  targetRt.resources.gold += peaceCost;
  rel.atWar = false;
  rel.truceUntil = state.elapsedSeconds + 35;
  rel.actionDelta = Math.max(rel.actionDelta, -22);
  clearHostileOrdersBetween(state, playerId, targetFactionId);
  recomputeRelationForPair(state, rel);

  pushDiplomacyToast(state, {
    factionId: target.id,
    factionName: target.profile.factionName,
    teamColor: target.teamColor,
    title: `Vrede gesloten met ${target.profile.factionName}`,
    detail: 'Gevechten gestaakt en 35s wapenstilstand ingesteld.',
    kind: 'peace',
    remaining: 4.5,
  });
  return { ok: true, message: 'Vredesverdrag getekend!' };
}

export function respondToTributeDemand(
  state: GameWorldState,
  demandId: number,
  accept: boolean
): DiplomaticActionResult {
  const idx = state.diplomacy.pendingTributes.findIndex((t) => t.id === demandId);
  if (idx === -1) return { ok: false, message: 'Tribuut-eis verlopen' };

  const demand = state.diplomacy.pendingTributes[idx];
  const playerId = state.playerFactionId;
  const rel = getRelation(state, playerId, demand.fromFactionId);
  const playerRt = state.factionRuntime[playerId];
  const npcRt = state.factionRuntime[demand.fromFactionId];
  const npc = state.factions.find((f) => f.id === demand.fromFactionId);
  if (!rel || !playerRt || !npcRt || !npc) {
    state.diplomacy.pendingTributes.splice(idx, 1);
    return { ok: false, message: 'Fractie niet gevonden' };
  }

  if (accept) {
    if (playerRt.resources.gold < demand.goldAmount) {
      return { ok: false, message: `Onvoldoende goud (${demand.goldAmount} vereist)` };
    }
    playerRt.resources.gold -= demand.goldAmount;
    npcRt.resources.gold += demand.goldAmount;
    state.diplomacy.pendingTributes.splice(idx, 1);
    rel.actionDelta = clamp(rel.actionDelta + 16, -75, 45);
    rel.truceUntil = state.elapsedSeconds + 50;
    rel.tributeCooldownUntil = state.elapsedSeconds + 95;
    recomputeRelationForPair(state, rel);

    pushDiplomacyToast(state, {
      factionId: npc.id,
      factionName: npc.profile.factionName,
      teamColor: npc.teamColor,
      title: `Tribuut voldaan aan ${npc.profile.factionName}`,
      detail: `${demand.goldAmount} Goud overgedragen · Relatie +16 & 50s rust gegarandeerd.`,
      kind: 'peace',
      remaining: 4.0,
    });
    return { ok: true, message: 'Tribuut betaald (+16 relatie)' };
  }

  // Refuse tribute
  state.diplomacy.pendingTributes.splice(idx, 1);
  rel.actionDelta = clamp(rel.actionDelta - 22, -75, 45);
  rel.tributeCooldownUntil = state.elapsedSeconds + 75;
  recomputeRelationForPair(state, rel);

  if (rel.score <= -42) {
    rel.atWar = true;
    rel.warDeclaredAt = state.elapsedSeconds;
    rel.treaties.trade = false;
    rel.treaties.science = false;
    rel.treaties.nonAggression = false;
    cancelCaravansBetween(state, playerId, npc.id);
    recomputeRelationForPair(state, rel);
    pushDiplomacyToast(state, {
      factionId: npc.id,
      factionName: npc.profile.factionName,
      teamColor: npc.teamColor,
      title: `${npc.profile.factionName} verklaart de Oorlog!`,
      detail: 'Je weigering van hun tribuut-eis werd als een provocatie opgevat.',
      kind: 'war',
      remaining: 5.5,
    });
    return { ok: true, message: 'Eis geweigerd — Oorlog uitgebroken!' };
  }

  pushDiplomacyToast(state, {
    factionId: npc.id,
    factionName: npc.profile.factionName,
    teamColor: npc.teamColor,
    title: `Tribuut-eis van ${npc.profile.factionName} afgewezen`,
    detail: 'Relatie daalde scherp (-22). Versterk je leger om respect af te dwingen.',
    kind: 'tribute',
    remaining: 4.5,
  });
  return { ok: true, message: 'Tribuut geweigerd (-22 relatie)' };
}

/**
 * Allows an NPC faction to declare formal war on another faction (player or NPC)
 * once diplomatic relation drops below its archetype threshold (e.g. Raider < -35).
 */
export function declareNpcFactionWar(
  state: GameWorldState,
  aggressorId: string,
  targetId: string,
  detail: string
): boolean {
  if (aggressorId === targetId) return false;
  const rel = getRelation(state, aggressorId, targetId);
  const aggressor = state.factions.find((f) => f.id === aggressorId);
  const target = state.factions.find((f) => f.id === targetId);
  if (!rel || !aggressor || !target || rel.atWar) return false;

  rel.atWar = true;
  rel.warDeclaredAt = state.elapsedSeconds;
  rel.treaties.nonAggression = false;
  rel.treaties.trade = false;
  rel.treaties.science = false;
  rel.treaties.alliance = false;
  cancelCaravansBetween(state, aggressorId, targetId);
  recomputeRelationForPair(state, rel);
  state.fogDirty = true;

  if (targetId === state.playerFactionId || aggressorId === state.playerFactionId) {
    const other = aggressorId === state.playerFactionId ? target : aggressor;
    pushDiplomacyToast(state, {
      factionId: other.id,
      factionName: other.profile.factionName,
      teamColor: other.teamColor,
      title: `${other.profile.factionName} verklaart de Oorlog!`,
      detail,
      kind: 'war',
      remaining: 5.5,
    });
  }
  return true;
}

/**
 * Dispatches an NPC-initiated diplomatic proposal to the player
 * (e.g. Trade Treaty from an O-faction, Science Treaty from an A-faction,
 * or Border Warning from a K/X/V-faction).
 */
export function sendNpcDiplomaticProposal(
  state: GameWorldState,
  npcFactionId: string,
  kind: DiplomaticProposalKind
): boolean {
  const playerId = state.playerFactionId;
  if (npcFactionId === playerId) return false;

  const rel = getRelation(state, playerId, npcFactionId);
  const npc = state.factions.find((f) => f.id === npcFactionId);
  if (!rel || !npc || rel.atWar) return false;

  // Avoid overlapping proposals or tributes from the same faction
  if (
    state.diplomacy.pendingProposals.some((p) => p.fromFactionId === npcFactionId) ||
    state.diplomacy.pendingTributes.some((t) => t.fromFactionId === npcFactionId)
  ) {
    return false;
  }

  const temp = getDnaTemperament(npc.profile);
  let title = '';
  let message = '';
  let goldCost = 0;
  let acceptLabel = '';
  let declineLabel = '';
  let toastKind: DiplomacyToast['kind'] = 'treaty';

  if (kind === 'trade_treaty') {
    if (rel.treaties.trade || rel.treaties.embargo) return false;
    title = `Handelsvoorstel van ${npc.profile.factionName}`;
    message = `${npc.profile.factionName} (${temp.traitTag}) biedt een kosteloos Handelsverdrag aan om karavaanroutes tussen jullie markten te openen.`;
    goldCost = 0;
    acceptLabel = 'Sluit Handelsverdrag (Gratis · +8 relatie)';
    declineLabel = 'Afwijzen (-4 relatie)';
    toastKind = 'trade';
  } else if (kind === 'science_treaty') {
    if (rel.treaties.science) return false;
    title = `Wetenschapsvoorstel van ${npc.profile.factionName}`;
    message = `${npc.profile.factionName} (${temp.traitTag}) stelt een gezamenlijk Wetenschapsverdrag voor met 50% korting voor vreedzame DNA-uitwisseling.`;
    goldCost = 40;
    acceptLabel = 'Teken Wetenschapsverdrag (40 G · +8 relatie)';
    declineLabel = 'Afwijzen (-4 relatie)';
    toastKind = 'science';
  } else {
    if (rel.treaties.alliance) return false;
    title = `Grenswaarschuwing van ${npc.profile.factionName}`;
    message = `${npc.profile.factionName} (${temp.traitTag}) waarschuwt voor spanningen langs de grens en eist een duidelijke vredesgarantie.`;
    goldCost = 30;
    acceptLabel = 'Respecteer Grenzen (30 G · +12 relatie & 45s rust)';
    declineLabel = 'Negeer Waarschuwing (-16 relatie)';
    toastKind = 'tribute';
  }

  const proposal: DiplomaticProposal = {
    id: state.diplomacy.nextProposalId++,
    kind,
    fromFactionId: npc.id,
    fromFactionName: npc.profile.factionName,
    fromTeamColor: npc.teamColor,
    title,
    message,
    goldCost,
    acceptLabel,
    declineLabel,
    createdAt: state.elapsedSeconds,
    expiresAt: state.elapsedSeconds + 65,
  };

  state.diplomacy.pendingProposals.push(proposal);
  pushDiplomacyToast(state, {
    factionId: npc.id,
    factionName: npc.profile.factionName,
    teamColor: npc.teamColor,
    title,
    detail: 'Open Diplomatie (D) om dit diplomatieke voorstel te beantwoorden.',
    kind: toastKind,
    remaining: 5.5,
  });
  return true;
}

export function respondToDiplomaticProposal(
  state: GameWorldState,
  proposalId: number,
  accept: boolean
): DiplomaticActionResult {
  const idx = state.diplomacy.pendingProposals.findIndex((p) => p.id === proposalId);
  if (idx === -1) return { ok: false, message: 'Voorstel is verlopen' };

  const proposal = state.diplomacy.pendingProposals[idx];
  const playerId = state.playerFactionId;
  const rel = getRelation(state, playerId, proposal.fromFactionId);
  const playerRt = state.factionRuntime[playerId];
  const npcRt = state.factionRuntime[proposal.fromFactionId];
  const npc = state.factions.find((f) => f.id === proposal.fromFactionId);

  if (!rel || !playerRt || !npcRt || !npc) {
    state.diplomacy.pendingProposals.splice(idx, 1);
    return { ok: false, message: 'Fractie niet gevonden' };
  }

  if (accept) {
    if (proposal.goldCost > 0 && playerRt.resources.gold < proposal.goldCost) {
      return { ok: false, message: `${proposal.goldCost} Goud vereist om te accepteren` };
    }
    if (proposal.goldCost > 0) {
      playerRt.resources.gold -= proposal.goldCost;
      npcRt.resources.gold += proposal.goldCost;
    }
    state.diplomacy.pendingProposals.splice(idx, 1);

    if (proposal.kind === 'trade_treaty') {
      rel.treaties.trade = true;
      rel.treaties.embargo = false;
      rel.actionDelta = clamp(rel.actionDelta + 8, -75, 45);
      recomputeRelationForPair(state, rel);
      pushDiplomacyToast(state, {
        factionId: npc.id,
        factionName: npc.profile.factionName,
        teamColor: npc.teamColor,
        title: `Handelsverdrag getekend met ${npc.profile.factionName}`,
        detail: 'Karavaanroutes zijn direct geopend (+8 relatie).',
        kind: 'trade',
        remaining: 4.0,
      });
      return { ok: true, message: 'Handelsverdrag geaccepteerd (+8 relatie)!' };
    }

    if (proposal.kind === 'science_treaty') {
      rel.treaties.science = true;
      rel.scienceDecodeTimer = 0;
      rel.actionDelta = clamp(rel.actionDelta + 8, -75, 45);
      recomputeRelationForPair(state, rel);
      pushDiplomacyToast(state, {
        factionId: npc.id,
        factionName: npc.profile.factionName,
        teamColor: npc.teamColor,
        title: `Wetenschapsverdrag actief met ${npc.profile.factionName}`,
        detail: 'Vreedzame DNA-decodering en Gast-Patent ontgrendeld (+8 relatie).',
        kind: 'science',
        remaining: 4.5,
      });
      return { ok: true, message: 'Wetenschapsverdrag geaccepteerd (+8 relatie)!' };
    }

    // border_warning accepted
    rel.actionDelta = clamp(rel.actionDelta + 12, -75, 45);
    rel.truceUntil = Math.max(rel.truceUntil, state.elapsedSeconds + 45);
    recomputeRelationForPair(state, rel);
    pushDiplomacyToast(state, {
      factionId: npc.id,
      factionName: npc.profile.factionName,
      teamColor: npc.teamColor,
      title: `Grensakkoord met ${npc.profile.factionName}`,
      detail: 'Grenswaarschuwing gesust · +12 relatie & 45s gegarandeerde rust.',
      kind: 'peace',
      remaining: 4.0,
    });
    return { ok: true, message: 'Grenswaarschuwing gesust (+12 relatie)' };
  }

  // Declined
  state.diplomacy.pendingProposals.splice(idx, 1);
  const penalty = proposal.kind === 'border_warning' ? -16 : -4;
  rel.actionDelta = clamp(rel.actionDelta + penalty, -75, 45);
  recomputeRelationForPair(state, rel);

  return {
    ok: true,
    message:
      proposal.kind === 'border_warning'
        ? `Grenswaarschuwing genegeerd (${penalty} relatie)`
        : `Voorstel afgewezen (${penalty} relatie)`,
  };
}

export function getAvailablePartnerPatents(
  state: GameWorldState,
  partnerFactionId: string
): HudPartnerPatentOption[] {
  const playerRt = state.factionRuntime[state.playerFactionId];
  const partnerRt = state.factionRuntime[partnerFactionId];
  if (!playerRt || !partnerRt) return [];

  const maxEra = Math.min(5, playerRt.age + 1);
  const options: HudPartnerPatentOption[] = [];
  for (const node of partnerRt.techTree.nodes) {
    if (node.era > maxEra) continue;
    options.push({
      nodeId: node.id,
      name: node.name,
      codonCode: node.codonCode,
      era: node.era,
      branchName: node.branchA.name,
      effects: node.branchA.effects.map((e) => ({ ...e })),
    });
  }
  return options.slice(0, 8);
}

/**
 * Adopts 1 "Xenogenetisch Gast-Patent" from a Science Treaty partner's DNA Tech-Tree.
 */
export function adoptXenogeneticPatent(
  state: GameWorldState,
  partnerFactionId: string,
  nodeId: string
): DiplomaticActionResult {
  const playerId = state.playerFactionId;
  const rel = getRelation(state, playerId, partnerFactionId);
  const playerRt = state.factionRuntime[playerId];
  const partnerRt = state.factionRuntime[partnerFactionId];
  const partner = state.factions.find((f) => f.id === partnerFactionId);
  if (!rel || !playerRt || !partnerRt || !partner) {
    return { ok: false, message: 'Ongeldige partner' };
  }
  if (!rel.treaties.science || rel.atWar) {
    return { ok: false, message: 'Actief Wetenschapsverdrag vereist' };
  }
  if (playerRt.guestPatents.some((p) => p.partnerFactionId === partnerFactionId)) {
    return { ok: false, message: 'Al 1 Gast-Patent geadopteerd van dit volk' };
  }

  const node: TechNode | undefined = partnerRt.techTree.nodes.find((n) => n.id === nodeId);
  if (!node) return { ok: false, message: 'Patent-node niet gevonden' };

  const patent: AdoptedGuestPatent = {
    partnerFactionId: partner.id,
    partnerFactionName: partner.profile.factionName,
    partnerTeamColor: partner.teamColor,
    nodeId: node.id,
    nodeName: node.name,
    codonCode: node.codonCode,
    era: node.era,
    branchName: node.branchA.name,
    effects: node.branchA.effects.map((e) => ({ ...e })),
  };

  playerRt.guestPatents.push(patent);
  const extraEffects = playerRt.guestPatents.flatMap((p) => p.effects);
  playerRt.techModifiers = computeTechModifiers(
    playerRt.techTree,
    playerRt.researchedTechs,
    extraEffects
  );

  const summary = patent.effects
    .map((e) => `${e.percent > 0 ? '+' : ''}${e.percent}% ${TECH_DOMAIN_LABELS[e.domain]}`)
    .join(' · ');

  state.mutationToast = {
    age: patent.era,
    title: `Xenogenetisch Gast-Patent · ${patent.nodeName}`,
    detail: `Overgenomen van ${partner.profile.factionName}: ${summary}`,
    remaining: 5.0,
  };

  return { ok: true, message: `Gast-Patent geadopteerd: ${summary}` };
}

export function updateAutoTradeRule(
  state: GameWorldState,
  partnerFactionId: string,
  good: TradableGoodKey,
  patch: Partial<Pick<AutoTradeGoodRule, 'autoExport' | 'exportThreshold' | 'autoImport' | 'importThreshold'>>
): boolean {
  const rel = getRelation(state, state.playerFactionId, partnerFactionId);
  if (!rel) return false;
  const rule = rel.autoTradeRules[good];
  if (!rule) return false;

  if (patch.autoExport !== undefined) rule.autoExport = patch.autoExport;
  if (patch.autoImport !== undefined) rule.autoImport = patch.autoImport;
  if (patch.exportThreshold !== undefined) {
    rule.exportThreshold = clamp(Math.round(patch.exportThreshold), 40, 800);
  }
  if (patch.importThreshold !== undefined) {
    rule.importThreshold = clamp(Math.round(patch.importThreshold), 20, 600);
  }
  return true;
}

function findTradeTerminal(state: GameWorldState, factionId: string, requireMarket: boolean): BuildingEntity | null {
  const market = state.buildings.find(
    (b) => b.factionId === factionId && b.buildingClass === 'market' && b.isConstructed && b.hp > 0
  );
  if (market) return market;
  if (requireMarket) return null;
  return (
    state.buildings.find(
      (b) => b.factionId === factionId && b.buildingClass === 'nexus' && b.isConstructed && b.hp > 0
    ) ?? null
  );
}

function decodeNextCodonPeacefully(state: GameWorldState, partnerFactionId: string): void {
  const mask = state.decryptedCodonsByFaction[partnerFactionId];
  const faction = state.factions.find((f) => f.id === partnerFactionId);
  if (!mask || !faction) return;

  const idx = mask.findIndex((unlocked) => !unlocked);
  if (idx === -1) return;

  mask[idx] = true;
  const chromosome = (Math.floor(idx / 4) + 1) as 1 | 2 | 3 | 4;
  const slot = idx % 4;
  const codon = faction.profile.chromosomes[chromosome - 1]?.[slot];
  const raw = codon ? codon.raw : '???';

  const toast = {
    id: state.nextDecodeToastId++,
    factionId: faction.id,
    factionName: faction.profile.factionName,
    teamColor: faction.teamColor,
    message: `Wetenschapsverdrag decodeerde ${CHROM_LABELS[chromosome]}: ${raw}`,
    codonRaw: raw,
    chromosome,
    remaining: 4.0,
  };

  if (!state.decodeToast) {
    state.decodeToast = toast;
  } else {
    state.decodeToastQueue.push(toast);
  }
}

function tryDispatchCaravans(state: GameWorldState): void {
  const playerId = state.playerFactionId;
  const playerRt = state.factionRuntime[playerId];
  const playerFaction = state.factions.find((f) => f.id === playerId);
  if (!playerRt || !playerFaction) return;

  const playerMarket = findTradeTerminal(state, playerId, true);
  if (!playerMarket) return;

  for (const partner of state.factions) {
    if (partner.isPlayer) continue;
    const rel = getRelation(state, playerId, partner.id);
    if (!rel || rel.atWar || rel.treaties.embargo || !rel.treaties.trade) continue;

    const partnerRt = state.factionRuntime[partner.id];
    const partnerTerminal = findTradeTerminal(state, partner.id, false);
    if (!partnerRt || !partnerTerminal) continue;

    const activeCount = state.diplomacy.caravans.filter(
      (c) => c.ownerFactionId === playerId && c.partnerFactionId === partner.id
    ).length;
    if (activeCount >= MAX_CARAVANS_PER_PARTNER) continue;

    // Pick highest-priority triggered Auto-Import or Auto-Export rule
    let chosen: {
      good: TradableGoodKey;
      direction: 'export' | 'import';
      amount: number;
      agreedGold: number;
      unitPrice: number;
    } | null = null;

    for (const good of TRADABLE_GOODS) {
      const rule = rel.autoTradeRules[good];
      if (!rule) continue;

      const playerStock = playerRt.resources[good];
      const partnerStock = partnerRt.resources[good];
      const quotes = getTreatyQuotes(state, playerId, good);

      if (rule.autoImport && playerStock < rule.importThreshold && partnerStock >= PARTNER_SURPLUS_MIN) {
        const deficit = Math.max(15, Math.min(CARAVAN_BATCH_SIZE, Math.ceil(rule.importThreshold - playerStock + 15)));
        const maxPartnerGive = Math.floor(partnerStock - 25);
        const amount = Math.min(deficit, maxPartnerGive);
        if (amount >= 10) {
          const totalGold = Math.max(5, Math.ceil(amount * quotes.importUnitPrice));
          if (playerRt.resources.gold >= totalGold) {
            chosen = {
              good,
              direction: 'import',
              amount,
              agreedGold: totalGold,
              unitPrice: quotes.importUnitPrice,
            };
            break;
          }
        }
      }

      if (rule.autoExport && playerStock > rule.exportThreshold) {
        const surplus = Math.floor(playerStock - rule.exportThreshold);
        const amount = Math.min(CARAVAN_BATCH_SIZE, Math.max(15, surplus));
        if (playerStock >= amount + 10) {
          const totalGold = Math.max(5, Math.floor(amount * quotes.exportUnitPrice));
          chosen = {
            good,
            direction: 'export',
            amount,
            agreedGold: totalGold,
            unitPrice: quotes.exportUnitPrice,
          };
          break;
        }
      }
    }

    if (!chosen) continue;

    // Find walkable launch & arrival spots next to the two terminals
    const startTileRaw = worldToTile(playerMarket.x, playerMarket.y, state.map.tileSize);
    const goalTileRaw = worldToTile(partnerTerminal.x, partnerTerminal.y, state.map.tileSize);
    const startTile = findNearestWalkableTile(state.map, startTileRaw.tx, startTileRaw.ty, 6);
    const goalTile = findNearestWalkableTile(state.map, goalTileRaw.tx, goalTileRaw.ty, 6);
    if (!startTile || !goalTile) continue;

    const startPos = tileToWorldCenter(startTile.tx, startTile.ty, state.map.tileSize);
    const goalPos = tileToWorldCenter(goalTile.tx, goalTile.ty, state.map.tileSize);

    // Strongly prefer roads (roadCostFactor = 0.38) with generous expansion budget across the 120x120 map
    const path = findPathAStar(state.map, startPos.x, startPos.y, goalPos.x, goalPos.y, 4500, 0.38);
    if (path.length === 0) continue;

    // Reserve outgoing cargo or gold upon departure
    if (chosen.direction === 'export') {
      playerRt.resources[chosen.good] = Math.max(0, playerRt.resources[chosen.good] - chosen.amount);
    } else {
      playerRt.resources.gold = Math.max(0, playerRt.resources.gold - chosen.agreedGold);
    }

    let totalDist = 0;
    let px = startPos.x;
    let py = startPos.y;
    for (const wp of path) {
      totalDist += Math.hypot(wp.x - px, wp.y - py);
      px = wp.x;
      py = wp.y;
    }

    const eraBaseSpeed =
      playerRt.age >= 5
        ? 136
        : playerRt.age === 4
        ? 118
        : playerRt.age === 3
        ? 100
        : playerRt.age === 2
        ? 88
        : 78;

    state.diplomacy.caravans.push({
      id: state.diplomacy.nextCaravanId++,
      ownerFactionId: playerId,
      partnerFactionId: partner.id,
      direction: chosen.direction,
      phase: 'outbound',
      good: chosen.good,
      amount: chosen.amount,
      agreedGold: chosen.agreedGold,
      unitPrice: chosen.unitPrice,
      originBuildingId: playerMarket.id,
      targetBuildingId: partnerTerminal.id,
      originX: startPos.x,
      originY: startPos.y,
      targetX: goalPos.x,
      targetY: goalPos.y,
      x: startPos.x,
      y: startPos.y,
      facing: Math.atan2(path[0].y - startPos.y, path[0].x - startPos.x),
      speed: eraBaseSpeed * (playerRt.techModifiers.roads || 1),
      path,
      pathIndex: 0,
      age: playerRt.age,
      teamColor: playerFaction.teamColor,
      partnerColor: partner.teamColor,
      settled: false,
      totalDist: Math.max(1, totalDist),
      traveledDist: 0,
    });
  }
}

function settleCaravanArrival(state: GameWorldState, caravan: TradeCaravanEntity): void {
  if (caravan.settled) return;
  caravan.settled = true;

  const ownerRt = state.factionRuntime[caravan.ownerFactionId];
  const partnerRt = state.factionRuntime[caravan.partnerFactionId];
  const rel = getRelation(state, caravan.ownerFactionId, caravan.partnerFactionId);
  const goodLabel = GOOD_DUTCH_LABELS[caravan.good];

  if (ownerRt && partnerRt) {
    if (caravan.direction === 'export') {
      partnerRt.resources[caravan.good] += caravan.amount;
      ownerRt.resources.gold += caravan.agreedGold;
      ownerRt.tradeVolumeGold += caravan.agreedGold;
      partnerRt.tradeVolumeGold += caravan.agreedGold;
      partnerRt.resources.gold = Math.max(0, partnerRt.resources.gold - Math.floor(caravan.agreedGold * 0.4));

      state.combatEffects.push({
        id: state.nextEffectId++,
        kind: 'floatText',
        x: caravan.x,
        y: caravan.y - 22,
        color: '#FDE047',
        text: `+${caravan.agreedGold} G · Export ${caravan.amount} ${goodLabel}`,
        age: 0,
        duration: 1.9,
      });
    } else {
      const delivered = Math.min(caravan.amount, Math.max(10, Math.floor(partnerRt.resources[caravan.good])));
      partnerRt.resources[caravan.good] = Math.max(0, partnerRt.resources[caravan.good] - delivered);
      partnerRt.resources.gold += caravan.agreedGold;
      ownerRt.resources[caravan.good] += delivered;
      ownerRt.tradeVolumeGold += caravan.agreedGold;
      partnerRt.tradeVolumeGold += caravan.agreedGold;

      state.combatEffects.push({
        id: state.nextEffectId++,
        kind: 'floatText',
        x: caravan.x,
        y: caravan.y - 22,
        color: '#34D399',
        text: `+${delivered} ${goodLabel} · -${caravan.agreedGold} G`,
        age: 0,
        duration: 1.9,
      });
    }
  }

  // Every successful caravan trip improves diplomatic relation by +1!
  if (rel && !rel.atWar) {
    rel.tradeTripsCompleted += 1;
    recomputeRelationForPair(state, rel);
  }
}

function stepCaravans(state: GameWorldState, dt: number): void {
  const caravans = state.diplomacy.caravans;
  for (let i = caravans.length - 1; i >= 0; i--) {
    const c = caravans[i];

    // Abort if war started or no path
    if (areFactionsAtWar(state, c.ownerFactionId, c.partnerFactionId)) {
      cancelCaravansBetween(state, c.ownerFactionId, c.partnerFactionId);
      continue;
    }

    const tile = worldToTile(c.x, c.y, state.map.tileSize);
    const onRoad =
      tile.tx >= 0 &&
      tile.ty >= 0 &&
      tile.tx < state.mapWidth &&
      tile.ty < state.mapHeight &&
      state.map.roads[tile.ty * state.mapWidth + tile.tx] > 0;
    const stepDist = c.speed * (onRoad ? 1.55 : 1.0) * dt;

    if (c.pathIndex < c.path.length) {
      const wp = c.path[c.pathIndex];
      const dx = wp.x - c.x;
      const dy = wp.y - c.y;
      const dist = Math.hypot(dx, dy);

      if (dist <= stepDist + 6) {
        c.x = wp.x;
        c.y = wp.y;
        c.traveledDist += dist;
        c.pathIndex++;
      } else {
        const inv = 1 / (dist || 1);
        c.x += dx * inv * stepDist;
        c.y += dy * inv * stepDist;
        c.traveledDist += stepDist;
        c.facing = Math.atan2(dy, dx);
      }
    }

    if (c.pathIndex >= c.path.length) {
      if (c.phase === 'outbound') {
        settleCaravanArrival(state, c);
        // Compute return path back to player's market
        const returnPath = findPathAStar(
          state.map,
          c.x,
          c.y,
          c.originX,
          c.originY,
          4500,
          0.38
        );
        if (returnPath.length > 0) {
          c.phase = 'returning';
          c.path = returnPath;
          c.pathIndex = 0;
          c.traveledDist = 0;
          let retDist = 0;
          let rx = c.x;
          let ry = c.y;
          for (const wp of returnPath) {
            retDist += Math.hypot(wp.x - rx, wp.y - ry);
            rx = wp.x;
            ry = wp.y;
          }
          c.totalDist = Math.max(1, retDist);
        } else {
          caravans.splice(i, 1);
        }
      } else {
        // Returned safely to home market
        caravans.splice(i, 1);
      }
    }
  }
}

function stepNpcDiplomaticBehavior(state: GameWorldState): void {
  const playerId = state.playerFactionId;
  const playerMil = computeMilitaryPower(state, playerId);

  // Expire unanswered tribute demands (expiry counts as silent refusal)
  for (let i = state.diplomacy.pendingTributes.length - 1; i >= 0; i--) {
    const t = state.diplomacy.pendingTributes[i];
    if (state.elapsedSeconds >= t.expiresAt) {
      respondToTributeDemand(state, t.id, false);
    }
  }

  // Expire unanswered diplomatic proposals
  for (let i = state.diplomacy.pendingProposals.length - 1; i >= 0; i--) {
    const p = state.diplomacy.pendingProposals[i];
    if (state.elapsedSeconds >= p.expiresAt) {
      if (p.kind === 'border_warning') {
        respondToDiplomaticProposal(state, p.id, false);
      } else {
        state.diplomacy.pendingProposals.splice(i, 1);
      }
    }
  }

  for (const npc of state.factions) {
    if (npc.isPlayer) continue;
    const npcAlive = state.buildings.some(
      (b) =>
        b.factionId === npc.id &&
        b.hp > 0 &&
        (b.buildingClass === 'nexus' || b.buildingClass === 'barracks' || b.buildingClass === 'fort')
    );
    if (!npcAlive) continue;

    const rel = getRelation(state, playerId, npc.id);
    if (!rel) continue;

    // 1. K/X temperament tests weak neighbors with tribute demands
    const temp = getDnaTemperament(npc.profile);
    if (
      temp.respectsStrength &&
      !rel.atWar &&
      !rel.treaties.alliance &&
      !rel.treaties.nonAggression &&
      state.elapsedSeconds >= rel.tributeCooldownUntil &&
      state.elapsedSeconds >= rel.truceUntil
    ) {
      const npcMil = computeMilitaryPower(state, npc.id);
      const alreadyPending = state.diplomacy.pendingTributes.some(
        (t) => t.fromFactionId === npc.id
      );
      if (!alreadyPending && npcMil >= Math.max(6, playerMil * 1.45) && rel.score < 20) {
        const goldDemand = Math.min(140, 45 + (state.factionRuntime[npc.id]?.age ?? 1) * 20);
        const demand: TributeDemand = {
          id: state.diplomacy.nextTributeId++,
          fromFactionId: npc.id,
          fromFactionName: npc.profile.factionName,
          fromTeamColor: npc.teamColor,
          goldAmount: goldDemand,
          createdAt: state.elapsedSeconds,
          expiresAt: state.elapsedSeconds + 60,
          reason: `${npc.profile.factionName} (${temp.traitTag}) ziet jouw zwakkere leger en eist ${goldDemand} Goud als eerbetoon.`,
        };
        state.diplomacy.pendingTributes.push(demand);
        rel.tributeCooldownUntil = state.elapsedSeconds + 115;

        pushDiplomacyToast(state, {
          factionId: npc.id,
          factionName: npc.profile.factionName,
          teamColor: npc.teamColor,
          title: `Tribuut-eis van ${npc.profile.factionName}!`,
          detail: `Eist ${goldDemand} Goud — open Diplomatie (D) om te betalen of te weigeren.`,
          kind: 'tribute',
          remaining: 6.0,
        });
      }
    }

    // 2. Hostile NPC war declaration if relation drops deeply negative without truce/NAP
    if (
      !rel.atWar &&
      !rel.treaties.nonAggression &&
      !rel.treaties.alliance &&
      state.elapsedSeconds >= rel.truceUntil &&
      state.elapsedSeconds >= 90 &&
      rel.score <= -58
    ) {
      rel.atWar = true;
      rel.warDeclaredAt = state.elapsedSeconds;
      rel.treaties.trade = false;
      rel.treaties.science = false;
      cancelCaravansBetween(state, playerId, npc.id);
      recomputeRelationForPair(state, rel);

      pushDiplomacyToast(state, {
        factionId: npc.id,
        factionName: npc.profile.factionName,
        teamColor: npc.teamColor,
        title: `${npc.profile.factionName} verklaart de Oorlog!`,
        detail: 'Langdurige spanningen en laag vertrouwen leidden tot een open conflict.',
        kind: 'war',
        remaining: 5.5,
      });
    }
  }
}

/**
 * Main diplomacy & trade simulation step (runs at 20 TPS from gameLoop.ts).
 */
export function stepDiplomacyAndTrade(state: GameWorldState, dt: number): void {
  const dip = state.diplomacy;

  // 1. Advance Diplomacy Toast timer/queue
  if (dip.activeToast) {
    dip.activeToast.remaining -= dt;
    if (dip.activeToast.remaining <= 0) {
      dip.activeToast = dip.toastQueue.shift() ?? null;
    }
  } else if (dip.toastQueue.length > 0) {
    dip.activeToast = dip.toastQueue.shift() ?? null;
  }

  // 2. Step physical trade caravans along their A* routes
  stepCaravans(state, dt);

  // 3. Peaceful Science Treaty codon decoding
  for (const npc of state.factions) {
    if (npc.isPlayer) continue;
    const rel = getRelation(state, state.playerFactionId, npc.id);
    if (!rel || !rel.treaties.science || rel.atWar) continue;
    const mask = state.decryptedCodonsByFaction[npc.id];
    if (!mask || mask.every(Boolean)) {
      rel.scienceDecodeTimer = 0;
      continue;
    }
    rel.scienceDecodeTimer += dt;
    if (rel.scienceDecodeTimer >= SCIENCE_DECODE_INTERVAL_SEC) {
      rel.scienceDecodeTimer -= SCIENCE_DECODE_INTERVAL_SEC;
      decodeNextCodonPeacefully(state, npc.id);
    }
  }

  // 4. Periodic diplomatic relation & NPC temperament evaluation (every 1.5s)
  dip.evalTimer += dt;
  if (dip.evalTimer >= 1.5) {
    const evalDt = dip.evalTimer;
    dip.evalTimer = 0;

    for (const key of Object.keys(dip.relations)) {
      const rel = dip.relations[key];
      // Very gentle action-score decay back toward 0 over long matches
      if (Math.abs(rel.actionDelta) > 0.25) {
        rel.actionDelta *= Math.pow(0.996, evalDt);
      }
      recomputeRelationForPair(state, rel);
    }

    stepNpcDiplomaticBehavior(state);
  }

  // 5. Semi-automatic caravan dispatch check (every 2.5s)
  dip.caravanDispatchTimer += dt;
  if (dip.caravanDispatchTimer >= 2.5) {
    dip.caravanDispatchTimer = 0;
    tryDispatchCaravans(state);
  }
}

export function createHudDiplomacySnapshot(state: GameWorldState): HudDiplomacySnapshot {
  const playerId = state.playerFactionId;
  const playerRt = state.factionRuntime[playerId];
  const playerHasMarket = Boolean(findTradeTerminal(state, playerId, true));
  const factions: HudDiplomacyFactionEntry[] = [];
  let activeWarCount = 0;

  for (const f of state.factions) {
    if (f.isPlayer) continue;
    const rel = getRelation(state, playerId, f.id);
    const rt = state.factionRuntime[f.id];
    if (!rel || !rt) continue;

    if (rel.atWar) activeWarCount++;

    const alive = state.buildings.some(
      (b) =>
        b.factionId === f.id &&
        b.hp > 0 &&
        (b.buildingClass === 'nexus' || b.buildingClass === 'barracks' || b.buildingClass === 'fort')
    );

    const partnerResources = {} as Record<TradableGoodKey, number>;
    for (const good of TRADABLE_GOODS) {
      partnerResources[good] = Math.floor(rt.resources[good]);
    }

    const rulesCopy = {} as Record<TradableGoodKey, AutoTradeGoodRule>;
    for (const good of TRADABLE_GOODS) {
      rulesCopy[good] = { ...rel.autoTradeRules[good] };
    }

    const activeCaravans: HudCaravanSummary[] = state.diplomacy.caravans
      .filter((c) => c.ownerFactionId === playerId && c.partnerFactionId === f.id)
      .map((c) => ({
        id: c.id,
        partnerFactionId: c.partnerFactionId,
        direction: c.direction,
        phase: c.phase,
        good: c.good,
        amount: c.amount,
        agreedGold: c.agreedGold,
        age: c.age,
        progress: clamp(c.traveledDist / Math.max(1, c.totalDist), 0, 1),
      }));

    const mask = state.decryptedCodonsByFaction[f.id] ?? [];
    const adoptedPatent =
      playerRt?.guestPatents.find((p) => p.partnerFactionId === f.id) ?? null;

    const pendingTribute =
      state.diplomacy.pendingTributes.find((t) => t.fromFactionId === f.id) ?? null;
    const pendingProposal =
      state.diplomacy.pendingProposals.find((p) => p.fromFactionId === f.id) ?? null;

    factions.push({
      factionId: f.id,
      factionName: f.profile.factionName,
      teamColor: f.teamColor,
      age: rt.age,
      alive,
      temperament: getDnaTemperament(f.profile),
      score: rel.score,
      stance: rel.stance,
      atWar: rel.atWar,
      treaties: { ...rel.treaties },
      factors: rel.factors.map((fac) => ({ ...fac })),
      tradeTripsCompleted: rel.tradeTripsCompleted,
      giftCooldownRemaining: Math.max(
        0,
        Math.ceil(GIFT_COOLDOWN_SEC - (state.elapsedSeconds - rel.lastGiftAt))
      ),
      peaceCostGold: getPeaceCostGold(state, rel),
      scienceDecodeProgress: clamp(rel.scienceDecodeTimer / SCIENCE_DECODE_INTERVAL_SEC, 0, 1),
      decodedCodons: mask.filter(Boolean).length,
      partnerResources,
      partnerHasMarket: Boolean(findTradeTerminal(state, f.id, true)),
      autoTradeRules: rulesCopy,
      activeCaravans,
      adoptedPatent: adoptedPatent
        ? { ...adoptedPatent, effects: adoptedPatent.effects.map((e) => ({ ...e })) }
        : null,
      availablePatents: rel.treaties.science ? getAvailablePartnerPatents(state, f.id) : [],
      pendingTribute: pendingTribute ? { ...pendingTribute } : null,
      pendingProposal: pendingProposal ? { ...pendingProposal } : null,
    });
  }

  return {
    factions,
    pendingTributes: state.diplomacy.pendingTributes.map((t) => ({ ...t })),
    pendingProposals: state.diplomacy.pendingProposals.map((p) => ({ ...p })),
    activeToast: state.diplomacy.activeToast ? { ...state.diplomacy.activeToast } : null,
    activeWarCount,
    activeCaravanCount: state.diplomacy.caravans.length,
    adoptedPatents: (playerRt?.guestPatents ?? []).map((p) => ({
      ...p,
      effects: p.effects.map((e) => ({ ...e })),
    })),
    playerHasMarket,
  };
}
