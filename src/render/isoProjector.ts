export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ProjectedPoint {
  x: number;
  y: number;
  rx: number;
  ry: number;
  z: number;
}

export interface IsoPalette {
  /** Base or primary material color (hex string, e.g. #8B6F47) */
  base: string;
  /** Optional explicit top-surface color (derived brighter from base if omitted) */
  top?: string;
  /** Optional explicit lit side-wall color */
  sideLit?: string;
  /** Optional explicit shaded side-wall color */
  sideDark?: string;
  /** Optional specular 1px NW rim highlight color */
  rim?: string;
  /** Optional crisp structural outline color */
  outline?: string;
}

export interface ExtrudeOptions {
  /** Uniform scale applied to the top polygon (e.g. 0.75 for sloped/tapered bastion walls) */
  topScale?: number;
  /** Local-space offset added before yaw rotation */
  offsetX?: number;
  offsetY?: number;
  /** Outline stroke width (default 0.9) */
  outlineWidth?: number;
  /** Whether to draw the top cap (default true) */
  drawTop?: boolean;
  /** Rim highlight intensity 0..1 (default 0.78) */
  rimAlpha?: number;
  /** Optional subtle metallic/emissive gradient across top face (default true) */
  topGradient?: boolean;
}

export interface CylinderOptions {
  /** Top radius for tapered cylinders/cones (defaults to radius) */
  topRadius?: number;
  /** Outline stroke width (default 0.9) */
  outlineWidth?: number;
  /** Whether to render the top ellipse cap (default true) */
  drawTop?: boolean;
  /** Rim highlight intensity 0..1 (default 0.78) */
  rimAlpha?: number;
}

export interface ShadowOptions {
  /** Shadow opacity 0..1 (default 0.42) */
  opacity?: number;
  /** Yaw rotation in radians when casting a rotated local footprint or offset */
  yaw?: number;
  /** Local X offset of caster before yaw */
  localX?: number;
  /** Local Y offset of caster before yaw */
  localY?: number;
  /** Optional 2D polygon footprint in local space for true shape-cast shadows */
  poly2D?: readonly Vec2[];
  /** Elevation of the caster above ground (for hovering objects) */
  elevation?: number;
}

/** 3/4 oblique foreshortening ratio on the Y axis */
export const OBLIQUE_Y_SCALE = 0.6;

/** Fixed sun light vector pointing TOWARD the Northwest sky: [-0.55, -0.65, 0.75] */
export const SUN_RAW: readonly [number, number, number] = [-0.55, -0.65, 0.75] as const;

const SUN_LEN = Math.hypot(SUN_RAW[0], SUN_RAW[1], SUN_RAW[2]);

/** Normalized unit light vector pointing toward the NW sun */
export const SUN_DIR: Readonly<Vec3> = {
  x: SUN_RAW[0] / SUN_LEN,
  y: SUN_RAW[1] / SUN_LEN,
  z: SUN_RAW[2] / SUN_LEN,
};

/** Fixed ground shadow projection ratios (+dx, +dy per unit height z) */
export const SHADOW_SLOPE_X = -SUN_RAW[0] / SUN_RAW[2]; // +0.7333 (East / right)
export const SHADOW_SLOPE_Y = -SUN_RAW[1] / SUN_RAW[2]; // +0.8667 (South / down)

interface RGB {
  r: number;
  g: number;
  b: number;
}

const colorParseCache = new Map<string, RGB>();

export function parseHexColor(color: string): RGB {
  const cached = colorParseCache.get(color);
  if (cached) return cached;

  let hex = color.trim();
  if (hex.startsWith('#')) hex = hex.slice(1);
  if (hex.length === 3) {
    hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
  }

  let rgb: RGB;
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    rgb = {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
    };
  } else {
    rgb = { r: 140, g: 130, b: 120 };
  }

  if (colorParseCache.size > 256) colorParseCache.clear();
  colorParseCache.set(color, rgb);
  return rgb;
}

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

/**
 * Shades a hex color with warm sunlight lift (> 1) and cool atmospheric shadow (< 1)
 * for Relic Bronze & Biogenetic material depth.
 */
