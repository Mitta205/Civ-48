import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpCircle,
  BookOpen,
  Building2,
  Check,
  Coins,
  Crosshair,
  Dna,
  Factory,
  FlaskConical,
  Hammer,
  Handshake,
  Infinity as InfinityIcon,
  Landmark,
  Lock,
  Pause,
  Play,
  Scale,
  Shield,
  Swords,
  Trophy,
  X,
} from 'lucide-react';
import {
  AGE_LABELS,
  AGE_ROMAN,
  AgeTier,
  BuildingCategory,
  BuildingClass,
  GameSpeed,
  MatchParticipant,
  ResourcePool,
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
  houseTierLabel,
} from '../engine/economyAndBuild';
import {
  BuildingDoctrineId,
  getBuildingDoctrines,
  getBuildingLevelName,
  getBuildingUpgradeCost,
  isSpecializableBuilding,
} from '../engine/researchSystem';
import {
  EntityPortrait25D,
  HeraldicCrest,
  ResourceCostInline,
  ResourceIcon,
  SpriteCanvas,
} from './DnaInspector';

const EMPTY_RESOURCES: ResourcePool = {
  food: 0,
  timber: 0,
  stone: 0,
  ore: 0,
  aether: 0,
  materials: 0,
  alloys: 0,
  consumerGoods: 0,
  gold: 0,
  knowledge: 0,
};

interface CategoryTabDef {
  id: BuildingCategory;
  label: string;
  shortLabel: string;
  buildings: readonly BuildingClass[];
}

const BUILD_TABS: readonly CategoryTabDef[] = [
  {
    id: 'citizens',
    label: 'Burgerij',
    shortLabel: 'Burgerij',
    buildings: ['house', 'road', 'nexus', 'monument'],
  },
  {
    id: 'industry',
    label: 'Industrie & Ketens',
    shortLabel: 'Industrie',
    buildings: ['farm', 'lumberCamp', 'quarryMine', 'workshop', 'artisan', 'foundry'],
  },
  {
    id: 'scienceTrade',
    label: 'Wetenschap & Handel',
    shortLabel: 'Handel & Kennis',
    buildings: ['market', 'school'],
  },
  {
    id: 'defense',
    label: 'Defensie',
    shortLabel: 'Defensie',
    buildings: ['barracks', 'tower', 'fort'],
  },
];

const BUILDING_HOTKEYS: Partial<Record<BuildingClass, string>> = {
  house: '1',
  road: '2',
  farm: '3',
  lumberCamp: '4',
  workshop: '5',
  market: '6',
  barracks: '7',
};

const SPEED_OPTIONS: ReadonlyArray<{ speed: GameSpeed; label: string; title: string }> = [
  { speed: 0, label: '0x', title: 'Pauze (P) — Camera, wegen & gebouwen plannen blijft actief' },
  { speed: 1, label: '1x', title: 'Normale snelheid (1x)' },
  { speed: 2, label: '2x', title: 'Versneld (2x)' },
  { speed: 4, label: '4x', title: 'Extra snel (4x)' },
];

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
      carryKind === 'food'
        ? 'Voedsel'
        : carryKind === 'timber'
        ? 'Hout'
        : carryKind === 'stone'
        ? 'Steen'
        : carryKind === 'ore'
        ? 'Erts'
        : carryKind === 'aether'
        ? 'Aether'
        : 'Grondstof';
    return `Oogst ${label}`;
  }
  if (order === 'return') return 'Levert in bij depot';
  if (order === 'build') return 'Bouwt fundering';
  if (order === 'move') return 'Onderweg';
  return 'In afwachting';
}

function getCarryBarClass(carryKind: string | null): string {
  switch (carryKind) {
    case 'food':
      return 'h-full bg-amber-400';
    case 'timber':
      return 'h-full bg-emerald-400';
    case 'stone':
      return 'h-full bg-slate-300';
    case 'ore':
      return 'h-full bg-orange-400';
    case 'aether':
      return 'h-full bg-sky-400';
    default:
      return 'h-full bg-emerald-400';
  }
}

export interface CommandHudProps {
  hud: HudSnapshot | null;
  playerParticipant: MatchParticipant;
  playerSprites: BakedSpriteSet;
  placementBuilding: BuildingClass | null;
  gameSpeed: GameSpeed;
  scannerOpen: boolean;
  techTreeOpen: boolean;
  economyOpen: boolean;
  diplomacyOpen: boolean;
  enemyDecodedTotal: number;
  enemyCodonTotal: number;
  onSetGameSpeed: (speed: GameSpeed) => void;
  onToggleScanner: () => void;
  onToggleTechTree: () => void;
  onToggleEconomy: () => void;
  onToggleDiplomacy: () => void;
  onSelectPlacement: (buildingClass: BuildingClass | null) => void;
  onTrainUnit: (buildingId: number, unitClass: UnitClass) => void;
  onCancelQueueItem: (buildingId: number, queueItemId: number) => void;
  onUpgradeBuilding: (buildingId: number) => void;
  onSetBuildingDoctrine: (buildingId: number, doctrine: BuildingDoctrineId) => void;
  onStartAgeUpgrade: () => void;
  onCancelAgeUpgrade: () => void;
  onCenterNexus: () => void;
  onExitBattle: () => void;
  onSaveBattle: () => void;
  onLoadManualSave: () => void;
  onLoadAutoSave: () => void;
  saveNotice: string;
}

