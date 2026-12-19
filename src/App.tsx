import { useMemo, useState } from 'react';
import { Check, Copy, Dices, RefreshCw, Swords } from 'lucide-react';
import { AgeTier, MatchParticipant } from './dna/genomeTypes';
import { generateUnpredictableDNA, validateCIV48 } from './dna/entropy';
import { buildFactionProfile } from './dna/balancer';
import { bakeFactionSprites } from './dna/spriteBaker';
import { DnaInspector, SpriteCanvas } from './ui/DnaInspector';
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

function RosterThumb({ participant }: { participant: MatchParticipant }) {
  const sprite = useMemo(
    () => bakeFactionSprites(participant.profile, participant.teamColor, 88).units.vanguard,
    [participant.profile, participant.teamColor]
  );
  return <SpriteCanvas surface={sprite} size={44} className="shrink-0" />;
}

export default function App() {
  const [npcCount, setNpcCount] = useState<1 | 2 | 3>(2);
  const [participants, setParticipants] = useState<MatchParticipant[]>(() =>
    TEAM_SLOTS.map((_, idx) => createParticipant(idx))
  );
  const [selectedId, setSelectedId] = useState<string>('player');
  const [selectedAge, setSelectedAge] = useState<AgeTier>(1);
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

  return (
    <div className="min-h-screen bg-[#090C12] text-slate-100">
      {/* Top Bar: 3-Zone Contract */}
      <header className="sticky top-0 z-30 bg-[#090C12]/95 backdrop-blur border-b border-slate-800/80">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#genoom"
            className="font-display text-xl font-bold tracking-wider text-slate-50 whitespace-nowrap shrink-0"
          >
            CIV-48
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-400">
            <a href="#genoom" className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
              Genoom
            </a>
            <a href="#balans" className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
              Balans
            </a>
            <a href="#eenheden" className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
              Eenheden
            </a>
            <a href="#gebouwen" className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
              Gebouwen
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setInBattle(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Swords className="w-4 h-4" />
              Start Veldslag
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="max-w-[1440px] mx-auto px-6 py-6 grid grid-cols-1 lg:grid-cols-[330px_1fr] gap-6 items-start">
        {/* Left Sidebar: Match Setup & DNA Controls */}
        <aside className="space-y-5 lg:sticky lg:top-22">
          <div className="bg-[#111622] border border-slate-800/90 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-100">Pre-Match Opstelling</h2>
              <button
                type="button"
                onClick={rerollAll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded bg-[#1B2335] text-slate-100 hover:bg-[#253049] border border-slate-700/80 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Dices className="w-3.5 h-3.5 text-amber-400" />
                Alle DNA&apos;s
              </button>
            </div>

            {/* Enemy Count Selector */}
            <div className="space-y-1.5">
              <div className="text-xs text-slate-400">Aantal NPC-vijanden</div>
              <div className="grid grid-cols-3 gap-1.5">
                {([1, 2, 3] as const).map((count) => (
                  <button
                    key={count}
                    type="button"
                    onClick={() => handleNpcCountChange(count)}
                    className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                      npcCount === count
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                        : 'bg-[#0B0F18] text-slate-400 border border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {count} {count === 1 ? 'Vijand' : 'Vijanden'}
                  </button>
                ))}
              </div>
            </div>

            {/* Faction Roster */}
            <div className="space-y-2">
              {activeRoster.map((p) => {
                const isSelected = p.id === selected.id;
                return (
                  <div
                    key={p.id}
                    className={`flex items-center gap-2.5 p-2.5 rounded-md border transition-colors ${
                      isSelected
                        ? 'bg-[#172033] border-slate-600'
                        : 'bg-[#0B0F18] border-slate-800/80 hover:border-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => selectParticipant(p)}
                      className="flex items-center gap-2.5 flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <RosterThumb participant={p} />
                      <div className="min-w-0">
                        <div className="text-xs text-slate-400">
                          {p.label} · {p.profile.aiPersonality.label}
                        </div>
                        <div className="text-sm font-semibold text-slate-100 truncate">
                          {p.profile.factionName}
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => rerollSingle(p.id)}
                      aria-label={`Genereer nieuwe DNA voor ${p.label}`}
                      title="Genereer nieuwe onvoorspelbare DNA"
                      className="p-2 rounded text-slate-400 hover:text-amber-300 hover:bg-slate-800/70 transition-colors cursor-pointer shrink-0"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Manual DNA Sequence Input & Validator */}
          <div className="bg-[#111622] border border-slate-800/90 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <label htmlFor="dna-input" className="text-xs font-semibold text-slate-300">
                CIV-48 DNA-sequentie ({selected.label})
              </label>
              <button
                type="button"
                onClick={copyDna}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-100 transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Gekopieerd' : 'Kopieer'}
              </button>
            </div>

            <textarea
              id="dna-input"
              rows={3}
              value={dnaDraft}
              onChange={(e) => {
                setDnaDraft(e.target.value);
                if (dnaError) setDnaError(null);
              }}
              spellCheck={false}
              className="w-full bg-[#090C12] border border-slate-800 focus:border-amber-500/70 focus:outline-none rounded p-2.5 text-xs font-mono text-slate-200 leading-relaxed resize-none"
            />

            {dnaError && <p className="text-xs text-rose-400">{dnaError}</p>}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={applyManualDna}
                className="flex-1 py-2 px-3 text-xs font-semibold rounded bg-slate-100 text-slate-950 hover:bg-white transition-colors cursor-pointer"
              >
                Valideer &amp; Toepassen
              </button>
              <button
                type="button"
                onClick={() => rerollSingle(selected.id)}
                className="py-2 px-3 text-xs font-medium rounded bg-[#0B0F18] text-slate-200 border border-slate-800 hover:border-slate-600 transition-colors cursor-pointer whitespace-nowrap"
              >
                Nieuwe DNA
              </button>
            </div>
          </div>
        </aside>

        {/* Main DNA Inspector */}
        <DnaInspector
          profile={selected.profile}
          teamColor={selected.teamColor}
          roleLabel={selected.label}
          selectedAge={selectedAge}
          onAgeChange={setSelectedAge}
        />
      </main>
    </div>
  );
}
