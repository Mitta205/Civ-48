import { AgeTier, BuildingClass, CoreBase, FactionProfile, UnitClass } from '../dna/genomeTypes';
import {
  BuildingEntity,
  GameWorldState,
  UnitEntity,
  hasVitalBuildings,
} from '../engine/gameState';
import { ResourceKind, ResourceNode, TILE_SIZE, tileToWorldCenter } from '../engine/mapGen';
import {
  assignWorkersToBuild,
  assignWorkersToResource,
  canAfford,
  enqueueUnitProduction,
  evaluateBuildingPlacement,
  getNextAgeUpgradeInfo,
  placeBuildingBlueprint,
  placeRoadTile,
  startAgeUpgrade,
} from '../engine/economyAndBuild';
import { canFactionDetectUnit } from '../engine/combat';
import {
  areFactionsAtWar,
  declareNpcFactionWar,
  getDnaTemperament,
  getRelation,
  sendNpcDiplomaticProposal,
} from '../engine/diplomacyAndTrade';
import { TRADABLE_GOODS, TradableGoodKey, executeSpotTrade } from '../engine/marketSim';
import {
  getBuildingUpgradeCost,
  isSpecializableBuilding,
  researchTechNode,
  upgradeBuildingLevel,
} from '../engine/researchSystem';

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
  lastMarketTradeAt: number;
  lastProposalAt: number;
  lastRoadAt: number;
  lastUpgradeAt: number;
  roadCursor: number;
}

const aiMemoryMap = new WeakMap<GameWorldState, Map<string, AiFactionMemory>>();

export type SavedAiMemory = Omit<AiFactionMemory, 'archetype'>;

export function snapshotAiMemory(state: GameWorldState): Record<string, SavedAiMemory> {
  const memories = aiMemoryMap.get(state);
  return Object.fromEntries(Array.from(memories ?? [], ([id, { archetype, ...memory }]) => [id, memory]));
}

export function restoreAiMemory(state: GameWorldState, memories: Record<string, SavedAiMemory>): void {
  const restored = new Map<string, AiFactionMemory>();
  for (const faction of state.factions) {
    if (Object.hasOwn(memories, faction.id)) {
      restored.set(faction.id, {
        ...memories[faction.id],
        archetype: classifyFactionArchetype(faction.profile),
      });
    }
  }
  aiMemoryMap.set(state, restored);
}

