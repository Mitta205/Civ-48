import { AgeTier, BuildingClass, ResourcePool } from '../dna/genomeTypes';
import { GameMap } from './mapGen';
import type { FactionRuntime, GameWorldState } from './gameState';

export type TradableGoodKey =
  | 'food'
  | 'timber'
  | 'stone'
  | 'ore'
  | 'aether'
  | 'materials'
  | 'alloys'
  | 'consumerGoods';

export const TRADABLE_GOODS: readonly TradableGoodKey[] = [
  'food',
  'timber',
  'stone',
  'ore',
  'aether',
  'materials',
  'alloys',
  'consumerGoods',
] as const;

export const RAW_TRADABLE_GOODS: readonly ('food' | 'timber' | 'stone' | 'ore' | 'aether')[] = [
  'food',
  'timber',
  'stone',
  'ore',
  'aether',
] as const;

export type PriceTrend = 'rising' | 'stable' | 'falling';
export type ScarcityLevel = 'abundant' | 'balanced' | 'scarce' | 'critical';

export interface MarketGoodState {
  key: TradableGoodKey;
  basePrice: number;
  price: number;
  prevPrice: number;
  trend: PriceTrend;
  scarcityMultiplier: number; // clamp(demand / supply, 0.45, 2.80)
  scarcityLevel: ScarcityLevel;
  demandScore: number;
  supplyScore: number;
  tradePressure: number;
  history: number[]; // last 30 samples for sparklines
}

export interface WorldMarketState {
  sampleTimer: number;
  lastUpdatedAt: number;
  initialMapTotals: Record<'food' | 'timber' | 'stone' | 'ore' | 'aether', number>;
  goods: Record<TradableGoodKey, MarketGoodState>;
}

export interface FactionEconomyFlow {
  netPerMin: Record<TradableGoodKey, number>;
  productionPerMin: Record<TradableGoodKey, number>;
  consumptionPerMin: Record<TradableGoodKey, number>;
  taxGoldPerMin: number;
  marketGoldPerMin: number;
  upkeepGoldPerMin: number;
  netGoldPerMin: number;
}

export interface FactionFlowAccumulator {
  elapsed: number;
  produced: Record<TradableGoodKey, number>;
  consumed: Record<TradableGoodKey, number>;
  hasSamples: boolean;
}

export interface MarketTradeAccess {
  hasMarket: boolean;
  marketCount: number;
  highestMarketLevel: 0 | 1 | 2 | 3;
  oMultiplier: number;
  spreadPct: number; // e.g. 0.08 = ±8% spread
}

export interface SpotTradeResult {
  ok: boolean;
  reason?: string;
  good: TradableGoodKey;
  side: 'buy' | 'sell';
  amount: number;
  goldDelta: number;
  unitPrice: number;
  newMarketPrice: number;
}

export const MARKET_SAMPLE_INTERVAL_SEC = 2.0;
export const MARKET_HISTORY_LIMIT = 30;

export const BASE_GOOD_PRICES: Record<TradableGoodKey, number> = {
  food: 0.85,
  timber: 0.95,
  stone: 1.2,
  ore: 1.65,
  aether: 2.6,
  materials: 2.1,
  alloys: 3.5,
  consumerGoods: 2.45,
};

// Era-driven world demand profile:
// Era I-II: food, timber, stone dominate
// Era III: materials & consumerGoods rise strongly
// Era IV-V: ore, alloys & aether surge strongly
const ERA_DEMAND_WEIGHTS: Record<AgeTier, Record<TradableGoodKey, number>> = {
  1: {
    food: 1.26,
    timber: 1.28,
    stone: 1.18,
    ore: 0.74,
    aether: 0.66,
    materials: 0.82,
    alloys: 0.62,
    consumerGoods: 0.78,
  },
  2: {
    food: 1.2,
    timber: 1.18,
    stone: 1.22,
    ore: 0.92,
    aether: 0.8,
    materials: 1.08,
    alloys: 0.76,
    consumerGoods: 0.98,
  },
  3: {
    food: 1.02,
    timber: 0.98,
    stone: 1.04,
    ore: 1.14,
    aether: 1.08,
    materials: 1.42,
    alloys: 1.18,
    consumerGoods: 1.46,
  },
  4: {
    food: 0.95,
    timber: 0.9,
    stone: 0.94,
    ore: 1.56,
    aether: 1.54,
    materials: 1.26,
    alloys: 1.68,
    consumerGoods: 1.34,
  },
  5: {
    food: 0.92,
    timber: 0.86,
    stone: 0.88,
    ore: 1.64,
    aether: 1.9,
    materials: 1.24,
    alloys: 1.84,
    consumerGoods: 1.38,
  },
};

