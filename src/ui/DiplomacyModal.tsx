import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  BookOpen,
  Check,
  Crown,
  Dna,
  FlaskConical,
  Gift,
  Globe,
  Handshake,
  Shield,
  Sparkles,
  Swords,
  Truck,
  X,
} from 'lucide-react';
import {
  AGE_ROMAN,
  AgeTier,
  MatchParticipant,
  ResourcePool,
} from '../dna/genomeTypes';
import { TECH_DOMAIN_LABELS } from '../dna/techTreeGenerator';
import {
  ALLIANCE_COST_GOLD,
  AutoTradeGoodRule,
  DiplomaticActionResult,
  DiplomaticStance,
  GIFT_COST_GOLD,
  HudDiplomacyFactionEntry,
  HudDiplomacySnapshot,
  NON_AGGRESSION_COST_GOLD,
  PARTNER_SURPLUS_MIN,
  SCIENCE_TREATY_COST_GOLD,
  SCIENCE_TREATY_COST_KNOWLEDGE,
  STANCE_LABELS,
  TRADE_TREATY_COST_GOLD,
} from '../engine/diplomacyAndTrade';
import {
  MarketTradeAccess,
  TRADABLE_GOODS,
  TradableGoodKey,
  WorldMarketState,
} from '../engine/marketSim';
import { HeraldicCrest, ResourceIcon } from './DnaInspector';

export interface DiplomacyModalProps {
  open: boolean;
  onClose: () => void;
  participants: MatchParticipant[];
  playerAge: AgeTier;
  resources: ResourcePool;
  market: WorldMarketState | null;
  marketAccess: MarketTradeAccess | null;
  diplomacy: HudDiplomacySnapshot | null;
  onSendGift: (factionId: string) => DiplomaticActionResult | null;
  onToggleNonAggression: (factionId: string) => DiplomaticActionResult | null;
  onToggleTradeTreaty: (factionId: string) => DiplomaticActionResult | null;
  onToggleScienceTreaty: (factionId: string) => DiplomaticActionResult | null;
  onToggleAlliance: (factionId: string) => DiplomaticActionResult | null;
  onToggleEmbargo: (factionId: string) => DiplomaticActionResult | null;
  onDeclareWar: (factionId: string) => DiplomaticActionResult | null;
  onProposePeace: (factionId: string) => DiplomaticActionResult | null;
  onRespondTribute: (demandId: number, accept: boolean) => DiplomaticActionResult | null;
  onRespondProposal: (proposalId: number, accept: boolean) => DiplomaticActionResult | null;
  onAdoptGuestPatent: (partnerId: string, nodeId: string) => DiplomaticActionResult | null;
  onUpdateAutoTradeRule: (
    partnerId: string,
    good: TradableGoodKey,
    patch: Partial<
      Pick<AutoTradeGoodRule, 'autoExport' | 'exportThreshold' | 'autoImport' | 'importThreshold'>
    >
  ) => void;
  onBuildMarketShortcut: () => void;
}

const GOOD_LABELS: Record<TradableGoodKey, string> = {
  food: 'Voedsel',
  timber: 'Hout',
  stone: 'Steen',
  ore: 'Erts',
  aether: 'Aether',
  materials: 'Bouwmaterialen',
  alloys: 'Legeringen',
  consumerGoods: 'Welvaart',
};

function getCaravanEraLabel(age: AgeTier): string {
  if (age <= 2) return 'Pakkar (T1–T2)';
  if (age === 3) return 'Huifkar (T3)';
  if (age === 4) return 'Stoomtruck (T4)';
  return 'Vrachtcarrier (T5)';
}

function getStanceColors(stance: DiplomaticStance): {
  text: string;
  border: string;
  bg: string;
  bar: string;
} {
  switch (stance) {
    case 'ally':
      return {
        text: 'text-sky-300',
        border: 'border-sky-400/60',
        bg: 'bg-sky-950/35',
        bar: 'bg-sky-400',
      };
    case 'friendly':
      return {
        text: 'text-emerald-300',
        border: 'border-emerald-400/55',
        bg: 'bg-emerald-950/35',
        bar: 'bg-emerald-400',
      };
    case 'neutral':
      return {
        text: 'text-[#E5B869]',
        border: 'border-[#E5B869]/45',
        bg: 'bg-amber-950/25',
        bar: 'bg-[#E5B869]',
      };
    case 'wary':
      return {
        text: 'text-orange-300',
        border: 'border-orange-400/55',
        bg: 'bg-orange-950/35',
        bar: 'bg-orange-400',
      };
    case 'war':
      return {
        text: 'text-rose-300',
        border: 'border-rose-500/65',
        bg: 'bg-rose-950/40',
        bar: 'bg-rose-500',
      };
  }
}

function computeTreatyDisplayPrices(
  market: WorldMarketState | null,
  access: MarketTradeAccess | null,
  good: TradableGoodKey
): { exportUnit: number; importUnit: number } {
  const base = market?.goods[good]?.price ?? 1;
  const oBonus = access ? (access.oMultiplier - 1.0) * 0.08 : 0;
  const lvlBonus = access ? access.highestMarketLevel * 0.018 : 0;
  const bonus = Math.max(0.08, Math.min(0.24, 0.12 + oBonus + lvlBonus));
  return {
    exportUnit: Number(Math.max(0.25, base * (1 + bonus)).toFixed(2)),
    importUnit: Number(Math.max(0.2, base * (1 - bonus * 0.82)).toFixed(2)),
  };
}