export function CommandHud({
  hud,
  playerParticipant,
  playerSprites,
  placementBuilding,
  gameSpeed,
  scannerOpen,
  techTreeOpen,
  economyOpen,
  diplomacyOpen,
  enemyDecodedTotal,
  enemyCodonTotal,
  onSetGameSpeed,
  onToggleScanner,
  onToggleTechTree,
  onToggleEconomy,
  onToggleDiplomacy,
  onSelectPlacement,
  onTrainUnit,
  onCancelQueueItem,
  onUpgradeBuilding,
  onSetBuildingDoctrine,
  onStartAgeUpgrade,
  onCancelAgeUpgrade,
  onCenterNexus,
  onExitBattle,
  onSaveBattle,
  onLoadManualSave,
  onLoadAutoSave,
  saveNotice,
}: CommandHudProps) {
  const [activeCategory, setActiveCategory] = useState<BuildingCategory>('citizens');
  const [forceBuildMode, setForceBuildMode] = useState(false);
  const [victoryPanelOpen, setVictoryPanelOpen] = useState(false);

  const age: AgeTier = hud?.age ?? 1;
  const ageMod = playerParticipant.profile.ages[age];
  const resources: ResourcePool = hud?.resources ?? EMPTY_RESOURCES;
  const happiness = hud?.happiness ?? 72;

  const nextAgeInfo = useMemo(
    () => getNextAgeUpgradeInfo(playerParticipant.profile, age),
    [playerParticipant.profile, age]
  );

  const singleUnit = hud && hud.selectedUnits.length === 1 ? hud.selectedUnits[0] : null;
  const multiUnits = hud && hud.selectedUnits.length > 1 ? hud.selectedUnits : null;
  const selectedBuilding = hud?.selectedBuilding ?? null;

  // Reset build-mode override whenever selection switches to a new training building
  useEffect(() => {
    setForceBuildMode(false);
  }, [selectedBuilding?.id]);

  // Auto-switch tab when a hotkey picks a building in another category
  useEffect(() => {
    if (!placementBuilding) return;
    const cat = ageMod.buildings[placementBuilding]?.category;
    if (cat) setActiveCategory(cat);
  }, [placementBuilding, ageMod.buildings]);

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

  const canTrainOnSelected =
    selectedBuilding !== null && selectedBuilding.isConstructed && trainableUnits.length > 0;
  const showTrainGrid = canTrainOnSelected && !forceBuildMode;

  const popAtCap = hud ? hud.popUsed >= hud.popCap : false;

  const canStartAge =
    Boolean(hud?.hasConstructedNexus) &&
    !hud?.ageUpgrade &&
    nextAgeInfo !== null &&
    canAfford(resources, nextAgeInfo.cost);

  const currentTab = BUILD_TABS.find((t) => t.id === activeCategory) ?? BUILD_TABS[0];
  const researchedTechCount = hud ? Object.keys(hud.researchedTechs).length : 0;
  const knowledgePerSec = hud?.knowledgePerSec ?? 0;
  const netGoldPerMin = hud?.economyFlow.netGoldPerMin ?? 0;

  const selectedBuildingSpecializable =
    selectedBuilding !== null &&
    selectedBuilding.isConstructed &&
    isSpecializableBuilding(selectedBuilding.buildingClass);
  const selectedBuildingUpgradeCost =
    selectedBuildingSpecializable && selectedBuilding
      ? getBuildingUpgradeCost(selectedBuilding.buildingClass, selectedBuilding.buildingLevel)
      : null;
  const selectedBuildingDoctrines =
    selectedBuildingSpecializable && selectedBuilding
      ? getBuildingDoctrines(selectedBuilding.buildingClass)
      : null;
  const canAffordBuildingUpgrade =
    selectedBuildingUpgradeCost !== null && canAfford(resources, selectedBuildingUpgradeCost);

  const happinessColor =
    happiness >= 75 ? 'text-emerald-300' : happiness >= 50 ? 'text-[#E5B869]' : 'text-rose-400';

  const renderCategoryIcon = (cat: BuildingCategory) => {
    if (cat === 'citizens') return <Building2 className="h-3.5 w-3.5 shrink-0" />;
    if (cat === 'industry') return <Factory className="h-3.5 w-3.5 shrink-0" />;
    if (cat === 'scienceTrade') return <BookOpen className="h-3.5 w-3.5 shrink-0" />;
    return <Shield className="h-3.5 w-3.5 shrink-0" />;
  };

  return (
    <>
      {/* Top Anno-Style 2-Row Resource & Time-Control Bar */}
      <header className="pointer-events-none fixed top-0 left-0 right-0 z-20 flex flex-col border-b border-[#E5B869]/30 bg-[#0B0E14]/95 backdrop-blur-md shadow-xl">
        {/* Row 1: Identity & Era | Right: Time Controls (0x/1x/2x/4x) + Actions */}
        <div className="flex h-10 items-center justify-between gap-3 px-3.5 border-b border-slate-800/80">
          {/* Zone 1: Heraldic Crest, Faction Name & Current Era */}
          <div className="pointer-events-auto flex items-center gap-2 min-w-0">
            <HeraldicCrest
              profile={playerParticipant.profile}
              teamColor={playerParticipant.teamColor}
              size={24}
            />
            <span className="font-display text-sm font-bold tracking-wide text-[#F3F4F6] truncate max-w-44">
              {hud?.playerFactionName ?? playerParticipant.profile.factionName}
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="font-mono text-xs font-semibold text-[#E5B869] whitespace-nowrap">
              Tijdperk {AGE_ROMAN[age]} · {AGE_LABELS[age]}
            </span>
            {hud && hud.activeMutations.length > 0 && (
              <>
                <span className="hidden xl:inline text-slate-700" aria-hidden="true">|</span>
                <span className="hidden xl:inline font-sans text-[11px] text-[#9CA3AF] truncate max-w-64">
                  {hud.activeMutations.join(' · ')}
                </span>
              </>
            )}
          </div>

          {/* Zone 2: Speed Controls (0x, 1x, 2x, 4x) + Clock + Tactical Actions */}
          <div className="pointer-events-auto flex items-center gap-2 shrink-0">
            {/* Game Speed Control Bar */}
            <div
              role="group"
              aria-label="Spelsnelheid"
              className="flex items-center rounded-sm border border-[#E5B869]/35 bg-[#070A10] p-0.5"
            >
              {SPEED_OPTIONS.map((opt) => {
                const active = gameSpeed === opt.speed;
                return (
                  <button
                    key={opt.speed}
                    type="button"
                    onClick={() => onSetGameSpeed(opt.speed)}
                    title={opt.title}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono font-semibold tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? opt.speed === 0
                          ? 'bg-amber-500/25 text-[#FDE68A] border border-amber-400/70'
                          : 'bg-[#E5B869]/25 text-[#F5D692] border border-[#E5B869]/75'
                        : 'text-[#9CA3AF] hover:text-[#F3F4F6] border border-transparent'
                    }`}
                  >
                    {opt.speed === 0 ? (
                      <Pause className="h-3 w-3" />
                    ) : opt.speed === 1 ? (
                      <Play className="h-3 w-3" />
                    ) : null}
                    {opt.speed === 0 ? 'Pauze' : opt.label}
                  </button>
                );
              })}
            </div>

            {hud && (
              <span className="hidden xl:inline text-[11px] font-mono tabular-nums text-[#9CA3AF] whitespace-nowrap px-1">
                {formatClock(hud.elapsedSeconds)} · {Math.round(hud.zoom * 100)}%
              </span>
            )}

            {hud && (
              <button
                type="button"
                onClick={() => setVictoryPanelOpen((prev) => !prev)}
                title="Bekijk voortgang van de 4 Overwinningsroutes"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                  victoryPanelOpen
                    ? 'rts-subpanel-active text-[#F5D692]'
                    : hud.endlessMode
                    ? 'border border-emerald-500/55 bg-emerald-950/45 text-emerald-200'
                    : 'rts-btn'
                }`}
              >
                {hud.endlessMode ? (
                  <InfinityIcon className="h-3.5 w-3.5 text-emerald-300" />
                ) : (
                  <Trophy className="h-3.5 w-3.5 text-[#E5B869]" />
                )}
                <span>{hud.endlessMode ? 'Endless' : 'Routes'}</span>
                {!hud.endlessMode && hud.victoryProgress.length > 0 && (
                  <span className="font-mono text-[10px] tabular-nums text-[#E8C074]">
                    {Math.round(
                      Math.max(...hud.victoryProgress.map((r) => r.progress)) * 100
                    )}
                    %
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onToggleDiplomacy}
              title="Open of sluit DNA-Diplomatiek & Handelsroutes (I)"
              aria-keyshortcuts="I"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                diplomacyOpen
                  ? 'rts-subpanel-active text-[#F5D692]'
                  : (hud?.diplomacy.pendingTributes.length ?? 0) > 0
                  ? 'border border-rose-400/80 bg-rose-950/60 text-rose-100'
                  : (hud?.diplomacy.pendingProposals.length ?? 0) > 0
                  ? 'border border-[#E5B869]/85 bg-amber-950/55 text-[#F5D692]'
                  : 'rts-btn'
              }`}
            >
              <Handshake
                className={`h-3.5 w-3.5 ${
                  (hud?.diplomacy.activeWarCount ?? 0) > 0 ? 'text-rose-400' : 'text-[#E5B869]'
                }`}
              />
              Diplomatie
              {(hud?.diplomacy.pendingTributes.length ?? 0) > 0 ? (
                <span className="font-mono text-[10px] font-bold text-rose-300 animate-pulse">
                  !
                </span>
              ) : (hud?.diplomacy.pendingProposals.length ?? 0) > 0 ? (
                <span className="font-mono text-[10px] font-bold text-[#F5D692] animate-pulse">
                  +{hud?.diplomacy.pendingProposals.length}
                </span>
              ) : (hud?.diplomacy.activeWarCount ?? 0) > 0 ? (
                <span className="font-mono text-[10px] tabular-nums text-rose-300">
                  {hud?.diplomacy.activeWarCount}⚔
                </span>
              ) : (
                <span className="font-mono text-[10px] text-[#9CA3AF]">I</span>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleTechTree}
              title="Open of sluit de DNA-Tech-Tree (T)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                techTreeOpen ? 'rts-subpanel-active text-[#F5D692]' : 'rts-btn'
              }`}
            >
              <FlaskConical className="h-3.5 w-3.5 text-sky-300" />
              Onderzoek
              <span className="font-mono text-[10px] tabular-nums text-[#E8C074]">
                {researchedTechCount}/16
              </span>
            </button>

            <button
              type="button"
              onClick={onToggleScanner}
              title="Open of sluit de in-game DNA Scanner (G)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer ${
                scannerOpen ? 'rts-subpanel-active text-[#F5D692]' : 'rts-btn'
              }`}
            >
              <Dna className="h-3.5 w-3.5 text-[#E5B869]" />
              DNA
              {enemyCodonTotal > 0 && (
                <span className="font-mono text-[10px] tabular-nums text-[#E8C074]">
                  {enemyDecodedTotal}/{enemyCodonTotal}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={onCenterNexus}
              title="Centreer camera op Stadhuis / Nexus (H of Spatie)"
              className="rts-btn inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer"
            >
              <Crosshair className="h-3.5 w-3.5 text-[#E5B869]" />
              Basis
            </button>
            <button
              type="button"
              onClick={onExitBattle}
              className="rts-btn inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Oorlogskamer
            </button>
          </div>
        </div>

        {/* Row 2: Grouped Anno Resource Ribbon (Ruwe Grondstoffen | Verwerkte Goederen | Macro & Stad) */}
        {hud && (
          <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3.5 py-1.5 text-xs font-mono tabular-nums bg-[#0E121B]/95">
            {/* Group 1: Ruwe Grondstoffen */}
            <div className="flex items-center gap-3 min-w-0">
              <span className="hidden 2xl:inline text-[10px] font-sans font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                Ruwe Grondstoffen
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap" title="Voedsel (Boerderij / Bessen)">
                <ResourceIcon kind="food" className="w-3.5 h-3.5" />
                <span className="text-amber-300 font-semibold">{resources.food}</span>
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap" title="Hout (Houthakkerskamp / Bos)">
                <ResourceIcon kind="timber" className="w-3.5 h-3.5" />
                <span className="text-emerald-300 font-semibold">{resources.timber}</span>
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap" title="Steen (Steengroeve)">
                <ResourceIcon kind="stone" className="w-3.5 h-3.5" />
                <span className="text-slate-200 font-semibold">{resources.stone}</span>
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap" title="Erts (Mijn / Ertsader)">
                <ResourceIcon kind="ore" className="w-3.5 h-3.5" />
                <span className="text-orange-300 font-semibold">{resources.ore}</span>
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap" title="Aether (Kristalbron)">
                <ResourceIcon kind="aether" className="w-3.5 h-3.5" />
                <span className="text-sky-300 font-semibold">{resources.aether}</span>
              </span>
            </div>

            <span className="hidden md:inline h-3.5 w-px bg-slate-700/80" aria-hidden="true" />

            {/* Group 2: Verwerkte Goederen */}
            <div className="flex items-center gap-3 min-w-0">
              <span className="hidden 2xl:inline text-[10px] font-sans font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                Verwerkte Goederen
              </span>
              <span
                className="inline-flex items-center gap-1 whitespace-nowrap"
                title="Bouwmaterialen — Werkplaats (Hout + Steen/Erts)"
              >
                <ResourceIcon kind="materials" className="w-3.5 h-3.5" />
                <span className="text-amber-200 font-semibold">{resources.materials}</span>
              </span>
              <span
                className="inline-flex items-center gap-1 whitespace-nowrap"
                title="Legeringen — Smelterij T3+ (Erts + Hout/Aether)"
              >
                <ResourceIcon kind="alloys" className="w-3.5 h-3.5" />
                <span className="text-slate-100 font-semibold">{resources.alloys}</span>
              </span>
              <span
                className="inline-flex items-center gap-1 whitespace-nowrap"
                title="Verbruiksgoederen — Ambacht T2+ (Voedsel + Hout/Aether)"
              >
                <ResourceIcon kind="consumerGoods" className="w-3.5 h-3.5" />
                <span className="text-fuchsia-300 font-semibold">{resources.consumerGoods}</span>
              </span>
            </div>

            <span className="hidden md:inline h-3.5 w-px bg-slate-700/80" aria-hidden="true" />

            {/* Group 3: Goud + Beurs / Kennis / Tevredenheid / Pop */}
            <div className="flex items-center gap-3 min-w-0">
              <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <button
                  type="button"
                  onClick={onToggleEconomy}
                  className="inline-flex items-center gap-1 whitespace-nowrap cursor-pointer hover:text-yellow-200 transition-colors"
                  title="Goud — Belasting uit Woonkwartieren & Markt min Onderhoud · Klik of druk op E voor Beurs"
                >
                  <ResourceIcon kind="gold" className="w-3.5 h-3.5" />
                  <span className="text-yellow-300 font-semibold">{resources.gold}</span>
                  {Math.round(netGoldPerMin) !== 0 && (
                    <span
                      className={`text-[10px] ${
                        netGoldPerMin > 0 ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      ({netGoldPerMin > 0 ? '+' : ''}
                      {Math.round(netGoldPerMin)}/m)
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onToggleEconomy}
                  title="Open of sluit Wereldmarkt & Economie-Dashboard (E)"
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-sans font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    economyOpen ? 'rts-subpanel-active text-[#F5D692]' : 'rts-btn text-[#E5B869]'
                  }`}
                >
                  <Scale className="h-3 w-3 shrink-0" />
                  <span>Beurs</span>
                  <span className="font-mono text-[10px] text-[#9CA3AF]">E</span>
                </button>
              </div>
              <button
                type="button"
                onClick={onToggleTechTree}
                className="inline-flex items-center gap-1 whitespace-nowrap cursor-pointer hover:text-sky-200 transition-colors"
                title="Kennis — Gegenereerd door Scholen bij woonwijken · Klik of druk op T voor DNA-Tech-Tree"
              >
                <ResourceIcon kind="knowledge" className="w-3.5 h-3.5" />
                <span className="text-sky-300 font-semibold">{resources.knowledge}</span>
                {knowledgePerSec > 0 && (
                  <span className="text-[10px] text-sky-400/90">
                    (+{knowledgePerSec.toFixed(1)}/s)
                  </span>
                )}
              </button>
              <span
                className={`inline-flex items-center gap-1 whitespace-nowrap font-semibold ${happinessColor}`}
                title="Stads-Tevredenheid — Hogere tevredenheid laat Woonkwartieren automatisch upgraden"
              >
                <ResourceIcon kind="happiness" className="w-3.5 h-3.5" />
                <span>{happiness}%</span>
              </span>
              <span
                title="Populatie (gebruikt / maximum)"
                className={`inline-flex items-center gap-1 whitespace-nowrap ${
                  popAtCap ? 'text-[#F5D692] font-bold' : 'text-[#D5CBB8]'
                }`}
              >
                <ResourceIcon kind="pop" className="w-3.5 h-3.5" />
                <span>
                  {hud.popUsed}/{hud.popCap}
                  {popAtCap ? ' (Vol)' : ''}
                </span>
              </span>
            </div>
            <div className="flex items-center gap-2 font-sans">
              {saveNotice && <span role="status" className="text-[11px] text-[#E5B869]">{saveNotice}</span>}
              <button type="button" onClick={onSaveBattle} className="rts-btn px-2 py-0.5 whitespace-nowrap">
                Wedstrijd opslaan
              </button>
              <button type="button" onClick={onLoadManualSave} className="rts-btn px-2 py-0.5 whitespace-nowrap">
                Wedstrijd laden
              </button>
              <button type="button" onClick={onLoadAutoSave} className="rts-btn px-2 py-0.5 whitespace-nowrap">
                Automatische save laden
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Collapsible 4-Route Victory Progress Overlay */}
      {victoryPanelOpen && hud && (
        <aside
          aria-label="Voortgang Overwinningsroutes"
          className="pointer-events-auto rts-panel-elevated fixed top-[78px] right-3 z-30 w-[390px] max-w-[calc(100vw-24px)] shadow-2xl overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#E5B869]/30 bg-[#0B0E14] px-3.5 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              {hud.endlessMode ? (
                <InfinityIcon className="h-4 w-4 text-emerald-300 shrink-0" />
              ) : (
                <Trophy className="h-4 w-4 text-[#E5B869] shrink-0" />
              )}
              <div className="min-w-0">
                <h3 className="font-display text-xs font-bold uppercase tracking-wider text-[#F3F4F6] truncate">
                  {hud.endlessMode ? 'Endless Citybuilder · Overzicht' : '4 Overwinningsroutes'}
                </h3>
                <p className="text-[10px] text-[#9CA3AF]">
                  {hud.endlessMode
                    ? 'Vrij doorspelen actief — bouw zonder eindlimiet.'
                    : 'Voltooi 1 van de 4 routes om de sessie te winnen.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setVictoryPanelOpen(false)}
              className="rts-btn p-1 text-slate-300 hover:text-white cursor-pointer"
              aria-label="Sluit overwinningspaneel"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="divide-y divide-slate-800/80 bg-[#0E121B]/95">
            {hud.victoryProgress.map((route) => {
              const pct = Math.round(route.progress * 100);
              const barColor =
                route.id === 'wonder'
                  ? 'bg-[#E5B869]'
                  : route.id === 'economic'
                  ? 'bg-amber-400'
                  : route.id === 'diplomatic'
                  ? 'bg-sky-400'
                  : 'bg-rose-400';
              const icon =
                route.id === 'wonder' ? (
                  <Landmark className="h-3.5 w-3.5 text-[#E5B869]" />
                ) : route.id === 'economic' ? (
                  <Coins className="h-3.5 w-3.5 text-amber-300" />
                ) : route.id === 'diplomatic' ? (
                  <Handshake className="h-3.5 w-3.5 text-sky-300" />
                ) : (
                  <Swords className="h-3.5 w-3.5 text-rose-400" />
                );

              return (
                <div key={route.id} className="px-3.5 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-display text-xs font-semibold text-[#F3F4F6]">
                      {icon}
                      {route.label}
                    </span>
                    <span
                      className={`font-mono text-[11px] font-semibold tabular-nums ${
                        route.achieved ? 'text-emerald-300' : 'text-[#E5B869]'
                      }`}
                    >
                      {route.achieved ? 'Voltooid' : `${pct}%`}
                    </span>
                  </div>

                  <div className="h-1.5 w-full bg-[#06080D] border border-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        route.achieved ? 'bg-emerald-400' : barColor
                      }`}
                      style={{ width: `${Math.max(2, pct)}%` }}
                    />
                  </div>

                  <div className="space-y-0.5 pt-0.5">
                    {route.requirements.map((req, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-2 text-[10px]"
                      >
                        <span
                          className={`inline-flex items-center gap-1 truncate ${
                            req.met ? 'text-emerald-300' : 'text-[#B8C0CC]'
                          }`}
                        >
                          {req.met ? (
                            <Check className="h-3 w-3 shrink-0 text-emerald-400" />
                          ) : (
                            <span className="inline-block h-1.5 w-1.5 shrink-0 bg-slate-600" />
                          )}
                          <span className="truncate">{req.label}</span>
                        </span>
                        <span className="font-mono tabular-nums text-slate-400 shrink-0">
                          {req.detail}
                        </span>
                      </div>
                    ))}
                  </div>

                  {route.id === 'wonder' && age >= 5 && !route.achieved && (
                    <button
                      type="button"
                      onClick={() => {
                        setVictoryPanelOpen(false);
                        onSelectPlacement('monument');
                      }}
                      className="mt-1 w-full rts-btn-primary py-1 text-[11px] font-semibold cursor-pointer"
                    >
                      Plaats 4×4 {ageMod.buildings.monument.name}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </aside>
      )}

      {/* Active Placement Mode Banner */}
      {placementBuilding && (
        <div className="pointer-events-auto rts-panel-elevated absolute top-[78px] left-1/2 z-20 -translate-x-1/2 flex items-center gap-3 px-4 py-1.5 text-xs text-[#F0EADC] shadow-xl">
          <Hammer className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
          <span className="whitespace-nowrap">
            Plaatsing actief:{' '}
            <strong className="text-[#F5D692]">{ageMod.buildings[placementBuilding].name}</strong>
            {placementBuilding === 'road'
              ? ' — Klik of sleep om wegen te leggen (+45% loopsnelheid) · Rechtsklik of Esc om te stoppen'
              : ' — Linksklik op vrij terrein · Shift+klik voor meerdere · Rechtsklik of Esc annuleert'}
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

      {/* Paused Status Banner (when 0x is active and no placement banner overlaps) */}
      {gameSpeed === 0 && !placementBuilding && (
        <div className="pointer-events-auto rts-panel-elevated absolute top-[78px] left-1/2 z-20 -translate-x-1/2 flex items-center gap-3 px-4 py-1.5 text-xs border-amber-400/50 text-[#FDE68A] shadow-xl">
          <Pause className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          <span className="whitespace-nowrap font-medium">
            GEPAUZEERD (0x) — Camera bewegen, wegen trekken en gebouwen plannen blijft actief
          </span>
          <button
            type="button"
            onClick={() => onSetGameSpeed(1)}
            className="rts-btn-primary px-2.5 py-0.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
          >
            Hervat (1x)
          </button>
        </div>
      )}

      {/* Age Evolution Mutation Toast */}
      {hud?.mutationToast && !placementBuilding && (
        <div
          className={`pointer-events-none rts-panel-elevated absolute left-1/2 z-20 -translate-x-1/2 px-5 py-2.5 text-center shadow-xl ${
            gameSpeed === 0 ? 'top-[120px]' : 'top-[78px]'
          }`}
        >
          <div className="font-display text-sm font-bold text-[#F5D692]">
            {hud.mutationToast.title}
          </div>
          <div className="text-xs text-[#D5CBB8] mt-0.5">{hud.mutationToast.detail}</div>
        </div>
      )}

      {/* Diplomacy Event / Tribute / Incident Notification Toast */}
      {hud?.diplomacy.activeToast && !placementBuilding && (
        <button
          type="button"
          onClick={() => {
            if (!diplomacyOpen) onToggleDiplomacy();
          }}
          className={`pointer-events-auto rts-panel-elevated absolute left-1/2 z-20 -translate-x-1/2 flex items-center gap-2.5 px-4 py-2 shadow-xl cursor-pointer ${
            hud.diplomacy.activeToast.kind === 'war' || hud.diplomacy.activeToast.kind === 'tribute'
              ? 'border-rose-500/70'
              : 'border-[#E5B869]/65'
          } ${
            hud.decodeToast || hud.mutationToast
              ? 'top-[152px]'
              : gameSpeed === 0
              ? 'top-[120px]'
              : 'top-[78px]'
          }`}
        >
          <Handshake
            className={`h-4 w-4 shrink-0 ${
              hud.diplomacy.activeToast.kind === 'war' ||
              hud.diplomacy.activeToast.kind === 'tribute'
                ? 'text-rose-400'
                : 'text-[#E5B869]'
            }`}
          />
          <div className="text-left">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F5D692] whitespace-nowrap">
              <span
                className="h-2 w-2 shrink-0 rotate-45"
                style={{ backgroundColor: hud.diplomacy.activeToast.teamColor }}
              />
              <span>{hud.diplomacy.activeToast.title}</span>
            </div>
            <div className="text-[11px] text-[#B8C0CC]">
              {hud.diplomacy.activeToast.detail}
            </div>
          </div>
        </button>
      )}

      {/* Genetic Fog of War Codon Decode Notification */}
      {hud?.decodeToast && !placementBuilding && (
        <button
          type="button"
          onClick={() => {
            if (!scannerOpen) onToggleScanner();
          }}
          className={`pointer-events-auto rts-panel-elevated absolute left-1/2 z-20 -translate-x-1/2 flex items-center gap-2.5 px-4 py-2 shadow-xl cursor-pointer ${
            hud.mutationToast ? 'top-[152px]' : gameSpeed === 0 ? 'top-[120px]' : 'top-[78px]'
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

      {/* Bottom Citybuilder Command Dock */}
      <section
        aria-label="Commando-interface"
        className="pointer-events-auto rts-panel-elevated fixed bottom-3 left-3 right-52 z-20 max-w-5xl shadow-2xl"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-[#E5B869]/25">
          {/* Column 1: Selection, Housing Evolution & Production Inspector */}
          <div className="md:col-span-4 p-3 min-h-[152px] flex flex-col justify-between gap-2">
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
                          className={getCarryBarClass(singleUnit.carryKind)}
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
                      size={82}
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-display text-xs font-bold text-[#F0EADC] truncate">
                        {selectedBuilding.buildingClass === 'house'
                          ? houseTierLabel(selectedBuilding.houseTier)
                          : selectedBuilding.name}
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
                    ) : selectedBuilding.buildingClass === 'house' ? (
                      <div className="space-y-1 text-[10px] leading-snug">
                        <div className="flex items-center justify-between font-mono tabular-nums">
                          <span className={selectedBuilding.needsMet ? 'text-emerald-300' : 'text-rose-300'}>
                            {selectedBuilding.needsMet ? 'Behoeften vervuld' : 'Tekort: Voedsel/Goederen'}
                          </span>
                          <span className="text-yellow-300">+{selectedBuilding.taxPerSec.toFixed(1)} Goud/s</span>
                        </div>
                        <div className="flex items-center gap-1.5 font-mono text-[10px]">
                          <span
                            className={`px-1.5 py-0.5 border ${
                              selectedBuilding.hasMarketAura
                                ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
                                : 'border-slate-700 bg-slate-900/60 text-slate-500'
                            }`}
                          >
                            Markt {selectedBuilding.hasMarketAura ? '✓' : '—'}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 border ${
                              selectedBuilding.hasSchoolAura
                                ? 'border-blue-400/60 bg-blue-500/15 text-blue-200'
                                : 'border-slate-700 bg-slate-900/60 text-slate-500'
                            }`}
                          >
                            School {selectedBuilding.hasSchoolAura ? '✓' : '—'}
                          </span>
                        </div>
                        {selectedBuilding.houseTier < 3 ? (
                          <div className="space-y-0.5">
                            <div className="flex items-center justify-between text-[10px] text-[#B8C0CC]">
                              <span>
                                Naar {houseTierLabel((selectedBuilding.houseTier + 1) as 2 | 3)}
                              </span>
                              <span className="font-mono tabular-nums">
                                {Math.round(selectedBuilding.upgradeProgress * 100)}%
                              </span>
                            </div>
                            <div className="h-1 w-full bg-[#07090C] border border-[#5C4724]/50">
                              <div
                                className="h-full bg-[#E5B869]"
                                style={{ width: `${Math.round(selectedBuilding.upgradeProgress * 100)}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="text-[10px] text-sky-300 font-medium">
                            Maximale woonwelvaart (Residentie T3)
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-0.5 text-[11px] text-[#9CA3AF] leading-snug">
                        {selectedBuildingSpecializable && (
                          <div className="flex items-center justify-between font-mono text-[10px] text-[#E5B869]">
                            <span>Tier {selectedBuilding.buildingLevel}/3</span>
                            {selectedBuilding.buildingClass === 'school' ? (
                              <span className="text-sky-300">
                                {selectedBuilding.nearbyHouses} huizen · +{selectedBuilding.taxPerSec.toFixed(1)} K/s
                              </span>
                            ) : selectedBuilding.buildingClass === 'market' ? (
                              <span className="text-yellow-300">
                                {selectedBuilding.nearbyHouses} huizen · +{selectedBuilding.taxPerSec.toFixed(1)} G/s
                              </span>
                            ) : selectedBuilding.buildingClass === 'farm' && selectedBuilding.taxPerSec > 0 ? (
                              <span className="text-amber-300">+{selectedBuilding.taxPerSec.toFixed(1)} Voedsel/s</span>
                            ) : null}
                          </div>
                        )}
                        {!selectedBuildingSpecializable &&
                          ageMod.buildings[selectedBuilding.buildingClass]?.chainLabel && (
                            <div className="text-[#E5B869] font-mono text-[10px]">
                              {ageMod.buildings[selectedBuilding.buildingClass].chainLabel}
                            </div>
                          )}
                        <div className="flex items-center justify-between font-mono text-[10px]">
                          <span className={selectedBuilding.isOperating ? 'text-emerald-300' : 'text-amber-300'}>
                            {trainableUnits.length > 0
                              ? 'Rechtsklik kaart: Verzamelpunt'
                              : selectedBuilding.isOperating
                              ? `Actief · ${Math.round(selectedBuilding.efficiency * 100)}%`
                              : 'Wacht op grondstoffen'}
                          </span>
                          {!selectedBuildingSpecializable && selectedBuilding.taxPerSec > 0 && (
                            <span className="text-yellow-300">+{selectedBuilding.taxPerSec.toFixed(1)}/s</span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Building Tier Upgrade & Werkwijze-Doctrines ("Manier van Doen") */}
                {selectedBuildingSpecializable && selectedBuildingDoctrines && (
                  <div className="space-y-1.5 pt-1.5 border-t border-[#5C4724]/45">
                    {/* Tier 1 -> 2 -> 3 Upgrade Row */}
                    {selectedBuildingUpgradeCost ? (
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          disabled={!canAffordBuildingUpgrade}
                          onClick={() => onUpgradeBuilding(selectedBuilding.id)}
                          title={`Upgrade naar ${getBuildingLevelName(
                            selectedBuilding.buildingClass,
                            (selectedBuilding.buildingLevel + 1) as 2 | 3,
                            selectedBuilding.name
                          )}`}
                          className={`inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold whitespace-nowrap ${
                            canAffordBuildingUpgrade
                              ? 'rts-btn-primary cursor-pointer'
                              : 'rts-btn opacity-55 cursor-not-allowed'
                          }`}
                        >
                          <ArrowUpCircle className="h-3 w-3 shrink-0" />
                          <span>
                            Tier {selectedBuilding.buildingLevel + 1}:{' '}
                            {getBuildingLevelName(
                              selectedBuilding.buildingClass,
                              (selectedBuilding.buildingLevel + 1) as 2 | 3,
                              selectedBuilding.name
                            )}
                          </span>
                        </button>
                        <ResourceCostInline
                          cost={selectedBuildingUpgradeCost}
                          resources={resources}
                          compact
                        />
                      </div>
                    ) : (
                      <div className="text-[10px] font-mono text-sky-300">
                        Maximale uitbouw (Tier 3 · {selectedBuilding.name})
                      </div>
                    )}

                    {/* Two Clickable Werkwijze-Doctrines */}
                    <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Werkwijze-Doctrine">
                      {(['A', 'B'] as const).map((docId) => {
                        const spec = selectedBuildingDoctrines[docId];
                        const isActive = selectedBuilding.doctrine === docId;
                        return (
                          <button
                            key={docId}
                            type="button"
                            onClick={() => onSetBuildingDoctrine(selectedBuilding.id, docId)}
                            title={`${spec.name}: ${spec.pros}${spec.cons ? ` · Nadeel: ${spec.cons}` : ''}`}
                            className={`flex flex-col items-start gap-0.5 px-2 py-1 text-left transition-colors cursor-pointer ${
                              isActive
                                ? docId === 'A'
                                  ? 'border border-emerald-400/75 bg-emerald-950/35 text-emerald-100'
                                  : 'border border-[#E5B869]/85 bg-amber-950/35 text-[#FDE68A]'
                                : 'rts-subpanel text-[#9CA3AF] hover:text-[#F3F4F6]'
                            }`}
                          >
                            <span className="w-full text-[10px] font-semibold truncate">
                              {spec.shortLabel}
                            </span>
                            <span className="w-full text-[9px] font-mono leading-tight text-[#B8C0CC] truncate">
                              {spec.pros}
                            </span>
                            {spec.cons && (
                              <span className="w-full text-[9px] font-mono leading-tight text-rose-300/90 truncate">
                                {spec.cons}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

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
                  size={62}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-display text-xs font-bold text-[#F0EADC]">
                    Stadsbestuur · Tijdperk {AGE_ROMAN[age]}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-[#B5A992] space-y-0.5">
                    <div>
                      Tevredenheid <span className={happinessColor}>{happiness}%</span> · Oogst ×{ageMod.gatherRateMult.toFixed(2)}
                    </div>
                    <div>
                      Bouw ×{ageMod.buildSpeedMult.toFixed(2)} · Wegen +45% snelheid
                    </div>
                  </div>
                  <div className="text-[10px] text-[#857C6C]">
                    Plaats huizen nabij Markt & School voor automatische groei en belasting.
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Column 2: 4-Tab Citybuilder Build Menu OR Unit Training */}
          <div className="md:col-span-5 p-2.5 flex flex-col justify-between gap-2">
            {/* Header / Category Tabs */}
            {showTrainGrid ? (
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-xs font-bold text-[#F3F4F6]">
                  Eenheden Trainen · {selectedBuilding?.name}
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono text-[#9CA3AF] whitespace-nowrap">
                    Wachtrij {selectedBuilding?.trainQueue.length ?? 0}/5
                  </span>
                  <button
                    type="button"
                    onClick={() => setForceBuildMode(true)}
                    className="rts-btn px-2 py-0.5 text-[10px] cursor-pointer whitespace-nowrap"
                  >
                    Bouwmenu
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-1.5">
                <div role="tablist" aria-label="Bouwcategorieën" className="flex items-center gap-1 flex-wrap">
                  {BUILD_TABS.map((tab) => {
                    const isCurrent = tab.id === activeCategory;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={isCurrent}
                        onClick={() => setActiveCategory(tab.id)}
                        className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          isCurrent
                            ? 'rts-subpanel-active text-[#F5D692]'
                            : 'rts-btn text-[#B8C0CC] hover:text-[#F3F4F6]'
                        }`}
                      >
                        {renderCategoryIcon(tab.id)}
                        <span>{tab.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
                {canTrainOnSelected && (
                  <button
                    type="button"
                    onClick={() => setForceBuildMode(false)}
                    className="rts-btn-primary px-2 py-1 text-[10px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Trainen
                  </button>
                )}
              </div>
            )}

            {/* Grid Body */}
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
              <div
                className={`grid gap-1.5 ${
                  currentTab.buildings.length > 3 ? 'grid-cols-3' : 'grid-cols-3'
                }`}
              >
                {currentTab.buildings.map((bClass) => {
                  const bp = ageMod.buildings[bClass];
                  const unlockAge = getBuildingUnlockAge(bp);
                  const locked = age < unlockAge;
                  const affordable = canAfford(resources, bp.cost);
                  const isActive = placementBuilding === bClass;
                  const hotkey = BUILDING_HOTKEYS[bClass];

                  return (
                    <button
                      key={bClass}
                      type="button"
                      disabled={locked}
                      onClick={() => onSelectPlacement(isActive ? null : bClass)}
                      title={
                        locked
                          ? `${bp.name} — Beschikbaar vanaf Tijdperk ${AGE_ROMAN[unlockAge]}`
                          : `${bp.name} (${bp.roleLabel})${bp.chainLabel ? ` · ${bp.chainLabel}` : ''}${
                              hotkey ? ` · Sneltoets ${hotkey}` : ''
                            }`
                      }
                      className={`flex flex-col items-start gap-0.5 p-1.5 text-left ${
                        isActive
                          ? 'rts-subpanel-active cursor-pointer'
                          : locked
                          ? 'rts-subpanel opacity-45 cursor-not-allowed'
                          : affordable
                          ? 'rts-subpanel rts-subpanel-interactive cursor-pointer'
                          : 'rts-subpanel opacity-75 cursor-pointer'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <SpriteCanvas surface={playerSprites.buildings[bClass]} size={22} />
                          <span className="text-[11px] font-semibold text-[#F3F4F6] truncate">
                            {bp.name}
                          </span>
                        </div>
                        {locked ? (
                          <span className="text-[10px] font-mono text-[#E5B869] shrink-0">
                            T{AGE_ROMAN[unlockAge]}
                          </span>
                        ) : hotkey ? (
                          <span className="text-[10px] font-mono text-[#9CA3AF] shrink-0">
                            {hotkey}
                          </span>
                        ) : null}
                      </div>
                      {bp.chainLabel && (
                        <div className="w-full text-[9px] font-mono text-[#B8C0CC] truncate">
                          {bp.chainLabel}
                        </div>
                      )}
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