export function shadeColor(hex: string, factor: number, alpha = 1): string {
  const { r, g, b } = parseHexColor(hex);
  let nr: number;
  let ng: number;
  let nb: number;

  if (factor >= 1) {
    const lift = Math.min(1, factor - 1);
    // Warm ivory/gold sunlight highlight
    nr = r + (255 - r) * lift * 0.92;
    ng = g + (248 - g) * lift * 0.86;
    nb = b + (232 - b) * lift * 0.72;
  } else {
    const f = Math.max(0.12, factor);
    // Slight cool slate-indigo tint in deep shadow
    const shadowBias = (1 - f) * 14;
    nr = r * f - shadowBias * 0.4;
    ng = g * f - shadowBias * 0.12;
    nb = b * f + shadowBias * 0.45;
  }

  const cr = clampByte(nr);
  const cg = clampByte(ng);
  const cb = clampByte(nb);
  return alpha >= 0.999 ? `rgb(${cr},${cg},${cb})` : `rgba(${cr},${cg},${cb},${alpha.toFixed(3)})`;
}

export function mixColors(hexA: string, hexB: string, t: number, alpha = 1): string {
  const a = parseHexColor(hexA);
  const b = parseHexColor(hexB);
  const k = Math.max(0, Math.min(1, t));
  const r = clampByte(a.r + (b.r - a.r) * k);
  const g = clampByte(a.g + (b.g - a.g) * k);
  const bl = clampByte(a.b + (b.b - a.b) * k);
  return alpha >= 0.999 ? `rgb(${r},${g},${bl})` : `rgba(${r},${g},${bl},${alpha.toFixed(3)})`;
}