const NPC_TARGET_RESERVE: Record<TradableGoodKey, number> = {
  food: 165,
  timber: 165,
  stone: 140,
  ore: 120,
  aether: 90,
  materials: 85,
  alloys: 70,
  consumerGoods: 75,
};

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

  counts[profile.dominantBase] += 4;
  counts[profile.secondaryBase] += 2;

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
      summary: 'Vroege kazerne, waakzame grensdruk en snelle oorlogsvoering zodra relaties verzuren.',
      chr4Drivers,
    };
  }
  if (fortressScore >= raiderScore && fortressScore >= boomerScore) {
    return {
      id: 'fortress',
      label: 'Vestingbouwer',
      summary: 'Versterkte stadswijken, wachttorens rond grondstoffen en zware gilde-industrie.',
      chr4Drivers,
    };
  }
  return {
    id: 'boomer',
    label: 'Handels- & Groei-Metropool',
    summary: 'Snelle uitbouw naar Tijdperk IV–V, actieve wereldmarkthandel en hoge kennisproductie.',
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
    // Stagger initial proposal & trade timers deterministically per faction
    const hash = factionId.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    mem = {
      archetype: classifyFactionArchetype(profile),
      lastWaveTick: 0,
      waveCount: 0,
      lastMarketTradeAt: 22 + (hash % 14),
      lastProposalAt: 52 + (hash % 25),
      lastRoadAt: 8 + (hash % 6),
      lastUpgradeAt: 35 + (hash % 15),
      roadCursor: 0,
    };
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

function findNearestNode(
  state: GameWorldState,
  kind: ResourceKind,
  x: number,
  y: number,
  maxDistPx = Infinity
): ResourceNode | null {
  let best: ResourceNode | null = null;
  let bestDist = maxDistPx;
  for (const r of state.map.resources) {
    if (r.amount <= 0 || r.kind !== kind) continue;
    const d = Math.hypot(r.x - x, r.y - y);
    if (d < bestDist) {
      bestDist = d;
      best = r;
    }
  }
  if (best || maxDistPx < Infinity) return best;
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

function pickResourceKindForWorker(
  state: GameWorldState,
  factionId: string,
  archetype: AiArchetypeId,
  workers: UnitEntity[],
  age: AgeTier
): ResourceKind {
  const rt = state.factionRuntime[factionId];
  const desired: Record<ResourceKind, number> =
    archetype === 'boomer'
      ? { food: 0.22, timber: 0.22, stone: 0.2, ore: 0.18, aether: 0.18 }
      : archetype === 'fortress'
      ? { food: 0.18, timber: 0.18, stone: 0.26, ore: 0.22, aether: 0.16 }
      : { food: 0.24, timber: 0.22, stone: 0.18, ore: 0.22, aether: 0.14 };

  if (age >= 3) {
    desired.aether += 0.08;
    desired.ore += 0.04;
    desired.timber -= 0.06;
    desired.food -= 0.06;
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
    const stockPenalty = rt.resources[kind] / 500;
    const score = workerDeficit * 2.2 - stockPenalty;
    if (score > bestNeed) {
      bestNeed = score;
      bestKind = kind;
    }
  }
  return bestKind;
}

function findTowerAnchor(
  state: GameWorldState,
  nexus: BuildingEntity,
  existingTowers: BuildingEntity[]
): { x: number; y: number } {
  const nearbyRes = state.map.resources
    .filter((r) => r.amount > 0 && Math.hypot(r.x - nexus.x, r.y - nexus.y) <= TILE_SIZE * 14)
    .sort((a, b) => Math.hypot(a.x - nexus.x, a.y - nexus.y) - Math.hypot(b.x - nexus.x, b.y - nexus.y));

  for (const res of nearbyRes) {
    const alreadyGuarded = existingTowers.some(
      (t) => Math.hypot(t.x - res.x, t.y - res.y) <= TILE_SIZE * 5.5
    );
    if (!alreadyGuarded) {
      return {
        x: (res.x + nexus.x) * 0.5 + (res.x - nexus.x) * 0.35,
        y: (res.y + nexus.y) * 0.5 + (res.y - nexus.y) * 0.35,
      };
    }
  }
  return { x: nexus.x, y: nexus.y };
}

/**
 * Finds the best city-planning anchor for each specialized building class so NPC cities
 * form coherent Anno-style districts (extractors near resources, houses near Market/School).
 */
function pickCityAnchorForBuilding(
  state: GameWorldState,
  buildingClass: BuildingClass,
  nexus: BuildingEntity,
  myBuildings: BuildingEntity[],
  toCenter: number
): { x: number; y: number; angle: number; minR: number; maxR: number } {
  const market = myBuildings.find((b) => b.buildingClass === 'market');
  const school = myBuildings.find((b) => b.buildingClass === 'school');

  if (buildingClass === 'house') {
    const civicAnchor = market ?? school ?? nexus;
    return {
      x: civicAnchor.x,
      y: civicAnchor.y,
      angle: toCenter + Math.PI * 0.72,
      minR: 3.5,
      maxR: 8.5,
    };
  }
  if (buildingClass === 'farm') {
    const foodNode = findNearestNode(state, 'food', nexus.x, nexus.y, TILE_SIZE * 14);
    if (foodNode) return { x: foodNode.x, y: foodNode.y, angle: toCenter + Math.PI, minR: 2.5, maxR: 7 };
    return { x: nexus.x, y: nexus.y, angle: toCenter + Math.PI * 0.85, minR: 4.5, maxR: 11 };
  }
  if (buildingClass === 'lumberCamp') {
    const timberNode = findNearestNode(state, 'timber', nexus.x, nexus.y, TILE_SIZE * 14);
    if (timberNode) return { x: timberNode.x, y: timberNode.y, angle: toCenter - Math.PI * 0.6, minR: 2.5, maxR: 7 };
    return { x: nexus.x, y: nexus.y, angle: toCenter - Math.PI * 0.65, minR: 4.5, maxR: 11 };
  }
  if (buildingClass === 'quarryMine') {
    const oreOrStone =
      findNearestNode(state, 'ore', nexus.x, nexus.y, TILE_SIZE * 15) ??
      findNearestNode(state, 'stone', nexus.x, nexus.y, TILE_SIZE * 15);
    if (oreOrStone) return { x: oreOrStone.x, y: oreOrStone.y, angle: toCenter + Math.PI * 0.45, minR: 2.5, maxR: 7.5 };
    return { x: nexus.x, y: nexus.y, angle: toCenter + Math.PI * 0.4, minR: 4.5, maxR: 11 };
  }
  if (buildingClass === 'market') {
    return { x: nexus.x, y: nexus.y, angle: toCenter + Math.PI * 0.6, minR: 4.5, maxR: 9.5 };
  }
  if (buildingClass === 'school') {
    const anchor = market ?? nexus;
    return { x: anchor.x, y: anchor.y, angle: toCenter - Math.PI * 0.45, minR: 4, maxR: 9 };
  }
  // Industrial processing (workshop, artisan, foundry)
  return { x: nexus.x, y: nexus.y, angle: toCenter - Math.PI * 0.35, minR: 4.5, maxR: 12 };
}

/**
 * Lays short connecting road tiles between the NPC Nexus and its key civic/industrial buildings
 * so buildings earn the +15% road logistics bonus and towns visibly connect.
 */
function tryBuildConnectingRoads(
  state: GameWorldState,
  factionId: string,
  nexus: BuildingEntity,
  myBuildings: BuildingEntity[],
  mem: AiFactionMemory
): void {
  const rt = state.factionRuntime[factionId];
  if (!rt || rt.resources.stone < 14) return;
  if (state.elapsedSeconds - mem.lastRoadAt < 6.5) return;

  const targets = myBuildings.filter(
    (b) =>
      b.id !== nexus.id &&
      b.isConstructed &&
      (b.buildingClass === 'market' ||
        b.buildingClass === 'school' ||
        b.buildingClass === 'workshop' ||
        b.buildingClass === 'foundry' ||
        b.buildingClass === 'artisan' ||
        b.buildingClass === 'house')
  );
  if (targets.length === 0) return;

  const dest = targets[mem.roadCursor % targets.length];
  mem.roadCursor++;

  let tx = nexus.tileX;
  let ty = nexus.tileY;
  const endTx = dest.tileX;
  const endTy = dest.tileY;
  const maxSteps = Math.min(18, Math.abs(endTx - tx) + Math.abs(endTy - ty));
  let laid = 0;

  for (let step = 0; step < maxSteps && laid < 2; step++) {
    if (tx !== endTx) {
      tx += tx < endTx ? 1 : -1;
    } else if (ty !== endTy) {
      ty += ty < endTy ? 1 : -1;
    } else {
      break;
    }
    if (tx <= 1 || ty <= 1 || tx >= state.mapWidth - 2 || ty >= state.mapHeight - 2) break;
    const idx = ty * state.mapWidth + tx;
    if (state.map.roads[idx] > 0 || state.map.blocked[idx] !== 0) continue;

    const pt = tileToWorldCenter(tx, ty, TILE_SIZE);
    if (placeRoadTile(state, factionId, pt.x, pt.y)) {
      laid++;
    }
  }

  if (laid > 0) {
    mem.lastRoadAt = state.elapsedSeconds;
  }
}

/**
 * NPCs actively trade surpluses and shortages on the World Market (`marketSim.ts`),
 * making global prices, scarcity multipliers, and price trends react dynamically.
 */
function stepNpcWorldMarketTrading(
  state: GameWorldState,
  factionId: string,
  profile: FactionProfile,
  mem: AiFactionMemory
): void {
  const rt = state.factionRuntime[factionId];
  if (!rt) return;

  const temp = getDnaTemperament(profile);
  const tradeInterval = temp.lovesTrade ? 11 : mem.archetype.id === 'boomer' ? 13 : 17;
  if (state.elapsedSeconds - mem.lastMarketTradeAt < tradeInterval) return;

  const hasMarket = state.buildings.some(
    (b) => b.factionId === factionId && b.buildingClass === 'market' && b.isConstructed && b.hp > 0
  );
  if (!hasMarket) return;

  const ageScale = 0.8 + rt.age * 0.22;
  const nextAge = getNextAgeUpgradeInfo(profile, rt.age);

  // 1. Check if NPC has a critical deficit (especially for Age upgrade or core chain) -> BUY
  if (rt.resources.gold >= 95) {
    let bestBuyGood: TradableGoodKey | null = null;
    let bestUrgency = 0;

    for (const good of TRADABLE_GOODS) {
      const stock = rt.resources[good];
      const baseTarget = NPC_TARGET_RESERVE[good] * ageScale;
      const ageNeed = nextAge?.cost[good] ?? 0;
      const desired = Math.max(baseTarget * 0.55, ageNeed * 0.95);
      if (stock >= desired) continue;

      // Don't buy processed goods in Era I if we haven't reached their Era yet (except materials)
      if (rt.age === 1 && (good === 'alloys' || good === 'consumerGoods')) continue;
      if (rt.age === 2 && good === 'alloys') continue;

      const priceRatio = state.market.goods[good]?.scarcityMultiplier ?? 1;
      const urgency = ((desired - stock) / Math.max(25, desired)) / Math.max(0.65, priceRatio * 0.75);
      if (urgency > bestUrgency) {
        bestUrgency = urgency;
        bestBuyGood = good;
      }
    }

    if (bestBuyGood && bestUrgency >= 0.45) {
      const batch = rt.resources.gold >= 260 ? 50 : 25;
      const res = executeSpotTrade(state, factionId, bestBuyGood, 'buy', batch);
      if (res.ok) {
        mem.lastMarketTradeAt = state.elapsedSeconds;
        return;
      }
    }
  }

  // 2. Check if NPC has a strong surplus (or lucrative high price) -> SELL
  let bestSellGood: TradableGoodKey | null = null;
  let bestSellScore = 0;

  for (const good of TRADABLE_GOODS) {
    const stock = rt.resources[good];
    const baseTarget = NPC_TARGET_RESERVE[good] * ageScale;
    const ageNeed = nextAge?.cost[good] ?? 0;
    const keepFloor = Math.max(baseTarget * 1.1, ageNeed * 1.05);
    const priceMult = state.market.goods[good]?.scarcityMultiplier ?? 1;

    const surplusRatio = (stock - keepFloor) / Math.max(40, baseTarget);
    const highPriceOpportunity = priceMult >= 1.25 && stock > keepFloor * 0.85;
    if (surplusRatio > 0.35 || highPriceOpportunity) {
      const score = Math.max(0.2, surplusRatio) * priceMult;
      if (score > bestSellScore && stock >= 60) {
        bestSellScore = score;
        bestSellGood = good;
      }
    }
  }

  if (bestSellGood) {
    const stock = rt.resources[bestSellGood];
    const batch = stock >= 260 ? 50 : 25;
    const res = executeSpotTrade(state, factionId, bestSellGood, 'sell', batch);
    if (res.ok) {
      mem.lastMarketTradeAt = state.elapsedSeconds;
    }
  }
}

/**
 * Periodically sends DNA-flavored diplomatic proposals to the player
 * (Trade Treaty from O/S, Science Treaty from A, Border Warning from K/X/V),
 * and evaluates war declarations strictly by archetype thresholds (Raider < -35).
 */
function stepNpcDiplomacyAndWarDecisions(
  state: GameWorldState,
  factionId: string,
  profile: FactionProfile,
  mem: AiFactionMemory
): void {
  const playerId = state.playerFactionId;
  const rt = state.factionRuntime[factionId];
  if (!rt) return;

  const temp = getDnaTemperament(profile);
  const playerRel = getRelation(state, factionId, playerId);

  // 1. Diplomatic proposals to the player (spaced cleanly so they feel deliberate)
  if (
    playerRel &&
    !playerRel.atWar &&
    state.elapsedSeconds - mem.lastProposalAt >= 95 &&
    state.elapsedSeconds >= 55
  ) {
    const hasMarket = state.buildings.some(
      (b) => b.factionId === factionId && b.buildingClass === 'market' && b.isConstructed && b.hp > 0
    );

    if (
      (temp.lovesTrade || temp.primaryBase === 'O' || temp.primaryBase === 'S') &&
      hasMarket &&
      !playerRel.treaties.trade &&
      !playerRel.treaties.embargo &&
      playerRel.score >= 6
    ) {
      if (sendNpcDiplomaticProposal(state, factionId, 'trade_treaty')) {
        mem.lastProposalAt = state.elapsedSeconds;
      }
    } else if (
      (temp.valuesKnowledge || temp.primaryBase === 'A') &&
      rt.age >= 2 &&
      !playerRel.treaties.science &&
      playerRel.score >= 34
    ) {
      if (sendNpcDiplomaticProposal(state, factionId, 'science_treaty')) {
        mem.lastProposalAt = state.elapsedSeconds;
      }
    } else if (
      (temp.respectsStrength || temp.hatesBorderPollution || temp.primaryBase === 'K' || temp.primaryBase === 'X') &&
      !playerRel.treaties.alliance &&
      !playerRel.treaties.nonAggression &&
      state.elapsedSeconds >= playerRel.truceUntil &&
      playerRel.score <= 8 &&
      playerRel.score > -35
    ) {
      if (sendNpcDiplomaticProposal(state, factionId, 'border_warning')) {
        mem.lastProposalAt = state.elapsedSeconds;
      }
    }
  }

  // 2. War declarations: Raider ONLY declares war when relation drops strictly below -35;
  // other archetypes remain peaceful unless relation plunges <= -58.
  const warThreshold = mem.archetype.id === 'raider' ? -35 : -58;
  for (const other of state.factions) {
    if (other.id === factionId || !hasVitalBuildings(state, other.id)) continue;
    const rel = getRelation(state, factionId, other.id);
    if (!rel || rel.atWar) continue;
    if (rel.treaties.alliance || rel.treaties.nonAggression) continue;
    if (state.elapsedSeconds < rel.truceUntil || state.elapsedSeconds < 65) continue;

    const shouldDeclare =
      mem.archetype.id === 'raider' ? rel.score < warThreshold : rel.score <= warThreshold;
    if (shouldDeclare) {
      const reason =
        mem.archetype.id === 'raider'
          ? `Relatie zakte onder -35 (${rel.score}): hun Raider-doctrine opende de aanval!`
          : `Langdurig wantrouwen (${rel.score}) escaleerde tot een open oorlog.`;
      declareNpcFactionWar(state, factionId, other.id, reason);
    }
  }
}

function chooseEnemyTargetBuilding(
  state: GameWorldState,
  factionId: string,
  fromX: number,
  fromY: number
): BuildingEntity | null {
  let best: BuildingEntity | null = null;
  let bestScore = Infinity;
  for (const b of state.buildings) {
    if (b.factionId === factionId || b.hp <= 0) continue;
    // STRICT WAR-ONLY RULE: Never target any faction unless formally at War
    if (!areFactionsAtWar(state, factionId, b.factionId)) continue;
    const dist = Math.hypot(b.x - fromX, b.y - fromY);
    const priorityBias =
      b.buildingClass === 'nexus'
        ? -220
        : b.buildingClass === 'fort' || b.buildingClass === 'barracks'
        ? -120
        : 0;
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

    const nexus =
      myBuildings.find((b) => b.buildingClass === 'nexus' && b.isConstructed) ?? vitalBuildings[0];
    const myUnits = state.units.filter((u) => u.factionId === faction.id && u.hp > 0);
    const workers = myUnits.filter((u) => u.unitClass === 'worker');
    const combatUnits = myUnits.filter((u) => u.unitClass !== 'worker');
    const toCenter = Math.atan2(state.map.pixelHeight / 2 - nexus.y, state.map.pixelWidth / 2 - nexus.x);

    const hasActiveWar = state.factions.some(
      (other) => other.id !== faction.id && hasVitalBuildings(state, other.id) && areFactionsAtWar(state, faction.id, other.id)
    );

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

    // 2. Check base defense threat (STRICTLY warring factions only)
    let intruder: UnitEntity | null = null;
    let bestThreatDist = TILE_SIZE * 13;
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
      const defenders = combatUnits.filter(
        (u) => u.order === 'idle' || Math.hypot(u.x - nexus.x, u.y - nexus.y) < TILE_SIZE * 15
      );
      if (defenders.length > 0) dispatchCombatGroup(defenders, 'unit', intruder.id);
    }

    // 3. NPC World Market Trading & Diplomatic Proposals / War Decisions
    stepNpcWorldMarketTrading(state, faction.id, faction.profile, mem);
    stepNpcDiplomacyAndWarDecisions(state, faction.id, faction.profile, mem);

    // 4. Proactive Housing Districts near Market/School (for tax, happiness & pop growth)
    const countOf = (cls: BuildingClass) => myBuildings.filter((b) => b.buildingClass === cls).length;
    const houseCount = countOf('house');
    const targetHouses = Math.min(10, 2 + age * 2);
    const unfinishedHouse = unfinished.some((b) => b.buildingClass === 'house');
    const needsHouse =
      (runtime.popUsed >= runtime.popCap - 2 && runtime.popCap < 180) ||
      (houseCount < targetHouses && countOf('farm') >= 1 && runtime.resources.timber >= 90);

    if (needsHouse && !unfinishedHouse && canAfford(runtime.resources, ageMod.buildings.house.cost)) {
      const anchor = pickCityAnchorForBuilding(state, 'house', nexus, myBuildings, toCenter);
      const pos = findPlacementNear(
        state,
        faction.id,
        'house',
        anchor.x,
        anchor.y,
        anchor.angle,
        anchor.minR,
        anchor.maxR
      );
      if (pos) placeBuildingBlueprint(state, faction.id, 'house', pos.x, pos.y);
    }

    // 5. Era I -> V Progression
    const nextAge = getNextAgeUpgradeInfo(faction.profile, age);
    const barracksList = myBuildings.filter((b) => b.buildingClass === 'barracks');
    const constructedBarracks = barracksList.filter((b) => b.isConstructed);
    const towerList = myBuildings.filter((b) => b.buildingClass === 'tower');
    const fortList = myBuildings.filter((b) => b.buildingClass === 'fort');
    const constructedForts = fortList.filter((b) => b.isConstructed);

    const coreCityReadyForNextAge =
      (age === 1 && countOf('farm') >= 1 && countOf('workshop') >= 1 && countOf('market') >= 1) ||
      (age === 2 && countOf('school') >= 1 && countOf('artisan') >= 1) ||
      (age === 3 && countOf('foundry') >= 1) ||
      (age === 4 && countOf('foundry') >= 1 && countOf('school') >= 1);

    const wantsSaveForAge =
      nextAge !== null && !runtime.ageUpgrade && coreCityReadyForNextAge && !hasActiveWar;

    if (nextAge && !runtime.ageUpgrade && canAfford(runtime.resources, nextAge.cost)) {
      if (coreCityReadyForNextAge || state.elapsedSeconds > 120 * age) {
        startAgeUpgrade(state, faction.id);
      }
    }

    // 6. Full Anno-Style Citybuilder Plan (Eras I through V) + Short Connecting Roads
    const savingHard =
      wantsSaveForAge &&
      !intruder &&
      nextAge !== null &&
      runtime.resources.gold >= (nextAge.cost.gold ?? 0) * 0.55;

    if (!savingHard && unfinished.length < 2) {
      const economyPlan: Array<{ cls: BuildingClass; target: number; minAge: AgeTier }> = [
        { cls: 'farm', target: age >= 4 ? 3 : age >= 2 ? 2 : 1, minAge: 1 },
        { cls: 'lumberCamp', target: age >= 3 ? 2 : 1, minAge: 1 },
        { cls: 'quarryMine', target: age >= 3 ? 2 : 1, minAge: 1 },
        { cls: 'workshop', target: age >= 3 ? 2 : 1, minAge: 1 },
        { cls: 'market', target: arch === 'boomer' && age >= 4 ? 2 : 1, minAge: 1 },
        { cls: 'school', target: age >= 4 ? 2 : 1, minAge: 2 },
        { cls: 'artisan', target: age >= 4 ? 2 : 1, minAge: 2 },
        { cls: 'foundry', target: age >= 4 ? 2 : 1, minAge: 3 },
      ];

      for (const item of economyPlan) {
        if (age < item.minAge) continue;
        if (countOf(item.cls) < item.target && canAfford(runtime.resources, ageMod.buildings[item.cls].cost)) {
          const anchor = pickCityAnchorForBuilding(state, item.cls, nexus, myBuildings, toCenter);
          const pos = findPlacementNear(
            state,
            faction.id,
            item.cls,
            anchor.x,
            anchor.y,
            anchor.angle,
            anchor.minR,
            anchor.maxR
          );
          if (pos) {
            placeBuildingBlueprint(state, faction.id, item.cls, pos.x, pos.y);
            break;
          }
        }
      }

      // Defensive towers & military infrastructure scaled by archetype + war posture
      const desiredTowers =
        arch === 'fortress'
          ? age === 1
            ? 0
            : Math.min(5, age + 1)
          : hasActiveWar && age >= 2
          ? 2
          : age >= 3
          ? 1
          : 0;
      if (age >= 2 && towerList.length < desiredTowers && canAfford(runtime.resources, ageMod.buildings.tower.cost)) {
        const anchor = arch === 'fortress' ? findTowerAnchor(state, nexus, towerList) : { x: nexus.x, y: nexus.y };
        const pos = findPlacementNear(state, faction.id, 'tower', anchor.x, anchor.y, toCenter, 3, 9);
        if (pos) placeBuildingBlueprint(state, faction.id, 'tower', pos.x, pos.y);
      }

      const desiredBarracks =
        arch === 'raider' ? (age >= 2 ? 2 : 1) : hasActiveWar ? 2 : age >= 2 ? 1 : 0;
      if (barracksList.length < desiredBarracks && canAfford(runtime.resources, ageMod.buildings.barracks.cost)) {
        const pos = findPlacementNear(state, faction.id, 'barracks', nexus.x, nexus.y, toCenter, 4.5, 11);
        if (pos) placeBuildingBlueprint(state, faction.id, 'barracks', pos.x, pos.y);
      }

      if (age >= 3 && fortList.length < 1 && canAfford(runtime.resources, ageMod.buildings.fort.cost)) {
        const pos = findPlacementNear(state, faction.id, 'fort', nexus.x, nexus.y, toCenter, 5, 12);
        if (pos) placeBuildingBlueprint(state, faction.id, 'fort', pos.x, pos.y);
      }
    }

    // Short connecting roads between Nexus and Civic/Industrial districts
    tryBuildConnectingRoads(state, faction.id, nexus, myBuildings, mem);

    // 7. Building Tier Upgrades (Level 1 -> 2 -> 3) & DNA Tech-Tree Research
    if (!savingHard && state.elapsedSeconds - mem.lastUpgradeAt >= 28) {
      // Upgrade one key civic/industrial building if affordable
      const upgradable = myBuildings.find((b) => {
        if (!b.isConstructed || !isSpecializableBuilding(b.buildingClass)) return false;
        if (b.buildingLevel >= 3 || (b.buildingLevel === 2 && age < 4)) return false;
        const cost = getBuildingUpgradeCost(b.buildingClass, b.buildingLevel);
        return cost !== null && canAfford(runtime.resources, cost);
      });
      if (upgradable) {
        if (upgradeBuildingLevel(state, upgradable.id)) {
          mem.lastUpgradeAt = state.elapsedSeconds;
        }
      }

      // Research one available DNA tech node when spare knowledge is available (keep buffer for Age upgrade)
      const ageKnowledgeReserve = nextAge?.cost.knowledge ? nextAge.cost.knowledge * 0.75 : 0;
      const availableNode = runtime.techTree.nodes.find(
        (n) =>
          n.era <= age &&
          !runtime.researchedTechs[n.id] &&
          runtime.resources.knowledge >= n.knowledgeCost + ageKnowledgeReserve
      );
      if (availableNode) {
        const branch = arch === 'boomer' ? 'B' : 'A';
        researchTechNode(state, faction.id, availableNode.id, branch);
      }
    }

    // 8. Worker & Military Production
    const targetWorkers =
      arch === 'boomer' ? Math.min(14, 8 + age) : arch === 'fortress' ? Math.min(11, 6 + age) : Math.min(10, 6 + age);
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

    if (!savingHard || intruder || hasActiveWar) {
      const peacetimeCap = arch === 'raider' ? 6 + age * 2 : arch === 'fortress' ? 5 + age * 2 : 4 + age * 2;
      const wartimeCap = arch === 'raider' ? 14 + age * 4 : arch === 'fortress' ? 12 + age * 4 : 15 + age * 4;
      const armyCap = hasActiveWar ? wartimeCap : peacetimeCap;

      if (combatUnits.length < armyCap) {
        for (const fort of constructedForts) {
          if (fort.trainQueue.length < 1 && (hasActiveWar || combatUnits.filter((u) => u.unitClass === 'apex').length < 2)) {
            enqueueUnitProduction(state, fort.id, 'apex');
          }
        }
        for (const bks of constructedBarracks) {
          if (bks.trainQueue.length >= 2) continue;
          const pick = pickUnitClassForArchetype(arch, combatUnits.length + bks.trainQueue.length);
          enqueueUnitProduction(state, bks.id, pick);
        }
      }
    }

    // 9. Opportunistic engagement & Coordinated Attack Waves — STRICTLY WAR ONLY
    if (!hasActiveWar) continue;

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
        shouldLaunchWave =
          (age >= 3 && constructedForts.length > 0 && (apexCount >= 2 || idleArmy.length >= 7)) ||
          idleArmy.length >= 10;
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
