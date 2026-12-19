import { useMemo, useState } from 'react';
import { ArrowLeft, Check, Copy, Dna, RotateCcw, ShieldAlert, Trophy } from 'lucide-react';
import { AgeTier, GeneSymbol, MatchParticipant } from '../dna/genomeTypes';
import { bakeFactionSprites } from '../dna/spriteBaker';
import { HudFactionSummary, MatchResult } from '../engine/gameState';
import { classifyFactionArchetype } from '../ai/utilityAi';
import { SpriteCanvas } from './DnaInspector';

const AGE_ROMAN: Record<AgeTier, string> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV' };
const CHROM_LABELS = ['C1 Morfologie', 'C2 Economie', 'C3 Krijgsleer', 'C4 Doctrine'] as const;

const GENE_COLOR: Record<GeneSymbol, string> = {
  F: 'text-slate-200',
  V: 'text-emerald-400',
  A: 'text-cyan-300',
  K: 'text-amber-300',
  S: 'text-indigo-300',
  X: 'text-rose-400',
  O: 'text-teal-300',
  N: 'text-violet-300',
  '!': 'text-orange-400 font-bold',
  '?': 'text-fuchsia-300 font-bold',
};

function formatClock(totalSeconds: number): string {
  const s = Math.floor(totalSeconds);
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

async function copyTextReliable(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for restricted iframe clipboard policies
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function FactionSpriteBadge({ participant }: { participant: MatchParticipant }) {
  const sprite = useMemo(
    () => bakeFactionSprites(participant.profile, participant.teamColor, 96).units.apex,
    [participant.profile, participant.teamColor]
  );
  return (
    <SpriteCanvas
      surface={sprite}
      size={48}
      className="shrink-0 rounded border border-slate-800 bg-[#0B0F18]"
    />
  );
}

export interface MatchSummaryModalProps {
  result: Exclude<MatchResult, null>;
  durationSeconds: number;
  participants: MatchParticipant[];
  factionSummaries: Record<string, HudFactionSummary>;
  onPlayAgain: () => void;
  onExitToLab: () => void;
  onLoadDnaForNextMatch: (dna: string) => void;
}

export function MatchSummaryModal({
  result,
  durationSeconds,
  participants,
  factionSummaries,
  onPlayAgain,
  onExitToLab,
  onLoadDnaForNextMatch,
}: MatchSummaryModalProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const isVictory = result === 'victory';

  const handleCopy = async (id: string, dna: string) => {
    const ok = await copyTextReliable(dna);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1800);
    }
  };

  const gridCols =
    participants.length === 2
      ? 'grid-cols-1 md:grid-cols-2'
      : participants.length === 3
      ? 'grid-cols-1 md:grid-cols-3'
      : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="match-summary-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#05080E]/82 p-4 backdrop-blur-sm overflow-y-auto"
    >
      <div className="my-auto w-full max-w-[1320px] rounded-lg border border-slate-800 bg-[#0B0F18] shadow-2xl overflow-hidden">
        {/* Top Outcome Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 bg-[#101624] px-6 py-5">
          <div className="flex items-center gap-4 min-w-0">
            <div
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-md border ${
                isVictory
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-rose-500/40 bg-rose-500/15 text-rose-300'
              }`}
            >
              {isVictory ? <Trophy className="h-6 w-6" /> : <ShieldAlert className="h-6 w-6" />}
            </div>
            <div className="min-w-0">
              <h1
                id="match-summary-title"
                className={`font-display text-2xl font-bold tracking-wide ${
                  isVictory ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {isVictory ? 'Overwinning' : 'Nederlaag'}
              </h1>
              <p className="text-sm text-slate-300 mt-0.5">
                {isVictory
                  ? 'Alle vijandelijke Nexus- en productiegebouwen zijn vernietigd.'
                  : 'Al je Nexus- en productiegebouwen zijn verloren gegaan.'}{' '}
                <span className="font-mono tabular-nums text-slate-400">
                  · Duur {formatClock(durationSeconds)}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onPlayAgain}
              className="inline-flex items-center gap-2 rounded bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Speel Opnieuw
            </button>
            <button
              type="button"
              onClick={onExitToLab}
              className="inline-flex items-center gap-2 rounded border border-slate-700 bg-[#151D2E] px-4 py-2 text-xs font-medium text-slate-100 hover:bg-[#1E2940] transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Terug naar DNA-Lab
            </button>
          </div>
        </div>

        {/* Full CIV-48 DNA Comparison Grid */}
        <div className="p-6 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-100">
              Volledig CIV-48 Genoom-Overzicht (Alle Volkeren Onthuld)
            </h2>
            <span className="text-xs text-slate-400">
              Kopieer een favoriete DNA-string of laad deze direct in het DNA-Lab voor je volgende potje.
            </span>
          </div>

          <div className={`grid gap-4 ${gridCols}`}>
            {participants.map((p) => {
              const summary = factionSummaries[p.id];
              const arch = classifyFactionArchetype(p.profile);
              const isCopied = copiedId === p.id;
              const survived = summary ? summary.alive : false;

              return (
                <article
                  key={p.id}
                  className="flex flex-col justify-between gap-3.5 rounded-md border border-slate-800 bg-[#111622] p-4"
                >
                  {/* Faction Identity */}
                  <div className="space-y-3">
                    <div className="flex items-start gap-3">
                      <FactionSpriteBadge participant={p} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-xs text-slate-400">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-xs"
                            style={{ backgroundColor: p.teamColor }}
                          />
                          <span className="whitespace-nowrap">{p.label}</span>
                          <span aria-hidden="true">·</span>
                          <span className={survived ? 'text-emerald-400 font-medium' : 'text-rose-400 font-medium'}>
                            {survived ? 'Overwinnaar' : 'Verslagen'}
                          </span>
                        </div>
                        <h3 className="text-base font-semibold text-slate-50 truncate mt-0.5">
                          {p.profile.factionName}
                        </h3>
                        <div className="text-xs text-amber-300/90 mt-0.5 truncate">
                          {p.isPlayer ? `Profiel: ${arch.label}` : `AI-Doctrine: ${arch.label}`}
                        </div>
                      </div>
                    </div>

                    {/* Match Stats (Unboxed Tabular Metadata) */}
                    {summary && (
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-y border-slate-800/80 py-2 text-xs font-mono tabular-nums text-slate-300">
                        <span>Tijdperk {AGE_ROMAN[summary.age]}</span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span>Kills {summary.kills}</span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span>Getraind {summary.unitsTrained}</span>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span>Verwoest {summary.buildingsDestroyed}</span>
                      </div>
                    )}

                    {/* Genetic Highlights */}
                    <div className="space-y-1 text-xs text-slate-400">
                      <div className="truncate">
                        <span className="text-slate-500">Apex:</span>{' '}
                        <span className="text-slate-200">{p.profile.apexTrait.title}</span>
                      </div>
                      <div className="truncate">
                        <span className="text-slate-500">Cultuur:</span>{' '}
                        <span className="text-slate-200">{p.profile.culture.label}</span>
                        <span className="text-slate-600 mx-1.5" aria-hidden="true">·</span>
                        <span className="text-slate-500">Genen:</span>{' '}
                        <span className="font-mono text-slate-200">
                          {p.profile.dominantBase}/{p.profile.secondaryBase}
                        </span>
                      </div>
                    </div>

                    {/* 4-Chromosome Codon Breakdown */}
                    <div className="space-y-1.5 rounded border border-slate-800/90 bg-[#090C12] p-2.5">
                      {p.profile.chromosomes.map((chr, cIdx) => (
                        <div key={cIdx} className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-slate-500 whitespace-nowrap">{CHROM_LABELS[cIdx]}</span>
                          <div className="flex items-center gap-1.5 font-mono tracking-wider">
                            {chr.map((codon, kIdx) => (
                              <span key={kIdx} className="inline-flex">
                                {codon.symbols.map((sym, sIdx) => (
                                  <span key={sIdx} className={GENE_COLOR[sym]}>
                                    {sym}
                                  </span>
                                ))}
                                {kIdx < 3 && <span className="text-slate-700">.</span>}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Raw Full CIV-48 String */}
                    <div className="rounded border border-slate-800/80 bg-[#080B10] px-2.5 py-2 font-mono text-[11px] leading-relaxed text-slate-300 break-all select-all">
                      {p.dna}
                    </div>
                  </div>

                  {/* Copy & Reuse Actions */}
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleCopy(p.id, p.dna)}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        isCopied
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-700 bg-[#182134] text-slate-100 hover:bg-[#22304A]'
                      }`}
                    >
                      {isCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {isCopied ? 'Gekopieerd' : 'Kopieer DNA'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onLoadDnaForNextMatch(p.dna)}
                      title="Laad deze DNA-string als jouw volk in het DNA-Lab"
                      className="inline-flex items-center justify-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-200 hover:bg-amber-500/20 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Dna className="h-3.5 w-3.5" />
                      Gebruik
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