export function withAlpha(hex: string, alpha: number): string {
  const { r, g, b } = parseHexColor(hex);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

/**
 * Pure 3/4 oblique 2.5D orthographic projection.
 * Rotates local (x, y) around the vertical Z axis by `yaw`, foreshortens Y by 0.60,
 * and elevates screen Y upward by `-z`.
 */
export function projectIso(
  x: number,
  y: number,
  z: number,
  yaw: number,
  cx: number,
  cy: number
): ProjectedPoint {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const rx = x * c - y * s;
  const ry = x * s + y * c;
  return {
    x: cx + rx,
    y: cy + ry * OBLIQUE_Y_SCALE - z,
    rx,
    ry,
    z,
  };
}

/** Helper to compute signed area of rotated 2D polygon to guarantee outward normals */
function signedArea2D(pts: readonly Vec2[]): number {
  let area = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

/**
 * Draws a 3D extruded polygon volume with:
 * - Painter-sorted visible side walls
 * - Automatic per-face directional lighting from fixed NW sun [-0.55, -0.65, 0.75]
 * - Bright top cap with optional subtle NW->SE sheen gradient
 * - Crisp 1px specular rim-highlight along NW-facing top edges
 */
export function drawExtrudedPolygon(
  ctx: Ctx2D,
  poly2D: readonly Vec2[],
  zBottom: number,
  zTop: number,
  yaw: number,
  palette: IsoPalette,
  cx: number,
  cy: number,
  options?: ExtrudeOptions
): void {
  const n = poly2D.length;
  if (n < 3) return;

  const topScale = options?.topScale ?? 1;
  const ox = options?.offsetX ?? 0;
  const oy = options?.offsetY ?? 0;
  const outlineWidth = options?.outlineWidth ?? 0.9;
  const drawTop = options?.drawTop ?? true;
  const rimAlpha = options?.rimAlpha ?? 0.78;
  const topGradient = options?.topGradient ?? true;

  // Compute local centroid for uniform tapering when topScale !== 1
  let localCx = 0;
  let localCy = 0;
  if (topScale !== 1) {
    for (let i = 0; i < n; i++) {
      localCx += poly2D[i].x;
      localCy += poly2D[i].y;
    }
    localCx /= n;
    localCy /= n;
  }

  const bottomPts: ProjectedPoint[] = new Array(n);
  const topPts: ProjectedPoint[] = new Array(n);
  const worldXY: Vec2[] = new Array(n);

  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);

  for (let i = 0; i < n; i++) {
    const lx = poly2D[i].x + ox;
    const ly = poly2D[i].y + oy;
    const rx = lx * cosY - ly * sinY;
    const ry = lx * sinY + ly * cosY;

    worldXY[i] = { x: rx, y: ry };
    bottomPts[i] = {
      x: cx + rx,
      y: cy + ry * OBLIQUE_Y_SCALE - zBottom,
      rx,
      ry,
      z: zBottom,
    };

    if (topScale === 1) {
      topPts[i] = {
        x: cx + rx,
        y: cy + ry * OBLIQUE_Y_SCALE - zTop,
        rx,
        ry,
        z: zTop,
      };
    } else {
      const tlx = localCx + (poly2D[i].x - localCx) * topScale + ox;
      const tly = localCy + (poly2D[i].y - localCy) * topScale + oy;
      const trx = tlx * cosY - tly * sinY;
      const try_ = tlx * sinY + tly * cosY;
      topPts[i] = {
        x: cx + trx,
        y: cy + try_ * OBLIQUE_Y_SCALE - zTop,
        rx: trx,
        ry: try_,
        z: zTop,
      };
    }
  }

  // Winding sign: +1 when vertices run CW in screen-Y-down coordinates
  const area = signedArea2D(worldXY);
  const windingSign = area >= 0 ? 1 : -1;

  interface SideFace {
    i: number;
    j: number;
    midRy: number;
    nx: number;
    ny: number;
    ndotl: number;
  }

  const visibleFaces: SideFace[] = [];
  const wallHeight = Math.max(0.01, zTop - zBottom);

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = worldXY[j].x - worldXY[i].x;
    const dy = worldXY[j].y - worldXY[i].y;
    const edgeLen = Math.hypot(dx, dy);
    if (edgeLen < 1e-4) continue;

    // Outward 2D normal in world XY plane
    const nx = (windingSign * dy) / edgeLen;
    const ny = (-windingSign * dx) / edgeLen;

    // Only faces oriented toward the viewer (+Y) are visible in 3/4 oblique view
    if (ny > -0.04) {
      // Slope normal upward slightly when tapered (topScale < 1)
      const slopeNz = topScale < 1 ? Math.min(0.45, ((1 - topScale) * 10) / wallHeight) : 0;
      const normLen = Math.hypot(nx, ny, slopeNz);
      const ndotl = (nx * SUN_DIR.x + ny * SUN_DIR.y + slopeNz * SUN_DIR.z) / normLen;
      visibleFaces.push({
        i,
        j,
        midRy: (bottomPts[i].ry + bottomPts[j].ry) * 0.5,
        nx,
        ny,
        ndotl,
      });
    }
  }

  // Painter's sort back-to-front by world Y depth
  visibleFaces.sort((a, b) => a.midRy - b.midRy);

  const outlineColor = palette.outline ?? shadeColor(palette.base, 0.24, 0.88);
  const litRef = palette.sideLit ?? shadeColor(palette.base, 1.04);
  const darkRef = palette.sideDark ?? shadeColor(palette.base, 0.36);

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 1. Draw visible side walls with sun-dot shading
  for (const face of visibleFaces) {
    const { i, j, ndotl } = face;
    // Map ndotl (~ -0.75 .. +0.75) to [0, 1] lighting factor
    const t = Math.max(0, Math.min(1, (ndotl + 0.72) / 1.44));
    const fill =
      palette.sideLit && palette.sideDark
        ? mixColors(darkRef, litRef, t)
        : shadeColor(palette.base, 0.36 + t * 0.64);

    ctx.beginPath();
    ctx.moveTo(bottomPts[i].x, bottomPts[i].y);
    ctx.lineTo(bottomPts[j].x, bottomPts[j].y);
    ctx.lineTo(topPts[j].x, topPts[j].y);
    ctx.lineTo(topPts[i].x, topPts[i].y);
    ctx.closePath();

    ctx.fillStyle = fill;
    ctx.fill();

    if (outlineWidth > 0) {
      ctx.strokeStyle = outlineColor;
      ctx.lineWidth = outlineWidth;
      ctx.stroke();
    }
  }

  // 2. Draw illuminated top cap at zTop
  if (drawTop) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const p = topPts[i];
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();

    const topBase = palette.top ?? shadeColor(palette.base, 1.2);
    if (topGradient && maxX - minX > 2 && maxY - minY > 2) {
      const grad = ctx.createLinearGradient(minX, minY, maxX, maxY);
      grad.addColorStop(0, shadeColor(palette.top ?? palette.base, palette.top ? 1.12 : 1.32));
      grad.addColorStop(0.55, topBase);
      grad.addColorStop(1, shadeColor(palette.top ?? palette.base, palette.top ? 0.86 : 0.96));
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = topBase;
    }
    ctx.fill();

    if (outlineWidth > 0) {
      ctx.strokeStyle = outlineColor;
      ctx.lineWidth = outlineWidth * 0.9;
      ctx.stroke();
    }

    // 3. 1px Specular Rim-Highlight along NW-facing top edges
    if (rimAlpha > 0.02) {
      const rimColor = palette.rim
        ? withAlpha(palette.rim, rimAlpha)
        : shadeColor(palette.top ?? palette.base, 1.65, rimAlpha);
      ctx.strokeStyle = rimColor;
      ctx.lineWidth = 1.05;

      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const dx = topPts[j].rx - topPts[i].rx;
        const dy = topPts[j].ry - topPts[i].ry;
        const edgeLen = Math.hypot(dx, dy);
        if (edgeLen < 1e-4) continue;

        const nx = (windingSign * dy) / edgeLen;
        const ny = (-windingSign * dx) / edgeLen;
        const rimDot = nx * SUN_DIR.x + ny * SUN_DIR.y;

        if (rimDot > 0.1) {
          ctx.beginPath();
          ctx.moveTo(topPts[i].x, topPts[i].y);
          ctx.lineTo(topPts[j].x, topPts[j].y);
          ctx.stroke();
        }
      }
    }
  }

  ctx.restore();
}

