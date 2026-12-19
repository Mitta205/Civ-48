import { useMemo } from 'react';
import { ArrowLeft, ArrowUpCircle, Crosshair, Dna, Hammer, Lock, X } from 'lucide-react';
import {
  AgeTier,
  BuildingClass,
  MatchParticipant,
  ResourceCost,
  UnitClass,
} from '../dna/genomeTypes';
import { BakedSpriteSet } from '../dna/spriteBaker';
import { HudSnapshot, WorkerOrderType } from '../engine/gameState';
import {
  TRAINABLE_UNITS_BY_BUILDING,
  canAfford,
  getBuildingUnlockAge,
  getNextAgeUpgradeInfo,
  getUnitUnlockAge,
} from '../engine/economyAndBuild';
import { SpriteCanvas } from './DnaInspector';

const BUILDING_ORDER: readonly BuildingClass[] = ['house', 'barracks', 'tower', 'nexus', 'fort'];
const BUILDING_HOTKEYS: Record<BuildingClass, string> = {
  house: '1',
  barracks: '2',
  tower: '3',
  nexus: '4',
  fort: '5',
};

const AGE_ROMAN: Record<AgeTier, string> = {
  1: 'I',
  2: 'II',
  3: 'III',
  4: 'IV',
};

function formatClock(totalSeconds: number): string {
  const s = Math.floor(totalSeconds);
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function formatWorkerOrder(order: WorkerOrderType, carryKind: string | null): string {
  if (order === 'attack') return 'Valt doel aan';
  if (order === 'gather') {
    const label =
      carryKind === 'biomass' ? 'Biomassa' : carryKind === 'ore' ? 'Erts' : carryKind === 'aether' ? 'Aether' : 'Grondstof';
    return `Oogst ${label}`;
  }
  if (order === 'return') return 'Levert in bij Nexus';
  if (order === 'build') return 'Bouwt fundering';
  if (order === 'move') return 'Onderweg';
  return 'In afwachting';
}

function CostRow({
  cost,
  resources,
}: {
  cost: ResourceCost;
  resources: ResourceCost;
}) {
  return (
    <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
      {cost.biomass > 0 && (
        <span className={resources.biomass >= cost.biomass ? 'text-emerald-400' : 'text-rose-400'}>
          B:{cost.biomass}
        </span>
      )}
      {cost.ore > 0 && (
        <span className={resources.ore >= cost.ore ? 'text-slate-300' : 'text-rose-400'}>
          E:{cost.ore}
        </span>
      )}
      {cost.aether > 0 && (
        <span className={resources.aether >= cost.aether ? 'text-cyan-400' : 'text-rose-400'}>
          A:{cost.aether}
        </span>
      )}
    </div>
  );
}

export interface CommandHudProps {
  hud: HudSnapshot | null;
  playerParticipant: MatchParticipant;
  playerSprites: BakedSpriteSet;
  placementBuilding: BuildingClass | null;
  scannerOpen: boolean;
  enemyDecodedTotal: number;
  enemyCodonTotal: number;
  onToggleScanner: () => void;
  onSelectPlacement: (buildingClass: BuildingClass | null) => void;
  onTrainUnit: (buildingId: number, unitClass: UnitClass) => void;
  onCancelQueueItem: (buildingId: number, queueItemId: number) => void;
  onStartAgeUpgrade: () => void;
  onCancelAgeUpgrade: () => void;
  onCenterNexus: () => void;
  onExitBattle: () => void;
}

export function CommandHud({
  hud,
  playerParticipant,
  playerSprites,
  placementBuilding,
  scannerOpen,
  enemyDecodedTotal,
  enemyCodonTotal,
  onToggleScanner,
  onSelectPlacement,
  onTrainUnit,
  onCancelQueueItem,
  onStartAgeUpgrade,
  onCancelAgeUpgrade,
  onCenterNexus,
  onExitBattle,
}: CommandHudProps) {
  const age: AgeTier = hud?.age ?? 1;
  const ageMod = playerParticipant.profile.ages[age];
  const resources: ResourceCost = hud?.resources ?? { biomass: 0, ore: 0, aether: 0 };
  const nextAgeInfo = useMemo(
    () => getNextAgeUpgradeInfo(playerParticipant.profile, age),
    [playerParticipant.profile, age]
  );

  const singleUnit = hud && hud.selectedUnits.length === 1 ? hud.selectedUnits[0] : null;
  const multiUnits = hud && hud.selectedUnits.length > 1 ? hud.selectedUnits : null;
  const selectedBuilding = hud?.selectedBuilding ?? null;

  const groupedSummary = useMemo(() => {
    if (!multiUnits) return [];
    const map = new Map<string, { name: string; unitClass: UnitClass; count: number }>();
    for (const u of multiUnits) {
      const entry = map.get(u.unitClass);
      if (entry) entry.count++;
      else map.set(u.unitClass, { name: u.name, unitClass: u.unitClass, count: 1 });
    }
    return Array.from(map.values());
  }, [multiUnits]);

  const trainableUnits: readonly UnitClass[] =
    selectedBuilding && selectedBuilding.isConstructed
      ? TRAINABLE_UNITS_BY_BUILDING[selectedBuilding.buildingClass]
      : [];

  const showTrainGrid = selectedBuilding !== null && selectedBuilding.isConstructed && trainableUnits.length > 0;
  const popAtCap = hud ? hud.popUsed >= hud.popCap : false;

  const canStartAge =
    Boolean(hud?.hasConstructedNexus) &&
    !hud?.ageUpgrade &&
    nextAgeInfo !== null &&
    canAfford(resources, nextAgeInfo.cost);

  return (
    <>
      {/* Top Tactical Resource & DNA Bar */}
      <header className="pointer-events-none absolute top-0 left-0 right-0 z-20 flex h-12 items-center justify-between gap-4 border-b border-slate-800/90 bg-[#090C12]/94 px-4 backdrop-blur">
        {/* Zone 1: Faction & Current Age */}
        <div className="pointer-events-auto flex items-center gap-3 min-w-0 shrink-0">
          <span
            className="h-3 w-3 shrink-0 rounded-xs"
            style={{ backgroundColor: playerParticipant.teamColor }}
          />
          <span className="font-display text-sm font-bold tracking-wide text-slate-50 truncate max-w-44">
            {hud?.playerFactionName ?? playerParticipant.profile.factionName}
          </span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="text-xs font-semibold text-amber-300 whitespace-nowrap">
            Tijdperk {AGE_ROMAN[age]}
          </span>
        </div>

        {/* Zone 2: Live Resources, Population & Active DNA Mutations (Clean Unboxed Metadata) */}
        {hud && (
          <div className="hidden lg:flex items-center gap-3 text-xs font-mono tabular-nums text-slate-200 min-w-0 overflow-hidden">
            <span className="whitespace-nowrap">
              <span className="text-emerald-400">Biomassa</span> {hud.resources.biomass}
            </span>
            <span className="text-slate-700" aria-hidden="true">·</span>
            <span className="whitespace-nowrap">
              <span className="text-slate-300">Erts</span> {hud.resources.ore}
            </span>
            <span className="text-slate-700" aria-hidden="true">·</span>
            <span className="whitespace-nowrap">
              <span className="text-cyan-400">Aether</span> {hud.resources.aether}
            </span>
            <span className="text-slate-700" aria-hidden="true">·</span>
            <span className={`whitespace-nowrap ${popAtCap ? 'text-amber-300 font-semibold' : 'text-slate-200'}`}>
              Pop {hud.popUsed}/{hud.popCap}{popAtCap ? ' (Vol)' : ''}
            </span>
            <span className="text-slate-700" aria-hidden="true">|</span>
            <span className="font-sans text-[11px] text-slate-300 truncate">
              {hud.activeMutations.join(' · ')}
            </span>
          </div>
        )}

        {/* Zone 3: Clock & Navigation Actions */}
        <div className="pointer-events-auto flex items-center gap-2.5 shrink-0">
          {hud && (
            <span className="hidden xl:inline text-xs font-mono tabular-nums text-slate-400 whitespace-nowrap">
              {formatClock(hud.elapsedSeconds)} · {Math.round(hud.zoom * 100)}%
            </span>
          )}
          <button
            type="button"
            onClick={onToggleScanner}
            title="Open of sluit de in-game DNA Scanner (G)"
            className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              scannerOpen
                ? 'border-cyan-400/70 bg-cyan-500/20 text-cyan-100'
                : 'border-slate-700 bg-[#111622] text-slate-200 hover:bg-[#1B2335]'
            }`}
          >
            <Dna className="h-3.5 w-3.5 text-cyan-400" />
            DNA Scanner
            {enemyCodonTotal > 0 && (
              <span className="font-mono text-[10px] tabular-nums text-cyan-300">
                {enemyDecodedTotal}/{enemyCodonTotal}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onCenterNexus}
            title="Centreer camera op Nexus (H of Spatie)"
            className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#111622] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1B2335] transition-colors whitespace-nowrap cursor-pointer"
          >
            <Crosshair className="h-3.5 w-3.5 text-amber-400" />
            Nexus
          </button>
          <button
            type="button"
            onClick={onExitBattle}
            className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#111622] px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-[#1B2335] transition-colors whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            DNA-Lab
          </button>
        </div>
      </header>

      {/* Active Placement Mode Banner */}
      {placementBuilding && (
        <div className="pointer-events-auto absolute top-14 left-1/2 z-20 -translate-x-1/2 flex items-center gap-3 rounded border border-emerald-500/50 bg-[#0B1218]/95 px-4 py-2 text-xs text-slate-100 shadow-lg backdrop-blur">
          <Hammer className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span className="whitespace-nowrap">
            Plaatsing actief: <strong className="text-emerald-300">{ageMod.buildings[placementBuilding].name}</strong> — Linksklik op vrij terrein · Rechtsklik of Esc om te annuleren
          </span>
          <button
            type="button"
            onClick={() => onSelectPlacement(null)}
            className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300 hover:text-white cursor-pointer whitespace-nowrap"
          >
            Annuleer
          </button>
        </div>
      )}

      {/* Age Evolution Mutation Toast */}
      {hud?.mutationToast && !placementBuilding && (
        <div className="pointer-events-none absolute top-15 left-1/2 z-20 -translate-x-1/2 rounded border border-amber-400/50 bg-[#0C111C]/95 px-5 py-2.5 text-center shadow-lg backdrop-blur">
          <div className="font-display text-sm font-bold text-amber-300">
            {hud.mutationToast.title}
          </div>
          <div className="text-xs text-slate-200 mt-0.5">
            {hud.mutationToast.detail}
          </div>
        </div>
      )}

      {/* Genetic Fog of War Codon Decode Notification */}
      {hud?.decodeToast && !placementBuilding && (
        <button
          type="button"
          onClick={() => {
            if (!scannerOpen) onToggleScanner();
          }}
          className={`pointer-events-auto absolute left-1/2 z-20 -translate-x-1/2 flex items-center gap-2.5 rounded border border-cyan-400/55 bg-[#09131E]/95 px-4 py-2 shadow-lg backdrop-blur hover:border-cyan-300 transition-colors cursor-pointer ${
            hud.mutationToast ? 'top-32' : 'top-15'
          }`}
        >
          <Dna className="h-4 w-4 text-cyan-400 shrink-0" />
          <div className="text-left">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-200 whitespace-nowrap">
              <span
                className="h-2 w-2 rounded-xs shrink-0"
                style={{ backgroundColor: hud.decodeToast.teamColor }}
              />
              <span>{hud.decodeToast.message}</span>
            </div>
            <div className="text-[11px] text-slate-400">
              {hud.decodeToast.factionName} · Klik om DNA Scanner (G) te openen
            </div>
          </div>
        </button>
      )}

      {/* Compact Resource Strip on Narrow Screens */}
      {hud && (
        <div className="pointer-events-none absolute top-12 left-0 right-0 z-10 flex lg:hidden items-center justify-center gap-3 border-b border-slate-800/80 bg-[#090C12]/90 px-3 py-1 text-[11px] font-mono tabular-nums text-slate-200">
          <span className="text-emerald-400">B:{hud.resources.biomass}</span>
          <span className="text-slate-300">E:{hud.resources.ore}</span>
          <span className="text-cyan-400">A:{hud.resources.aether}</span>
          <span className={popAtCap ? 'text-amber-300 font-semibold' : 'text-slate-200'}>
            Pop {hud.popUsed}/{hud.popCap}
          </span>
        </div>
      )}

      {/* Age of Empires-Style Bottom Command Dock */}
      <section
        aria-label="Commando-interface"
        className="pointer-events-auto absolute bottom-3 left-3 right-52 z-20 max-w-4xl rounded-md border border-slate-800 bg-[#0B0F18]/94 backdrop-blur"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-slate-800/90">
          {/* Column 1: Selection & Production Queue Inspector */}
          <div className="md:col-span-4 p-3 min-h-[124px] flex flex-col justify-between gap-2">
            {singleUnit && (
              <div className="flex items-start gap-3">
                <SpriteCanvas
                  surface={playerSprites.units[singleUnit.unitClass]}
                  size={50}
                  className="shrink-0 rounded bg-[#111622] border border-slate-800"
                />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100 truncate">
                      {singleUnit.name}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {singleUnit.hp}/{singleUnit.maxHp} HP
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-xs bg-slate-800">
                    <div
                      className="h-full bg-emerald-400"
                      style={{ width: `${Math.round((singleUnit.hp / singleUnit.maxHp) * 100)}%` }}
                    />
                  </div>
                  {singleUnit.unitClass === 'worker' ? (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-slate-300">
                        <span className="truncate">
                          {formatWorkerOrder(singleUnit.order, singleUnit.carryKind)}
                        </span>
                        <span className="font-mono tabular-nums text-slate-400 whitespace-nowrap">
                          Lading {singleUnit.carryAmount}/{singleUnit.carryCapacity}
                        </span>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-xs bg-slate-800">
                        <div
                          className={
                            singleUnit.carryKind === 'aether'
                              ? 'h-full bg-cyan-400'
                              : singleUnit.carryKind === 'ore'
                              ? 'h-full bg-slate-300'
                              : 'h-full bg-emerald-400'
                          }
                          style={{
                            width: `${
                              singleUnit.carryCapacity > 0
                                ? Math.min(100, Math.round((singleUnit.carryAmount / singleUnit.carryCapacity) * 100))
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-0.5 text-[11px] font-mono tabular-nums text-slate-400">
                      <div>
                        Snelheid {singleUnit.speed} · Zicht {singleUnit.visionTiles}t
                      </div>
                      {singleUnit.stealthed ? (
                        <div className="text-violet-300 font-sans">Gecamoufleerd (Nox Hinderlaag)</div>
                      ) : singleUnit.order === 'attack' ? (
                        <div className="text-rose-300 font-sans">In gevecht · Valt doel aan</div>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>
            )}

            {multiUnits && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-100">
                    {multiUnits.length} eenheden geselecteerd
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {hud?.hasWorkerSelected ? 'Rechtsklik: Oogst/Bouw/Aanval' : 'Rechtsklik: Verplaats / Aanval'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {groupedSummary.map((g) => (
                    <div
                      key={g.unitClass}
                      className="flex items-center gap-1.5 rounded border border-slate-800 bg-[#111622] px-2 py-1"
                    >
                      <SpriteCanvas surface={playerSprites.units[g.unitClass]} size={24} />
                      <span className="text-[11px] font-mono tabular-nums text-slate-200 whitespace-nowrap">
                        {g.count}× {g.name}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedBuilding && (
              <div className="space-y-2">
                <div className="flex items-start gap-2.5">
                  <SpriteCanvas
                    surface={playerSprites.buildings[selectedBuilding.buildingClass]}
                    size={46}
                    className="shrink-0 rounded bg-[#111622] border border-slate-800"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {selectedBuilding.name}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap">
                        {selectedBuilding.hp}/{selectedBuilding.maxHp}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-xs bg-slate-800">
                      <div
                        className={selectedBuilding.isConstructed ? 'h-full bg-emerald-400' : 'h-full bg-amber-400'}
                        style={{
                          width: `${Math.round((selectedBuilding.hp / selectedBuilding.maxHp) * 100)}%`,
                        }}
                      />
                    </div>
                    {!selectedBuilding.isConstructed ? (
                      <div className="text-[11px] font-mono tabular-nums text-amber-300">
                        In aanbouw · {Math.round(selectedBuilding.buildProgress * 100)}%
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-400">
                        {trainableUnits.length > 0
                          ? 'Rechtsklik kaart: Verzamelpunt instellen'
                          : `Zicht ${selectedBuilding.visionTiles}t · Operationeel`}
                      </div>
                    )}
                  </div>
                </div>

                {/* Live Training Queue with Progress Bar */}
                {selectedBuilding.isConstructed && selectedBuilding.trainQueue.length > 0 && (
                  <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-200 truncate">
                        Traint: <strong>{selectedBuilding.trainQueue[0].name}</strong>
                      </span>
                      <span className="font-mono tabular-nums text-slate-400 whitespace-nowrap">
                        {selectedBuilding.blockedByPop
                          ? 'Wacht op Pop'
                          : `${Math.round(selectedBuilding.trainQueue[0].progress * 100)}% (${selectedBuilding.trainQueue[0].remainingSeconds}s)`}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-xs bg-slate-800">
                      <div
                        className={selectedBuilding.blockedByPop ? 'h-full bg-amber-400' : 'h-full bg-cyan-400'}
                        style={{ width: `${Math.round(selectedBuilding.trainQueue[0].progress * 100)}%` }}
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      {selectedBuilding.trainQueue.map((item, idx) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => onCancelQueueItem(selectedBuilding.id, item.id)}
                          title={`Annuleer ${item.name} (100% teruggave)`}
                          className="group relative flex h-7 w-7 items-center justify-center rounded border border-slate-700 bg-[#111622] hover:border-rose-500 cursor-pointer"
                        >
                          <SpriteCanvas surface={playerSprites.units[item.unitClass]} size={20} />
                          {idx === 0 && (
                            <span className="sr-only">Actief in wachtrij</span>
                          )}
                          <span className="absolute inset-0 hidden items-center justify-center rounded bg-rose-950/80 text-rose-200 group-hover:flex">
                            <X className="h-3.5 w-3.5" />
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {!singleUnit && !multiUnits && !selectedBuilding && (
              <div className="flex flex-col justify-between h-full gap-1.5">
                <div className="text-xs font-semibold text-slate-200">
                  Genetische Economie — Tijdperk {AGE_ROMAN[age]}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-400 space-y-0.5">
                  <div>Oogstsnelheid ×{ageMod.gatherRateMult.toFixed(2)} · Draagcap {Math.max(6, Math.round(10 + ageMod.carryCapacityBonus))}</div>
                  <div>Bouwsnelheid ×{ageMod.buildSpeedMult.toFixed(2)} · Upgrade-kosten ×{ageMod.ageUpgradeCostMult.toFixed(2)}</div>
                </div>
                <div className="text-[11px] text-slate-400">
                  Selecteer werkers om te oogsten/bouwen of selecteer Nexus/Kazerne om te trainen.
                </div>
              </div>
            )}
          </div>

          {/* Column 2: Command Grid (Build Blueprints OR Unit Training Buttons) */}
          <div className="md:col-span-5 p-3 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-200">
                {showTrainGrid ? 'Eenheden Trainen' : 'Gebouwen Plaatsen'}
              </span>
              <span className="text-[11px] text-slate-400 whitespace-nowrap">
                {showTrainGrid
                  ? `Wachtrij ${selectedBuilding?.trainQueue.length ?? 0}/5`
                  : 'Sneltoets 1-5 · Groen = vrij'}
              </span>
            </div>

            {showTrainGrid && selectedBuilding ? (
              <div className="grid grid-cols-3 gap-2">
                {trainableUnits.map((uClass) => {
                  const bp = ageMod.units[uClass];
                  const unlockAge = getUnitUnlockAge(bp);
                  const locked = age < unlockAge;
                  const affordable = canAfford(resources, bp.cost);
                  const queueFull = selectedBuilding.trainQueue.length >= 5;
                  const queuedCount = selectedBuilding.trainQueue.filter((q) => q.unitClass === uClass).length;
                  const disabled = locked || !affordable || queueFull;

                  return (
                    <button
                      key={uClass}
                      type="button"
                      disabled={disabled}
                      onClick={() => onTrainUnit(selectedBuilding.id, uClass)}
                      title={`${bp.name} (${bp.roleLabel}) — ${bp.countersText}`}
                      className={`flex flex-col items-start gap-1 rounded border p-2 text-left transition-colors ${
                        disabled
                          ? 'border-slate-800/80 bg-[#0D111A] opacity-55 cursor-not-allowed'
                          : 'border-slate-700 bg-[#121826] hover:border-cyan-400/70 hover:bg-[#172033] cursor-pointer'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <SpriteCanvas surface={playerSprites.units[uClass]} size={26} />
                        {queuedCount > 0 ? (
                          <span className="text-[11px] font-mono tabular-nums font-semibold text-cyan-300">
                            ×{queuedCount}
                          </span>
                        ) : locked ? (
                          <Lock className="h-3.5 w-3.5 text-slate-500" />
                        ) : (
                          <span className="text-[10px] font-mono tabular-nums text-slate-400">
                            {Math.round(bp.trainTime)}s
                          </span>
                        )}
                      </div>
                      <div className="w-full text-xs font-semibold text-slate-100 truncate">
                        {bp.name}
                      </div>
                      <CostRow cost={bp.cost} resources={resources} />
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="grid grid-cols-5 gap-1.5">
                {BUILDING_ORDER.map((bClass) => {
                  const bp = ageMod.buildings[bClass];
                  const unlockAge = getBuildingUnlockAge(bp);
                  const locked = age < unlockAge;
                  const affordable = canAfford(resources, bp.cost);
                  const isActive = placementBuilding === bClass;

                  return (
                    <button
                      key={bClass}
                      type="button"
                      disabled={locked}
                      onClick={() => onSelectPlacement(isActive ? null : bClass)}
                      title={
                        locked
                          ? `${bp.name} — Beschikbaar vanaf Tijdperk ${AGE_ROMAN[unlockAge]}`
                          : `${bp.name} (${bp.roleLabel}) — Sneltoets ${BUILDING_HOTKEYS[bClass]}`
                      }
                      className={`flex flex-col items-start gap-1 rounded border p-1.5 text-left transition-colors ${
                        isActive
                          ? 'border-emerald-400 bg-emerald-950/50 cursor-pointer'
                          : locked
                          ? 'border-slate-800/80 bg-[#0D111A] opacity-50 cursor-not-allowed'
                          : affordable
                          ? 'border-slate-700 bg-[#121826] hover:border-slate-500 hover:bg-[#192235] cursor-pointer'
                          : 'border-slate-800 bg-[#0F141F] opacity-75 hover:border-slate-700 cursor-pointer'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between">
                        <SpriteCanvas surface={playerSprites.buildings[bClass]} size={24} />
                        {locked ? (
                          <span className="text-[10px] font-mono text-amber-400">
                            T{AGE_ROMAN[unlockAge]}
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono text-slate-500">
                            {BUILDING_HOTKEYS[bClass]}
                          </span>
                        )}
                      </div>
                      <div className="w-full text-[11px] font-semibold text-slate-100 truncate">
                        {bp.name}
                      </div>
                      <CostRow cost={bp.cost} resources={resources} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Column 3: Tijdperk I -> IV Evolution Upgrade */}
          <div className="md:col-span-3 p-3 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-semibold text-slate-200 whitespace-nowrap">
                Tijdperk-Evolutie
              </span>
              <span className="text-[11px] font-mono text-amber-300 whitespace-nowrap">
                {AGE_ROMAN[age]} / IV
              </span>
            </div>

            {hud?.ageUpgrade ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-amber-300 font-medium">
                    Naar Tijdperk {AGE_ROMAN[hud.ageUpgrade.targetAge]}
                  </span>
                  <span className="font-mono tabular-nums text-slate-300">
                    {Math.round(hud.ageUpgrade.progress * 100)}% ({hud.ageUpgrade.remainingSeconds}s)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-xs bg-slate-800">
                  <div
                    className="h-full bg-amber-400"
                    style={{ width: `${Math.round(hud.ageUpgrade.progress * 100)}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={onCancelAgeUpgrade}
                  className="w-full rounded border border-slate-700 bg-[#121826] px-2.5 py-1 text-[11px] text-slate-300 hover:border-rose-500 hover:text-rose-200 cursor-pointer whitespace-nowrap"
                >
                  Annuleer upgrade
                </button>
              </div>
            ) : nextAgeInfo ? (
              <div className="space-y-1.5">
                <p className="text-[11px] text-slate-400 leading-snug line-clamp-2">
                  {nextAgeInfo.unlockSummary}
                </p>
                <CostRow cost={nextAgeInfo.cost} resources={resources} />
                <button
                  type="button"
                  disabled={!canStartAge}
                  onClick={onStartAgeUpgrade}
                  className={`flex w-full items-center justify-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    canStartAge
                      ? 'border-amber-400/70 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25 cursor-pointer'
                      : 'border-slate-800 bg-[#101520] text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <ArrowUpCircle className="h-3.5 w-3.5 shrink-0" />
                  Naar Tijdperk {AGE_ROMAN[nextAgeInfo.targetAge]}
                </button>
              </div>
            ) : (
              <div className="space-y-1">
                <div className="text-xs font-semibold text-amber-300">
                  Maximale Evolutie
                </div>
                <p className="text-[11px] text-slate-400 leading-snug">
                  Alle Pos0, Pos1 en latente Pos2-genen zijn volledig actief.
                </p>
              </div>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
