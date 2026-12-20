import {
  ALL_BUILDING_CLASSES,
  AgeTier,
  BuildingClass,
  CoreBase,
  FactionProfile,
  UnitClass,
} from './genomeTypes';
import {
  Ctx2D,
  IsoPalette,
  OBLIQUE_Y_SCALE,
  Vec2,
  drawExtrudedPolygon,
  drawGroundShadow,
  drawIsoCylinder,
  drawIsoRing,
  drawIsoSpire,
  drawIsoStrut,
  makeRectPoly,
  makeRegularPoly,
  mixColors,
  projectIso,
  shadeColor,
  withAlpha,
} from '../render/isoProjector';

export type SpriteSurface = OffscreenCanvas | HTMLCanvasElement;

/** 8 isometric facing directions (every 45°); dir=6 is front-right isometric (+45° SE) */
export type UnitDirection = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
/** 0 = idle, 1 = walkA, 2 = walkB, 3 = attack/work swing */
export type UnitAnimFrame = 0 | 1 | 2 | 3;

export const UNIT_SHEET_COLS = 4 as const;
export const UNIT_SHEET_ROWS = 8 as const;
export const PORTRAIT_DIR: UnitDirection = 6;

export interface BakedSpriteSet {
  dna: string;
  teamColor: string;
  size: number;
  age: AgeTier;
  units: Record<UnitClass, SpriteSurface>;
  buildings: Record<BuildingClass, SpriteSurface>;
}

export interface UnitSpriteSheet {
  dna: string;
  teamColor: string;
  age: AgeTier;
  cellSize: number;
  cols: 4;
  rows: 8;
  sheets: Record<UnitClass, SpriteSurface>;
  units: Record<UnitClass, SpriteSurface>;
}

export type UnitAtlas = UnitSpriteSheet;

export interface SheetRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

const spriteCache = new Map<string, BakedSpriteSet>();
const unitSheetCache = new Map<string, UnitSpriteSheet>();
const patternTileCache = new Map<string, SpriteSurface>();

const UNIT_CLASSES: readonly UnitClass[] = ['worker', 'vanguard', 'flanker', 'ranged', 'apex'];
const BUILDING_CLASSES: readonly BuildingClass[] = ALL_BUILDING_CLASSES;

export function dirToYaw(dir: number): number {
  const norm = ((Math.round(dir) % 8) + 8) % 8;
  return ((norm - 5) * Math.PI) / 4;
}

export function facingToDir(facing: number): UnitDirection {
  const step = Math.round(facing / (Math.PI / 4));
  return ((((step + 5) % 8) + 8) % 8) as UnitDirection;
}

export function getUnitSheetRect(dir: number, frame: number, cellSize: number): SheetRect {
  const d = ((Math.round(dir) % UNIT_SHEET_ROWS) + UNIT_SHEET_ROWS) % UNIT_SHEET_ROWS;
  const f = ((Math.round(frame) % UNIT_SHEET_COLS) + UNIT_SHEET_COLS) % UNIT_SHEET_COLS;
  return {
    sx: f * cellSize,
    sy: d * cellSize,
    sw: cellSize,
    sh: cellSize,
  };
}

function createSurface(width: number, height = width): { canvas: SpriteSurface; ctx: Ctx2D } {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Kan geen 2D canvas context maken voor spriteBaker.');
  }
  return { canvas, ctx };
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makePalette(base: string, rim?: string, outline?: string): IsoPalette {
  return {
    base,
    top: shadeColor(base, 0.2),
    sideLit: shadeColor(base, -0.04),
    sideDark: shadeColor(base, -0.32),
    rim: rim ?? shadeColor(base, 0.45),
    outline: outline ?? shadeColor(base, -0.62),
  };
}

// ---------------------------------------------------------------------------
// 1. PROCEDURAL DNA MICRO-TEXTURE GENERATOR (All 8 Bases: F, V, A, K, S, X, O, N)
// ---------------------------------------------------------------------------

export function getDnaSwatchCanvas(
  base: CoreBase,
  primary: string,
  accent: string,
  age: AgeTier = 3,
  tileSize = 24
): SpriteSurface {
  const key = `${base}|${primary}|${accent}|${age}|${tileSize}`;
  const cached = patternTileCache.get(key);
  if (cached) return cached;

  const { canvas, ctx } = createSurface(tileSize, tileSize);
  const s = tileSize;

  // Base fill
  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, s, s);

  const dark = shadeColor(primary, -0.34);
  const light = shadeColor(primary, 0.26);
  const hi = mixColors(accent, '#FFFFFF', 0.28);
  const crisp = age >= 4 ? 0.92 : age >= 2 ? 0.78 : 0.65;

  ctx.save();
  switch (base) {
    case 'F': {
      // Ferro: hammered steel plate seams, diagonal brushed sheen & rivets
      ctx.strokeStyle = withAlpha(dark, 0.85 * crisp);
      ctx.lineWidth = Math.max(1, s * 0.06);
      ctx.strokeRect(0.5, 0.5, s - 1, s - 1);
      ctx.beginPath();
      ctx.moveTo(0, s * 0.5);
      ctx.lineTo(s, s * 0.5);
      ctx.moveTo(s * 0.5, 0);
      ctx.lineTo(s * 0.5, s * 0.5);
      ctx.stroke();

      // Brushed metal sheen
      ctx.strokeStyle = withAlpha(light, 0.5 * crisp);
      ctx.lineWidth = Math.max(0.8, s * 0.045);
      ctx.beginPath();
      ctx.moveTo(s * 0.12, s * 0.36);
      ctx.lineTo(s * 0.38, s * 0.12);
      ctx.moveTo(s * 0.56, s * 0.88);
      ctx.lineTo(s * 0.88, s * 0.56);
      ctx.stroke();

      // Corner rivets
      ctx.fillStyle = withAlpha(hi, 0.85 * crisp);
      const pts = [
        [0.16, 0.16],
        [0.84, 0.16],
        [0.16, 0.66],
        [0.84, 0.66],
      ];
      for (const [rx, ry] of pts) {
        ctx.beginPath();
        ctx.arc(s * rx, s * ry, Math.max(1.1, s * 0.06), 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'V': {
      // Vita: organic leaf veins & bio-scales
      ctx.fillStyle = withAlpha(dark, 0.45 * crisp);
      ctx.beginPath();
      ctx.arc(s * 0.5, s * 0.5, s * 0.4, 0, Math.PI);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, s, s * 0.4, Math.PI, Math.PI * 2);
      ctx.arc(s, s, s * 0.4, Math.PI, Math.PI * 2);
      ctx.fill();

      // Luminous leaf midrib & side veins
      ctx.strokeStyle = withAlpha(accent, 0.82 * crisp);
      ctx.lineWidth = Math.max(1, s * 0.055);
      ctx.beginPath();
      ctx.moveTo(s * 0.5, s * 0.06);
      ctx.lineTo(s * 0.5, s * 0.94);
      ctx.moveTo(s * 0.5, s * 0.32);
      ctx.lineTo(s * 0.2, s * 0.18);
      ctx.moveTo(s * 0.5, s * 0.32);
      ctx.lineTo(s * 0.8, s * 0.18);
      ctx.moveTo(s * 0.5, s * 0.66);
      ctx.lineTo(s * 0.16, s * 0.52);
      ctx.moveTo(s * 0.5, s * 0.66);
      ctx.lineTo(s * 0.84, s * 0.52);
      ctx.stroke();
      break;
    }

    case 'A': {
      // Aether: glowing geometric ley-line circuits & diamond energy nodes
      ctx.strokeStyle = withAlpha(accent, 0.85 * crisp);
      ctx.lineWidth = Math.max(1, s * 0.055);
      ctx.beginPath();
      ctx.moveTo(0, s * 0.5);
      ctx.lineTo(s * 0.3, s * 0.5);
      ctx.lineTo(s * 0.5, s * 0.22);
      ctx.lineTo(s * 0.7, s * 0.5);
      ctx.lineTo(s, s * 0.5);
      ctx.moveTo(s * 0.5, 0);
      ctx.lineTo(s * 0.5, s * 0.22);
      ctx.moveTo(s * 0.5, s * 0.78);
      ctx.lineTo(s * 0.5, s);
      ctx.stroke();

      ctx.fillStyle = withAlpha(hi, 0.92 * crisp);
      ctx.beginPath();
      ctx.moveTo(s * 0.5, s * 0.32);
      ctx.lineTo(s * 0.66, s * 0.5);
      ctx.lineTo(s * 0.5, s * 0.68);
      ctx.lineTo(s * 0.34, s * 0.5);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'K': {
      // Kinetis: sleek aerodynamic chevrons & speed stripes
      ctx.fillStyle = withAlpha(dark, 0.45 * crisp);
      ctx.beginPath();
      ctx.moveTo(0, s * 0.25);
      ctx.lineTo(s * 0.5, 0);
      ctx.lineTo(s, s * 0.25);
      ctx.lineTo(s, s * 0.48);
      ctx.lineTo(s * 0.5, s * 0.23);
      ctx.lineTo(0, s * 0.48);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = withAlpha(accent, 0.9 * crisp);
      ctx.lineWidth = Math.max(1.2, s * 0.07);
      ctx.beginPath();
      ctx.moveTo(0, s * 0.78);
      ctx.lineTo(s * 0.5, s * 0.48);
      ctx.lineTo(s, s * 0.78);
      ctx.stroke();
      break;
    }

    case 'S': {
      // Structura: symmetric ashlar masonry / guild keystone pattern
      ctx.fillStyle = withAlpha(light, 0.35 * crisp);
      ctx.fillRect(1, 1, s * 0.44, s * 0.42);
      ctx.fillRect(s * 0.52, s * 0.52, s * 0.44, s * 0.42);

      ctx.strokeStyle = withAlpha(dark, 0.85 * crisp);
      ctx.lineWidth = Math.max(1, s * 0.06);
      ctx.beginPath();
      ctx.moveTo(0, s * 0.5);
      ctx.lineTo(s, s * 0.5);
      ctx.moveTo(s * 0.5, 0);
      ctx.lineTo(s * 0.5, s * 0.5);
      ctx.moveTo(0.5, s * 0.5);
      ctx.lineTo(0.5, s);
      ctx.stroke();

      // Gold/accent guild keystone trim
      ctx.strokeStyle = withAlpha(accent, 0.75 * crisp);
      ctx.lineWidth = Math.max(0.8, s * 0.045);
      ctx.strokeRect(s * 0.26, s * 0.26, s * 0.48, s * 0.48);
      break;
    }

    case 'X': {
      // Chaos: jagged asymmetric war stripes & obsidian splinters
      ctx.fillStyle = withAlpha(dark, 0.75 * crisp);
      ctx.beginPath();
      ctx.moveTo(0, s * 0.1);
      ctx.lineTo(s * 0.65, s * 0.38);
      ctx.lineTo(s * 0.25, s * 0.62);
      ctx.lineTo(s, s * 0.9);
      ctx.lineTo(s * 0.68, s);
      ctx.lineTo(0, s * 0.64);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = withAlpha(accent, 0.92 * crisp);
      ctx.lineWidth = Math.max(1.2, s * 0.075);
      ctx.beginPath();
      ctx.moveTo(s * 0.1, s * 0.92);
      ctx.lineTo(s * 0.48, s * 0.45);
      ctx.lineTo(s * 0.32, s * 0.34);
      ctx.lineTo(s * 0.88, s * 0.06);
      ctx.stroke();
      break;
    }

    case 'O': {
      // Oikos: woven merchant diamonds & copper filigree dots
      ctx.strokeStyle = withAlpha(accent, 0.84 * crisp);
      ctx.lineWidth = Math.max(1, s * 0.055);
      ctx.beginPath();
      ctx.moveTo(s * 0.5, 0);
      ctx.lineTo(s, s * 0.5);
      ctx.lineTo(s * 0.5, s);
      ctx.lineTo(0, s * 0.5);
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = withAlpha(hi, 0.85 * crisp);
      ctx.beginPath();
      ctx.arc(s * 0.5, s * 0.5, Math.max(1.4, s * 0.1), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = withAlpha(dark, 0.55 * crisp);
      ctx.fillRect(0, 0, s * 0.16, s * 0.16);
      ctx.fillRect(s * 0.84, s * 0.84, s * 0.16, s * 0.16);
      break;
    }

    case 'N': {
      // Nox: layered stealth shadow-cloak chevrons & recessed dark-violet weave
      ctx.fillStyle = withAlpha(dark, 0.65 * crisp);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(s * 0.5, s * 0.45);
      ctx.lineTo(s, 0);
      ctx.lineTo(s, s * 0.35);
      ctx.lineTo(s * 0.5, s * 0.8);
      ctx.lineTo(0, s * 0.35);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = withAlpha(accent, 0.72 * crisp);
      ctx.lineWidth = Math.max(0.9, s * 0.048);
      ctx.beginPath();
      ctx.moveTo(s * 0.12, s * 0.58);
      ctx.lineTo(s * 0.5, s * 0.92);
      ctx.lineTo(s * 0.88, s * 0.58);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();

  if (patternTileCache.size > 128) {
    const first = patternTileCache.keys().next().value;
    if (first) patternTileCache.delete(first);
  }
  patternTileCache.set(key, canvas);
  return canvas;
}

function getDnaPattern(
  ctx: Ctx2D,
  base: CoreBase,
  primary: string,
  accent: string,
  age: AgeTier,
  tileSize = 20
): CanvasPattern | null {
  const tile = getDnaSwatchCanvas(base, primary, accent, age, tileSize);
  return ctx.createPattern(tile as CanvasImageSource, 'repeat');
}

function overlayPatternPath(
  ctx: Ctx2D,
  pattern: CanvasPattern | null,
  alpha: number,
  drawPath: () => void,
  patternScale = 0.6
): void {
  if (!pattern) return;
  ctx.save();
  drawPath();
  ctx.clip();
  ctx.globalAlpha = alpha;
  ctx.scale(patternScale, patternScale);
  ctx.fillStyle = pattern;
  ctx.fillRect(-500, -500, 1000, 1000);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 2. ERA MATERIAL & DNA COLOR RESOLVER
// ---------------------------------------------------------------------------

interface EraVisualStyle {
  stone: string;
  wood: string;
  roof: string;
  metal: string;
  cloth: string;
  accent: string;
  glow: string;
  skin: string;
  team: string;
  domBase: CoreBase;
  secBase: CoreBase;
  latentBase: CoreBase;
  hasPos1: boolean; // T2 50%, T3-T5 100%
  pos1Strength: number;
  latentStrength: number; // T4 0.5, T5 1.0
}

function resolveEraStyle(profile: FactionProfile, teamColor: string, age: AgeTier): EraVisualStyle {
  const m = profile.morphology;
  const domBase = m.dominantBase;
  const secBase = profile.secondaryBase;
  const ageMod = profile.ages[age];
  const latentBase = ageMod.awakenedLatentBases[0] ?? profile.apexTrait.base;
  const pos1Strength = age === 1 ? 0 : age === 2 ? 0.5 : 1;
  const latentStrength = age <= 3 ? 0 : age === 4 ? 0.5 : 1;

  // Deterministic skin tone variation per DNA while remaining natural & readable
  const h = hashStr(profile.dna);
  const skinTones = ['#DFB694', '#D4A17A', '#C38B65', '#E5C3A6', '#B27A57'];
  const skin = skinTones[h % skinTones.length];

  // Era-grounded material palettes blended with DNA identity
  let stone = '#7C7468';
  let wood = '#7A5435';
  let roof = mixColors('#8B6B44', m.primaryColor, 0.36);
  let metal = '#848C98';
  let cloth = mixColors(m.primaryColor, teamColor, 0.25);

  if (age === 1) {
    // Steentijd: raw stone, hide, thatch, warm timber + tribal DNA paint
    stone = mixColors('#7E776B', m.secondaryColor, 0.22);
    wood = '#785233';
    roof = mixColors('#A48752', m.primaryColor, 0.28);
    metal = '#9B9488'; // flint / bone
    cloth = mixColors('#8E6F4E', m.primaryColor, 0.45);
  } else if (age === 2) {
    // Bronstijd: warm sandstone, terracotta, hammered bronze + DNA dyed cloth
    stone = mixColors('#B69C77', m.secondaryColor, 0.18);
    wood = '#835634';
    roof = mixColors('#B35B3A', m.primaryColor, 0.38);
    metal = '#C88D48'; // bronze
    cloth = mixColors(m.primaryColor, '#C88D48', 0.18);
  } else if (age === 3) {
    // Middeleeuwen / Gildetijd: ashlar stone, dark oak timber, slate/copper roofs, forged iron
    stone = mixColors('#8B919A', m.secondaryColor, 0.22);
    wood = '#5D3E28';
    roof = mixColors(m.primaryColor, '#334155', 0.35);
    metal = '#A7B1BE'; // forged steel
    cloth = mixColors(m.primaryColor, teamColor, 0.28);
  } else if (age === 4) {
    // Industrieel: weathered brick, dark cast-iron, brass fittings, coal/steam steel
    stone = mixColors('#8B4A3B', m.secondaryColor, 0.28);
    wood = '#4A3931';
    roof = mixColors('#475569', m.primaryColor, 0.45);
    metal = '#7C8798'; // cast iron + brass
    cloth = mixColors(m.primaryColor, '#2A3342', 0.25);
  } else {
    // Modern / Biogenetisch: clean composite titanium/glass + vibrant DNA expression
    stone = mixColors('#CBD5E1', m.primaryColor, 0.28);
    wood = mixColors('#334155', m.secondaryColor, 0.4);
    roof = mixColors(m.primaryColor, m.accentColor, 0.28);
    metal = mixColors('#DCE4EE', m.accentColor, 0.25);
    cloth = mixColors(m.primaryColor, m.accentColor, 0.22);
  }

  return {
    stone,
    wood,
    roof,
    metal,
    cloth,
    accent: m.accentColor,
    glow: m.glowColor,
    skin,
    team: teamColor,
    domBase,
    secBase,
    latentBase,
    hasPos1: pos1Strength > 0,
    pos1Strength,
    latentStrength,
  };
}

// ---------------------------------------------------------------------------
// 3. 2.5D HUMANOID MANKRACHT RENDERER (Exported for sprites + close-up showcase!)
// ---------------------------------------------------------------------------

function drawRoundedLimb(
  ctx: Ctx2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  color: string,
  outline: string
): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = outline;
  ctx.lineWidth = width + Math.max(1.4, width * 0.28);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.restore();
}

function drawDnaSigil(
  ctx: Ctx2D,
  base: CoreBase,
  x: number,
  y: number,
  r: number,
  color: string
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, r * 0.28);

  if (base === 'F') {
    ctx.fillRect(-r * 0.7, -r * 0.7, r * 1.4, r * 1.4);
  } else if (base === 'V') {
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(r, 0, 0, r);
    ctx.quadraticCurveTo(-r, 0, 0, -r);
    ctx.fill();
  } else if (base === 'A') {
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.85, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r * 0.85, 0);
    ctx.closePath();
    ctx.fill();
  } else if (base === 'K') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.7, r * 0.5);
    ctx.lineTo(0, -r * 0.7);
    ctx.lineTo(r * 0.7, r * 0.5);
    ctx.stroke();
  } else if (base === 'S') {
    ctx.strokeRect(-r * 0.65, -r * 0.65, r * 1.3, r * 1.3);
  } else if (base === 'X') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.7, -r * 0.7);
    ctx.lineTo(r * 0.7, r * 0.7);
    ctx.moveTo(r * 0.7, -r * 0.7);
    ctx.lineTo(-r * 0.7, r * 0.7);
    ctx.stroke();
  } else if (base === 'O') {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.85);
    ctx.lineTo(r * 0.8, r * 0.75);
    ctx.lineTo(-r * 0.8, r * 0.75);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

