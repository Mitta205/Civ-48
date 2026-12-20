import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair } from 'lucide-react';
import { BuildingClass, GameSpeed, MatchParticipant, UnitClass } from '../dna/genomeTypes';
import { bakeFactionSprites } from '../dna/spriteBaker';
import {
  GameWorldState,
  HudSnapshot,
  clearSelection,
  createWorldState,
  enableEndlessMode,
  selectAtPoint,
  selectInBox,
  selectUnitsOfClassInView,
} from '../engine/gameState';
import {
  cancelAgeUpgrade,
  cancelUnitProduction,
  enqueueUnitProduction,
  getBuildingUnlockAge,
  issueContextRightClickOrder,
  placeBuildingBlueprint,
  placeRoadTile,
  startAgeUpgrade,
} from '../engine/economyAndBuild';
import {
  BuildingDoctrineId,
  researchTechNode,
  setBuildingDoctrine,
  upgradeBuildingLevel,
} from '../engine/researchSystem';
import {
  TechBranchId,
  createDefaultTechModifiers,
  generateFactionTechTree,
} from '../dna/techTreeGenerator';
import { GameLoopController, startGameLoop } from '../engine/gameLoop';
import { SpotTradeResult, TradableGoodKey, executeSpotTrade } from '../engine/marketSim';
import { exportSave } from '../engine/saveGame';
import { AUTOSAVE_INTERVAL_MS, writeSave, type SaveSlot } from '../engine/saveStorage';
import {
  AutoTradeGoodRule,
  DiplomaticActionResult,
  adoptXenogeneticPatent,
  declareDiplomaticWar,
  proposePeaceTreaty,
  respondToDiplomaticProposal,
  respondToTributeDemand,
  sendDiplomaticGift,
  toggleAllianceTreaty,
  toggleNonAggressionPact,
  toggleScienceTreaty,
  toggleTradeEmbargo,
  toggleTradeTreaty,
  updateAutoTradeRule,
} from '../engine/diplomacyAndTrade';
import { CommandHud } from './CommandHud';
import { DiplomacyModal } from './DiplomacyModal';
import { InGameDnaScanner } from './DnaInspector';
import { EconomyModal } from './EconomyModal';
import { MatchSummaryModal } from './MatchSummaryModal';
import { TechTreeModal } from './TechTreeModal';

interface GameViewportProps {
  participants: MatchParticipant[];
  initialWorld?: GameWorldState;
  onExitBattle: () => void;
  onUseDnaForNextMatch: (dna: string) => void;
  onLoadBattle: (slot: SaveSlot) => void;
  saveNotice: string;
  onSaveNotice: (notice: string) => void;
}

const HOTKEY_TO_BUILDING: Record<string, BuildingClass> = {
  Digit1: 'house',
  Digit2: 'road',
  Digit3: 'farm',
  Digit4: 'lumberCamp',
  Digit5: 'workshop',
  Digit6: 'market',
  Digit7: 'barracks',
};

