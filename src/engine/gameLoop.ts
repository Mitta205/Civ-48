import { BuildingClass } from '../dna/genomeTypes';
import { BakedSpriteSet, bakeFactionSprites } from '../dna/spriteBaker';
import { stepNpcUtilityAi } from '../ai/utilityAi';
import { GameMap, ResourceNode, TILE_SIZE, TileType } from './mapGen';
import { stepUnitMovement } from './pathfinding';
import { evaluateBuildingPlacement, stepEconomyAndBuild } from './economyAndBuild';
import { isEnemyUnitVisibleToPlayer, stepCombatAndGenetics } from './combat';
import {
  FogState,
  GameWorldState,
  HudSnapshot,
  checkMatchOutcome,
  createHudSnapshot,
  updateFogOfWar,
} from './gameState';

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

export interface DragBoxState {
  active: boolean;
  startX: number;
  startY: number;
  currX: number;
  currY: number;
}

export interface PlacementCursorState {
  buildingClass: BuildingClass | null;
  worldX: number;
  worldY: number;
}

export interface GameLoopController {
  destroy: () => void;
  getCamera: () => CameraState;
  setCameraCenter: (worldX: number, worldY: number) => void;
  panByScreenDelta: (dx: number, dy: number) => void;
  zoomAtScreenPoint: (screenX: number, screenY: number, deltaY: number) => void;
  screenToWorld: (screenX: number, screenY: number) => { x: number; y: number };
  centerOnPlayerNexus: () => void;
  setKeyHeld: (code: string, held: boolean) => void;
  setDragBox: (box: DragBoxState) => void;
  setPlacementCursor: (cursor: PlacementCursorState) => void;
  forceHudSync: () => void;
}

const FIXED_DT = 0.05; // 20 TPS
const MIN_ZOOM = 0.45;
const MAX_ZOOM = 1.85;
const PAN_SPEED_PX = 620;

function bakeTerrainCanvas(map: GameMap): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = map.pixelWidth;
  canvas.height = map.pixelHeight;
  const ctx = canvas.getContext('2d')!;
  const ts = map.tileSize;

  for (let ty = 0; ty < map.height; ty++) {
    for (let tx = 0; tx < map.width; tx++) {
      const idx = ty * map.width + tx;
      const type = map.tiles[idx] as TileType;
      const v = map.variant[idx];
      const px = tx * ts;
      const py = ty * ts;

      if (type === TileType.Water) {
        const shallow =
          (tx > 0 && map.tiles[idx - 1] !== TileType.Water) ||
          (tx < map.width - 1 && map.tiles[idx + 1] !== TileType.Water) ||
          (ty > 0 && map.tiles[idx - map.width] !== TileType.Water) ||
          (ty < map.height - 1 && map.tiles[idx + map.width] !== TileType.Water);
        ctx.fillStyle = shallow ? '#173752' : '#0E2439';
        ctx.fillRect(px, py, ts, ts);
        if (shallow) {
          ctx.fillStyle = 'rgba(125, 211, 252, 0.14)';
          ctx.fillRect(px + 2, py + 2, ts - 4, 3);
        } else if (v > 180) {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
          ctx.fillRect(px + 5, py + 14, 12, 2);
        }
      } else if (type === TileType.Rock) {
        ctx.fillStyle = '#252C38';
        ctx.fillRect(px, py, ts, ts);
        // Faceted basalt ridge bevel
        ctx.fillStyle = '#364152';
        ctx.beginPath();
        ctx.moveTo(px + 3, py + ts - 4);
        ctx.lineTo(px + 6, py + 5);
        ctx.lineTo(px + ts - 6, py + 4);
        ctx.lineTo(px + ts - 3, py + ts - 5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#171C26';
        ctx.fillRect(px + 3, py + ts - 6, ts - 6, 4);
      } else if (type === TileType.Dirt) {
        const shade = (v % 16) - 8;
        ctx.fillStyle = `rgb(${54 + shade}, ${50 + shade}, ${44 + shade})`;
        ctx.fillRect(px, py, ts, ts);
      } else if (type === TileType.ForestFloor) {
        const shade = (v % 12) - 6;
        ctx.fillStyle = `rgb(${25 + shade}, ${45 + shade}, ${34 + shade})`;
        ctx.fillRect(px, py, ts, ts);
      } else {
        const shade = (v % 14) - 7;
        ctx.fillStyle = `rgb(${33 + shade}, ${52 + shade}, ${39 + shade})`;
        ctx.fillRect(px, py, ts, ts);
        if (v > 215) {
          ctx.fillStyle = 'rgba(74, 222, 128, 0.1)';
          ctx.fillRect(px + (v % 18) + 4, py + ((v >> 2) % 18) + 4, 3, 5);
        }
      }

      // Subtle tactical tile hairline
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.025)';
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 0.5, py + 0.5, ts - 1, ts - 1);
    }
  }
  return canvas;
}

