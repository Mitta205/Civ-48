import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Cog,
  Coins,
  FlaskConical,
  GraduationCap,
  Lock,
  Pickaxe,
  Route,
  Scale,
  Shield,
  Sparkles,
  Wheat,
  X,
} from 'lucide-react';
import {
  AGE_LABELS,
  AGE_ROMAN,
  AGE_TIERS,
  AgeTier,
  CoreBase,
} from '../dna/genomeTypes';
import {
  FactionTechTree,
  TECH_DOMAIN_LABELS,
  TechBranchId,
  TechDomain,
  TechIconKey,
  TechModifiers,
  TechNode,
} from '../dna/techTreeGenerator';

const BASE_TEXT_COLORS: Record<CoreBase, string> = {
  F: 'text-orange-300',
  V: 'text-emerald-300',
  A: 'text-sky-300',
  K: 'text-yellow-300',
  S: 'text-slate-200',
  X: 'text-rose-300',
  O: 'text-[#E5B869]',
  N: 'text-violet-300',
};

const ALL_DOMAINS: readonly TechDomain[] = [
  'farming',
  'extraction',
  'processing',
  'roads',
  'education',
  'trade',
  'defense',
  'prosperity',
] as const;

function renderTechIcon(icon: TechIconKey, className = 'h-4 w-4 shrink-0') {
  switch (icon) {
    case 'wheat':
      return <Wheat className={className} />;
    case 'pickaxe':
      return <Pickaxe className={className} />;
    case 'cog':
      return <Cog className={className} />;
    case 'route':
      return <Route className={className} />;
    case 'graduation':
      return <GraduationCap className={className} />;
    case 'coins':
      return <Coins className={className} />;
    case 'shield':
      return <Shield className={className} />;
    default:
      return <Sparkles className={className} />;
  }
}

export interface TechTreeModalProps {
  open: boolean;
  onClose: () => void;
  techTree: FactionTechTree;
  playerAge: AgeTier;
  knowledge: number;
  knowledgePerSec: number;
  researchedTechs: Record<string, TechBranchId>;
  techModifiers: TechModifiers;
  onResearchNode: (nodeId: string, branch: TechBranchId) => void;
}