/**
 * Draws a true 2.5D vertical cylinder or tapered frustum with curved NW->SE shading,
 * illuminated top ellipse, and 1px NW specular rim arc.
 */
export function drawIsoCylinder(
  ctx: Ctx2D,
  localX: number,
  localY: number,
  radius: number,
  zBottom: number,
  zTop: number,
  yaw: number,
  palette: IsoPalette,
  cx: number,
  cy: number,
  options?: CylinderOptions
): void {
  const rTop = options?.topRadius ?? radius;
  const outlineWidth = options?.outlineWidth ?? 0.9;
  const drawTop = options?.drawTop ?? true;
  const rimAlpha = options?.rimAlpha ?? 0.78;

  const pBot = projectIso(localX, localY, zBottom, yaw, cx, cy);
  const pTop = projectIso(localX, localY, zTop, yaw, cx, cy);

  const botRx = Math.max(0.5, radius);
  const botRy = Math.max(0.5, radius * OBLIQUE_Y_SCALE);
  const topRx = Math.max(0.5, rTop);
  const topRy = Math.max(0.5, rTop * OBLIQUE_Y_SCALE);
  const maxR = Math.max(botRx, topRx);

  const outlineColor = palette.outline ?? shadeColor(palette.base, 0.22, 0.9);

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 1. Curved cylindrical side wall shaded from NW (left) to SE (right)
  const wallGrad = ctx.createLinearGradient(pBot.x - maxR, pBot.y, pBot.x + maxR, pBot.y);
  wallGrad.addColorStop(0.0, shadeColor(palette.base, 0.98));
  wallGrad.addColorStop(0.24, palette.sideLit ?? shadeColor(palette.base, 1.18));
  wallGrad.addColorStop(0.58, shadeColor(palette.base, 0.68));
  wallGrad.addColorStop(0.86, palette.sideDark ?? shadeColor(palette.base, 0.34));
  wallGrad.addColorStop(1.0, shadeColor(palette.base, 0.44));

  ctx.beginPath();
  ctx.moveTo(pTop.x - topRx, pTop.y);
  ctx.lineTo(pBot.x - botRx, pBot.y);
  ctx.ellipse(pBot.x, pBot.y, botRx, botRy, 0, Math.PI, 0, true);
  ctx.lineTo(pTop.x + topRx, pTop.y);
  ctx.ellipse(pTop.x, pTop.y, topRx, topRy, 0, 0, Math.PI, false);
  ctx.closePath();

  ctx.fillStyle = wallGrad;
  ctx.fill();

  if (outlineWidth > 0) {
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = outlineWidth;
    ctx.stroke();
  }

  // 2. Top ellipse cap + NW 1px specular rim highlight
  if (drawTop && topRx > 0.6) {
    const topGrad = ctx.createLinearGradient(
      pTop.x - topRx,
      pTop.y - topRy,
      pTop.x + topRx,
      pTop.y + topRy
    );
    const topBase = palette.top ?? shadeColor(palette.base, 1.22);
    topGrad.addColorStop(0, shadeColor(palette.top ?? palette.base, palette.top ? 1.16 : 1.38));
    topGrad.addColorStop(0.55, topBase);
    topGrad.addColorStop(1, shadeColor(palette.top ?? palette.base, palette.top ? 0.84 : 0.95));

    ctx.beginPath();
    ctx.ellipse(pTop.x, pTop.y, topRx, topRy, 0, 0, Math.PI * 2);
    ctx.fillStyle = topGrad;
    ctx.fill();

    if (outlineWidth > 0) {
      ctx.strokeStyle = outlineColor;
      ctx.lineWidth = outlineWidth * 0.85;
      ctx.stroke();
    }

    if (rimAlpha > 0.02) {
      ctx.strokeStyle = palette.rim
        ? withAlpha(palette.rim, rimAlpha)
        : shadeColor(palette.top ?? palette.base, 1.7, rimAlpha);
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      // Northwest arc (from West π to North-East -0.25π)
      ctx.ellipse(pTop.x, pTop.y, topRx - 0.4, Math.max(0.4, topRy - 0.3), 0, Math.PI * 0.92, Math.PI * 1.72);
      ctx.stroke();
    }
  }

  ctx.restore();
}

