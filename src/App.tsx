import { useMemo, useState } from 'react';
import { Check, Copy, Dices, RefreshCw, Swords } from 'lucide-react';
import { AgeTier, MatchParticipant } from './dna/genomeTypes';
import { generateUnpredictableDNA, validateCIV48 } from './dna/entropy';
import { buildFactionProfile } from './dna/balancer';
import {
  BaseDioramaCanvas,
  ChromosomeMatrix,
  DnaInspector,
  HeraldicCrest,
} from './ui/DnaInspector';
import { GameViewport } from './ui/GameViewport';

const TEAM_SLOTS = [
  { id: 'player', label: 'Speler', isPlayer: true, color: '#38BDF8' },
  { id: 'npc-1', label: 'NPC 1', isPlayer: false, color: '#F43F5E' },
  { id: 'npc-2', label: 'NPC 2', isPlayer: false, color: '#F59E0B' },
  { id: 'npc-3', label: 'NPC 3', isPlayer: false, color: '#10B981' },
] as const;

const AGE_ROMAN: Record<AgeTier, string> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV' };

function createParticipant(slotIdx: number, dna?: string): MatchParticipant {
  const slot = TEAM_SLOTS[slotIdx];
  const sequence = dna ?? generateUnpredictableDNA();
  return {
    id: slot.id,
    label: slot.label,
    isPlayer: slot.isPlayer,
    teamColor: slot.color,
    dna: sequence,
    profile: buildFactionProfile(sequence),
  };
}