const TARGET_RESERVE_BASE: Record<TradableGoodKey, number> = {
  food: 170,
  timber: 170,
  stone: 140,
  ore: 115,
  aether: 85,
  materials: 75,
  alloys: 55,
  consumerGoods: 65,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function roundPrice(v: number): number {
  return Math.max(0.25, Number(v.toFixed(2)));
}

export function createZeroGoodRecord(): Record<TradableGoodKey, number> {
  return {
    food: 0,
    timber: 0,
    stone: 0,
    ore: 0,
    aether: 0,
    materials: 0,
    alloys: 0,
    consumerGoods: 0,
  };
}

export function createDefaultEconomyFlow(): FactionEconomyFlow {
  return {
    netPerMin: createZeroGoodRecord(),
    productionPerMin: createZeroGoodRecord(),
    consumptionPerMin: createZeroGoodRecord(),
    taxGoldPerMin: 0,
    marketGoldPerMin: 0,
    upkeepGoldPerMin: 0,
    netGoldPerMin: 0,
  };
}

export function createDefaultFlowAccumulator(): FactionFlowAccumulator {
  return {
    elapsed: 0,
    produced: createZeroGoodRecord(),
    consumed: createZeroGoodRecord(),
    hasSamples: false,
  };
}

export function recordProductionFlow(
  runtime: FactionRuntime,
  good: TradableGoodKey,
  amount: number
): void {
  if (amount <= 0) return;
  runtime.flowAccumulator.produced[good] += amount;
}

export function recordConsumptionFlow(
  runtime: FactionRuntime,
  good: TradableGoodKey,
  amount: number
): void {
  if (amount <= 0) return;
  runtime.flowAccumulator.consumed[good] += amount;
}

/**
 * Base structural gold/min upkeep for advanced Era III-V factories, garrisons, and forts.
 * Early Era I-II economies stay upkeep-free so settlement bootstrapping stays smooth.
 */
export function getBuildingBaseUpkeepPerMin(
  buildingClass: BuildingClass,
  buildingLevel: 1 | 2 | 3,
  age: AgeTier
): number {
  const eraScale = age >= 5 ? 1.3 : age === 4 ? 1.15 : 1.0;
  const levelExtra = Math.max(0, buildingLevel - 1);

  if (buildingClass === 'fort') {
    return Number((24 * eraScale).toFixed(1));
  }
  if (buildingClass === 'foundry') {
    return Number(((16 + levelExtra * 6) * eraScale).toFixed(1));
  }
  if (buildingClass === 'workshop') {
    if (age < 3 && buildingLevel === 1) return 0;
    return Number(((7 + levelExtra * 4) * eraScale).toFixed(1));
  }
  if (buildingClass === 'artisan') {
    if (age < 3 && buildingLevel === 1) return 0;
    return Number(((8 + levelExtra * 4) * eraScale).toFixed(1));
  }
  if (buildingClass === 'tower' && age >= 4) {
    return Number((6 * eraScale).toFixed(1));
  }
  return 0;
}

export function classifyScarcity(scarcityMultiplier: number): ScarcityLevel {
  if (scarcityMultiplier >= 1.75) return 'critical';
  if (scarcityMultiplier >= 1.25) return 'scarce';
  if (scarcityMultiplier <= 0.78) return 'abundant';
  return 'balanced';
}

function sumMapResources(
  map: GameMap
): Record<'food' | 'timber' | 'stone' | 'ore' | 'aether', number> {
  const totals: Record<'food' | 'timber' | 'stone' | 'ore' | 'aether', number> = {
    food: 0,
    timber: 0,
    stone: 0,
    ore: 0,
    aether: 0,
  };
  for (let i = 0; i < map.resources.length; i++) {
    const r = map.resources[i];
    if (r.amount > 0) {
      totals[r.kind] += r.amount;
    }
  }
  return totals;
}

export function createInitialMarketState(map: GameMap): WorldMarketState {
  const initialMapTotals = sumMapResources(map);
  const goods = {} as Record<TradableGoodKey, MarketGoodState>;

  TRADABLE_GOODS.forEach((key, idx) => {
    const basePrice = BASE_GOOD_PRICES[key];
    const eraDemand = ERA_DEMAND_WEIGHTS[1][key];
    const initMult = clamp(eraDemand / 1.0, 0.45, 2.8);
    const openingPrice = roundPrice(basePrice * initMult);

    // Seed 6 gentle baseline points so sparklines have a crisp curve on frame 1
    const history: number[] = [];
    for (let s = 5; s >= 1; s--) {
      const ripple = 1 + Math.sin(idx * 1.9 + s * 0.85) * 0.018;
      history.push(roundPrice(openingPrice * ripple));
    }
    history.push(openingPrice);

    goods[key] = {
      key,
      basePrice,
      price: openingPrice,
      prevPrice: openingPrice,
      trend: 'stable',
      scarcityMultiplier: Number(initMult.toFixed(2)),
      scarcityLevel: classifyScarcity(initMult),
      demandScore: Number(eraDemand.toFixed(2)),
      supplyScore: 1.0,
      tradePressure: 0,
      history,
    };
  });

  return {
    sampleTimer: 0,
    lastUpdatedAt: 0,
    initialMapTotals,
    goods,
  };
}

export function cloneMarketState(market: WorldMarketState): WorldMarketState {
  const goods = {} as Record<TradableGoodKey, MarketGoodState>;
  for (const key of TRADABLE_GOODS) {
    const g = market.goods[key];
    goods[key] = {
      ...g,
      history: [...g.history],
    };
  }
  return {
    sampleTimer: market.sampleTimer,
    lastUpdatedAt: market.lastUpdatedAt,
    initialMapTotals: { ...market.initialMapTotals },
    goods,
  };
}

export function getFactionMarketAccess(
  state: GameWorldState,
  factionId: string
): MarketTradeAccess {
  const faction = state.factions.find((f) => f.id === factionId);
  const runtime = state.factionRuntime[factionId];
  let marketCount = 0;
  let highestMarketLevel: 0 | 1 | 2 | 3 = 0;

  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i];
    if (
      b.factionId === factionId &&
      b.buildingClass === 'market' &&
      b.isConstructed &&
      b.hp > 0
    ) {
      marketCount++;
      if (b.buildingLevel > highestMarketLevel) {
        highestMarketLevel = b.buildingLevel;
      }
    }
  }

  const oMultiplier =
    faction && runtime ? faction.profile.ages[runtime.age].multipliers.O : 1.0;
  const tradeTech = runtime?.techModifiers.trade ?? 1.0;

  // Base spread 13%, tightened by O-DNA, Market tier upgrades, and Trade tech
  const oDiscount = (oMultiplier - 0.85) * 0.075;
  const upgradeDiscount =
    highestMarketLevel === 3 ? 0.055 : highestMarketLevel === 2 ? 0.028 : 0;
  const techDiscount = (tradeTech - 1.0) * 0.06;
  const spreadPct = Number(
    clamp(0.13 - oDiscount - upgradeDiscount - techDiscount, 0.025, 0.16).toFixed(3)
  );

  return {
    hasMarket: marketCount > 0,
    marketCount,
    highestMarketLevel,
    oMultiplier: Number(oMultiplier.toFixed(2)),
    spreadPct,
  };
}