export function DiplomacyModal({
  open,
  onClose,
  participants,
  playerAge,
  resources,
  market,
  marketAccess,
  diplomacy,
  onSendGift,
  onToggleNonAggression,
  onToggleTradeTreaty,
  onToggleScienceTreaty,
  onToggleAlliance,
  onToggleEmbargo,
  onDeclareWar,
  onProposePeace,
  onRespondTribute,
  onRespondProposal,
  onAdoptGuestPatent,
  onUpdateAutoTradeRule,
  onBuildMarketShortcut,
}: DiplomacyModalProps) {
  const [selectedFactionId, setSelectedFactionId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'diplomacy' | 'trade'>('diplomacy');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const npcEntries = useMemo(() => diplomacy?.factions ?? [], [diplomacy]);

  useEffect(() => {
    if (!open) return;
    if (
      !selectedFactionId ||
      !npcEntries.some((entry) => entry.factionId === selectedFactionId)
    ) {
      // Prioritize faction with pending tribute demand or diplomatic proposal
      const urgentTarget =
        npcEntries.find((e) => e.pendingTribute !== null) ??
        npcEntries.find((e) => e.pendingProposal !== null);
      setSelectedFactionId(urgentTarget?.factionId ?? npcEntries[0]?.factionId ?? null);
    }
  }, [open, npcEntries, selectedFactionId]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 3500);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const participantMap = useMemo(() => {
    const map = new Map<string, MatchParticipant>();
    for (const p of participants) map.set(p.id, p);
    return map;
  }, [participants]);

  if (!open || !diplomacy) return null;

  const selectedEntry: HudDiplomacyFactionEntry | null =
    npcEntries.find((e) => e.factionId === selectedFactionId) ?? npcEntries[0] ?? null;
  const selectedParticipant = selectedEntry
    ? participantMap.get(selectedEntry.factionId) ?? null
    : null;

  const triggerAction = (res: DiplomaticActionResult | null) => {
    if (!res) return;
    setFeedback({ ok: res.ok, text: res.message });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Diplomatie en Semi-Automatische Handel"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#04060A]/80 backdrop-blur-sm p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="rts-panel-elevated flex h-[86vh] w-[96vw] max-w-6xl flex-col overflow-hidden shadow-2xl">
        {/* Top Modal Header */}
        <header className="flex items-center justify-between gap-4 border-b border-[#E5B869]/30 bg-[#0B0E14] px-5 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-8 w-8 items-center justify-center border border-[#E5B869]/45 bg-[#151A25] text-[#E5B869]">
              <Globe className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold tracking-wide text-[#F3F4F6] truncate">
                DNA-Diplomatiek & Handelsroutes
              </h2>
              <p className="text-[11px] text-[#B8C0CC] truncate">
                Relaties op basis van Chromosoom-4 temperament · Verdragen, Gast-Patenten & Karavaankonvooien
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="hidden md:flex items-center gap-4 font-mono text-xs tabular-nums text-[#B8C0CC]">
              <span className="inline-flex items-center gap-1.5">
                <ResourceIcon kind="gold" className="w-3.5 h-3.5" />
                <span className="text-yellow-300 font-semibold">{resources.gold}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ResourceIcon kind="knowledge" className="w-3.5 h-3.5" />
                <span className="text-sky-300 font-semibold">{resources.knowledge}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#E5B869]">
                <Truck className="h-3.5 w-3.5" />
                <span>{diplomacy.activeCaravanCount} karavanen</span>
              </span>
              <span className="text-[11px] text-slate-400">
                Konvooi: <strong className="text-[#F3F4F6]">{getCaravanEraLabel(playerAge)}</strong>
              </span>
            </div>

            <button
              type="button"
              onClick={onClose}
              title="Sluit Diplomatiepaneel (I of Esc)"
              className="rts-btn inline-flex items-center gap-1.5 px-2.5 py-1 text-xs cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              <span>Sluit</span>
              <span className="font-mono text-[10px] text-slate-400">D</span>
            </button>
          </div>
        </header>

        {/* Body: Left Faction Roster | Right Selected Faction Detail */}
        <div className="flex flex-1 min-h-0 flex-col md:flex-row divide-y md:divide-y-0 md:divide-x divide-slate-800/90 bg-[#0D1119]">
          {/* Left Column: All Peoples */}
          <aside className="w-full md:w-76 shrink-0 overflow-y-auto bg-[#090C12] p-3 space-y-2">
            <div className="flex items-center justify-between px-1 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <span>Volkeren ({npcEntries.length})</span>
              {diplomacy.activeWarCount > 0 ? (
                <span className="font-mono text-rose-400">
                  {diplomacy.activeWarCount} Oorlog
                </span>
              ) : (
                <span className="font-mono text-emerald-400">Vrede</span>
              )}
            </div>

            {npcEntries.length === 0 && (
              <div className="rts-subpanel p-4 text-xs text-slate-400">
                Geen andere volkeren op deze kaart aanwezig.
              </div>
            )}

            {npcEntries.map((entry) => {
              const part = participantMap.get(entry.factionId);
              const isSelected = selectedEntry?.factionId === entry.factionId;
              const sc = getStanceColors(entry.stance);
              const barPercent = ((entry.score + 100) / 200) * 100;

              return (
                <button
                  key={entry.factionId}
                  type="button"
                  onClick={() => setSelectedFactionId(entry.factionId)}
                  className={`w-full text-left p-2.5 transition-colors cursor-pointer ${
                    isSelected
                      ? 'rts-subpanel-active border-[#E5B869]/80 bg-[#151B28]'
                      : 'rts-subpanel hover:bg-[#131824]'
                  } ${!entry.alive ? 'opacity-55' : ''}`}
                >
                  <div className="flex items-start gap-2.5">
                    {part && (
                      <HeraldicCrest
                        profile={part.profile}
                        teamColor={part.teamColor}
                        size={38}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-display text-xs font-bold text-[#F3F4F6] truncate">
                          {entry.factionName}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400 shrink-0">
                          T{AGE_ROMAN[entry.age]}
                        </span>
                      </div>

                      <div className="mt-0.5 text-[10px] font-mono text-[#E5B869] truncate">
                        {entry.temperament.traitTag}
                      </div>

                      <div className="mt-1.5 flex items-center justify-between text-[11px]">
                        <span className={`font-semibold ${sc.text}`}>
                          {!entry.alive ? 'Verslagen' : STANCE_LABELS[entry.stance]}
                        </span>
                        <span className={`font-mono font-semibold tabular-nums ${sc.text}`}>
                          {entry.score > 0 ? `+${entry.score}` : entry.score}
                        </span>
                      </div>

                      {/* Bipolar relation meter [-100..+100] */}
                      <div className="relative mt-1 h-1.5 w-full bg-[#06080D] border border-slate-800 overflow-hidden">
                        <div className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-600/80 z-10" />
                        <div
                          className={`h-full transition-all ${sc.bar}`}
                          style={{ width: `${Math.max(2, Math.min(100, barPercent))}%` }}
                        />
                      </div>

                      {/* Active treaties & alerts strip */}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1 font-mono text-[9px]">
                        {entry.pendingProposal && (
                          <span className="border border-[#E5B869]/80 bg-amber-950/60 px-1 py-0.5 text-[#F5D692] font-bold">
                            VOORSTEL
                          </span>
                        )}
                        {entry.treaties.alliance && (
                          <span className="border border-sky-400/50 bg-sky-950/50 px-1 py-0.5 text-sky-300">
                            ALLIANTIE
                          </span>
                        )}
                        {entry.treaties.trade && (
                          <span className="border border-amber-400/50 bg-amber-950/40 px-1 py-0.5 text-[#F5D692]">
                            HANDEL{entry.activeCaravans.length > 0 ? ` · ${entry.activeCaravans.length}` : ''}
                          </span>
                        )}
                        {entry.treaties.science && (
                          <span className="border border-cyan-400/50 bg-cyan-950/40 px-1 py-0.5 text-cyan-300">
                            WETENSCHAP
                          </span>
                        )}
                        {entry.treaties.nonAggression && !entry.treaties.alliance && (
                          <span className="border border-emerald-400/45 bg-emerald-950/40 px-1 py-0.5 text-emerald-300">
                            NAP
                          </span>
                        )}
                        {entry.treaties.embargo && (
                          <span className="border border-orange-500/50 bg-orange-950/40 px-1 py-0.5 text-orange-300">
                            EMBARGO
                          </span>
                        )}
                        {entry.pendingTribute && (
                          <span className="border border-rose-400/80 bg-rose-950/70 px-1 py-0.5 text-rose-200 animate-pulse">
                            TRIBUUT-EIS!
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </aside>

          {/* Right Column: Selected Faction Diplomacy & Semi-Auto Trade */}
          {selectedEntry && selectedParticipant && (
            <section className="flex flex-1 flex-col min-w-0 min-h-0 overflow-hidden">
              {/* Faction Identity Banner */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/90 bg-[#101520] px-5 py-3.5">
                <div className="flex items-center gap-3.5 min-w-0">
                  <HeraldicCrest
                    profile={selectedParticipant.profile}
                    teamColor={selectedParticipant.teamColor}
                    size={52}
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h3 className="font-display text-lg font-bold text-[#F3F4F6]">
                        {selectedEntry.factionName}
                      </h3>
                      <span
                        className={`border px-2 py-0.5 text-[11px] font-semibold ${
                          getStanceColors(selectedEntry.stance).border
                        } ${getStanceColors(selectedEntry.stance).bg} ${
                          getStanceColors(selectedEntry.stance).text
                        }`}
                      >
                        {STANCE_LABELS[selectedEntry.stance]} ({selectedEntry.score > 0 ? `+${selectedEntry.score}` : selectedEntry.score})
                      </span>
                      <span className="font-mono text-[11px] text-[#E5B869]">
                        Tijdperk {AGE_ROMAN[selectedEntry.age]} · {selectedEntry.temperament.title}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#B8C0CC]">
                      <strong className="text-[#E5B869]">DNA-Temperament ({selectedEntry.temperament.traitTag}):</strong>{' '}
                      {selectedEntry.temperament.summary}
                    </p>
                  </div>
                </div>

                {/* Sub-tabs: Diplomacy vs Semi-Auto Trade */}
                <div className="flex items-center gap-1 border border-slate-800 bg-[#090C12] p-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab('diplomacy')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                      activeTab === 'diplomacy'
                        ? 'bg-[#E5B869]/20 text-[#F5D692] border border-[#E5B869]/60'
                        : 'text-[#9CA3AF] hover:text-[#F3F4F6] border border-transparent'
                    }`}
                  >
                    <Handshake className="h-3.5 w-3.5" />
                    Diplomatie & Verdragen
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('trade')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                      activeTab === 'trade'
                        ? 'bg-[#E5B869]/20 text-[#F5D692] border border-[#E5B869]/60'
                        : 'text-[#9CA3AF] hover:text-[#F3F4F6] border border-transparent'
                    }`}
                  >
                    <Truck className="h-3.5 w-3.5" />
                    Auto-Handel & Karavanen
                    {selectedEntry.treaties.trade && (
                      <span className="font-mono text-[10px] text-emerald-300">
                        ({selectedEntry.activeCaravans.length})
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {/* Action Feedback Banner */}
              {feedback && (
                <div
                  className={`flex items-center justify-between px-5 py-2 text-xs border-b ${
                    feedback.ok
                      ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200'
                      : 'border-rose-500/45 bg-rose-950/45 text-rose-200'
                  }`}
                >
                  <span>{feedback.text}</span>
                  <button
                    type="button"
                    onClick={() => setFeedback(null)}
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Pending Tribute Demand Callout */}
              {selectedEntry.pendingTribute && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rose-500/50 bg-rose-950/35 px-5 py-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                    <div className="text-xs">
                      <div className="font-display font-bold text-rose-200">
                        Tribuut-eis van {selectedEntry.factionName}
                      </div>
                      <div className="text-[#E5D5D8] mt-0.5">
                        {selectedEntry.pendingTribute.reason}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={resources.gold < selectedEntry.pendingTribute.goldAmount}
                      onClick={() =>
                        triggerAction(
                          onRespondTribute(selectedEntry.pendingTribute!.id, true)
                        )
                      }
                      className={`px-3 py-1.5 text-xs font-semibold ${
                        resources.gold >= selectedEntry.pendingTribute.goldAmount
                          ? 'rts-btn-primary cursor-pointer'
                          : 'rts-btn opacity-50 cursor-not-allowed'
                      }`}
                    >
                      Betaal {selectedEntry.pendingTribute.goldAmount} Goud (+16 relatie)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerAction(
                          onRespondTribute(selectedEntry.pendingTribute!.id, false)
                        )
                      }
                      className="border border-rose-500/70 bg-rose-950/60 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-900/70 cursor-pointer"
                    >
                      Weiger Eis (-22 relatie)
                    </button>
                  </div>
                </div>
              )}

              {/* Pending NPC Diplomatic Proposal Callout (Trade Offer / Science Offer / Border Warning) */}
              {selectedEntry.pendingProposal && (
                <div
                  className={`flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3 ${
                    selectedEntry.pendingProposal.kind === 'border_warning'
                      ? 'border-orange-500/55 bg-orange-950/35'
                      : 'border-[#E5B869]/55 bg-amber-950/25'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {selectedEntry.pendingProposal.kind === 'border_warning' ? (
                      <AlertTriangle className="h-4 w-4 text-orange-400 shrink-0 mt-0.5" />
                    ) : (
                      <Handshake className="h-4 w-4 text-[#E5B869] shrink-0 mt-0.5" />
                    )}
                    <div className="text-xs">
                      <div className="font-display font-bold text-[#F5D692]">
                        {selectedEntry.pendingProposal.title}
                      </div>
                      <div className="text-[#D5DCE6] mt-0.5">
                        {selectedEntry.pendingProposal.message}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={resources.gold < selectedEntry.pendingProposal.goldCost}
                      onClick={() =>
                        triggerAction(
                          onRespondProposal(selectedEntry.pendingProposal!.id, true)
                        )
                      }
                      className={`px-3 py-1.5 text-xs font-semibold ${
                        resources.gold >= selectedEntry.pendingProposal.goldCost
                          ? 'rts-btn-primary cursor-pointer'
                          : 'rts-btn opacity-50 cursor-not-allowed'
                      }`}
                    >
                      {selectedEntry.pendingProposal.acceptLabel}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        triggerAction(
                          onRespondProposal(selectedEntry.pendingProposal!.id, false)
                        )
                      }
                      className="border border-slate-700 bg-[#151A25] px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-[#1E2534] cursor-pointer"
                    >
                      {selectedEntry.pendingProposal.declineLabel}
                    </button>
                  </div>
                </div>
              )}

              {/* Scrollable Tab Content */}
              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                {activeTab === 'diplomacy' ? (
                  <>
                    {/* Row 1: Relation Factor Breakdown + Diplomatic Actions */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                      {/* Why they like or distrust you */}
                      <div className="lg:col-span-5 rts-subpanel p-4 space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                          <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#E5B869]">
                            Relatie-Opbouw
                          </h4>
                          <span
                            className={`font-mono text-sm font-bold tabular-nums ${
                              getStanceColors(selectedEntry.stance).text
                            }`}
                          >
                            {selectedEntry.score > 0 ? `+${selectedEntry.score}` : selectedEntry.score} / 100
                          </span>
                        </div>

                        <div className="space-y-1.5">
                          {selectedEntry.factors.length === 0 ? (
                            <div className="text-xs text-slate-400">
                              Neutrale uitgangspositie — nog geen diplomatieke factoren.
                            </div>
                          ) : (
                            selectedEntry.factors.map((f) => (
                              <div
                                key={f.id}
                                className="flex items-center justify-between gap-2 border-b border-slate-800/50 py-1 text-xs"
                              >
                                <span className="text-[#D1D5DB] truncate">{f.label}</span>
                                <span
                                  className={`font-mono font-semibold tabular-nums shrink-0 ${
                                    f.delta > 0
                                      ? 'text-emerald-300'
                                      : f.delta < 0
                                      ? 'text-rose-400'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {f.delta > 0 ? `+${f.delta}` : f.delta}
                                </span>
                              </div>
                            ))
                          )}
                        </div>

                        <div className="pt-1 text-[11px] text-[#9CA3AF] leading-relaxed">
                          Voltooide karavaanritten:{' '}
                          <span className="font-mono text-[#F3F4F6]">
                            {selectedEntry.tradeTripsCompleted}
                          </span>{' '}
                          (+1 relatie per rit) · Gedecodeerde DNA-codons:{' '}
                          <span className="font-mono text-sky-300">
                            {selectedEntry.decodedCodons}/16
                          </span>
                        </div>
                      </div>

                      {/* Diplomatic Action Matrix */}
                      <div className="lg:col-span-7 rts-subpanel p-4 space-y-3">
                        <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                          <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#E5B869]">
                            Diplomatieke Acties & Verdragen
                          </h4>
                          <span className="text-[11px] text-slate-400">
                            {selectedEntry.atWar
                              ? 'Vijandelijkheden actief'
                              : 'Vredestijd — geen automatisch vuur'}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {/* Send Gift */}
                          <button
                            type="button"
                            disabled={
                              !selectedEntry.alive ||
                              selectedEntry.atWar ||
                              selectedEntry.giftCooldownRemaining > 0 ||
                              resources.gold < GIFT_COST_GOLD
                            }
                            onClick={() => triggerAction(onSendGift(selectedEntry.factionId))}
                            className={`flex flex-col items-start gap-1 p-2.5 text-left transition-colors ${
                              !selectedEntry.atWar &&
                              selectedEntry.alive &&
                              selectedEntry.giftCooldownRemaining === 0 &&
                              resources.gold >= GIFT_COST_GOLD
                                ? 'rts-btn cursor-pointer hover:border-[#E5B869]/70'
                                : 'rts-btn opacity-45 cursor-not-allowed'
                            }`}
                          >
                            <div className="flex w-full items-center justify-between text-xs font-semibold text-[#F3F4F6]">
                              <span className="inline-flex items-center gap-1.5">
                                <Gift className="h-3.5 w-3.5 text-[#E5B869]" />
                                Geschenk Sturen
                              </span>
                              <span className="font-mono text-[11px] text-yellow-300">
                                {selectedEntry.giftCooldownRemaining > 0
                                  ? `${selectedEntry.giftCooldownRemaining}s`
                                  : `${GIFT_COST_GOLD} G`}
                              </span>
                            </div>
                            <span className="text-[11px] text-[#B8C0CC]">
                              Direct +15 relatie voor snelle toenadering
                            </span>
                          </button>

                          {/* Non-Aggression Pact */}
                          <button
                            type="button"
                            disabled={
                              !selectedEntry.alive ||
                              selectedEntry.atWar ||
                              (!selectedEntry.treaties.nonAggression &&
                                (selectedEntry.score < 0 || resources.gold < NON_AGGRESSION_COST_GOLD))
                            }
                            onClick={() =>
                              triggerAction(onToggleNonAggression(selectedEntry.factionId))
                            }
                            className={`flex flex-col items-start gap-1 p-2.5 text-left transition-colors ${
                              selectedEntry.treaties.nonAggression
                                ? 'border border-emerald-400/70 bg-emerald-950/35 cursor-pointer'
                                : !selectedEntry.atWar &&
                                  selectedEntry.alive &&
                                  selectedEntry.score >= 0 &&
                                  resources.gold >= NON_AGGRESSION_COST_GOLD
                                ? 'rts-btn cursor-pointer hover:border-emerald-400/60'
                                : 'rts-btn opacity-45 cursor-not-allowed'
                            }`}
                          >
                            <div className="flex w-full items-center justify-between text-xs font-semibold text-[#F3F4F6]">
                              <span className="inline-flex items-center gap-1.5">
                                <Shield className="h-3.5 w-3.5 text-emerald-300" />
                                {selectedEntry.treaties.nonAggression
                                  ? 'Niet-Aanvalsverdrag (Actief)'
                                  : 'Niet-Aanvalsverdrag'}
                              </span>
                              <span className="font-mono text-[11px] text-emerald-300">
                                {selectedEntry.treaties.nonAggression
                                  ? 'Opzeggen'
                                  : `${NON_AGGRESSION_COST_GOLD} G`}
                              </span>
                            </div>
                            <span className="text-[11px] text-[#B8C0CC]">
                              Vereist relatie ≥ 0 · Voorkomt tribuut-eisen & aanvallen
                            </span>
                          </button>

                          {/* Trade Treaty */}
                          <button
                            type="button"
                            disabled={
                              !selectedEntry.alive ||
                              selectedEntry.atWar ||
                              selectedEntry.treaties.embargo ||
                              (!selectedEntry.treaties.trade &&
                                (selectedEntry.score < 20 || resources.gold < TRADE_TREATY_COST_GOLD))
                            }
                            onClick={() => triggerAction(onToggleTradeTreaty(selectedEntry.factionId))}
                            className={`flex flex-col items-start gap-1 p-2.5 text-left transition-colors ${
                              selectedEntry.treaties.trade
                                ? 'border border-[#E5B869]/80 bg-amber-950/35 cursor-pointer'
                                : !selectedEntry.atWar &&
                                  selectedEntry.alive &&
                                  !selectedEntry.treaties.embargo &&
                                  selectedEntry.score >= 20 &&
                                  resources.gold >= TRADE_TREATY_COST_GOLD
                                ? 'rts-btn cursor-pointer hover:border-[#E5B869]/75'
                                : 'rts-btn opacity-45 cursor-not-allowed'
                            }`}
                          >
                            <div className="flex w-full items-center justify-between text-xs font-semibold text-[#F3F4F6]">
                              <span className="inline-flex items-center gap-1.5">
                                <Truck className="h-3.5 w-3.5 text-[#E5B869]" />
                                {selectedEntry.treaties.trade
                                  ? 'Handelsverdrag (Actief)'
                                  : 'Handelsverdrag'}
                              </span>
                              <span className="font-mono text-[11px] text-yellow-300">
                                {selectedEntry.treaties.trade
                                  ? 'Beëindigen'
                                  : `${TRADE_TREATY_COST_GOLD} G`}
                              </span>
                            </div>
                            <span className="text-[11px] text-[#B8C0CC]">
                              Vereist relatie ≥ +20 · Ontgrendelt Auto-Handel & karavanen
                            </span>
                          </button>

                          {/* Science Treaty */}
                          <button
                            type="button"
                            disabled={
                              !selectedEntry.alive ||
                              selectedEntry.atWar ||
                              (!selectedEntry.treaties.science &&
                                (selectedEntry.score < 50 ||
                                  resources.gold < SCIENCE_TREATY_COST_GOLD ||
                                  resources.knowledge < SCIENCE_TREATY_COST_KNOWLEDGE))
                            }
                            onClick={() =>
                              triggerAction(onToggleScienceTreaty(selectedEntry.factionId))
                            }
                            className={`flex flex-col items-start gap-1 p-2.5 text-left transition-colors ${
                              selectedEntry.treaties.science
                                ? 'border border-cyan-400/75 bg-cyan-950/35 cursor-pointer'
                                : !selectedEntry.atWar &&
                                  selectedEntry.alive &&
                                  selectedEntry.score >= 50 &&
                                  resources.gold >= SCIENCE_TREATY_COST_GOLD &&
                                  resources.knowledge >= SCIENCE_TREATY_COST_KNOWLEDGE
                                ? 'rts-btn cursor-pointer hover:border-cyan-400/70'
                                : 'rts-btn opacity-45 cursor-not-allowed'
                            }`}
                          >
                            <div className="flex w-full items-center justify-between text-xs font-semibold text-[#F3F4F6]">
                              <span className="inline-flex items-center gap-1.5">
                                <FlaskConical className="h-3.5 w-3.5 text-cyan-300" />
                                {selectedEntry.treaties.science
                                  ? 'Wetenschapsverdrag (Actief)'
                                  : 'Wetenschapsverdrag'}
                              </span>
                              <span className="font-mono text-[11px] text-cyan-300">
                                {selectedEntry.treaties.science
                                  ? 'Stopzetten'
                                  : `${SCIENCE_TREATY_COST_GOLD}G · ${SCIENCE_TREATY_COST_KNOWLEDGE}K`}
                              </span>
                            </div>
                            <span className="text-[11px] text-[#B8C0CC]">
                              Vereist relatie ≥ +50 · Vreedzaam DNA-decoderen + 1 Gast-Patent
                            </span>
                          </button>

                          {/* Alliance */}
                          <button
                            type="button"
                            disabled={
                              !selectedEntry.alive ||
                              selectedEntry.atWar ||
                              (!selectedEntry.treaties.alliance &&
                                (selectedEntry.score < 75 || resources.gold < ALLIANCE_COST_GOLD))
                            }
                            onClick={() => triggerAction(onToggleAlliance(selectedEntry.factionId))}
                            className={`flex flex-col items-start gap-1 p-2.5 text-left transition-colors ${
                              selectedEntry.treaties.alliance
                                ? 'border border-sky-400/80 bg-sky-950/40 cursor-pointer'
                                : !selectedEntry.atWar &&
                                  selectedEntry.alive &&
                                  selectedEntry.score >= 75 &&
                                  resources.gold >= ALLIANCE_COST_GOLD
                                ? 'rts-btn cursor-pointer hover:border-sky-400/70'
                                : 'rts-btn opacity-45 cursor-not-allowed'
                            }`}
                          >
                            <div className="flex w-full items-center justify-between text-xs font-semibold text-[#F3F4F6]">
                              <span className="inline-flex items-center gap-1.5">
                                <Crown className="h-3.5 w-3.5 text-sky-300" />
                                {selectedEntry.treaties.alliance
                                  ? 'Alliantie (Bondgenoot)'
                                  : 'Alliantie Sluiten'}
                              </span>
                              <span className="font-mono text-[11px] text-sky-300">
                                {selectedEntry.treaties.alliance
                                  ? 'Ontbinden'
                                  : `${ALLIANCE_COST_GOLD} G`}
                              </span>
                            </div>
                            <span className="text-[11px] text-[#B8C0CC]">
                              Vereist relatie ≥ +75 · Gedeeld kaartzicht & eeuwig bondgenootschap
                            </span>
                          </button>

                          {/* Trade Embargo */}
                          <button
                            type="button"
                            disabled={!selectedEntry.alive || selectedEntry.atWar}
                            onClick={() => triggerAction(onToggleEmbargo(selectedEntry.factionId))}
                            className={`flex flex-col items-start gap-1 p-2.5 text-left transition-colors ${
                              selectedEntry.treaties.embargo
                                ? 'border border-orange-400/75 bg-orange-950/40 cursor-pointer'
                                : !selectedEntry.atWar && selectedEntry.alive
                                ? 'rts-btn cursor-pointer hover:border-orange-400/60'
                                : 'rts-btn opacity-45 cursor-not-allowed'
                            }`}
                          >
                            <div className="flex w-full items-center justify-between text-xs font-semibold text-[#F3F4F6]">
                              <span className="inline-flex items-center gap-1.5">
                                <Ban className="h-3.5 w-3.5 text-orange-400" />
                                {selectedEntry.treaties.embargo
                                  ? 'Handelsembargo Opheffen'
                                  : 'Handelsembargo'}
                              </span>
                              <span className="font-mono text-[11px] text-orange-300">
                                {selectedEntry.treaties.embargo ? 'Actief' : '-20 Rel'}
                              </span>
                            </div>
                            <span className="text-[11px] text-[#B8C0CC]">
                              Blokkeert handel en oefent diplomatieke druk uit
                            </span>
                          </button>
                        </div>

                        {/* War / Peace Row */}
                        <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-3">
                          {selectedEntry.atWar ? (
                            <>
                              <div className="text-xs text-rose-300">
                                In open oorlog met {selectedEntry.factionName}. Eenheden en torens vallen elkaar aan.
                              </div>
                              <button
                                type="button"
                                disabled={resources.gold < selectedEntry.peaceCostGold}
                                onClick={() =>
                                  triggerAction(onProposePeace(selectedEntry.factionId))
                                }
                                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold shrink-0 ${
                                  resources.gold >= selectedEntry.peaceCostGold
                                    ? 'rts-btn-primary cursor-pointer'
                                    : 'rts-btn opacity-50 cursor-not-allowed'
                                }`}
                              >
                                <Handshake className="h-3.5 w-3.5" />
                                Vrede Sluiten ({selectedEntry.peaceCostGold} G)
                              </button>
                            </>
                          ) : (
                            <>
                              <div className="text-xs text-[#9CA3AF]">
                                Een directe aanvalsorder op hun eenheden veroorzaakt automatisch een oorlogsincident.
                              </div>
                              <button
                                type="button"
                                disabled={!selectedEntry.alive}
                                onClick={() => triggerAction(onDeclareWar(selectedEntry.factionId))}
                                className="inline-flex items-center gap-1.5 border border-rose-500/65 bg-rose-950/45 px-3.5 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-900/60 cursor-pointer shrink-0 disabled:opacity-45"
                              >
                                <Swords className="h-3.5 w-3.5" />
                                Oorlog Verklaren
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Row 2: Science Treaty — Peaceful DNA Decoding & Xenogenetic Guest Patent */}
                    {selectedEntry.treaties.science && !selectedEntry.atWar && (
                      <div className="rts-subpanel border-cyan-500/45 bg-cyan-950/15 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cyan-500/25 pb-2.5">
                          <div className="flex items-center gap-2">
                            <Dna className="h-4 w-4 text-cyan-300" />
                            <h4 className="font-display text-sm font-bold text-cyan-100">
                              Wetenschapsverdrag · Vreedzame DNA-Decoder & Xenogenetisch Gast-Patent
                            </h4>
                          </div>
                          <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
                            <span className="text-cyan-300">
                              Gedecodeerd: {selectedEntry.decodedCodons}/16 codons
                            </span>
                            {selectedEntry.decodedCodons < 16 && (
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] text-slate-400">Volgende codon:</span>
                                <div className="h-1.5 w-20 bg-[#070A10] border border-cyan-500/40 overflow-hidden">
                                  <div
                                    className="h-full bg-cyan-400 transition-all"
                                    style={{
                                      width: `${Math.round(selectedEntry.scienceDecodeProgress * 100)}%`,
                                    }}
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        </div>

                        {selectedEntry.adoptedPatent ? (
                          <div className="flex flex-wrap items-center justify-between gap-3 border border-cyan-400/55 bg-[#0C141F] p-3">
                            <div className="space-y-0.5">
                              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-200">
                                <Sparkles className="h-3.5 w-3.5 text-[#E5B869]" />
                                Geadopteerd Gast-Patent: {selectedEntry.adoptedPatent.nodeName}
                              </div>
                              <div className="text-[11px] font-mono text-slate-400">
                                {selectedEntry.adoptedPatent.codonCode} · {selectedEntry.adoptedPatent.branchName}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-emerald-300">
                              {selectedEntry.adoptedPatent.effects.map((eff, idx) => (
                                <span
                                  key={idx}
                                  className="border border-emerald-500/40 bg-emerald-950/35 px-2 py-0.5"
                                >
                                  {eff.percent > 0 ? `+${eff.percent}%` : `${eff.percent}%`}{' '}
                                  {TECH_DOMAIN_LABELS[eff.domain]}
                                </span>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <p className="text-xs text-[#B8C0CC]">
                              Kies <strong className="text-cyan-200">1 Xenogenetisch Gast-Patent</strong> uit de DNA Tech-Tree van{' '}
                              {selectedEntry.factionName}. Het gekozen patent wordt permanent opgenomen in jouw technologie-bonussen.
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                              {selectedEntry.availablePatents.map((opt) => (
                                <button
                                  key={opt.nodeId}
                                  type="button"
                                  onClick={() =>
                                    triggerAction(
                                      onAdoptGuestPatent(selectedEntry.factionId, opt.nodeId)
                                    )
                                  }
                                  className="rts-btn flex flex-col items-start gap-1 p-2.5 text-left hover:border-cyan-400/75 cursor-pointer"
                                >
                                  <div className="flex w-full items-center justify-between gap-1 text-[11px] font-bold text-[#F3F4F6]">
                                    <span className="truncate">{opt.name}</span>
                                    <span className="font-mono text-[10px] text-[#E5B869] shrink-0">
                                      T{AGE_ROMAN[opt.era]}
                                    </span>
                                  </div>
                                  <div className="font-mono text-[10px] text-slate-400 truncate w-full">
                                    {opt.codonCode}
                                  </div>
                                  <div className="mt-1 flex flex-wrap gap-1 font-mono text-[10px] text-cyan-300">
                                    {opt.effects.map((e, idx) => (
                                      <span key={idx}>
                                        +{e.percent}% {TECH_DOMAIN_LABELS[e.domain]}
                                      </span>
                                    ))}
                                  </div>
                                  <span className="mt-auto pt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-300">
                                    <BookOpen className="h-3 w-3" />
                                    Adopteer Patent
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  /* TAB 2: SEMI-AUTOMATIC TRADE ROUTES & VISIBLE CARAVANS */
                  <div className="space-y-4">
                    {/* Prerequisites Banner */}
                    {(!diplomacy.playerHasMarket || !selectedEntry.treaties.trade) && (
                      <div className="flex flex-wrap items-center justify-between gap-3 border border-amber-400/50 bg-amber-950/25 p-3.5 text-xs">
                        <div className="space-y-0.5 text-[#FDE68A]">
                          <div className="font-semibold">
                            Voorwaarden voor Semi-Automatische Karavaanhandel:
                          </div>
                          <div className="text-[#D5CBB8] flex flex-wrap items-center gap-3">
                            <span className={diplomacy.playerHasMarket ? 'text-emerald-300' : 'text-rose-300'}>
                              {diplomacy.playerHasMarket ? '✓' : '✗'} Eigen Marktplaats gebouwd
                            </span>
                            <span className={selectedEntry.treaties.trade ? 'text-emerald-300' : 'text-rose-300'}>
                              {selectedEntry.treaties.trade ? '✓' : '✗'} Actief Handelsverdrag met {selectedEntry.factionName} (relatie ≥ +20)
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {!diplomacy.playerHasMarket && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onBuildMarketShortcut();
                              }}
                              className="rts-btn-primary px-3 py-1.5 text-xs font-semibold cursor-pointer"
                            >
                              Bouw Marktplaats (6)
                            </button>
                          )}
                          {!selectedEntry.treaties.trade && (
                            <button
                              type="button"
                              onClick={() => setActiveTab('diplomacy')}
                              className="rts-btn px-3 py-1.5 text-xs font-semibold cursor-pointer"
                            >
                              Naar Verdragen
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Active Caravans on Route */}
                    <div className="rts-subpanel p-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#F3F4F6]">
                          <Truck className="h-4 w-4 text-[#E5B869]" />
                          <span>
                            Actieve Handelskaravanen naar {selectedEntry.factionName}
                          </span>
                          <span className="font-mono text-[11px] text-[#E5B869]">
                            ({selectedEntry.activeCaravans.length}/2 op de kaart)
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-[#B8C0CC]">
                          Verdragstarief: gunstige exportbonus & importkorting · +1 relatie per levering
                        </span>
                      </div>

                      {selectedEntry.activeCaravans.length === 0 ? (
                        <div className="text-xs text-slate-400">
                          {selectedEntry.treaties.trade && diplomacy.playerHasMarket
                            ? 'Schakel hieronder Auto-Export of Auto-Import in; zodra een drempel wordt geraakt vertrekt een fysieke karavaan over jouw wegennetwerk.'
                            : 'Geen actieve karavanen op deze route.'}
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          {selectedEntry.activeCaravans.map((c) => (
                            <div
                              key={c.id}
                              className="border border-slate-800 bg-[#0B0E14] p-2.5 space-y-1.5"
                            >
                              <div className="flex items-center justify-between text-xs">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-[#F3F4F6]">
                                  {c.direction === 'export' ? (
                                    <ArrowUpRight className="h-3.5 w-3.5 text-yellow-300" />
                                  ) : (
                                    <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-300" />
                                  )}
                                  {c.direction === 'export' ? 'Export' : 'Import'}{' '}
                                  {c.amount} {GOOD_LABELS[c.good]}
                                </span>
                                <span className="font-mono text-[11px] text-[#E5B869]">
                                  {getCaravanEraLabel(c.age)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-[11px] font-mono text-[#B8C0CC]">
                                <span>
                                  {c.phase === 'outbound'
                                    ? 'Heenreis naar handelspartner'
                                    : 'Terugreis naar eigen Marktplaats'}
                                </span>
                                <span className={c.direction === 'export' ? 'text-yellow-300' : 'text-emerald-300'}>
                                  {c.direction === 'export' ? `+${c.agreedGold} G` : `-${c.agreedGold} G`}
                                </span>
                              </div>
                              <div className="h-1.5 w-full bg-[#06080D] border border-slate-800 overflow-hidden">
                                <div
                                  className={
                                    c.phase === 'outbound' ? 'h-full bg-[#E5B869]' : 'h-full bg-emerald-400'
                                  }
                                  style={{ width: `${Math.max(4, Math.round(c.progress * 100))}%` }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Semi-Automatic Export / Import Rules Grid for all 8 Goods */}
                    <div className="rts-subpanel overflow-hidden">
                      <div className="grid grid-cols-12 gap-2 border-b border-slate-800 bg-[#0A0E15] px-3.5 py-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        <div className="col-span-3">Grondstof & Voorraad</div>
                        <div className="col-span-2 text-right">Verdragsprijs</div>
                        <div className="col-span-3">Auto-Export (voorraad &gt; X)</div>
                        <div className="col-span-4">Auto-Import (voorraad &lt; Y)</div>
                      </div>

                      <div className="divide-y divide-slate-800/70">
                        {TRADABLE_GOODS.map((good) => {
                          const rule = selectedEntry.autoTradeRules[good];
                          const myStock = resources[good];
                          const partnerStock = selectedEntry.partnerResources[good] ?? 0;
                          const partnerHasSurplus = partnerStock >= PARTNER_SURPLUS_MIN;
                          const quotes = computeTreatyDisplayPrices(market, marketAccess, good);
                          const tradeLocked =
                            !diplomacy.playerHasMarket || !selectedEntry.treaties.trade;

                          return (
                            <div
                              key={good}
                              className="grid grid-cols-12 items-center gap-2 px-3.5 py-2.5 text-xs hover:bg-[#121825]/60"
                            >
                              {/* Good + stocks */}
                              <div className="col-span-3 min-w-0">
                                <div className="flex items-center gap-2 font-semibold text-[#F3F4F6]">
                                  <ResourceIcon kind={good} className="w-4 h-4 shrink-0" />
                                  <span className="truncate">{GOOD_LABELS[good]}</span>
                                </div>
                                <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] tabular-nums text-[#B8C0CC]">
                                  <span>Jij: {myStock}</span>
                                  <span className="text-slate-600">·</span>
                                  <span
                                    className={
                                      partnerHasSurplus ? 'text-emerald-300' : 'text-slate-500'
                                    }
                                    title={
                                      partnerHasSurplus
                                        ? 'Handelspartner heeft voldoende overschot voor import'
                                        : 'Partner heeft nog te weinig voorraad voor import'
                                    }
                                  >
                                    Partner: {partnerStock}
                                  </span>
                                </div>
                              </div>

                              {/* Treaty unit prices */}
                              <div className="col-span-2 text-right font-mono text-[11px] tabular-nums leading-tight">
                                <div className="text-yellow-300">Exp {quotes.exportUnit}G</div>
                                <div className="text-emerald-300">Imp {quotes.importUnit}G</div>
                              </div>

                              {/* Auto-Export toggle + X slider */}
                              <div className="col-span-3 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    disabled={tradeLocked}
                                    onClick={() =>
                                      onUpdateAutoTradeRule(selectedEntry.factionId, good, {
                                        autoExport: !rule.autoExport,
                                      })
                                    }
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                      rule.autoExport
                                        ? 'border-[#E5B869]/80 bg-[#E5B869]/20 text-[#FDE68A]'
                                        : 'border-slate-700 bg-[#0A0E16] text-slate-400 hover:text-slate-200'
                                    }`}
                                  >
                                    {rule.autoExport && <Check className="h-2.5 w-2.5" />}
                                    Export
                                  </button>
                                  <span className="font-mono text-[11px] tabular-nums text-[#F3F4F6]">
                                    &gt; {rule.exportThreshold}
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={50}
                                  max={600}
                                  step={10}
                                  disabled={tradeLocked}
                                  value={rule.exportThreshold}
                                  onChange={(e) =>
                                    onUpdateAutoTradeRule(selectedEntry.factionId, good, {
                                      exportThreshold: Number(e.target.value),
                                    })
                                  }
                                  aria-label={`Auto-Export drempel voor ${GOOD_LABELS[good]}`}
                                  className="w-full accent-[#E5B869] h-1.5 cursor-pointer disabled:opacity-40"
                                />
                              </div>

                              {/* Auto-Import toggle + Y slider */}
                              <div className="col-span-4 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    disabled={tradeLocked}
                                    onClick={() =>
                                      onUpdateAutoTradeRule(selectedEntry.factionId, good, {
                                        autoImport: !rule.autoImport,
                                      })
                                    }
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                      rule.autoImport
                                        ? 'border-emerald-400/80 bg-emerald-950/50 text-emerald-200'
                                        : 'border-slate-700 bg-[#0A0E16] text-slate-400 hover:text-slate-200'
                                    }`}
                                  >
                                    {rule.autoImport && <Check className="h-2.5 w-2.5" />}
                                    Import
                                  </button>
                                  <span className="font-mono text-[11px] tabular-nums text-[#F3F4F6]">
                                    &lt; {rule.importThreshold}
                                    {!partnerHasSurplus && rule.autoImport && (
                                      <span className="ml-1.5 text-[10px] text-amber-400">
                                        (wacht op overschot)
                                      </span>
                                    )}
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={20}
                                  max={400}
                                  step={10}
                                  disabled={tradeLocked}
                                  value={rule.importThreshold}
                                  onChange={(e) =>
                                    onUpdateAutoTradeRule(selectedEntry.factionId, good, {
                                      importThreshold: Number(e.target.value),
                                    })
                                  }
                                  aria-label={`Auto-Import drempel voor ${GOOD_LABELS[good]}`}
                                  className="w-full accent-emerald-400 h-1.5 cursor-pointer disabled:opacity-40"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
