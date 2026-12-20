import {
  AgeTier,
  BuildingClass,
  ChassisType,
  CoreBase,
  FactionProfile,
  MorphologySpec,
  UnitClass,
} from './genomeTypes';
import {
  Ctx2D,
  IsoPalette,
  OBLIQUE_Y_SCALE,
  Vec2,
  Vec3,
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
/** 0 = idle, 1 = walkA, 2 = walkB, 3 = attack swing/recoil */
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
  /** Convenience alias matching BakedSpriteSet.units */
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

const UNIT_CLASSES: readonly UnitClass[] = ['worker', 'vanguard', 'flanker', 'ranged', 'apex'];
const BUILDING_CLASSES: readonly BuildingClass[] = ['nexus', 'house', 'barracks', 'tower', 'fort'];

/**
 * Maps discrete direction index (0..7) to world yaw in radians.
 * dir = 5 -> 0 (East)
 * dir = 6 -> +PI/4 (South-East, classic front-right isometric)
 * dir = 7 -> +PI/2 (South)
 * dir = 0 -> +3PI/4 (South-West)
 * dir = 1 -> PI (West)
 * dir = 2 -> -3PI/4 (North-West)
 * dir = 3 -> -PI/2 (North)
 * dir = 4 -> -PI/4 (North-East)
 */
export function dirToYaw(dir: number): number {
  const norm = ((Math.round(dir) % 8) + 8) % 8;
  return ((norm - 5) * Math.PI) / 4;
}

/** Exact inverse of dirToYaw: maps facing angle (atan2(dy, dx)) to discrete 0..7 direction */
export function facingToDir(facing: number): UnitDirection {
  const step = Math.round(facing / (Math.PI / 4));
  return ((((step + 5) % 8) + 8) % 8) as UnitDirection;
}

/** Returns source rectangle in a UnitSpriteSheet for a given (dir, frame) */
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

function createSurface(
  width: number,
  height = width
): {
  canvas: SpriteSurface;
  ctx: Ctx2D;
} {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

interface MaterialBundle {
  hull: IsoPalette;
  sub: IsoPalette;
  accent: IsoPalette;
  team: IsoPalette;
  metal: IsoPalette;
  gold: IsoPalette;
  obsidian: IsoPalette;
  glow: string;
}

/** Builds Age-aware Relic Bronze & Biogenetic material palettes */
function buildMaterials(
  morph: MorphologySpec,
  teamColor: string,
  age: AgeTier
): MaterialBundle {
  // Age I feels raw/forged; Age IV feels masterwork gilded/luminous
  const primary =
    age === 1
      ? mixColors(morph.primaryColor, '#756352', 0.26)
      : age === 4
      ? shadeColor(morph.primaryColor, 1.08)
      : morph.primaryColor;

  const secondary =
    age === 1
      ? mixColors(morph.secondaryColor, '#3E3834', 0.25)
      : morph.secondaryColor;

  const accent =
    age === 1
      ? mixColors(morph.accentColor, '#9A856C', 0.25)
      : age === 4
      ? mixColors(morph.accentColor, '#F8E3A3', 0.24)
      : morph.accentColor;

  return {
    hull: {
      base: primary,
      top: shadeColor(primary, age >= 3 ? 1.24 : 1.16),
      rim: age >= 4 ? '#FFF6D6' : accent,
      outline: '#0B0F17',
    },
    sub: {
      base: secondary,
      top: shadeColor(secondary, 1.15),
      rim: shadeColor(secondary, 1.45),
      outline: '#090C12',
    },
    accent: {
      base: accent,
      top: shadeColor(accent, 1.22),
      rim: '#FFF8E1',
      outline: '#0B0F17',
    },
    team: {
      base: teamColor,
      top: shadeColor(teamColor, 1.24),
      rim: '#FFFFFF',
      outline: '#0A0E16',
    },
    metal: {
      base: age === 1 ? '#575E6B' : '#3C4657',
      top: age === 1 ? '#7B8494' : '#65748A',
      rim: '#DCE6F5',
      outline: '#090D14',
    },
    gold: {
      base: '#D4A13B',
      top: '#F5CD67',
      rim: '#FFF7D6',
      outline: '#2B1F0B',
    },
    obsidian: {
      base: '#231D33',
      top: '#3D3259',
      rim: morph.glowColor,
      outline: '#07060C',
    },
    glow: morph.glowColor,
  };
}

/** Resolves Pos2 awakened genes active in Age III (50%) and Age IV (100%) */
function getAwakenedPos2Bases(profile: FactionProfile, age: AgeTier): CoreBase[] {
  if (age < 3) return [];
  const raw = profile.ages?.[age]?.awakenedLatentBases ?? [];
  const unique: CoreBase[] = [];
  for (const b of raw) {
    if (!unique.includes(b)) unique.push(b);
  }
  if (unique.length === 0) {
    unique.push(profile.secondaryBase);
    if (profile.dominantBase !== profile.secondaryBase) {
      unique.push(profile.dominantBase);
    }
  }
  return age === 3 ? unique.slice(0, 1) : unique.slice(0, 2);
}

/** Generates a DNA-driven 2D polygon footprint in local space (forward = +X) */
function makeDnaFootprint(
  radius: number,
  sides: number,
  morph: MorphologySpec,
  stretchX = 1,
  stretchY = 1
): Vec2[] {
  const isSymmetric = morph.symmetryScore >= 0.48;
  const jagged = morph.jaggedness;
  const ptsCount = isSymmetric ? sides : Math.max(6, sides + 2);
  const pts: Vec2[] = [];

  for (let i = 0; i < ptsCount; i++) {
    const a = (i / ptsCount) * Math.PI * 2;
    let r = radius;
    if (!isSymmetric) {
      const spike = i % 2 === 0 ? 1 + jagged * 0.24 : 1 - jagged * 0.14;
      const asym = 1 + Math.sin(i * 2.4 + morph.armorBulk * 4.5) * (1 - morph.symmetryScore) * 0.14;
      r = radius * spike * asym;
    } else if (morph.organicCurve > 0.55) {
      // Sleek organic teardrop / carapace contour
      r = radius * (0.94 + Math.cos(a) * 0.1 + Math.cos(a * 2) * 0.08);
    } else if (morph.armorBulk > 0.58) {
      // Broad armored bevel
      r = radius * (0.98 + Math.abs(Math.sin(a)) * 0.08);
    }
    pts.push({
      x: Math.cos(a) * r * stretchX,
      y: Math.sin(a) * r * stretchY,
    });
  }
  return pts;
}

/** Subtle grounded team-allegiance marker ring (replaces flat neon circles) */
function drawUnitGroundMarker(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  radius: number,
  yaw: number,
  teamColor: string
): void {
  const rx = radius;
  const ry = radius * OBLIQUE_Y_SCALE;

  ctx.save();
  // Thin architectural brass-tinted team ring on ground plane z=0
  ctx.strokeStyle = withAlpha(teamColor, 0.72);
  ctx.lineWidth = 1.65;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle facing chevron pip on the ground ring
  const tip = projectIso(radius + 3.2, 0, 0, yaw, cx, cy);
  const left = projectIso(radius - 1.2, -2.8, 0, yaw, cx, cy);
  const right = projectIso(radius - 1.2, 2.8, 0, yaw, cx, cy);
  ctx.fillStyle = withAlpha(teamColor, 0.9);
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.lineTo(left.x, left.y);
  ctx.lineTo(right.x, right.y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Draws animated chassis parts filtered by depth layer ('back' = behind hull, 'front' = in front) */
function drawUnitChassisLayer(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  scale: number,
  chassis: ChassisType,
  yaw: number,
  frame: UnitAnimFrame,
  mat: MaterialBundle,
  age: AgeTier,
  layer: 'back' | 'front'
): void {
  const s = scale;
  const depthPass = (ry: number) => (layer === 'back' ? ry < 0 : ry >= 0);

  if (chassis === 'bipedal') {
    // Articulated left (-1) and right (+1) strider legs with stride A / stride B / attack lunge
    const legs: Array<{ side: -1 | 1; stride: number; lift: number }> = [
      {
        side: -1,
        stride: frame === 1 ? 5.2 * s : frame === 2 ? -4.6 * s : frame === 3 ? 3.4 * s : 0.6 * s,
        lift: frame === 1 ? 2.4 * s : 0,
      },
      {
        side: 1,
        stride: frame === 1 ? -4.6 * s : frame === 2 ? 5.2 * s : frame === 3 ? -3.6 * s : -0.6 * s,
        lift: frame === 2 ? 2.4 * s : 0,
      },
    ];

    for (const leg of legs) {
      const hipPos = projectIso(0, leg.side * 6.5 * s, 0, yaw, cx, cy);
      if (!depthPass(hipPos.ry)) continue;

      const hip: Vec3 = { x: -1 * s, y: leg.side * 6.4 * s, z: 7.2 * s };
      const knee: Vec3 = {
        x: leg.stride * 0.55 + 1.4 * s,
        y: leg.side * 8.2 * s,
        z: 4.2 * s + leg.lift * 0.7,
      };
      const foot: Vec3 = {
        x: leg.stride,
        y: leg.side * 7.6 * s,
        z: 0.9 * s + leg.lift,
      };

      // Foot armor pad
      const footPoly = makeRectPoly(6.4 * s, 4.0 * s, foot.x + 1 * s, foot.y, 1.0 * s);
      drawExtrudedPolygon(
        ctx,
        footPoly,
        Math.max(0, foot.z - 0.9 * s),
        foot.z + 1.4 * s,
        yaw,
        age >= 2 ? mat.sub : mat.metal,
        cx,
        cy,
        { outlineWidth: 0.8 }
      );

      // Shin & Thigh struts
      drawIsoStrut(ctx, foot, knee, 2.7 * s, yaw, mat.sub.base, cx, cy, mat.accent.base);
      drawIsoStrut(ctx, knee, hip, 3.1 * s, yaw, mat.hull.base, cx, cy, mat.accent.base);
    }
  } else if (chassis === 'insectoid') {
    // 6 articulated spider/mantis legs with alternating tripod gait
    const anchors: Array<{ side: -1 | 1; idx: 0 | 1 | 2; baseX: number; spreadX: number; spreadY: number }> = [
      { side: -1, idx: 0, baseX: 5.5, spreadX: 11.5, spreadY: -12.5 },
      { side: -1, idx: 1, baseX: 0.0, spreadX: 0.5, spreadY: -15.5 },
      { side: -1, idx: 2, baseX: -5.5, spreadX: -11.5, spreadY: -12.5 },
      { side: 1, idx: 0, baseX: 5.5, spreadX: 11.5, spreadY: 12.5 },
      { side: 1, idx: 1, baseX: 0.0, spreadX: 0.5, spreadY: 15.5 },
      { side: 1, idx: 2, baseX: -5.5, spreadX: -11.5, spreadY: 12.5 },
    ];

    for (const a of anchors) {
      const midWorld = projectIso(a.spreadX * 0.6 * s, a.spreadY * 0.6 * s, 0, yaw, cx, cy);
      if (!depthPass(midWorld.ry)) continue;

      // Tripod A = (L0, R1, L2), Tripod B = (R0, L1, R2)
      const isTripodA = (a.side === -1 && a.idx !== 1) || (a.side === 1 && a.idx === 1);
      let swing = 0;
      let lift = 0;
      let rearUp = 0;

      if (frame === 1) {
        swing = isTripodA ? 3.8 * s : -3.2 * s;
        lift = isTripodA ? 3.2 * s : 0;
      } else if (frame === 2) {
        swing = isTripodA ? -3.2 * s : 3.8 * s;
        lift = isTripodA ? 0 : 3.2 * s;
      } else if (frame === 3 && a.idx === 0) {
        // Front mantis legs rear up aggressively on attack!
        swing = 4.6 * s;
        lift = 5.4 * s;
        rearUp = 3.2 * s;
      }

      const coxa: Vec3 = { x: a.baseX * s, y: a.side * 5.2 * s, z: 5.8 * s };
      const knee: Vec3 = {
        x: (a.baseX + (a.spreadX - a.baseX) * 0.58) * s + swing * 0.6,
        y: a.spreadY * 0.68 * s,
        z: 9.2 * s + lift * 0.75 + rearUp,
      };
      const tip: Vec3 = {
        x: a.spreadX * s + swing,
        y: a.spreadY * s,
        z: 0.5 * s + lift,
      };

      drawIsoStrut(ctx, coxa, knee, 2.2 * s, yaw, mat.sub.base, cx, cy, mat.accent.base);
      drawIsoStrut(ctx, knee, tip, 1.7 * s, yaw, mat.accent.base, cx, cy);
    }
  } else if (chassis === 'tracked') {
    // Heavy twin 2.5D extruded armored track sponsons with animated grouser treads
    const treadPhase = frame === 1 ? 0.34 : frame === 2 ? 0.68 : frame === 3 ? -0.22 : 0;
    const recoilShift = frame === 3 ? -1.4 * s : 0;

    for (const side of [-1, 1] as const) {
      const trackCenter = projectIso(0, side * 10.2 * s, 0, yaw, cx, cy);
      if (!depthPass(trackCenter.ry)) continue;

      const trackPoly = makeRectPoly(22.5 * s, 5.8 * s, recoilShift, side * 10.2 * s, 1.8 * s);
      drawExtrudedPolygon(ctx, trackPoly, 0, 5.4 * s, yaw, mat.metal, cx, cy, {
        outlineWidth: 0.9,
      });

      // Armored mudguard skirt on top of track (Age II+ gets team stripe)
      const skirtPoly = makeRectPoly(19.5 * s, 4.4 * s, recoilShift, side * 10.0 * s, 1.0 * s);
      drawExtrudedPolygon(
        ctx,
        skirtPoly,
        5.2 * s,
        6.8 * s,
        yaw,
        age >= 2 ? mat.sub : mat.metal,
        cx,
        cy,
        { outlineWidth: 0.75 }
      );

      // Animated tread cleats moving along the track top & outer flank
      ctx.save();
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = Math.max(1.1, 1.4 * s);
      const count = 5;
      for (let i = 0; i < count; i++) {
        const u = ((i / count + treadPhase) % 1 + 1) % 1;
        const tx = (-9.0 + u * 18.0) * s + recoilShift;
        const pA = projectIso(tx, side * 7.8 * s, 5.45 * s, yaw, cx, cy);
        const pB = projectIso(tx, side * 12.6 * s, 5.45 * s, yaw, cx, cy);
        ctx.beginPath();
        ctx.moveTo(pA.x, pA.y);
        ctx.lineTo(pB.x, pB.y);
        ctx.stroke();
      }

      // Rear exhaust stack glow on walk/attack frames
      if (frame !== 0) {
        const exh = projectIso(-11.5 * s + recoilShift, side * 8.4 * s, 6.2 * s, yaw, cx, cy);
        const puffR = (frame === 3 ? 3.8 : 2.5) * s;
        const puffGrad = ctx.createRadialGradient(exh.x, exh.y, 0.3, exh.x, exh.y, puffR);
        puffGrad.addColorStop(0, frame === 3 ? 'rgba(251, 191, 36, 0.85)' : 'rgba(148, 163, 184, 0.65)');
        puffGrad.addColorStop(1, 'rgba(148, 163, 184, 0)');
        ctx.fillStyle = puffGrad;
        ctx.beginPath();
        ctx.arc(exh.x, exh.y, puffR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  } else if (chassis === 'hover' && layer === 'back') {
    // Anti-grav ground glow cushion + animated pulsing levitation ring on z = 0.6..2.2
    const pulse = frame === 1 ? 1.12 : frame === 2 ? 0.88 : frame === 3 ? 1.2 : 1.0;
    const hoverZ = (frame === 1 ? 7.2 : frame === 2 ? 4.4 : frame === 3 ? 6.4 : 5.6) * s;

    const pGround = projectIso(0, 0, 0.4, yaw, cx, cy);
    const glowR = 17.5 * s * pulse;
    ctx.save();
    const grad = ctx.createRadialGradient(pGround.x, pGround.y, 1.5, pGround.x, pGround.y, glowR);
    grad.addColorStop(0, withAlpha(mat.glow, 0.62));
    grad.addColorStop(0.55, withAlpha(mat.glow, 0.22));
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(pGround.x, pGround.y, glowR, glowR * OBLIQUE_Y_SCALE, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Lower animated thruster ring
    drawIsoRing(
      ctx,
      0,
      0,
      13.2 * s * pulse,
      1.6 * s,
      yaw,
      mat.glow,
      1.35 * s,
      cx,
      cy,
      0.35,
      frame === 2
    );

    // Underslung levitation ring housing
    drawIsoCylinder(ctx, 0, 0, 10.5 * s, hoverZ - 2.4 * s, hoverZ, yaw, mat.sub, cx, cy, {
      topRadius: 11.4 * s,
      outlineWidth: 0.8,
      drawTop: false,
    });
  }
}

/** Draws Age III (50%) & Age IV (100%) physical 2.5D Pos2 gene mutations on units */
function drawUnitPos2Mutations(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  scale: number,
  hullR: number,
  zMid: number,
  zTop: number,
  yaw: number,
  age: AgeTier,
  bases: readonly CoreBase[],
  mat: MaterialBundle
): void {
  if (age < 3 || bases.length === 0) return;
  const s = scale;
  const isApex = age === 4;
  const amp = isApex ? 1.24 : 0.92;

  for (const base of bases) {
    if (base === 'F') {
      // Riveted heavy bastion shoulder blocks & sloped glacis armor
      for (const side of [-1, 1] as const) {
        const block = makeRectPoly(10.5 * s * amp, 4.6 * s, -1.0 * s, side * (hullR * 0.96), 1.2 * s);
        drawExtrudedPolygon(ctx, block, zMid - 1.5 * s, zTop + 2.8 * s * amp, yaw, mat.metal, cx, cy, {
          topScale: 0.84,
          outlineWidth: 0.85,
        });
        // Rivet highlights
        const r1 = projectIso(1.5 * s, side * (hullR * 0.96), zTop + 2.9 * s * amp, yaw, cx, cy);
        const r2 = projectIso(-3.2 * s, side * (hullR * 0.96), zTop + 2.9 * s * amp, yaw, cx, cy);
        ctx.fillStyle = '#E2E8F0';
        ctx.beginPath();
        ctx.arc(r1.x, r1.y, 1.0 * s, 0, Math.PI * 2);
        ctx.arc(r2.x, r2.y, 1.0 * s, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (base === 'V') {
      // Bioluminescent dorsal rib-arches & glowing spore nodules
      const ribCount = isApex ? 3 : 2;
      for (let i = 0; i < ribCount; i++) {
        const rx = (-5.5 + i * 5.0) * s;
        const pL: Vec3 = { x: rx, y: -hullR * 0.72, z: zTop - 1.0 * s };
        const pTop: Vec3 = { x: rx, y: 0, z: zTop + 4.4 * s * amp };
        const pR: Vec3 = { x: rx, y: hullR * 0.72, z: zTop - 1.0 * s };
        drawIsoStrut(ctx, pL, pTop, 1.8 * s, yaw, '#34D399', cx, cy, '#D1FAE5');
        drawIsoStrut(ctx, pR, pTop, 1.8 * s, yaw, '#10B981', cx, cy, '#A7F3D0');

        const spore = projectIso(rx, 0, zTop + 4.8 * s * amp, yaw, cx, cy);
        ctx.fillStyle = withAlpha('#6EE7B7', 0.95);
        ctx.beginPath();
        ctx.arc(spore.x, spore.y, (isApex ? 2.4 : 1.9) * s, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (base === 'A') {
      // Floating luminous Aether energy halo above unit
      const haloZ = zTop + (isApex ? 8.2 : 6.0) * s;
      drawIsoRing(
        ctx,
        -1 * s,
        0,
        (hullR * 0.85) * (isApex ? 1.1 : 0.95),
        haloZ,
        yaw,
        mat.glow,
        (isApex ? 2.1 : 1.5) * s,
        cx,
        cy,
        isApex ? 0.55 : 0.35
      );
      if (isApex) {
        drawIsoRing(ctx, -1 * s, 0, hullR * 0.48, haloZ + 2.8 * s, yaw, '#FFFFFF', 1.1 * s, cx, cy, 0.45);
      }
    } else if (base === 'K') {
      // Swept-back arrow/chevron aerodynamic wings
      for (const side of [-1, 1] as const) {
        const wingPoly: Vec2[] = [
          { x: 4.5 * s, y: side * (hullR * 0.65) },
          { x: -11.5 * s * amp, y: side * (hullR * 1.48 * amp) },
          { x: -14.5 * s * amp, y: side * (hullR * 1.25 * amp) },
          { x: -4.5 * s, y: side * (hullR * 0.55) },
        ];
        drawExtrudedPolygon(ctx, wingPoly, zMid + 1.5 * s, zTop + 0.8 * s, yaw, mat.accent, cx, cy, {
          outlineWidth: 0.8,
        });
      }
    } else if (base === 'S') {
      // Gilded symmetrical golden spire crests
      for (const side of [-1, 1] as const) {
        const spireBase = makeRegularPoly(3.0 * s * amp, 4, -2.5 * s, side * (hullR * 0.62));
        drawIsoSpire(
          ctx,
          spireBase,
          zTop - 0.5 * s,
          -2.5 * s,
          side * (hullR * 0.62),
          zTop + 9.2 * s * amp,
          yaw,
          mat.gold,
          cx,
          cy
        );
      }
    } else if (base === 'X') {
      // Asymmetric jagged obsidian dorsal spikes erupting at wild angles
      const spikes = isApex
        ? [
            { x: -4 * s, y: -hullR * 0.55, ax: -8 * s, ay: -hullR * 1.15, h: 11.5 * s },
            { x: -1 * s, y: hullR * 0.45, ax: -4 * s, ay: hullR * 1.05, h: 9.5 * s },
            { x: -6 * s, y: 1.5 * s, ax: -11 * s, ay: 3.5 * s, h: 13.0 * s },
          ]
        : [
            { x: -3.5 * s, y: -hullR * 0.5, ax: -7.5 * s, ay: -hullR * 1.05, h: 9.5 * s },
            { x: -2.0 * s, y: hullR * 0.48, ax: -5.5 * s, ay: hullR * 0.95, h: 8.0 * s },
          ];
      for (const sp of spikes) {
        const poly = makeRegularPoly(2.7 * s, 3, sp.x, sp.y);
        drawIsoSpire(ctx, poly, zTop - 1.2 * s, sp.ax, sp.ay, zTop + sp.h, yaw, mat.obsidian, cx, cy);
      }
    } else if (base === 'O') {
      // Twin pressurized harvest cylinders / dorsal brass canisters
      for (const side of [-1, 1] as const) {
        drawIsoCylinder(
          ctx,
          -5.5 * s,
          side * (hullR * 0.58),
          3.1 * s * amp,
          zMid + 1.0 * s,
          zTop + 5.8 * s * amp,
          yaw,
          mat.gold,
          cx,
          cy,
          { outlineWidth: 0.8 }
        );
        // Glowing resource gauge ring around canister
        drawIsoRing(
          ctx,
          -5.5 * s,
          side * (hullR * 0.58),
          3.2 * s * amp,
          zTop + 2.8 * s * amp,
          yaw,
          '#34D399',
          1.2 * s,
          cx,
          cy,
          0.35
        );
      }
    } else if (base === 'N') {
      // Dark angular stealth cowl & glowing triple optical sensor array
      const cowlPoly: Vec2[] = [
        { x: 6.0 * s, y: 0 },
        { x: -6.5 * s, y: -hullR * 0.85 },
        { x: -11.0 * s * amp, y: 0 },
        { x: -6.5 * s, y: hullR * 0.85 },
      ];
      drawExtrudedPolygon(ctx, cowlPoly, zTop - 0.5 * s, zTop + 3.4 * s * amp, yaw, mat.obsidian, cx, cy, {
        topScale: 0.72,
        outlineWidth: 0.85,
      });
      // Triple optical sensor pips facing forward
      for (const oy of [-2.8, 0, 2.8]) {
        const opt = projectIso(5.2 * s, oy * s, zTop + 1.8 * s, yaw, cx, cy);
        ctx.fillStyle = '#38BDF8';
        ctx.beginPath();
        ctx.arc(opt.x, opt.y, (isApex ? 1.5 : 1.15) * s, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

/** Draws Age IV radiant energy veins & Apex crown crest atop the hull */
function drawUnitAgeIVCrown(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  scale: number,
  hullR: number,
  zTop: number,
  yaw: number,
  mat: MaterialBundle
): void {
  const s = scale;
  // Glowing energy conduits radiating from dorsal core
  const center = projectIso(-0.5 * s, 0, zTop + 0.6 * s, yaw, cx, cy);
  ctx.save();
  ctx.strokeStyle = withAlpha(mat.glow, 0.9);
  ctx.lineWidth = 1.45 * s;
  for (const ang of [-2.3, -0.8, 0.8, 2.3]) {
    const end = projectIso(Math.cos(ang) * hullR * 0.82, Math.sin(ang) * hullR * 0.76, zTop + 0.4 * s, yaw, cx, cy);
    ctx.beginPath();
    ctx.moveTo(center.x, center.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
  }
  ctx.restore();

  // Elevated gilded Apex Crown prism
  const crownBase = makeRegularPoly(4.2 * s, 6, -1.0 * s, 0);
  drawIsoSpire(ctx, crownBase, zTop, -1.0 * s, 0, zTop + 6.4 * s, yaw, mat.gold, cx, cy, 0.8);
}

/** Draws Age II+ team-color shoulder pauldrons / twin war pennants */
function drawUnitAgeIIHeraldry(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  scale: number,
  hullR: number,
  zMid: number,
  zTop: number,
  yaw: number,
  age: AgeTier,
  mat: MaterialBundle
): void {
  if (age < 2) return;
  const s = scale;

  // Twin team-colored armored shoulder pauldrons
  for (const side of [-1, 1] as const) {
    const pauldron = makeRectPoly(7.2 * s, 3.8 * s, 1.0 * s, side * (hullR * 0.82), 1.0 * s);
    drawExtrudedPolygon(ctx, pauldron, zMid + 0.4 * s, zTop + 1.2 * s, yaw, mat.team, cx, cy, {
      topScale: 0.8,
      outlineWidth: 0.8,
    });
  }

  // Rear dorsal team pennant mast on Age II+
  const mastBase: Vec3 = { x: -hullR * 0.75, y: -hullR * 0.35, z: zTop - 1.0 * s };
  const mastTop: Vec3 = { x: -hullR * 0.75, y: -hullR * 0.35, z: zTop + (age >= 3 ? 10.5 : 8.2) * s };
  drawIsoStrut(ctx, mastBase, mastTop, 1.25 * s, yaw, mat.metal.base, cx, cy);

  const pTop = projectIso(mastTop.x, mastTop.y, mastTop.z, yaw, cx, cy);
  const pMid = projectIso(mastTop.x, mastTop.y, mastTop.z - 4.4 * s, yaw, cx, cy);
  const pTail = projectIso(mastTop.x - 6.2 * s, mastTop.y - 1.2 * s, mastTop.z - 2.2 * s, yaw, cx, cy);
  ctx.save();
  ctx.fillStyle = mat.team.base;
  ctx.strokeStyle = '#0B0F17';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(pTop.x, pTop.y);
  ctx.lineTo(pTail.x, pTail.y);
  ctx.lineTo(pMid.x, pMid.y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** Draws class-specific 2.5D weapons & interactive attack swing/recoil in frame 3 */
function drawUnitWeapons(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  scale: number,
  unitClass: UnitClass,
  hullR: number,
  zMid: number,
  zTop: number,
  yaw: number,
  frame: UnitAnimFrame,
  age: AgeTier,
  mat: MaterialBundle
): void {
  const s = scale;
  const isAtk = frame === 3;
  const ageWeaponScale = age === 1 ? 0.92 : age === 2 ? 1.04 : age === 3 ? 1.12 : 1.2;

  if (unitClass === 'worker') {
    // Rear 2.5D mineral hopper box with crystal ore chunks
    const hopper = makeRectPoly(7.2 * s, 9.2 * s, -hullR * 0.78, 0, 1.0 * s);
    drawExtrudedPolygon(ctx, hopper, zMid, zTop + 2.4 * s, yaw, mat.sub, cx, cy, { outlineWidth: 0.85 });

    // Glowing mined crystal chunk inside hopper
    const chunkPoly = makeRegularPoly(2.6 * s, 5, -hullR * 0.78, 0);
    drawIsoSpire(ctx, chunkPoly, zTop + 2.0 * s, -hullR * 0.78, 0, zTop + 5.8 * s, yaw, { base: '#10B981', rim: '#D1FAE5' }, cx, cy, 0.65);

    // Front twin articulated mining prongs
    const thrust = isAtk ? 4.4 * s : 0;
    const zArm = zMid + 2.6 * s;
    for (const side of [-1, 1] as const) {
      drawIsoStrut(
        ctx,
        { x: hullR * 0.55, y: side * 4.8 * s, z: zArm },
        { x: hullR * 1.38 + thrust, y: side * (isAtk ? 2.2 : 3.4) * s, z: zArm - 0.8 * s },
        2.0 * s,
        yaw,
        mat.accent.base,
        cx,
        cy
      );
    }

    // Cutting beam spark at tip
    const tip = projectIso(hullR * 1.48 + thrust, 0, zArm - 0.6 * s, yaw, cx, cy);
    ctx.save();
    ctx.fillStyle = isAtk ? '#6EE7B7' : '#34D399';
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, (isAtk ? 4.4 : 2.5) * s, 0, Math.PI * 2);
    ctx.fill();
    if (isAtk) {
      ctx.strokeStyle = '#ECFDF5';
      ctx.lineWidth = 1.4 * s;
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 6.2 * s, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  } else if (unitClass === 'vanguard') {
    // Heavy 2.5D extruded tower shield on left-front prow + heavy melee pike/glaive on right
    const shieldShift = isAtk ? 2.5 * s : 0;
    const shieldPoly: Vec2[] = [
      { x: hullR * 0.82 + shieldShift, y: -9.5 * s * ageWeaponScale },
      { x: hullR * 1.24 + shieldShift, y: -4.2 * s * ageWeaponScale },
      { x: hullR * 1.24 + shieldShift, y: 4.2 * s * ageWeaponScale },
      { x: hullR * 0.82 + shieldShift, y: 9.5 * s * ageWeaponScale },
      { x: hullR * 0.56 + shieldShift, y: 6.2 * s * ageWeaponScale },
      { x: hullR * 0.56 + shieldShift, y: -6.2 * s * ageWeaponScale },
    ];
    drawExtrudedPolygon(
      ctx,
      shieldPoly,
      zMid - 2.6 * s,
      zTop + 2.8 * s * ageWeaponScale,
      yaw,
      age >= 2 ? mat.team : mat.accent,
      cx,
      cy,
      { outlineWidth: 0.95 }
    );

    // Metallic rim bar on shield face
    drawIsoStrut(
      ctx,
      { x: hullR * 1.18 + shieldShift, y: -5.2 * s, z: zTop + 2.2 * s },
      { x: hullR * 1.18 + shieldShift, y: 5.2 * s, z: zTop + 2.2 * s },
      1.6 * s,
      yaw,
      mat.gold.base,
      cx,
      cy
    );

    // Right-flank heavy shock pike (thrusts forward in attack frame 3)
    const thrust = isAtk ? 7.4 * s : 0;
    const shaftY = -hullR * 0.88;
    const pikeZ = zMid + 3.8 * s;
    drawIsoStrut(
      ctx,
      { x: -4.0 * s + thrust * 0.5, y: shaftY, z: pikeZ },
      { x: (hullR + 11.5 * ageWeaponScale) + thrust, y: shaftY * 0.72, z: pikeZ + 1.2 * s },
      2.3 * s,
      yaw,
      '#E2E8F0',
      cx,
      cy,
      '#FFFFFF'
    );

    // Pike glowing spearhead / attack slash arc
    const tip = projectIso((hullR + 13.5 * ageWeaponScale) + thrust, shaftY * 0.68, pikeZ + 1.4 * s, yaw, cx, cy);
    ctx.save();
    ctx.fillStyle = isAtk ? '#FFFFFF' : mat.glow;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, (isAtk ? 3.8 : 2.1) * s, 0, Math.PI * 2);
    ctx.fill();
    if (isAtk) {
      ctx.strokeStyle = withAlpha(mat.glow, 0.88);
      ctx.lineWidth = 2.4 * s;
      ctx.beginPath();
      ctx.arc(tip.x - 2, tip.y, 7.5 * s, -0.9, 0.9);
      ctx.stroke();
    }
    ctx.restore();
  } else if (unitClass === 'flanker') {
    // Twin forward-swept 3D kinetic blades / mantis scythes + rear plasma thruster
    const lunge = isAtk ? 5.8 * s : 0;
    for (const side of [-1, 1] as const) {
      const bladePoly: Vec2[] = [
        { x: 1.0 * s, y: side * (hullR * 0.62) },
        { x: (hullR + 11.5 * ageWeaponScale) + lunge, y: side * (isAtk ? 4.8 : 9.4) * s },
        { x: (hullR + 3.0) + lunge * 0.5, y: side * (hullR * 0.28) },
      ];
      drawExtrudedPolygon(ctx, bladePoly, zMid + 1.4 * s, zMid + 3.4 * s, yaw, mat.accent, cx, cy, {
        outlineWidth: 0.8,
      });

      if (isAtk) {
        const bTip = projectIso((hullR + 12.2 * ageWeaponScale) + lunge, side * 4.8 * s, zMid + 2.8 * s, yaw, cx, cy);
        ctx.save();
        ctx.strokeStyle = withAlpha(mat.glow, 0.9);
        ctx.lineWidth = 2.0 * s;
        ctx.beginPath();
        ctx.moveTo(bTip.x, bTip.y);
        ctx.lineTo(bTip.x + Math.cos(yaw) * 6 * s, bTip.y + Math.sin(yaw) * 6 * s * OBLIQUE_Y_SCALE);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Rear booster core glow
    const thruster = projectIso(-hullR * 1.08, 0, zMid + 2.0 * s, yaw, cx, cy);
    ctx.save();
    ctx.fillStyle = mat.glow;
    ctx.beginPath();
    ctx.arc(thruster.x, thruster.y, (isAtk ? 4.2 : 3.0) * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (unitClass === 'ranged') {
    // Elevated cylindrical gun turret + long shaded cannon barrel + muzzle flash recoil on frame 3
    const recoil = isAtk ? -3.4 * s : 0;
    drawIsoCylinder(ctx, -1.0 * s + recoil * 0.35, 0, 6.2 * s, zTop - 0.5 * s, zTop + 4.4 * s, yaw, mat.sub, cx, cy, {
      topRadius: 5.2 * s,
      outlineWidth: 0.85,
    });

    const barrelZ = zTop + 2.6 * s;
    const barrelLen = (hullR + 12.5 * ageWeaponScale) + recoil;
    drawIsoStrut(
      ctx,
      { x: 2.0 * s + recoil, y: 0, z: barrelZ },
      { x: barrelLen, y: 0, z: barrelZ + 0.8 * s },
      (age >= 2 ? 3.5 : 2.7) * s,
      yaw,
      mat.metal.base,
      cx,
      cy,
      '#E2E8F0'
    );

    // Age III+ plasma rail glow strip along cannon
    if (age >= 3) {
      drawIsoStrut(
        ctx,
        { x: 6.5 * s + recoil, y: 0, z: barrelZ + 1.2 * s },
        { x: barrelLen - 1.5 * s, y: 0, z: barrelZ + 1.6 * s },
        1.25 * s,
        yaw,
        mat.glow,
        cx,
        cy,
        '#FFFFFF'
      );
    }

    // Optical sensor dome on turret top
    const opt = projectIso(-1.5 * s + recoil * 0.35, 0, zTop + 4.6 * s, yaw, cx, cy);
    ctx.fillStyle = mat.team.base;
    ctx.beginPath();
    ctx.arc(opt.x, opt.y, 2.4 * s, 0, Math.PI * 2);
    ctx.fill();

    // Attack muzzle flash star
    if (isAtk) {
      const muz = projectIso(barrelLen + 2.5 * s, 0, barrelZ + 0.9 * s, yaw, cx, cy);
      ctx.save();
      const grad = ctx.createRadialGradient(muz.x, muz.y, 0.5, muz.x, muz.y, 7.2 * s);
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.45, mat.glow);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(muz.x, muz.y, 7.2 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (unitClass === 'apex') {
    // Colossal twin siege cannons + glowing central Triplet Reactor Spire
    const recoil = isAtk ? -2.8 * s : 0;
    const gunZ = zTop + 1.8 * s;

    for (const side of [-1, 1] as const) {
      const podPoly = makeRectPoly(11.0 * s, 4.6 * s, 1.5 * s + recoil * 0.4, side * (hullR * 0.88), 1.0 * s);
      drawExtrudedPolygon(ctx, podPoly, zMid + 1.5 * s, zTop + 3.4 * s, yaw, mat.sub, cx, cy, {
        outlineWidth: 0.85,
      });

      const barrelTipX = (hullR + 11.5 * ageWeaponScale) + recoil;
      drawIsoStrut(
        ctx,
        { x: 4.5 * s + recoil, y: side * (hullR * 0.88), z: gunZ + 0.8 * s },
        { x: barrelTipX, y: side * (hullR * 0.88), z: gunZ + 1.3 * s },
        3.2 * s,
        yaw,
        mat.metal.base,
        cx,
        cy,
        '#F8FAFC'
      );

      if (isAtk) {
        const muz = projectIso(barrelTipX + 2.2 * s, side * (hullR * 0.88), gunZ + 1.4 * s, yaw, cx, cy);
        ctx.save();
        const grad = ctx.createRadialGradient(muz.x, muz.y, 0.5, muz.x, muz.y, 6.5 * s);
        grad.addColorStop(0, '#FFFFFF');
        grad.addColorStop(0.5, mat.glow);
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(muz.x, muz.y, 6.5 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Elevated central Triplet Reactor Core
    drawIsoCylinder(ctx, -1.0 * s, 0, 6.8 * s, zTop - 0.5 * s, zTop + 5.2 * s, yaw, mat.gold, cx, cy, {
      topRadius: 5.5 * s,
      outlineWidth: 0.9,
    });
    const core = projectIso(-1.0 * s, 0, zTop + 5.6 * s, yaw, cx, cy);
    ctx.save();
    const coreGrad = ctx.createRadialGradient(core.x, core.y, 0.6, core.x, core.y, (isAtk ? 8.0 : 5.4) * s);
    coreGrad.addColorStop(0, '#FFFFFF');
    coreGrad.addColorStop(0.45, mat.glow);
    coreGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(core.x, core.y, (isAtk ? 8.0 : 5.4) * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/** Master 2.5D unit renderer for any (unitClass, age, dir, frame) */
function drawUnit25D(
  ctx: Ctx2D,
  cellSize: number,
  unitClass: UnitClass,
  profile: FactionProfile,
  teamColor: string,
  age: AgeTier,
  dir: UnitDirection,
  frame: UnitAnimFrame
): void {
  const morph = profile.morphology;
  const mat = buildMaterials(morph, teamColor, age);
  const yaw = dirToYaw(dir);
  const pos2Bases = getAwakenedPos2Bases(profile, age);

  // Normalize virtual coordinate system to 96px baseline
  const u = cellSize / 96;
  const cx = cellSize * 0.48;
  const cy = cellSize * 0.61;

  const classScale =
    unitClass === 'apex'
      ? 1.16
      : unitClass === 'worker'
      ? 0.84
      : unitClass === 'vanguard'
      ? 1.02
      : unitClass === 'flanker'
      ? 0.95
      : 0.98;
  const s = u * classScale;

  // Vertical bob / hover lift per animation frame
  const isHover = morph.chassis === 'hover';
  const baseElevation = isHover
    ? (frame === 1 ? 7.2 : frame === 2 ? 4.4 : frame === 3 ? 6.4 : 5.6) * s
    : morph.chassis === 'tracked'
    ? (frame === 1 ? 5.6 : frame === 2 ? 5.1 : 5.3) * s
    : (frame === 1 || frame === 2 ? 7.0 : frame === 3 ? 5.8 : 6.2) * s;

  const ageHeightMult = age === 1 ? 0.88 : age === 2 ? 1.0 : age === 3 ? 1.08 : 1.16;
  const hullR = (unitClass === 'vanguard' ? 12.8 : unitClass === 'flanker' ? 10.8 : 11.6) * s;
  const stretchX = unitClass === 'flanker' ? 1.28 : unitClass === 'ranged' ? 1.12 : 1.04;
  const stretchY = unitClass === 'vanguard' ? 1.08 : 0.96;
  const hullSides = morph.symmetryScore >= 0.52 ? 6 : 5;
  const hullPoly = makeDnaFootprint(hullR, hullSides, morph, stretchX, stretchY);

  const zBottom = baseElevation;
  const zMid = zBottom + 4.8 * s * ageHeightMult;
  const zTop = zBottom + (unitClass === 'apex' ? 12.6 : 9.4) * s * ageHeightMult;

  // 1. Fixed NW -> SE Ground Shadow (NEVER rotates light direction with yaw!)
  drawGroundShadow(ctx, cx, cy, hullR * 1.25, hullR * 1.12, zTop, {
    opacity: 0.44,
    yaw,
    poly2D: hullPoly,
    elevation: isHover ? baseElevation : 0,
  });

  // 2. Ground allegiance ring with directional chevron
  drawUnitGroundMarker(ctx, cx, cy, hullR * 1.28, yaw, teamColor);

  // 3. Back-layer animated undercarriage (far legs / far track / hover thruster glow)
  drawUnitChassisLayer(ctx, cx, cy, s, morph.chassis, yaw, frame, mat, age, 'back');

  // 4. Main 2.5D Extruded Two-Tier Hull
  const bodyLean = frame === 3 ? (unitClass === 'ranged' ? -1.4 * s : 1.6 * s) : 0;
  // Lower beveled chassis block
  drawExtrudedPolygon(ctx, hullPoly, zBottom, zMid, yaw, mat.sub, cx, cy, {
    offsetX: bodyLean,
    outlineWidth: 0.95,
    drawTop: false,
  });

  // Upper armored carapace deck with 1px NW specular rim highlight
  const upperPoly = makeDnaFootprint(hullR * 0.93, hullSides, morph, stretchX, stretchY);
  drawExtrudedPolygon(ctx, upperPoly, zMid, zTop, yaw, mat.hull, cx, cy, {
    offsetX: bodyLean,
    topScale: age >= 2 ? 0.86 : 0.9,
    outlineWidth: 0.95,
    rimAlpha: 0.85,
  });

  // 5. Age II+ Team Heraldry (pauldrons + pennant)
  drawUnitAgeIIHeraldry(ctx, cx, cy, s, hullR, zMid, zTop, yaw, age, mat);

  // 6. Age III & IV Pos2 Gene Physical Ornaments
  drawUnitPos2Mutations(ctx, cx, cy, s, hullR, zMid, zTop, yaw, age, pos2Bases, mat);

  // 7. Age IV Apex Crown & Glowing Energy Veins
  if (age === 4) {
    drawUnitAgeIVCrown(ctx, cx, cy, s, hullR, zTop, yaw, mat);
  }

  // 8. Class-Specific 2.5D Weaponry & Frame-3 Attack VFX
  drawUnitWeapons(ctx, cx, cy, s, unitClass, hullR, zMid, zTop, yaw, frame, age, mat);

  // 9. Front-layer animated undercarriage (near legs / near track overlapping lower hull edge)
  drawUnitChassisLayer(ctx, cx, cy, s, morph.chassis, yaw, frame, mat, age, 'front');

  // 10. Subtle team crest emblem pip on upper deck
  const crestPos = projectIso(bodyLean - 1.0 * s, 0, zTop + 0.5 * s, yaw, cx, cy);
  ctx.save();
  ctx.fillStyle = teamColor;
  ctx.strokeStyle = '#090C12';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.arc(crestPos.x, crestPos.y, (unitClass === 'apex' ? 2.8 : 2.1) * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** Draws Age III (50%) & Age IV (100%) physical 2.5D Pos2 architectural mutations on buildings */
function drawBuildingPos2Ornaments(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  u: number,
  radius: number,
  zRoof: number,
  zPeak: number,
  age: AgeTier,
  bases: readonly CoreBase[],
  mat: MaterialBundle
): void {
  if (age < 3 || bases.length === 0) return;
  const isApex = age === 4;
  const amp = isApex ? 1.22 : 0.94;
  const yaw = Math.PI / 4; // Classic front-right isometric architectural alignment

  for (const base of bases) {
    if (base === 'F') {
      // Riveted bastion corner buttresses & sloped parapet blocks
      for (const [bx, by] of [
        [-radius * 0.72, -radius * 0.72],
        [radius * 0.72, -radius * 0.72],
        [-radius * 0.72, radius * 0.72],
        [radius * 0.72, radius * 0.72],
      ]) {
        const block = makeRectPoly(7.2 * u * amp, 7.2 * u * amp, bx, by, 1.2 * u);
        drawExtrudedPolygon(ctx, block, zRoof - 4.0 * u, zRoof + 5.8 * u * amp, yaw, mat.metal, cx, cy, {
          topScale: 0.78,
          outlineWidth: 0.85,
        });
      }
    } else if (base === 'V') {
      // Bioluminescent organic arches & glowing spore lanterns
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        const ox = Math.cos(a) * radius * 0.74;
        const oy = Math.sin(a) * radius * 0.74;
        drawIsoStrut(
          ctx,
          { x: ox, y: oy, z: zRoof - 2 * u },
          { x: ox * 0.42, y: oy * 0.42, z: zRoof + 7.5 * u * amp },
          2.1 * u,
          yaw,
          '#10B981',
          cx,
          cy,
          '#A7F3D0'
        );
        const pod = projectIso(ox * 0.42, oy * 0.42, zRoof + 8.0 * u * amp, yaw, cx, cy);
        ctx.fillStyle = '#6EE7B7';
        ctx.beginPath();
        ctx.arc(pod.x, pod.y, (isApex ? 2.7 : 2.1) * u, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (base === 'A') {
      // Levitating luminous Aether energy halo orbiting above the central spire
      const haloZ = zPeak + (isApex ? 6.5 : 4.2) * u;
      drawIsoRing(ctx, 0, 0, radius * 0.62 * amp, haloZ, yaw, mat.glow, (isApex ? 2.2 : 1.6) * u, cx, cy, 0.5);
      if (isApex) {
        drawIsoRing(ctx, 0, 0, radius * 0.36, haloZ + 3.8 * u, yaw, '#FFFFFF', 1.2 * u, cx, cy, 0.5);
      }
    } else if (base === 'K') {
      // Aerodynamic swept kinetic stabilizer vanes radiating from upper facade
      for (const a of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
        const c = Math.cos(a);
        const s = Math.sin(a);
        const wing: Vec2[] = [
          { x: c * radius * 0.45 - s * 2.2 * u, y: s * radius * 0.45 + c * 2.2 * u },
          { x: c * radius * 1.08 * amp, y: s * radius * 1.08 * amp },
          { x: c * radius * 0.45 + s * 2.2 * u, y: s * radius * 0.45 - c * 2.2 * u },
        ];
        drawExtrudedPolygon(ctx, wing, zRoof - 1.5 * u, zRoof + 4.5 * u * amp, yaw, mat.accent, cx, cy, {
          outlineWidth: 0.8,
        });
      }
    } else if (base === 'S') {
      // Gilded symmetrical golden spire finials on corners
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        const sx = Math.cos(a) * radius * 0.68;
        const sy = Math.sin(a) * radius * 0.68;
        const spireBase = makeRegularPoly(3.2 * u * amp, 4, sx, sy);
        drawIsoSpire(ctx, spireBase, zRoof - 1.0 * u, sx, sy, zRoof + 11.5 * u * amp, yaw, mat.gold, cx, cy);
      }
    } else if (base === 'X') {
      // Asymmetric jagged obsidian spikes bursting from roof edges
      const spikeDefs = [
        { x: -radius * 0.64, y: -radius * 0.35, ax: -radius * 0.98, ay: -radius * 0.55, h: 12.5 * u * amp },
        { x: radius * 0.58, y: -radius * 0.52, ax: radius * 0.92, ay: -radius * 0.85, h: 10.5 * u * amp },
        { x: radius * 0.25, y: radius * 0.65, ax: radius * 0.45, ay: radius * 1.02, h: 11.0 * u * amp },
      ];
      for (const sp of spikeDefs) {
        const basePoly = makeRegularPoly(3.4 * u, 3, sp.x, sp.y);
        drawIsoSpire(ctx, basePoly, zRoof - 2.0 * u, sp.ax, sp.ay, zRoof + sp.h, yaw, mat.obsidian, cx, cy);
      }
    } else if (base === 'O') {
      // Twin pressurized brass harvest silos + overhead crane jib
      for (const side of [-1, 1] as const) {
        drawIsoCylinder(
          ctx,
          side * radius * 0.64,
          -radius * 0.25,
          4.2 * u * amp,
          zRoof - 3.0 * u,
          zRoof + 8.5 * u * amp,
          yaw,
          mat.gold,
          cx,
          cy,
          { outlineWidth: 0.85 }
        );
        drawIsoRing(
          ctx,
          side * radius * 0.64,
          -radius * 0.25,
          4.3 * u * amp,
          zRoof + 4.5 * u * amp,
          yaw,
          '#34D399',
          1.3 * u,
          cx,
          cy,
          0.4
        );
      }
    } else if (base === 'N') {
      // Stealth sensor baffle crown + glowing optical array dishes
      const dishBase = makeRegularPoly(radius * 0.42 * amp, 6, 0, 0);
      drawExtrudedPolygon(ctx, dishBase, zPeak - 1.5 * u, zPeak + 2.8 * u * amp, yaw, mat.obsidian, cx, cy, {
        topScale: 0.7,
        outlineWidth: 0.85,
      });
      for (const [ox, oy] of [
        [-4.5 * u, 3.2 * u],
        [4.5 * u, 3.2 * u],
        [0, 5.2 * u],
      ]) {
        const p = projectIso(ox, oy, zPeak + 1.8 * u * amp, yaw, cx, cy);
        ctx.fillStyle = '#38BDF8';
        ctx.beginPath();
        ctx.arc(p.x, p.y, (isApex ? 1.8 : 1.35) * u, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

/** Draws glowing Age IV architectural energy veins across a building roof/terrace */
function drawBuildingAgeIVVeins(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  u: number,
  radius: number,
  zLevel: number,
  yaw: number,
  glowColor: string
): void {
  const center = projectIso(0, 0, zLevel + 0.6 * u, yaw, cx, cy);
  ctx.save();
  ctx.strokeStyle = withAlpha(glowColor, 0.88);
  ctx.lineWidth = 1.6 * u;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const end = projectIso(Math.cos(a) * radius * 0.78, Math.sin(a) * radius * 0.78, zLevel + 0.3 * u, yaw, cx, cy);
    ctx.beginPath();
    ctx.moveTo(center.x, center.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
  }
  ctx.restore();
}

/** Draws a small architectural team-color war banner mounted on a building parapet */
function drawBuildingBanner(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  u: number,
  lx: number,
  ly: number,
  zBase: number,
  height: number,
  yaw: number,
  teamColor: string
): void {
  drawIsoStrut(
    ctx,
    { x: lx, y: ly, z: zBase },
    { x: lx, y: ly, z: zBase + height },
    1.35 * u,
    yaw,
    '#64748B',
    cx,
    cy
  );
  const pTop = projectIso(lx, ly, zBase + height, yaw, cx, cy);
  const pBot = projectIso(lx, ly, zBase + height - 5.8 * u, yaw, cx, cy);
  const pTip = projectIso(lx + 4.8 * u, ly + 2.4 * u, zBase + height - 2.9 * u, yaw, cx, cy);

  ctx.save();
  ctx.fillStyle = teamColor;
  ctx.strokeStyle = '#0B0F17';
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.moveTo(pTop.x, pTop.y);
  ctx.lineTo(pTip.x, pTip.y);
  ctx.lineTo(pBot.x, pBot.y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** Master 2.5D architectural renderer for all 5 buildings across Ages I..IV */
function drawBuilding25D(
  ctx: Ctx2D,
  size: number,
  buildingClass: BuildingClass,
  profile: FactionProfile,
  teamColor: string,
  age: AgeTier
): void {
  const morph = profile.morphology;
  const mat = buildMaterials(morph, teamColor, age);
  const pos2Bases = getAwakenedPos2Bases(profile, age);
  const u = size / 112;
  const cx = size * 0.47;
  const cy = size * 0.65;
  const yaw = Math.PI / 4; // Classic 3/4 isometric orientation

  const ageH = age === 1 ? 0.78 : age === 2 ? 0.96 : age === 3 ? 1.14 : 1.32;
  const isGrand = buildingClass === 'nexus' || buildingClass === 'fort';
  const baseR = (isGrand ? 31 : buildingClass === 'house' ? 22 : 26) * u;
  const sides = morph.symmetryScore >= 0.5 ? 8 : 6;
  const plinthPoly = makeDnaFootprint(baseR, sides, morph, 1.04, 1.04);

  // Estimate peak height for grounded NW->SE cast shadow
  const estHeight =
    (buildingClass === 'nexus' || buildingClass === 'tower' ? 32 : buildingClass === 'fort' ? 29 : 21) * u * ageH;

  // 1. Fixed NW->SE Ground Cast Shadow (grows with architectural height across Ages I..IV)
  drawGroundShadow(ctx, cx, cy, baseR * 1.12, baseR * 1.12, estHeight, {
    opacity: 0.46,
    yaw,
    poly2D: plinthPoly,
  });

  // 2. Stepped Architectural Stone/Alloy Foundation Plinth with Team-Color Inlay Rim
  const plinthH = (isGrand ? 6.0 : 4.6) * u;
  drawExtrudedPolygon(ctx, plinthPoly, 0, plinthH, yaw, mat.sub, cx, cy, {
    topScale: 0.94,
    outlineWidth: 1.05,
  });

  // Grounded team allegiance inlay band inset around foundation top
  const trimPoly = makeDnaFootprint(baseR * 0.9, sides, morph, 1.02, 1.02);
  drawExtrudedPolygon(ctx, trimPoly, plinthH - 0.6 * u, plinthH + 1.3 * u, yaw, mat.team, cx, cy, {
    outlineWidth: 0.75,
    rimAlpha: 0.45,
  });

  const zFloor = plinthH + 1.1 * u;

  if (buildingClass === 'nexus') {
    // NEXUS: Grand tiered ziggurat command citadel + 4 docking spurs + central DNA heart spire
    // 4 docking buttress spurs
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const sx = Math.cos(a) * baseR * 0.78;
      const sy = Math.sin(a) * baseR * 0.78;
      const spur = makeRectPoly(8.5 * u, 8.5 * u, sx, sy, 1.5 * u);
      drawExtrudedPolygon(ctx, spur, zFloor - 1 * u, zFloor + 8.5 * u * ageH, yaw, mat.sub, cx, cy, {
        topScale: 0.82,
        outlineWidth: 0.9,
      });
      if (age >= 2 && (i === 0 || i === 1)) {
        drawBuildingBanner(ctx, cx, cy, u, sx, sy, zFloor + 8.0 * u * ageH, 9.0 * u, yaw, teamColor);
      }
    }

    // Tier 1 main keep
    const tier1R = baseR * 0.68;
    const tier1H = 12.0 * u * ageH;
    const tier1Poly = makeDnaFootprint(tier1R, sides, morph);
    drawExtrudedPolygon(ctx, tier1Poly, zFloor, zFloor + tier1H, yaw, mat.hull, cx, cy, {
      topScale: 0.84,
      outlineWidth: 1.0,
    });

    // Tier 2 upper command sanctum (Age II+)
    let zRoof = zFloor + tier1H;
    if (age >= 2) {
      const tier2H = 7.6 * u * ageH;
      const tier2Poly = makeRegularPoly(tier1R * 0.64, sides, 0, 0);
      drawExtrudedPolygon(ctx, tier2Poly, zRoof, zRoof + tier2H, yaw, mat.accent, cx, cy, {
        topScale: 0.82,
        outlineWidth: 0.9,
      });
      zRoof += tier2H;
    }

    // Central luminous Aether/DNA heart spire
    const spireH = (age === 1 ? 8.5 : age === 2 ? 10.5 : age === 3 ? 13.0 : 16.5) * u;
    drawIsoCylinder(ctx, 0, 0, 6.2 * u, zRoof - 0.8 * u, zRoof + spireH * 0.55, yaw, mat.gold, cx, cy, {
      topRadius: 4.4 * u,
      outlineWidth: 0.85,
    });
    const crystalBase = makeRegularPoly(4.4 * u, 6, 0, 0);
    drawIsoSpire(
      ctx,
      crystalBase,
      zRoof + spireH * 0.5,
      0,
      0,
      zRoof + spireH,
      yaw,
      { base: mat.glow, rim: '#FFFFFF' },
      cx,
      cy,
      0.8
    );

    // Radiant core orb glow
    const core = projectIso(0, 0, zRoof + spireH * 0.72, yaw, cx, cy);
    ctx.save();
    const grad = ctx.createRadialGradient(core.x, core.y, 1, core.x, core.y, (age >= 4 ? 12.5 : 8.5) * u);
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(0.4, withAlpha(mat.glow, 0.85));
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(core.x, core.y, (age >= 4 ? 12.5 : 8.5) * u, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (age === 4) {
      drawBuildingAgeIVVeins(ctx, cx, cy, u, tier1R, zFloor + tier1H, yaw, mat.glow);
    }
    drawBuildingPos2Ornaments(ctx, cx, cy, u, baseR * 0.86, zFloor + tier1H, zRoof + spireH, age, pos2Bases, mat);
  } else if (buildingClass === 'house') {
    // HOUSE: Clustered modular 2.5D habitat pods/domes evolving into multi-story spire arcology
    const pods: Array<{ x: number; y: number; r: number; h: number }> = [
      { x: -7.5 * u, y: -5.5 * u, r: 7.4 * u, h: 10.5 * u * ageH },
      { x: 7.2 * u, y: -4.2 * u, r: 6.8 * u, h: 9.2 * u * ageH },
    ];
    if (age >= 2) {
      pods.push({ x: -1.0 * u, y: 7.4 * u, r: 7.8 * u, h: 11.4 * u * ageH });
    }

    // Painter's sort pods by rotated world Y
    const sortedPods = pods
      .map((p) => ({ ...p, ry: projectIso(p.x, p.y, 0, yaw, cx, cy).ry }))
      .sort((a, b) => a.ry - b.ry);

    let maxRoof = zFloor + 10 * u;
    for (const p of sortedPods) {
      drawIsoCylinder(ctx, p.x, p.y, p.r, zFloor, zFloor + p.h, yaw, mat.hull, cx, cy, {
        topRadius: p.r * 0.88,
        outlineWidth: 0.9,
      });
      // Pitched dome/cap roof
      const capPoly = makeRegularPoly(p.r * 0.9, 6, p.x, p.y);
      drawIsoSpire(ctx, capPoly, zFloor + p.h - 0.5 * u, p.x, p.y, zFloor + p.h + 4.8 * u, yaw, mat.accent, cx, cy, 0.75);

      // Warm lit habitat window slit on front wall
      const win = projectIso(p.x + p.r * 0.5, p.y + p.r * 0.5, zFloor + p.h * 0.5, yaw, cx, cy);
      ctx.fillStyle = age >= 3 ? mat.glow : '#FDE68A';
      ctx.fillRect(win.x - 2.0 * u, win.y - 1.4 * u, 4.0 * u, 2.4 * u);
      if (zFloor + p.h + 4.8 * u > maxRoof) maxRoof = zFloor + p.h + 4.8 * u;
    }

    // Age III/IV central upper arcology tower
    if (age >= 3) {
      const upperH = (age === 4 ? 14.0 : 9.0) * u;
      drawIsoCylinder(ctx, 0, 0, 7.6 * u, zFloor + 8.0 * u, zFloor + 8.0 * u + upperH, yaw, mat.accent, cx, cy, {
        topRadius: 6.2 * u,
        outlineWidth: 0.9,
      });
      maxRoof = zFloor + 8.0 * u + upperH;
      if (age === 4) {
        const crown = makeRegularPoly(6.4 * u, 6, 0, 0);
        drawIsoSpire(ctx, crown, maxRoof - 0.5 * u, 0, 0, maxRoof + 7.2 * u, yaw, mat.gold, cx, cy);
        maxRoof += 7.2 * u;
      }
    }

    if (age >= 2) {
      drawBuildingBanner(ctx, cx, cy, u, 8.5 * u, 6.5 * u, zFloor, 10.5 * u, yaw, teamColor);
    }
    drawBuildingPos2Ornaments(ctx, cx, cy, u, baseR * 0.88, maxRoof - 4 * u, maxRoof, age, pos2Bases, mat);
  } else if (buildingClass === 'barracks') {
    // BARRACKS: Fortified war foundry with dark recessed deployment gate, rally ramp & twin pylons
    const mainW = 30 * u;
    const mainD = 24 * u;
    const bodyH = 13.5 * u * ageH;
    const mainPoly = makeRectPoly(mainW, mainD, -2 * u, -2 * u, 3.0 * u);
    drawExtrudedPolygon(ctx, mainPoly, zFloor, zFloor + bodyH, yaw, mat.hull, cx, cy, {
      topScale: 0.9,
      outlineWidth: 1.0,
    });

    // Armored front muster ramp facing front-right (+X)
    const rampPoly = makeRectPoly(11.0 * u, 13.0 * u, 14.5 * u, 0, 1.0 * u);
    drawExtrudedPolygon(ctx, rampPoly, zFloor - 1.5 * u, zFloor + 1.4 * u, yaw, mat.metal, cx, cy, {
      outlineWidth: 0.85,
    });

    // Dark recessed blast-bay gate + glowing interior hearth strip
    const gatePoly = makeRectPoly(3.4 * u, 11.5 * u, 11.8 * u, 0, 0.5 * u);
    drawExtrudedPolygon(ctx, gatePoly, zFloor + 0.4 * u, zFloor + 9.2 * u * Math.min(1.15, ageH), yaw, mat.obsidian, cx, cy, {
      outlineWidth: 0.85,
    });
    const hearth = projectIso(13.6 * u, 0, zFloor + 4.4 * u, yaw, cx, cy);
    ctx.fillStyle = age >= 3 ? mat.glow : '#F59E0B';
    ctx.beginPath();
    ctx.ellipse(hearth.x, hearth.y, 3.6 * u, 2.2 * u, 0, 0, Math.PI * 2);
    ctx.fill();

    // Twin flanking foundry guard pylons
    let zPeak = zFloor + bodyH;
    for (const side of [-1, 1] as const) {
      const pylonH = (bodyH + (age >= 3 ? 8.0 : 4.2) * u);
      const pylonPoly = makeRectPoly(7.2 * u, 7.2 * u, 8.2 * u, side * 11.2 * u, 1.4 * u);
      drawExtrudedPolygon(ctx, pylonPoly, zFloor, zFloor + pylonH, yaw, mat.sub, cx, cy, {
        topScale: 0.82,
        outlineWidth: 0.9,
      });
      if (age >= 2) {
        drawBuildingBanner(ctx, cx, cy, u, 8.2 * u, side * 11.2 * u, zFloor + pylonH, 8.5 * u, yaw, teamColor);
      }
      if (zFloor + pylonH > zPeak) zPeak = zFloor + pylonH;
    }

    // Roof armored foundry superstructure
    const roofBox = makeRectPoly(17 * u, 14 * u, -4 * u, -2 * u, 2.0 * u);
    drawExtrudedPolygon(ctx, roofBox, zFloor + bodyH, zFloor + bodyH + 5.6 * u * ageH, yaw, mat.accent, cx, cy, {
      topScale: 0.8,
      outlineWidth: 0.9,
    });
    zPeak = Math.max(zPeak, zFloor + bodyH + 5.6 * u * ageH);

    if (age === 4) {
      drawBuildingAgeIVVeins(ctx, cx, cy, u, baseR * 0.72, zFloor + bodyH, yaw, mat.glow);
    }
    drawBuildingPos2Ornaments(ctx, cx, cy, u, baseR * 0.84, zFloor + bodyH, zPeak, age, pos2Bases, mat);
  } else if (buildingClass === 'tower') {
    // TOWER: Tall tapered watch-bastion shaft + elevated cylindrical gun turret + heavy barrels
    const shaftPoly = makeDnaFootprint(baseR * 0.62, sides, morph);
    const shaftH = 18.5 * u * ageH;
    drawExtrudedPolygon(ctx, shaftPoly, zFloor, zFloor + shaftH, yaw, mat.hull, cx, cy, {
      topScale: 0.68,
      outlineWidth: 1.0,
    });

    // Parapet turret collar deck
    const zDeck = zFloor + shaftH;
    const collarPoly = makeRegularPoly(baseR * 0.56, 8, 0, 0);
    drawExtrudedPolygon(ctx, collarPoly, zDeck - 1.2 * u, zDeck + 3.2 * u, yaw, mat.sub, cx, cy, {
      outlineWidth: 0.9,
    });

    // Cylindrical rotating gun turret head
    const turretZ = zDeck + 3.0 * u;
    const turretH = (age >= 3 ? 8.4 : 6.6) * u;
    drawIsoCylinder(ctx, 0, 0, 9.2 * u, turretZ, turretZ + turretH, yaw, mat.accent, cx, cy, {
      topRadius: 7.8 * u,
      outlineWidth: 0.95,
    });

    // Gun barrels pointing front-right (+X)
    const barrelCount = age === 1 ? 1 : age >= 4 ? 3 : 2;
    const barrelOffsets = barrelCount === 1 ? [0] : barrelCount === 2 ? [-2.8 * u, 2.8 * u] : [-3.8 * u, 0, 3.8 * u];
    const barrelLen = (age === 1 ? 16 : age === 2 ? 19 : age === 3 ? 21 : 23) * u;
    for (const by of barrelOffsets) {
      drawIsoStrut(
        ctx,
        { x: 5.5 * u, y: by, z: turretZ + turretH * 0.58 },
        { x: barrelLen, y: by, z: turretZ + turretH * 0.72 },
        2.8 * u,
        yaw,
        mat.metal.base,
        cx,
        cy,
        '#F8FAFC'
      );
    }

    // Team targeting optic dome atop turret
    const dome = projectIso(0, 0, turretZ + turretH + 0.5 * u, yaw, cx, cy);
    ctx.fillStyle = teamColor;
    ctx.beginPath();
    ctx.arc(dome.x, dome.y, 3.4 * u, 0, Math.PI * 2);
    ctx.fill();

    if (age >= 2) {
      drawBuildingBanner(ctx, cx, cy, u, -8.5 * u, -8.5 * u, zDeck + 2.5 * u, 8.8 * u, yaw, teamColor);
    }
    if (age === 4) {
      const cap = makeRegularPoly(5.5 * u, 6, 0, 0);
      drawIsoSpire(ctx, cap, turretZ + turretH, 0, 0, turretZ + turretH + 6.8 * u, yaw, mat.gold, cx, cy);
    }
    drawBuildingPos2Ornaments(
      ctx,
      cx,
      cy,
      u,
      baseR * 0.68,
      zDeck + 2.0 * u,
      turretZ + turretH + (age === 4 ? 6.8 : 1.0) * u,
      age,
      pos2Bases,
      mat
    );
  } else if (buildingClass === 'fort') {
    // FORT: Star-fortress with thick curtain walls, 4 prominent corner bastion towers & central apex keep
    const wallH = 11.5 * u * ageH;
    const curtainPoly = makeRectPoly(38 * u, 38 * u, 0, 0, 6.0 * u);
    drawExtrudedPolygon(ctx, curtainPoly, zFloor, zFloor + wallH, yaw, mat.hull, cx, cy, {
      topScale: 0.92,
      outlineWidth: 1.0,
    });

    // 4 Corner Bastion Towers (painter's sorted by world Y so front towers cleanly overlap back keep)
    const bastionDist = 17.5 * u;
    const bastionH = (wallH + 6.5 * u * ageH);
    const corners = [
      { x: -bastionDist, y: -bastionDist },
      { x: bastionDist, y: -bastionDist },
      { x: -bastionDist, y: bastionDist },
      { x: bastionDist, y: bastionDist },
    ]
      .map((c) => ({ ...c, ry: projectIso(c.x, c.y, 0, yaw, cx, cy).ry }))
      .sort((a, b) => a.ry - b.ry);

    const drawBastion = (bx: number, by: number) => {
      drawIsoCylinder(ctx, bx, by, 7.6 * u, zFloor - 1 * u, zFloor + bastionH, yaw, mat.sub, cx, cy, {
        topRadius: 6.8 * u,
        outlineWidth: 0.9,
      });
      if (age >= 2) {
        drawIsoRing(ctx, bx, by, 7.2 * u, zFloor + bastionH + 0.4 * u, yaw, teamColor, 1.4 * u, cx, cy, 0.2);
      }
      if (age >= 3) {
        const cap = makeRegularPoly(5.2 * u, 4, bx, by);
        drawIsoSpire(ctx, cap, zFloor + bastionH, bx, by, zFloor + bastionH + 5.8 * u, yaw, mat.accent, cx, cy, 0.75);
      }
    };

    // Draw back bastions first
    for (const c of corners) {
      if (c.ry < 0) drawBastion(c.x, c.y);
    }

    // Central raised Apex War-Keep
    const keepH = 14.0 * u * ageH;
    const keepPoly = makeDnaFootprint(14.5 * u, sides, morph);
    const zKeepBase = zFloor + wallH - 1.5 * u;
    const zKeepTop = zKeepBase + keepH;
    drawExtrudedPolygon(ctx, keepPoly, zKeepBase, zKeepTop, yaw, mat.accent, cx, cy, {
      topScale: 0.78,
      outlineWidth: 1.0,
    });

    // Central glowing Apex Forge Diamond/Crystal
    const forgeBase = makeRegularPoly(7.2 * u, 4, 0, 0);
    const forgePeak = zKeepTop + (age >= 4 ? 12.5 : 8.2) * u;
    drawIsoSpire(ctx, forgeBase, zKeepTop - 0.5 * u, 0, 0, forgePeak, yaw, { base: mat.glow, rim: '#FFFFFF' }, cx, cy, 0.85);

    if (age >= 2) {
      drawBuildingBanner(ctx, cx, cy, u, -8 * u, -8 * u, zKeepTop, 9.5 * u, yaw, teamColor);
    }
    if (age === 4) {
      drawBuildingAgeIVVeins(ctx, cx, cy, u, 18 * u, zFloor + wallH, yaw, mat.glow);
    }

    // Draw front bastions in front of central keep
    for (const c of corners) {
      if (c.ry >= 0) drawBastion(c.x, c.y);
    }

    drawBuildingPos2Ornaments(ctx, cx, cy, u, baseR * 0.82, zKeepTop - 2 * u, forgePeak, age, pos2Bases, mat);
  }
}

/**
 * Bakes an 8-direction × 4-frame (idle, walkA, walkB, attack) 2.5D OffscreenCanvas sprite sheet
 * for all 5 unit classes of a faction at a given AgeTier.
 * Columns = animation frames (0..3), Rows = directions (0..7, dir=6 front-right isometric).
 */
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

/**
 * Bakes high-resolution 2.5D portrait/icon sprites for all 5 units (at dir=6 front-right isometric)
 * and all 5 buildings for a faction at the requested AgeTier (defaults to Age 1 for backwards compatibility).
 */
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

export function blitSpriteToCanvas(
  source: SpriteSurface,
  target: HTMLCanvasElement
): void {
  const ctx = target.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.drawImage(source as CanvasImageSource, 0, 0, target.width, target.height);
}
