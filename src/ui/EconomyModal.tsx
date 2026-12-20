import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  Coins,
  Minus,
  Scale,
  X,
} from 'lucide-react';
import {
  AGE_LABELS,
  AGE_ROMAN,
  AgeTier,
  ResourcePool,
} from '../dna/genomeTypes';
import {
  FactionEconomyFlow,
  MarketGoodState,
  MarketTradeAccess,
  PriceTrend,
  ScarcityLevel,
  SpotTradeResult,
  TRADABLE_GOODS,
  TradableGoodKey,
  WorldMarketState,
  getEraDemandSummary,
  getSpotQuotes,
  getSpotTotalGold,
} from '../engine/marketSim';
import { ResourceIcon } from './DnaInspector';

export interface EconomyModalProps {
  open: boolean;
  onClose: () => void;
  playerAge: AgeTier;
  resources: ResourcePool;
  market: WorldMarketState | null;
  economyFlow: FactionEconomyFlow | null;
  marketAccess: MarketTradeAccess | null;
  onSpotTrade: (
    good: TradableGoodKey,
    side: 'buy' | 'sell',
    amount: 25 | 100
  ) => SpotTradeResult | null;
  onBuildMarketShortcut?: () => void;
}

type GoodFilter = 'all' | 'raw' | 'processed';

interface GoodMeta {
  label: string;
  group: 'raw' | 'processed';
  chainHint: string;
}

const GOOD_META: Record<TradableGoodKey, GoodMeta> = {
  food: { label: 'Voedsel', group: 'raw', chainHint: 'Boerderij & jacht' },
  timber: { label: 'Hout', group: 'raw', chainHint: 'Houthakkerskamp & bos' },
  stone: { label: 'Steen', group: 'raw', chainHint: 'Steengroeve' },
  ore: { label: 'Erts', group: 'raw', chainHint: 'Mijn & ertsader' },
  aether: { label: 'Aether', group: 'raw', chainHint: 'Kristalbron' },
  materials: { label: 'Bouwmaterialen', group: 'processed', chainHint: 'Werkplaats' },
  alloys: { label: 'Legeringen', group: 'processed', chainHint: 'Smelterij (T3+)' },
  consumerGoods: { label: 'Verbruiksgoederen', group: 'processed', chainHint: 'Ambacht (T2+)' },
};

function formatSignedRate(val: number): string {
  const rounded = Math.round(val);
  if (rounded > 0) return `+${rounded}/m`;
  if (rounded < 0) return `${rounded}/m`;
  return '0/m';
}

function getTrendLabel(trend: PriceTrend): string {
  if (trend === 'rising') return 'Stijgend';
  if (trend === 'falling') return 'Dalend';
  return 'Stabiel';
}

function getScarcityMeta(level: ScarcityLevel): {
  label: string;
  textClass: string;
  barClass: string;
} {
  if (level === 'critical') {
    return { label: 'Kritiek', textClass: 'text-rose-300', barClass: 'bg-rose-400' };
  }
  if (level === 'scarce') {
    return { label: 'Krap', textClass: 'text-[#E5B869]', barClass: 'bg-[#E5B869]' };
  }
  if (level === 'abundant') {
    return { label: 'Overvloed', textClass: 'text-emerald-300', barClass: 'bg-emerald-400' };
  }
  return { label: 'Stabiel', textClass: 'text-[#B8C0CC]', barClass: 'bg-slate-400' };
}