export default function App() {
  const [npcCount, setNpcCount] = useState<1 | 2 | 3>(2);
  const [participants, setParticipants] = useState<MatchParticipant[]>(() =>
    TEAM_SLOTS.map((_, idx) => createParticipant(idx))
  );
  const [selectedId, setSelectedId] = useState<string>('player');
  const [selectedAge, setSelectedAge] = useState<AgeTier>(1);
  const [selectedCodonIdx, setSelectedCodonIdx] = useState<number | null>(0);
  const [dnaDraft, setDnaDraft] = useState<string>(() => participants[0].dna);
  const [dnaError, setDnaError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [inBattle, setInBattle] = useState(false);

  const activeRoster = useMemo(
    () => participants.slice(0, 1 + npcCount),
    [participants, npcCount]
  );

  const selected = useMemo(
    () => activeRoster.find((p) => p.id === selectedId) ?? activeRoster[0],
    [activeRoster, selectedId]
  );

  const focusedChromosome =
    selectedCodonIdx !== null ? Math.floor(selectedCodonIdx / 4) : null;

  const selectParticipant = (p: MatchParticipant) => {
    setSelectedId(p.id);
    setDnaDraft(p.dna);
    setDnaError(null);
  };

  const handleNpcCountChange = (count: 1 | 2 | 3) => {
    setNpcCount(count);
    const maxActive = participants.slice(0, 1 + count);
    if (!maxActive.some((p) => p.id === selectedId)) {
      selectParticipant(maxActive[0]);
    }
  };

  const rerollSingle = (id: string) => {
    const freshDna = generateUnpredictableDNA();
    const freshProfile = buildFactionProfile(freshDna);
    setParticipants((prev) =>
      prev.map((p) => (p.id === id ? { ...p, dna: freshDna, profile: freshProfile } : p))
    );
    if (selected.id === id) {
      setDnaDraft(freshDna);
      setDnaError(null);
    }
  };

  const rerollAll = () => {
    const next = TEAM_SLOTS.map((_, idx) => createParticipant(idx));
    setParticipants(next);
    const updatedSel = next.find((p) => p.id === selected.id) ?? next[0];
    setDnaDraft(updatedSel.dna);
    setDnaError(null);
  };

  const applyManualDna = () => {
    const res = validateCIV48(dnaDraft);
    if (!res.valid) {
      setDnaError(res.error ?? 'Ongeldige DNA-string.');
      return;
    }
    const freshProfile = buildFactionProfile(res.normalized);
    setParticipants((prev) =>
      prev.map((p) =>
        p.id === selected.id ? { ...p, dna: res.normalized, profile: freshProfile } : p
      )
    );
    setDnaDraft(res.normalized);
    setDnaError(null);
  };

  const copyDna = async () => {
    try {
      await navigator.clipboard.writeText(selected.dna);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  const handleUseDnaForNextMatch = (dna: string) => {
    const res = validateCIV48(dna);
    if (res.valid) {
      const freshProfile = buildFactionProfile(res.normalized);
      setParticipants((prev) =>
        prev.map((p) => (p.isPlayer ? { ...p, dna: res.normalized, profile: freshProfile } : p))
      );
      setSelectedId('player');
      setDnaDraft(res.normalized);
      setDnaError(null);
    }
    setInBattle(false);
  };

  if (inBattle) {
    return (
      <GameViewport
        participants={activeRoster}
        onExitBattle={() => setInBattle(false)}
        onUseDnaForNextMatch={handleUseDnaForNextMatch}
      />
    );
  }

  const ageData = selected.profile.ages[selectedAge];

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col rts-warroom-bg text-[#F0EADC]">
      {/* War-Room Command Header (No Website Navbar / Anchor Links) */}
      <header className="rts-topbar h-14 shrink-0 px-4 flex items-center justify-between gap-6 z-20">
        {/* Brand Title */}
        <div className="flex items-center gap-3 min-w-0 shrink-0">
          <span className="font-display text-lg font-bold tracking-[0.14em] text-[#F0EADC] whitespace-nowrap">
            CIV-48
          </span>
          <span className="h-4 w-px bg-[#5C4724]" aria-hidden="true" />
          <span className="text-xs font-medium text-[#B5A992] whitespace-nowrap hidden sm:inline">
            Oorlogskamer · Biogenetische Opstelling
          </span>
        </div>

        {/* Active Faction Readout */}
        <div className="hidden md:flex items-center gap-2.5 text-xs text-[#A89E8B] min-w-0 truncate">
          <span
            className="h-2.5 w-2.5 shrink-0 rotate-45 border border-[#F5D692]/70"
            style={{ backgroundColor: selected.teamColor }}
          />
          <span className="font-display font-bold text-[#F0EADC] truncate">
            {selected.profile.factionName}
          </span>
          <span className="text-[#5C4724]" aria-hidden="true">·</span>
          <span className="whitespace-nowrap">{selected.label}</span>
          <span className="text-[#5C4724]" aria-hidden="true">·</span>
          <span className="font-mono text-[#D9AE5F] whitespace-nowrap">
            Tijdperk {AGE_ROMAN[selectedAge]}
          </span>
        </div>

        {/* Sculpted Primary Action Button */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setInBattle(true)}
            className="rts-btn-primary inline-flex items-center gap-2 px-5 py-2 text-xs font-display tracking-wider uppercase whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Swords className="w-4 h-4" />
            Start Veldslag
          </button>
        </div>
      </header>

      {/* Fixed 100vh Three-Column War-Room Layout */}
      <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[292px_minmax(0,1fr)_395px] xl:grid-cols-[314px_minmax(0,1fr)_432px] gap-3 p-3 overflow-y-auto lg:overflow-hidden">
        {/* LEFT COLUMN: Compact Slagveld-Opstelling + Heraldic DNA Coats of Arms */}
        <aside className="rts-panel flex flex-col min-h-0 p-3.5 gap-3 lg:h-full">
          <div className="flex items-center justify-between gap-2 shrink-0">
            <h2 className="font-display text-sm font-bold tracking-wide text-[#F0EADC] whitespace-nowrap">
              Slagveld-Opstelling
            </h2>
            <button
              type="button"
              onClick={rerollAll}
              className="rts-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap cursor-pointer"
            >
              <Dices className="w-3.5 h-3.5 text-[#D9AE5F]" />
              Alle DNA&apos;s
            </button>
          </div>

          {/* Enemy Count Segmented Bar */}
          <div className="space-y-1.5 shrink-0">
            <div className="text-[11px] text-[#9A907D]">Tegenstanders</div>
            <div className="grid grid-cols-3 gap-1.5">
              {([1, 2, 3] as const).map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => handleNpcCountChange(count)}
                  className={`py-1.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                    npcCount === count
                      ? 'rts-subpanel-active text-[#F5D692]'
                      : 'rts-btn text-[#9A907D]'
                  }`}
                >
                  {count} {count === 1 ? 'Vijand' : 'Vijanden'}
                </button>
              ))}
            </div>
          </div>

          <div className="rts-divider shrink-0" />

          {/* Faction Roster with Procedural Heraldic Coats-of-Arms */}
          <div className="flex-1 min-h-0 overflow-y-auto rts-scroll space-y-2 pr-0.5">
            {activeRoster.map((p) => {
              const isSelected = p.id === selected.id;
              return (
                <div
                  key={p.id}
                  className={`flex items-center gap-2.5 p-2 ${
                    isSelected
                      ? 'rts-subpanel-active'
                      : 'rts-subpanel rts-subpanel-interactive'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectParticipant(p)}
                    className="flex items-center gap-2.5 flex-1 min-w-0 text-left cursor-pointer"
                  >
                    <HeraldicCrest profile={p.profile} teamColor={p.teamColor} size={42} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] text-[#9A907D] truncate">
                        <span style={{ color: p.teamColor }} className="font-semibold">
                          {p.label}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span>{p.profile.aiPersonality.label}</span>
                      </div>
                      <div className="font-display text-xs font-bold text-[#F0EADC] truncate mt-0.5">
                        {p.profile.factionName}
                      </div>
                      <div className="text-[10px] text-[#847B6A] truncate">
                        {p.profile.culture.label}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => rerollSingle(p.id)}
                    aria-label={`Genereer nieuwe DNA voor ${p.label}`}
                    title="Genereer nieuwe DNA-sequentie"
                    className="rts-btn p-1.5 text-[#9A907D] hover:text-[#E8C074] cursor-pointer shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Docked CIV-48 Manual DNA Sequencer */}
          <div className="pt-2.5 border-t border-[#5C4724]/50 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="dna-input" className="text-[11px] font-semibold text-[#D5CBB8] truncate">
                CIV-48 DNA ({selected.label})
              </label>
              <button
                type="button"
                onClick={copyDna}
                className="inline-flex items-center gap-1 text-[11px] text-[#9A907D] hover:text-[#F0EADC] transition-colors cursor-pointer whitespace-nowrap"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                {copied ? 'Gekopieerd' : 'Kopieer'}
              </button>
            </div>

            <textarea
              id="dna-input"
              rows={2}
              value={dnaDraft}
              onChange={(e) => {
                setDnaDraft(e.target.value);
                if (dnaError) setDnaError(null);
              }}
              spellCheck={false}
              className="w-full bg-[#07090C] border border-[#5C4724]/70 focus:border-[#D9AE5F] focus:outline-none px-2.5 py-1.5 text-[11px] font-mono text-[#E8C074] leading-snug resize-none"
            />

            {dnaError && <p className="text-[11px] text-rose-400">{dnaError}</p>}

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={applyManualDna}
                className="rts-btn py-1.5 px-2.5 text-[11px] font-semibold text-[#F5D692] cursor-pointer whitespace-nowrap"
              >
                Toepassen
              </button>
              <button
                type="button"
                onClick={() => rerollSingle(selected.id)}
                className="rts-btn py-1.5 px-2.5 text-[11px] font-medium cursor-pointer whitespace-nowrap"
              >
                Nieuwe DNA
              </button>
            </div>
          </div>
        </aside>

        {/* CENTER COLUMN: Live 2.5D Basis-Diorama + Clickable 4-Chromosome Matrix */}
        <section className="flex flex-col min-h-0 gap-3 lg:h-full">
          {/* 2.5D Animated Base-Diorama Panel */}
          <div className="rts-panel-elevated flex-1 min-h-[250px] flex flex-col overflow-hidden">
            {/* Integrated Diorama Header & Live Age I-IV Switcher */}
            <div className="px-3.5 py-2.5 border-b border-[#5C4724]/55 bg-[#0B0D11]/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h1 className="font-display text-base sm:text-lg font-bold tracking-wide text-[#F0EADC] truncate">
                  {selected.profile.factionName}
                </h1>
                <div className="text-[11px] text-[#9A907D] flex items-center gap-1.5 truncate">
                  <span>{selected.profile.culture.label}</span>
                  <span aria-hidden="true">·</span>
                  <span>2.5D Basis-Diorama</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-[#D9AE5F] tabular-nums">
                    Pos2 {Math.round(ageData.latentWeightFactor * 100)}%
                  </span>
                </div>
              </div>

              {/* Direct Tijdperk I-IV Live Mutation Controls */}
              <div className="flex items-center gap-1 shrink-0" role="group" aria-label="Kies Tijdperk">
                {([1, 2, 3, 4] as AgeTier[]).map((age) => (
                  <button
                    key={age}
                    type="button"
                    onClick={() => setSelectedAge(age)}
                    className={`px-2.5 py-1.5 text-[11px] font-mono font-bold whitespace-nowrap cursor-pointer ${
                      selectedAge === age
                        ? 'rts-subpanel-active text-[#F5D692]'
                        : 'rts-btn text-[#9A907D]'
                    }`}
                  >
                    Tijdperk {AGE_ROMAN[age]}
                  </button>
                ))}
              </div>
            </div>

            {/* Animated 2.5D Isometric Diorama Canvas */}
            <BaseDioramaCanvas
              profile={selected.profile}
              teamColor={selected.teamColor}
              selectedAge={selectedAge}
              focusedChromosome={focusedChromosome}
              className="flex-1 min-h-0"
            />
          </div>

          {/* Clickable 4-Chromosome Codon Matrix */}
          <div className="rts-panel shrink-0 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xs font-bold tracking-wider uppercase text-[#E6DEC8]">
                4-Chromosomen Codon-Matrix
              </h2>
              <span className="text-[10px] font-mono text-[#9A907D] whitespace-nowrap">
                Klik een codon voor locus-analyse
              </span>
            </div>
            <ChromosomeMatrix
              profile={selected.profile}
              selectedAge={selectedAge}
              selectedCodonIndex={selectedCodonIdx}
              onSelectCodon={setSelectedCodonIdx}
            />
          </div>
        </section>

        {/* RIGHT COLUMN: Crisp 3-Tab Tactical Dossier */}
        <div className="min-h-0 lg:h-full">
          <DnaInspector
            profile={selected.profile}
            teamColor={selected.teamColor}
            roleLabel={selected.label}
            selectedAge={selectedAge}
            onAgeChange={setSelectedAge}
          />
        </div>
      </main>
    </div>
  );
}
