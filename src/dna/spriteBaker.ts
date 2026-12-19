import {
  BuildingClass,
  ChassisType,
  FactionProfile,
  MorphologySpec,
  UnitClass,
} from './genomeTypes';

export type SpriteSurface = OffscreenCanvas | HTMLCanvasElement;

export interface BakedSpriteSet {
  dna: string;
  teamColor: string;
  size: number;
  units: Record<UnitClass, SpriteSurface>;
  buildings: Record<BuildingClass, SpriteSurface>;
}

const spriteCache = new Map<string, BakedSpriteSet>();

function createSurface(size: number): {
  canvas: SpriteSurface;
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
} {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext('2d');
    if (ctx) return { canvas, ctx };
  }
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function drawTeamRing(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  teamColor: string,
  isBuilding: boolean
) {
  ctx.save();
  // Ground contact shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + ry * 0.18, rx * 1.02, ry * 0.96, 0, 0, Math.PI * 2);
  ctx.fill();

  // Outer team-color allegiance ring
  ctx.strokeStyle = teamColor;
  ctx.lineWidth = isBuilding ? 2.8 : 2.4;
  ctx.beginPath();
  ctx.ellipse(cx, cy + ry * 0.08, rx, ry * 0.88, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Inner faint team tint
  ctx.fillStyle = `${teamColor}22`;
  ctx.fill();

  // Directional front indicator tick for units
  if (!isBuilding) {
    ctx.fillStyle = teamColor;
    ctx.beginPath();
    ctx.moveTo(cx + rx * 0.92, cy + ry * 0.08);
    ctx.lineTo(cx + rx * 1.16, cy + ry * 0.08);
    ctx.lineTo(cx + rx * 0.98, cy - ry * 0.14);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawChassis(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  scale: number,
  chassis: ChassisType,
  morph: MorphologySpec
) {
  ctx.save();
  ctx.strokeStyle = morph.accentColor;
  ctx.fillStyle = morph.secondaryColor;
  ctx.lineWidth = 1.6;

  if (chassis === 'tracked') {
    const tw = 24 * scale;
    const th = 7 * scale;
    for (const dir of [-1, 1]) {
      const y = cy + dir * 13 * scale - th / 2;
      ctx.fillStyle = '#1E2430';
      ctx.fillRect(cx - tw / 2, y, tw, th);
      ctx.strokeStyle = morph.primaryColor;
      ctx.strokeRect(cx - tw / 2, y, tw, th);
      ctx.fillStyle = '#64748B';
      for (let t = -tw / 2 + 3; t < tw / 2 - 2; t += 5 * scale) {
        ctx.fillRect(cx + t, y + 1, 2 * scale, th - 2);
      }
    }
  } else if (chassis === 'insectoid') {
    ctx.strokeStyle = morph.accentColor;
    ctx.lineWidth = 2.1 * scale;
    const angles = [-2.4, -1.65, -0.85, 2.4, 1.65, 0.85];
    for (const a of angles) {
      const kx = cx + Math.cos(a) * 14 * scale;
      const ky = cy + Math.sin(a) * 13 * scale;
      const fx = cx + Math.cos(a) * 23 * scale;
      const fy = cy + Math.sin(a) * 18 * scale;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 6 * scale, cy + Math.sin(a) * 5 * scale);
      ctx.lineTo(kx, ky);
      ctx.lineTo(fx, fy);
      ctx.stroke();
    }
  } else if (chassis === 'hover') {
    const grad = ctx.createRadialGradient(cx, cy + 4 * scale, 2, cx, cy + 4 * scale, 22 * scale);
    grad.addColorStop(0, `${morph.glowColor}88`);
    grad.addColorStop(0.6, `${morph.glowColor}28`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 4 * scale, 22 * scale, 16 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = morph.glowColor;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.ellipse(cx, cy + 2 * scale, 18 * scale, 13 * scale, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    // Bipedal articulated strider legs
    ctx.fillStyle = morph.secondaryColor;
    ctx.strokeStyle = morph.accentColor;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(cx - 2 * scale, cy + dir * 13 * scale, 8 * scale, 4.2 * scale, dir * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawHullPolygon(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  radius: number,
  sides: number,
  morph: MorphologySpec,
  stretchX = 1
) {
  ctx.beginPath();
  const isSymmetric = morph.symmetryScore >= 0.5;
  const jagged = morph.jaggedness;
  const pts = isSymmetric ? sides : Math.max(6, sides * 2);

  for (let i = 0; i < pts; i++) {
    const a = (i / pts) * Math.PI * 2;
    let r = radius;
    if (!isSymmetric) {
      // Deterministic asymmetric chaos spikes driven by X
      const spike = i % 2 === 0 ? 1 + jagged * 0.36 : 1 - jagged * 0.2;
      const asym = 1 + Math.sin(i * 2.7 + morph.armorBulk * 5) * (1 - morph.symmetryScore) * 0.2;
      r = radius * spike * asym;
    } else if (morph.organicCurve > 0.55) {
      r = radius * (0.94 + Math.cos(a * 2) * 0.12);
    }
    const x = cx + Math.cos(a) * r * stretchX;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawUnitSprite(
  ctx: Ctx2D,
  size: number,
  unitClass: UnitClass,
  profile: FactionProfile,
  teamColor: string
) {
  const cx = size / 2;
  const cy = size / 2 + 2;
  const morph = profile.morphology;
  const scale = unitClass === 'apex' ? 1.24 : unitClass === 'worker' ? 0.86 : 1.0;

  drawTeamRing(ctx, cx, cy + 4, 28 * scale, 22 * scale, teamColor, false);
  drawChassis(ctx, cx, cy, scale, morph.chassis, morph);

  ctx.save();
  // Main hull body
  const sides = morph.symmetryScore >= 0.55 ? 6 : 5;
  const hullR = (unitClass === 'vanguard' ? 16 : unitClass === 'flanker' ? 13 : 14) * scale;
  const stretchX = unitClass === 'flanker' ? 1.32 : unitClass === 'ranged' ? 1.12 : 1.05;

  drawHullPolygon(ctx, cx, cy - 2, hullR, sides, morph, stretchX);
  const bodyGrad = ctx.createLinearGradient(cx - hullR, cy - hullR, cx + hullR, cy + hullR);
  bodyGrad.addColorStop(0, morph.accentColor);
  bodyGrad.addColorStop(0.45, morph.primaryColor);
  bodyGrad.addColorStop(1, morph.secondaryColor);
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.strokeStyle = '#090C12';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Class-specific silhouette weaponry & hardware
  if (unitClass === 'worker') {
    // Mining prong & resource pack
    ctx.strokeStyle = morph.accentColor;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx + 8, cy - 8);
    ctx.lineTo(cx + 21, cy - 5);
    ctx.moveTo(cx + 8, cy + 4);
    ctx.lineTo(cx + 21, cy + 1);
    ctx.stroke();
    ctx.fillStyle = '#34D399';
    ctx.beginPath();
    ctx.arc(cx + 21, cy - 2, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = morph.secondaryColor;
    ctx.fillRect(cx - 12, cy - 7, 8, 10);
  } else if (unitClass === 'vanguard') {
    // Heavy front shield prow + melee pike
    ctx.fillStyle = morph.accentColor;
    ctx.strokeStyle = '#0B0F18';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx + 6, cy - 2, 16, -Math.PI * 0.44, Math.PI * 0.44);
    ctx.lineTo(cx + 12, cy + 10);
    ctx.arc(cx + 4, cy - 2, 11, Math.PI * 0.42, -Math.PI * 0.42, true);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Heavy blade
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx + 6, cy - 11);
    ctx.lineTo(cx + 27, cy - 13);
    ctx.stroke();
  } else if (unitClass === 'flanker') {
    // Twin forward-swept speed blades / lances
    ctx.fillStyle = morph.accentColor;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx - 4, cy - 2 + dir * 7);
      ctx.lineTo(cx + 26, cy - 2 + dir * 11);
      ctx.lineTo(cx + 10, cy - 2 + dir * 3);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = morph.glowColor;
    ctx.beginPath();
    ctx.ellipse(cx - 13, cy - 2, 5, 3, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (unitClass === 'ranged') {
    // Long-barrel cannon & dorsal optic
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = morph.accentColor;
    ctx.lineWidth = 1.5;
    ctx.fillRect(cx + 2, cy - 5, 26, 6);
    ctx.strokeRect(cx + 2, cy - 5, 26, 6);
    ctx.fillStyle = morph.glowColor;
    ctx.fillRect(cx + 16, cy - 3.5, 11, 3);
    ctx.beginPath();
    ctx.arc(cx - 3, cy - 2, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = teamColor;
    ctx.fill();
  } else if (unitClass === 'apex') {
    // Towering siege turret + glowing triplet energy core + twin heavy cannons
    ctx.fillStyle = morph.secondaryColor;
    ctx.strokeStyle = morph.accentColor;
    ctx.lineWidth = 2;
    ctx.fillRect(cx + 4, cy - 15, 26, 6);
    ctx.strokeRect(cx + 4, cy - 15, 26, 6);
    ctx.fillRect(cx + 4, cy + 5, 26, 6);
    ctx.strokeRect(cx + 4, cy + 5, 26, 6);
    // Crown crest
    drawHullPolygon(ctx, cx - 2, cy - 2, 11, 8, morph, 1);
    ctx.fillStyle = morph.glowColor;
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  // Team crest core dot
  ctx.fillStyle = teamColor;
  ctx.beginPath();
  ctx.arc(cx - 2, cy - 2, unitClass === 'apex' ? 4.5 : 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBuildingSprite(
  ctx: Ctx2D,
  size: number,
  buildingClass: BuildingClass,
  profile: FactionProfile,
  teamColor: string
) {
  const cx = size / 2;
  const cy = size / 2 + 2;
  const morph = profile.morphology;
  const isFortOrNexus = buildingClass === 'nexus' || buildingClass === 'fort';
  const r = isFortOrNexus ? 36 : buildingClass === 'house' ? 24 : 30;

  drawTeamRing(ctx, cx, cy + 5, r + 7, (r + 7) * 0.78, teamColor, true);

  ctx.save();
  // Isometric base foundation plinth
  drawHullPolygon(ctx, cx, cy + 5, r, morph.symmetryScore >= 0.5 ? 8 : 6, morph, 1.06);
  ctx.fillStyle = morph.secondaryColor;
  ctx.fill();
  ctx.strokeStyle = '#090C12';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Elevated upper superstructure
  drawHullPolygon(ctx, cx, cy - 4, r * 0.78, morph.symmetryScore >= 0.5 ? 8 : 5, morph, 1.02);
  const topGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  topGrad.addColorStop(0, morph.accentColor);
  topGrad.addColorStop(0.55, morph.primaryColor);
  topGrad.addColorStop(1, morph.secondaryColor);
  ctx.fillStyle = topGrad;
  ctx.fill();
  ctx.strokeStyle = '#090C12';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  if (buildingClass === 'nexus') {
    // Central grand spire + 4 docking spurs
    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 2.4;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 10, cy - 4 + Math.sin(a) * 8);
      ctx.lineTo(cx + Math.cos(a) * 28, cy - 4 + Math.sin(a) * 22);
      ctx.stroke();
    }
    ctx.fillStyle = morph.glowColor;
    ctx.beginPath();
    ctx.arc(cx, cy - 5, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.arc(cx, cy - 5, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (buildingClass === 'house') {
    // Clustered modular habitat pods
    for (const [ox, oy] of [[-9, -6], [9, -4], [0, 5]]) {
      ctx.fillStyle = morph.accentColor;
      ctx.beginPath();
      ctx.arc(cx + ox, cy + oy - 3, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0B0F18';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  } else if (buildingClass === 'barracks') {
    // Deployment bay + rally ramp + twin pylons
    ctx.fillStyle = '#0B0F18';
    ctx.fillRect(cx - 11, cy - 11, 22, 16);
    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(cx - 11, cy - 11, 22, 16);
    ctx.fillStyle = morph.glowColor;
    ctx.fillRect(cx - 6, cy + 5, 12, 8);
  } else if (buildingClass === 'tower') {
    // Tall turret head + twin gun barrels
    ctx.fillStyle = morph.secondaryColor;
    ctx.beginPath();
    ctx.arc(cx, cy - 10, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = morph.accentColor;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = '#F8FAFC';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx + 4, cy - 13);
    ctx.lineTo(cx + 22, cy - 18);
    ctx.moveTo(cx + 4, cy - 7);
    ctx.lineTo(cx + 22, cy - 12);
    ctx.stroke();
    ctx.fillStyle = teamColor;
    ctx.beginPath();
    ctx.arc(cx, cy - 10, 4.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (buildingClass === 'fort') {
    // 4 Corner bastions + central apex forge
    for (const [bx, by] of [[-22, -16], [22, -16], [-22, 14], [22, 14]]) {
      ctx.fillStyle = morph.primaryColor;
      ctx.strokeStyle = morph.accentColor;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx + bx, cy + by - 2, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = morph.glowColor;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 19);
    ctx.lineTo(cx + 13, cy - 4);
    ctx.lineTo(cx, cy + 11);
    ctx.lineTo(cx - 13, cy - 4);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = teamColor;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  ctx.restore();
}

export function bakeFactionSprites(
  profile: FactionProfile,
  teamColor: string,
  size = 112
): BakedSpriteSet {
  const key = `${profile.dna}|${teamColor}|${size}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const unitClasses: UnitClass[] = ['worker', 'vanguard', 'flanker', 'ranged', 'apex'];
  const buildingClasses: BuildingClass[] = ['nexus', 'house', 'barracks', 'tower', 'fort'];

  const units = {} as Record<UnitClass, SpriteSurface>;
  for (const uc of unitClasses) {
    const { canvas, ctx } = createSurface(size);
    drawUnitSprite(ctx, size, uc, profile, teamColor);
    units[uc] = canvas;
  }

  const buildings = {} as Record<BuildingClass, SpriteSurface>;
  for (const bc of buildingClasses) {
    const { canvas, ctx } = createSurface(size);
    drawBuildingSprite(ctx, size, bc, profile, teamColor);
    buildings[bc] = canvas;
  }

  const baked: BakedSpriteSet = {
    dna: profile.dna,
    teamColor,
    size,
    units,
    buildings,
  };

  if (spriteCache.size > 24) {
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