export function drawUnit25D(
  ctx: Ctx2D,
  size: number,
  unitClass: UnitClass,
  profile: FactionProfile,
  teamColor: string,
  age: AgeTier,
  dir: UnitDirection = PORTRAIT_DIR,
  frame: UnitAnimFrame = 0
): void {
  const st = resolveEraStyle(profile, teamColor, age);
  const yaw = dirToYaw(dir);
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const flipX = cosY < -0.15 ? -1 : 1;
  const facingBack = sinY < -0.35;

  const cx = size * 0.5;
  const groundY = size * 0.8;
  const u = size / 112; // normalized scale unit

  // Animation offsets
  const stride = frame === 1 ? 1 : frame === 2 ? -1 : 0;
  const swing = frame === 3 ? 1 : 0;
  const bob = Math.abs(stride) * 2.2 * u + swing * 1.5 * u;

  // Size multiplier per unit class
  const scale =
    unitClass === 'apex'
      ? 1.26
      : unitClass === 'vanguard'
      ? 1.06
      : unitClass === 'flanker'
      ? 1.04
      : unitClass === 'worker'
      ? 0.96
      : 0.98;

  const s = u * scale;
  const outline = '#090D14';
  const dnaPattern = getDnaPattern(
    ctx,
    st.domBase,
    st.cloth,
    st.accent,
    age,
    Math.max(14, Math.round(18 * u))
  );
  const armorPattern = getDnaPattern(
    ctx,
    st.domBase,
    mixColors(st.metal, st.cloth, 0.35),
    st.accent,
    age,
    Math.max(14, Math.round(18 * u))
  );

  // 1. Cast ground shadow + subtle team ring on ground
  drawGroundShadow(ctx, cx, groundY, 17 * s, 11 * s, 32 * s, { opacity: 0.42 });
  ctx.save();
  ctx.strokeStyle = withAlpha(teamColor, 0.42);
  ctx.lineWidth = Math.max(1.2, 1.8 * u);
  ctx.beginPath();
  ctx.ellipse(cx, groundY + 1 * u, 16 * s, 9.5 * s, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 2. Latent Pos2 Aura (T4 subtle 50%, T5 full radiant 100%)
  if (st.latentStrength > 0) {
    ctx.save();
    const auraR = (unitClass === 'apex' ? 30 : 21) * s;
    const grad = ctx.createRadialGradient(
      cx,
      groundY - 26 * s,
      2 * s,
      cx,
      groundY - 26 * s,
      auraR
    );
    grad.addColorStop(0, withAlpha(st.glow, 0.24 * st.latentStrength));
    grad.addColorStop(1, withAlpha(st.glow, 0));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, groundY - 26 * s, auraR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(cx, groundY - bob);
  ctx.scale(flipX, 1);

  // Special mount/chassis base for Flanker (T3+ horse / armored bike / hover-skiff) & Apex
  if (unitClass === 'flanker' && age >= 3) {
    const mountY = -12 * s;
    const mountColor = age === 3 ? '#6E4B32' : age === 4 ? '#4B5563' : mixColors(st.metal, st.cloth, 0.4);
    const mountDark = shadeColor(mountColor, -0.35);

    if (age === 5) {
      // Hover-skimmer sleek craft
      ctx.save();
      ctx.fillStyle = withAlpha(st.glow, 0.45);
      ctx.beginPath();
      ctx.ellipse(0, 0, 22 * s, 7 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = mountColor;
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(1.3, 1.8 * s);
      ctx.beginPath();
      ctx.moveTo(-22 * s, mountY + 3 * s);
      ctx.lineTo(12 * s, mountY - 5 * s);
      ctx.lineTo(26 * s, mountY + 2 * s);
      ctx.lineTo(10 * s, mountY + 9 * s);
      ctx.lineTo(-18 * s, mountY + 8 * s);
      ctx.closePath();
      ctx.fill();
      overlayPatternPath(ctx, armorPattern, 0.55, () => {
        ctx.beginPath();
        ctx.moveTo(-22 * s, mountY + 3 * s);
        ctx.lineTo(12 * s, mountY - 5 * s);
        ctx.lineTo(26 * s, mountY + 2 * s);
        ctx.lineTo(10 * s, mountY + 9 * s);
        ctx.lineTo(-18 * s, mountY + 8 * s);
        ctx.closePath();
      });
      ctx.stroke();
      ctx.restore();
    } else if (age === 4) {
      // Industrial steam-runner / armored trike
      drawRoundedLimb(ctx, -14 * s, mountY + 5 * s, 14 * s, mountY + 5 * s, 7 * s, mountColor, outline);
      for (const wx of [-14 * s, 14 * s]) {
        ctx.fillStyle = '#1E242E';
        ctx.strokeStyle = '#9CA3AF';
        ctx.lineWidth = Math.max(1.2, 1.6 * s);
        ctx.beginPath();
        ctx.arc(wx, mountY + 9 * s, 6.2 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else {
      // Medieval armored warhorse
      const legA = stride * 5 * s;
      drawRoundedLimb(ctx, -10 * s, mountY + 2 * s, -12 * s - legA, 1 * s, 3.6 * s, mountDark, outline);
      drawRoundedLimb(ctx, 10 * s, mountY + 2 * s, 12 * s + legA, 1 * s, 3.6 * s, mountDark, outline);
      ctx.fillStyle = mountColor;
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(1.3, 1.7 * s);
      ctx.beginPath();
      ctx.ellipse(0, mountY, 17 * s, 8.5 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Horse barding with DNA pattern
      overlayPatternPath(ctx, dnaPattern, 0.72, () => {
        ctx.beginPath();
        ctx.ellipse(0, mountY, 15 * s, 7 * s, 0, 0, Math.PI * 2);
      });
      // Horse neck & head
      drawRoundedLimb(ctx, 13 * s, mountY - 2 * s, 21 * s, mountY - 12 * s, 5.5 * s, mountColor, outline);
    }
    ctx.translate(0, -14 * s);
  }

  // 3. Back Cloak / Backpack / Pos2 Dorsal Mutation (behind torso)
  const hipY = -18 * s;
  const shoulderY = -36 * s;
  const headY = -47 * s;

  // Worker resource backpack / crate
  if (unitClass === 'worker') {
    const packColor =
      age === 1 ? '#87633F' : age === 2 ? '#B57444' : age === 3 ? '#6D4C30' : age === 4 ? '#525B6B' : '#2E3B4E';
    ctx.save();
    ctx.fillStyle = packColor;
    ctx.strokeStyle = outline;
    ctx.lineWidth = Math.max(1.2, 1.6 * s);
    ctx.beginPath();
    ctx.roundRect(-15 * s, shoulderY - 1 * s, 11 * s, 17 * s, 3 * s);
    ctx.fill();
    ctx.stroke();
    // Resource/energy detail on top of pack
    ctx.fillStyle = age >= 5 ? st.glow : age === 4 ? '#D97706' : '#A3B18A';
    ctx.beginPath();
    ctx.roundRect(-13.5 * s, shoulderY - 4.5 * s, 8 * s, 5 * s, 2 * s);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  } else if (unitClass === 'vanguard' || unitClass === 'apex' || unitClass === 'flanker') {
    // Flowing DNA-patterned war cloak / cape
    ctx.save();
    const capeSway = stride * 3.5 * s + swing * 4 * s;
    const capePath = () => {
      ctx.beginPath();
      ctx.moveTo(-6 * s, shoulderY + 1 * s);
      ctx.lineTo(-16 * s - capeSway * 0.5, hipY + 10 * s);
      ctx.lineTo(-4 * s - capeSway * 0.25, hipY + 13 * s);
      ctx.lineTo(3 * s, shoulderY + 5 * s);
      ctx.closePath();
    };
    ctx.fillStyle = mixColors(st.team, st.cloth, 0.45);
    capePath();
    ctx.fill();
    overlayPatternPath(ctx, dnaPattern, 0.58, capePath, 0.55);
    ctx.strokeStyle = outline;
    ctx.lineWidth = Math.max(1.1, 1.5 * s);
    capePath();
    ctx.stroke();
    ctx.restore();
  }

  // Pos2 Dorsal DNA Mutation at Age 4 (50%) and Age 5 (100%)
  if (st.latentStrength > 0) {
    ctx.save();
    const mScale = 0.65 + 0.45 * st.latentStrength;
    if (st.domBase === 'A' || st.latentBase === 'A') {
      // Floating Aether halo ring behind shoulders
      ctx.strokeStyle = withAlpha(st.glow, 0.85 * st.latentStrength);
      ctx.lineWidth = Math.max(1.4, 2.2 * s * mScale);
      ctx.beginPath();
      ctx.ellipse(-2 * s, shoulderY - 6 * s, 14 * s * mScale, 6 * s * mScale, -0.25, 0, Math.PI * 2);
      ctx.stroke();
    } else if (st.domBase === 'V' || st.latentBase === 'V') {
      // Bio-organic dorsal spines / living fronds
      ctx.fillStyle = mixColors(st.accent, '#4ADE80', 0.4);
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(1, 1.4 * s);
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(-7 * s, shoulderY + i * 5 * s);
        ctx.quadraticCurveTo(-18 * s * mScale, shoulderY - 6 * s + i * 3 * s, -14 * s * mScale, shoulderY - 12 * s + i * 5 * s);
        ctx.lineTo(-4 * s, shoulderY + 3 * s + i * 5 * s);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    } else if (st.domBase === 'X' || st.domBase === 'K') {
      // Jagged obsidian / kinetic dorsal fins
      ctx.fillStyle = st.accent;
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(1, 1.4 * s);
      ctx.beginPath();
      ctx.moveTo(-6 * s, shoulderY + 2 * s);
      ctx.lineTo(-19 * s * mScale, shoulderY - 13 * s * mScale);
      ctx.lineTo(-10 * s, shoulderY + 7 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // Ferro / Structura / Oikos / Nox: composite stabilizer pylons / shoulder pods
      ctx.fillStyle = st.metal;
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(1.1, 1.5 * s);
      ctx.beginPath();
      ctx.roundRect(-13 * s, shoulderY - 11 * s * mScale, 6 * s, 12 * s * mScale, 2 * s);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = st.glow;
      ctx.fillRect(-11.5 * s, shoulderY - 9 * s * mScale, 3 * s, 4 * s);
    }
    ctx.restore();
  }

  // 4. Legs (articulated 2.5D bipedal stride with era boots/greaves)
  const legColor =
    age === 1
      ? '#6D523A'
      : age === 2
      ? '#7C5A3B'
      : age === 3
      ? '#485261'
      : age === 4
      ? '#374151'
      : mixColors('#334155', st.cloth, 0.3);
  const bootColor = age >= 3 ? shadeColor(st.metal, -0.25) : '#4A3321';
  const legSpread = stride * 6.5 * s;

  // Back leg
  drawRoundedLimb(ctx, -4 * s, hipY, -5 * s - legSpread, -2 * s, 5.4 * s, shadeColor(legColor, -0.22), outline);
  drawRoundedLimb(ctx, -5 * s - legSpread, -6 * s, -3.5 * s - legSpread, -1.5 * s, 5.8 * s, bootColor, outline);

  // Front leg
  drawRoundedLimb(ctx, 4 * s, hipY, 5 * s + legSpread, -1.5 * s, 5.6 * s, legColor, outline);
  drawRoundedLimb(ctx, 5 * s + legSpread, -6 * s, 7.5 * s + legSpread, -1 * s, 6 * s, bootColor, outline);

  // 5. Back Arm
  const backArmSwing = -stride * 4 * s - swing * 4 * s;
  drawRoundedLimb(
    ctx,
    -8 * s,
    shoulderY + 3 * s,
    -13 * s + backArmSwing * 0.4,
    hipY + 1 * s + backArmSwing * 0.4,
    4.6 * s,
    shadeColor(st.cloth, -0.25),
    outline
  );

  // 6. Torso / DNA-Textured Tunic or Armor Breastplate
  const torsoW = unitClass === 'apex' ? 14.5 * s : unitClass === 'vanguard' ? 11.8 * s : 10 * s;
  const torsoH = 21 * s;

  const drawTorsoPath = () => {
    ctx.beginPath();
    ctx.moveTo(-torsoW, shoulderY);
    ctx.lineTo(torsoW, shoulderY);
    ctx.lineTo(torsoW * 0.82, hipY + 3 * s);
    ctx.lineTo(-torsoW * 0.82, hipY + 3 * s);
    ctx.closePath();
  };

  ctx.save();
  // Base tunic/armor shading gradient (NW sun lit)
  const torsoGrad = ctx.createLinearGradient(-torsoW, shoulderY, torsoW, hipY);
  torsoGrad.addColorStop(0, shadeColor(st.cloth, 0.24));
  torsoGrad.addColorStop(0.55, st.cloth);
  torsoGrad.addColorStop(1, shadeColor(st.cloth, -0.34));
  ctx.fillStyle = torsoGrad;
  drawTorsoPath();
  ctx.fill();

  // DNA Micro-Texture overlay directly on tunic/armor!
  overlayPatternPath(
    ctx,
    age >= 3 && unitClass !== 'worker' ? armorPattern : dnaPattern,
    age === 1 ? 0.62 : 0.78,
    drawTorsoPath,
    0.58
  );

  // Era armor/clothing detailing over torso
  if (age === 1) {
    // Stone Age diagonal hide strap & fur hem
    ctx.strokeStyle = '#B8956A';
    ctx.lineWidth = Math.max(2, 3.2 * s);
    ctx.beginPath();
    ctx.moveTo(-torsoW * 0.85, shoulderY + 2 * s);
    ctx.lineTo(torsoW * 0.72, hipY);
    ctx.stroke();
  } else if (age === 2) {
    // Bronze Age pectoral / belt plate
    ctx.fillStyle = '#D49A52';
    ctx.fillRect(-torsoW * 0.65, shoulderY + 3 * s, torsoW * 1.3, 4.5 * s);
  } else if (age === 3) {
    // Medieval steel breastplate trim / guild tabard line
    ctx.strokeStyle = st.metal;
    ctx.lineWidth = Math.max(1.5, 2.2 * s);
    ctx.beginPath();
    ctx.moveTo(0, shoulderY + 1 * s);
    ctx.lineTo(0, hipY + 2 * s);
    ctx.stroke();
  } else if (age === 4) {
    // Industrial riveted leather/brass harness
    ctx.strokeStyle = '#D99B4E';
    ctx.lineWidth = Math.max(1.4, 2 * s);
    ctx.beginPath();
    ctx.moveTo(-torsoW * 0.75, shoulderY + 2 * s);
    ctx.lineTo(torsoW * 0.75, hipY);
    ctx.moveTo(torsoW * 0.75, shoulderY + 2 * s);
    ctx.lineTo(-torsoW * 0.75, hipY);
    ctx.stroke();
  } else {
    // Modern composite chest core & glowing DNA trim
    ctx.fillStyle = st.glow;
    ctx.beginPath();
    ctx.arc(1.5 * s, shoulderY + 8 * s, 3.2 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  // Team belt / sash
  ctx.fillStyle = teamColor;
  ctx.fillRect(-torsoW * 0.84, hipY - 2 * s, torsoW * 1.68, 4 * s);

  // Crisp torso outline
  ctx.strokeStyle = outline;
  ctx.lineWidth = Math.max(1.3, 1.8 * s);
  drawTorsoPath();
  ctx.stroke();
  ctx.restore();

  // Pauldrons / Shoulder Pads (evolve with Era + Unit Class)
  if (unitClass !== 'worker' || age >= 4) {
    const padR = (unitClass === 'apex' ? 6.8 : unitClass === 'vanguard' ? 5.2 : 4.1) * s;
    const padColor = age === 1 ? '#8C6A45' : age === 2 ? '#C88D48' : st.metal;
    for (const px of [-torsoW + 1 * s, torsoW - 1 * s]) {
      ctx.save();
      ctx.fillStyle = padColor;
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(1.1, 1.5 * s);
      ctx.beginPath();
      ctx.ellipse(px, shoulderY + 2 * s, padR, padR * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
      overlayPatternPath(ctx, armorPattern, 0.55, () => {
        ctx.beginPath();
        ctx.ellipse(px, shoulderY + 2 * s, padR, padR * 0.72, 0, 0, Math.PI * 2);
      });
      ctx.stroke();
      ctx.restore();
    }
  }

  // 7. Head + Expressive Era/DNA Headgear
  const headR = (unitClass === 'apex' ? 8.2 : 7.4) * s;
  ctx.save();
  // Head sphere
  const headGrad = ctx.createRadialGradient(-2 * s, headY - 2 * s, 1 * s, 0, headY, headR);
  headGrad.addColorStop(0, shadeColor(st.skin, 0.16));
  headGrad.addColorStop(1, shadeColor(st.skin, -0.22));
  ctx.fillStyle = headGrad;
  ctx.strokeStyle = outline;
  ctx.lineWidth = Math.max(1.3, 1.7 * s);
  ctx.beginPath();
  ctx.arc(0, headY, headR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Face eyes (unless facing strictly away or full visor)
  if (!facingBack && !(age === 5 && unitClass !== 'worker')) {
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.arc(2.8 * s, headY - 0.5 * s, 1.15 * s, 0, Math.PI * 2);
    ctx.arc(5.5 * s, headY - 0.7 * s, 1.05 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  // Era + DNA Headgear!
  if (age === 1) {
    // Steentijd: fur hood / leather headband + DNA tribal feather or bone horn
    ctx.fillStyle = mixColors('#7C5A3A', st.cloth, 0.4);
    ctx.beginPath();
    ctx.arc(0, headY - 1.5 * s, headR * 1.06, Math.PI * 0.95, Math.PI * 2.08);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Bone/feather crest
    ctx.strokeStyle = st.accent;
    ctx.lineWidth = Math.max(1.5, 2.2 * s);
    ctx.beginPath();
    ctx.moveTo(-2 * s, headY - headR);
    ctx.quadraticCurveTo(-8 * s, headY - headR - 7 * s, -11 * s, headY - headR - 2 * s);
    ctx.stroke();
  } else if (age === 2) {
    // Bronstijd: bronze crested helmet or artisan bronze circlet
    ctx.fillStyle = '#D49A52';
    ctx.beginPath();
    ctx.arc(0, headY - 1 * s, headR * 1.1, Math.PI * 0.88, Math.PI * 2.12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (unitClass !== 'worker') {
      // Horsehair crest in team/accent color
      ctx.fillStyle = teamColor;
      ctx.beginPath();
      ctx.ellipse(-1 * s, headY - headR - 2.5 * s, 7 * s, 3.2 * s, -0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else if (age === 3) {
    // Middeleeuwen: guild beret/hood for worker, steel sallet/knight helm for soldiers
    ctx.fillStyle = unitClass === 'worker' ? st.cloth : st.metal;
    ctx.beginPath();
    ctx.arc(0, headY - 1.5 * s, headR * 1.14, Math.PI * 0.82, Math.PI * 2.18);
    ctx.lineTo(headR * 1.15, headY + 1 * s);
    ctx.lineTo(-headR * 1.25, headY + 2 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (unitClass === 'vanguard' || unitClass === 'apex') {
      ctx.fillStyle = st.accent;
      ctx.beginPath();
      ctx.moveTo(-2 * s, headY - headR - 1 * s);
      ctx.lineTo(3 * s, headY - headR - 8 * s);
      ctx.lineTo(7 * s, headY - headR - 2 * s);
      ctx.closePath();
      ctx.fill();
    }
  } else if (age === 4) {
    // Industrieel: flat cap & brass goggles (worker) or riveted steel helmet (military)
    ctx.fillStyle = unitClass === 'worker' ? '#475569' : '#64748B';
    ctx.beginPath();
    ctx.ellipse(0, headY - headR * 0.55, headR * 1.25, headR * 0.58, -0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Brass goggles on forehead/eyes
    ctx.fillStyle = '#F59E0B';
    ctx.strokeStyle = outline;
    ctx.lineWidth = Math.max(0.9, 1.2 * s);
    ctx.beginPath();
    ctx.arc(2.5 * s, headY - 2.2 * s, 2.3 * s, 0, Math.PI * 2);
    ctx.arc(6 * s, headY - 2.2 * s, 2 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    // Modern / Biogenetisch: composite sleek helmet + glowing DNA visor
    ctx.fillStyle = mixColors(st.metal, st.cloth, 0.38);
    ctx.beginPath();
    ctx.arc(0, headY - 0.5 * s, headR * 1.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Glowing tactical visor
    ctx.fillStyle = st.glow;
    ctx.beginPath();
    ctx.roundRect(0.5 * s, headY - 3 * s, headR * 1.02, 4.4 * s, 2 * s);
    ctx.fill();
    ctx.strokeStyle = withAlpha('#FFFFFF', 0.75);
    ctx.lineWidth = Math.max(0.8, 1 * s);
    ctx.stroke();
  }
  ctx.restore();

  // 8. Front Arm + Era-Evolving Tools & Weapons!
  const armAngle = swing ? -0.95 : stride * 0.25;
  const shoulderX = 8 * s;
  const handX = shoulderX + Math.cos(0.45 + armAngle) * 11 * s;
  const handY = shoulderY + 4 * s + Math.sin(0.45 + armAngle) * 11 * s;

  drawRoundedLimb(ctx, shoulderX, shoulderY + 3 * s, handX, handY, 4.8 * s, st.cloth, outline);

  ctx.save();
  ctx.translate(handX, handY);
  ctx.rotate(swing ? -0.65 : stride * 0.12);

  if (unitClass === 'worker') {
    // Era-evolving worker tool!
    if (age === 1) {
      // Stone Age flint axe lashed to timber haft
      drawRoundedLimb(ctx, 0, 5 * s, 4 * s, -15 * s, 2.8 * s, st.wood, outline);
      ctx.fillStyle = '#A8A29E';
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(1.1, 1.5 * s);
      ctx.beginPath();
      ctx.moveTo(2 * s, -12 * s);
      ctx.lineTo(12 * s, -16 * s);
      ctx.lineTo(13 * s, -7 * s);
      ctx.lineTo(3 * s, -8 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (age === 2) {
      // Bronze Age pickaxe
      drawRoundedLimb(ctx, 0, 5 * s, 3 * s, -15 * s, 2.6 * s, st.wood, outline);
      ctx.fillStyle = '#D99B4E';
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(1.1, 1.5 * s);
      ctx.beginPath();
      ctx.moveTo(-6 * s, -12 * s);
      ctx.quadraticCurveTo(3 * s, -17 * s, 13 * s, -11 * s);
      ctx.lineTo(10 * s, -8 * s);
      ctx.quadraticCurveTo(3 * s, -12 * s, -4 * s, -9 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (age === 3) {
      // Medieval guild mason hammer
      drawRoundedLimb(ctx, 0, 5 * s, 2 * s, -16 * s, 2.6 * s, st.wood, outline);
      ctx.fillStyle = '#94A3B8';
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(1.1, 1.5 * s);
      ctx.beginPath();
      ctx.roundRect(-4 * s, -18 * s, 13 * s, 6.5 * s, 1.5 * s);
      ctx.fill();
      ctx.stroke();
    } else if (age === 4) {
      // Industrial brass steam-wrench
      drawRoundedLimb(ctx, 0, 5 * s, 4 * s, -15 * s, 3.2 * s, '#9CA3AF', outline);
      ctx.fillStyle = '#E5B869';
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(1.1, 1.5 * s);
      ctx.beginPath();
      ctx.arc(5 * s, -15 * s, 5.5 * s, 0.4, Math.PI * 1.9);
      ctx.lineTo(5 * s, -15 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // Modern composite laser-extractor
      ctx.fillStyle = '#334155';
      ctx.strokeStyle = outline;
      ctx.lineWidth = Math.max(1.1, 1.5 * s);
      ctx.beginPath();
      ctx.roundRect(-2 * s, -6 * s, 15 * s, 6.5 * s, 2 * s);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = st.glow;
      ctx.fillRect(10 * s, -4.5 * s, 5 * s, 3.5 * s);
      ctx.strokeStyle = withAlpha(st.glow, 0.8);
      ctx.lineWidth = Math.max(1.2, 1.8 * s);
      ctx.beginPath();
      ctx.moveTo(15 * s, -2.7 * s);
      ctx.lineTo(22 * s, -2.7 * s);
      ctx.stroke();
    }
  } else if (unitClass === 'vanguard' || unitClass === 'apex') {
    // Heavy melee weapon (evolves Stone spear -> Bronze blade -> Iron halberd -> Steam mace -> Plasma glaive)
    const len = unitClass === 'apex' ? 30 * s : 24 * s;
    drawRoundedLimb(ctx, -2 * s, 6 * s, 5 * s, -len, 2.8 * s, age >= 4 ? st.metal : st.wood, outline);
    ctx.fillStyle = age === 1 ? '#C7C1B5' : age === 2 ? '#D99B4E' : age <= 4 ? '#CBD5E1' : st.glow;
    ctx.strokeStyle = outline;
    ctx.lineWidth = Math.max(1.1, 1.5 * s);
    ctx.beginPath();
    ctx.moveTo(3 * s, -len + 4 * s);
    ctx.lineTo(9 * s, -len - 8 * s);
    ctx.lineTo(12 * s, -len + 3 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (unitClass === 'ranged') {
    // Ranged weapon (T1-T2 bow -> T3 crossbow -> T4 industrial rifle -> T5 DNA rail-lance)
    if (age <= 2) {
      ctx.strokeStyle = age === 1 ? '#8C6239' : '#C88D48';
      ctx.lineWidth = Math.max(2, 2.8 * s);
      ctx.beginPath();
      ctx.arc(3 * s, -5 * s, 12 * s, -Math.PI * 0.45, Math.PI * 0.45);
      ctx.stroke();
      ctx.strokeStyle = '#E5E7EB';
      ctx.lineWidth = Math.max(0.8, 1.1 * s);
      ctx.beginPath();
      ctx.moveTo(5 * s, -16 * s);
      ctx.lineTo(5 * s, 6 * s);
      ctx.stroke();
    } else if (age === 3) {
      drawRoundedLimb(ctx, -3 * s, -2 * s, 14 * s, -4 * s, 3 * s, st.wood, outline);
      drawRoundedLimb(ctx, 8 * s, -12 * s, 10 * s, 4 * s, 2.4 * s, st.metal, outline);
    } else {
      drawRoundedLimb(ctx, -4 * s, -1 * s, 18 * s, -5 * s, 3.6 * s, age === 4 ? '#525B6B' : st.metal, outline);
      if (age === 5) {
        ctx.strokeStyle = st.glow;
        ctx.lineWidth = Math.max(1.3, 2 * s);
        ctx.beginPath();
        ctx.moveTo(4 * s, -3 * s);
        ctx.lineTo(19 * s, -6 * s);
        ctx.stroke();
      }
    }
  } else {
    // Flanker: lance / blade
    drawRoundedLimb(ctx, -4 * s, 2 * s, 20 * s, -12 * s, 2.6 * s, age >= 4 ? st.metal : st.wood, outline);
    ctx.fillStyle = age === 5 ? st.glow : st.accent;
    ctx.beginPath();
    ctx.moveTo(16 * s, -10 * s);
    ctx.lineTo(24 * s, -15 * s);
    ctx.lineTo(19 * s, -6 * s);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 9. Vanguard / Apex Front Shield with DNA Texture & Sigil
  if (unitClass === 'vanguard' || unitClass === 'apex') {
    const shX = -11 * s;
    const shY = shoulderY + 12 * s;
    const shW = (unitClass === 'apex' ? 10.5 : 8.5) * s;
    const shH = (unitClass === 'apex' ? 15.5 : 12.5) * s;
    const shieldPath = () => {
      ctx.beginPath();
      if (age === 1) {
        ctx.ellipse(shX, shY, shW, shH * 0.82, 0, 0, Math.PI * 2);
      } else {
        ctx.moveTo(shX - shW, shY - shH * 0.72);
        ctx.lineTo(shX + shW, shY - shH * 0.72);
        ctx.lineTo(shX + shW * 0.82, shY + shH * 0.35);
        ctx.lineTo(shX, shY + shH);
        ctx.lineTo(shX - shW * 0.82, shY + shH * 0.35);
        ctx.closePath();
      }
    };
    ctx.save();
    ctx.fillStyle = age === 1 ? '#8C6239' : age === 2 ? '#C88D48' : st.cloth;
    shieldPath();
    ctx.fill();
    overlayPatternPath(ctx, dnaPattern, 0.78, shieldPath, 0.55);
    ctx.strokeStyle = age === 5 ? st.glow : age >= 3 ? st.metal : outline;
    ctx.lineWidth = Math.max(1.5, 2.2 * s);
    shieldPath();
    ctx.stroke();
    drawDnaSigil(ctx, st.domBase, shX, shY - 1 * s, 4.2 * s, age === 5 ? '#FFFFFF' : st.accent);
    ctx.restore();
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// 4. 5-ERA EVOLVING 2.5D BUILDING RENDERER (Exported for sprites + showcase!)
// ---------------------------------------------------------------------------

function overlayTexturedIsoBox(
  ctx: Ctx2D,
  poly: Vec2[],
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  pattern: CanvasPattern | null,
  alpha: number,
  yaw = 0
): void {
  if (!pattern) return;
  const topPts = poly.map((p) => projectIso(p.x, p.y, z1, yaw, cx, cy));
  const botPts = poly.map((p) => projectIso(p.x, p.y, z0, yaw, cx, cy));

  // Overlay texture on top face
  overlayPatternPath(ctx, pattern, alpha * 0.85, () => {
    ctx.beginPath();
    topPts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
    ctx.closePath();
  });

  // Overlay texture on front-facing side walls
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    const p1 = topPts[i];
    const p2 = topPts[j];
    const b2 = botPts[j];
    const b1 = botPts[i];
    // Only texture faces that are visible toward the viewer (positive winding / south facing)
    const cross = (p2.x - p1.x) * (b1.y - p1.y) - (p2.y - p1.y) * (b1.x - p1.x);
    if (cross > 0) {
      overlayPatternPath(ctx, pattern, alpha * 0.72, () => {
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(b2.x, b2.y);
        ctx.lineTo(b1.x, b1.y);
        ctx.closePath();
      });
    }
  }
}

function drawFlagBanner(
  ctx: Ctx2D,
  x: number,
  y: number,
  height: number,
  teamColor: string,
  accent: string,
  base: CoreBase,
  u: number
): void {
  ctx.save();
  ctx.strokeStyle = '#D1D5DB';
  ctx.lineWidth = Math.max(1.2, 1.6 * u);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - height);
  ctx.stroke();

  ctx.fillStyle = teamColor;
  ctx.strokeStyle = '#090D14';
  ctx.lineWidth = Math.max(0.9, 1.2 * u);
  ctx.beginPath();
  ctx.moveTo(x, y - height);
  ctx.lineTo(x + 14 * u, y - height + 3 * u);
  ctx.lineTo(x + 11 * u, y - height + 8 * u);
  ctx.lineTo(x, y - height + 9 * u);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  drawDnaSigil(ctx, base, x + 5.5 * u, y - height + 4.5 * u, 2.6 * u, accent);
  ctx.restore();
}

export function drawBuilding25D(
  ctx: Ctx2D,
  size: number,
  buildingClass: BuildingClass,
  profile: FactionProfile,
  teamColor: string,
  age: AgeTier = 1
): void {
  const st = resolveEraStyle(profile, teamColor, age);
  const cx = size * 0.5;
  const cy = size * 0.69;
  const u = size / 112;

  const stonePal = makePalette(st.stone);
  const woodPal = makePalette(st.wood);
  const roofPal = makePalette(st.roof, shadeColor(st.accent, 0.25));
  const metalPal = makePalette(st.metal);
  const teamPal = makePalette(teamColor);

  const wallPattern = getDnaPattern(
    ctx,
    st.domBase,
    st.stone,
    st.accent,
    age,
    Math.max(14, Math.round(18 * u))
  );
  const roofPattern = getDnaPattern(
    ctx,
    st.domBase,
    st.roof,
    st.accent,
    age,
    Math.max(14, Math.round(18 * u))
  );

  // ---- ROAD (Era-evolving tile icon) ----
  if (buildingClass === 'road') {
    const roadFill =
      age === 1
        ? '#9A7B52'
        : age === 2
        ? '#B39F7D'
        : age === 3
        ? '#7D8796'
        : age === 4
        ? '#5C6573'
        : '#384152';
    const roadEdge =
      age === 1
        ? '#6B5234'
        : age === 2
        ? '#856F4B'
        : age === 3
        ? '#475569'
        : age === 4
        ? '#334155'
        : st.glow;

    // Crossroad isometric preview
    const armA = makeRectPoly(66 * u, 24 * u);
    const armB = makeRectPoly(24 * u, 66 * u);
    const roadPal = makePalette(roadFill, roadEdge);
    drawExtrudedPolygon(ctx, armA, 0, 5 * u, Math.PI / 4, roadPal, cx, cy, { outlineWidth: 1.1 });
    drawExtrudedPolygon(ctx, armB, 0, 5.2 * u, Math.PI / 4, roadPal, cx, cy, { outlineWidth: 1.1 });

    // Era details: pebbles (T1/T2), cobbles (T3), paving stripes (T4), glowing lane (T5)
    ctx.save();
    if (age <= 2) {
      ctx.fillStyle = shadeColor(roadFill, -0.25);
      for (const [px, py] of [[-12, -2], [8, 4], [-4, 8], [12, -6], [0, -8]]) {
        ctx.beginPath();
        ctx.ellipse(cx + px * u, cy + py * u, 3.2 * u, 2 * u, 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (age === 3) {
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.lineWidth = 1.2 * u;
      for (let i = -2; i <= 2; i++) {
        ctx.strokeRect(cx + i * 7 * u - 3 * u, cy - 3 * u, 6 * u, 5 * u);
      }
    } else if (age === 5) {
      ctx.strokeStyle = st.glow;
      ctx.lineWidth = 2 * u;
      ctx.setLineDash([5 * u, 4 * u]);
      ctx.beginPath();
      ctx.moveTo(cx - 24 * u, cy - 13 * u);
      ctx.lineTo(cx + 24 * u, cy + 13 * u);
      ctx.moveTo(cx + 24 * u, cy - 13 * u);
      ctx.lineTo(cx - 24 * u, cy + 13 * u);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Ground shadow
  const footprintR =
    buildingClass === 'monument'
      ? 47 * u
      : buildingClass === 'nexus'
      ? 42 * u
      : buildingClass === 'fort' || buildingClass === 'market' || buildingClass === 'foundry'
      ? 39 * u
      : buildingClass === 'barracks' || buildingClass === 'school'
      ? 35 * u
      : buildingClass === 'house'
      ? 28 * u
      : 31 * u;
  const shadowH =
    buildingClass === 'monument'
      ? 68 * u
      : buildingClass === 'tower'
      ? 54 * u
      : buildingClass === 'nexus'
      ? 46 * u
      : 34 * u;
  drawGroundShadow(ctx, cx, cy, footprintR, footprintR * 0.72, shadowH, { opacity: 0.44 });

  // Era-specific ground foundation pad
  const basePadR = footprintR * 0.94;
  if (age === 1) {
    ctx.save();
    ctx.fillStyle = withAlpha('#5A4632', 0.55);
    ctx.beginPath();
    ctx.ellipse(cx, cy, basePadR, basePadR * OBLIQUE_Y_SCALE, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else {
    const padPoly =
      age === 5
        ? makeRegularPoly(8, basePadR)
        : makeRectPoly(basePadR * 1.52, basePadR * 1.44);
    drawExtrudedPolygon(ctx, padPoly, 0, 5.5 * u, Math.PI / 4, stonePal, cx, cy, {
      topScale: 0.96,
      outlineWidth: 1.0,
    });
  }

  // ---- MONUMENT (Tijdperk V Genetisch Wereldwonder · 4x4 DNA-Meesterwerk) ----
  if (buildingClass === 'monument') {
    const morph = profile.morphology;
    const dom = profile.dominantBase;
    const sec = profile.secondaryBase;
    const latentList = profile.ages[5]?.awakenedLatentBases ?? [];
    const primaryGlow = morph.glowColor || st.glow;
    const secPalette = makePalette(morph.secondaryColor || st.accent, primaryGlow);
    const glowPal = makePalette(primaryGlow, '#FFFFFF');
    const accentPal = makePalette(morph.accentColor || st.accent, '#FFFFFF');

    // Derive deterministic base-hue colors for the 4 chromosome beacon nodes
    const baseHue: Record<string, string> = {
      F: '#CBD5E1',
      V: '#34D399',
      A: '#38BDF8',
      K: '#FBBF24',
      S: '#818CF8',
      X: '#FB7185',
      O: '#2DD4BF',
      N: '#A78BFA',
    };
    const chrBases = profile.chromosomes.map((chr) => chr[0]?.dominantBase ?? dom);

    // 1. Radiant DNA ground aura halo
    ctx.save();
    const auraGrad = ctx.createRadialGradient(cx, cy - 12 * u, 6 * u, cx, cy - 8 * u, 50 * u);
    auraGrad.addColorStop(0, withAlpha(primaryGlow, 0.36));
    auraGrad.addColorStop(0.55, withAlpha(baseHue[sec] ?? st.accent, 0.16));
    auraGrad.addColorStop(1, withAlpha(primaryGlow, 0));
    ctx.fillStyle = auraGrad;
    ctx.beginPath();
    ctx.ellipse(cx, cy - 4 * u, 50 * u, 36 * u, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. Monumental 4x4 stepped plinth (sides shaped by symmetryScore & dominantBase)
    const plinthSides =
      dom === 'S' || dom === 'O' ? 8 : dom === 'A' || dom === 'V' ? 6 : dom === 'X' ? 5 : 4;
    const plinthRot = plinthSides === 4 ? Math.PI / 4 : Math.PI / plinthSides;
    const plinthLower = makeRegularPoly(plinthSides, 44 * u);
    drawExtrudedPolygon(ctx, plinthLower, 4 * u, 13 * u, plinthRot, stonePal, cx, cy, {
      topScale: 0.94,
      outlineWidth: 1.15,
    });
    overlayTexturedIsoBox(ctx, plinthLower, cx, cy, 4 * u, 13 * u, wallPattern, 0.62, plinthRot);

    const plinthUpper = makeRegularPoly(plinthSides, 34 * u);
    drawExtrudedPolygon(ctx, plinthUpper, 13 * u, 21 * u, plinthRot, metalPal, cx, cy, {
      topScale: 0.9,
      outlineWidth: 1.05,
    });
    overlayTexturedIsoBox(ctx, plinthUpper, cx, cy, 13 * u, 21 * u, roofPattern, 0.55, plinthRot);

    // 3. Four Chromosome Corner Pylons (each crowned with that chromosome's dominant gene light)
    const pillarOffsets: Array<[number, number]> = [
      [-26, -9],
      [26, -9],
      [-22, 11],
      [22, 11],
    ];
    for (let i = 0; i < 4; i++) {
      const [px, py] = pillarOffsets[i];
      const geneCol = baseHue[chrBases[i]] ?? primaryGlow;
      const pylonH = 28 * u + (i % 2 === 0 ? 4 * u : 0) + (profile.triplets.length > i ? 4 * u : 0);
      drawIsoCylinder(ctx, 0, 0, 5.2 * u, 10 * u, pylonH, 0, secPalette, cx + px * u, cy + py * u, {
        topRadius: 3.6 * u,
      });
      ctx.save();
      ctx.fillStyle = geneCol;
      ctx.shadowColor = geneCol;
      ctx.shadowBlur = 7 * u;
      ctx.beginPath();
      ctx.arc(cx + px * u, cy + py * u - pylonH - 2 * u, 3.1 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 4. Central Monument Masterpiece — unique architecture driven by dominantBase + secondaryBase
    if (dom === 'V') {
      // Solarpunk Bio-Arboretum Dome + Living Root Spires
      drawIsoCylinder(ctx, 0, 0, 23 * u, 20 * u, 36 * u, 0, makePalette(st.accent, primaryGlow), cx, cy, {
        topRadius: 21 * u,
      });
      ctx.save();
      const domeGrad = ctx.createRadialGradient(cx - 5 * u, cy - 48 * u, 3 * u, cx, cy - 38 * u, 26 * u);
      domeGrad.addColorStop(0, '#ECFDF5');
      domeGrad.addColorStop(0.45, withAlpha(primaryGlow, 0.85));
      domeGrad.addColorStop(1, withAlpha('#065F46', 0.92));
      ctx.fillStyle = domeGrad;
      ctx.beginPath();
      ctx.arc(cx, cy - 36 * u, 22 * u, Math.PI, 0);
      ctx.ellipse(cx, cy - 36 * u, 22 * u, 11 * u, 0, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = withAlpha('#A7F3D0', 0.85);
      ctx.lineWidth = 1.4 * u;
      ctx.stroke();
      ctx.restore();
      drawIsoSpire(ctx, makeRegularPoly(6, 7 * u), 52 * u, 0, 0, 74 * u, 0, glowPal, cx, cy);
    } else if (dom === 'A') {
      // Aether-Kathedraal: Levitating Crystalline Prism + Twin Harmonic Halos
      const corePrism = makeRegularPoly(6, 18 * u);
      drawExtrudedPolygon(ctx, corePrism, 21 * u, 44 * u, Math.PI / 6, accentPal, cx, cy, {
        topScale: 0.72,
      });
      drawIsoSpire(ctx, makeRegularPoly(6, 13 * u), 44 * u, 0, 0, 78 * u, Math.PI / 6, glowPal, cx, cy);
      drawIsoRing(ctx, 0, 0, 27 * u, 40 * u, 0, primaryGlow, 2.5 * u, cx, cy);
      drawIsoRing(ctx, 0, 0, 19 * u, 56 * u, 0, baseHue[sec] ?? '#FFFFFF', 2.0 * u, cx, cy);
    } else if (dom === 'F') {
      // Ferro-Monoliet: Twin Armored Buttresses + Forged Crown Core
      const body = makeRectPoly(32 * u, 28 * u);
      drawExtrudedPolygon(ctx, body, 20 * u, 52 * u, Math.PI / 4, metalPal, cx, cy, { topScale: 0.76 });
      overlayTexturedIsoBox(ctx, body, cx, cy, 20 * u, 52 * u, wallPattern, 0.72, Math.PI / 4);
      const crown = makeRectPoly(22 * u, 22 * u);
      drawExtrudedPolygon(ctx, crown, 52 * u, 64 * u, Math.PI / 4, teamPal, cx, cy, { topScale: 0.85 });
      drawIsoSpire(ctx, makeRegularPoly(4, 11 * u), 64 * u, 0, 0, 79 * u, Math.PI / 4, glowPal, cx, cy);
    } else if (dom === 'K') {
      // Kinetisch Pantéon: Swept Hyper-Spires + Velocity Energy Arcs
      const core = makeRegularPoly(4, 21 * u);
      drawExtrudedPolygon(ctx, core, 20 * u, 40 * u, Math.PI / 4, roofPal, cx, cy, { topScale: 0.68 });
      drawIsoSpire(ctx, makeRegularPoly(4, 15 * u), 40 * u, 0, 0, 80 * u, Math.PI / 4, accentPal, cx, cy);
      drawIsoSpire(ctx, makeRegularPoly(3, 9 * u), 24 * u, -14 * u, 0, 56 * u, 0, teamPal, cx, cy);
      drawIsoSpire(ctx, makeRegularPoly(3, 9 * u), 24 * u, 14 * u, 0, 56 * u, Math.PI, teamPal, cx, cy);
    } else if (dom === 'S') {
      // Symmetrie-Citadel: Stepped Octagonal Ziggurat + Golden Colonnade Dome
      const tier2 = makeRegularPoly(8, 25 * u);
      drawExtrudedPolygon(ctx, tier2, 21 * u, 36 * u, Math.PI / 8, stonePal, cx, cy, { topScale: 0.88 });
      const tier3 = makeRegularPoly(8, 18 * u);
      drawExtrudedPolygon(ctx, tier3, 36 * u, 51 * u, Math.PI / 8, roofPal, cx, cy, { topScale: 0.84 });
      overlayTexturedIsoBox(ctx, tier3, cx, cy, 36 * u, 51 * u, roofPattern, 0.7, Math.PI / 8);
      drawIsoSpire(ctx, makeRegularPoly(8, 13 * u), 51 * u, 0, 0, 74 * u, Math.PI / 8, glowPal, cx, cy);
    } else if (dom === 'X') {
      // Mutagene Obelisk: Jagged Asymmetric Shard Cluster + Glowing Fracture Core
      drawIsoSpire(ctx, makeRegularPoly(5, 19 * u), 20 * u, 0, 0, 80 * u, 0.35, accentPal, cx, cy);
      drawIsoSpire(ctx, makeRegularPoly(3, 12 * u), 18 * u, -12 * u, 4 * u, 58 * u, 0.7, teamPal, cx, cy);
      drawIsoSpire(ctx, makeRegularPoly(3, 11 * u), 18 * u, 13 * u, -3 * u, 62 * u, -0.5, glowPal, cx, cy);
    } else if (dom === 'O') {
      // Gouden Beurskoepel: Grand Gilded Mercantile Sanctuary + Copper Compass Crown
      drawIsoCylinder(ctx, 0, 0, 24 * u, 20 * u, 42 * u, 0, stonePal, cx, cy, { topRadius: 22 * u });
      drawIsoCylinder(ctx, 0, 0, 20 * u, 42 * u, 54 * u, 0, makePalette('#E5B869', '#FEF08A'), cx, cy, {
        topRadius: 12 * u,
      });
      drawIsoSpire(ctx, makeRegularPoly(8, 12 * u), 54 * u, 0, 0, 75 * u, 0, glowPal, cx, cy);
      drawIsoRing(ctx, 0, 0, 28 * u, 42 * u, 0, '#F5D692', 2.4 * u, cx, cy);
    } else {
      // Nox-Sterrenwacht: Obsidian Twilight Observatory + Eclipsed Ring
      const obs = makeRegularPoly(6, 21 * u);
      drawExtrudedPolygon(ctx, obs, 20 * u, 48 * u, 0, makePalette('#1E1B4B', primaryGlow), cx, cy, {
        topScale: 0.78,
      });
      drawIsoSpire(ctx, makeRegularPoly(6, 12 * u), 48 * u, 0, 0, 77 * u, 0, accentPal, cx, cy);
      drawIsoRing(ctx, 0, 0, 24 * u, 54 * u, 0, primaryGlow, 2.6 * u, cx, cy);
    }

    // 5. Full-DNA Double-Helix Harmonic Rings & Crown Beacon (reflects Pos2 latent genes)
    const latentCol = baseHue[latentList[0] ?? sec] ?? primaryGlow;
    drawIsoRing(ctx, 0, 0, 32 * u, 24 * u, 0, withAlpha(primaryGlow, 0.9), 2.1 * u, cx, cy);
    drawIsoRing(ctx, 0, 0, 22 * u, 46 * u, 0, withAlpha(latentCol, 0.85), 1.8 * u, cx, cy);

    // Radiant Apex DNA Star at the summit
    ctx.save();
    const peakY = cy - 77 * u;
    const starGrad = ctx.createRadialGradient(cx, peakY, 1.5 * u, cx, peakY, 13 * u);
    starGrad.addColorStop(0, '#FFFFFF');
    starGrad.addColorStop(0.38, primaryGlow);
    starGrad.addColorStop(1, withAlpha(primaryGlow, 0));
    ctx.fillStyle = starGrad;
    ctx.beginPath();
    ctx.arc(cx, peakY, 13 * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // ---- NEXUS (Stadhuis / Hoofdgebouw) ----
  if (buildingClass === 'nexus') {
    if (age === 1) {
      // T1 STEENTIJD: Grand tribal longhouse/hearth hut + carved DNA monoliths + campfire core
      drawIsoCylinder(ctx, 0, 0, 26 * u, 4 * u, 21 * u, 0, woodPal, cx, cy, { topRadius: 24 * u });
      drawIsoSpire(ctx, makeRegularPoly(8, 29 * u), 20 * u, 0, 0, 46 * u, Math.PI / 8, roofPal, cx, cy);
      overlayPatternPath(ctx, roofPattern, 0.55, () => {
        ctx.beginPath();
        ctx.moveTo(cx, cy - 46 * u);
        ctx.lineTo(cx + 28 * u, cy - 18 * u);
        ctx.lineTo(cx, cy - 4 * u);
        ctx.lineTo(cx - 28 * u, cy - 18 * u);
        ctx.closePath();
      });
      // Flanking carved DNA monolith stones
      for (const sx of [-26 * u, 26 * u]) {
        const mono = makeRectPoly(9 * u, 7 * u);
        drawExtrudedPolygon(ctx, mono, 0, 26 * u, 0.2, stonePal, cx + sx, cy + 4 * u, { topScale: 0.72 });
        overlayTexturedIsoBox(ctx, mono, cx + sx, cy + 4 * u, 0, 26 * u, wallPattern, 0.6, 0.2);
      }
      // Glowing hearth campfire in front
      const firePt = projectIso(0, 22 * u, 3 * u, 0, cx, cy);
      ctx.fillStyle = '#F97316';
      ctx.beginPath();
      ctx.arc(firePt.x, firePt.y, 5.2 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FDE047';
      ctx.beginPath();
      ctx.arc(firePt.x, firePt.y - 1 * u, 2.7 * u, 0, Math.PI * 2);
      ctx.fill();
      drawFlagBanner(ctx, cx + 15 * u, cy - 30 * u, 16 * u, teamColor, st.accent, st.domBase, u);
    } else if (age === 2) {
      // T2 BRONSTIJD: Terraced limestone ziggurat hall with columns, terracotta roof & bronze brazier
      const tier1 = makeRectPoly(46 * u, 42 * u);
      drawExtrudedPolygon(ctx, tier1, 5 * u, 22 * u, Math.PI / 4, stonePal, cx, cy, { topScale: 0.92 });
      overlayTexturedIsoBox(ctx, tier1, cx, cy, 5 * u, 22 * u, wallPattern, 0.55, Math.PI / 4);
      const tier2 = makeRectPoly(30 * u, 28 * u);
      drawExtrudedPolygon(ctx, tier2, 22 * u, 36 * u, Math.PI / 4, roofPal, cx, cy, { topScale: 0.8 });
      overlayTexturedIsoBox(ctx, tier2, cx, cy, 22 * u, 36 * u, roofPattern, 0.65, Math.PI / 4);
      // Bronze columns on front corners
      for (const [ox, oy] of [[-18, 16], [18, 16], [0, 22]]) {
        drawIsoCylinder(ctx, ox * u, oy * u, 3.2 * u, 5 * u, 22 * u, 0, metalPal, cx, cy);
      }
      // Central bronze brazier flame
      drawIsoCylinder(ctx, 0, 0, 7 * u, 36 * u, 42 * u, 0, metalPal, cx, cy, { topRadius: 9 * u });
      ctx.fillStyle = '#FB923C';
      ctx.beginPath();
      ctx.arc(cx, cy - 44 * u, 5 * u, 0, Math.PI * 2);
      ctx.fill();
      drawFlagBanner(ctx, cx - 16 * u, cy - 34 * u, 18 * u, teamColor, st.accent, st.domBase, u);
    } else if (age === 3) {
      // T3 MIDDELEEUWEN: Stone keep + half-timbered guild upper hall + steep pitched DNA roof + bell spire
      const keep = makeRectPoly(46 * u, 42 * u);
      drawExtrudedPolygon(ctx, keep, 5 * u, 24 * u, Math.PI / 4, stonePal, cx, cy);
      overlayTexturedIsoBox(ctx, keep, cx, cy, 5 * u, 24 * u, wallPattern, 0.52, Math.PI / 4);
      // Half-timbered guild hall overhanging slightly
      const hall = makeRectPoly(34 * u, 32 * u);
      drawExtrudedPolygon(ctx, hall, 24 * u, 39 * u, Math.PI / 4, makePalette('#D8CFC2'), cx, cy);
      // Steep roof spire
      drawIsoSpire(ctx, makeRegularPoly(4, 27 * u), 38 * u, 0, 0, 60 * u, Math.PI / 4, roofPal, cx, cy);
      overlayPatternPath(ctx, roofPattern, 0.72, () => {
        ctx.beginPath();
        ctx.moveTo(cx, cy - 60 * u);
        ctx.lineTo(cx + 26 * u, cy - 38 * u);
        ctx.lineTo(cx, cy - 23 * u);
        ctx.lineTo(cx - 26 * u, cy - 38 * u);
        ctx.closePath();
      });
      // Corner stone turrets
      for (const sx of [-24 * u, 24 * u]) {
        drawIsoCylinder(ctx, 0, 0, 7.5 * u, 4 * u, 30 * u, 0, stonePal, cx + sx, cy + 2 * u);
        drawIsoSpire(ctx, makeRegularPoly(6, 8.5 * u), 30 * u, 0, 0, 42 * u, 0, roofPal, cx + sx, cy + 2 * u);
      }
      drawFlagBanner(ctx, cx, cy - 58 * u, 16 * u, teamColor, st.accent, st.domBase, u);
    } else if (age === 4) {
      // T4 INDUSTRIEEL: Brick & cast-iron townhall/foundry + brass gear + smoking chimneys (or bio-boiler)
      const hall = makeRectPoly(48 * u, 42 * u);
      drawExtrudedPolygon(ctx, hall, 5 * u, 27 * u, Math.PI / 4, stonePal, cx, cy);
      overlayTexturedIsoBox(ctx, hall, cx, cy, 5 * u, 27 * u, wallPattern, 0.58, Math.PI / 4);
      const upper = makeRectPoly(32 * u, 28 * u);
      drawExtrudedPolygon(ctx, upper, 27 * u, 40 * u, Math.PI / 4, roofPal, cx, cy, { topScale: 0.88 });
      overlayTexturedIsoBox(ctx, upper, cx, cy, 27 * u, 40 * u, roofPattern, 0.68, Math.PI / 4);
      // Industrial smokestacks (or V bio-dome boiler / A copper tesla spire)
      for (const [sx, sy] of [[-18 * u, -10 * u], [18 * u, -10 * u]]) {
        drawIsoCylinder(ctx, 0, 0, 5.2 * u, 22 * u, 54 * u, 0, metalPal, cx + sx, cy + sy, { topRadius: 4 * u });
        ctx.fillStyle = withAlpha(st.domBase === 'A' ? st.glow : '#CBD5E1', 0.42);
        ctx.beginPath();
        ctx.arc(cx + sx + 2 * u, cy + sy - 58 * u, 5.5 * u, 0, Math.PI * 2);
        ctx.arc(cx + sx + 7 * u, cy + sy - 63 * u, 4.2 * u, 0, Math.PI * 2);
        ctx.fill();
      }
      // Brass clock / cogwheel emblem on front
      const gearPt = projectIso(0, 18 * u, 24 * u, 0, cx, cy);
      ctx.fillStyle = '#E5B869';
      ctx.strokeStyle = '#090D14';
      ctx.lineWidth = 1.4 * u;
      ctx.beginPath();
      ctx.arc(gearPt.x, gearPt.y, 6.2 * u, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      drawDnaSigil(ctx, st.domBase, gearPt.x, gearPt.y, 3.6 * u, '#0B0E14');
      drawFlagBanner(ctx, cx, cy - 40 * u, 16 * u, teamColor, st.accent, st.domBase, u);
    } else {
      // T5 MODERN / BIOGENETISCH: Composite glass arcology + DNA-specific core!
      const oct = makeRegularPoly(8, 32 * u);
      drawExtrudedPolygon(ctx, oct, 5 * u, 24 * u, Math.PI / 8, stonePal, cx, cy, { topScale: 0.9 });
      overlayTexturedIsoBox(ctx, oct, cx, cy, 5 * u, 24 * u, wallPattern, 0.62, Math.PI / 8);

      const corePoly = makeRegularPoly(6, 20 * u);
      drawExtrudedPolygon(ctx, corePoly, 24 * u, 44 * u, 0, roofPal, cx, cy, { topScale: 0.82 });
      overlayTexturedIsoBox(ctx, corePoly, cx, cy, 24 * u, 44 * u, roofPattern, 0.72, 0);

      if (st.domBase === 'V') {
        // Solarpunk glass biodome with living canopy
        ctx.save();
        const domeGrad = ctx.createRadialGradient(cx - 5 * u, cy - 48 * u, 2 * u, cx, cy - 44 * u, 19 * u);
        domeGrad.addColorStop(0, '#A7F3D0');
        domeGrad.addColorStop(0.55, '#10B981');
        domeGrad.addColorStop(1, '#065F46');
        ctx.fillStyle = domeGrad;
        ctx.strokeStyle = '#D1FAE5';
        ctx.lineWidth = 1.4 * u;
        ctx.beginPath();
        ctx.arc(cx, cy - 42 * u, 16 * u, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      } else {
        // Crystal ley-reactor / composite pinnacle + glowing energy rings
        drawIsoSpire(ctx, makeRegularPoly(6, 13 * u), 44 * u, 0, 0, 68 * u, 0, makePalette(st.accent, '#FFFFFF'), cx, cy);
        drawIsoRing(ctx, 0, 0, 21 * u, 46 * u, 0, st.glow, 2.2 * u, cx, cy);
        drawIsoRing(ctx, 0, 0, 14 * u, 56 * u, 0, '#FFFFFF', 1.4 * u, cx, cy);
      }
      // Illuminated architectural sky-strips
      drawIsoStrut(ctx, { x: -24 * u, y: 0, z: 6 * u }, { x: -12 * u, y: 0, z: 46 * u }, 2.4 * u, 0, st.glow, cx, cy);
      drawIsoStrut(ctx, { x: 24 * u, y: 0, z: 6 * u }, { x: 12 * u, y: 0, z: 46 * u }, 2.4 * u, 0, st.glow, cx, cy);
    }
    return;
  }

  // ---- HOUSE (Woonhuis / Wijk) ----
  if (buildingClass === 'house') {
    if (age === 1) {
      // Round thatch & hide hut
      drawIsoCylinder(ctx, 0, 0, 18 * u, 0, 14 * u, 0, woodPal, cx, cy, { topRadius: 17 * u });
      drawIsoSpire(ctx, makeRegularPoly(8, 21 * u), 13 * u, 0, 0, 33 * u, 0, roofPal, cx, cy);
      overlayPatternPath(ctx, roofPattern, 0.55, () => {
        ctx.beginPath();
        ctx.arc(cx, cy - 19 * u, 18 * u, 0, Math.PI * 2);
      });
    } else if (age === 2) {
      // Sandstone courtyard house with terracotta flat-trimmed roof
      const body = makeRectPoly(30 * u, 26 * u);
      drawExtrudedPolygon(ctx, body, 5 * u, 21 * u, Math.PI / 4, stonePal, cx, cy);
      overlayTexturedIsoBox(ctx, body, cx, cy, 5 * u, 21 * u, wallPattern, 0.52, Math.PI / 4);
      const roof = makeRectPoly(24 * u, 20 * u);
      drawExtrudedPolygon(ctx, roof, 21 * u, 27 * u, Math.PI / 4, roofPal, cx, cy, { topScale: 0.72 });
      overlayTexturedIsoBox(ctx, roof, cx, cy, 21 * u, 27 * u, roofPattern, 0.65, Math.PI / 4);
    } else if (age === 3) {
      // Medieval half-timbered cottage with pitched DNA roof
      const body = makeRectPoly(30 * u, 26 * u);
      drawExtrudedPolygon(ctx, body, 5 * u, 22 * u, Math.PI / 4, makePalette('#D6CEC0'), cx, cy);
      overlayTexturedIsoBox(ctx, body, cx, cy, 5 * u, 22 * u, wallPattern, 0.42, Math.PI / 4);
      drawIsoSpire(ctx, makeRegularPoly(4, 23 * u), 22 * u, 0, 0, 42 * u, Math.PI / 4, roofPal, cx, cy);
      overlayPatternPath(ctx, roofPattern, 0.7, () => {
        ctx.beginPath();
        ctx.moveTo(cx, cy - 42 * u);
        ctx.lineTo(cx + 22 * u, cy - 22 * u);
        ctx.lineTo(cx, cy - 10 * u);
        ctx.lineTo(cx - 22 * u, cy - 22 * u);
        ctx.closePath();
      });
    } else if (age === 4) {
      // Industrial brick townhouse with chimney
      const body = makeRectPoly(32 * u, 26 * u);
      drawExtrudedPolygon(ctx, body, 5 * u, 27 * u, Math.PI / 4, stonePal, cx, cy);
      overlayTexturedIsoBox(ctx, body, cx, cy, 5 * u, 27 * u, wallPattern, 0.56, Math.PI / 4);
      const cap = makeRectPoly(30 * u, 24 * u);
      drawExtrudedPolygon(ctx, cap, 27 * u, 33 * u, Math.PI / 4, roofPal, cx, cy, { topScale: 0.82 });
      drawIsoCylinder(ctx, 0, 0, 3 * u, 28 * u, 42 * u, 0, metalPal, cx + 10 * u, cy - 4 * u);
    } else {
      // Modern composite hab-pod with glowing solar/DNA roof
      const hex = makeRegularPoly(6, 22 * u);
      drawExtrudedPolygon(ctx, hex, 5 * u, 24 * u, 0, stonePal, cx, cy, { topScale: 0.9 });
      overlayTexturedIsoBox(ctx, hex, cx, cy, 5 * u, 24 * u, wallPattern, 0.6, 0);
      drawIsoCylinder(ctx, 0, 0, 14 * u, 24 * u, 31 * u, 0, roofPal, cx, cy, { topRadius: 10 * u });
      drawIsoRing(ctx, 0, 0, 15 * u, 25 * u, 0, st.glow, 1.8 * u, cx, cy);
    }
    return;
  }

  // ---- FARM (Boerderij) ----
  if (buildingClass === 'farm') {
    // Golden crop field pad
    const fieldPoly = makeRectPoly(44 * u, 38 * u);
    const cropPal = makePalette(age === 5 ? '#34D399' : '#B58932');
    drawExtrudedPolygon(ctx, fieldPoly, 2 * u, 6 * u, Math.PI / 4, cropPal, cx, cy, { outlineWidth: 1 });
    // Barn house
    const barn = makeRectPoly(24 * u, 20 * u);
    drawExtrudedPolygon(ctx, barn, 6 * u, 22 * u, Math.PI / 4, age >= 4 ? stonePal : woodPal, cx - 8 * u, cy - 4 * u);
    drawIsoSpire(ctx, makeRegularPoly(4, 18 * u), 22 * u, 0, 0, 36 * u, Math.PI / 4, roofPal, cx - 8 * u, cy - 4 * u);
    // Grain silo / hydroponic dome
    drawIsoCylinder(ctx, 0, 0, 8.5 * u, 6 * u, 28 * u, 0, age >= 4 ? metalPal : stonePal, cx + 15 * u, cy - 2 * u);
    drawIsoSpire(ctx, makeRegularPoly(6, 9.5 * u), 28 * u, 0, 0, 36 * u, 0, roofPal, cx + 15 * u, cy - 2 * u);
    if (age === 5) {
      drawIsoRing(ctx, 0, 0, 10 * u, 24 * u, 0, st.glow, 1.6 * u, cx + 15 * u, cy - 2 * u);
    }
    return;
  }

  // ---- LUMBER CAMP (Boswachterij) ----
  if (buildingClass === 'lumberCamp') {
    const shed = makeRectPoly(32 * u, 22 * u);
    drawExtrudedPolygon(ctx, shed, 3 * u, 19 * u, Math.PI / 4, woodPal, cx - 5 * u, cy - 3 * u);
    const roof = makeRectPoly(34 * u, 24 * u);
    drawExtrudedPolygon(ctx, roof, 19 * u, 27 * u, Math.PI / 4, roofPal, cx - 5 * u, cy - 3 * u, { topScale: 0.72 });
    overlayTexturedIsoBox(ctx, roof, cx - 5 * u, cy - 3 * u, 19 * u, 27 * u, roofPattern, 0.65, Math.PI / 4);
    // Stacked timber logs in front yard
    const logPal = makePalette('#8C5A32');
    for (let i = 0; i < 3; i++) {
      drawExtrudedPolygon(
        ctx,
        makeRectPoly(18 * u, 5 * u),
        4 * u + i * 3.2 * u,
        8 * u + i * 3.2 * u,
        Math.PI / 4,
        logPal,
        cx + 12 * u - i * 1.5 * u,
        cy + 10 * u
      );
    }
    return;
  }

  // ---- QUARRY & MINE (Steengroeve & Mijn) ----
  if (buildingClass === 'quarryMine') {
    const pit = makeRectPoly(36 * u, 30 * u);
    drawExtrudedPolygon(ctx, pit, 3 * u, 16 * u, Math.PI / 4, stonePal, cx, cy, { topScale: 0.85 });
    overlayTexturedIsoBox(ctx, pit, cx, cy, 3 * u, 16 * u, wallPattern, 0.6, Math.PI / 4);
    // Mine hoist headframe tower
    const frameColor = age >= 4 ? '#94A3B8' : '#8C6239';
    drawIsoStrut(ctx, { x: -11 * u, y: 0, z: 14 * u }, { x: 0, y: 0, z: 42 * u }, 2.6 * u, 0, frameColor, cx, cy - 2 * u);
    drawIsoStrut(ctx, { x: 11 * u, y: 0, z: 14 * u }, { x: 0, y: 0, z: 42 * u }, 2.6 * u, 0, shadeColor(frameColor, -18), cx, cy - 2 * u);
    // Hoist wheel
    ctx.save();
    ctx.strokeStyle = age >= 3 ? '#E5B869' : '#B88754';
    ctx.lineWidth = 2.2 * u;
    ctx.beginPath();
    ctx.arc(cx, cy - 39 * u, 6.2 * u, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    // Ore / stone block pile
    drawExtrudedPolygon(ctx, makeRectPoly(12 * u, 12 * u), 4 * u, 13 * u, Math.PI / 4, metalPal, cx + 14 * u, cy + 8 * u);
    return;
  }

  // ---- WORKSHOP (Werkplaats — Bouwmaterialen) ----
  if (buildingClass === 'workshop') {
    const hall = makeRectPoly(36 * u, 28 * u);
    drawExtrudedPolygon(ctx, hall, 4 * u, 23 * u, Math.PI / 4, age === 1 ? woodPal : stonePal, cx, cy);
    overlayTexturedIsoBox(ctx, hall, cx, cy, 4 * u, 23 * u, wallPattern, 0.55, Math.PI / 4);
    const roof = makeRectPoly(34 * u, 26 * u);
    drawExtrudedPolygon(ctx, roof, 23 * u, 33 * u, Math.PI / 4, roofPal, cx, cy, { topScale: 0.72 });
    overlayTexturedIsoBox(ctx, roof, cx, cy, 23 * u, 33 * u, roofPattern, 0.7, Math.PI / 4);
    // Side chimney & amber guild awning
    drawIsoCylinder(ctx, 0, 0, 4.2 * u, 24 * u, 41 * u, 0, metalPal, cx - 12 * u, cy - 6 * u);
    drawExtrudedPolygon(ctx, makeRectPoly(14 * u, 10 * u), 5 * u, 13 * u, Math.PI / 4, makePalette('#D97706'), cx + 14 * u, cy + 7 * u);
    return;
  }

  // ---- ARTISAN (Ambachtshuis — Welvaartsgoederen) ----
  if (buildingClass === 'artisan') {
    const body = makeRectPoly(34 * u, 28 * u);
    drawExtrudedPolygon(ctx, body, 5 * u, 24 * u, Math.PI / 4, makePalette('#DDD3C4'), cx, cy);
    overlayTexturedIsoBox(ctx, body, cx, cy, 5 * u, 24 * u, wallPattern, 0.45, Math.PI / 4);
    // Ornate domed atelier roof
    drawIsoCylinder(ctx, 0, 0, 15 * u, 24 * u, 34 * u, 0, roofPal, cx, cy, { topRadius: 11 * u });
    drawIsoSpire(ctx, makeRegularPoly(8, 12 * u), 34 * u, 0, 0, 46 * u, 0, makePalette(st.accent, '#FFFFFF'), cx, cy);
    drawIsoRing(ctx, 0, 0, 16 * u, 26 * u, 0, '#E5B869', 1.8 * u, cx, cy);
    return;
  }

  // ---- FOUNDRY (Smelterij & Fabriek — Legeringen) ----
  if (buildingClass === 'foundry') {
    const hall = makeRectPoly(46 * u, 36 * u);
    drawExtrudedPolygon(ctx, hall, 5 * u, 26 * u, Math.PI / 4, age >= 4 ? metalPal : stonePal, cx, cy);
    overlayTexturedIsoBox(ctx, hall, cx, cy, 5 * u, 26 * u, wallPattern, 0.62, Math.PI / 4);
    const upper = makeRectPoly(32 * u, 24 * u);
    drawExtrudedPolygon(ctx, upper, 26 * u, 36 * u, Math.PI / 4, roofPal, cx, cy, { topScale: 0.85 });
    // Twin blast furnace smokestacks
    for (const [sx, sy] of [[-14 * u, -8 * u], [12 * u, -10 * u]]) {
      drawIsoCylinder(ctx, 0, 0, 5.2 * u, 24 * u, 54 * u, 0, metalPal, cx + sx, cy + sy, { topRadius: 4 * u });
    }
    // Molten furnace glow portal
    const glowPt = projectIso(0, 18 * u, 12 * u, 0, cx, cy);
    ctx.save();
    ctx.fillStyle = age === 5 ? st.glow : '#F97316';
    ctx.beginPath();
    ctx.ellipse(glowPt.x, glowPt.y, 7.5 * u, 5 * u, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FEF08A';
    ctx.beginPath();
    ctx.ellipse(glowPt.x, glowPt.y, 3.6 * u, 2.4 * u, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // ---- MARKET (Marktplaats — Handel & Belasting-Aura) ----
  if (buildingClass === 'market') {
    // Open stone plaza
    const plaza = makeRectPoly(46 * u, 42 * u);
    drawExtrudedPolygon(ctx, plaza, 3 * u, 9 * u, Math.PI / 4, stonePal, cx, cy, { topScale: 0.96 });
    // 3 colorful market stalls around plaza
    const stallColors = ['#D97706', teamColor, '#0D9488'];
    const stallOffsets = [
      [-14 * u, -5 * u],
      [14 * u, -5 * u],
      [0, 12 * u],
    ];
    for (let i = 0; i < stallOffsets.length; i++) {
      const [ox, oy] = stallOffsets[i];
      const stallBase = makeRectPoly(14 * u, 11 * u);
      drawExtrudedPolygon(ctx, stallBase, 8 * u, 16 * u, Math.PI / 4, woodPal, cx + ox, cy + oy);
      drawExtrudedPolygon(
        ctx,
        makeRectPoly(16 * u, 13 * u),
        16 * u,
        22 * u,
        Math.PI / 4,
        makePalette(stallColors[i]),
        cx + ox,
        cy + oy,
        { topScale: 0.72 }
      );
    }
    // Central trade hall spire / pavilion
    drawIsoCylinder(ctx, 0, 0, 10 * u, 9 * u, 25 * u, 0, roofPal, cx, cy - 5 * u);
    drawIsoSpire(ctx, makeRegularPoly(6, 12 * u), 25 * u, 0, 0, 40 * u, 0, makePalette('#E5B869'), cx, cy - 5 * u);
    drawFlagBanner(ctx, cx, cy - 39 * u, 14 * u, teamColor, st.accent, st.domBase, u);
    return;
  }

  // ---- SCHOOL (School / Academie / Onderzoeksinstituut — Kennis) ----
  if (buildingClass === 'school') {
    const hall = makeRectPoly(38 * u, 30 * u);
    drawExtrudedPolygon(ctx, hall, 5 * u, 25 * u, Math.PI / 4, stonePal, cx, cy);
    overlayTexturedIsoBox(ctx, hall, cx, cy, 5 * u, 25 * u, wallPattern, 0.55, Math.PI / 4);
    // Classical / Modern knowledge dome + luminous ring
    const domePal = makePalette(age >= 4 ? '#0EA5E9' : st.roof, '#7DD3FC');
    drawIsoCylinder(ctx, 0, 0, 14 * u, 25 * u, 35 * u, 0, domePal, cx, cy, { topRadius: 10 * u });
    drawIsoSpire(ctx, makeRegularPoly(8, 11 * u), 35 * u, 0, 0, 48 * u, 0, makePalette('#38BDF8', '#FFFFFF'), cx, cy);
    drawIsoRing(ctx, 0, 0, 16 * u, 30 * u, 0, '#38BDF8', 1.8 * u, cx, cy);
    // Front columns
    for (const ox of [-10 * u, 0, 10 * u]) {
      drawIsoCylinder(ctx, ox, 15 * u, 2.4 * u, 5 * u, 24 * u, 0, makePalette('#E2E8F0'), cx, cy);
    }
    return;
  }

  // ---- BARRACKS (Kazerne / Werkplaats) ----
  if (buildingClass === 'barracks') {
    const body = makeRectPoly(42 * u, 32 * u);
    const wallH = age === 1 ? 18 * u : age === 2 ? 22 * u : age === 3 ? 25 * u : age === 4 ? 28 * u : 30 * u;
    drawExtrudedPolygon(ctx, body, age === 1 ? 0 : 5 * u, wallH, Math.PI / 4, age === 1 ? woodPal : stonePal, cx, cy);
    overlayTexturedIsoBox(ctx, body, cx, cy, age === 1 ? 0 : 5 * u, wallH, wallPattern, 0.58, Math.PI / 4);

    // Roof/Workshop top
    const roofPoly = makeRectPoly(38 * u, 28 * u);
    drawExtrudedPolygon(ctx, roofPoly, wallH, wallH + 12 * u, Math.PI / 4, roofPal, cx, cy, { topScale: 0.72 });
    overlayTexturedIsoBox(ctx, roofPoly, cx, cy, wallH, wallH + 12 * u, roofPattern, 0.72, Math.PI / 4);

    if (age === 4) {
      drawIsoCylinder(ctx, 0, 0, 4.2 * u, wallH + 4 * u, wallH + 25 * u, 0, metalPal, cx - 12 * u, cy - 6 * u);
    } else if (age === 5) {
      drawIsoRing(ctx, 0, 0, 17 * u, wallH + 13 * u, 0, st.glow, 2 * u, cx, cy);
    }
    drawFlagBanner(ctx, cx + 16 * u, cy - wallH + 2 * u, 18 * u, teamColor, st.accent, st.domBase, u);
    return;
  }

  // ---- TOWER (Wachttoren) ----
  if (buildingClass === 'tower') {
    const shaftH = age === 1 ? 34 * u : age === 2 ? 38 * u : age === 3 ? 44 * u : age === 4 ? 48 * u : 52 * u;
    const shaftPoly = age === 5 ? makeRegularPoly(6, 13 * u) : makeRectPoly(19 * u, 19 * u);
    drawExtrudedPolygon(ctx, shaftPoly, age === 1 ? 0 : 5 * u, shaftH, Math.PI / 4, age === 1 ? woodPal : stonePal, cx, cy, {
      topScale: 0.85,
    });
    overlayTexturedIsoBox(ctx, shaftPoly, cx, cy, age === 1 ? 0 : 5 * u, shaftH, wallPattern, 0.58, Math.PI / 4);

    const crown = makeRectPoly(23 * u, 23 * u);
    drawExtrudedPolygon(ctx, crown, shaftH - 2 * u, shaftH + 9 * u, Math.PI / 4, roofPal, cx, cy);
    overlayTexturedIsoBox(ctx, crown, cx, cy, shaftH - 2 * u, shaftH + 9 * u, roofPattern, 0.72, Math.PI / 4);

    if (age === 5) {
      drawIsoSpire(ctx, makeRegularPoly(6, 8 * u), shaftH + 9 * u, 0, 0, shaftH + 24 * u, 0, makePalette(st.accent, '#FFFFFF'), cx, cy);
      drawIsoRing(ctx, 0, 0, 13 * u, shaftH + 12 * u, 0, st.glow, 1.8 * u, cx, cy);
    } else {
      drawIsoSpire(ctx, makeRegularPoly(4, 13 * u), shaftH + 9 * u, 0, 0, shaftH + 21 * u, Math.PI / 4, teamPal, cx, cy);
    }
    return;
  }

  // ---- FORT (Fort Bastion) ----
  const fortBase = makeRectPoly(48 * u, 48 * u);
  const fortH = age === 1 ? 22 * u : age <= 3 ? 28 * u : 32 * u;
  drawExtrudedPolygon(ctx, fortBase, age === 1 ? 0 : 5 * u, fortH, Math.PI / 4, age === 1 ? woodPal : stonePal, cx, cy, {
    topScale: 0.9,
  });
  overlayTexturedIsoBox(ctx, fortBase, cx, cy, age === 1 ? 0 : 5 * u, fortH, wallPattern, 0.6, Math.PI / 4);

  // 4 Corner bastions
  for (const [bx, by] of [[-21, -8], [21, -8], [-21, 10], [21, 10]]) {
    drawIsoCylinder(ctx, 0, 0, 8.5 * u, 4 * u, fortH + 10 * u, 0, age >= 4 ? metalPal : stonePal, cx + bx * u, cy + by * u);
  }
  const citadel = makeRegularPoly(age === 5 ? 8 : 4, 18 * u);
  drawExtrudedPolygon(ctx, citadel, fortH, fortH + 16 * u, Math.PI / 4, roofPal, cx, cy, { topScale: 0.8 });
  overlayTexturedIsoBox(ctx, citadel, cx, cy, fortH, fortH + 16 * u, roofPattern, 0.72, Math.PI / 4);
  if (age === 5) {
    drawIsoRing(ctx, 0, 0, 20 * u, fortH + 18 * u, 0, st.glow, 2.2 * u, cx, cy);
  }
  drawFlagBanner(ctx, cx, cy - fortH - 15 * u, 18 * u, teamColor, st.accent, st.domBase, u);
}

// ---------------------------------------------------------------------------
// 5. SPRITE SHEET & FACTION PORTRAIT BAKERS (Backwards Compatible API)
// ---------------------------------------------------------------------------

export function bakeUnitSheet(
  profile: FactionProfile,
  teamColor: string,
  age: AgeTier = 1,
  cellSize = 96
): UnitSpriteSheet {
  const key = `${profile.dna}|${teamColor}|${age}|${cellSize}`;
  const cached = unitSheetCache.get(key);
  if (cached) return cached;

  const sheetWidth = cellSize * UNIT_SHEET_COLS;
  const sheetHeight = cellSize * UNIT_SHEET_ROWS;
  const sheets = {} as Record<UnitClass, SpriteSurface>;

  for (const uc of UNIT_CLASSES) {
    const { canvas, ctx } = createSurface(sheetWidth, sheetHeight);
    for (let dir = 0; dir < UNIT_SHEET_ROWS; dir++) {
      for (let frame = 0; frame < UNIT_SHEET_COLS; frame++) {
        const ox = frame * cellSize;
        const oy = dir * cellSize;
        ctx.save();
        ctx.beginPath();
        ctx.rect(ox, oy, cellSize, cellSize);
        ctx.clip();
        ctx.translate(ox, oy);
        drawUnit25D(
          ctx,
          cellSize,
          uc,
          profile,
          teamColor,
          age,
          dir as UnitDirection,
          frame as UnitAnimFrame
        );
        ctx.restore();
      }
    }
    sheets[uc] = canvas;
  }

  const atlas: UnitSpriteSheet = {
    dna: profile.dna,
    teamColor,
    age,
    cellSize,
    cols: UNIT_SHEET_COLS,
    rows: UNIT_SHEET_ROWS,
    sheets,
    units: sheets,
  };

  if (unitSheetCache.size > 32) {
    const firstKey = unitSheetCache.keys().next().value;
    if (firstKey) unitSheetCache.delete(firstKey);
  }
  unitSheetCache.set(key, atlas);
  return atlas;
}

export function bakeFactionSprites(
  profile: FactionProfile,
  teamColor: string,
  size = 112,
  age: AgeTier = 1
): BakedSpriteSet {
  const key = `${profile.dna}|${teamColor}|${size}|${age}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const units = {} as Record<UnitClass, SpriteSurface>;
  for (const uc of UNIT_CLASSES) {
    const { canvas, ctx } = createSurface(size, size);
    drawUnit25D(ctx, size, uc, profile, teamColor, age, PORTRAIT_DIR, 0);
    units[uc] = canvas;
  }

  const buildings = {} as Record<BuildingClass, SpriteSurface>;
  for (const bc of BUILDING_CLASSES) {
    const { canvas, ctx } = createSurface(size, size);
    drawBuilding25D(ctx, size, bc, profile, teamColor, age);
    buildings[bc] = canvas;
  }

  const baked: BakedSpriteSet = {
    dna: profile.dna,
    teamColor,
    size,
    age,
    units,
    buildings,
  };

  if (spriteCache.size > 48) {
    const firstKey = spriteCache.keys().next().value;
    if (firstKey) spriteCache.delete(firstKey);
  }
  spriteCache.set(key, baked);
  return baked;
}

export function blitSpriteToCanvas(source: SpriteSurface, target: HTMLCanvasElement): void {
  const ctx = target.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.drawImage(source as CanvasImageSource, 0, 0, target.width, target.height);
}