/**
 * Draws a grounded ambient-occlusion contact shadow plus a fixed NW->SE cast shadow on z = 0.
 * Cast shadow ALWAYS falls toward (+dx, +dy) and never rotates its light angle with unit yaw.
 */
export function drawGroundShadow(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  radiusX: number,
  radiusY: number,
  height: number,
  options?: ShadowOptions
): void {
  const opacity = options?.opacity ?? 0.42;
  const yaw = options?.yaw ?? 0;
  const localX = options?.localX ?? 0;
  const localY = options?.localY ?? 0;
  const elevation = options?.elevation ?? 0;

  const basePos = projectIso(localX, localY, 0, yaw, cx, cy);

  // Fixed NW -> SE cast shadow offset on z = 0 (clamped to keep silhouettes balanced)
  const effectiveH = Math.min(34, height * 0.55 + elevation * 0.85);
  const castDx = effectiveH * SHADOW_SLOPE_X * 0.68;
  const castDy = effectiveH * SHADOW_SLOPE_Y * OBLIQUE_Y_SCALE * 0.68;

  // Hovering entities cast softer, slightly tighter shadows
  const hoverFade = Math.max(0.55, 1 - elevation * 0.032);
  const contactAlpha = opacity * 0.72 * hoverFade;
  const castAlpha = opacity * 0.56 * hoverFade;

  ctx.save();

  if (options?.poly2D && options.poly2D.length >= 3) {
    const poly = options.poly2D;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);

    // 1. Fixed NW -> SE projected polygon cast shadow
    ctx.beginPath();
    for (let i = 0; i < poly.length; i++) {
      const lx = poly[i].x + localX;
      const ly = poly[i].y + localY;
      const rx = lx * cosY - ly * sinY;
      const ry = lx * sinY + ly * cosY;
      const sx = cx + rx + castDx;
      const sy = cy + ry * OBLIQUE_Y_SCALE + castDy;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fillStyle = `rgba(6, 9, 16, ${castAlpha.toFixed(3)})`;
    ctx.fill();

    // 2. Tight contact shadow right under footprint (only if near ground)
    if (elevation < 3) {
      ctx.beginPath();
      for (let i = 0; i < poly.length; i++) {
        const lx = poly[i].x * 1.04 + localX;
        const ly = poly[i].y * 1.04 + localY;
        const rx = lx * cosY - ly * sinY;
        const ry = lx * sinY + ly * cosY;
        const sx = cx + rx + castDx * 0.16;
        const sy = cy + ry * OBLIQUE_Y_SCALE + castDy * 0.16;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
      ctx.fillStyle = `rgba(4, 7, 13, ${contactAlpha.toFixed(3)})`;
      ctx.fill();
    }
  } else {
    const rx = Math.max(2, radiusX);
    const ry = Math.max(1.5, radiusY * OBLIQUE_Y_SCALE);

    // 1. Cast shadow shifted down-right (+castDx, +castDy)
    const castCx = basePos.x + castDx;
    const castCy = basePos.y + castDy;
    const grad = ctx.createRadialGradient(castCx, castCy, rx * 0.15, castCx, castCy, rx * 1.25);
    grad.addColorStop(0, `rgba(5, 8, 15, ${(castAlpha * 1.15).toFixed(3)})`);
    grad.addColorStop(0.7, `rgba(5, 8, 15, ${(castAlpha * 0.72).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(5, 8, 15, 0)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(castCx, castCy, rx * 1.16, ry * 1.16, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. Ground contact AO ellipse directly beneath the object
    ctx.fillStyle = `rgba(4, 7, 13, ${contactAlpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(
      basePos.x + castDx * 0.18,
      basePos.y + castDy * 0.18,
      rx * (elevation > 2 ? 0.85 : 1.02),
      ry * (elevation > 2 ? 0.85 : 1.02),
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draws a faceted 3D pyramid/spire from a 2D base polygon at `zBottom`
 * converging to a 3D apex `(apexX, apexY, zTop)` with directional NW sun shading.
 */
export function drawIsoSpire(
  ctx: Ctx2D,
  poly2D: readonly Vec2[],
  zBottom: number,
  apexX: number,
  apexY: number,
  zTop: number,
  yaw: number,
  palette: IsoPalette,
  cx: number,
  cy: number,
  outlineWidth = 0.85
): void {
  const n = poly2D.length;
  if (n < 3) return;

  const basePts: ProjectedPoint[] = new Array(n);
  const worldXY: Vec2[] = new Array(n);
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);

  for (let i = 0; i < n; i++) {
    const rx = poly2D[i].x * cosY - poly2D[i].y * sinY;
    const ry = poly2D[i].x * sinY + poly2D[i].y * cosY;
    worldXY[i] = { x: rx, y: ry };
    basePts[i] = {
      x: cx + rx,
      y: cy + ry * OBLIQUE_Y_SCALE - zBottom,
      rx,
      ry,
      z: zBottom,
    };
  }

  const apex = projectIso(apexX, apexY, zTop, yaw, cx, cy);
  const area = signedArea2D(worldXY);
  const windingSign = area >= 0 ? 1 : -1;
  const height = Math.max(0.5, zTop - zBottom);

  interface SpireFace {
    i: number;
    j: number;
    midRy: number;
    ndotl: number;
    rimDot: number;
  }

  const faces: SpireFace[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = worldXY[j].x - worldXY[i].x;
    const dy = worldXY[j].y - worldXY[i].y;
    const edgeLen = Math.hypot(dx, dy);
    if (edgeLen < 1e-4) continue;

    const nx = (windingSign * dy) / edgeLen;
    const ny = (-windingSign * dx) / edgeLen;
    const midX = (worldXY[i].x + worldXY[j].x) * 0.5;
    const midY = (worldXY[i].y + worldXY[j].y) * 0.5;
    const horizDist = Math.hypot(apex.rx - midX, apex.ry - midY);
    const nz = horizDist / Math.max(1, height);
    const len = Math.hypot(nx, ny, nz);

    // Camera visibility check for sloped face (camera direction ≈ (0, 0.8, 0.6))
    const viewDot = (ny * 0.8 + nz * 0.6) / len;
    if (viewDot > -0.05) {
      const ndotl = (nx * SUN_DIR.x + ny * SUN_DIR.y + nz * SUN_DIR.z) / len;
      const rimDot = nx * SUN_DIR.x + ny * SUN_DIR.y;
      faces.push({
        i,
        j,
        midRy: (basePts[i].ry + basePts[j].ry + apex.ry) / 3,
        ndotl,
        rimDot,
      });
    }
  }

  faces.sort((a, b) => a.midRy - b.midRy);
  const outlineColor = palette.outline ?? shadeColor(palette.base, 0.24, 0.88);

  ctx.save();
  ctx.lineJoin = 'round';
  for (const f of faces) {
    const t = Math.max(0, Math.min(1, (f.ndotl + 0.55) / 1.35));
    const fill = shadeColor(palette.base, 0.36 + t * 0.92);

    ctx.beginPath();
    ctx.moveTo(basePts[f.i].x, basePts[f.i].y);
    ctx.lineTo(basePts[f.j].x, basePts[f.j].y);
    ctx.lineTo(apex.x, apex.y);
    ctx.closePath();

    ctx.fillStyle = fill;
    ctx.fill();
    if (outlineWidth > 0) {
      ctx.strokeStyle = outlineColor;
      ctx.lineWidth = outlineWidth;
      ctx.stroke();
    }

    if (f.rimDot > 0.22) {
      ctx.strokeStyle = palette.rim
        ? withAlpha(palette.rim, 0.72)
        : shadeColor(palette.base, 1.65, 0.72);
      ctx.lineWidth = 0.95;
      ctx.beginPath();
      ctx.moveTo(basePts[f.i].x, basePts[f.i].y);
      ctx.lineTo(apex.x, apex.y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Draws a 3D projected structural beam / limb / barrel between two local 3D points
 * with dark outline and NW top specular highlight.
 */
export function drawIsoStrut(
  ctx: Ctx2D,
  a: Vec3,
  b: Vec3,
  width: number,
  yaw: number,
  color: string,
  cx: number,
  cy: number,
  highlightColor?: string
): void {
  const pa = projectIso(a.x, a.y, a.z, yaw, cx, cy);
  const pb = projectIso(b.x, b.y, b.z, yaw, cx, cy);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Dark silhouette casing
  ctx.strokeStyle = shadeColor(color, 0.25, 0.92);
  ctx.lineWidth = width + 1.5;
  ctx.beginPath();
  ctx.moveTo(pa.x, pa.y);
  ctx.lineTo(pb.x, pb.y);
  ctx.stroke();

  // Mid-tone metallic/chitin body
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(pa.x, pa.y);
  ctx.lineTo(pb.x, pb.y);
  ctx.stroke();

  // Subtle NW upper specular highlight
  if (width >= 1.8) {
    ctx.strokeStyle = highlightColor ?? shadeColor(color, 1.5, 0.65);
    ctx.lineWidth = Math.max(0.8, width * 0.34);
    ctx.beginPath();
    ctx.moveTo(pa.x - 0.5, pa.y - 0.6);
    ctx.lineTo(pb.x - 0.5, pb.y - 0.6);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draws an isometric horizontal ring at height `z` (for hover thrusters, Aether halos, or ground trims).
 */
export function drawIsoRing(
  ctx: Ctx2D,
  localX: number,
  localY: number,
  radius: number,
  z: number,
  yaw: number,
  color: string,
  lineWidth: number,
  cx: number,
  cy: number,
  glowAlpha = 0.45,
  dashed = false
): void {
  const p = projectIso(localX, localY, z, yaw, cx, cy);
  const rx = Math.max(1, radius);
  const ry = Math.max(0.8, radius * OBLIQUE_Y_SCALE);

  ctx.save();
  if (glowAlpha > 0) {
    ctx.strokeStyle = withAlpha(color, glowAlpha);
    ctx.lineWidth = lineWidth + 3.2;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  if (dashed) ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

/** Convenience generator for a centered 2D rectangle (optionally chamfered) */
export function makeRectPoly(
  width: number,
  depth: number,
  centerX = 0,
  centerY = 0,
  chamfer = 0
): Vec2[] {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const c = Math.min(chamfer, hw * 0.45, hd * 0.45);
  if (c <= 0.01) {
    return [
      { x: centerX - hw, y: centerY - hd },
      { x: centerX + hw, y: centerY - hd },
      { x: centerX + hw, y: centerY + hd },
      { x: centerX - hw, y: centerY + hd },
    ];
  }
  return [
    { x: centerX - hw + c, y: centerY - hd },
    { x: centerX + hw - c, y: centerY - hd },
    { x: centerX + hw, y: centerY - hd + c },
    { x: centerX + hw, y: centerY + hd - c },
    { x: centerX + hw - c, y: centerY + hd },
    { x: centerX - hw + c, y: centerY + hd },
    { x: centerX - hw, y: centerY + hd - c },
    { x: centerX - hw, y: centerY - hd + c },
  ];
}

/** Convenience generator for a regular N-gon centered at (centerX, centerY) */
export function makeRegularPoly(
  radius: number,
  sides: number,
  centerX = 0,
  centerY = 0,
  stretchX = 1,
  phaseOffset = 0
): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i < sides; i++) {
    const a = phaseOffset + (i / sides) * Math.PI * 2;
    pts.push({
      x: centerX + Math.cos(a) * radius * stretchX,
      y: centerY + Math.sin(a) * radius,
    });
  }
  return pts;
}