export function getSpotQuotes(
  marketPrice: number,
  spreadPct: number
): { buyUnitPrice: number; sellUnitPrice: number } {
  return {
    buyUnitPrice: roundPrice(marketPrice * (1 + spreadPct)),
    sellUnitPrice: roundPrice(Math.max(0.15, marketPrice * (1 - spreadPct))),
  };
}

export function getSpotTotalGold(
  marketPrice: number,
  spreadPct: number,
  side: 'buy' | 'sell',
  amount: number
): number {
  const { buyUnitPrice, sellUnitPrice } = getSpotQuotes(marketPrice, spreadPct);
  if (side === 'buy') {
    return Math.max(1, Math.ceil(buyUnitPrice * amount));
  }
  return Math.max(1, Math.floor(sellUnitPrice * amount));
}

export function executeSpotTrade(
  state: GameWorldState,
  factionId: string,
  good: TradableGoodKey,
  side: 'buy' | 'sell',
  amount: number
): SpotTradeResult {
  const runtime = state.factionRuntime[factionId];
  const goodState = state.market.goods[good];

  if (!runtime || !goodState || amount <= 0) {
    return {
      ok: false,
      reason: 'Ongeldige transactie',
      good,
      side,
      amount,
      goldDelta: 0,
      unitPrice: goodState?.price ?? 1,
      newMarketPrice: goodState?.price ?? 1,
    };
  }

  const access = getFactionMarketAccess(state, factionId);
  if (!access.hasMarket) {
    return {
      ok: false,
      reason: 'Voltooide Marktplaats vereist',
      good,
      side,
      amount,
      goldDelta: 0,
      unitPrice: goodState.price,
      newMarketPrice: goodState.price,
    };
  }

  const { buyUnitPrice, sellUnitPrice } = getSpotQuotes(goodState.price, access.spreadPct);

  if (side === 'buy') {
    const totalCost = Math.max(1, Math.ceil(buyUnitPrice * amount));
    if (runtime.resources.gold < totalCost) {
      return {
        ok: false,
        reason: 'Onvoldoende goud',
        good,
        side,
        amount,
        goldDelta: 0,
        unitPrice: buyUnitPrice,
        newMarketPrice: goodState.price,
      };
    }

    runtime.resources.gold -= totalCost;
    runtime.resources[good] += amount;
    runtime.tradeVolumeGold += totalCost;

    // Buying nudges market price upward (larger buys have stronger impact)
    const pressureStep = (amount / 100) * 0.085;
    goodState.tradePressure = clamp(goodState.tradePressure + pressureStep, -0.45, 0.65);
    const immediatePrice = roundPrice(
      clamp(
        goodState.price * (1 + (amount / 100) * 0.045),
        goodState.basePrice * 0.4,
        goodState.basePrice * 3.2
      )
    );
    goodState.prevPrice = goodState.price;
    goodState.price = immediatePrice;
    goodState.trend = 'rising';
    if (goodState.history.length > 0) {
      goodState.history[goodState.history.length - 1] = immediatePrice;
    }

    return {
      ok: true,
      good,
      side,
      amount,
      goldDelta: -totalCost,
      unitPrice: buyUnitPrice,
      newMarketPrice: immediatePrice,
    };
  }

  // Sell
  if (runtime.resources[good] < amount) {
    return {
      ok: false,
      reason: 'Onvoldoende voorraad',
      good,
      side,
      amount,
      goldDelta: 0,
      unitPrice: sellUnitPrice,
      newMarketPrice: goodState.price,
    };
  }

  const totalPayout = Math.max(1, Math.floor(sellUnitPrice * amount));
  runtime.resources[good] -= amount;
  runtime.resources.gold += totalPayout;
  runtime.tradeVolumeGold += totalPayout;

  // Selling temporarily depresses market price (large dumps push harder)
  const pressureStep = (amount / 100) * (amount >= 100 ? 0.12 : 0.085);
  goodState.tradePressure = clamp(goodState.tradePressure - pressureStep, -0.45, 0.65);
  const immediatePrice = roundPrice(
    clamp(
      goodState.price * (1 - (amount / 100) * (amount >= 100 ? 0.06 : 0.04)),
      goodState.basePrice * 0.4,
      goodState.basePrice * 3.2
    )
  );
  goodState.prevPrice = goodState.price;
  goodState.price = immediatePrice;
  goodState.trend = 'falling';
  if (goodState.history.length > 0) {
    goodState.history[goodState.history.length - 1] = immediatePrice;
  }

  return {
    ok: true,
    good,
    side,
    amount,
    goldDelta: totalPayout,
    unitPrice: sellUnitPrice,
    newMarketPrice: immediatePrice,
  };
}

