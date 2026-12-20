import { useMemo } from 'react';
import { ArrowLeft, ArrowUpCircle, Crosshair, Dna, Hammer, Lock, X } from 'lucide-react';
import {
  AGE_LABELS,
  AGE_ROMAN,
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
import {
  EntityPortrait25D,
  HeraldicCrest,
  ResourceCostInline,
  ResourceIcon,
  SpriteCanvas,
} from './DnaInspector';

const BUILDING_ORDER: readonly BuildingClass[] = ['house', 'barracks', 'tower', 'nexus', 'fort'];
const BUILDING_HOTKEYS: Record<BuildingClass, string> = {
  house: '1',
  barracks: '2',
  tower: '3',
  nexus: '4',
  fort: '5',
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
      carryKind === 'biomass'
        ? 'Biomassa'
        : carryKind === 'ore'
        ? 'Erts'
        : carryKind === 'aether'
        ? 'Aether'
        : 'Grondstof';
    return `Oogst ${label}`;
  }
  if (order === 'return') return 'Levert in bij Nexus';
  if (order === 'build') return 'Bouwt fundering';
  if (order === 'move') return 'Onderweg';
  return 'In afwachting';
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

  const showTrainGrid =
    selectedBuilding !== null && selectedBuilding.isConstructed && trainableUnits.length > 0;
  const popAtCap = hud ? hud.popUsed >= hud.popCap : false;

  const canStartAge =
    Boolean(hud?.hasConstructedNexus) &&
    !hud?.ageUpgrade &&
    nextAgeInfo !== null &&
    canAfford(resources, nextAgeInfo.cost);

  return (
    <>
      {/* Top Tactical Resource & Command Bar (Fixed Overlay Above Canvas) */}
      <header className="pointer-events-none rts-topbar fixed top-0 left-0 right-0 z-20 flex h-12 items-center justify-between gap-4 px-4">
        {/* Zone 1: Heraldic Crest, Faction Name & Current Era */}
        <div className="pointer-events-auto flex items-center gap-2.5 min-w-0 shrink-0">
          <HeraldicCrest
            profile={playerParticipant.profile}
            teamColor={playerParticipant.teamColor}
            size={28}
          />
          <span className="font-display text-sm font-bold tracking-wide text-[#F3F4F6] truncate max-w-44">
            {hud?.playerFactionName ?? playerParticipant.profile.factionName}
          </span>
          <span className="text-[#475569]" aria-hidden="true">·</span>
          <span className="font-mono text-xs font-semibold text-[#E5B869] whitespace-nowrap">
            Tijdperk {AGE_ROMAN[age]} · {AGE_LABELS[age]}
          </span>
        </div>

        {/* Zone 2: Live SVG Resource Counters, Population & Active DNA Mutations */}
        {hud && (
          <div className="hidden lg:flex items-center gap-3.5 text-xs font-mono tabular-nums text-[#F0EADC] min-w-0 overflow-hidden">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title="Biomassa">
              <ResourceIcon kind="biomass" className="w-4 h-4" />
              <span className="text-emerald-300 font-semibold">{hud.resources.biomass}</span>
            </span>
            <span className="text-[#5C4724]" aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title="Erts">
              <ResourceIcon kind="ore" className="w-4 h-4" />
              <span className="text-[#E3D7BF] font-semibold">{hud.resources.ore}</span>
            </span>
            <span className="text-[#5C4724]" aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title="Aether">
              <ResourceIcon kind="aether" className="w-4 h-4" />
              <span className="text-sky-300 font-semibold">{hud.resources.aether}</span>
            </span>
            <span className="text-[#5C4724]" aria-hidden="true">·</span>
            <span
              title="Populatie"
              className={`inline-flex items-center gap-1.5 whitespace-nowrap ${
                popAtCap ? 'text-[#F5D692] font-bold' : 'text-[#D5CBB8]'
              }`}
            >
              <ResourceIcon kind="pop" className="w-4 h-4" />
              <span>
                {hud.popUsed}/{hud.popCap}
                {popAtCap ? ' (Vol)' : ''}
              </span>
            </span>
            {hud.activeMutations.length > 0 && (
              <>
                <span className="text-[#5C4724]" aria-hidden="true">|</span>
                <span className="font-sans text-[11px] text-[#B5A992] truncate">
                  {hud.activeMutations.join(' · ')}
                </span>
              </>
            )}
          </div>
        )}

        {/* Zone 3: Clock & Tactical Actions */}
        <div className="pointer-events-auto flex items-center gap-2 shrink-0">
          {hud && (
            <span className="hidden xl:inline text-xs font-mono tabular-nums text-[#9A907D] whitespace-nowrap mr-1">
              {formatClock(hud.elapsedSeconds)} · {Math.round(hud.zoom * 100)}%
            </span>
          )}
          <button
            type="button"
            onClick={onToggleScanner}
            title="Open of sluit de in-game DNA Scanner (G)"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
              scannerOpen ? 'rts-subpanel-active text-[#F5D692]' : 'rts-btn'
            }`}
          >
            <Dna className="h-3.5 w-3.5 text-[#D9AE5F]" />
            DNA Scanner
            {enemyCodonTotal > 0 && (
              <span className="font-mono text-[10px] tabular-nums text-[#E8C074]">
                {enemyDecodedTotal}/{enemyCodonTotal}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onCenterNexus}
            title="Centreer camera op Nexus (H of Spatie)"
            className="rts-btn inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer"
          >
            <Crosshair className="h-3.5 w-3.5 text-[#D9AE5F]" />
            Nexus
          </button>
          <button
            type="button"
            onClick={onExitBattle}
            className="rts-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Oorlogskamer
          </button>
        </div>
      </header>

      {/* Active Placement Mode Banner */}
      {placementBuilding && (
        <div className="pointer-events-auto rts-panel-elevated absolute top-14 left-1/2 z-20 -translate-x-1/2 flex items-center gap-3 px-4 py-2 text-xs text-[#F0EADC] shadow-xl">
          <Hammer className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span className="whitespace-nowrap">
            Plaatsing actief:{' '}
            <strong className="text-[#F5D692]">{ageMod.buildings[placementBuilding].name}</strong> — Linksklik op vrij terrein · Rechtsklik of Esc om te annuleren
          </span>
          <button
            type="button"
            onClick={() => onSelectPlacement(null)}
            className="rts-btn px-2.5 py-0.5 text-[11px] cursor-pointer whitespace-nowrap"
          >
            Annuleer
          </button>
        </div>
      )}

      {/* Age Evolution Mutation Toast */}
      {hud?.mutationToast && !placementBuilding && (
        <div className="pointer-events-none rts-panel-elevated absolute top-15 left-1/2 z-20 -translate-x-1/2 px-5 py-2.5 text-center shadow-xl">
          <div className="font-display text-sm font-bold text-[#F5D692]">
            {hud.mutationToast.title}
          </div>
          <div className="text-xs text-[#D5CBB8] mt-0.5">{hud.mutationToast.detail}</div>
        </div>
      )}

      {/* Genetic Fog of War Codon Decode Notification */}
      {hud?.decodeToast && !placementBuilding && (
        <button
          type="button"
          onClick={() => {
            if (!scannerOpen) onToggleScanner();
          }}
          className={`pointer-events-auto rts-panel-elevated absolute left-1/2 z-20 -translate-x-1/2 flex items-center gap-2.5 px-4 py-2 shadow-xl cursor-pointer ${
            hud.mutationToast ? 'top-32' : 'top-15'
          }`}
        >
          <Dna className="h-4 w-4 text-[#D9AE5F] shrink-0" />
          <div className="text-left">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F5D692] whitespace-nowrap">
              <span
                className="h-2 w-2 shrink-0 rotate-45"
                style={{ backgroundColor: hud.decodeToast.teamColor }}
              />
              <span>{hud.decodeToast.message}</span>
            </div>
            <div className="text-[11px] text-[#9A907D]">
              {hud.decodeToast.factionName} · Klik om DNA Scanner (G) te openen
            </div>
          </div>
        </button>
      )}

      {/* Compact SVG Resource Strip on Narrow Screens */}
      {hud && (
        <div className="pointer-events-none absolute top-12 left-0 right-0 z-10 flex lg:hidden items-center justify-center gap-4 border-b border-[#5C4724]/50 bg-[#0B0D11]/95 px-3 py-1 text-[11px] font-mono tabular-nums text-[#F0EADC]">
          <span className="inline-flex items-center gap-1 text-emerald-300">
            <ResourceIcon kind="biomass" className="w-3.5 h-3.5" />
            {hud.resources.biomass}
          </span>
          <span className="inline-flex items-center gap-1 text-[#E3D7BF]">
            <ResourceIcon kind="ore" className="w-3.5 h-3.5" />
            {hud.resources.ore}
          </span>
          <span className="inline-flex items-center gap-1 text-sky-300">
            <ResourceIcon kind="aether" className="w-3.5 h-3.5" />
            {hud.resources.aether}
          </span>
          <span
            className={`inline-flex items-center gap-1 ${
              popAtCap ? 'text-[#F5D692] font-semibold' : 'text-[#D5CBB8]'
            }`}
          >
            <ResourceIcon kind="pop" className="w-3.5 h-3.5" />
            {hud.popUsed}/{hud.popCap}
          </span>
        </div>
      )}

      {/* Bottom Command Dock (Fixed Overlay Above Battlefield Canvas) */}
      <section
        aria-label="Commando-interface"
        className="pointer-events-auto rts-panel-elevated fixed bottom-3 left-3 right-52 z-20 max-w-4xl shadow-2xl"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-[#E5B869]/25">
          {/* Column 1: Large 2.5D Portrait & Selection / Production Queue Inspector */}
          <div className="md:col-span-4 p-3 min-h-[136px] flex flex-col justify-between gap-2">
            {singleUnit && (
              <div className="flex items-start gap-3">
                <div className="rts-subpanel p-0.5 shrink-0">
                  <EntityPortrait25D
                    profile={playerParticipant.profile}
                    teamColor={playerParticipant.teamColor}
                    age={age}
                    unitClass={singleUnit.unitClass}
                    stealthed={singleUnit.stealthed}
                    size={86}
                  />
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-display text-xs font-bold text-[#F0EADC] truncate">
                      {singleUnit.name}
                    </span>
                    <span className="text-[10px] font-mono tabular-nums text-[#B5A992] whitespace-nowrap">
                      {singleUnit.hp}/{singleUnit.maxHp}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden bg-[#07090C] border border-[#5C4724]/55">
                    <div
                      className="h-full bg-emerald-400"
                      style={{ width: `${Math.round((singleUnit.hp / singleUnit.maxHp) * 100)}%` }}
                    />
                  </div>
                  {singleUnit.unitClass === 'worker' ? (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-[#D5CBB8]">
                        <span className="truncate">
                          {formatWorkerOrder(singleUnit.order, singleUnit.carryKind)}
                        </span>
                        <span className="font-mono tabular-nums text-[#9A907D] whitespace-nowrap">
                          {singleUnit.carryAmount}/{singleUnit.carryCapacity}
                        </span>
                      </div>
                      <div className="h-1 w-full overflow-hidden bg-[#07090C] border border-[#5C4724]/45">
                        <div
                          className={
                            singleUnit.carryKind === 'aether'
                              ? 'h-full bg-sky-400'
                              : singleUnit.carryKind === 'ore'
                              ? 'h-full bg-[#D8C9AA]'
                              : 'h-full bg-emerald-400'
                          }
                          style={{
                            width: `${
                              singleUnit.carryCapacity > 0
                                ? Math.min(
                                    100,
                                    Math.round((singleUnit.carryAmount / singleUnit.carryCapacity) * 100)
                                  )
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-0.5 text-[11px] font-mono tabular-nums text-[#9A907D]">
                      <div>
                        Snelheid {singleUnit.speed} · Zicht {singleUnit.visionTiles}t
                      </div>
                      {singleUnit.stealthed ? (
                        <div className="text-violet-300 font-sans">Gecamoufleerd (Nox)</div>
                      ) : singleUnit.order === 'attack' ? (
                        <div className="text-rose-300 font-sans">In gevecht · Valt doel aan</div>
                      ) : (
                        <div className="text-[#857C6C] font-sans">Gereed voor bevelen</div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {multiUnits && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-display font-bold text-[#F0EADC]">
                    {multiUnits.length} eenheden
                  </span>
                  <span className="text-[10px] text-[#9A907D] truncate">
                    {hud?.hasWorkerSelected ? 'Rechtsklik: Oogst / Bouw' : 'Rechtsklik: Verplaats / Aanval'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {groupedSummary.map((g) => (
                    <div
                      key={g.unitClass}
                      className="rts-subpanel flex items-center gap-1.5 px-2 py-1"
                    >
                      <SpriteCanvas surface={playerSprites.units[g.unitClass]} size={24} />
                      <span className="text-[11px] font-mono tabular-nums text-[#F0EADC] whitespace-nowrap">
                        {g.count}× {g.name}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedBuilding && (
              <div className="space-y-2">
                <div className="flex items-start gap-3">
                  <div className="rts-subpanel p-0.5 shrink-0">
                    <EntityPortrait25D
                      profile={playerParticipant.profile}
                      teamColor={playerParticipant.teamColor}
                      age={age}
                      buildingClass={selectedBuilding.buildingClass}
                      isConstructed={selectedBuilding.isConstructed}
                      buildProgress={selectedBuilding.buildProgress}
                      size={84}
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-display text-xs font-bold text-[#F0EADC] truncate">
                        {selectedBuilding.name}
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-[#B5A992] whitespace-nowrap">
                        {selectedBuilding.hp}/{selectedBuilding.maxHp}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden bg-[#07090C] border border-[#5C4724]/55">
                      <div
                        className={selectedBuilding.isConstructed ? 'h-full bg-emerald-400' : 'h-full bg-[#D9AE5F]'}
                        style={{
                          width: `${Math.round((selectedBuilding.hp / selectedBuilding.maxHp) * 100)}%`,
                        }}
                      />
                    </div>
                    {!selectedBuilding.isConstructed ? (
                      <div className="text-[11px] font-mono tabular-nums text-[#E8C074]">
                        In aanbouw · {Math.round(selectedBuilding.buildProgress * 100)}%
                      </div>
                    ) : (
                      <div className="text-[11px] text-[#9A907D] leading-snug">
                        {trainableUnits.length > 0
                          ? 'Rechtsklik kaart: Verzamelpunt'
                          : `Zicht ${selectedBuilding.visionTiles}t · Operationeel`}
                      </div>
                    )}
                  </div>
                </div>

                {/* Live Training Queue with Progress Bar */}
                {selectedBuilding.isConstructed && selectedBuilding.trainQueue.length > 0 && (
                  <div className="space-y-1.5 pt-1.5 border-t border-[#5C4724]/45">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#E6DEC8] truncate">
                        Traint: <strong>{selectedBuilding.trainQueue[0].name}</strong>
                      </span>
                      <span className="font-mono tabular-nums text-[#D9AE5F] whitespace-nowrap">
                        {selectedBuilding.blockedByPop
                          ? 'Wacht op Pop'
                          : `${Math.round(selectedBuilding.trainQueue[0].progress * 100)}% (${selectedBuilding.trainQueue[0].remainingSeconds}s)`}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden bg-[#07090C] border border-[#5C4724]/55">
                      <div
                        className={selectedBuilding.blockedByPop ? 'h-full bg-amber-400' : 'h-full bg-[#D9AE5F]'}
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
                          className="rts-subpanel group relative flex h-7 w-7 items-center justify-center cursor-pointer"
                        >
                          <SpriteCanvas surface={playerSprites.units[item.unitClass]} size={20} />
                          {idx === 0 && <span className="sr-only">Actief in wachtrij</span>}
                          <span className="absolute inset-0 hidden items-center justify-center bg-rose-950/85 text-rose-200 group-hover:flex">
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
              <div className="flex items-center gap-3 h-full">
                <HeraldicCrest
                  profile={playerParticipant.profile}
                  teamColor={playerParticipant.teamColor}
                  size={64}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-display text-xs font-bold text-[#F0EADC]">
                    Genetische Economie · T{AGE_ROMAN[age]}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-[#B5A992] space-y-0.5">
                    <div>
                      Oogst ×{ageMod.gatherRateMult.toFixed(2)} · Cap{' '}
                      {Math.max(6, Math.round(10 + ageMod.carryCapacityBonus))}
                    </div>
                    <div>
                      Bouw ×{ageMod.buildSpeedMult.toFixed(2)} · Evolutie ×
                      {ageMod.ageUpgradeCostMult.toFixed(2)}
                    </div>
                  </div>
                  <div className="text-[10px] text-[#857C6C]">
                    Selecteer een eenheid of gebouw voor tactische bevelen.
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Column 2: Command Grid (Build Blueprints OR Unit Training with SVG Costs) */}
          <div className="md:col-span-5 p-3 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-xs font-bold text-[#E6DEC8]">
                {showTrainGrid ? 'Eenheden Trainen' : 'Gebouwen Plaatsen'}
              </span>
              <span className="text-[10px] font-mono text-[#9A907D] whitespace-nowrap">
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
                  const queuedCount = selectedBuilding.trainQueue.filter(
                    (q) => q.unitClass === uClass
                  ).length;
                  const disabled = locked || !affordable || queueFull;

                  return (
                    <button
                      key={uClass}
                      type="button"
                      disabled={disabled}
                      onClick={() => onTrainUnit(selectedBuilding.id, uClass)}
                      title={`${bp.name} (${bp.roleLabel}) — ${bp.countersText}`}
                      className={`flex flex-col items-start gap-1 p-2 text-left ${
                        disabled
                          ? 'rts-subpanel opacity-50 cursor-not-allowed'
                          : 'rts-subpanel rts-subpanel-interactive cursor-pointer'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <SpriteCanvas surface={playerSprites.units[uClass]} size={26} />
                        {queuedCount > 0 ? (
                          <span className="text-[11px] font-mono tabular-nums font-bold text-[#F5D692]">
                            ×{queuedCount}
                          </span>
                        ) : locked ? (
                          <Lock className="h-3.5 w-3.5 text-[#756C5C]" />
                        ) : (
                          <span className="text-[10px] font-mono tabular-nums text-[#9A907D]">
                            {Math.round(bp.trainTime)}s
                          </span>
                        )}
                      </div>
                      <div className="w-full text-[11px] font-semibold text-[#F0EADC] truncate">
                        {bp.name}
                      </div>
                      <ResourceCostInline cost={bp.cost} resources={resources} compact />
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
                      className={`flex flex-col items-start gap-1 p-1.5 text-left ${
                        isActive
                          ? 'rts-subpanel-active cursor-pointer'
                          : locked
                          ? 'rts-subpanel opacity-45 cursor-not-allowed'
                          : affordable
                          ? 'rts-subpanel rts-subpanel-interactive cursor-pointer'
                          : 'rts-subpanel opacity-75 cursor-pointer'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between">
                        <SpriteCanvas surface={playerSprites.buildings[bClass]} size={24} />
                        {locked ? (
                          <span className="text-[10px] font-mono text-[#D9AE5F]">
                            T{AGE_ROMAN[unlockAge]}
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono text-[#9A907D]">
                            {BUILDING_HOTKEYS[bClass]}
                          </span>
                        )}
                      </div>
                      <div className="w-full text-[11px] font-semibold text-[#F0EADC] truncate">
                        {bp.name}
                      </div>
                      <ResourceCostInline cost={bp.cost} resources={resources} compact />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Column 3: Tijdperk I -> V Evolution Upgrade */}
          <div className="md:col-span-3 p-3 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-1">
              <span className="font-display text-xs font-bold text-[#F3F4F6] whitespace-nowrap">
                Tijdperk-Evolutie
              </span>
              <span className="text-[11px] font-mono text-[#E5B869] whitespace-nowrap">
                {AGE_ROMAN[age]} / V
              </span>
            </div>

            {hud?.ageUpgrade ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#E5B869] font-semibold">
                    Naar {AGE_LABELS[hud.ageUpgrade.targetAge]}
                  </span>
                  <span className="font-mono tabular-nums text-[#F3F4F6]">
                    {Math.round(hud.ageUpgrade.progress * 100)}% ({hud.ageUpgrade.remainingSeconds}s)
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden bg-[#070A10] border border-[#E5B869]/40">
                  <div
                    className="h-full bg-[#E5B869]"
                    style={{ width: `${Math.round(hud.ageUpgrade.progress * 100)}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={onCancelAgeUpgrade}
                  className="rts-btn w-full px-2.5 py-1 text-[11px] cursor-pointer whitespace-nowrap"
                >
                  Annuleer upgrade
                </button>
              </div>
            ) : nextAgeInfo ? (
              <div className="space-y-1.5">
                <p className="text-[11px] text-[#B8C0CC] leading-snug line-clamp-2">
                  {nextAgeInfo.unlockSummary}
                </p>
                <ResourceCostInline cost={nextAgeInfo.cost} resources={resources} />
                <button
                  type="button"
                  disabled={!canStartAge}
                  onClick={onStartAgeUpgrade}
                  className={`flex w-full items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                    canStartAge ? 'rts-btn-primary cursor-pointer' : 'rts-btn cursor-not-allowed'
                  }`}
                >
                  <ArrowUpCircle className="h-3.5 w-3.5 shrink-0" />
                  Naar {AGE_LABELS[nextAgeInfo.targetAge]} ({AGE_ROMAN[nextAgeInfo.targetAge]})
                </button>
              </div>
            ) : (
              <div className="space-y-1">
                <div className="font-display text-xs font-bold text-[#E5B869]">
                  Modern · Maximale Evolutie
                </div>
                <p className="text-[11px] text-[#A89E8B] leading-snug">
                  Alle Pos0, Pos1 en latente Pos2-genen zijn volledig ontwaakt.
                </p>
              </div>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