function drawResourceNode(ctx: CanvasRenderingContext2D, res: ResourceNode, timeSec: number) {
  const { x, y, kind } = res;
  if (kind === 'biomass') {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(x + 2, y + 6, 12, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#14532D';
    ctx.beginPath();
    ctx.arc(x - 4, y + 1, 8.5, 0, Math.PI * 2);
    ctx.arc(x + 5, y + 1, 8, 0, Math.PI * 2);
    ctx.arc(x, y - 5, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#22C55E';
    ctx.beginPath();
    ctx.arc(x - 2, y - 4, 5.5, 0, Math.PI * 2);
    ctx.arc(x + 4, y - 2, 4.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'ore') {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(x + 1, y + 5, 11, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#64748B';
    ctx.beginPath();
    ctx.moveTo(x - 10, y + 4);
    ctx.lineTo(x - 6, y - 8);
    ctx.lineTo(x + 5, y - 9);
    ctx.lineTo(x + 11, y + 2);
    ctx.lineTo(x + 2, y + 8);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#CBD5E1';
    ctx.beginPath();
    ctx.moveTo(x - 5, y - 6);
    ctx.lineTo(x + 3, y - 7);
    ctx.lineTo(x + 1, y + 1);
    ctx.lineTo(x - 6, y);
    ctx.closePath();
    ctx.fill();
  } else {
    const pulse = 0.72 + Math.sin(timeSec * 3.2 + res.id) * 0.22;
    const grad = ctx.createRadialGradient(x, y, 2, x, y, 16);
    grad.addColorStop(0, `rgba(34, 211, 238, ${0.42 * pulse})`);
    grad.addColorStop(1, 'rgba(34, 211, 238, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, 16, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#06B6D4';
    ctx.beginPath();
    ctx.moveTo(x, y - 12);
    ctx.lineTo(x + 7, y + 2);
    ctx.lineTo(x, y + 8);
    ctx.lineTo(x - 7, y + 2);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#A5F3FC';
    ctx.beginPath();
    ctx.moveTo(x, y - 10);
    ctx.lineTo(x + 3, y);
    ctx.lineTo(x, y + 4);
    ctx.lineTo(x - 3, y);
    ctx.closePath();
    ctx.fill();
  }
}

function drawHealthBar(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, ratio: number) {
  const h = 4;
  const left = x - width / 2;
  ctx.fillStyle = 'rgba(9, 12, 18, 0.85)';
  ctx.fillRect(left - 1, y - 1, width + 2, h + 2);
  ctx.fillStyle = ratio > 0.55 ? '#22C55E' : ratio > 0.25 ? '#F59E0B' : '#EF4444';
  ctx.fillRect(left, y, Math.max(1, width * Math.max(0, Math.min(1, ratio))), h);
}

export function startGameLoop(
  canvas: HTMLCanvasElement,
  minimapCanvas: HTMLCanvasElement | null,
  state: GameWorldState,
  onHudSnapshot: (snapshot: HudSnapshot) => void
): GameLoopController {
  const ctx = canvas.getContext('2d')!;
  const minimapCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;

  const terrainCanvas = bakeTerrainCanvas(state.map);

  // Offscreen 80x80 fog layer stretched smoothly over the map
  const fogCanvas = document.createElement('canvas');
  fogCanvas.width = state.mapWidth;
  fogCanvas.height = state.mapHeight;
  const fogCtx = fogCanvas.getContext('2d')!;
  const fogImage = fogCtx.createImageData(state.mapWidth, state.mapHeight);

  // Pre-bake faction procedural sprites once
  const spriteSets = new Map<string, BakedSpriteSet>();
  const factionGlow = new Map<string, string>();
  for (const faction of state.factions) {
    spriteSets.set(faction.id, bakeFactionSprites(faction.profile, faction.teamColor, 96));
    factionGlow.set(faction.id, faction.profile.morphology.glowColor || faction.teamColor);
  }

  const playerNexus = state.buildings.find((b) => b.factionId === state.playerFactionId);
  const camera: CameraState = {
    x: playerNexus ? playerNexus.x : state.map.pixelWidth / 2,
    y: playerNexus ? playerNexus.y : state.map.pixelHeight / 2,
    zoom: 1.0,
  };

  const keysHeld = new Set<string>();
  let dragBox: DragBoxState = { active: false, startX: 0, startY: 0, currX: 0, currY: 0 };
  let placementCursor: PlacementCursorState = { buildingClass: null, worldX: 0, worldY: 0 };

  const clampCamera = () => {
    const viewW = canvas.clientWidth || 1280;
    const viewH = canvas.clientHeight || 720;
    const halfW = Math.min(state.map.pixelWidth * 0.48, viewW / (2 * camera.zoom));
    const halfH = Math.min(state.map.pixelHeight * 0.48, viewH / (2 * camera.zoom));
    camera.x = Math.max(halfW, Math.min(state.map.pixelWidth - halfW, camera.x));
    camera.y = Math.max(halfH, Math.min(state.map.pixelHeight - halfH, camera.y));
  };

  const syncFogTexture = () => {
    if (!state.fogDirty) return;
    const data = fogImage.data;
    const fog = state.fogGrid;
    for (let i = 0; i < fog.length; i++) {
      const p = i << 2;
      const v = fog[i];
      if (v === FogState.Visible) {
        data[p] = 0;
        data[p + 1] = 0;
        data[p + 2] = 0;
        data[p + 3] = 0;
      } else if (v === FogState.Explored) {
        data[p] = 8;
        data[p + 1] = 12;
        data[p + 2] = 20;
        data[p + 3] = 148;
      } else {
        data[p] = 6;
        data[p + 1] = 9;
        data[p + 2] = 15;
        data[p + 3] = 244;
      }
    }
    fogCtx.putImageData(fogImage, 0, 0);
    state.fogDirty = false;
  };

  const stepSimulation = (dt: number) => {
    if (state.matchResult !== null) return;

    state.tick++;
    state.elapsedSeconds += dt;
    state.unitHash.rebuild(state.units);

    for (let i = 0; i < state.units.length; i++) {
      const u = state.units[i];
      if (u.hp <= 0) continue;
      stepUnitMovement(u, state.unitHash, state.buildings, state.map, dt);
    }

    stepNpcUtilityAi(state);
    stepEconomyAndBuild(state, dt);
    stepCombatAndGenetics(state, dt);

    // Update ground move order markers & minimap alerts
    for (let i = state.orderMarkers.length - 1; i >= 0; i--) {
      state.orderMarkers[i].age += dt;
      if (state.orderMarkers[i].age >= state.orderMarkers[i].duration) {
        state.orderMarkers.splice(i, 1);
      }
    }
    for (let i = state.minimapAlerts.length - 1; i >= 0; i--) {
      state.minimapAlerts[i].age += dt;
      if (state.minimapAlerts[i].age >= state.minimapAlerts[i].duration) {
        state.minimapAlerts.splice(i, 1);
      }
    }

    if (checkMatchOutcome(state)) {
      syncFogTexture();
      onHudSnapshot(createHudSnapshot(state, camera.zoom));
      return;
    }

    if (state.tick % 2 === 0) {
      updateFogOfWar(state);
    }
  };

  const renderMinimap = () => {
    if (!minimapCtx || !minimapCanvas) return;
    const mw = minimapCanvas.width;
    const mh = minimapCanvas.height;
    const sx = mw / state.map.pixelWidth;
    const sy = mh / state.map.pixelHeight;

    minimapCtx.clearRect(0, 0, mw, mh);
    minimapCtx.imageSmoothingEnabled = true;
    minimapCtx.drawImage(terrainCanvas, 0, 0, mw, mh);

    // Draw explored resource nodes on minimap
    for (let i = 0; i < state.map.resources.length; i++) {
      const r = state.map.resources[i];
      if (state.fogGrid[r.tileY * state.mapWidth + r.tileX] === FogState.Unexplored) continue;
      minimapCtx.fillStyle =
        r.kind === 'biomass' ? '#22C55E' : r.kind === 'ore' ? '#CBD5E1' : '#22D3EE';
      minimapCtx.fillRect(r.x * sx - 1.2, r.y * sy - 1.2, 2.4, 2.4);
    }

    // Fog of War overlay on minimap
    minimapCtx.drawImage(fogCanvas, 0, 0, mw, mh);

    // Buildings (friend vs enemy)
    const factionColor = new Map(state.factions.map((f) => [f.id, f.teamColor]));
    for (const b of state.buildings) {
      if (b.hp <= 0) continue;
      const fog = state.fogGrid[b.tileY * state.mapWidth + b.tileX];
      if (b.factionId !== state.playerFactionId && fog === FogState.Unexplored) continue;
      const isMajor = b.buildingClass === 'nexus' || b.buildingClass === 'fort';
      const sz = isMajor ? 6 : 4;
      const bx = b.x * sx - sz / 2;
      const by = b.y * sy - sz / 2;
      minimapCtx.fillStyle = '#06090F';
      minimapCtx.fillRect(bx - 1, by - 1, sz + 2, sz + 2);
      minimapCtx.fillStyle = factionColor.get(b.factionId) ?? '#FFFFFF';
      minimapCtx.fillRect(bx, by, sz, sz);
      if (b.factionId === state.playerFactionId && b.buildingClass === 'nexus') {
        minimapCtx.fillStyle = '#F8FAFC';
        minimapCtx.fillRect(b.x * sx - 1, b.y * sy - 1, 2, 2);
      }
    }

    // Units (friendly & visible enemy dots)
    for (const u of state.units) {
      if (u.hp <= 0) continue;
      if (!isEnemyUnitVisibleToPlayer(state, u)) continue;
      const isFriendly = u.factionId === state.playerFactionId;
      const dot = u.unitClass === 'apex' ? 4 : 3;
      minimapCtx.fillStyle = factionColor.get(u.factionId) ?? (isFriendly ? '#38BDF8' : '#F43F5E');
      minimapCtx.fillRect(u.x * sx - dot / 2, u.y * sy - dot / 2, dot, dot);
    }

    // Combat alert rings on minimap
    for (const alert of state.minimapAlerts) {
      const t = Math.min(1, alert.age / alert.duration);
      minimapCtx.save();
      minimapCtx.strokeStyle = `rgba(244, 63, 94, ${(1 - t) * 0.95})`;
      minimapCtx.lineWidth = 1.6;
      minimapCtx.beginPath();
      minimapCtx.arc(alert.x * sx, alert.y * sy, 3 + t * 14, 0, Math.PI * 2);
      minimapCtx.stroke();
      minimapCtx.restore();
    }

    // Camera viewport indicator rectangle
    const viewW = (canvas.clientWidth || 1280) / camera.zoom;
    const viewH = (canvas.clientHeight || 720) / camera.zoom;
    const rx = (camera.x - viewW / 2) * sx;
    const ry = (camera.y - viewH / 2) * sy;
    const rw = viewW * sx;
    const rh = viewH * sy;
    minimapCtx.fillStyle = 'rgba(248, 250, 252, 0.08)';
    minimapCtx.fillRect(rx, ry, rw, rh);
    minimapCtx.strokeStyle = '#F8FAFC';
    minimapCtx.lineWidth = 1.3;
    minimapCtx.strokeRect(rx, ry, rw, rh);
  };

  const renderFrame = (frameDt: number, frameCount: number) => {
    // Smooth keyboard camera pan (WASD + Arrow keys)
    let panX = 0;
    let panY = 0;
    if (keysHeld.has('KeyA') || keysHeld.has('ArrowLeft')) panX -= 1;
    if (keysHeld.has('KeyD') || keysHeld.has('ArrowRight')) panX += 1;
    if (keysHeld.has('KeyW') || keysHeld.has('ArrowUp')) panY -= 1;
    if (keysHeld.has('KeyS') || keysHeld.has('ArrowDown')) panY += 1;
    if (panX !== 0 || panY !== 0) {
      const inv = 1 / Math.hypot(panX, panY);
      const speed = (PAN_SPEED_PX / camera.zoom) * frameDt;
      camera.x += panX * inv * speed;
      camera.y += panY * inv * speed;
    }
    clampCamera();
    syncFogTexture();

    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
      canvas.width = Math.floor(cssW * dpr);
      canvas.height = Math.floor(cssH * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#06090F';
    ctx.fillRect(0, 0, cssW, cssH);

    // Transform into world space
    ctx.save();
    ctx.translate(cssW / 2, cssH / 2);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);

    const viewMinX = camera.x - cssW / (2 * camera.zoom) - 64;
    const viewMaxX = camera.x + cssW / (2 * camera.zoom) + 64;
    const viewMinY = camera.y - cssH / (2 * camera.zoom) - 64;
    const viewMaxY = camera.y + cssH / (2 * camera.zoom) + 64;

    // 1. Static terrain layer (cropped blit)
    const srcX = Math.max(0, Math.floor(viewMinX));
    const srcY = Math.max(0, Math.floor(viewMinY));
    const srcW = Math.min(state.map.pixelWidth - srcX, Math.ceil(viewMaxX - srcX));
    const srcH = Math.min(state.map.pixelHeight - srcY, Math.ceil(viewMaxY - srcY));
    if (srcW > 0 && srcH > 0) {
      ctx.drawImage(terrainCanvas, srcX, srcY, srcW, srcH, srcX, srcY, srcW, srcH);
    }

    // 2. Resource nodes (Biomass, Ore, Aether)
    const resources = state.map.resources;
    for (let i = 0; i < resources.length; i++) {
      const res = resources[i];
      if (res.x < viewMinX || res.x > viewMaxX || res.y < viewMinY || res.y > viewMaxY) continue;
      if (state.fogGrid[res.tileY * state.mapWidth + res.tileX] === FogState.Unexplored) continue;
      const ratio = res.maxAmount > 0 ? Math.max(0.1, res.amount / res.maxAmount) : 1;
      const scale = 0.6 + 0.4 * ratio;
      ctx.save();
      ctx.translate(res.x, res.y);
      ctx.scale(scale, scale);
      ctx.translate(-res.x, -res.y);
      drawResourceNode(ctx, res, state.elapsedSeconds);
      ctx.restore();
      if (res.amount < res.maxAmount) {
        ctx.fillStyle = 'rgba(9, 12, 18, 0.78)';
        ctx.fillRect(res.x - 11, res.y + 11, 22, 3);
        ctx.fillStyle =
          res.kind === 'biomass' ? '#22C55E' : res.kind === 'ore' ? '#CBD5E1' : '#22D3EE';
        ctx.fillRect(res.x - 11, res.y + 11, Math.max(1, 22 * ratio), 3);
      }
    }

    // 3. Ground order indicators (move / gather / build / rally)
    for (const marker of state.orderMarkers) {
      const t = marker.age / marker.duration;
      const alpha = 1 - t;
      const outerR = 6 + t * 20;
      const innerR = Math.max(2, 16 * (1 - t));
      const rgb =
        marker.kind === 'attack'
          ? '244, 63, 94'
          : marker.kind === 'build'
          ? '245, 158, 11'
          : marker.kind === 'gather'
          ? '34, 211, 238'
          : marker.kind === 'rally'
          ? '56, 189, 248'
          : '52, 211, 153';
      ctx.save();
      ctx.strokeStyle = `rgba(${rgb}, ${alpha * 0.9})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(marker.x, marker.y, outerR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(${rgb}, ${alpha * 0.75})`;
      ctx.lineWidth = 1.5;
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2 + Math.PI / 4;
        ctx.beginPath();
        ctx.moveTo(marker.x + Math.cos(a) * (innerR + 7), marker.y + Math.sin(a) * (innerR + 7));
        ctx.lineTo(marker.x + Math.cos(a) * innerR, marker.y + Math.sin(a) * innerR);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Subtle path preview for selected moving units
    ctx.save();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.32)';
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 5]);
    for (const u of state.units) {
      if (!u.selected || !u.moving || u.pathIndex >= u.path.length) continue;
      ctx.beginPath();
      ctx.moveTo(u.x, u.y);
      for (let i = u.pathIndex; i < u.path.length; i++) {
        ctx.lineTo(u.path[i].x, u.path[i].y);
      }
      ctx.stroke();
    }
    ctx.restore();

    // 5. Buildings (foundations, constructed structures, rally points & mutation pulses)
    for (const b of state.buildings) {
      if (b.x < viewMinX || b.x > viewMaxX || b.y < viewMinY || b.y > viewMaxY) continue;
      const fog = state.fogGrid[b.tileY * state.mapWidth + b.tileX];
      if (b.factionId !== state.playerFactionId && fog === FogState.Unexplored) continue;

      if (b.selected && b.rallyPoint) {
        ctx.save();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.rallyPoint.x, b.rallyPoint.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#38BDF8';
        ctx.beginPath();
        ctx.moveTo(b.rallyPoint.x, b.rallyPoint.y - 7);
        ctx.lineTo(b.rallyPoint.x + 6, b.rallyPoint.y);
        ctx.lineTo(b.rallyPoint.x, b.rallyPoint.y + 7);
        ctx.lineTo(b.rallyPoint.x - 6, b.rallyPoint.y);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      if (b.selected) {
        ctx.strokeStyle = '#34D399';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(b.x, b.y + 4, b.radius + 9, (b.radius + 9) * 0.82, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (!b.isConstructed) {
        const spanPx = b.footprint * TILE_SIZE;
        ctx.save();
        ctx.fillStyle = 'rgba(245, 158, 11, 0.12)';
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.fillRect(b.x - spanPx / 2, b.y - spanPx / 2, spanPx, spanPx);
        ctx.strokeRect(b.x - spanPx / 2 + 0.5, b.y - spanPx / 2 + 0.5, spanPx - 1, spanPx - 1);
        ctx.restore();
      }

      const baked = spriteSets.get(b.factionId);
      if (baked) {
        const drawSize = b.buildingClass === 'nexus' || b.buildingClass === 'fort' ? 102 : 78;
        ctx.save();
        if (!b.isConstructed) {
          ctx.globalAlpha = 0.28 + 0.72 * b.buildProgress;
        }
        ctx.drawImage(
          baked.buildings[b.buildingClass] as CanvasImageSource,
          b.x - drawSize / 2,
          b.y - drawSize / 2,
          drawSize,
          drawSize
        );
        ctx.restore();
      }

      if (b.mutationPulse > 0) {
        const p = 1 - b.mutationPulse;
        ctx.save();
        ctx.strokeStyle = factionGlow.get(b.factionId) ?? '#FBBF24';
        ctx.globalAlpha = b.mutationPulse * 0.9;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius + p * 34, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (b.hitFlash > 0.05) {
        ctx.save();
        ctx.strokeStyle = '#FB7185';
        ctx.globalAlpha = b.hitFlash * 0.75;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius + 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (!b.isConstructed) {
        const barW = 54;
        const left = b.x - barW / 2;
        const top = b.y - b.radius - 13;
        ctx.fillStyle = 'rgba(9, 12, 18, 0.9)';
        ctx.fillRect(left - 1, top - 1, barW + 2, 6);
        ctx.fillStyle = '#F59E0B';
        ctx.fillRect(left, top, Math.max(1, barW * b.buildProgress), 4);
      } else if (b.selected || b.hp < b.maxHp) {
        drawHealthBar(ctx, b.x, b.y - b.radius - 12, 56, b.hp / b.maxHp);
      }
    }

    // 6. Units (rotated smoothly along facing vector + stealth + melee swing + hit flash)
    for (const u of state.units) {
      if (u.hp <= 0) continue;
      if (u.x < viewMinX || u.x > viewMaxX || u.y < viewMinY || u.y > viewMaxY) continue;
      if (!isEnemyUnitVisibleToPlayer(state, u)) {
        continue;
      }

      if (u.selected) {
        ctx.strokeStyle = '#34D399';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(u.x, u.y + 3, u.radius + 7, (u.radius + 7) * 0.78, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (u.stealthed) {
        ctx.save();
        ctx.strokeStyle = 'rgba(167, 139, 250, 0.55)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(u.x, u.y, u.radius + 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      const baked = spriteSets.get(u.factionId);
      if (baked) {
        const drawSize = u.unitClass === 'apex' ? 62 : u.unitClass === 'worker' ? 44 : 50;
        const lunge = u.attackSwing > 0 ? Math.sin(u.attackSwing * Math.PI) * 5.5 : 0;
        const drawX = u.x + Math.cos(u.facing) * lunge;
        const drawY = u.y + Math.sin(u.facing) * lunge;
        ctx.save();
        if (u.stealthed) ctx.globalAlpha = 0.44;
        ctx.translate(drawX, drawY);
        ctx.rotate(u.facing);
        ctx.drawImage(
          baked.units[u.unitClass] as CanvasImageSource,
          -drawSize / 2,
          -drawSize / 2,
          drawSize,
          drawSize
        );
        ctx.restore();
      }

      if (u.hitFlash > 0.05) {
        ctx.save();
        ctx.strokeStyle = '#FB7185';
        ctx.globalAlpha = u.hitFlash * 0.85;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(u.x, u.y, u.radius + 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Worker carry pack indicator
      if (u.unitClass === 'worker' && u.carryAmount > 0 && u.carryKind) {
        const packX = u.x + Math.cos(u.facing) * (u.radius * 0.75);
        const packY = u.y + Math.sin(u.facing) * (u.radius * 0.75);
        ctx.fillStyle =
          u.carryKind === 'biomass' ? '#22C55E' : u.carryKind === 'ore' ? '#E2E8F0' : '#22D3EE';
        ctx.strokeStyle = '#090C12';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(packX, packY, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Subtle active gather/build pulse
      if (u.workPulse > 0.1) {
        const sparkX = u.x + Math.cos(u.facing) * (u.radius + 5);
        const sparkY = u.y + Math.sin(u.facing) * (u.radius + 5);
        ctx.save();
        ctx.strokeStyle = u.order === 'build' ? '#FBBF24' : '#34D399';
        ctx.globalAlpha = u.workPulse * 0.75;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(sparkX, sparkY, 3 + (1 - u.workPulse) * 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // DNA Age Evolution Mutation Pulse
      if (u.mutationPulse > 0) {
        const p = 1 - u.mutationPulse;
        ctx.save();
        ctx.strokeStyle = factionGlow.get(u.factionId) ?? '#FBBF24';
        ctx.globalAlpha = u.mutationPulse * 0.92;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(u.x, u.y, u.radius + 2 + p * 22, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (u.selected || u.hp < u.maxHp) {
        drawHealthBar(ctx, u.x, u.y - u.radius - 13, 30, u.hp / u.maxHp);
      }
    }

    // 6b. Visible Combat Projectiles (ranged, tower, fort, ranged apex)
    for (let i = 0; i < state.projectiles.length; i++) {
      const p = state.projectiles[i];
      if (p.x < viewMinX || p.x > viewMaxX || p.y < viewMinY || p.y > viewMaxY) continue;
      const ptx = Math.floor(p.x / state.map.tileSize);
      const pty = Math.floor(p.y / state.map.tileSize);
      if (
        p.factionId !== state.playerFactionId &&
        ptx >= 0 &&
        pty >= 0 &&
        ptx < state.mapWidth &&
        pty < state.mapHeight &&
        state.fogGrid[pty * state.mapWidth + ptx] !== FogState.Visible
      ) {
        continue;
      }

      ctx.save();
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.radius * 0.95;
      ctx.lineCap = 'round';
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      ctx.moveTo(p.prevX, p.prevY);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = p.color;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    // 6c. Combat VFX (melee slashes, impacts, chain lightning, novas, scan rings, floating callouts)
    for (let i = 0; i < state.combatEffects.length; i++) {
      const fx = state.combatEffects[i];
      const t = Math.min(1, fx.age / fx.duration);
      const alpha = 1 - t;
      ctx.save();
      if (fx.kind === 'slash') {
        const ang = fx.angle ?? 0;
        const r = fx.radius ?? 16;
        ctx.strokeStyle = fx.color;
        ctx.globalAlpha = alpha * 0.92;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, r * (0.7 + t * 0.4), ang - 0.85, ang + 0.85);
        ctx.stroke();
      } else if (fx.kind === 'impact' || fx.kind === 'nova' || fx.kind === 'scan') {
        const maxR = fx.radius ?? 14;
        const r = fx.kind === 'scan' ? 8 + t * maxR * 1.4 : 4 + t * maxR;
        ctx.strokeStyle = fx.color;
        ctx.globalAlpha = alpha * (fx.kind === 'nova' ? 0.9 : 0.82);
        ctx.lineWidth = fx.kind === 'nova' ? 3 : 2;
        if (fx.kind === 'scan') ctx.setLineDash([5, 3]);
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
        ctx.stroke();
      } else if (fx.kind === 'lightning' && fx.x2 !== undefined && fx.y2 !== undefined) {
        ctx.strokeStyle = fx.color;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = 2.4;
        const midX = (fx.x + fx.x2) / 2 + (Math.sin(fx.id * 9.7) * 10);
        const midY = (fx.y + fx.y2) / 2 + (Math.cos(fx.id * 7.3) * 10);
        ctx.beginPath();
        ctx.moveTo(fx.x, fx.y);
        ctx.lineTo(midX, midY);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();
      } else if (fx.kind === 'floatText' && fx.text) {
        ctx.globalAlpha = alpha;
        ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#06090F';
        ctx.fillText(fx.text, fx.x + 1, fx.y - t * 20 + 1);
        ctx.fillStyle = fx.color;
        ctx.fillText(fx.text, fx.x, fx.y - t * 20);
      }
      ctx.restore();
    }

    // 7. Smooth Fog of War shroud
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(fogCanvas, 0, 0, state.map.pixelWidth, state.map.pixelHeight);

    // 7b. Building Placement Ghost Preview (green = valid, red = blocked)
    if (placementCursor.buildingClass) {
      const check = evaluateBuildingPlacement(
        state,
        state.playerFactionId,
        placementCursor.buildingClass,
        placementCursor.worldX,
        placementCursor.worldY
      );
      const fillTile = check.valid ? 'rgba(34, 197, 94, 0.34)' : 'rgba(239, 68, 68, 0.38)';
      const strokeTile = check.valid ? '#22C55E' : '#EF4444';

      ctx.save();
      for (const t of check.tiles) {
        const px = t.tx * TILE_SIZE;
        const py = t.ty * TILE_SIZE;
        ctx.fillStyle = fillTile;
        ctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
        ctx.strokeStyle = strokeTile;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(px + 0.75, py + 0.75, TILE_SIZE - 1.5, TILE_SIZE - 1.5);
      }

      const baked = spriteSets.get(state.playerFactionId);
      if (baked) {
        const drawSize =
          check.buildingClass === 'nexus' || check.buildingClass === 'fort' ? 102 : 78;
        ctx.globalAlpha = check.valid ? 0.74 : 0.45;
        ctx.drawImage(
          baked.buildings[check.buildingClass] as CanvasImageSource,
          check.worldX - drawSize / 2,
          check.worldY - drawSize / 2,
          drawSize,
          drawSize
        );
      }

      // Status caption beneath ghost preview (non-hue-only affordance)
      ctx.globalAlpha = 1;
      const caption = check.valid ? 'Vrij — Klik om te bouwen' : check.reason ?? 'Geblokkeerd';
      ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(caption).width;
      const boxW = tw + 14;
      const boxX = check.worldX - boxW / 2;
      const boxY = check.worldY + check.radius + 10;
      ctx.fillStyle = 'rgba(9, 12, 18, 0.9)';
      ctx.fillRect(boxX, boxY, boxW, 20);
      ctx.strokeStyle = strokeTile;
      ctx.lineWidth = 1;
      ctx.strokeRect(boxX, boxY, boxW, 20);
      ctx.fillStyle = check.valid ? '#86EFAC' : '#FCA5A5';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(caption, check.worldX, boxY + 10);
      ctx.restore();
    }

    ctx.restore(); // exit world space

    // 8. Screen-space drag selection box
    if (dragBox.active) {
      const bx = Math.min(dragBox.startX, dragBox.currX);
      const by = Math.min(dragBox.startY, dragBox.currY);
      const bw = Math.abs(dragBox.currX - dragBox.startX);
      const bh = Math.abs(dragBox.currY - dragBox.startY);
      ctx.fillStyle = 'rgba(52, 211, 153, 0.14)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.9)';
      ctx.lineWidth = 1.25;
      ctx.strokeRect(bx + 0.5, by + 0.5, bw, bh);
    }

    ctx.restore();

    if (frameCount % 2 === 0) {
      renderMinimap();
    }
  };

  let rafId = 0;
  let lastTime = performance.now();
  let accumulator = 0;
  let lastHudSync = 0;
  let frameCount = 0;
  let destroyed = false;

  const loop = (now: number) => {
    if (destroyed) return;
    const rawDt = Math.min(0.25, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    accumulator += rawDt;

    while (accumulator >= FIXED_DT) {
      stepSimulation(FIXED_DT);
      accumulator -= FIXED_DT;
    }

    renderFrame(rawDt, frameCount++);

    if (now - lastHudSync >= 200) {
      lastHudSync = now;
      onHudSnapshot(createHudSnapshot(state, camera.zoom));
    }

    rafId = requestAnimationFrame(loop);
  };

  onHudSnapshot(createHudSnapshot(state, camera.zoom));
  rafId = requestAnimationFrame(loop);

  return {
    destroy: () => {
      destroyed = true;
      cancelAnimationFrame(rafId);
    },
    getCamera: () => ({ ...camera }),
    setCameraCenter: (worldX: number, worldY: number) => {
      camera.x = worldX;
      camera.y = worldY;
      clampCamera();
      renderMinimap();
    },
    panByScreenDelta: (dx: number, dy: number) => {
      camera.x -= dx / camera.zoom;
      camera.y -= dy / camera.zoom;
      clampCamera();
    },
    zoomAtScreenPoint: (screenX: number, screenY: number, deltaY: number) => {
      const before = {
        x: camera.x + (screenX - canvas.clientWidth / 2) / camera.zoom,
        y: camera.y + (screenY - canvas.clientHeight / 2) / camera.zoom,
      };
      const factor = deltaY < 0 ? 1.12 : 1 / 1.12;
      camera.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, camera.zoom * factor));
      camera.x = before.x - (screenX - canvas.clientWidth / 2) / camera.zoom;
      camera.y = before.y - (screenY - canvas.clientHeight / 2) / camera.zoom;
      clampCamera();
    },
    screenToWorld: (screenX: number, screenY: number) => ({
      x: camera.x + (screenX - canvas.clientWidth / 2) / camera.zoom,
      y: camera.y + (screenY - canvas.clientHeight / 2) / camera.zoom,
    }),
    centerOnPlayerNexus: () => {
      const nexus = state.buildings.find((b) => b.factionId === state.playerFactionId);
      if (nexus) {
        camera.x = nexus.x;
        camera.y = nexus.y;
        clampCamera();
        renderMinimap();
      }
    },
    setKeyHeld: (code: string, held: boolean) => {
      if (held) keysHeld.add(code);
      else keysHeld.delete(code);
    },
    setDragBox: (box: DragBoxState) => {
      dragBox = box;
    },
    setPlacementCursor: (cursor: PlacementCursorState) => {
      placementCursor = cursor;
    },
    forceHudSync: () => {
      onHudSnapshot(createHudSnapshot(state, camera.zoom));
    },
  };
}