/**
 * Updates per-faction rolling per-minute production & consumption telemetry
 * and recalculates world market prices every 2.0 simulation seconds.
 */
export function stepMarketSimulation(state: GameWorldState, dt: number): void {
  // 1. Flush per-faction production/consumption accumulators every 2 seconds
  for (let i = 0; i < state.factions.length; i++) {
    const f = state.factions[i];
    const runtime = state.factionRuntime[f.id];
    if (!runtime) continue;

    const acc = runtime.flowAccumulator;
    acc.elapsed += dt;
    if (acc.elapsed >= MARKET_SAMPLE_INTERVAL_SEC) {
      const toPerMin = 60 / acc.elapsed;
      const alpha = acc.hasSamples ? 0.55 : 1.0;

      for (const good of TRADABLE_GOODS) {
        const prodSample = acc.produced[good] * toPerMin;
        const consSample = acc.consumed[good] * toPerMin;
        const prevProd = runtime.economyFlow.productionPerMin[good];
        const prevCons = runtime.economyFlow.consumptionPerMin[good];

        const nextProd = prevProd * (1 - alpha) + prodSample * alpha;
        const nextCons = prevCons * (1 - alpha) + consSample * alpha;

        runtime.economyFlow.productionPerMin[good] = Number(nextProd.toFixed(1));
        runtime.economyFlow.consumptionPerMin[good] = Number(nextCons.toFixed(1));
        runtime.economyFlow.netPerMin[good] = Number((nextProd - nextCons).toFixed(1));

        acc.produced[good] = 0;
        acc.consumed[good] = 0;
      }

      acc.elapsed = 0;
      acc.hasSamples = true;
    }
  }

  // 2. Step world market prices every 2.0 simulation seconds
  const market = state.market;
  market.sampleTimer += dt;
  if (market.sampleTimer < MARKET_SAMPLE_INTERVAL_SEC) {
    return;
  }
  market.sampleTimer -= MARKET_SAMPLE_INTERVAL_SEC;
  market.lastUpdatedAt = state.elapsedSeconds;

  const currentMapTotals = sumMapResources(state.map);

  // Gather active factions (factions with at least 1 building remaining)
  const activeFactions = state.factions.filter((f) =>
    state.buildings.some((b) => b.factionId === f.id && b.hp > 0)
  );
  const evalFactions = activeFactions.length > 0 ? activeFactions : state.factions;

  // Compute blended Era demand profile (player/leading era carries extra weight)
  let maxAge: AgeTier = 1;
  let ageSum = 0;
  for (const f of evalFactions) {
    const a = state.factionRuntime[f.id]?.age ?? 1;
    ageSum += a;
    if (a > maxAge) maxAge = a;
  }
  const avgAge = ageSum / Math.max(1, evalFactions.length);
  const playerAge = state.factionRuntime[state.playerFactionId]?.age ?? maxAge;
  const blendedEra = clamp(playerAge * 0.55 + avgAge * 0.45, 1, 5);
  const eraLow = Math.floor(blendedEra) as AgeTier;
  const eraHigh = Math.min(5, Math.ceil(blendedEra)) as AgeTier;
  const eraFrac = blendedEra - eraLow;

  // Count constructed processing buildings across active factions for processed goods supply
  let workshopCount = 0;
  let foundryCount = 0;
  let artisanCount = 0;
  let farmCount = 0;
  let lumberCount = 0;
  let quarryCount = 0;
  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i];
    if (!b.isConstructed || b.hp <= 0) continue;
    if (b.buildingClass === 'workshop') workshopCount++;
    else if (b.buildingClass === 'foundry') foundryCount++;
    else if (b.buildingClass === 'artisan') artisanCount++;
    else if (b.buildingClass === 'farm') farmCount++;
    else if (b.buildingClass === 'lumberCamp') lumberCount++;
    else if (b.buildingClass === 'quarryMine') quarryCount++;
  }

  const rawMapRatios: Record<'food' | 'timber' | 'stone' | 'ore' | 'aether', number> = {
    food: 1,
    timber: 1,
    stone: 1,
    ore: 1,
    aether: 1,
  };
  for (const raw of RAW_TRADABLE_GOODS) {
    const initAmt = Math.max(1, market.initialMapTotals[raw]);
    rawMapRatios[raw] = clamp(currentMapTotals[raw] / initAmt, 0.08, 1.0);
  }

  const factionCount = Math.max(1, evalFactions.length);

  TRADABLE_GOODS.forEach((good, idx) => {
    const gState = market.goods[good];

    // A. Era demand weight
    const eraDemand =
      ERA_DEMAND_WEIGHTS[eraLow][good] * (1 - eraFrac) +
      ERA_DEMAND_WEIGHTS[eraHigh][good] * eraFrac;

    // B. Faction shortage / stockpile ratio
    const targetPerFaction = TARGET_RESERVE_BASE[good] * (0.85 + blendedEra * 0.18);
    let totalStock = 0;
    let shortageFactions = 0;
    let totalNetPerMin = 0;
    for (const f of evalFactions) {
      const rt = state.factionRuntime[f.id];
      if (!rt) continue;
      const amt = rt.resources[good];
      totalStock += amt;
      if (amt < targetPerFaction * 0.45) {
        shortageFactions++;
      }
      totalNetPerMin += rt.economyFlow.netPerMin[good];
    }

    const stockRatio = clamp(totalStock / Math.max(1, targetPerFaction * factionCount), 0.15, 2.2);
    const shortageFraction = shortageFactions / factionCount;
    const deficitPressure = totalNetPerMin < 0 ? clamp(Math.abs(totalNetPerMin) / 140, 0, 0.45) : 0;

    // C. Map depletion & industrial supply capacity
    let mapAvailability = 1.0;
    let extractorBonus = 0;
    if (good === 'food') {
      mapAvailability = rawMapRatios.food;
      extractorBonus = (farmCount / factionCount) * 0.22;
    } else if (good === 'timber') {
      mapAvailability = rawMapRatios.timber;
      extractorBonus = (lumberCount / factionCount) * 0.2;
    } else if (good === 'stone') {
      mapAvailability = rawMapRatios.stone;
      extractorBonus = (quarryCount / factionCount) * 0.18;
    } else if (good === 'ore') {
      mapAvailability = rawMapRatios.ore;
      extractorBonus = (quarryCount / factionCount) * 0.16;
    } else if (good === 'aether') {
      mapAvailability = rawMapRatios.aether;
    } else if (good === 'materials') {
      mapAvailability = (rawMapRatios.timber + rawMapRatios.stone) * 0.5;
      extractorBonus = (workshopCount / factionCount) * 0.25;
    } else if (good === 'alloys') {
      mapAvailability = (rawMapRatios.ore + rawMapRatios.aether) * 0.5;
      extractorBonus = (foundryCount / factionCount) * 0.28;
    } else if (good === 'consumerGoods') {
      mapAvailability = (rawMapRatios.food + rawMapRatios.timber) * 0.5;
      extractorBonus = (artisanCount / factionCount) * 0.25;
    }

    const demandScore = eraDemand * (0.86 + shortageFraction * 0.48 + deficitPressure);
    const supplyScore = clamp(
      mapAvailability * 0.56 + stockRatio * 0.34 + extractorBonus,
      0.24,
      2.4
    );

    // Scarcity multiplier strictly clamped to [0.45, 2.80]
    const scarcityMultiplier = clamp(demandScore / supplyScore, 0.45, 2.8);

    // Decay temporary buy/sell trade pressure smoothly
    gState.tradePressure *= 0.87;
    if (Math.abs(gState.tradePressure) < 0.004) {
      gState.tradePressure = 0;
    }

    // Subtle organic market ripple (±1.4%) so prices breathe naturally
    const organicWave = 1 + Math.sin(state.elapsedSeconds * 0.19 + idx * 1.37) * 0.014;
    const targetPrice =
      gState.basePrice * scarcityMultiplier * (1 + gState.tradePressure) * organicWave;

    const prevPrice = gState.price;
    const nextPrice = roundPrice(
      clamp(
        prevPrice * 0.58 + targetPrice * 0.42,
        gState.basePrice * 0.42,
        gState.basePrice * 3.1
      )
    );

    // Compare against 3-sample trailing average for clean trend signal
    const refIdx = Math.max(0, gState.history.length - 3);
    const refPrice = gState.history[refIdx] ?? prevPrice;
    const relDelta = refPrice > 0 ? (nextPrice - refPrice) / refPrice : 0;

    let trend: PriceTrend = 'stable';
    if (relDelta >= 0.016) trend = 'rising';
    else if (relDelta <= -0.016) trend = 'falling';

    gState.prevPrice = prevPrice;
    gState.price = nextPrice;
    gState.trend = trend;
    gState.scarcityMultiplier = Number(scarcityMultiplier.toFixed(2));
    gState.scarcityLevel = classifyScarcity(scarcityMultiplier);
    gState.demandScore = Number(demandScore.toFixed(2));
    gState.supplyScore = Number(supplyScore.toFixed(2));

    gState.history.push(nextPrice);
    if (gState.history.length > MARKET_HISTORY_LIMIT) {
      gState.history.shift();
    }
  });
}

export function getEraDemandSummary(age: AgeTier): string {
  if (age <= 2) {
    return 'Tijdperk I–II vraagfocus: Voedsel, Hout en Steen zijn leidend op de wereldmarkt.';
  }
  if (age === 3) {
    return 'Tijdperk III vraagfocus: Bouwmaterialen en Verbruiksgoederen stijgen sterk in prijs.';
  }
  return 'Tijdperk IV–V vraagfocus: Erts, Legeringen en Aether zijn zwaar gevraagd door industrie & hightech.';
}