function PriceSparkline({ good }: { good: MarketGoodState }) {
  const width = 112;
  const height = 28;
  const padX = 3;
  const padY = 4;
  const points = good.history.length >= 2 ? good.history : [good.price, good.price];

  const minVal = Math.min(...points, good.basePrice * 0.92);
  const maxVal = Math.max(...points, good.basePrice * 1.08);
  const span = Math.max(0.08, maxVal - minVal);

  const coords = points.map((val, i) => {
    const x = padX + (i / Math.max(1, points.length - 1)) * (width - padX * 2);
    const y = padY + (1 - (val - minVal) / span) * (height - padY * 2);
    return { x, y };
  });

  const polylinePoints = coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const last = coords[coords.length - 1];
  const baseY = padY + (1 - (good.basePrice - minVal) / span) * (height - padY * 2);
  const clampedBaseY = Math.max(padY, Math.min(height - padY, baseY));

  const areaPath =
    coords.length >= 2
      ? `M ${coords[0].x.toFixed(1)},${(height - 2).toFixed(1)} ` +
        coords.map((p) => `L ${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') +
        ` L ${last.x.toFixed(1)},${(height - 2).toFixed(1)} Z`
      : '';

  const strokeColor =
    good.trend === 'rising'
      ? '#F59E0B'
      : good.trend === 'falling'
      ? '#34D399'
      : '#94A3B8';

  const fillColor =
    good.trend === 'rising'
      ? 'rgba(245, 158, 11, 0.14)'
      : good.trend === 'falling'
      ? 'rgba(52, 211, 153, 0.14)'
      : 'rgba(148, 163, 184, 0.10)';

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="block shrink-0 overflow-visible"
      role="img"
      aria-label={`Koersverloop ${GOOD_META[good.key].label}: ${good.price.toFixed(2)} goud (${getTrendLabel(good.trend)})`}
    >
      {/* Baseline reference (basePrice) */}
      <line
        x1={padX}
        y1={clampedBaseY}
        x2={width - padX}
        y2={clampedBaseY}
        stroke="rgba(148, 163, 184, 0.28)"
        strokeWidth="1"
        strokeDasharray="2 2"
      />
      {areaPath && <path d={areaPath} fill={fillColor} />}
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.65"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={polylinePoints}
      />
      <circle cx={last.x} cy={last.y} r="2.3" fill={strokeColor} />
    </svg>
  );
}

export function EconomyModal({
  open,
  onClose,
  playerAge,
  resources,
  market,
  economyFlow,
  marketAccess,
  onSpotTrade,
  onBuildMarketShortcut,
}: EconomyModalProps) {
  const [filter, setFilter] = useState<GoodFilter>('all');
  const [lastTradeNotice, setLastTradeNotice] = useState<string | null>(null);

  const visibleGoods = useMemo(() => {
    if (filter === 'raw') {
      return TRADABLE_GOODS.filter((k) => GOOD_META[k].group === 'raw');
    }
    if (filter === 'processed') {
      return TRADABLE_GOODS.filter((k) => GOOD_META[k].group === 'processed');
    }
    return TRADABLE_GOODS;
  }, [filter]);

  if (!open || !market || !economyFlow || !marketAccess) return null;

  const spreadPercentLabel = `${(marketAccess.spreadPct * 100).toFixed(1)}%`;
  const netGold = economyFlow.netGoldPerMin;
  const grossIncomeGold = economyFlow.taxGoldPerMin + economyFlow.marketGoldPerMin;

  const handleTrade = (good: TradableGoodKey, side: 'buy' | 'sell', amount: 25 | 100) => {
    const res = onSpotTrade(good, side, amount);
    if (!res) return;
    const label = GOOD_META[good].label;
    if (!res.ok) {
      setLastTradeNotice(`${label}: ${res.reason ?? 'Transactie mislukt'}.`);
      return;
    }
    if (side === 'buy') {
      setLastTradeNotice(
        `Gekocht: +${amount} ${label} voor ${Math.abs(res.goldDelta)} goud · Nieuwe koers ${res.newMarketPrice.toFixed(2)} g`
      );
    } else {
      setLastTradeNotice(
        `Verkocht: -${amount} ${label} voor +${res.goldDelta} goud · Nieuwe koers ${res.newMarketPrice.toFixed(2)} g`
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#05070B]/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Wereldmarkt en Economie-Dashboard"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="rts-panel-elevated flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden border border-[#E5B869]/35 bg-[#0B0E14] text-[#F3F4F6] shadow-2xl">
        {/* Modal Header */}
        <header className="flex items-center justify-between gap-4 border-b border-slate-800/90 px-5 py-3.5 bg-[#0E121B]">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <Scale className="h-4.5 w-4.5 text-[#E5B869] shrink-0" />
              <h2 className="font-display text-base font-bold tracking-tight text-[#F3F4F6] truncate">
                Wereldmarkt &amp; Schatkist
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-[#B8C0CC]">
              Tijdperk {AGE_ROMAN[playerAge]} · {AGE_LABELS[playerAge]} · Koersen elke 2s ververst · Sneltoets E
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Interactive category filter controls */}
            <div
              role="group"
              aria-label="Filter goederen"
              className="hidden sm:flex items-center border border-slate-800 bg-[#070A10] p-0.5"
            >
              {(
                [
                  { id: 'all', label: 'Alle 8' },
                  { id: 'raw', label: 'Ruw (5)' },
                  { id: 'processed', label: 'Verwerkt (3)' },
                ] as const
              ).map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#E5B869]/20 text-[#F5D692]'
                        : 'text-[#B8C0CC] hover:text-[#F3F4F6]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Sluit economie-dashboard"
              className="rts-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <X className="h-3.5 w-3.5" />
              Sluiten
            </button>
          </div>
        </header>

        {/* Top Cashflow & Market Access Strip (4 hairline-separated zones) */}
        <section
          aria-label="Schatkist en marktstatus"
          className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-800/90 border-b border-slate-800/90 bg-[#0C1018]"
        >
          {/* 1. Treasury Balance */}
          <div className="px-5 py-3">
            <div className="text-[11px] font-medium text-[#B8C0CC]">Schatkist &amp; Saldo</div>
            <div className="mt-1 flex items-baseline gap-2.5 font-mono tabular-nums">
              <span className="inline-flex items-center gap-1.5 text-lg font-bold text-yellow-300">
                <ResourceIcon kind="gold" className="w-4 h-4" />
                {resources.gold}
              </span>
              <span
                className={`text-xs font-semibold ${
                  netGold > 0
                    ? 'text-emerald-300'
                    : netGold < 0
                    ? 'text-rose-300'
                    : 'text-[#B8C0CC]'
                }`}
              >
                {formatSignedRate(netGold)} netto
              </span>
            </div>
          </div>

          {/* 2. Civic Taxes & Market Income */}
          <div className="px-5 py-3">
            <div className="text-[11px] font-medium text-[#B8C0CC]">Inkomsten / min</div>
            <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
              <span className="text-base font-bold text-emerald-300">
                +{Math.round(grossIncomeGold)}/m
              </span>
              <span className="text-[11px] text-[#9CA3AF] truncate">
                Wijken +{Math.round(economyFlow.taxGoldPerMin)} · Markt +
                {Math.round(economyFlow.marketGoldPerMin)}
              </span>
            </div>
          </div>

          {/* 3. Factory & Fort Upkeep */}
          <div className="px-5 py-3">
            <div className="text-[11px] font-medium text-[#B8C0CC]">Onderhoud (T3–V &amp; Forten)</div>
            <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
              <span
                className={`text-base font-bold ${
                  economyFlow.upkeepGoldPerMin > 0 ? 'text-rose-300' : 'text-[#B8C0CC]'
                }`}
              >
                -{Math.round(economyFlow.upkeepGoldPerMin)}/m
              </span>
              <span className="text-[11px] text-[#9CA3AF] truncate">
                Fabrieken, forten &amp; doctrines
              </span>
            </div>
          </div>

          {/* 4. Spot Trading & Spread Status */}
          <div className="px-5 py-3">
            <div className="text-[11px] font-medium text-[#B8C0CC]">Spot-Handel &amp; Spread</div>
            {marketAccess.hasMarket ? (
              <div className="mt-1 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                <span className="text-base font-bold text-[#E5B869]">
                  ±{spreadPercentLabel}
                </span>
                <span className="text-[11px] text-[#9CA3AF] truncate">
                  Markt T{marketAccess.highestMarketLevel} · O-DNA ×{marketAccess.oMultiplier.toFixed(2)}
                </span>
              </div>
            ) : (
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-300">
                  Marktplaats vereist
                </span>
                {onBuildMarketShortcut && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onBuildMarketShortcut();
                    }}
                    className="rts-btn-primary inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <Building2 className="h-3 w-3 shrink-0" />
                    Bouw (6)
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Main 8-Goods Market Ledger Table */}
        <div className="flex-1 overflow-y-auto px-5 py-3">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] font-medium text-[#B8C0CC]">
                  <th className="py-2 pr-3 font-medium">Goed</th>
                  <th className="py-2 px-3 text-right font-medium">Voorraad</th>
                  <th className="py-2 px-3 text-right font-medium">Netto / min</th>
                  <th className="py-2 px-3 text-right font-medium">Marktprijs</th>
                  <th className="py-2 px-3 font-medium">Koers (30×)</th>
                  <th className="py-2 px-3 font-medium">Schaarste</th>
                  <th className="py-2 pl-3 text-right font-medium">Spot-Handel (+25 / +100)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {visibleGoods.map((key) => {
                  const meta = GOOD_META[key];
                  const good = market.goods[key];
                  const stock = Math.floor(resources[key]);
                  const netRate = economyFlow.netPerMin[key] ?? 0;
                  const prodRate = economyFlow.productionPerMin[key] ?? 0;
                  const consRate = economyFlow.consumptionPerMin[key] ?? 0;
                  const scarcity = getScarcityMeta(good.scarcityLevel);
                  const scarcityFillPct = Math.round(
                    Math.max(0, Math.min(1, (good.scarcityMultiplier - 0.45) / (2.8 - 0.45))) * 100
                  );

                  const { buyUnitPrice, sellUnitPrice } = getSpotQuotes(
                    good.price,
                    marketAccess.spreadPct
                  );
                  const buy25Gold = getSpotTotalGold(good.price, marketAccess.spreadPct, 'buy', 25);
                  const buy100Gold = getSpotTotalGold(good.price, marketAccess.spreadPct, 'buy', 100);
                  const sell25Gold = getSpotTotalGold(good.price, marketAccess.spreadPct, 'sell', 25);
                  const sell100Gold = getSpotTotalGold(
                    good.price,
                    marketAccess.spreadPct,
                    'sell',
                    100
                  );

                  const canBuy25 = marketAccess.hasMarket && resources.gold >= buy25Gold;
                  const canBuy100 = marketAccess.hasMarket && resources.gold >= buy100Gold;
                  const canSell25 = marketAccess.hasMarket && stock >= 25;
                  const canSell100 = marketAccess.hasMarket && stock >= 100;

                  const trendColor =
                    good.trend === 'rising'
                      ? 'text-amber-300'
                      : good.trend === 'falling'
                      ? 'text-emerald-300'
                      : 'text-[#9CA3AF]';

                  return (
                    <tr
                      key={key}
                      className="transition-colors hover:bg-[#121722]/75"
                    >
                      {/* 1. Good */}
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-2.5">
                          <ResourceIcon kind={key} className="w-5 h-5 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#F3F4F6] whitespace-nowrap">
                              {meta.label}
                            </div>
                            <div className="text-[11px] text-[#9CA3AF] whitespace-nowrap">
                              {meta.group === 'raw' ? 'Ruw' : 'Verwerkt'} · {meta.chainHint}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* 2. Stock */}
                      <td className="py-2.5 px-3 text-right font-mono text-sm font-semibold tabular-nums text-[#F3F4F6]">
                        {stock}
                      </td>

                      {/* 3. Net Production / Consumption per min */}
                      <td
                        className="py-2.5 px-3 text-right font-mono tabular-nums"
                        title={`Productie: +${Math.round(prodRate)}/m · Verbruik: -${Math.round(consRate)}/m`}
                      >
                        <div
                          className={`text-xs font-semibold ${
                            netRate > 0.4
                              ? 'text-emerald-300'
                              : netRate < -0.4
                              ? 'text-rose-300'
                              : 'text-[#B8C0CC]'
                          }`}
                        >
                          {formatSignedRate(netRate)}
                        </div>
                        <div className="text-[10px] text-[#9CA3AF]">
                          +{Math.round(prodRate)} / -{Math.round(consRate)}
                        </div>
                      </td>

                      {/* 4. Live Market Price & Trend */}
                      <td
                        className="py-2.5 px-3 text-right font-mono tabular-nums"
                        title={`Basisprijs ${good.basePrice.toFixed(2)} g · Koop ${buyUnitPrice.toFixed(2)} g · Verkoop ${sellUnitPrice.toFixed(2)} g`}
                      >
                        <div className="text-sm font-bold text-[#F5D692]">
                          {good.price.toFixed(2)} g
                        </div>
                        <div
                          className={`inline-flex items-center justify-end gap-0.5 text-[10px] font-sans font-medium ${trendColor}`}
                        >
                          {good.trend === 'rising' ? (
                            <ArrowUpRight className="h-3 w-3 shrink-0" />
                          ) : good.trend === 'falling' ? (
                            <ArrowDownRight className="h-3 w-3 shrink-0" />
                          ) : (
                            <Minus className="h-3 w-3 shrink-0" />
                          )}
                          <span>{getTrendLabel(good.trend)}</span>
                        </div>
                      </td>

                      {/* 5. 30-Sample SVG Sparkline */}
                      <td className="py-2.5 px-3">
                        <PriceSparkline good={good} />
                      </td>

                      {/* 6. Scarcity Indicator */}
                      <td className="py-2.5 px-3">
                        <div className="w-28 space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className={`font-medium ${scarcity.textClass}`}>
                              {scarcity.label}
                            </span>
                            <span className="font-mono tabular-nums text-[#B8C0CC]">
                              ×{good.scarcityMultiplier.toFixed(2)}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden bg-[#070A10] border border-slate-800">
                            <div
                              className={`h-full ${scarcity.barClass}`}
                              style={{ width: `${scarcityFillPct}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      {/* 7. Quick Buy / Sell (+25 / +100) */}
                      <td className="py-2.5 pl-3">
                        <div className="flex items-center justify-end gap-1.5 font-mono tabular-nums">
                          {/* Buy buttons */}
                          <button
                            type="button"
                            disabled={!canBuy25}
                            onClick={() => handleTrade(key, 'buy', 25)}
                            title={
                              marketAccess.hasMarket
                                ? `Koop 25 ${meta.label} voor ${buy25Gold} goud (${buyUnitPrice.toFixed(2)} g/st)`
                                : 'Bouw eerst een Marktplaats voor spot-handel'
                            }
                            className={`flex flex-col items-center justify-center px-2 py-1 text-[10px] leading-tight transition-colors whitespace-nowrap ${
                              canBuy25
                                ? 'border border-[#E5B869]/55 bg-[#E5B869]/12 text-[#F5D692] hover:bg-[#E5B869]/24 cursor-pointer'
                                : 'border border-slate-800 bg-[#090C12] text-slate-600 cursor-not-allowed'
                            }`}
                          >
                            <span className="font-semibold">Koop +25</span>
                            <span className="text-[9px] opacity-85">{buy25Gold}g</span>
                          </button>

                          <button
                            type="button"
                            disabled={!canBuy100}
                            onClick={() => handleTrade(key, 'buy', 100)}
                            title={
                              marketAccess.hasMarket
                                ? `Koop 100 ${meta.label} voor ${buy100Gold} goud (${buyUnitPrice.toFixed(2)} g/st)`
                                : 'Bouw eerst een Marktplaats voor spot-handel'
                            }
                            className={`flex flex-col items-center justify-center px-2 py-1 text-[10px] leading-tight transition-colors whitespace-nowrap ${
                              canBuy100
                                ? 'border border-[#E5B869]/70 bg-[#E5B869]/18 text-[#F5D692] hover:bg-[#E5B869]/30 cursor-pointer'
                                : 'border border-slate-800 bg-[#090C12] text-slate-600 cursor-not-allowed'
                            }`}
                          >
                            <span className="font-semibold">Koop +100</span>
                            <span className="text-[9px] opacity-85">{buy100Gold}g</span>
                          </button>

                          <span className="h-6 w-px bg-slate-800 mx-0.5" aria-hidden="true" />

                          {/* Sell buttons */}
                          <button
                            type="button"
                            disabled={!canSell25}
                            onClick={() => handleTrade(key, 'sell', 25)}
                            title={
                              marketAccess.hasMarket
                                ? `Verkoop 25 ${meta.label} voor +${sell25Gold} goud (${sellUnitPrice.toFixed(2)} g/st)`
                                : 'Bouw eerst een Marktplaats voor spot-handel'
                            }
                            className={`flex flex-col items-center justify-center px-2 py-1 text-[10px] leading-tight transition-colors whitespace-nowrap ${
                              canSell25
                                ? 'border border-emerald-500/45 bg-emerald-950/35 text-emerald-200 hover:bg-emerald-900/50 cursor-pointer'
                                : 'border border-slate-800 bg-[#090C12] text-slate-600 cursor-not-allowed'
                            }`}
                          >
                            <span className="font-semibold">Verk. 25</span>
                            <span className="text-[9px] opacity-85">+{sell25Gold}g</span>
                          </button>

                          <button
                            type="button"
                            disabled={!canSell100}
                            onClick={() => handleTrade(key, 'sell', 100)}
                            title={
                              marketAccess.hasMarket
                                ? `Verkoop 100 ${meta.label} voor +${sell100Gold} goud (${sellUnitPrice.toFixed(2)} g/st)`
                                : 'Bouw eerst een Marktplaats voor spot-handel'
                            }
                            className={`flex flex-col items-center justify-center px-2 py-1 text-[10px] leading-tight transition-colors whitespace-nowrap ${
                              canSell100
                                ? 'border border-emerald-400/60 bg-emerald-950/50 text-emerald-200 hover:bg-emerald-900/65 cursor-pointer'
                                : 'border border-slate-800 bg-[#090C12] text-slate-600 cursor-not-allowed'
                            }`}
                          >
                            <span className="font-semibold">Verk. 100</span>
                            <span className="text-[9px] opacity-85">+{sell100Gold}g</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer: Era Demand Context & Live Trade Confirmation */}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/90 bg-[#0E121B] px-5 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-[#B8C0CC]">
            <Coins className="h-3.5 w-3.5 text-[#E5B869] shrink-0" />
            <span>{getEraDemandSummary(playerAge)}</span>
          </div>
          {lastTradeNotice && (
            <div className="font-mono text-[11px] tabular-nums text-[#F5D692]">
              {lastTradeNotice}
            </div>
          )}
        </footer>
      </div>
    </div>
  );
}