export function GameViewport({
  participants,
  initialWorld,
  onExitBattle,
  onUseDnaForNextMatch,
  onLoadBattle,
  saveNotice,
  onSaveNotice,
}: GameViewportProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<GameWorldState | null>(null);
  const loopRef = useRef<GameLoopController | null>(null);

  const [matchKey, setMatchKey] = useState(0);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [placementBuilding, setPlacementBuilding] = useState<BuildingClass | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [techTreeOpen, setTechTreeOpen] = useState(false);
  const [economyOpen, setEconomyOpen] = useState(false);
  const [diplomacyOpen, setDiplomacyOpen] = useState(false);
  const [gameSpeed, setGameSpeedState] = useState<GameSpeed>(1);

  const placementRef = useRef<BuildingClass | null>(null);
  const scannerOpenRef = useRef<boolean>(false);
  const techTreeOpenRef = useRef<boolean>(false);
  const economyOpenRef = useRef<boolean>(false);
  const diplomacyOpenRef = useRef<boolean>(false);
  const minimapDraggingRef = useRef<boolean>(false);
  const lastMouseWorldRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lastNonZeroSpeedRef = useRef<Exclude<GameSpeed, 0>>(1);

  const handleSetGameSpeed = useCallback((speed: GameSpeed) => {
    if (speed !== 0) {
      lastNonZeroSpeedRef.current = speed;
    }
    setGameSpeedState(speed);
    loopRef.current?.setGameSpeed(speed);
  }, []);

  const togglePause = useCallback(() => {
    const world = stateRef.current;
    if (!world) return;
    if (world.gameSpeed === 0) {
      handleSetGameSpeed(lastNonZeroSpeedRef.current);
    } else {
      handleSetGameSpeed(0);
    }
  }, [handleSetGameSpeed]);

  const toggleScanner = useCallback(() => {
    setScannerOpen((prev) => {
      const next = !prev;
      scannerOpenRef.current = next;
      return next;
    });
  }, []);

  const closeScanner = useCallback(() => {
    scannerOpenRef.current = false;
    setScannerOpen(false);
  }, []);

  const toggleTechTree = useCallback(() => {
    setTechTreeOpen((prev) => {
      const next = !prev;
      techTreeOpenRef.current = next;
      return next;
    });
  }, []);

  const closeTechTree = useCallback(() => {
    techTreeOpenRef.current = false;
    setTechTreeOpen(false);
  }, []);

  const toggleEconomy = useCallback(() => {
    setEconomyOpen((prev) => {
      const next = !prev;
      economyOpenRef.current = next;
      return next;
    });
  }, []);

  const closeEconomy = useCallback(() => {
    economyOpenRef.current = false;
    setEconomyOpen(false);
  }, []);

  const toggleDiplomacy = useCallback(() => {
    setDiplomacyOpen((prev) => {
      const next = !prev;
      diplomacyOpenRef.current = next;
      return next;
    });
  }, []);

  const closeDiplomacy = useCallback(() => {
    diplomacyOpenRef.current = false;
    setDiplomacyOpen(false);
  }, []);

  const playerParticipant = useMemo(
    () => participants.find((p) => p.isPlayer) ?? participants[0],
    [participants]
  );

  const playerTechTree = useMemo(
    () => generateFactionTechTree(playerParticipant.profile),
    [playerParticipant.profile]
  );

  const playerAge = hud?.age ?? 1;
  const playerSprites = useMemo(
    () => bakeFactionSprites(playerParticipant.profile, playerParticipant.teamColor, 96, playerAge),
    [playerParticipant, playerAge]
  );

  const updatePlacementMode = useCallback((buildingClass: BuildingClass | null) => {
    placementRef.current = buildingClass;
    setPlacementBuilding(buildingClass);
    const controller = loopRef.current;
    if (controller) {
      controller.setPlacementCursor({
        buildingClass,
        worldX: lastMouseWorldRef.current.x,
        worldY: lastMouseWorldRef.current.y,
      });
    }
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const world = (matchKey === 0 ? initialWorld : undefined) ?? createWorldState(participants);
    stateRef.current = world;
    lastNonZeroSpeedRef.current = world.gameSpeed || 1;
    setGameSpeedState(world.gameSpeed);
    const controller = startGameLoop(canvas, minimapRef.current, world, setHud);
    loopRef.current = controller;
    const autosaveTimer = window.setInterval(() => {
      try {
        writeSave(window.localStorage, 'auto', exportSave(world));
      } catch {
        onSaveNotice('Automatisch opslaan is mislukt.');
      }
    }, AUTOSAVE_INTERVAL_MS);

    // Input interaction state kept in closure (zero React re-renders during drag/pan)
    let middlePan = false;
    let lastPanX = 0;
    let lastPanY = 0;

    let leftDown = false;
    let roadPainting = false;
    let dragActive = false;
    let startX = 0;
    let startY = 0;
    let lastClickTime = 0;
    let lastClickX = 0;
    let lastClickY = 0;

    const getCanvasCoords = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { x, y } = getCanvasCoords(e);
      controller.zoomAtScreenPoint(x, y, e.deltaY);
      if (placementRef.current) {
        const wPos = controller.screenToWorld(x, y);
        lastMouseWorldRef.current = wPos;
        controller.setPlacementCursor({
          buildingClass: placementRef.current,
          worldX: wPos.x,
          worldY: wPos.y,
        });
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      const { x, y } = getCanvasCoords(e);

      if (e.button === 1) {
        e.preventDefault();
        middlePan = true;
        lastPanX = e.clientX;
        lastPanY = e.clientY;
        setIsPanning(true);
        return;
      }

      if (e.button === 0) {
        if (placementRef.current === 'road') {
          roadPainting = true;
          const worldPos = controller.screenToWorld(x, y);
          if (placeRoadTile(world, world.playerFactionId, worldPos.x, worldPos.y)) {
            controller.forceHudSync();
          }
          return;
        }
        if (placementRef.current) {
          const worldPos = controller.screenToWorld(x, y);
          const placed = placeBuildingBlueprint(
            world,
            world.playerFactionId,
            placementRef.current,
            worldPos.x,
            worldPos.y
          );
          if (placed) {
            if (!e.shiftKey) {
              updatePlacementMode(null);
            }
            controller.forceHudSync();
          }
          return;
        }
        leftDown = true;
        dragActive = false;
        startX = x;
        startY = y;
        return;
      }

      if (e.button === 2) {
        e.preventDefault();
        if (placementRef.current) {
          roadPainting = false;
          updatePlacementMode(null);
          return;
        }
        const worldPos = controller.screenToWorld(x, y);
        if (issueContextRightClickOrder(world, worldPos.x, worldPos.y)) {
          controller.forceHudSync();
        }
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      if (middlePan) {
        const dx = e.clientX - lastPanX;
        const dy = e.clientY - lastPanY;
        lastPanX = e.clientX;
        lastPanY = e.clientY;
        controller.panByScreenDelta(dx, dy);
        return;
      }

      const { x, y } = getCanvasCoords(e);
      const worldPos = controller.screenToWorld(x, y);
      lastMouseWorldRef.current = worldPos;

      if (placementRef.current) {
        controller.setPlacementCursor({
          buildingClass: placementRef.current,
          worldX: worldPos.x,
          worldY: worldPos.y,
        });
      }

      // Click-and-drag Anno road painting (works smoothly even on Pause 0x)
      if (roadPainting && placementRef.current === 'road') {
        if (placeRoadTile(world, world.playerFactionId, worldPos.x, worldPos.y)) {
          controller.forceHudSync();
        }
        return;
      }

      if (leftDown) {
        if (!dragActive && Math.hypot(x - startX, y - startY) >= 5) {
          dragActive = true;
        }
        if (dragActive) {
          controller.setDragBox({ active: true, startX, startY, currX: x, currY: y });
        }
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 1 && middlePan) {
        middlePan = false;
        setIsPanning(false);
        return;
      }

      if (e.button === 0 && roadPainting) {
        roadPainting = false;
        return;
      }

      if (e.button === 0 && leftDown) {
        leftDown = false;
        const { x, y } = getCanvasCoords(e);

        if (dragActive) {
          dragActive = false;
          controller.setDragBox({ active: false, startX: 0, startY: 0, currX: 0, currY: 0 });
          const w1 = controller.screenToWorld(startX, startY);
          const w2 = controller.screenToWorld(x, y);
          selectInBox(world, w1.x, w1.y, w2.x, w2.y, e.shiftKey);
        } else {
          const now = performance.now();
          const isDouble =
            now - lastClickTime < 300 && Math.hypot(x - lastClickX, y - lastClickY) < 12;
          lastClickTime = now;
          lastClickX = x;
          lastClickY = y;

          const worldPos = controller.screenToWorld(x, y);
          if (isDouble) {
            const topLeft = controller.screenToWorld(0, 0);
            const botRight = controller.screenToWorld(canvas.clientWidth, canvas.clientHeight);
            selectUnitsOfClassInView(
              world,
              worldPos.x,
              worldPos.y,
              topLeft.x,
              topLeft.y,
              botRight.x,
              botRight.y
            );
          } else {
            selectAtPoint(world, worldPos.x, worldPos.y, e.shiftKey);
          }
        }
        controller.forceHudSync();
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'Space'
      ) {
        e.preventDefault();
      }
      if (e.repeat) return;

      if (e.code === 'KeyP') {
        togglePause();
        return;
      }
      if (e.code === 'KeyH' || e.code === 'Space') {
        controller.centerOnPlayerNexus();
        return;
      }
      if (e.code === 'KeyG') {
        toggleScanner();
        return;
      }
      if (e.code === 'KeyT') {
        toggleTechTree();
        return;
      }
      if (e.code === 'KeyE') {
        toggleEconomy();
        return;
      }
      if (e.code === 'KeyI') {
        toggleDiplomacy();
        return;
      }
      if (e.code === 'Escape') {
        if (techTreeOpenRef.current) {
          closeTechTree();
        } else if (economyOpenRef.current) {
          closeEconomy();
        } else if (diplomacyOpenRef.current) {
          closeDiplomacy();
        } else if (scannerOpenRef.current) {
          closeScanner();
        } else if (placementRef.current) {
          roadPainting = false;
          updatePlacementMode(null);
        } else {
          clearSelection(world);
          controller.forceHudSync();
        }
        return;
      }
      const mappedBuilding = HOTKEY_TO_BUILDING[e.code];
      if (mappedBuilding) {
        const runtime = world.factionRuntime[world.playerFactionId];
        const player = world.factions.find((f) => f.id === world.playerFactionId);
        if (runtime && player) {
          const bp = player.profile.ages[runtime.age].buildings[mappedBuilding];
          if (runtime.age >= getBuildingUnlockAge(bp)) {
            updatePlacementMode(placementRef.current === mappedBuilding ? null : mappedBuilding);
          }
        }
        return;
      }
      controller.setKeyHeld(e.code, true);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      controller.setKeyHeld(e.code, false);
    };

    const onBlur = () => {
      controller.clearKeysHeld();
      middlePan = false;
      leftDown = false;
      roadPainting = false;
      dragActive = false;
      setIsPanning(false);
      controller.setDragBox({ active: false, startX: 0, startY: 0, currX: 0, currY: 0 });
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('mousedown', onMouseDown);
    canvas.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    return () => {
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('mousedown', onMouseDown);
      canvas.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.clearInterval(autosaveTimer);
      controller.destroy();
      loopRef.current = null;
      stateRef.current = null;
      placementRef.current = null;
    };
  }, [
    participants,
    initialWorld,
    onSaveNotice,
    matchKey,
    updatePlacementMode,
    toggleScanner,
    closeScanner,
    toggleTechTree,
    closeTechTree,
    toggleEconomy,
    closeEconomy,
    toggleDiplomacy,
    closeDiplomacy,
    togglePause,
  ]);

  const moveCameraFromMinimapEvent = useCallback((clientX: number, clientY: number) => {
    const mini = minimapRef.current;
    const world = stateRef.current;
    const controller = loopRef.current;
    if (!mini || !world || !controller) return;
    const rect = mini.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    controller.setCameraCenter(nx * world.map.pixelWidth, ny * world.map.pixelHeight);
  }, []);

  const handleMinimapPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const mini = minimapRef.current;
    const world = stateRef.current;
    const controller = loopRef.current;
    if (!mini || !world || !controller) return;

    const rect = mini.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const wx = nx * world.map.pixelWidth;
    const wy = ny * world.map.pixelHeight;

    if (e.button === 2) {
      issueContextRightClickOrder(world, wx, wy);
      controller.forceHudSync();
    } else if (e.button === 0) {
      minimapDraggingRef.current = true;
      mini.setPointerCapture(e.pointerId);
      controller.setCameraCenter(wx, wy);
    }
  };

  const handleMinimapPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!minimapDraggingRef.current) return;
    moveCameraFromMinimapEvent(e.clientX, e.clientY);
  };

  const handleMinimapPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!minimapDraggingRef.current) return;
    minimapDraggingRef.current = false;
    try {
      minimapRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer was already released
    }
  };

  const handlePlayAgain = useCallback(() => {
    updatePlacementMode(null);
    closeScanner();
    closeTechTree();
    closeEconomy();
    closeDiplomacy();
    setGameSpeedState(1);
    setMatchKey((k) => k + 1);
  }, [updatePlacementMode, closeScanner, closeTechTree, closeEconomy, closeDiplomacy]);

  const handleSaveBattle = () => {
    const world = stateRef.current;
    if (!world) return;
    try {
      writeSave(window.localStorage, 'manual', exportSave(world));
      onSaveNotice('Wedstrijd opgeslagen.');
    } catch (error) {
      onSaveNotice(error instanceof Error ? error.message : 'Opslaan is mislukt.');
    }
  };

  const handleTrainUnit = useCallback((buildingId: number, unitClass: UnitClass) => {
    const world = stateRef.current;
    const controller = loopRef.current;
    if (!world || !controller) return;
    if (enqueueUnitProduction(world, buildingId, unitClass)) {
      controller.forceHudSync();
    }
  }, []);

  const handleCancelQueueItem = useCallback((buildingId: number, queueItemId: number) => {
    const world = stateRef.current;
    const controller = loopRef.current;
    if (!world || !controller) return;
    if (cancelUnitProduction(world, buildingId, queueItemId)) {
      controller.forceHudSync();
    }
  }, []);

  const handleUpgradeBuilding = useCallback((buildingId: number) => {
    const world = stateRef.current;
    const controller = loopRef.current;
    if (!world || !controller) return;
    if (upgradeBuildingLevel(world, buildingId)) {
      controller.forceHudSync();
    }
  }, []);

  const handleSetBuildingDoctrine = useCallback(
    (buildingId: number, doctrine: BuildingDoctrineId) => {
      const world = stateRef.current;
      const controller = loopRef.current;
      if (!world || !controller) return;
      if (setBuildingDoctrine(world, buildingId, doctrine)) {
        controller.forceHudSync();
      }
    },
    []
  );

  const handleResearchNode = useCallback((nodeId: string, branch: TechBranchId) => {
    const world = stateRef.current;
    const controller = loopRef.current;
    if (!world || !controller) return;
    if (researchTechNode(world, world.playerFactionId, nodeId, branch)) {
      controller.forceHudSync();
    }
  }, []);

  const handleStartAgeUpgrade = useCallback(() => {
    const world = stateRef.current;
    const controller = loopRef.current;
    if (!world || !controller) return;
    if (startAgeUpgrade(world, world.playerFactionId)) {
      controller.forceHudSync();
    }
  }, []);

  const handleCancelAgeUpgrade = useCallback(() => {
    const world = stateRef.current;
    const controller = loopRef.current;
    if (!world || !controller) return;
    if (cancelAgeUpgrade(world, world.playerFactionId)) {
      controller.forceHudSync();
    }
  }, []);

  const handleSpotTrade = useCallback(
    (good: TradableGoodKey, side: 'buy' | 'sell', amount: 25 | 100): SpotTradeResult | null => {
      const world = stateRef.current;
      const controller = loopRef.current;
      if (!world || !controller) return null;
      const res = executeSpotTrade(world, world.playerFactionId, good, side, amount);
      if (res.ok) {
        controller.forceHudSync();
      }
      return res;
    },
    []
  );

  const runDiplomacyAction = useCallback(
    (fn: (world: GameWorldState) => DiplomaticActionResult): DiplomaticActionResult | null => {
      const world = stateRef.current;
      const controller = loopRef.current;
      if (!world || !controller) return null;
      const res = fn(world);
      controller.forceHudSync();
      return res;
    },
    []
  );

  const handleSendGift = useCallback(
    (factionId: string) => runDiplomacyAction((w) => sendDiplomaticGift(w, factionId)),
    [runDiplomacyAction]
  );
  const handleToggleNonAggression = useCallback(
    (factionId: string) => runDiplomacyAction((w) => toggleNonAggressionPact(w, factionId)),
    [runDiplomacyAction]
  );
  const handleToggleTradeTreaty = useCallback(
    (factionId: string) => runDiplomacyAction((w) => toggleTradeTreaty(w, factionId)),
    [runDiplomacyAction]
  );
  const handleToggleScienceTreaty = useCallback(
    (factionId: string) => runDiplomacyAction((w) => toggleScienceTreaty(w, factionId)),
    [runDiplomacyAction]
  );
  const handleToggleAlliance = useCallback(
    (factionId: string) => runDiplomacyAction((w) => toggleAllianceTreaty(w, factionId)),
    [runDiplomacyAction]
  );
  const handleToggleEmbargo = useCallback(
    (factionId: string) => runDiplomacyAction((w) => toggleTradeEmbargo(w, factionId)),
    [runDiplomacyAction]
  );
  const handleDeclareWar = useCallback(
    (factionId: string) => runDiplomacyAction((w) => declareDiplomaticWar(w, factionId)),
    [runDiplomacyAction]
  );
  const handleProposePeace = useCallback(
    (factionId: string) => runDiplomacyAction((w) => proposePeaceTreaty(w, factionId)),
    [runDiplomacyAction]
  );
  const handleRespondTribute = useCallback(
    (demandId: number, accept: boolean) =>
      runDiplomacyAction((w) => respondToTributeDemand(w, demandId, accept)),
    [runDiplomacyAction]
  );
  const handleRespondProposal = useCallback(
    (proposalId: number, accept: boolean) =>
      runDiplomacyAction((w) => respondToDiplomaticProposal(w, proposalId, accept)),
    [runDiplomacyAction]
  );
  const handleContinueEndless = useCallback(() => {
    const world = stateRef.current;
    const controller = loopRef.current;
    if (!world || !controller) return;
    enableEndlessMode(world);
    handleSetGameSpeed(world.gameSpeed);
    controller.forceHudSync();
  }, [handleSetGameSpeed]);
  const handleAdoptGuestPatent = useCallback(
    (partnerId: string, nodeId: string) =>
      runDiplomacyAction((w) => adoptXenogeneticPatent(w, partnerId, nodeId)),
    [runDiplomacyAction]
  );
  const handleUpdateAutoTradeRule = useCallback(
    (
      partnerId: string,
      good: TradableGoodKey,
      patch: Partial<
        Pick<AutoTradeGoodRule, 'autoExport' | 'exportThreshold' | 'autoImport' | 'importThreshold'>
      >
    ) => {
      const world = stateRef.current;
      const controller = loopRef.current;
      if (!world || !controller) return;
      if (updateAutoTradeRule(world, partnerId, good, patch)) {
        controller.forceHudSync();
      }
    },
    []
  );

  const enemyFactions = useMemo(() => participants.filter((p) => !p.isPlayer), [participants]);
  const enemyCodonTotal = enemyFactions.length * 16;
  const enemyDecodedTotal = useMemo(() => {
    if (!hud) return 0;
    return enemyFactions.reduce(
      (sum, f) => sum + (hud.enemyIntelByFaction[f.id]?.decodedCount ?? 0),
      0
    );
  }, [hud, enemyFactions]);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#06090F] select-none">
      {/* Main 60 FPS Citybuilder-RTS Canvas */}
      <canvas
        ref={canvasRef}
        className={`block h-full w-full ${
          isPanning ? 'cursor-grabbing' : placementBuilding ? 'cursor-cell' : 'cursor-crosshair'
        }`}
      />

      {/* Anno-Style Top & Bottom Command HUD */}
      <CommandHud
        hud={hud}
        playerParticipant={playerParticipant}
        playerSprites={playerSprites}
        placementBuilding={placementBuilding}
        gameSpeed={hud?.gameSpeed ?? gameSpeed}
        scannerOpen={scannerOpen}
        techTreeOpen={techTreeOpen}
        economyOpen={economyOpen}
        diplomacyOpen={diplomacyOpen}
        enemyDecodedTotal={enemyDecodedTotal}
        enemyCodonTotal={enemyCodonTotal}
        onSetGameSpeed={handleSetGameSpeed}
        onToggleScanner={toggleScanner}
        onToggleTechTree={toggleTechTree}
        onToggleEconomy={toggleEconomy}
        onToggleDiplomacy={toggleDiplomacy}
        onSelectPlacement={updatePlacementMode}
        onTrainUnit={handleTrainUnit}
        onCancelQueueItem={handleCancelQueueItem}
        onUpgradeBuilding={handleUpgradeBuilding}
        onSetBuildingDoctrine={handleSetBuildingDoctrine}
        onStartAgeUpgrade={handleStartAgeUpgrade}
        onCancelAgeUpgrade={handleCancelAgeUpgrade}
        onCenterNexus={() => loopRef.current?.centerOnPlayerNexus()}
        onExitBattle={onExitBattle}
        onSaveBattle={handleSaveBattle}
        onLoadManualSave={() => onLoadBattle('manual')}
        onLoadAutoSave={() => onLoadBattle('auto')}
        saveNotice={saveNotice}
      />

      {/* DNA-Diplomatiek & Semi-Automatische Handelsroutes Modal */}
      <DiplomacyModal
        open={diplomacyOpen}
        onClose={closeDiplomacy}
        participants={participants}
        playerAge={hud?.age ?? 1}
        resources={
          hud?.resources ?? {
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
          }
        }
        market={hud?.market ?? null}
        marketAccess={hud?.marketAccess ?? null}
        diplomacy={hud?.diplomacy ?? null}
        onSendGift={handleSendGift}
        onToggleNonAggression={handleToggleNonAggression}
        onToggleTradeTreaty={handleToggleTradeTreaty}
        onToggleScienceTreaty={handleToggleScienceTreaty}
        onToggleAlliance={handleToggleAlliance}
        onToggleEmbargo={handleToggleEmbargo}
        onDeclareWar={handleDeclareWar}
        onProposePeace={handleProposePeace}
        onRespondTribute={handleRespondTribute}
        onRespondProposal={handleRespondProposal}
        onAdoptGuestPatent={handleAdoptGuestPatent}
        onUpdateAutoTradeRule={handleUpdateAutoTradeRule}
        onBuildMarketShortcut={() => updatePlacementMode('market')}
      />

      {/* Wereldmarkt & Economie-Dashboard Modal (Shortcut E) */}
      <EconomyModal
        open={economyOpen}
        onClose={closeEconomy}
        playerAge={hud?.age ?? 1}
        resources={
          hud?.resources ?? {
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
          }
        }
        market={hud?.market ?? null}
        economyFlow={hud?.economyFlow ?? null}
        marketAccess={hud?.marketAccess ?? null}
        onSpotTrade={handleSpotTrade}
        onBuildMarketShortcut={() => updatePlacementMode('market')}
      />

      {/* 5-Era 100% DNA-Driven Tech-Tree Modal (Shortcut T) */}
      <TechTreeModal
        open={techTreeOpen}
        onClose={closeTechTree}
        techTree={playerTechTree}
        playerAge={hud?.age ?? 1}
        knowledge={hud?.resources.knowledge ?? 0}
        knowledgePerSec={hud?.knowledgePerSec ?? 0}
        researchedTechs={hud?.researchedTechs ?? {}}
        techModifiers={hud?.techModifiers ?? createDefaultTechModifiers()}
        onResearchNode={handleResearchNode}
      />

      {/* Collapsible In-Game DNA Scanner Drawer */}
      <InGameDnaScanner
        open={scannerOpen}
        onClose={closeScanner}
        participants={participants}
        decryptedCodonsByFaction={hud?.decryptedCodonsByFaction ?? {}}
        enemyIntelByFaction={hud?.enemyIntelByFaction ?? {}}
        playerAge={hud?.age ?? 1}
      />

      {/* Bottom-Right Interactive Tactical Minimap */}
      <aside
        aria-label="Interactieve minimap"
        className="absolute bottom-3 right-3 z-20 w-[192px] rounded-md border border-slate-800 bg-[#0B0F18]/94 p-2 backdrop-blur"
      >
        <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
          <span className="font-semibold text-slate-200 whitespace-nowrap">
            Kaart{' '}
            <span className="font-mono font-normal tabular-nums text-slate-400">
              {hud?.exploredPercent ?? 0}%
            </span>
          </span>
          <button
            type="button"
            onClick={() => loopRef.current?.centerOnPlayerNexus()}
            title="Centreer camera op Stadhuis / Nexus (H)"
            className="inline-flex items-center gap-1 rounded border border-slate-800 bg-[#121826] px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-slate-600 hover:text-white cursor-pointer whitespace-nowrap"
          >
            <Crosshair className="h-3 w-3 text-amber-400" />
            Basis
          </button>
        </div>

        <canvas
          ref={minimapRef}
          width={176}
          height={176}
          onPointerDown={handleMinimapPointerDown}
          onPointerMove={handleMinimapPointerMove}
          onPointerUp={handleMinimapPointerUp}
          onPointerCancel={handleMinimapPointerUp}
          onContextMenu={(e) => e.preventDefault()}
          className="block h-[176px] w-[176px] rounded-xs border border-slate-800 cursor-pointer touch-none"
        />

        <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400 font-mono">
          <span className="inline-flex items-center gap-1">
            <span
              className="h-2 w-2 rounded-xs"
              style={{ backgroundColor: playerParticipant.teamColor }}
            />
            Jij
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs bg-rose-500" />
            Vijand
          </span>
          <span className="inline-flex items-center gap-0.5" title="Voedsel · Hout · Steen · Erts · Aether">
            <span className="h-2 w-2 rounded-xs bg-yellow-400" />
            <span className="h-2 w-2 rounded-xs bg-emerald-500" />
            <span className="h-2 w-2 rounded-xs bg-slate-300" />
            <span className="h-2 w-2 rounded-xs bg-amber-500" />
            <span className="h-2 w-2 rounded-xs bg-cyan-400" />
          </span>
        </div>
      </aside>

      {/* Victory / Defeat Match Summary & Full CIV-48 DNA Reveal */}
      {hud?.matchResult && (
        <MatchSummaryModal
          result={hud.matchResult}
          victoryRoute={hud.victoryRoute}
          durationSeconds={hud.matchEndedAt ?? hud.elapsedSeconds}
          participants={participants}
          factionSummaries={hud.factionSummaries}
          onContinueEndless={handleContinueEndless}
          onPlayAgain={handlePlayAgain}
          onExitToLab={onExitBattle}
          onLoadDnaForNextMatch={onUseDnaForNextMatch}
        />
      )}
    </div>
  );
}
