import { useMemo, useRef, useState } from 'react';
import { Check, Copy, Dices, Eye, Map, RefreshCw, Swords } from 'lucide-react';
import {
  AGE_GENE_STATUS,
  AGE_LABELS,
  AGE_ROMAN,
  AGE_TIERS,
  AgeTier,
  MatchParticipant,
} from './dna/genomeTypes';
import { generateUnpredictableDNA, validateCIV48 } from './dna/entropy';
import { buildFactionProfile } from './dna/balancer';
import type { GameWorldState } from './engine/gameState';
import { readSave, type SaveSlot } from './engine/saveStorage';
import {
  BaseDioramaCanvas,
  ChromosomeMatrix,
  DnaInspector,
  HeraldicCrest,
  ShowcaseViewMode,
} from './ui/DnaInspector';
import { GameViewport } from './ui/GameViewport';

const TEAM_SLOTS = [
  { id: 'player', label: 'Speler', isPlayer: true, color: '#38BDF8' },
  { id: 'npc-1', label: 'NPC 1', isPlayer: false, color: '#F43F5E' },
  { id: 'npc-2', label: 'NPC 2', isPlayer: false, color: '#F59E0B' },
  { id: 'npc-3', label: 'NPC 3', isPlayer: false, color: '#10B981' },
] as const;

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
  const [showcaseMode, setShowcaseMode] = useState<ShowcaseViewMode>('settlement');
  const [selectedCodonIdx, setSelectedCodonIdx] = useState<number | null>(0);
  const [dnaDraft, setDnaDraft] = useState<string>(() => participants[0].dna);
  const [dnaError, setDnaError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [battleId, setBattleId] = useState<number | null>(null);
  const loadedWorld = useRef<GameWorldState | null>(null);
  const [saveNotice, setSaveNotice] = useState('');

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

  const exitBattle = () => {
    setBattleId(null);
    loadedWorld.current = null;
    setSaveNotice('');
  };

  const loadBattle = (slot: SaveSlot) => {
    try {
      const world = readSave(window.localStorage, slot);
      if (!world) {
        setSaveNotice(slot === 'manual'
          ? 'Er is nog geen handmatig opgeslagen wedstrijd.'
          : 'Er is nog geen automatische save.');
        return;
      }
      loadedWorld.current = world;
      setBattleId((previous) => (previous ?? 0) + 1);
      setSaveNotice('Wedstrijd geladen.');
    } catch (error) {
      setSaveNotice(error instanceof Error ? error.message : 'Laden is mislukt.');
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
    exitBattle();
  };

  if (battleId !== null) {
    const initialWorld = loadedWorld.current ?? undefined;
    return (
      <GameViewport
        key={battleId}
        participants={initialWorld?.factions ?? activeRoster}
        initialWorld={initialWorld}
        onExitBattle={exitBattle}
        onUseDnaForNextMatch={handleUseDnaForNextMatch}
        onLoadBattle={loadBattle}
        saveNotice={saveNotice}
        onSaveNotice={setSaveNotice}
      />
    );
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col rts-warroom-bg text-[#F3F4F6]">
      {/* War-Room Command Header */}
      <header className="rts-topbar h-14 shrink-0 px-4 flex items-center justify-between gap-6 z-20">
        <div className="flex items-center gap-3 min-w-0 shrink-0">
          <span className="font-display text-lg font-bold tracking-[0.12em] text-[#F3F4F6] whitespace-nowrap">
            CIV-48
          </span>
          <span className="h-4 w-px bg-[#E5B869]/35" aria-hidden="true" />
          <span className="text-xs font-medium text-[#B8C0CC] whitespace-nowrap hidden sm:inline">
            Oorlogskamer · Genetische Nederzetting
          </span>
        </div>

        <div className="hidden md:flex items-center gap-2.5 text-xs text-[#B8C0CC] min-w-0 truncate">
          <span
            className="h-2.5 w-2.5 shrink-0 rotate-45 border border-[#E5B869]/80"
            style={{ backgroundColor: selected.teamColor }}
          />
          <span className="font-display font-bold text-[#F3F4F6] truncate">
            {selected.profile.factionName}
          </span>
          <span className="text-[#475569]" aria-hidden="true">·</span>
          <span className="whitespace-nowrap">{selected.label}</span>
          <span className="text-[#475569]" aria-hidden="true">·</span>
          <span className="font-mono text-[#E5B869] whitespace-nowrap">
            Tijdperk {AGE_ROMAN[selectedAge]} · {AGE_LABELS[selectedAge]}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {saveNotice && <span role="status" className="text-xs text-[#E5B869]">{saveNotice}</span>}
          <button type="button" onClick={() => loadBattle('manual')} className="rts-btn px-3 py-2 text-xs">
            Wedstrijd laden
          </button>
          <button type="button" onClick={() => loadBattle('auto')} className="rts-btn px-3 py-2 text-xs">
            Automatische save laden
          </button>
          <button
            type="button"
            onClick={() => {
              setSaveNotice('');
              setBattleId(0);
            }}
            className="rts-btn-primary inline-flex items-center gap-2 px-5 py-2 text-xs font-display tracking-wider uppercase whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Swords className="w-4 h-4" />
            Start Veldslag
          </button>
        </div>
      </header>

      {/* Fixed 100vh Three-Column War-Room Layout */}
      <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[292px_minmax(0,1fr)_385px] xl:grid-cols-[312px_minmax(0,1fr)_416px] gap-3 p-3 overflow-y-auto lg:overflow-hidden">
        {/* LEFT COLUMN: Slagveld-Opstelling & DNA Sequencer */}
        <aside className="rts-panel flex flex-col min-h-0 p-3.5 gap-3 lg:h-full">
          <div className="flex items-center justify-between gap-2 shrink-0">
            <h2 className="font-display text-sm font-bold tracking-wide text-[#F3F4F6] whitespace-nowrap">
              Slagveld-Opstelling
            </h2>
            <button
              type="button"
              onClick={rerollAll}
              className="rts-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap cursor-pointer"
            >
              <Dices className="w-3.5 h-3.5 text-[#E5B869]" />
              Alle DNA&apos;s
            </button>
          </div>

          <div className="space-y-1.5 shrink-0">
            <div className="text-[11px] text-[#B8C0CC]">Tegenstanders</div>
            <div className="grid grid-cols-3 gap-1.5">
              {([1, 2, 3] as const).map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => handleNpcCountChange(count)}
                  className={`py-1.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                    npcCount === count
                      ? 'rts-subpanel-active text-[#E5B869]'
                      : 'rts-btn text-[#B8C0CC]'
                  }`}
                >
                  {count} {count === 1 ? 'Vijand' : 'Vijanden'}
                </button>
              ))}
            </div>
          </div>

          <div className="rts-divider shrink-0" />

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
                      <div className="text-[10px] text-[#B8C0CC] truncate">
                        <span style={{ color: p.teamColor }} className="font-semibold">
                          {p.label}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span>{p.profile.aiPersonality.label}</span>
                      </div>
                      <div className="font-display text-xs font-bold text-[#F3F4F6] truncate mt-0.5">
                        {p.profile.factionName}
                      </div>
                      <div className="text-[10px] text-[#94A3B8] truncate">
                        {p.profile.culture.label}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => rerollSingle(p.id)}
                    aria-label={`Genereer nieuwe DNA voor ${p.label}`}
                    title="Genereer nieuwe DNA-sequentie"
                    className="rts-btn p-1.5 text-[#B8C0CC] hover:text-[#E5B869] cursor-pointer shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="pt-2.5 border-t border-[#E5B869]/25 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="dna-input" className="text-[11px] font-semibold text-[#F3F4F6] truncate">
                CIV-48 DNA ({selected.label})
              </label>
              <button
                type="button"
                onClick={copyDna}
                className="inline-flex items-center gap-1 text-[11px] text-[#B8C0CC] hover:text-[#F3F4F6] transition-colors cursor-pointer whitespace-nowrap"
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
              className="w-full bg-[#070A10] border border-[#E5B869]/35 focus:border-[#E5B869] focus:outline-none px-2.5 py-1.5 text-[11px] font-mono text-[#E5B869] leading-snug resize-none"
            />

            {dnaError && <p className="text-[11px] text-rose-400">{dnaError}</p>}

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={applyManualDna}
                className="rts-btn py-1.5 px-2.5 text-[11px] font-semibold text-[#E5B869] cursor-pointer whitespace-nowrap"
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

        {/* CENTER COLUMN: Live 2.5D Volk & Nederzetting Showcase + Visuele DNA-Helix */}
        <section className="flex flex-col min-h-0 gap-2.5 lg:h-full">
          {/* 2.5D Volk & Nederzetting Showcase Panel */}
          <div className="rts-panel-elevated flex-1 min-h-[220px] flex flex-col overflow-hidden">
            {/* Showcase Header: Title, View Switcher & 5-Era Historical Selector */}
            <div className="px-3.5 py-2.5 border-b border-[#E5B869]/25 bg-[#0D1119] space-y-2 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h1 className="font-display text-base sm:text-lg font-bold tracking-tight text-[#F3F4F6] truncate">
                    {selected.profile.factionName}
                  </h1>
                  <div className="text-[11px] text-[#B8C0CC] flex items-center gap-1.5 truncate">
                    <span>{selected.profile.culture.label}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[#E5B869] tabular-nums">
                      {AGE_LABELS[selectedAge]} ({AGE_GENE_STATUS[selectedAge]})
                    </span>
                  </div>
                </div>

                {/* Showcase Mode Switcher: Nederzetting-Overzicht vs Volk & Mankracht Close-up */}
                <div className="flex items-center gap-1 shrink-0" role="group" aria-label="Weergave">
                  <button
                    type="button"
                    onClick={() => setShowcaseMode('settlement')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                      showcaseMode === 'settlement'
                        ? 'rts-subpanel-active text-[#E5B869]'
                        : 'rts-btn text-[#B8C0CC]'
                    }`}
                  >
                    <Map className="w-3.5 h-3.5" />
                    Nederzetting-Overzicht
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowcaseMode('closeup')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                      showcaseMode === 'closeup'
                        ? 'rts-subpanel-active text-[#E5B869]'
                        : 'rts-btn text-[#B8C0CC]'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Volk &amp; Mankracht Close-up
                  </button>
                </div>
              </div>

              {/* 5-Era Historical Evolution Timeline (Steentijd -> Modern) */}
              <div className="grid grid-cols-5 gap-1" role="group" aria-label="Kies Historisch Tijdperk">
                {AGE_TIERS.map((age) => (
                  <button
                    key={age}
                    type="button"
                    onClick={() => setSelectedAge(age)}
                    className={`px-2 py-1 text-center whitespace-nowrap cursor-pointer transition-colors ${
                      selectedAge === age
                        ? 'rts-subpanel-active text-[#E5B869]'
                        : 'rts-btn text-[#B8C0CC] hover:text-[#F3F4F6]'
                    }`}
                  >
                    <span className="font-mono text-[10px] font-bold mr-1">{AGE_ROMAN[age]}</span>
                    <span className="text-[11px] font-semibold">{AGE_LABELS[age]}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Robust Full-Size 2.5D Showcase Canvas */}
            <BaseDioramaCanvas
              profile={selected.profile}
              teamColor={selected.teamColor}
              selectedAge={selectedAge}
              focusedChromosome={focusedChromosome}
              viewMode={showcaseMode}
            />
          </div>

          {/* Visuele DNA-Helix / Genoom-Balk */}
          <div className="rts-panel shrink-0 px-2.5 py-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2 pb-1 border-b border-sky-400/15">
              <div className="flex items-center gap-2 min-w-0">
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" className="shrink-0" aria-hidden="true">
                  <path d="M5 3C5 7 15 7 15 10C15 13 5 13 5 17" stroke="#38BDF8" strokeWidth="1.7" strokeLinecap="round" />
                  <path d="M15 3C15 7 5 7 5 10C5 13 15 13 15 17" stroke="#F2CF8A" strokeWidth="1.7" strokeLinecap="round" />
                  <path d="M7 5.5H13M7 14.5H13" stroke="#94A3B8" strokeWidth="1.1" strokeLinecap="round" />
                </svg>
                <h2 className="font-display text-xs font-bold tracking-[0.09em] uppercase whitespace-nowrap truncate">
                  <span className="text-[#38BDF8]">Visuele DNA-Helix</span>
                  <span className="text-[#64748B] mx-1.5" aria-hidden="true">·</span>
                  <span className="text-[#F2CF8A]">4 Chromosomen</span>
                </h2>
              </div>
              <span className="text-[10px] font-mono text-[#94A3B8] whitespace-nowrap hidden sm:inline">
                Klik een codon om in het diorama te markeren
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

        {/* RIGHT COLUMN: 3-Tab Tactical Volk & Genoom Dossier */}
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
