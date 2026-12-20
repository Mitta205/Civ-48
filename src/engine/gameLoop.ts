import { AgeTier, BuildingClass, CoreBase, GameSpeed } from '../dna/genomeTypes';
import {
  BakedSpriteSet,
  UnitAnimFrame,
  UnitSpriteSheet,
  bakeFactionSprites,
  bakeUnitSheet,
  facingToDir,
  getUnitSheetRect,
} from '../dna/spriteBaker';
import {
  DecalAndTerraformLayer,
  TerraformBuildingSource,
  bakeTerrain,
  drawRichResourceNode,
  drawRichResourceShadow,
  drawWaterShimmers,
} from '../render/terrainBaker';
import { stepNpcUtilityAi } from '../ai/utilityAi';
import { ResourceKind, ResourceNode, TILE_SIZE } from './mapGen';
import { stepUnitMovement } from './pathfinding';
import {
  AURA_RADIUS_TILES,
  evaluateBuildingPlacement,
  stepEconomyAndBuild,
} from './economyAndBuild';
import { isEnemyUnitVisibleToPlayer, stepCombatAndGenetics } from './combat';
import { TradeCaravanEntity, stepDiplomacyAndTrade } from './diplomacyAndTrade';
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
  setGameSpeed: (speed: GameSpeed) => void;
  forceHudSync: () => void;
}

const FIXED_DT = 0.05; // 20 TPS
const MIN_ZOOM = 0.45;
const MAX_ZOOM = 1.85;
const PAN_SPEED_PX = 620;
const OBLIQUE_Y = 0.6;
const UNIT_CELL_SIZE = 96;
const BUILDING_SPRITE_SIZE = 112;
const UNIT_ANCHOR_X = 0.48;
const UNIT_ANCHOR_Y = 0.61;
const BUILDING_ANCHOR_X = 0.47;
const BUILDING_ANCHOR_Y = 0.65;

type BuildingEntity = GameWorldState['buildings'][number];
type UnitEntity = GameWorldState['units'][number];
type FactionEntity = GameWorldState['factions'][number];

type RenderQueueItem =
  | { kind: 'resource'; groundY: number; x: number; res: ResourceNode }
  | { kind: 'building'; groundY: number; x: number; building: BuildingEntity }
  | { kind: 'unit'; groundY: number; x: number; unit: UnitEntity }
  | { kind: 'caravan'; groundY: number; x: number; caravan: TradeCaravanEntity };

interface AmbientParticle {
  kind: 'spark' | 'dust' | 'smoke' | 'energy';
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  duration: number;
  size: number;
  color: string;
}

interface BuildingTrackSnapshot {
  x: number;
  y: number;
  radius: number;
  dominantBase: CoreBase;
  isConstructed: boolean;
  buildProgress: number;
}

function getBuildingDrawSize(buildingClass: BuildingClass): number {
  if (buildingClass === 'monument') return 178;
  if (buildingClass === 'nexus' || buildingClass === 'fort') return 126;
  if (buildingClass === 'market' || buildingClass === 'foundry') return 118;
  if (buildingClass === 'road') return 48;
  if (buildingClass === 'house') return 94;
  return 104;
}

function getRawResourceColor(kind: ResourceKind): string {
  switch (kind) {
    case 'food':
      return '#EAB308';
    case 'timber':
      return '#22C55E';
    case 'stone':
      return '#CBD5E1';
    case 'ore':
      return '#F59E0B';
    case 'aether':
      return '#22D3EE';
  }
}

function getGoodCargoColor(good: TradeCaravanEntity['good']): string {
  switch (good) {
    case 'food':
      return '#EAB308';
    case 'timber':
      return '#22C55E';
    case 'stone':
      return '#CBD5E1';
    case 'ore':
      return '#F59E0B';
    case 'aether':
      return '#22D3EE';
    case 'materials':
      return '#E5B869';
    case 'alloys':
      return '#94A3B8';
    case 'consumerGoods':
      return '#E879F9';
  }
}

/**
 * Draws a physical unarmed 2.5D Trade Caravan tailored to the faction's historical Era:
 * T1-T2: Pakkar | T3: Huifkar | T4: Stoomtruck | T5: Moderne Vrachtcarrier.
 */