export function TechTreeModal({
  open,
  onClose,
  techTree,
  playerAge,
  knowledge,
  knowledgePerSec,
  researchedTechs,
  techModifiers,
  onResearchNode,
}: TechTreeModalProps) {
  const defaultSelectedId = useMemo(() => {
    const firstAvailable = techTree.nodes.find(
      (n) => !researchedTechs[n.id] && playerAge >= n.era
    );
    return firstAvailable?.id ?? techTree.nodes[0]?.id ?? '';
  }, [techTree.nodes, researchedTechs, playerAge]);

  const [selectedNodeId, setSelectedNodeId] = useState<string>(defaultSelectedId);

  useEffect(() => {
    if (open) {
      setSelectedNodeId(defaultSelectedId);
    }
  }, [open, defaultSelectedId]);

  const selectedNode: TechNode | null = useMemo(
    () => techTree.nodes.find((n) => n.id === selectedNodeId) ?? techTree.nodes[0] ?? null,
    [techTree.nodes, selectedNodeId]
  );

  const researchedCount = Object.keys(researchedTechs).length;

  if (!open) return null;

  const selectedResearchedBranch = selectedNode ? researchedTechs[selectedNode.id] ?? null : null;
  const selectedEraLocked = selectedNode ? playerAge < selectedNode.era : true;
  const selectedCanAfford = selectedNode ? knowledge >= selectedNode.knowledgeCost : false;
  const selectedCanResearch =
    selectedNode !== null &&
    !selectedResearchedBranch &&
    !selectedEraLocked &&
    selectedCanAfford;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="DNA-Tech-Tree Onderzoek"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#04060B]/82 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-[1380px] flex-col overflow-hidden border border-[#E5B869]/40 bg-[#0B0E14] text-[#F3F4F6] shadow-2xl">
        {/* Top Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 bg-[#0E121B] px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <FlaskConical className="h-5 w-5 text-[#E5B869] shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-bold tracking-tight text-[#F3F4F6] truncate">
                  DNA-Tech-Tree · {techTree.factionName}
                </h2>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#B8C0CC]">
                <span>16 Codon-Technologieën</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-[#E5B869]">
                  {researchedCount}/16 Onderzocht
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Tijdperk {AGE_ROMAN[playerAge]} ({AGE_LABELS[playerAge]})
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-emerald-300">
                  <Scale className="h-3 w-3 shrink-0" />
                  Balans-Vangrail Actief
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-5 shrink-0">
            <div className="text-right font-mono tabular-nums">
              <div className="text-sm font-bold text-sky-300">
                {Math.floor(knowledge)} Kennis
              </div>
              <div className="text-[11px] text-[#B8C0CC]">
                {knowledgePerSec > 0
                  ? `+${knowledgePerSec.toFixed(1)}/s via Scholen`
                  : 'Bouw een Dorpsschool bij huizen'}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rts-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#F3F4F6] cursor-pointer whitespace-nowrap"
            >
              <X className="h-3.5 w-3.5" />
              Sluiten
            </button>
          </div>
        </div>

        {/* Active Net Tech Bonuses Strip */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-slate-800/90 bg-[#090C12] px-5 py-2 text-[11px] font-mono tabular-nums">
          <span className="font-sans text-xs font-medium text-[#B8C0CC] whitespace-nowrap">
            Actieve DNA-Bonussen:
          </span>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {ALL_DOMAINS.map((domain) => {
              const mult = techModifiers[domain];
              const deltaPct = Math.round((mult - 1) * 100);
              const colorClass =
                deltaPct > 0
                  ? 'text-emerald-300'
                  : deltaPct < 0
                  ? 'text-rose-300'
                  : 'text-slate-500';
              return (
                <span key={domain} className="whitespace-nowrap">
                  <span className="text-[#9CA3AF]">{TECH_DOMAIN_LABELS[domain].split(' ')[0]}</span>{' '}
                  <span className={`font-semibold ${colorClass}`}>
                    {deltaPct >= 0 ? `+${deltaPct}%` : `${deltaPct}%`}
                  </span>
                </span>
              );
            })}
          </div>
        </div>

        {/* 5-Era Horizontal Progression Grid */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-5">
            {AGE_TIERS.map((era) => {
              const eraNodes = techTree.nodesByEra[era];
              const eraUnlocked = playerAge >= era;
              const eraResearched = eraNodes.filter((n) => Boolean(researchedTechs[n.id])).length;

              return (
                <section
                  key={era}
                  aria-label={`Tijdperk ${AGE_ROMAN[era]} ${AGE_LABELS[era]}`}
                  className={`flex flex-col border ${
                    eraUnlocked
                      ? 'border-slate-800 bg-[#0E131D]/90'
                      : 'border-slate-800/60 bg-[#090C12]/70 opacity-75'
                  }`}
                >
                  {/* Era Column Header */}
                  <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-3 py-2.5 bg-[#121824]/80">
                    <div className="min-w-0">
                      <div className="font-display text-xs font-bold text-[#E5B869] truncate">
                        Tijdperk {AGE_ROMAN[era]} · {AGE_LABELS[era]}
                      </div>
                      <div className="mt-0.5 text-[10px] font-mono tabular-nums text-[#9CA3AF]">
                        Budget +{techTree.eraBudgetCap[era]}% · {eraResearched}/{eraNodes.length}
                      </div>
                    </div>
                    {!eraUnlocked && (
                      <Lock
                        className="h-3.5 w-3.5 text-slate-500 shrink-0"
                        aria-label="Vergrendeld tot dit tijdperk"
                      />
                    )}
                  </div>

                  {/* Codon Tech Cards */}
                  <div className="flex flex-1 flex-col gap-2.5 p-2.5">
                    {eraNodes.map((node) => {
                      const pickedBranch = researchedTechs[node.id] ?? null;
                      const isSelected = selectedNode?.id === node.id;
                      const affordable = knowledge >= node.knowledgeCost;
                      const readyToResearch = eraUnlocked && !pickedBranch && affordable;

                      return (
                        <button
                          key={node.id}
                          type="button"
                          onClick={() => setSelectedNodeId(node.id)}
                          className={`group flex flex-col gap-1.5 border p-2.5 text-left transition-colors cursor-pointer ${
                            isSelected
                              ? 'border-[#E5B869] bg-[#192030]'
                              : pickedBranch
                              ? 'border-emerald-500/45 bg-[#101C1B]/80 hover:border-emerald-400/70'
                              : readyToResearch
                              ? 'border-sky-400/50 bg-[#121A2A] hover:border-[#E5B869]/80'
                              : 'border-slate-800 bg-[#0C1018] hover:border-slate-600'
                          }`}
                        >
                          {/* Codon origin & Cost */}
                          <div className="flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums">
                            <span className="truncate">
                              <span className="text-[#9CA3AF]">
                                C{node.chromosome}.{node.codonSlot}:{' '}
                              </span>
                              <span className={BASE_TEXT_COLORS[node.resolvedBases[0]]}>
                                {node.resolvedBases[0]}
                              </span>
                              <span className="text-slate-600">-</span>
                              <span className={BASE_TEXT_COLORS[node.resolvedBases[1]]}>
                                {node.resolvedBases[1]}
                              </span>
                              <span className="text-slate-600">-</span>
                              <span className={BASE_TEXT_COLORS[node.resolvedBases[2]]}>
                                {node.resolvedBases[2]}
                              </span>
                            </span>
                            {pickedBranch ? (
                              <span className="inline-flex items-center gap-0.5 font-semibold text-emerald-300 shrink-0">
                                <Check className="h-3 w-3" />
                                Pad {pickedBranch}
                              </span>
                            ) : (
                              <span
                                className={`shrink-0 font-semibold ${
                                  readyToResearch ? 'text-sky-300' : 'text-slate-400'
                                }`}
                              >
                                {node.knowledgeCost} K
                              </span>
                            )}
                          </div>

                          {/* Tech Title & Icon */}
                          <div className="flex items-start gap-2">
                            <span
                              className={`mt-0.5 ${
                                pickedBranch
                                  ? 'text-emerald-300'
                                  : isSelected
                                  ? 'text-[#E5B869]'
                                  : 'text-[#B8C0CC]'
                              }`}
                            >
                              {renderTechIcon(node.icon, 'h-4 w-4 shrink-0')}
                            </span>
                            <span className="font-display text-xs font-bold leading-snug text-[#F3F4F6]">
                              {node.name}
                            </span>
                          </div>

                          {/* Compact Dilemma Preview */}
                          <div className="mt-0.5 space-y-1 border-t border-slate-800/80 pt-1.5 text-[10px] font-mono tabular-nums">
                            <div
                              className={`flex items-center justify-between gap-1 ${
                                pickedBranch === 'A'
                                  ? 'text-emerald-300 font-semibold'
                                  : pickedBranch === 'B'
                                  ? 'text-slate-600 line-through'
                                  : 'text-[#B8C0CC]'
                              }`}
                            >
                              <span className="truncate">
                                A: +{node.branchA.effects[0].percent}%{' '}
                                {TECH_DOMAIN_LABELS[node.branchA.effects[0].domain].split(' ')[0]}
                              </span>
                            </div>
                            <div
                              className={`flex items-center justify-between gap-1 ${
                                pickedBranch === 'B'
                                  ? 'text-[#E5B869] font-semibold'
                                  : pickedBranch === 'A'
                                  ? 'text-slate-600 line-through'
                                  : 'text-[#9CA3AF]'
                              }`}
                            >
                              <span className="truncate">
                                B: +{node.branchB.effects[0].percent}%{' '}
                                {TECH_DOMAIN_LABELS[node.branchB.effects[0].domain].split(' ')[0]}{' '}
                                / {node.branchB.effects[1].percent}%{' '}
                                {TECH_DOMAIN_LABELS[node.branchB.effects[1].domain].split(' ')[0]}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </div>

        {/* Bottom Selected Node Dilemma Decision Panel */}
        {selectedNode && (
          <div className="border-t border-[#E5B869]/35 bg-[#0E131E] px-5 py-4">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
              {/* Left: Codon & Guardrail Context */}
              <div className="flex flex-col justify-between gap-2 lg:col-span-4">
                <div>
                  <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[#E5B869]">
                    <span>{selectedNode.codonCode}</span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="text-[#B8C0CC]">
                      Tijdperk {AGE_ROMAN[selectedNode.era]}
                    </span>
                  </div>
                  <h3 className="mt-1 flex items-center gap-2 font-display text-base font-bold text-[#F3F4F6]">
                    <span className="text-[#E5B869]">
                      {renderTechIcon(selectedNode.icon, 'h-4 w-4 shrink-0')}
                    </span>
                    <span>{selectedNode.name}</span>
                  </h3>
                  <p className="mt-1 text-xs text-[#B8C0CC] leading-relaxed">
                    {selectedNode.flavor}. Kies één ontwikkelingspad voor dit codon. Beide paden
                    vallen onder het genormaliseerde tijdperk-budget (netto +{selectedNode.branchA.netBudget}% vs. +30% / -10%).
                  </p>
                </div>

                <div className="text-xs font-mono tabular-nums">
                  {selectedResearchedBranch ? (
                    <span className="text-emerald-300 font-semibold">
                      Voltooid · Gekozen richting: Pad {selectedResearchedBranch}
                    </span>
                  ) : selectedEraLocked ? (
                    <span className="text-amber-300">
                      Vereist Tijdperk {AGE_ROMAN[selectedNode.era]} ({AGE_LABELS[selectedNode.era]})
                    </span>
                  ) : !selectedCanAfford ? (
                    <span className="text-rose-300">
                      Benodigd: {selectedNode.knowledgeCost} Kennis (nog{' '}
                      {Math.max(0, selectedNode.knowledgeCost - Math.floor(knowledge))} nodig)
                    </span>
                  ) : (
                    <span className="text-sky-300 font-semibold">
                      Klaar voor onderzoek · Kost {selectedNode.knowledgeCost} Kennis
                    </span>
                  )}
                </div>
              </div>

              {/* Center: Pad A (Stable Pos0 Specialization) */}
              <div
                className={`flex flex-col justify-between gap-2.5 border p-3.5 lg:col-span-4 ${
                  selectedResearchedBranch === 'A'
                    ? 'border-emerald-400/70 bg-emerald-950/25'
                    : 'border-slate-700/90 bg-[#121826]'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                    <span className="font-semibold text-emerald-300">
                      Pad A · {selectedNode.branchA.focusLabel}
                    </span>
                    <span className="text-[#9CA3AF]">
                      Netto +{selectedNode.branchA.netBudget}%
                    </span>
                  </div>
                  <div className="font-display text-sm font-bold text-[#F3F4F6]">
                    {selectedNode.branchA.name}
                  </div>
                  <p className="text-xs text-[#B8C0CC]">{selectedNode.branchA.subtitle}</p>
                  <div className="pt-1 font-mono text-xs tabular-nums text-emerald-300 font-semibold">
                    {selectedNode.branchA.effects.map((e) => (
                      <div key={e.domain}>
                        +{e.percent}% {TECH_DOMAIN_LABELS[e.domain]}
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!selectedCanResearch}
                  onClick={() => onResearchNode(selectedNode.id, 'A')}
                  className={`w-full px-4 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                    selectedResearchedBranch === 'A'
                      ? 'border border-emerald-400/60 bg-emerald-500/20 text-emerald-200 cursor-default'
                      : selectedCanResearch
                      ? 'rts-btn-primary cursor-pointer'
                      : 'rts-btn opacity-50 cursor-not-allowed'
                  }`}
                >
                  {selectedResearchedBranch === 'A'
                    ? 'Pad A Onderzocht'
                    : selectedResearchedBranch === 'B'
                    ? 'Pad B Gekozen'
                    : `Onderzoek Pad A (${selectedNode.knowledgeCost} Kennis)`}
                </button>
              </div>

              {/* Right: Pad B (High-Impact Pos1/Pos2 Overclock with -10% Trade-off) */}
              <div
                className={`flex flex-col justify-between gap-2.5 border p-3.5 lg:col-span-4 ${
                  selectedResearchedBranch === 'B'
                    ? 'border-[#E5B869]/80 bg-amber-950/25'
                    : 'border-slate-700/90 bg-[#121826]'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                    <span className="font-semibold text-[#E5B869]">
                      Pad B · {selectedNode.branchB.focusLabel}
                    </span>
                    <span className="text-[#9CA3AF]">
                      Netto +{selectedNode.branchB.netBudget}% (+30 / -10)
                    </span>
                  </div>
                  <div className="font-display text-sm font-bold text-[#F3F4F6]">
                    {selectedNode.branchB.name}
                  </div>
                  <p className="text-xs text-[#B8C0CC]">{selectedNode.branchB.subtitle}</p>
                  <div className="pt-1 font-mono text-xs tabular-nums space-y-0.5">
                    {selectedNode.branchB.effects.map((e) => (
                      <div
                        key={e.domain}
                        className={
                          e.percent > 0
                            ? 'text-[#E5B869] font-semibold'
                            : 'text-rose-300 font-semibold'
                        }
                      >
                        {e.percent > 0 ? `+${e.percent}%` : `${e.percent}%`}{' '}
                        {TECH_DOMAIN_LABELS[e.domain]}
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!selectedCanResearch}
                  onClick={() => onResearchNode(selectedNode.id, 'B')}
                  className={`w-full px-4 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                    selectedResearchedBranch === 'B'
                      ? 'border border-[#E5B869]/70 bg-[#E5B869]/20 text-[#F5D692] cursor-default'
                      : selectedCanResearch
                      ? 'rts-btn-primary cursor-pointer'
                      : 'rts-btn opacity-50 cursor-not-allowed'
                  }`}
                >
                  {selectedResearchedBranch === 'B'
                    ? 'Pad B Onderzocht'
                    : selectedResearchedBranch === 'A'
                    ? 'Pad A Gekozen'
                    : `Onderzoek Pad B (${selectedNode.knowledgeCost} Kennis)`}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
