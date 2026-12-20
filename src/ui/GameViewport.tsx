import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair } from 'lucide-react';
import { BuildingClass, MatchParticipant, UnitClass } from '../dna/genomeTypes';
import { bakeFactionSprites } from '../dna/spriteBaker';
import {
  GameWorldState,
  HudSnapshot,
  clearSelection,
  createWorldState,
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
  startAgeUpgrade,
} from '../engine/economyAndBuild';
import { GameLoopController, startGameLoop } from '../engine/gameLoop';
import { CommandHud } from './CommandHud';
import { InGameDnaScanner } from './DnaInspector';
import { MatchSummaryModal } from './MatchSummaryModal';

interface GameViewportProps {
  participants: MatchParticipant[];
  onExitBattle: () => void;
  onUseDnaForNextMatch: (dna: string) => void;
}

const HOTKEY_TO_BUILDING: Record<string, BuildingClass> = {
  Digit1: 'house',
  Digit2: 'barracks',
  Digit3: 'tower',
  Digit4: 'nexus',
  Digit5: 'fort',
};

export function GameViewport({
  participants,
  onExitBattle,
  onUseDnaForNextMatch,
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

  const placementRef = useRef<BuildingClass | null>(null);
  const scannerOpenRef = useRef<boolean>(false);
  const minimapDraggingRef = useRef<boolean>(false);
  const lastMouseWorldRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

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

  const playerParticipant = useMemo(
    () => participants.find((p) => p.isPlayer) ?? participants[0],
    [participants]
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

    const world = createWorldState(participants);
    stateRef.current = world;
    const controller = startGameLoop(canvas, minimapRef.current, world, setHud);
    loopRef.current = controller;

    // Input interaction state kept in closure (zero React re-renders during drag/pan)
    let middlePan = false;
    let lastPanX = 0;
    let lastPanY = 0;

    let leftDown = false;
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
      if (e.code === 'KeyH' || e.code === 'Space') {
        controller.centerOnPlayerNexus();
        return;
      }
      if (e.code === 'KeyG') {
        toggleScanner();
        return;
      }
      if (e.code === 'Escape') {
        if (placementRef.current) {
          updatePlacementMode(null);
        } else if (scannerOpenRef.current) {
          closeScanner();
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
      for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
        controller.setKeyHeld(code, false);
      }
      middlePan = false;
      leftDown = false;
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
      controller.destroy();
      loopRef.current = null;
      stateRef.current = null;
      placementRef.current = null;
    };
  }, [participants, matchKey, updatePlacementMode, toggleScanner, closeScanner]);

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
    setMatchKey((k) => k + 1);
  }, [updatePlacementMode, closeScanner]);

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
      {/* Main 60 FPS RTS Battlefield Canvas */}
      <canvas
        ref={canvasRef}
        className={`block h-full w-full ${
          isPanning ? 'cursor-grabbing' : placementBuilding ? 'cursor-cell' : 'cursor-crosshair'
        }`}
      />

      {/* Age of Empires-Style Top & Bottom Command HUD */}
      <CommandHud
        hud={hud}
        playerParticipant={playerParticipant}
        playerSprites={playerSprites}
        placementBuilding={placementBuilding}
        scannerOpen={scannerOpen}
        enemyDecodedTotal={enemyDecodedTotal}
        enemyCodonTotal={enemyCodonTotal}
        onToggleScanner={toggleScanner}
        onSelectPlacement={updatePlacementMode}
        onTrainUnit={handleTrainUnit}
        onCancelQueueItem={handleCancelQueueItem}
        onStartAgeUpgrade={handleStartAgeUpgrade}
        onCancelAgeUpgrade={handleCancelAgeUpgrade}
        onCenterNexus={() => loopRef.current?.centerOnPlayerNexus()}
        onExitBattle={onExitBattle}
      />

      {/* Collapsible In-Game DNA Scanner Drawer (Active DNA + Live Enemy ??? Codons) */}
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
            title="Centreer camera op Nexus (H)"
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
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs bg-emerald-500" />
            <span className="h-2 w-2 rounded-xs bg-slate-300" />
            <span className="h-2 w-2 rounded-xs bg-cyan-400" />
          </span>
        </div>
      </aside>

      {/* Victory / Defeat Match Summary & Full CIV-48 DNA Reveal */}
      {hud?.matchResult && (
        <MatchSummaryModal
          result={hud.matchResult}
          durationSeconds={hud.matchEndedAt ?? hud.elapsedSeconds}
          participants={participants}
          factionSummaries={hud.factionSummaries}
          onPlayAgain={handlePlayAgain}
          onExitToLab={onExitBattle}
          onLoadDnaForNextMatch={onUseDnaForNextMatch}
        />
      )}
    </div>
  );
}