function drawTradeCaravan25D(
  ctx: CanvasRenderingContext2D,
  c: TradeCaravanEntity,
  timeSec: number
): void {
  const dirX = Math.cos(c.facing);
  const flip = dirX < -0.15 ? -1 : 1;
  const bob = Math.sin(timeSec * (c.age >= 4 ? 10 : 7.5) + c.id) * (c.age >= 5 ? 1.4 : 0.9);
  const cargoCol = getGoodCargoColor(c.good);

  ctx.save();
  ctx.translate(c.x, c.y);

  // Ground drop shadow (oblique NW -> SE)
  ctx.fillStyle = c.age >= 5 ? 'rgba(56, 189, 248, 0.24)' : 'rgba(8, 11, 16, 0.42)';
  ctx.beginPath();
  ctx.ellipse(2, 4, c.age >= 4 ? 17 : 15, c.age >= 4 ? 8 : 7, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.scale(flip, 1);
  ctx.translate(0, bob - 3);

  if (c.age <= 2) {
    // T1-T2: Pakkar (wooden pack cart with spoked wheels & strapped goods)
    // Puller figure in front
    ctx.fillStyle = '#334155';
    ctx.fillRect(10, -7, 4, 8);
    ctx.fillStyle = '#FDE68A';
    ctx.beginPath();
    ctx.arc(12, -9.5, 2.6, 0, Math.PI * 2);
    ctx.fill();
    // Wooden shafts
    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(4, -2);
    ctx.lineTo(12, -3);
    ctx.stroke();

    // Cart bed
    ctx.fillStyle = '#854D0E';
    ctx.strokeStyle = '#451A03';
    ctx.lineWidth = 1.2;
    ctx.fillRect(-12, -7, 17, 7);
    ctx.strokeRect(-12, -7, 17, 7);

    // Cargo sacks / crates
    ctx.fillStyle = c.phase === 'outbound' ? cargoCol : '#E5B869';
    ctx.fillRect(-10, -11, 6, 5);
    ctx.fillRect(-3, -12, 6, 6);
    ctx.strokeStyle = 'rgba(11, 14, 20, 0.65)';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(-10, -11, 6, 5);
    ctx.strokeRect(-3, -12, 6, 6);

    // Wooden spoked wheels
    ctx.fillStyle = '#451A03';
    ctx.strokeStyle = '#D97706';
    ctx.lineWidth = 1.4;
    for (const wx of [-8, 1]) {
      ctx.beginPath();
      ctx.arc(wx, 1.5, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else if (c.age === 3) {
    // T3: Huifkar (medieval covered merchant wagon with canvas arch)
    // Chassis
    ctx.fillStyle = '#6B4226';
    ctx.strokeStyle = '#2A180C';
    ctx.lineWidth = 1.2;
    ctx.fillRect(-13, -5, 22, 6);
    ctx.strokeRect(-13, -5, 22, 6);

    // Arched canvas canopy
    ctx.fillStyle = '#F3EAD8';
    ctx.beginPath();
    ctx.moveTo(-12, -5);
    ctx.quadraticCurveTo(-12, -17, -2, -17);
    ctx.quadraticCurveTo(8, -17, 8, -5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#B8A88A';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Faction stripe across canopy
    ctx.fillStyle = c.teamColor;
    ctx.fillRect(-11, -9, 18, 2.5);

    // Cargo peeking at rear + driver seat in front
    ctx.fillStyle = cargoCol;
    ctx.fillRect(-12.5, -10.5, 3, 5);
    ctx.fillStyle = '#E5B869';
    ctx.beginPath();
    ctx.arc(10.5, -8, 2.4, 0, Math.PI * 2);
    ctx.fill();

    // Iron-rimmed wagon wheels
    for (const wx of [-9, 4]) {
      ctx.fillStyle = '#3F2312';
      ctx.strokeStyle = '#E5B869';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(wx, 2, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else if (c.age === 4) {
    // T4: Stoomtruck (industrial iron steam lorry with brass smokestack)
    // Heavy cargo flatbed
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.2;
    ctx.fillRect(-14, -7, 18, 8);
    ctx.strokeRect(-14, -7, 18, 8);

    // Stacked industrial crates
    ctx.fillStyle = c.phase === 'outbound' ? cargoCol : '#E5B869';
    ctx.fillRect(-12, -13, 14, 6.5);
    ctx.strokeStyle = '#1E293B';
    ctx.strokeRect(-12, -13, 14, 6.5);

    // Iron engine cab & brass boiler chimney
    ctx.fillStyle = '#475569';
    ctx.fillRect(4, -12, 9, 13);
    ctx.strokeRect(4, -12, 9, 13);
    ctx.fillStyle = c.teamColor;
    ctx.fillRect(5, -6, 7, 3);
    ctx.fillStyle = '#E5B869';
    ctx.fillRect(9.5, -18, 2.6, 7);

    // Animated steam puff
    const puff = (timeSec * 2.5 + c.id) % 1;
    ctx.fillStyle = `rgba(226, 232, 240, ${(1 - puff) * 0.65})`;
    ctx.beginPath();
    ctx.arc(10.8 - puff * 6, -20 - puff * 8, 2.2 + puff * 3, 0, Math.PI * 2);
    ctx.fill();

    // Heavy iron wheels
    for (const wx of [-10, 0, 9]) {
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(wx, 2.2, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else {
    // T5: Moderne Vrachtcarrier (sleek composite hover-freighter with glowing cargo pods)
    // Anti-grav hover glow
    ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.fillRect(-13, 1, 26, 2.5);

    // Sleek composite hull
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-15, -2);
    ctx.lineTo(-12, -10);
    ctx.lineTo(10, -10);
    ctx.lineTo(16, -4);
    ctx.lineTo(14, 1);
    ctx.lineTo(-14, 1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Illuminated cargo pods
    ctx.fillStyle = c.phase === 'outbound' ? cargoCol : '#E5B869';
    ctx.fillRect(-10, -13, 8, 4);
    ctx.fillRect(-1, -13, 8, 4);

    // Cockpit visor & team light rail
    ctx.fillStyle = '#38BDF8';
    ctx.fillRect(8, -8, 5, 3);
    ctx.fillStyle = c.teamColor;
    ctx.fillRect(-12, -4, 22, 2);
  }

  // Small fluttering guild pennant showing direction (gold = export, emerald = import)
  ctx.fillStyle = c.direction === 'export' ? '#FDE047' : '#34D399';
  ctx.beginPath();
  ctx.moveTo(-13, -12);
  ctx.lineTo(-13, -19);
  ctx.lineTo(-19, -16.5);
  ctx.lineTo(-13, -14);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawRoadTileSegment(
  ctx: CanvasRenderingContext2D,
  px: number,
  py: number,
  age: AgeTier,
  teamColor: string,
  n: boolean,
  e: boolean,
  s: boolean,
  w: boolean
): void {
  const cx = px + TILE_SIZE * 0.5;
  const cy = py + TILE_SIZE * 0.5;
  const half = TILE_SIZE * 0.5;
  const roadW = age <= 1 ? 14 : age === 2 ? 16 : age === 3 ? 19 : age === 4 ? 21 : 22;
  const halfW = roadW * 0.5;

  const baseFill =
    age <= 1
      ? '#9A7D56'
      : age === 2
      ? '#8F8573'
      : age === 3
      ? '#737B86'
      : age === 4
      ? '#555E6B'
      : '#262E3B';
  const curbFill =
    age <= 1
      ? 'rgba(72, 55, 35, 0.58)'
      : age === 2
      ? 'rgba(84, 76, 63, 0.72)'
      : age === 3
      ? 'rgba(42, 48, 58, 0.85)'
      : age === 4
      ? 'rgba(203, 213, 225, 0.52)'
      : 'rgba(148, 163, 184, 0.42)';

  const drawRibbon = (width: number, color: string) => {
    ctx.fillStyle = color;
    const hw = width * 0.5;
    // Center hub
    ctx.fillRect(cx - hw, cy - hw, width, width);
    if (n) ctx.fillRect(cx - hw, py, width, half);
    if (s) ctx.fillRect(cx - hw, cy, width, half);
    if (w) ctx.fillRect(px, cy - hw, half, width);
    if (e) ctx.fillRect(cx, cy - hw, half, width);
  };

  // Outer curb / shoulder
  drawRibbon(roadW + 4, curbFill);
  // Core surface
  drawRibbon(roadW, baseFill);

  // Era-specific surface texture
  if (age <= 1) {
    // T1: Dirt path ruts & worn soil flecks
    ctx.fillStyle = 'rgba(214, 188, 148, 0.35)';
    ctx.fillRect(cx - 3, cy - 2, 6, 4);
    ctx.fillStyle = 'rgba(76, 56, 34, 0.35)';
    ctx.fillRect(cx - halfW + 2, cy - 3, 2, 2);
    ctx.fillRect(cx + halfW - 4, cy + 2, 2, 2);
  } else if (age === 2) {
    // T2: Dressed gravel & stone specks
    ctx.fillStyle = 'rgba(226, 217, 198, 0.32)';
    ctx.fillRect(cx - 5, cy - 4, 3, 2);
    ctx.fillRect(cx + 2, cy + 2, 3, 2);
    ctx.fillRect(cx - 2, cy + 3, 2, 2);
  } else if (age === 3) {
    // T3: Medieval cobblestone blocks
    ctx.fillStyle = 'rgba(203, 213, 225, 0.28)';
    ctx.fillRect(cx - 6, cy - 5, 5, 3);
    ctx.fillRect(cx + 1, cy - 5, 5, 3);
    ctx.fillRect(cx - 4, cy, 5, 3);
    ctx.fillRect(cx + 3, cy, 4, 3);
    ctx.fillRect(cx - 6, cy + 4, 5, 2);
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.45)';
    ctx.lineWidth = 0.8;
    ctx.strokeRect(cx - 6, cy - 5, 5, 3);
    ctx.strokeRect(cx - 4, cy, 5, 3);
  } else if (age === 4) {
    // T4: Paved industrial boulevard with crisp pale curb lines & center crown
    ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.fillRect(cx - 2, cy - 2, 4, 4);
    ctx.fillStyle = 'rgba(241, 245, 249, 0.32)';
    if (n || s) ctx.fillRect(cx - 0.8, py + 4, 1.6, TILE_SIZE - 8);
    if (w || e) ctx.fillRect(px + 4, cy - 0.8, TILE_SIZE - 8, 1.6);
  } else {
    // T5: Modern dark composite roadway with luminous faction-tinted centerline
    ctx.fillStyle = teamColor;
    ctx.globalAlpha = 0.72;
    if (n) ctx.fillRect(cx - 1, py + 2, 2, 10);
    if (s) ctx.fillRect(cx - 1, cy + 4, 2, 10);
    if (w) ctx.fillRect(px + 2, cy - 1, 10, 2);
    if (e) ctx.fillRect(cx + 4, cy - 1, 10, 2);
    if (!n && !s && !w && !e) ctx.fillRect(cx - 2, cy - 2, 4, 4);
    ctx.globalAlpha = 1;
  }
}

function getUnitDrawSize(unitClass: UnitEntity['unitClass']): number {
  if (unitClass === 'apex') return 68;
  if (unitClass === 'worker') return 48;
  if (unitClass === 'vanguard') return 58;
  return 54;
}

function drawHealthBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  ratio: number
): void {
  const h = 4;
  const left = x - width / 2;
  ctx.fillStyle = 'rgba(9, 12, 18, 0.88)';
  ctx.fillRect(left - 1, y - 1, width + 2, h + 2);
  ctx.fillStyle = ratio > 0.55 ? '#22C55E' : ratio > 0.25 ? '#F59E0B' : '#EF4444';
  ctx.fillRect(left, y, Math.max(1, width * Math.max(0, Math.min(1, ratio))), h);
}

/**
 * Draws the excavated ground pad and survey markers beneath an under-construction building
 * (rendered on the ground pass before Y-sorted structures and units).
 */
function drawConstructionGroundPad(
  ctx: CanvasRenderingContext2D,
  b: BuildingEntity,
  dominantBase: CoreBase
): void {
  const halfSpan = (b.footprint * TILE_SIZE) * 0.48;
  const halfH = halfSpan * 0.68;
  const isMetallic = dominantBase === 'F' || dominantBase === 'K' || dominantBase === 'O';

  ctx.save();

  // Fixed NW -> SE ambient drop shadow under foundation pit
  ctx.fillStyle = 'rgba(10, 13, 18, 0.34)';
  ctx.beginPath();
  ctx.ellipse(b.x + 6, b.y + 5, halfSpan * 1.02, halfH * 1.02, 0, 0, Math.PI * 2);
  ctx.fill();

  // Compacted earth / gravel work pad
  ctx.fillStyle = isMetallic ? 'rgba(54, 58, 66, 0.82)' : 'rgba(98, 84, 62, 0.82)';
  ctx.beginPath();
  ctx.ellipse(b.x, b.y + 1, halfSpan * 0.96, halfH * 0.94, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle recessed foundation bevel frame
  ctx.strokeStyle = isMetallic ? 'rgba(148, 163, 184, 0.45)' : 'rgba(196, 164, 114, 0.45)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(b.x - halfSpan * 0.86, b.y + halfH * 0.12);
  ctx.lineTo(b.x, b.y - halfH * 0.78);
  ctx.lineTo(b.x + halfSpan * 0.86, b.y + halfH * 0.12);
  ctx.lineTo(b.x, b.y + halfH * 0.92);
  ctx.closePath();
  ctx.stroke();

  // Timber/steel material stack resting near front-left corner
  const sx = b.x - halfSpan * 0.64;
  const sy = b.y + halfH * 0.56;
  ctx.fillStyle = isMetallic ? '#64748B' : '#926239';
  ctx.fillRect(sx - 6, sy - 2, 12, 3);
  ctx.fillStyle = isMetallic ? '#94A3B8' : '#B8804C';
  ctx.fillRect(sx - 5, sy - 4.5, 10, 2.5);

  ctx.restore();
}

/**
 * Draws a true 2.5D wooden/metallic scaffolding construction that rises from bottom to top
 * around the solid clipped building sprite, with cross-bracing, work planks, and crane jib.
 */
function drawBuildingScaffolding25D(
  ctx: CanvasRenderingContext2D,
  b: BuildingEntity,
  buildingSprite: CanvasImageSource | null,
  drawSize: number,
  dominantBase: CoreBase,
  teamColor: string,
  timeSec: number
): void {
  const progress = Math.max(0.02, Math.min(1, b.buildProgress));
  const isMetallic = dominantBase === 'F' || dominantBase === 'K' || dominantBase === 'O';

  const halfW = (b.footprint * TILE_SIZE) * 0.42;
  const halfD = halfW * 0.54;
  const fullHeight = b.buildingClass === 'nexus' || b.buildingClass === 'fort' ? 54 : b.buildingClass === 'tower' ? 50 : 40;
  const scaffoldH = fullHeight * Math.min(1, 0.28 + progress * 0.82);

  // Fade outer scaffold cage smoothly in the final 10% as the building finishes
  const cageAlpha = progress > 0.9 ? Math.max(0.15, (1 - progress) / 0.1) : 1;

  // Material palette (timber + bronze joints OR riveted steel girders)
  const poleBack = isMetallic ? '#475569' : '#6B4423';
  const poleFront = isMetallic ? '#7C8BA1' : '#9A6334';
  const poleRim = isMetallic ? '#CBD5E1' : '#D4A16A';
  const braceColor = isMetallic ? '#334155' : '#57361B';
  const plankTop = isMetallic ? '#64748B' : '#B6834D';
  const plankEdge = isMetallic ? '#1E293B' : '#4A2D15';

  // 4 corner posts in 2.5D diamond/oblique footprint (back-N, left-W, right-E, front-S)
  const pBackL = { x: b.x - halfW * 0.84, y: b.y - halfD * 0.72 };
  const pBackR = { x: b.x + halfW * 0.84, y: b.y - halfD * 0.72 };
  const pFrontL = { x: b.x - halfW * 0.92, y: b.y + halfD * 0.78 };
  const pFrontR = { x: b.x + halfW * 0.92, y: b.y + halfD * 0.78 };

  const tierFracs = [0.33, 0.66, 0.98];

  const drawVerticalPost = (px: number, py: number, h: number, mainCol: string, rimCol: string) => {
    ctx.strokeStyle = mainCol;
    ctx.lineWidth = 3.1;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px, py - h);
    ctx.stroke();

    // NW sunlit bevel edge
    ctx.strokeStyle = rimCol;
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.moveTo(px - 1, py);
    ctx.lineTo(px - 1, py - h);
    ctx.stroke();
  };

  const drawCrossBrace = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    z0: number,
    z1: number
  ) => {
    ctx.strokeStyle = braceColor;
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.moveTo(ax, ay - z0);
    ctx.lineTo(bx, by - z1);
    ctx.moveTo(bx, by - z0);
    ctx.lineTo(ax, ay - z1);
    ctx.stroke();
  };

  const drawPlankDeck = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    z: number
  ) => {
    ctx.strokeStyle = plankEdge;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(ax, ay - z + 1);
    ctx.lineTo(bx, by - z + 1);
    ctx.stroke();

    ctx.strokeStyle = plankTop;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(ax, ay - z);
    ctx.lineTo(bx, by - z);
    ctx.stroke();
  };

  // --- PASS A: Back scaffold frame (behind the rising structure) ---
  ctx.save();
  ctx.globalAlpha = cageAlpha;
  ctx.lineCap = 'round';

  // Fixed SE scaffold shadow streaks
  ctx.fillStyle = 'rgba(10, 13, 18, 0.22)';
  ctx.beginPath();
  ctx.moveTo(pBackR.x, pBackR.y);
  ctx.lineTo(pBackR.x + scaffoldH * 0.45, pBackR.y + scaffoldH * 0.28);
  ctx.lineTo(pFrontR.x + scaffoldH * 0.45, pFrontR.y + scaffoldH * 0.28);
  ctx.lineTo(pFrontR.x, pFrontR.y);
  ctx.closePath();
  ctx.fill();

  drawVerticalPost(pBackL.x, pBackL.y, scaffoldH, poleBack, poleRim);
  drawVerticalPost(pBackR.x, pBackR.y, scaffoldH, poleBack, poleRim);

  let prevZ = 0;
  for (const tf of tierFracs) {
    const z = fullHeight * tf;
    if (z > scaffoldH + 2) break;
    const clampedZ = Math.min(z, scaffoldH);
    drawCrossBrace(pBackL.x, pBackL.y, pBackR.x, pBackR.y, prevZ, clampedZ);
    drawPlankDeck(pBackL.x - 2, pBackL.y, pBackR.x + 2, pBackR.y, clampedZ);
    prevZ = clampedZ;
  }

  // Side rear-to-front bracing
  drawCrossBrace(pBackL.x, pBackL.y, pFrontL.x, pFrontL.y, 0, scaffoldH * 0.65);
  drawCrossBrace(pBackR.x, pBackR.y, pFrontR.x, pFrontR.y, 0, scaffoldH * 0.65);
  ctx.restore();

  // --- PASS B: Solid 2.5D building rising from bottom to top via vertical clip ---
  if (buildingSprite) {
    const imgX = b.x - drawSize * BUILDING_ANCHOR_X;
    const imgY = b.y - drawSize * BUILDING_ANCHOR_Y;
    const plinthBottomY = b.y + drawSize * 0.27;
    const spireTopY = b.y - drawSize * 0.62;
    const revealFrac = 0.14 + 0.86 * progress;
    const revealCutY = plinthBottomY - (plinthBottomY - spireTopY) * revealFrac;

    ctx.save();
    ctx.beginPath();
    ctx.rect(imgX - 6, revealCutY, drawSize + 12, plinthBottomY - revealCutY + 14);
    ctx.clip();
    ctx.drawImage(buildingSprite, imgX, imgY, drawSize, drawSize);
    ctx.restore();

    // Active construction lip / exposed masonry beam along the rising horizon
    if (progress < 0.96) {
      const deckW = halfW * (0.95 - progress * 0.28);
      ctx.save();
      ctx.strokeStyle = isMetallic ? 'rgba(226, 232, 240, 0.55)' : 'rgba(224, 188, 132, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(b.x - deckW, revealCutY + 1);
      ctx.lineTo(b.x + deckW, revealCutY + 1);
      ctx.stroke();
      ctx.restore();
    }
  }

  // --- PASS C: Front scaffold uprights, work decks, cross-bracing & hoist crane ---
  ctx.save();
  ctx.globalAlpha = cageAlpha;
  ctx.lineCap = 'round';

  drawVerticalPost(pFrontL.x, pFrontL.y, scaffoldH, poleFront, poleRim);
  drawVerticalPost(pFrontR.x, pFrontR.y, scaffoldH, poleFront, poleRim);

  prevZ = 0;
  for (const tf of tierFracs) {
    const z = fullHeight * tf;
    if (z > scaffoldH + 2) break;
    const clampedZ = Math.min(z, scaffoldH);
    drawCrossBrace(pFrontL.x, pFrontL.y, pFrontR.x, pFrontR.y, prevZ, clampedZ);
    drawPlankDeck(pFrontL.x - 3, pFrontL.y, pFrontR.x + 3, pFrontR.y, clampedZ);
    // Side connector ledges
    drawPlankDeck(pBackL.x, pBackL.y, pFrontL.x, pFrontL.y, clampedZ);
    drawPlankDeck(pBackR.x, pBackR.y, pFrontR.x, pFrontR.y, clampedZ);
    prevZ = clampedZ;
  }

  // Pivoting timber/iron hoist crane jib mounted atop the front-right scaffold pole
  if (progress > 0.12 && progress < 0.95) {
    const craneBaseX = pFrontR.x;
    const craneBaseY = pFrontR.y - scaffoldH;
    const sway = Math.sin(timeSec * 1.4 + b.x * 0.03) * 4;
    const jibTipX = b.x + sway;
    const jibTipY = craneBaseY - 11;
    const hookDrop = 8 + Math.sin(timeSec * 2.1 + b.y * 0.02) * 3;

    // Crane arm
    ctx.strokeStyle = poleFront;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(craneBaseX, craneBaseY + 4);
    ctx.lineTo(jibTipX, jibTipY);
    ctx.stroke();

    // Support stay wire
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(craneBaseX, craneBaseY - 6);
    ctx.lineTo(jibTipX, jibTipY);
    ctx.moveTo(jibTipX, jibTipY);
    ctx.lineTo(jibTipX, jibTipY + hookDrop);
    ctx.stroke();

    // Hoisted block / team banner flag on crane post
    ctx.fillStyle = isMetallic ? '#94A3B8' : '#C89B63';
    ctx.fillRect(jibTipX - 3, jibTipY + hookDrop, 6, 4.5);

    ctx.fillStyle = teamColor;
    ctx.beginPath();
    ctx.moveTo(craneBaseX, craneBaseY - 6);
    ctx.lineTo(craneBaseX + 8, craneBaseY - 3.5);
    ctx.lineTo(craneBaseX, craneBaseY - 1);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Generates deterministic jagged lightning polyline points between (x1, y1) and (x2, y2).
 */
function buildLightningPoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  seed: number
): Array<{ x: number; y: number }> {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const segments = Math.max(4, Math.min(7, Math.round(len / 26)));
  const pts: Array<{ x: number; y: number }> = [{ x: x1, y: y1 }];
  for (let i = 1; i < segments; i++) {
    const t = i / segments;
    const envelope = Math.sin(t * Math.PI);
    const jitter = Math.sin(seed * 13.7 + i * 7.9) * Math.min(13, len * 0.16) * envelope;
    pts.push({
      x: x1 + dx * t + nx * jitter,
      y: y1 + dy * t + ny * jitter,
    });
  }
  pts.push({ x: x2, y: y2 });
  return pts;
}

export function startGameLoop(
  canvas: HTMLCanvasElement,
  minimapCanvas: HTMLCanvasElement | null,
  state: GameWorldState,
  onHudSnapshot: (snapshot: HudSnapshot) => void
): GameLoopController {
  const ctx = canvas.getContext('2d')!;
  const minimapCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;

  // 1. Organic 2.5D Terrain & Persistent Decal/DNA-Terraforming Layer
  const terrainCanvas = bakeTerrain(state.map);
  const decalLayer = new DecalAndTerraformLayer(state.map);

  // Fast faction lookup & Age-aware lazy sprite caches
  const factionById = new Map<string, FactionEntity>();
  const factionGlow = new Map<string, string>();
  const buildingSpritesByAge = new Map<string, BakedSpriteSet>();
  const unitSheetsByAge = new Map<string, UnitSpriteSheet>();

  const getFactionAge = (factionId: string): AgeTier =>
    (state.factionRuntime[factionId]?.age ?? 1) as AgeTier;

  const getFactionBuildingSprites = (faction: FactionEntity): BakedSpriteSet => {
    const age = getFactionAge(faction.id);
    const key = `${faction.id}|${age}`;
    let baked = buildingSpritesByAge.get(key);
    if (!baked) {
      baked = bakeFactionSprites(faction.profile, faction.teamColor, BUILDING_SPRITE_SIZE, age);
      buildingSpritesByAge.set(key, baked);
    }
    return baked;
  };

  const getFactionUnitSheet = (faction: FactionEntity): UnitSpriteSheet => {
    const age = getFactionAge(faction.id);
    const key = `${faction.id}|${age}`;
    let sheet = unitSheetsByAge.get(key);
    if (!sheet) {
      sheet = bakeUnitSheet(faction.profile, faction.teamColor, age, UNIT_CELL_SIZE);
      unitSheetsByAge.set(key, sheet);
    }
    return sheet;
  };

  for (const faction of state.factions) {
    factionById.set(faction.id, faction);
    factionGlow.set(faction.id, faction.profile.morphology.glowColor || faction.teamColor);
    // Pre-warm starting Age sprites so frame 1 is instant
    getFactionBuildingSprites(faction);
    getFactionUnitSheet(faction);
  }

  // Track buildings for DNA terraforming, active construction detection & destroyed rubble decals
  const trackedBuildings = new Map<number, BuildingTrackSnapshot>();
  const activelyBuildingIds = new Set<number>();
  const stampedEffectIds = new Set<number>();
  const terraformScratch: TerraformBuildingSource[] = [];

  const buildTerraformSources = (): TerraformBuildingSource[] => {
    terraformScratch.length = 0;
    for (let i = 0; i < state.buildings.length; i++) {
      const b = state.buildings[i];
      if (b.hp <= 0 || !b.isConstructed) continue;
      const faction = factionById.get(b.factionId);
      if (!faction) continue;
      terraformScratch.push({
        id: b.id,
        x: b.x,
        y: b.y,
        dominantBase: faction.profile.dominantBase,
        teamColor: faction.teamColor,
        radiusTiles: b.buildingClass === 'nexus' ? 5.0 : b.buildingClass === 'fort' ? 4.8 : 4.2,
        completed: true,
      });
    }
    return terraformScratch;
  };

  // Seed initial subtle DNA terraforming around starting Nexuses at t=0
  decalLayer.updateTerraforming(buildTerraformSources(), 2.4);
  for (const b of state.buildings) {
    const faction = factionById.get(b.factionId);
    if (!faction) continue;
    trackedBuildings.set(b.id, {
      x: b.x,
      y: b.y,
      radius: b.radius,
      dominantBase: faction.profile.dominantBase,
      isConstructed: b.isConstructed,
      buildProgress: b.buildProgress,
    });
  }

  // 5. High-resolution smoothly filtered Fog of War shroud (zero 32px pixel blocks)
  const fogScale = 2; // 160x160 supersampled + 3-pass separable Gaussian blur
  const fogW = state.mapWidth * fogScale;
  const fogH = state.mapHeight * fogScale;
  const fogCanvas = document.createElement('canvas');
  fogCanvas.width = fogW;
  fogCanvas.height = fogH;
  const fogCtx = fogCanvas.getContext('2d')!;
  const fogImage = fogCtx.createImageData(fogW, fogH);

  const fogTargetGrid = new Float32Array(state.mapWidth * state.mapHeight);
  const fogSmoothGrid = new Float32Array(state.mapWidth * state.mapHeight);
  const fogUpA = new Float32Array(fogW * fogH);
  const fogUpB = new Float32Array(fogW * fogH);
  // Subtle deterministic organic edge noise breaks any remaining axis-aligned grid feel
  const fogEdgeNoise = new Float32Array(fogW * fogH);
  for (let y = 0; y < fogH; y++) {
    for (let x = 0; x < fogW; x++) {
      let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
      n = (n ^ (n >>> 13)) >>> 0;
      n = Math.imul(n, 1274126177) >>> 0;
      fogEdgeNoise[y * fogW + x] = (((n ^ (n >>> 16)) >>> 0) / 4294967296 - 0.5) * 0.045;
    }
  }

  const readFogGridToTarget = () => {
    const fog = state.fogGrid;
    for (let i = 0; i < fog.length; i++) {
      const v = fog[i];
      fogTargetGrid[i] = v === FogState.Visible ? 0.0 : v === FogState.Explored ? 0.56 : 0.96;
    }
  };
  readFogGridToTarget();
  fogSmoothGrid.set(fogTargetGrid);
  let fogVisualDirty = true;

  const rebuildFilteredFogCanvas = () => {
    const gw = state.mapWidth;
    const gh = state.mapHeight;

    // Bilinear upsample from 80x80 -> 160x160
    for (let y = 0; y < fogH; y++) {
      const gy = Math.max(0, Math.min(gh - 1.0001, (y + 0.5) / fogScale - 0.5));
      const y0 = Math.floor(gy);
      const y1 = Math.min(gh - 1, y0 + 1);
      const ty = gy - y0;
      const r0 = y0 * gw;
      const r1 = y1 * gw;
      const dstRow = y * fogW;

      for (let x = 0; x < fogW; x++) {
        const gx = Math.max(0, Math.min(gw - 1.0001, (x + 0.5) / fogScale - 0.5));
        const x0 = Math.floor(gx);
        const x1 = Math.min(gw - 1, x0 + 1);
        const tx = gx - x0;
        const a = fogSmoothGrid[r0 + x0] + (fogSmoothGrid[r0 + x1] - fogSmoothGrid[r0 + x0]) * tx;
        const b = fogSmoothGrid[r1 + x0] + (fogSmoothGrid[r1 + x1] - fogSmoothGrid[r1 + x0]) * tx;
        fogUpA[dstRow + x] = a + (b - a) * ty;
      }
    }

    // 3 separable 5-tap Gaussian blur passes [1, 4, 6, 4, 1] / 16 -> silky cloud-like shroud edges
    for (let pass = 0; pass < 3; pass++) {
      // Horizontal
      for (let y = 0; y < fogH; y++) {
        const row = y * fogW;
        for (let x = 0; x < fogW; x++) {
          const xm2 = x > 1 ? x - 2 : 0;
          const xm1 = x > 0 ? x - 1 : 0;
          const xp1 = x < fogW - 1 ? x + 1 : fogW - 1;
          const xp2 = x < fogW - 2 ? x + 2 : fogW - 1;
          fogUpB[row + x] =
            (fogUpA[row + xm2] +
              fogUpA[row + xm1] * 4 +
              fogUpA[row + x] * 6 +
              fogUpA[row + xp1] * 4 +
              fogUpA[row + xp2]) *
            0.0625;
        }
      }
      // Vertical
      for (let y = 0; y < fogH; y++) {
        const ym2 = (y > 1 ? y - 2 : 0) * fogW;
        const ym1 = (y > 0 ? y - 1 : 0) * fogW;
        const y0 = y * fogW;
        const yp1 = (y < fogH - 1 ? y + 1 : fogH - 1) * fogW;
        const yp2 = (y < fogH - 2 ? y + 2 : fogH - 1) * fogW;
        for (let x = 0; x < fogW; x++) {
          fogUpA[y0 + x] =
            (fogUpB[ym2 + x] +
              fogUpB[ym1 + x] * 4 +
              fogUpB[y0 + x] * 6 +
              fogUpB[yp1 + x] * 4 +
              fogUpB[yp2 + x]) *
            0.0625;
        }
      }
    }

    const data = fogImage.data;
    for (let i = 0; i < fogUpA.length; i++) {
      const p = i << 2;
      const raw = fogUpA[i];
      if (raw <= 0.012) {
        data[p] = 0;
        data[p + 1] = 0;
        data[p + 2] = 0;
        data[p + 3] = 0;
        continue;
      }
      // Apply gentle mist grain only along transitional shroud edges
      const edgeWeight = Math.sin(Math.min(1, raw) * Math.PI);
      const density = Math.max(0, Math.min(1, raw + fogEdgeNoise[i] * edgeWeight));
      // Deep atmospheric indigo-charcoal shroud (slightly cooler in explored mist, deeper in shroud)
      const deepT = Math.max(0, Math.min(1, (density - 0.5) / 0.45));
      data[p] = Math.round(9 - deepT * 4);
      data[p + 1] = Math.round(14 - deepT * 6);
      data[p + 2] = Math.round(23 - deepT * 9);
      data[p + 3] = Math.round(density * 246);
    }

    fogCtx.putImageData(fogImage, 0, 0);
    fogVisualDirty = false;
  };

  rebuildFilteredFogCanvas();

  const syncFogTexture = (dt: number) => {
    if (state.fogDirty) {
      readFogGridToTarget();
      state.fogDirty = false;
      fogVisualDirty = true;
    }

    // Smoothly glide fog transitions so scout vision reveals effortlessly
    const ease = Math.min(1, Math.max(0.08, dt * 11));
    let maxDiff = 0;
    for (let i = 0; i < fogSmoothGrid.length; i++) {
      const diff = fogTargetGrid[i] - fogSmoothGrid[i];
      const absDiff = Math.abs(diff);
      if (absDiff > 0.002) {
        fogSmoothGrid[i] += diff * ease;
        if (absDiff > maxDiff) maxDiff = absDiff;
      } else if (absDiff > 0) {
        fogSmoothGrid[i] = fogTargetGrid[i];
      }
    }

    if (fogVisualDirty || maxDiff > 0.003) {
      rebuildFilteredFogCanvas();
    }
  };

  // Visual-only ambient particles (welding sparks, construction dust, foundry smoke, energy motes)
  const particles: AmbientParticle[] = [];
  const MAX_PARTICLES = 220;
  let particleEmitAccum = 0;
  let particleRng = 0x5f3759df;
  const nextRand = (): number => {
    particleRng = (Math.imul(particleRng, 1664525) + 1013904223) >>> 0;
    return particleRng / 4294967296;
  };

  const spawnParticle = (p: AmbientParticle) => {
    if (particles.length >= MAX_PARTICLES) {
      particles.shift();
    }
    particles.push(p);
  };

  // Pre-allocated Y-sorted render queue (avoids per-frame allocation)
  const renderQueue: RenderQueueItem[] = [];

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
    stepDiplomacyAndTrade(state, dt);

    // Sync DNA terraforming around completed buildings, detect active construction & destroyed rubble
    activelyBuildingIds.clear();
    const aliveIds = new Set<number>();
    for (let i = 0; i < state.buildings.length; i++) {
      const b = state.buildings[i];
      if (b.hp <= 0) continue;
      aliveIds.add(b.id);
      const prev = trackedBuildings.get(b.id);
      if (prev) {
        if (!b.isConstructed && b.buildProgress > prev.buildProgress + 0.0001) {
          activelyBuildingIds.add(b.id);
        }
        prev.isConstructed = b.isConstructed;
        prev.buildProgress = b.buildProgress;
      } else {
        const faction = factionById.get(b.factionId);
        if (faction) {
          trackedBuildings.set(b.id, {
            x: b.x,
            y: b.y,
            radius: b.radius,
            dominantBase: faction.profile.dominantBase,
            isConstructed: b.isConstructed,
            buildProgress: b.buildProgress,
          });
        }
      }
    }

    // Stamp permanent rubble craters where buildings were destroyed
    for (const [id, snap] of trackedBuildings) {
      if (!aliveIds.has(id)) {
        if (snap.isConstructed) {
          decalLayer.stampBuildingRubble(snap.x, snap.y, snap.radius * 0.92, snap.dominantBase, id);
        } else {
          decalLayer.stampScorch(snap.x, snap.y, snap.radius * 0.65, 0.55, id);
        }
        trackedBuildings.delete(id);
      }
    }

    // Also mark construction sites where a worker is visibly working nearby
    for (let i = 0; i < state.units.length; i++) {
      const u = state.units[i];
      if (u.hp <= 0 || u.unitClass !== 'worker' || u.order !== 'build' || u.workPulse <= 0.05) {
        continue;
      }
      for (let j = 0; j < state.buildings.length; j++) {
        const b = state.buildings[j];
        if (b.hp <= 0 || b.isConstructed || b.factionId !== u.factionId) continue;
        const d = Math.hypot(b.x - u.x, b.y - u.y);
        if (d <= b.radius + 46) {
          activelyBuildingIds.add(b.id);
          break;
        }
      }
    }

    // Advance gradual DNA-Terraforming on the OffscreenCanvas decal layer
    decalLayer.updateTerraforming(buildTerraformSources(), dt);

    // Stamp craters for nova effects (and subtle scorch marks for heavy impacts)
    const activeFxIds = new Set<number>();
    for (let i = 0; i < state.combatEffects.length; i++) {
      const fx = state.combatEffects[i];
      activeFxIds.add(fx.id);
      if (stampedEffectIds.has(fx.id)) continue;
      if (fx.kind === 'nova') {
        stampedEffectIds.add(fx.id);
        const craterR = Math.max(16, Math.min(36, (fx.radius ?? 24) * 0.72));
        decalLayer.stampCrater(fx.x, fx.y, craterR, fx.id);
      } else if (fx.kind === 'impact' && (fx.radius ?? 0) >= 16) {
        stampedEffectIds.add(fx.id);
        decalLayer.stampScorch(fx.x, fx.y, (fx.radius ?? 16) * 0.55, 0.34, fx.id);
      }
    }
    if (stampedEffectIds.size > 160) {
      for (const id of stampedEffectIds) {
        if (!activeFxIds.has(id)) stampedEffectIds.delete(id);
      }
    }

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
      syncFogTexture(1);
      onHudSnapshot(createHudSnapshot(state, camera.zoom));
      return;
    }

    if (state.tick % 2 === 0) {
      updateFogOfWar(state);
    }
  };

  const updateAndEmitAmbientParticles = (
    frameDt: number,
    viewMinX: number,
    viewMaxX: number,
    viewMinY: number,
    viewMaxY: number
  ) => {
    // Advance existing particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.age += frameDt;
      if (p.age >= p.duration) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * frameDt;
      p.y += p.vy * frameDt;
      if (p.kind === 'spark') {
        p.vy += 120 * frameDt; // ballistic arc
        p.vx *= Math.pow(0.25, frameDt);
      } else if (p.kind === 'smoke' || p.kind === 'dust') {
        p.vx += 4.5 * frameDt; // gentle NW -> SE breeze drift
        p.size += frameDt * (p.kind === 'smoke' ? 5.2 : 6.0);
      } else if (p.kind === 'energy') {
        p.x += Math.sin(state.elapsedSeconds * 3.6 + p.y * 0.08) * 8 * frameDt;
      }
    }

    // Emit fresh particles at ~16 Hz
    particleEmitAccum += frameDt;
    if (particleEmitAccum < 0.062) return;
    particleEmitAccum = Math.min(0.12, particleEmitAccum - 0.062);

    for (let i = 0; i < state.buildings.length; i++) {
      const b = state.buildings[i];
      if (b.hp <= 0) continue;
      if (b.x < viewMinX || b.x > viewMaxX || b.y < viewMinY || b.y > viewMaxY) continue;
      const fog = state.fogGrid[b.tileY * state.mapWidth + b.tileX];
      if (b.factionId !== state.playerFactionId && fog !== FogState.Visible) continue;
      if (b.isConstructed && b.buildingClass === 'monument' && particles.length < 180) {
        const glowColor = factionById.get(b.factionId)?.profile.morphology.glowColor ?? '#38BDF8';
        if (Math.random() < 0.72) {
          const ang = Math.random() * Math.PI * 2;
          const dist = 10 + Math.random() * 44;
          particles.push({
            kind: 'energy',
            x: b.x + Math.cos(ang) * dist,
            y: b.y + Math.sin(ang) * dist * 0.55 - 12,
            vx: (Math.random() - 0.5) * 6,
            vy: -24 - Math.random() * 20,
            age: 0,
            duration: 1.5 + Math.random() * 0.9,
            size: 2.6 + Math.random() * 2.2,
            color: glowColor,
          });
        }
      }

      if (!b.isConstructed) {
        // Welding sparks & rising dust clouds while workers are actively constructing
        if (!activelyBuildingIds.has(b.id)) continue;

        const halfW = b.footprint * TILE_SIZE * 0.34;
        const deckY = b.y - 6 - b.buildProgress * 30;

        // Bright welding / hammer sparks
        const sparkCount = nextRand() > 0.35 ? 2 : 1;
        for (let s = 0; s < sparkCount; s++) {
          const sx = b.x + (nextRand() - 0.5) * halfW * 1.6;
          const sy = deckY + (nextRand() - 0.5) * 10;
          const ang = -Math.PI * 0.15 - nextRand() * Math.PI * 0.7;
          const spd = 28 + nextRand() * 48;
          spawnParticle({
            kind: 'spark',
            x: sx,
            y: sy,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 14,
            age: 0,
            duration: 0.28 + nextRand() * 0.24,
            size: 1.4 + nextRand() * 1.2,
            color: nextRand() > 0.35 ? '#FDE047' : '#FB923C',
          });
        }

        // Soft construction dust puffs near foundation
        if (nextRand() > 0.45) {
          spawnParticle({
            kind: 'dust',
            x: b.x + (nextRand() - 0.5) * halfW * 1.8,
            y: b.y + (nextRand() - 0.2) * 10,
            vx: (nextRand() - 0.5) * 14,
            vy: -10 - nextRand() * 12,
            age: 0,
            duration: 0.65 + nextRand() * 0.45,
            size: 3.2 + nextRand() * 2.8,
            color: '198, 178, 146',
          });
        }
      } else if (b.buildingClass === 'barracks' || b.buildingClass === 'workshop' || b.buildingClass === 'foundry') {
        // Light ambient foundry / workshop smoke when active
        const rate = b.buildingClass === 'foundry' ? (b.isOperating ? 0.56 : 0.16) : b.buildingClass === 'workshop' ? (b.isOperating ? 0.36 : 0.1) : 0.42;
        if (nextRand() < rate) {
          spawnParticle({
            kind: 'smoke',
            x: b.x - 7 + (nextRand() - 0.5) * 8,
            y: b.y - 26 + (nextRand() - 0.5) * 4,
            vx: 4 + (nextRand() - 0.3) * 6,
            vy: -15 - nextRand() * 9,
            age: 0,
            duration: 1.35 + nextRand() * 0.75,
            size: 3.4 + nextRand() * 2.4,
            color: b.buildingClass === 'foundry' ? '203, 168, 128' : '148, 163, 184',
          });
        }
      } else if (b.buildingClass === 'fort') {
        // Subtle foundry smoke + luminous faction energy motes from completed Forts
        if (nextRand() < 0.34) {
          spawnParticle({
            kind: 'smoke',
            x: b.x - 14 + (nextRand() - 0.5) * 10,
            y: b.y - 30 + (nextRand() - 0.5) * 4,
            vx: 5 + (nextRand() - 0.3) * 6,
            vy: -16 - nextRand() * 9,
            age: 0,
            duration: 1.45 + nextRand() * 0.75,
            size: 3.8 + nextRand() * 2.6,
            color: '132, 148, 168',
          });
        }
        if (nextRand() < 0.48) {
          const glow = factionGlow.get(b.factionId) ?? '#38BDF8';
          spawnParticle({
            kind: 'energy',
            x: b.x + (nextRand() - 0.5) * 16,
            y: b.y - 28 + (nextRand() - 0.5) * 8,
            vx: (nextRand() - 0.5) * 5,
            vy: -18 - nextRand() * 14,
            age: 0,
            duration: 1.0 + nextRand() * 0.65,
            size: 1.7 + nextRand() * 1.4,
            color: glow,
          });
        }
      } else if (b.buildingClass === 'nexus' || b.buildingClass === 'school' || b.buildingClass === 'market') {
        // Gentle spire energy / scholar / market aura motes
        if (nextRand() < (b.buildingClass === 'nexus' ? 0.32 : 0.2)) {
          const glow =
            b.buildingClass === 'school'
              ? '#60A5FA'
              : b.buildingClass === 'market'
              ? '#FBBF24'
              : factionGlow.get(b.factionId) ?? '#38BDF8';
          spawnParticle({
            kind: 'energy',
            x: b.x + (nextRand() - 0.5) * 14,
            y: b.y - 30 + (nextRand() - 0.5) * 6,
            vx: (nextRand() - 0.5) * 4,
            vy: -15 - nextRand() * 11,
            age: 0,
            duration: 1.05 + nextRand() * 0.55,
            size: 1.5 + nextRand() * 1.2,
            color: glow,
          });
        }
      }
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
    minimapCtx.drawImage(terrainCanvas as CanvasImageSource, 0, 0, mw, mh);
    minimapCtx.drawImage(decalLayer.canvas as CanvasImageSource, 0, 0, mw, mh);

    // Draw explored resource nodes on minimap
    for (let i = 0; i < state.map.resources.length; i++) {
      const r = state.map.resources[i];
      if (r.amount <= 0) continue;
      if (state.fogGrid[r.tileY * state.mapWidth + r.tileX] === FogState.Unexplored) continue;
      minimapCtx.fillStyle = getRawResourceColor(r.kind);
      minimapCtx.fillRect(r.x * sx - 1.1, r.y * sy - 1.1, 2.2, 2.2);
    }

    // Subtle road network on minimap
    const roads = state.map.roads;
    minimapCtx.fillStyle = 'rgba(229, 184, 105, 0.55)';
    for (let ty = 0; ty < state.mapHeight; ty++) {
      const row = ty * state.mapWidth;
      for (let tx = 0; tx < state.mapWidth; tx++) {
        if (roads[row + tx] === 0) continue;
        if (state.fogGrid[row + tx] === FogState.Unexplored) continue;
        minimapCtx.fillRect(tx * TILE_SIZE * sx, ty * TILE_SIZE * sy, Math.max(1.2, TILE_SIZE * sx), Math.max(1.2, TILE_SIZE * sy));
      }
    }

    // Smooth Fog of War overlay on minimap
    minimapCtx.drawImage(fogCanvas, 0, 0, mw, mh);

    // Buildings (friend vs enemy)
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
      minimapCtx.fillStyle = factionById.get(b.factionId)?.teamColor ?? '#FFFFFF';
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
      minimapCtx.fillStyle =
        factionById.get(u.factionId)?.teamColor ?? (isFriendly ? '#38BDF8' : '#F43F5E');
      minimapCtx.fillRect(u.x * sx - dot / 2, u.y * sy - dot / 2, dot, dot);
    }

    // Active Trade Caravans on minimap (warm golden diamond)
    for (const c of state.diplomacy.caravans) {
      const cx = c.x * sx;
      const cy = c.y * sy;
      minimapCtx.fillStyle = '#06090F';
      minimapCtx.fillRect(cx - 2.5, cy - 2.5, 5, 5);
      minimapCtx.fillStyle = '#FDE047';
      minimapCtx.fillRect(cx - 1.5, cy - 1.5, 3, 3);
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
    syncFogTexture(frameDt);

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

    const viewMinX = camera.x - cssW / (2 * camera.zoom) - 96;
    const viewMaxX = camera.x + cssW / (2 * camera.zoom) + 96;
    const viewMinY = camera.y - cssH / (2 * camera.zoom) - 96;
    const viewMaxY = camera.y + cssH / (2 * camera.zoom) + 140;

    // 1. Organic static terrain + animated water edges + persistent DNA-terraforming & craters
    const srcX = Math.max(0, Math.floor(viewMinX));
    const srcY = Math.max(0, Math.floor(viewMinY));
    const srcW = Math.min(state.map.pixelWidth - srcX, Math.ceil(viewMaxX - srcX));
    const srcH = Math.min(state.map.pixelHeight - srcY, Math.ceil(viewMaxY - srcY));
    if (srcW > 0 && srcH > 0) {
      ctx.drawImage(
        terrainCanvas as CanvasImageSource,
        srcX,
        srcY,
        srcW,
        srcH,
        srcX,
        srcY,
        srcW,
        srcH
      );
      drawWaterShimmers(ctx, state.map, state.elapsedSeconds, {
        minX: viewMinX,
        minY: viewMinY,
        maxX: viewMaxX,
        maxY: viewMaxY,
      });
      decalLayer.drawTo(ctx, srcX, srcY, srcW, srcH, srcX, srcY, srcW, srcH);
    }

    // 1b. Era-Evolving Connected Road Network (+45% unit speed tiles)
    const rMinTx = Math.max(0, Math.floor(viewMinX / TILE_SIZE));
    const rMaxTx = Math.min(state.mapWidth - 1, Math.ceil(viewMaxX / TILE_SIZE));
    const rMinTy = Math.max(0, Math.floor(viewMinY / TILE_SIZE));
    const rMaxTy = Math.min(state.mapHeight - 1, Math.ceil(viewMaxY / TILE_SIZE));
    const roadGrid = state.map.roads;
    const roadOwner = state.map.roadFaction;
    const mwTiles = state.mapWidth;
    for (let ty = rMinTy; ty <= rMaxTy; ty++) {
      const row = ty * mwTiles;
      for (let tx = rMinTx; tx <= rMaxTx; tx++) {
        const idx = row + tx;
        if (roadGrid[idx] === 0) continue;
        if (state.fogGrid[idx] === FogState.Unexplored) continue;
        const ownerIdx = roadOwner[idx];
        const ownerFaction = ownerIdx >= 0 ? state.factions[ownerIdx] : undefined;
        const age = ownerFaction ? getFactionAge(ownerFaction.id) : getFactionAge(state.playerFactionId);
        const teamColor = ownerFaction?.teamColor ?? '#38BDF8';
        const hasN = ty > 0 && roadGrid[(ty - 1) * mwTiles + tx] > 0;
        const hasS = ty < state.mapHeight - 1 && roadGrid[(ty + 1) * mwTiles + tx] > 0;
        const hasW = tx > 0 && roadGrid[row + tx - 1] > 0;
        const hasE = tx < mwTiles - 1 && roadGrid[row + tx + 1] > 0;
        drawRoadTileSegment(ctx, tx * TILE_SIZE, ty * TILE_SIZE, age, teamColor, hasN, hasE, hasS, hasW);
      }
    }

    // 2. Ground order indicators (projected to 2.5D oblique ellipses)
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
      ctx.ellipse(marker.x, marker.y, outerR, outerR * OBLIQUE_Y, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(${rgb}, ${alpha * 0.75})`;
      ctx.lineWidth = 1.5;
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2 + Math.PI / 4;
        ctx.beginPath();
        ctx.moveTo(
          marker.x + Math.cos(a) * (innerR + 7),
          marker.y + Math.sin(a) * (innerR + 7) * OBLIQUE_Y
        );
        ctx.lineTo(marker.x + Math.cos(a) * innerR, marker.y + Math.sin(a) * innerR * OBLIQUE_Y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3. Subtle path preview for selected moving units
    ctx.save();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.34)';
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

    // 3b. Subtle golden trade-route preview lines for active caravans
    if (state.diplomacy.caravans.length > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(229, 184, 105, 0.28)';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 6]);
      for (const c of state.diplomacy.caravans) {
        if (c.pathIndex >= c.path.length) continue;
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        for (let i = c.pathIndex; i < c.path.length; i++) {
          ctx.lineTo(c.path[i].x, c.path[i].y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Gather all visible 2.5D world entities into a single Y-sorted render queue
    renderQueue.length = 0;

    const resources = state.map.resources;
    for (let i = 0; i < resources.length; i++) {
      const res = resources[i];
      if (res.amount <= 0) continue;
      if (res.x < viewMinX || res.x > viewMaxX || res.y < viewMinY || res.y > viewMaxY) continue;
      if (state.fogGrid[res.tileY * state.mapWidth + res.tileX] === FogState.Unexplored) continue;
      renderQueue.push({ kind: 'resource', groundY: res.y, x: res.x, res });
    }

    for (let i = 0; i < state.buildings.length; i++) {
      const b = state.buildings[i];
      if (b.hp <= 0) continue;
      if (b.x < viewMinX || b.x > viewMaxX || b.y < viewMinY || b.y > viewMaxY) continue;
      const fog = state.fogGrid[b.tileY * state.mapWidth + b.tileX];
      if (b.factionId !== state.playerFactionId && fog === FogState.Unexplored) continue;
      renderQueue.push({ kind: 'building', groundY: b.y, x: b.x, building: b });
    }

    for (let i = 0; i < state.units.length; i++) {
      const u = state.units[i];
      if (u.hp <= 0) continue;
      if (u.x < viewMinX || u.x > viewMaxX || u.y < viewMinY || u.y > viewMaxY) continue;
      if (!isEnemyUnitVisibleToPlayer(state, u)) continue;
      renderQueue.push({ kind: 'unit', groundY: u.y, x: u.x, unit: u });
    }

    for (let i = 0; i < state.diplomacy.caravans.length; i++) {
      const c = state.diplomacy.caravans[i];
      if (c.x < viewMinX || c.x > viewMaxX || c.y < viewMinY || c.y > viewMaxY) continue;
      renderQueue.push({ kind: 'caravan', groundY: c.y, x: c.x, caravan: c });
    }

    // 5. Ground-plane pass: resource shadows, construction pads, selection/stealth rings, rally lines
    for (let i = 0; i < renderQueue.length; i++) {
      const item = renderQueue[i];
      if (item.kind === 'resource') {
        drawRichResourceShadow(ctx, item.res);
      } else if (item.kind === 'building') {
        const b = item.building;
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
        if (!b.isConstructed) {
          const faction = factionById.get(b.factionId);
          drawConstructionGroundPad(ctx, b, faction?.profile.dominantBase ?? 'F');
        } else if (b.buildingClass === 'monument') {
          const faction = factionById.get(b.factionId);
          const glowCol = faction?.profile.morphology.glowColor ?? '#E5B869';
          const pulse = 0.5 + 0.5 * Math.sin(state.elapsedSeconds * 2.6);
          ctx.save();
          ctx.strokeStyle = glowCol;
          ctx.globalAlpha = 0.28 + pulse * 0.3;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.ellipse(
            b.x,
            b.y + 4,
            b.radius + 16 + pulse * 8,
            (b.radius + 16 + pulse * 8) * OBLIQUE_Y,
            0,
            0,
            Math.PI * 2
          );
          ctx.stroke();
          ctx.restore();
        }
        if (b.selected) {
          ctx.save();
          ctx.strokeStyle = '#34D399';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.ellipse(
            b.x,
            b.y + 2,
            b.radius + 10,
            (b.radius + 10) * OBLIQUE_Y,
            0,
            0,
            Math.PI * 2
          );
          ctx.stroke();

          // Market / School Anno city-service aura ring when selected
          if (b.buildingClass === 'market' || b.buildingClass === 'school') {
            const auraR = AURA_RADIUS_TILES * TILE_SIZE;
            const auraCol = b.buildingClass === 'market' ? 'rgba(245, 184, 105, 0.55)' : 'rgba(96, 165, 250, 0.55)';
            const auraFill = b.buildingClass === 'market' ? 'rgba(245, 184, 105, 0.06)' : 'rgba(96, 165, 250, 0.06)';
            ctx.fillStyle = auraFill;
            ctx.beginPath();
            ctx.ellipse(b.x, b.y, auraR, auraR * OBLIQUE_Y, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = auraCol;
            ctx.lineWidth = 1.6;
            ctx.setLineDash([7, 5]);
            ctx.stroke();
          }
          ctx.restore();
        }
      } else if (item.kind === 'unit') {
        const u = item.unit;
        if (u.selected) {
          ctx.save();
          ctx.strokeStyle = '#34D399';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(u.x, u.y + 1, u.radius + 7, (u.radius + 7) * OBLIQUE_Y, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        if (u.stealthed) {
          ctx.save();
          ctx.strokeStyle = 'rgba(167, 139, 250, 0.58)';
          ctx.lineWidth = 1.4;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.ellipse(u.x, u.y + 1, u.radius + 5, (u.radius + 5) * OBLIQUE_Y, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // 6. Y-Sorted 2.5D Object Pass (Painter's Algorithm: back-to-front by groundY)
    renderQueue.sort((a, b) => a.groundY - b.groundY || a.x - b.x);

    for (let i = 0; i < renderQueue.length; i++) {
      const item = renderQueue[i];

      if (item.kind === 'resource') {
        const res = item.res;
        drawRichResourceNode(ctx, res, state.elapsedSeconds, true);
        if (res.amount < res.maxAmount) {
          const ratio = Math.max(0.05, res.amount / Math.max(1, res.maxAmount));
          ctx.fillStyle = 'rgba(9, 12, 18, 0.8)';
          ctx.fillRect(res.x - 11, res.y + 9, 22, 3);
          ctx.fillStyle = getRawResourceColor(res.kind);
          ctx.fillRect(res.x - 11, res.y + 9, Math.max(1, 22 * ratio), 3);
        }
      } else if (item.kind === 'building') {
        const b = item.building;
        const faction = factionById.get(b.factionId);
        const drawSize = getBuildingDrawSize(b.buildingClass);
        const baked = faction ? getFactionBuildingSprites(faction) : null;
        const sprite = baked ? (baked.buildings[b.buildingClass] as CanvasImageSource) : null;

        if (!b.isConstructed) {
          drawBuildingScaffolding25D(
            ctx,
            b,
            sprite,
            drawSize,
            faction?.profile.dominantBase ?? 'F',
            faction?.teamColor ?? '#F59E0B',
            state.elapsedSeconds
          );
        } else if (sprite) {
          // Tier 2/3 Houses grow subtly grander with golden/cyan prosperity aura trim
          const houseScale =
            b.buildingClass === 'house'
              ? b.houseTier === 3
                ? 1.12
                : b.houseTier === 2
                ? 1.05
                : 1.0
              : 1.0;
          const scaledSize = drawSize * houseScale;
          ctx.drawImage(
            sprite,
            b.x - scaledSize * BUILDING_ANCHOR_X,
            b.y - scaledSize * BUILDING_ANCHOR_Y,
            scaledSize,
            scaledSize
          );

          if (b.buildingClass === 'house' && b.houseTier >= 2) {
            ctx.save();
            const badgeY = b.y - scaledSize * 0.44;
            const badgeColor = b.houseTier === 3 ? '#38BDF8' : '#E5B869';
            ctx.fillStyle = 'rgba(11, 14, 20, 0.88)';
            ctx.strokeStyle = badgeColor;
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.roundRect(b.x - 12, badgeY - 8, 24, 14, 3);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = badgeColor;
            ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(b.houseTier === 3 ? 'III' : 'II', b.x, badgeY - 0.5);
            ctx.restore();
          }
        }

        if (b.mutationPulse > 0) {
          const p = 1 - b.mutationPulse;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = factionGlow.get(b.factionId) ?? '#FBBF24';
          ctx.globalAlpha = b.mutationPulse * 0.9;
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.ellipse(
            b.x,
            b.y,
            b.radius + p * 36,
            (b.radius + p * 36) * OBLIQUE_Y,
            0,
            0,
            Math.PI * 2
          );
          ctx.stroke();
          ctx.restore();
        }

        if (b.hitFlash > 0.05) {
          ctx.save();
          ctx.strokeStyle = '#FB7185';
          ctx.globalAlpha = b.hitFlash * 0.78;
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.ellipse(b.x, b.y, b.radius + 4, (b.radius + 4) * OBLIQUE_Y, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      } else if (item.kind === 'caravan') {
        drawTradeCaravan25D(ctx, item.caravan, state.elapsedSeconds);
      } else {
        const u = item.unit;
        const faction = factionById.get(u.factionId);
        const sheet = faction ? getFactionUnitSheet(faction) : null;

        if (sheet && faction) {
          const dir = facingToDir(u.facing);
          const chassis = faction.profile.morphology.chassis;
          let frame: UnitAnimFrame = 0;

          if (u.attackSwing > 0.05 || u.workPulse > 0.15) {
            frame = 3;
          } else if (u.moving) {
            const walkRate =
              u.unitClass === 'flanker' ? 10.0 : u.unitClass === 'apex' ? 6.2 : 8.2;
            const phase = Math.floor(state.elapsedSeconds * walkRate + u.id * 1.13);
            if (chassis === 'tracked') {
              // Continuous forward grouser tread cycle (0 -> 1 -> 2)
              frame = (((phase % 3) + 3) % 3) as UnitAnimFrame;
            } else {
              // Articulated stride A -> neutral -> stride B -> neutral
              const seq: readonly UnitAnimFrame[] = [1, 0, 2, 0];
              frame = seq[((phase % 4) + 4) % 4];
            }
          }

          const drawSize = getUnitDrawSize(u.unitClass);
          const lunge =
            u.attackSwing > 0 && u.unitClass !== 'ranged'
              ? Math.sin(u.attackSwing * Math.PI) * 4.5
              : 0;
          const hoverBob =
            chassis === 'hover' && !u.moving
              ? Math.sin(state.elapsedSeconds * 3.1 + u.id * 0.9) * 1.3
              : 0;
          const drawX = u.x + Math.cos(u.facing) * lunge;
          const drawY = u.y + Math.sin(u.facing) * lunge * OBLIQUE_Y + hoverBob;
          const rect = getUnitSheetRect(dir, frame, sheet.cellSize);

          ctx.save();
          if (u.stealthed) ctx.globalAlpha = 0.44;
          // No ctx.rotate(u.facing)! Pre-baked 8-directional 2.5D sprite with fixed NW->SE sun
          ctx.drawImage(
            sheet.sheets[u.unitClass] as CanvasImageSource,
            rect.sx,
            rect.sy,
            rect.sw,
            rect.sh,
            drawX - drawSize * UNIT_ANCHOR_X,
            drawY - drawSize * UNIT_ANCHOR_Y,
            drawSize,
            drawSize
          );
          ctx.restore();
        }

        if (u.hitFlash > 0.05) {
          ctx.save();
          ctx.strokeStyle = '#FB7185';
          ctx.globalAlpha = u.hitFlash * 0.85;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.ellipse(u.x, u.y, u.radius + 3, (u.radius + 3) * OBLIQUE_Y, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Worker carry pack indicator (aligned in 2.5D oblique space)
        if (u.unitClass === 'worker' && u.carryAmount > 0 && u.carryKind) {
          const packX = u.x + Math.cos(u.facing) * (u.radius * 0.68);
          const packY = u.y + Math.sin(u.facing) * (u.radius * 0.68) * OBLIQUE_Y - 6;
          ctx.fillStyle = getRawResourceColor(u.carryKind);
          ctx.strokeStyle = '#090C12';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(packX, packY, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        // Active gather/build spark pulse
        if (u.workPulse > 0.1) {
          const sparkX = u.x + Math.cos(u.facing) * (u.radius + 5);
          const sparkY = u.y + Math.sin(u.facing) * (u.radius + 5) * OBLIQUE_Y - 5;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = u.order === 'build' ? '#FBBF24' : '#34D399';
          ctx.globalAlpha = u.workPulse * 0.8;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(sparkX, sparkY, 2.5 + (1 - u.workPulse) * 6, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // DNA Age Evolution Mutation Pulse
        if (u.mutationPulse > 0) {
          const p = 1 - u.mutationPulse;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = factionGlow.get(u.factionId) ?? '#FBBF24';
          ctx.globalAlpha = u.mutationPulse * 0.92;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.ellipse(
            u.x,
            u.y,
            u.radius + 2 + p * 22,
            (u.radius + 2 + p * 22) * OBLIQUE_Y,
            0,
            0,
            Math.PI * 2
          );
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // 6b. Ambient & Construction Particles (freeze drift while gameSpeed === 0)
    updateAndEmitAmbientParticles(
      state.gameSpeed === 0 ? 0 : frameDt * Math.min(2.5, state.gameSpeed),
      viewMinX,
      viewMaxX,
      viewMinY,
      viewMaxY
    );
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const t = p.age / p.duration;
      const fade = t < 0.18 ? t / 0.18 : 1 - (t - 0.18) / 0.82;
      if (fade <= 0.01) continue;

      ctx.save();
      if (p.kind === 'smoke' || p.kind === 'dust') {
        const baseAlpha = p.kind === 'smoke' ? 0.24 : 0.34;
        ctx.fillStyle = `rgba(${p.color}, ${(fade * baseAlpha).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'spark') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = p.color;
        ctx.globalAlpha = fade * 0.95;
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 0.55, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Luminous floating energy mote
        ctx.globalCompositeOperation = 'lighter';
        const glowR = p.size * 3.1;
        const grad = ctx.createRadialGradient(p.x, p.y, 0.2, p.x, p.y, glowR);
        grad.addColorStop(0, '#FFFFFF');
        grad.addColorStop(0.4, p.color);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = fade * 0.72;
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, glowR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 6c. Crisp Health & Construction Bars (rendered cleanly above 2.5D silhouettes)
    for (let i = 0; i < renderQueue.length; i++) {
      const item = renderQueue[i];
      if (item.kind === 'building') {
        const b = item.building;
        const drawSize = getBuildingDrawSize(b.buildingClass);
        const barY = b.y - drawSize * 0.52;
        if (!b.isConstructed) {
          const barW = 54;
          const left = b.x - barW / 2;
          ctx.fillStyle = 'rgba(9, 12, 18, 0.9)';
          ctx.fillRect(left - 1, barY - 1, barW + 2, 6);
          ctx.fillStyle = '#F59E0B';
          ctx.fillRect(left, barY, Math.max(1, barW * b.buildProgress), 4);
        } else if (b.selected || b.hp < b.maxHp) {
          drawHealthBar(ctx, b.x, barY, 56, b.hp / b.maxHp);
        }
        // Subtle Anno housing prosperity upgrade progress bar
        if (b.isConstructed && b.buildingClass === 'house' && b.houseTier < 3 && b.upgradeProgress > 0.04) {
          const barW = 36;
          const left = b.x - barW / 2;
          const upY = b.y + 16;
          ctx.fillStyle = 'rgba(9, 12, 18, 0.85)';
          ctx.fillRect(left - 1, upY - 1, barW + 2, 4);
          ctx.fillStyle = b.houseTier === 2 ? '#38BDF8' : '#E5B869';
          ctx.fillRect(left, upY, Math.max(1, barW * b.upgradeProgress), 2);
        }
      } else if (item.kind === 'unit') {
        const u = item.unit;
        if (u.selected || u.hp < u.maxHp) {
          const drawSize = getUnitDrawSize(u.unitClass);
          drawHealthBar(ctx, u.x, u.y - drawSize * 0.48, 30, u.hp / u.maxHp);
        }
      }
    }

    // 7. Combat Projectiles — sharp core + subtle additive glow (`lighter` blend)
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

      // Additive outer aura trail & tip halo
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(3.2, p.radius * 2.5);
      ctx.globalAlpha = 0.28;
      ctx.beginPath();
      ctx.moveTo(p.prevX, p.prevY);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();

      const haloR = Math.max(6, p.radius * 3.1);
      const grad = ctx.createRadialGradient(p.x, p.y, 0.5, p.x, p.y, haloR);
      grad.addColorStop(0, p.color);
      grad.addColorStop(0.5, p.color);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.globalAlpha = 0.46;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, haloR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Razor-sharp core bolt & white-hot head
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(1.5, p.radius * 1.05);
      ctx.globalAlpha = 0.92;
      ctx.beginPath();
      ctx.moveTo(p.prevX, p.prevY);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();

      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = Math.max(0.85, p.radius * 0.42);
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.moveTo((p.prevX + p.x) * 0.5, (p.prevY + p.y) * 0.5);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1.4, p.radius * 0.85), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 1.25;
      ctx.stroke();
      ctx.restore();
    }

    // 7b. Combat VFX (chain lightning, novas, slashes, impacts, scan rings, floating callouts)
    const flickerBucket = Math.floor(state.elapsedSeconds * 24);
    for (let i = 0; i < state.combatEffects.length; i++) {
      const fx = state.combatEffects[i];
      const t = Math.min(1, fx.age / fx.duration);
      const alpha = 1 - t;
      ctx.save();

      if (fx.kind === 'slash') {
        const ang = fx.angle ?? 0;
        const r = fx.radius ?? 16;
        // Subtle additive outer sheen
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = fx.color;
        ctx.globalAlpha = alpha * 0.45;
        ctx.lineWidth = 5.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, r * (0.7 + t * 0.4), ang - 0.85, ang + 0.85);
        ctx.stroke();

        // Crisp bright inner blade edge
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = '#FFFFFF';
        ctx.globalAlpha = alpha * 0.92;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, r * (0.7 + t * 0.4), ang - 0.72, ang + 0.72);
        ctx.stroke();
      } else if (fx.kind === 'impact' || fx.kind === 'nova' || fx.kind === 'scan') {
        const maxR = fx.radius ?? 14;
        const r = fx.kind === 'scan' ? 8 + t * maxR * 1.4 : 4 + t * maxR;

        if (fx.kind === 'nova') {
          // Additive shockwave glow + central flash burst
          ctx.globalCompositeOperation = 'lighter';
          if (t < 0.35) {
            const flashAlpha = (1 - t / 0.35) * 0.65;
            const flashGrad = ctx.createRadialGradient(fx.x, fx.y, 1, fx.x, fx.y, maxR * 0.85);
            flashGrad.addColorStop(0, '#FFFFFF');
            flashGrad.addColorStop(0.45, fx.color);
            flashGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.globalAlpha = flashAlpha;
            ctx.fillStyle = flashGrad;
            ctx.beginPath();
            ctx.arc(fx.x, fx.y, maxR * 0.85, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.strokeStyle = fx.color;
          ctx.globalAlpha = alpha * 0.45;
          ctx.lineWidth = 7.0;
          ctx.beginPath();
          ctx.ellipse(fx.x, fx.y, r, r * OBLIQUE_Y, 0, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = '#FFFFFF';
          ctx.globalAlpha = alpha * 0.92;
          ctx.lineWidth = 1.9;
          ctx.beginPath();
          ctx.ellipse(fx.x, fx.y, r, r * OBLIQUE_Y, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else if (fx.kind === 'impact') {
          ctx.globalCompositeOperation = 'lighter';
          const burstR = Math.max(6, r * 1.35);
          const grad = ctx.createRadialGradient(fx.x, fx.y, 0.5, fx.x, fx.y, burstR);
          grad.addColorStop(0, '#FFFFFF');
          grad.addColorStop(0.45, fx.color);
          grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.globalAlpha = alpha * 0.55;
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(fx.x, fx.y, burstR, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = fx.color;
          ctx.globalAlpha = alpha * 0.85;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          ctx.strokeStyle = fx.color;
          ctx.globalAlpha = alpha * 0.82;
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 3]);
          ctx.beginPath();
          ctx.ellipse(fx.x, fx.y, r, r * OBLIQUE_Y, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (fx.kind === 'lightning' && fx.x2 !== undefined && fx.y2 !== undefined) {
        const pts = buildLightningPoints(fx.x, fx.y, fx.x2, fx.y2, fx.id + flickerBucket * 0.37);

        const traceBolt = () => {
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let k = 1; k < pts.length; k++) {
            ctx.lineTo(pts[k].x, pts[k].y);
          }
          ctx.stroke();
        };

        // Pass 1: Subtle additive electric glow (`lighter` blend)
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        ctx.strokeStyle = fx.color;
        ctx.globalAlpha = alpha * 0.28;
        ctx.lineWidth = 8.0;
        traceBolt();

        ctx.globalAlpha = alpha * 0.58;
        ctx.lineWidth = 3.8;
        traceBolt();

        // Additive endpoint arc flashes
        for (const endPt of [pts[0], pts[pts.length - 1]]) {
          const orb = ctx.createRadialGradient(endPt.x, endPt.y, 0.5, endPt.x, endPt.y, 9);
          orb.addColorStop(0, '#FFFFFF');
          orb.addColorStop(0.45, fx.color);
          orb.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.globalAlpha = alpha * 0.65;
          ctx.fillStyle = orb;
          ctx.beginPath();
          ctx.arc(endPt.x, endPt.y, 9, 0, Math.PI * 2);
          ctx.fill();
        }

        // Pass 2: Razor-sharp incandescent white lightning core
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = '#FFFFFF';
        ctx.globalAlpha = alpha * 0.96;
        ctx.lineWidth = 1.45;
        traceBolt();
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

    // 8. Smooth High-Resolution Filtered Fog of War Shroud (zero pixel blocks)
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) {
      ctx.imageSmoothingQuality = 'high';
    }
    ctx.drawImage(fogCanvas, 0, 0, state.map.pixelWidth, state.map.pixelHeight);
    ctx.restore();

    // 8b. Building Placement Ghost Preview (Age-accurate 2.5D model, green = valid, red = blocked)
    if (placementCursor.buildingClass) {
      const check = evaluateBuildingPlacement(
        state,
        state.playerFactionId,
        placementCursor.buildingClass,
        placementCursor.worldX,
        placementCursor.worldY
      );
      const fillTile = check.valid ? 'rgba(34, 197, 94, 0.32)' : 'rgba(239, 68, 68, 0.36)';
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

      // Aura radius preview for Market & School during placement
      if (check.buildingClass === 'market' || check.buildingClass === 'school') {
        const auraR = AURA_RADIUS_TILES * TILE_SIZE;
        ctx.fillStyle =
          check.buildingClass === 'market'
            ? 'rgba(229, 184, 105, 0.07)'
            : 'rgba(96, 165, 250, 0.07)';
        ctx.beginPath();
        ctx.ellipse(check.worldX, check.worldY, auraR, auraR * OBLIQUE_Y, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle =
          check.buildingClass === 'market'
            ? 'rgba(229, 184, 105, 0.6)'
            : 'rgba(96, 165, 250, 0.6)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([7, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      const playerFaction = factionById.get(state.playerFactionId);
      if (check.buildingClass === 'road' && check.tiles.length > 0) {
        const t = check.tiles[0];
        const age = getFactionAge(state.playerFactionId);
        const tx = t.tx;
        const ty = t.ty;
        const mwT = state.mapWidth;
        const rGrid = state.map.roads;
        ctx.globalAlpha = check.valid ? 0.85 : 0.45;
        drawRoadTileSegment(
          ctx,
          tx * TILE_SIZE,
          ty * TILE_SIZE,
          age,
          playerFaction?.teamColor ?? '#38BDF8',
          ty > 0 && rGrid[(ty - 1) * mwT + tx] > 0,
          tx < mwT - 1 && rGrid[ty * mwT + tx + 1] > 0,
          ty < state.mapHeight - 1 && rGrid[(ty + 1) * mwT + tx] > 0,
          tx > 0 && rGrid[ty * mwT + tx - 1] > 0
        );
      } else {
        const baked = playerFaction ? getFactionBuildingSprites(playerFaction) : null;
        if (baked) {
          const drawSize = getBuildingDrawSize(check.buildingClass);
          ctx.globalAlpha = check.valid ? 0.78 : 0.46;
          ctx.drawImage(
            baked.buildings[check.buildingClass] as CanvasImageSource,
            check.worldX - drawSize * BUILDING_ANCHOR_X,
            check.worldY - drawSize * BUILDING_ANCHOR_Y,
            drawSize,
            drawSize
          );
        }
      }

      // Status caption beneath ghost preview (non-hue-only affordance)
      ctx.globalAlpha = 1;
      const caption = check.valid
        ? check.buildingClass === 'road'
          ? 'Vrij — Klik of sleep voor weg (+45% snelheid)'
          : 'Vrij — Klik om te bouwen'
        : check.reason ?? 'Geblokkeerd';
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

    // 9. Screen-space drag selection box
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
    const rawDt = Math.min(0.15, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;

    // Speed controls: Pause (0x) keeps camera/roads/building placement 100% live while freezing simulation ticks
    if (state.gameSpeed > 0) {
      accumulator += rawDt * state.gameSpeed;
      let steps = 0;
      while (accumulator >= FIXED_DT && steps < 12) {
        stepSimulation(FIXED_DT);
        accumulator -= FIXED_DT;
        steps++;
      }
      if (steps >= 12) {
        accumulator = 0;
      }
    } else {
      accumulator = 0;
    }

    renderFrame(rawDt, frameCount++);

    if (now - lastHudSync >= 180) {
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
    setGameSpeed: (speed: GameSpeed) => {
      state.gameSpeed = speed;
      accumulator = 0;
      onHudSnapshot(createHudSnapshot(state, camera.zoom));
    },
    forceHudSync: () => {
      onHudSnapshot(createHudSnapshot(state, camera.zoom));
    },
  };
}
