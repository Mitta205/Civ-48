import { CoreBase } from '../dna/genomeTypes';
import { GameMap, ResourceNode, TILE_SIZE, TileType } from '../engine/mapGen';

export type RenderSurface = OffscreenCanvas | HTMLCanvasElement;
type SurfaceContext2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

export interface ViewBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface TerraformBuildingSource {
  id: number | string;
  x: number;
  y: number;
  dominantBase: CoreBase;
  teamColor?: string;
  radiusTiles?: number;
  completed?: boolean;
}

/** Fixed NW -> SE sun vector from SPEC_VISUAL_OVERHAUL.md */
const SUN_X = -0.55;
const SUN_Y = -0.65;
const CLIFF_HEIGHT = 14;

// ============================================================================
// Surface & Deterministic Math Utilities
// ============================================================================

function createRenderSurface(width: number, height: number): {
  canvas: RenderSurface;
  ctx: SurfaceContext2D;
} {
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
    throw new Error('Failed to acquire 2D rendering context for terrain surface.');
  }
  return { canvas, ctx };
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash1D(n: number): number {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const n00 = hash2D(xi, yi, seed);
  const n10 = hash2D(xi + 1, yi, seed);
  const n01 = hash2D(xi, yi + 1, seed);
  const n11 = hash2D(xi + 1, yi + 1, seed);
  const nx0 = n00 + (n10 - n00) * u;
  const nx1 = n01 + (n11 - n01) * u;
  return nx0 + (nx1 - nx0) * v;
}

function fbm2D(x: number, y: number, seed: number): number {
  return (
    valueNoise2D(x, y, seed) * 0.56 +
    valueNoise2D(x * 2.03 + 13.1, y * 2.03 - 7.4, seed + 31) * 0.29 +
    valueNoise2D(x * 4.11 - 5.7, y * 4.11 + 19.3, seed + 89) * 0.15
  );
}

function mapSeedFromMap(map: GameMap): number {
  let h = (map.width * 73856093) ^ (map.height * 19349663);
  const step = Math.max(1, Math.floor(map.variant.length / 64));
  for (let i = 0; i < map.variant.length; i += step) {
    h = Math.imul(h ^ map.variant[i], 16777619);
  }
  return h >>> 0;
}

function tileAt(map: GameMap, tx: number, ty: number): TileType {
  const cx = clamp(tx, 0, map.width - 1);
  const cy = clamp(ty, 0, map.height - 1);
  return map.tiles[cy * map.width + cx] as TileType;
}

// ============================================================================
// 1. Organic Terrain Baker (Sub-tile Biome Blending, Coasts & 2.5D Cliffs)
// ============================================================================

function blurFieldSeparable(
  src: Float32Array,
  width: number,
  height: number,
  passes: number
): Float32Array {
  let curr = new Float32Array(src);
  let next = new Float32Array(src.length);

  for (let p = 0; p < passes; p++) {
    // Horizontal 5-tap Gaussian [1, 4, 6, 4, 1] / 16
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const xm2 = x > 1 ? x - 2 : 0;
        const xm1 = x > 0 ? x - 1 : 0;
        const xp1 = x < width - 1 ? x + 1 : width - 1;
        const xp2 = x < width - 2 ? x + 2 : width - 1;
        next[row + x] =
          (curr[row + xm2] +
            curr[row + xm1] * 4 +
            curr[row + x] * 6 +
            curr[row + xp1] * 4 +
            curr[row + xp2]) *
          0.0625;
      }
    }
    // Vertical 5-tap Gaussian
    for (let y = 0; y < height; y++) {
      const ym2 = (y > 1 ? y - 2 : 0) * width;
      const ym1 = (y > 0 ? y - 1 : 0) * width;
      const y0 = y * width;
      const yp1 = (y < height - 1 ? y + 1 : height - 1) * width;
      const yp2 = (y < height - 2 ? y + 2 : height - 1) * width;
      for (let x = 0; x < width; x++) {
        curr[y0 + x] =
          (next[ym2 + x] +
            next[ym1 + x] * 4 +
            next[y0 + x] * 6 +
            next[yp1 + x] * 4 +
            next[yp2 + x]) *
          0.0625;
      }
    }
  }
  return curr;
}

function sampleFieldBilinear(
  field: Float32Array,
  width: number,
  height: number,
  fx: number,
  fy: number
): number {
  const x = clamp(fx - 0.5, 0, width - 1.0001);
  const y = clamp(fy - 0.5, 0, height - 1.0001);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const tx = x - x0;
  const ty = y - y0;
  const r0 = y0 * width;
  const r1 = y1 * width;
  const a = field[r0 + x0] + (field[r0 + x1] - field[r0 + x0]) * tx;
  const b = field[r1 + x0] + (field[r1 + x1] - field[r1 + x0]) * tx;
  return a + (b - a) * ty;
}

function renderSubTileBiomeBase(
  targetCtx: SurfaceContext2D,
  map: GameMap,
  seed: number
): void {
  const { width, height, pixelWidth, pixelHeight } = map;
  const sampleStep = 4; // 8x8 smooth samples per 32px tile
  const sw = Math.ceil(pixelWidth / sampleStep);
  const sh = Math.ceil(pixelHeight / sampleStep);

  const rawWater = new Float32Array(width * height);
  const rawForest = new Float32Array(width * height);
  const rawDirt = new Float32Array(width * height);
  const rawRock = new Float32Array(width * height);

  for (let i = 0; i < map.tiles.length; i++) {
    const t = map.tiles[i] as TileType;
    if (t === TileType.Water) rawWater[i] = 1;
    else if (t === TileType.ForestFloor) rawForest[i] = 1;
    else if (t === TileType.Dirt) rawDirt[i] = 1;
    else if (t === TileType.Rock) {
      rawRock[i] = 1;
      rawDirt[i] = 0.55; // rocky scree base under plateaus
    }
  }

  const waterBlur = blurFieldSeparable(rawWater, width, height, 2);
  const deepWaterBlur = blurFieldSeparable(rawWater, width, height, 5);
  const forestBlur = blurFieldSeparable(rawForest, width, height, 1);
  const dirtBlur = blurFieldSeparable(rawDirt, width, height, 1);
  const rockHalo = blurFieldSeparable(rawRock, width, height, 1);

  const { canvas: lowCanvas, ctx: lowCtx } = createRenderSurface(sw, sh);
  const img = lowCtx.createImageData(sw, sh);
  const data = img.data;
  const invTile = sampleStep / map.tileSize;

  for (let py = 0; py < sh; py++) {
    const ty = (py + 0.5) * invTile;
    for (let px = 0; px < sw; px++) {
      const tx = (px + 0.5) * invTile;

      // Subtle organic domain warp breaks any 32px tile boundary alignment
      const warpX = (valueNoise2D(tx * 0.55 + 4.2, ty * 0.55 - 2.1, seed + 11) - 0.5) * 0.48;
      const warpY = (valueNoise2D(tx * 0.55 - 8.7, ty * 0.55 + 5.9, seed + 23) - 0.5) * 0.48;

      const wtx = tx + warpX;
      const wty = ty + warpY;

      const wRaw = sampleFieldBilinear(waterBlur, width, height, tx + warpX * 0.45, ty + warpY * 0.45);
      const wDeep = sampleFieldBilinear(deepWaterBlur, width, height, tx, ty);
      const forestW = sampleFieldBilinear(forestBlur, width, height, wtx, wty);
      const dirtW = sampleFieldBilinear(dirtBlur, width, height, wtx, wty);
      const rockSoilW = sampleFieldBilinear(rockHalo, width, height, tx, ty);

      const macro = fbm2D(tx * 0.19, ty * 0.19, seed + 101);
      const micro = valueNoise2D(tx * 1.35, ty * 1.35, seed + 211);
      const fine = hash2D(px, py, seed + 307);

      // Coastline threshold with organic perturbation
      const coastVal = wRaw + (macro - 0.5) * 0.11 + (micro - 0.5) * 0.04;

      // --- Land Biome Composition (Relic Bronze & Biogenetic earthy palette) ---
      // Base sunlit olive meadow
      let r = lerp(69, 96, macro) + (micro - 0.5) * 14;
      let g = lerp(93, 118, macro) + (micro - 0.5) * 15;
      let b = lerp(55, 68, macro) + (micro - 0.5) * 10;

      // Warm golden-sage dry grass mottling
      const dryPatch = smoothstep(0.56, 0.82, fbm2D(tx * 0.27 + 40, ty * 0.27 - 19, seed + 149));
      r = lerp(r, 114, dryPatch * 0.36);
      g = lerp(g, 116, dryPatch * 0.32);
      b = lerp(b, 69, dryPatch * 0.34);

      // Forest floor moss & deep pine humus
      const fBlend = smoothstep(0.14, 0.72, forestW + (macro - 0.5) * 0.16);
      if (fBlend > 0.001) {
        const mossTone = smoothstep(0.35, 0.75, micro);
        const fr = lerp(41, 61, mossTone) + (macro - 0.5) * 10;
        const fg = lerp(66, 92, mossTone) + (macro - 0.5) * 12;
        const fb = lerp(41, 51, mossTone) + (macro - 0.5) * 8;
        r = lerp(r, fr, fBlend);
        g = lerp(g, fg, fBlend);
        b = lerp(b, fb, fBlend);
      }

      // Warm compacted ochre-loam dirt
      const dBlend = smoothstep(0.14, 0.74, dirtW + (macro - 0.5) * 0.15);
      if (dBlend > 0.001) {
        const dr = lerp(114, 141, macro) + (micro - 0.5) * 16;
        const dg = lerp(96, 118, macro) + (micro - 0.5) * 13;
        const db = lerp(69, 86, macro) + (micro - 0.5) * 10;
        r = lerp(r, dr, dBlend);
        g = lerp(g, dg, dBlend);
        b = lerp(b, db, dBlend);
      }

      // Subtly cooler slate gravel around rock bases
      if (rockSoilW > 0.05) {
        const rs = smoothstep(0.08, 0.65, rockSoilW) * 0.45;
        r = lerp(r, 86, rs);
        g = lerp(g, 83, rs);
        b = lerp(b, 74, rs);
      }

      // --- Smooth Autotiled Sandy Beach & Turquoise Coastal Water ---
      if (coastVal > 0.12) {
        // Golden sandy beach belt (coastVal ~ 0.14 .. 0.49)
        const beachBlend = smoothstep(0.14, 0.34, coastVal);
        const sandR = lerp(176, 198, macro) + (micro - 0.5) * 14;
        const sandG = lerp(153, 174, macro) + (micro - 0.5) * 12;
        const sandB = lerp(112, 128, macro) + (micro - 0.5) * 10;
        r = lerp(r, sandR, beachBlend * 0.92);
        g = lerp(g, sandG, beachBlend * 0.92);
        b = lerp(b, sandB, beachBlend * 0.92);

        // Damp dark wet sand right at the shoreline (coastVal ~ 0.39 .. 0.50)
        const wetBand = smoothstep(0.37, 0.47, coastVal) * (1 - smoothstep(0.47, 0.53, coastVal));
        r = lerp(r, sandR * 0.68, wetBand * 0.62);
        g = lerp(g, sandG * 0.66, wetBand * 0.62);
        b = lerp(b, sandB * 0.64, wetBand * 0.62);

        // Water surface transition (coastVal >= 0.475)
        if (coastVal > 0.465) {
          const waterMask = smoothstep(0.465, 0.525, coastVal);
          const depth = clamp(
            smoothstep(0.48, 0.92, coastVal * 0.55 + wDeep * 0.52) + (macro - 0.5) * 0.1,
            0,
            1
          );

          // Shallow luminous turquoise -> mid teal -> deep ocean slate
          let wr: number;
          let wg: number;
          let wb: number;
          if (depth < 0.45) {
            const t = depth / 0.45;
            wr = lerp(84, 38, t);
            wg = lerp(172, 126, t);
            wb = lerp(164, 134, t);
          } else {
            const t = (depth - 0.45) / 0.55;
            wr = lerp(38, 17, t);
            wg = lerp(126, 54, t);
            wb = lerp(134, 72, t);
          }

          // Subtle submerged seabed caustics in shallow water
          const caustic = smoothstep(0.62, 0.88, micro) * (1 - depth) * 0.22;
          wr += caustic * 55;
          wg += caustic * 62;
          wb += caustic * 50;

          // Subtle shore foam lip right along waterline
          const foam = smoothstep(0.485, 0.508, coastVal) * (1 - smoothstep(0.508, 0.545, coastVal));
          wr = lerp(wr, 218, foam * 0.42);
          wg = lerp(wg, 236, foam * 0.42);
          wb = lerp(wb, 232, foam * 0.42);

          r = lerp(r, wr, waterMask);
          g = lerp(g, wg, waterMask);
          b = lerp(b, wb, waterMask);
        }
      }

      // Fine organic grain modulation
      const grain = (fine - 0.5) * 7.5;
      const idx = (py * sw + px) * 4;
      data[idx] = clamp(Math.round(r + grain), 0, 255);
      data[idx + 1] = clamp(Math.round(g + grain), 0, 255);
      data[idx + 2] = clamp(Math.round(b + grain * 0.85), 0, 255);
      data[idx + 3] = 255;
    }
  }

  lowCtx.putImageData(img, 0, 0);

  targetCtx.save();
  targetCtx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in targetCtx) {
    targetCtx.imageSmoothingQuality = 'high';
  }
  targetCtx.drawImage(lowCanvas, 0, 0, pixelWidth, pixelHeight);
  targetCtx.restore();
}

function overlayOrganicGrain(ctx: SurfaceContext2D, map: GameMap, seed: number): void {
  const tileDim = 256;
  const { canvas: grainCanvas, ctx: gCtx } = createRenderSurface(tileDim, tileDim);
  const img = gCtx.createImageData(tileDim, tileDim);
  const d = img.data;

  for (let y = 0; y < tileDim; y++) {
    for (let x = 0; x < tileDim; x++) {
      const n = hash2D(x, y, seed + 521);
      const idx = (y * tileDim + x) * 4;
      if (n > 0.66) {
        d[idx] = 238;
        d[idx + 1] = 228;
        d[idx + 2] = 198;
        d[idx + 3] = Math.floor((n - 0.66) * 34);
      } else if (n < 0.34) {
        d[idx] = 18;
        d[idx + 1] = 22;
        d[idx + 2] = 16;
        d[idx + 3] = Math.floor((0.34 - n) * 42);
      }
    }
  }
  gCtx.putImageData(img, 0, 0);

  const pattern = ctx.createPattern(grainCanvas, 'repeat');
  if (pattern) {
    ctx.save();
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, map.pixelWidth, map.pixelHeight);
    ctx.restore();
  }
}

function drawWornLooproutePaths(ctx: SurfaceContext2D, map: GameMap, seed: number): void {
  if (map.spawns.length === 0) return;

  const midX = map.pixelWidth * 0.5;
  const midY = map.pixelHeight * 0.5;

  const routes: Array<{ x0: number; y0: number; x1: number; y1: number; routeSeed: number }> = [];
  for (let i = 0; i < map.spawns.length; i++) {
    const s = map.spawns[i];
    const next = map.spawns[(i + 1) % map.spawns.length];
    routes.push({ x0: s.x, y0: s.y, x1: midX, y1: midY, routeSeed: seed + i * 97 + 13 });
    if (map.spawns.length > 1) {
      routes.push({ x0: s.x, y0: s.y, x1: next.x, y1: next.y, routeSeed: seed + i * 131 + 59 });
    }
  }

  ctx.save();
  for (const route of routes) {
    const dx = route.x1 - route.x0;
    const dy = route.y1 - route.y0;
    const len = Math.hypot(dx, dy);
    if (len < 16) continue;
    const nx = -dy / len;
    const ny = dx / len;
    const steps = Math.ceil(len / 9);

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const envelope = Math.sin(t * Math.PI);
      const wander = (valueNoise2D(t * 7.5, route.routeSeed * 0.01, route.routeSeed) - 0.5) * 34 * envelope;
      const px = route.x0 + dx * t + nx * wander;
      const py = route.y0 + dy * t + ny * wander;

      const tx = Math.floor(px / map.tileSize);
      const ty = Math.floor(py / map.tileSize);
      const tile = tileAt(map, tx, ty);
      if (tile === TileType.Water || tile === TileType.Rock) continue;

      // Also avoid painting sand trails directly onto water margins
      let nearWater = false;
      for (let oy = -1; oy <= 1 && !nearWater; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (tileAt(map, tx + ox, ty + oy) === TileType.Water) {
            nearWater = true;
            break;
          }
        }
      }
      if (nearWater) continue;

      const jitter = (hash2D(s, route.routeSeed, seed + 77) - 0.5) * 4;
      const rOuter = 17 + jitter;

      // Soft dusty verge
      ctx.fillStyle = 'rgba(136, 117, 84, 0.085)';
      ctx.beginPath();
      ctx.arc(px, py, rOuter, 0, Math.PI * 2);
      ctx.fill();

      // Compacted warm trail core
      ctx.fillStyle = 'rgba(154, 132, 95, 0.13)';
      ctx.beginPath();
      ctx.arc(px + jitter * 0.3, py - jitter * 0.2, 9.5 + jitter * 0.4, 0, Math.PI * 2);
      ctx.fill();

      // Subtle twin worn ruts
      ctx.fillStyle = 'rgba(92, 76, 52, 0.095)';
      ctx.beginPath();
      ctx.arc(px + nx * 4.2, py + ny * 4.2, 2.8, 0, Math.PI * 2);
      ctx.arc(px - nx * 4.2, py - ny * 4.2, 2.8, 0, Math.PI * 2);
      ctx.fill();

      // Occasional tiny pebbles along trail shoulders
      const pebbleRoll = hash2D(s + 31, route.routeSeed, seed + 19);
      if (pebbleRoll > 0.72) {
        const side = pebbleRoll > 0.86 ? 1 : -1;
        const pbx = px + nx * side * (11 + (pebbleRoll * 17) % 6);
        const pby = py + ny * side * (11 + (pebbleRoll * 17) % 6);
        ctx.fillStyle = 'rgba(26, 24, 20, 0.28)';
        ctx.beginPath();
        ctx.ellipse(pbx + 1.1, pby + 1.2, 2.1, 1.3, 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(168, 156, 134, 0.62)';
        ctx.beginPath();
        ctx.ellipse(pbx, pby, 1.9, 1.2, 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

function drawSurfaceMicroDetails(ctx: SurfaceContext2D, map: GameMap, seed: number): void {
  const { width, height, tileSize } = map;

  ctx.save();
  for (let ty = 0; ty < height; ty++) {
    for (let tx = 0; tx < width; tx++) {
      const tile = map.tiles[ty * width + tx] as TileType;
      if (tile === TileType.Water || tile === TileType.Rock) continue;

      // Skip tiles touching water so grass tufts don't grow on wet sand
      const bordersWater =
        tileAt(map, tx - 1, ty) === TileType.Water ||
        tileAt(map, tx + 1, ty) === TileType.Water ||
        tileAt(map, tx, ty - 1) === TileType.Water ||
        tileAt(map, tx, ty + 1) === TileType.Water;

      const baseX = tx * tileSize;
      const baseY = ty * tileSize;
      const v = map.variant[ty * width + tx];

      if (bordersWater) {
        // Beach pebbles & shells along sandy shore
        const count = 1 + (v % 3);
        for (let i = 0; i < count; i++) {
          const rx = baseX + hash2D(tx * 5 + i, ty * 5, seed + 401) * tileSize;
          const ry = baseY + hash2D(tx * 5, ty * 5 + i, seed + 409) * tileSize;
          const pr = 1.2 + hash2D(tx + i, ty + i, seed + 419) * 1.8;
          ctx.fillStyle = 'rgba(42, 34, 22, 0.24)';
          ctx.beginPath();
          ctx.ellipse(rx + 1, ry + 1, pr, pr * 0.65, 0.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = i % 2 === 0 ? 'rgba(186, 174, 148, 0.58)' : 'rgba(136, 122, 98, 0.52)';
          ctx.beginPath();
          ctx.ellipse(rx, ry, pr, pr * 0.65, 0.2, 0, Math.PI * 2);
          ctx.fill();
        }
        continue;
      }

      if (tile === TileType.Grass) {
        // Grass tufts (graspollen) with tiny SE ground shadow + NW sunlit tips
        const tufts = 1 + (v % 3);
        for (let i = 0; i < tufts; i++) {
          const h1 = hash2D(tx * 7 + i, ty * 7, seed + 601);
          const h2 = hash2D(tx * 7, ty * 7 + i, seed + 607);
          const gx = baseX + 4 + h1 * (tileSize - 8);
          const gy = baseY + 5 + h2 * (tileSize - 9);
          const blades = 3 + ((v + i) % 3);

          // Micro shadow toward SE
          ctx.fillStyle = 'rgba(20, 30, 16, 0.22)';
          ctx.beginPath();
          ctx.ellipse(gx + 1.5, gy + 1.2, 3.8, 1.7, 0.15, 0, Math.PI * 2);
          ctx.fill();

          for (let b = 0; b < blades; b++) {
            const spread = (b / (blades - 1) - 0.5) * 6.4;
            const bh = 3.8 + hash2D(tx + b, ty + i, seed + 613) * 3.4;
            ctx.strokeStyle = b === 0 ? 'rgba(138, 168, 92, 0.58)' : 'rgba(92, 124, 66, 0.52)';
            ctx.lineWidth = 1.05;
            ctx.beginPath();
            ctx.moveTo(gx + spread * 0.35, gy);
            ctx.quadraticCurveTo(gx + spread * 0.7, gy - bh * 0.55, gx + spread, gy - bh);
            ctx.stroke();
          }
        }

        // Occasional small meadow stone
        if (v > 218) {
          const sx = baseX + 6 + hash2D(tx, ty, seed + 641) * 20;
          const sy = baseY + 6 + hash2D(tx, ty, seed + 643) * 20;
          ctx.fillStyle = 'rgba(20, 24, 18, 0.26)';
          ctx.beginPath();
          ctx.ellipse(sx + 1.3, sy + 1.3, 2.7, 1.7, 0.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(138, 134, 122, 0.64)';
          ctx.beginPath();
          ctx.ellipse(sx, sy, 2.5, 1.5, 0.2, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (tile === TileType.ForestFloor) {
        // Soft moss cushions & woodland leaf litter
        const patches = 1 + (v % 2);
        for (let i = 0; i < patches; i++) {
          const mx = baseX + 5 + hash2D(tx * 3 + i, ty, seed + 701) * 22;
          const my = baseY + 5 + hash2D(tx, ty * 3 + i, seed + 709) * 22;
          const rx = 4.2 + hash2D(tx + i, ty, seed + 719) * 4.5;
          const ry = rx * 0.62;
          ctx.fillStyle = 'rgba(22, 38, 22, 0.22)';
          ctx.beginPath();
          ctx.ellipse(mx + 1, my + 1, rx, ry, 0.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(72, 110, 56, 0.34)';
          ctx.beginPath();
          ctx.ellipse(mx, my, rx * 0.88, ry * 0.88, 0.2, 0, Math.PI * 2);
          ctx.fill();
        }
        // Subtle tiny woodland fern frond
        if (v < 85) {
          const fx = baseX + 8 + hash2D(tx, ty, seed + 733) * 16;
          const fy = baseY + 8 + hash2D(tx, ty, seed + 739) * 16;
          ctx.strokeStyle = 'rgba(84, 124, 62, 0.44)';
          ctx.lineWidth = 1.1;
          for (let a = 0; a < 4; a++) {
            const ang = (a / 4) * Math.PI * 2 + (v % 7) * 0.3;
            ctx.beginPath();
            ctx.moveTo(fx, fy);
            ctx.lineTo(fx + Math.cos(ang) * 4.8, fy + Math.sin(ang) * 3.1);
            ctx.stroke();
          }
        }
      } else if (tile === TileType.Dirt) {
        // Small sunlit pebbles & earthen flecks
        const stones = 2 + (v % 3);
        for (let i = 0; i < stones; i++) {
          const sx = baseX + 3 + hash2D(tx * 5 + i, ty, seed + 809) * 26;
          const sy = baseY + 3 + hash2D(tx, ty * 5 + i, seed + 811) * 26;
          const r = 1.1 + hash2D(tx + i, ty + i, seed + 821) * 1.9;
          ctx.fillStyle = 'rgba(34, 26, 18, 0.25)';
          ctx.beginPath();
          ctx.ellipse(sx + 1.1, sy + 1.1, r, r * 0.65, 0.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = i % 2 === 0 ? 'rgba(164, 146, 118, 0.56)' : 'rgba(116, 100, 78, 0.54)';
          ctx.beginPath();
          ctx.ellipse(sx, sy, r, r * 0.65, 0.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  // Rooted soil beds beneath resource clusters so nodes feel embedded in the earth
  for (const res of map.resources) {
    if (res.kind === 'timber') {
      const grad = ctx.createRadialGradient(res.x, res.y + 1, 2, res.x, res.y + 1, 18);
      grad.addColorStop(0, 'rgba(24, 38, 22, 0.42)');
      grad.addColorStop(0.6, 'rgba(34, 52, 28, 0.18)');
      grad.addColorStop(1, 'rgba(34, 52, 28, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(res.x, res.y + 1, 18, 13, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (res.kind === 'food') {
      const grad = ctx.createRadialGradient(res.x, res.y + 1, 2, res.x, res.y + 1, 18);
      grad.addColorStop(0, 'rgba(72, 54, 24, 0.42)');
      grad.addColorStop(0.6, 'rgba(98, 78, 32, 0.2)');
      grad.addColorStop(1, 'rgba(98, 78, 32, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(res.x, res.y + 1, 18, 12.5, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (res.kind === 'stone') {
      const grad = ctx.createRadialGradient(res.x, res.y + 1, 2, res.x, res.y + 1, 17);
      grad.addColorStop(0, 'rgba(82, 86, 92, 0.44)');
      grad.addColorStop(0.65, 'rgba(116, 120, 126, 0.18)');
      grad.addColorStop(1, 'rgba(116, 120, 126, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(res.x, res.y + 1, 17, 12, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (res.kind === 'ore') {
      const grad = ctx.createRadialGradient(res.x, res.y + 1, 2, res.x, res.y + 1, 17);
      grad.addColorStop(0, 'rgba(42, 40, 38, 0.45)');
      grad.addColorStop(0.65, 'rgba(78, 72, 62, 0.18)');
      grad.addColorStop(1, 'rgba(78, 72, 62, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(res.x, res.y + 1, 17, 12, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const grad = ctx.createRadialGradient(res.x, res.y, 1, res.x, res.y, 19);
      grad.addColorStop(0, 'rgba(26, 78, 92, 0.34)');
      grad.addColorStop(0.55, 'rgba(34, 118, 136, 0.14)');
      grad.addColorStop(1, 'rgba(34, 118, 136, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(res.x, res.y, 19, 13, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// ============================================================================
// 2.5D Elevated Faceted Rock Plateaus (14px Vertical South Cliff Wall)
// ============================================================================

interface Point2D {
  x: number;
  y: number;
}

interface RockEdge {
  p0: Point2D;
  p1: Point2D;
  exposed: boolean;
}

interface RockTileGeometry {
  tx: number;
  ty: number;
  poly: Point2D[];
  edges: RockEdge[];
  centerX: number;
  centerY: number;
  variant: number;
}

function buildRockPlateauGeometry(map: GameMap, seed: number): RockTileGeometry[] {
  const { width, height, tileSize } = map;
  const cw = width + 1;
  const ch = height + 1;
  const cornerX = new Float32Array(cw * ch);
  const cornerY = new Float32Array(cw * ch);

  // Jittered shared corner lattice guarantees zero seams between adjacent rock tiles
  for (let vy = 0; vy < ch; vy++) {
    for (let vx = 0; vx < cw; vx++) {
      const idx = vy * cw + vx;
      const onEdgeX = vx === 0 || vx === width;
      const onEdgeY = vy === 0 || vy === height;
      const jx = onEdgeX ? 0 : (hash2D(vx, vy, seed + 911) - 0.5) * 8.2;
      const jy = onEdgeY ? 0 : (hash2D(vx, vy, seed + 919) - 0.5) * 8.2;
      cornerX[idx] = vx * tileSize + jx;
      cornerY[idx] = vy * tileSize + jy;
    }
  }

  const getCorner = (vx: number, vy: number): Point2D => {
    const idx = vy * cw + vx;
    return { x: cornerX[idx], y: cornerY[idx] };
  };

  const isRock = (tx: number, ty: number): boolean => {
    if (tx < 0 || ty < 0 || tx >= width || ty >= height) return true;
    return map.tiles[ty * width + tx] === TileType.Rock;
  };

  const geoms: RockTileGeometry[] = [];

  for (let ty = 0; ty < height; ty++) {
    for (let tx = 0; tx < width; tx++) {
      if (map.tiles[ty * width + tx] !== TileType.Rock) continue;

      const hasN = isRock(tx, ty - 1);
      const hasE = isRock(tx + 1, ty);
      const hasS = isRock(tx, ty + 1);
      const hasW = isRock(tx - 1, ty);

      const tl = getCorner(tx, ty);
      const tr = getCorner(tx + 1, ty);
      const br = getCorner(tx + 1, ty + 1);
      const bl = getCorner(tx, ty + 1);

      const chamfer = 0.24;
      const lerpPt = (a: Point2D, b: Point2D, t: number): Point2D => ({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      });

      const addFacetedEdge = (
        outVerts: Point2D[],
        outEdges: RockEdge[],
        a: Point2D,
        b: Point2D,
        exposed: boolean,
        edgeHash: number
      ) => {
        if (!exposed) {
          outVerts.push(a);
          outEdges.push({ p0: a, p1: b, exposed: false });
          return;
        }
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len < 12) {
          outVerts.push(a);
          outEdges.push({ p0: a, p1: b, exposed: true });
          return;
        }
        // Outward normal for clockwise polygon in screen space (+Y down)
        const nx = dy / len;
        const ny = -dx / len;
        const offset = (hash1D(edgeHash) - 0.45) * 4.4;
        const mid: Point2D = {
          x: (a.x + b.x) * 0.5 + nx * offset,
          y: (a.y + b.y) * 0.5 + ny * offset,
        };
        outVerts.push(a, mid);
        outEdges.push({ p0: a, p1: mid, exposed: true });
        outEdges.push({ p0: mid, p1: b, exposed: true });
      };

      // Corner bevel points when both orthogonal sides of a corner are exposed
      const bevelTL = !hasN && !hasW;
      const bevelTR = !hasN && !hasE;
      const bevelBR = !hasS && !hasE;
      const bevelBL = !hasS && !hasW;

      const nStart = bevelTL ? lerpPt(tl, tr, chamfer) : tl;
      const nEnd = bevelTR ? lerpPt(tr, tl, chamfer) : tr;
      const eStart = bevelTR ? lerpPt(tr, br, chamfer) : tr;
      const eEnd = bevelBR ? lerpPt(br, tr, chamfer) : br;
      const sStart = bevelBR ? lerpPt(br, bl, chamfer) : br;
      const sEnd = bevelBL ? lerpPt(bl, br, chamfer) : bl;
      const wStart = bevelBL ? lerpPt(bl, tl, chamfer) : bl;
      const wEnd = bevelTL ? lerpPt(tl, bl, chamfer) : tl;

      const poly: Point2D[] = [];
      const edges: RockEdge[] = [];
      const baseHash = tx * 4999 + ty * 1237 + seed;

      // North edge
      addFacetedEdge(poly, edges, nStart, nEnd, !hasN, baseHash + 1);
      if (bevelTR) {
        poly.push(nEnd);
        edges.push({ p0: nEnd, p1: eStart, exposed: true });
      }
      // East edge
      addFacetedEdge(poly, edges, eStart, eEnd, !hasE, baseHash + 2);
      if (bevelBR) {
        poly.push(eEnd);
        edges.push({ p0: eEnd, p1: sStart, exposed: true });
      }
      // South edge
      addFacetedEdge(poly, edges, sStart, sEnd, !hasS, baseHash + 3);
      if (bevelBL) {
        poly.push(sEnd);
        edges.push({ p0: sEnd, p1: wStart, exposed: true });
      }
      // West edge
      addFacetedEdge(poly, edges, wStart, wEnd, !hasW, baseHash + 4);
      if (bevelTL) {
        poly.push(wEnd);
        edges.push({ p0: wEnd, p1: nStart, exposed: true });
      }

      // Build clean ordered polygon vertices from edges
      const cleanPoly = edges.map((e) => e.p0);

      geoms.push({
        tx,
        ty,
        poly: cleanPoly,
        edges,
        centerX: (tl.x + tr.x + br.x + bl.x) * 0.25,
        centerY: (tl.y + tr.y + br.y + bl.y) * 0.25,
        variant: map.variant[ty * width + tx],
      });
    }
  }

  return geoms;
}

function tracePoly(ctx: SurfaceContext2D, pts: Point2D[], dx = 0, dy = 0): void {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x + dx, pts[0].y + dy);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x + dx, pts[i].y + dy);
  }
  ctx.closePath();
}

function drawElevatedRockPlateaus(ctx: SurfaceContext2D, map: GameMap, seed: number): void {
  const geoms = buildRockPlateauGeometry(map, seed);
  if (geoms.length === 0) return;

  ctx.save();

  // Pass 1: Cast drop shadows toward SE (+dx, +dy) onto the terrain beneath
  for (const g of geoms) {
    // Only tiles with at least one exposed edge contribute visible outer shadow
    const hasExposed = g.edges.some((e) => e.exposed);
    if (!hasExposed) continue;

    // Soft penumbra
    tracePoly(ctx, g.poly, 12.5, 13.5);
    ctx.fillStyle = 'rgba(12, 16, 20, 0.20)';
    ctx.fill();

    // Tighter core shadow
    tracePoly(ctx, g.poly, 8.5, 9.5);
    ctx.fillStyle = 'rgba(10, 14, 18, 0.28)';
    ctx.fill();
  }

  // Pass 1b: Talus scree rubble along south & east cliff bases
  for (const g of geoms) {
    for (let ei = 0; ei < g.edges.length; ei++) {
      const e = g.edges[ei];
      if (!e.exposed) continue;
      const dx = e.p1.x - e.p0.x;
      const dy = e.p1.y - e.p0.y;
      const len = Math.hypot(dx, dy);
      if (len < 4) continue;
      const nx = dy / len;
      const ny = -dx / len;
      if (ny < 0.25 && nx < 0.35) continue;

      const pieces = 2 + (g.variant % 2);
      for (let p = 0; p < pieces; p++) {
        const t = (p + 0.3 + hash2D(g.tx + p, g.ty + ei, seed + 941) * 0.4) / pieces;
        const dist = 2.2 + hash2D(g.tx + ei, g.ty + p, seed + 947) * 5.2;
        const rx = lerp(e.p0.x, e.p1.x, t) + nx * dist;
        const ry = lerp(e.p0.y, e.p1.y, t) + ny * dist;
        const rr = 1.6 + hash2D(g.tx * 3 + p, g.ty, seed + 953) * 2.1;

        ctx.fillStyle = 'rgba(16, 18, 22, 0.35)';
        ctx.beginPath();
        ctx.ellipse(rx + 1.4, ry + 1.4, rr, rr * 0.65, 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = p % 2 === 0 ? '#5c5952' : '#47484b';
        ctx.beginPath();
        ctx.ellipse(rx, ry, rr, rr * 0.65, 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Pass 2: 14px Vertical Cliff Walls on all south-facing (and SW/SE beveled) exposed edges
  for (const g of geoms) {
    for (let ei = 0; ei < g.edges.length; ei++) {
      const e = g.edges[ei];
      if (!e.exposed) continue;
      const dx = e.p1.x - e.p0.x;
      const dy = e.p1.y - e.p0.y;
      const len = Math.hypot(dx, dy);
      if (len < 1.5) continue;

      // Clockwise outward normal in screen space
      const nx = dy / len;
      const ny = -dx / len;
      // Only front-facing walls (south-facing hemisphere) are visible in 3/4 oblique view
      if (ny <= 0.06) continue;

      const sunDot = nx * SUN_X + ny * SUN_Y; // negative on south/SE, slightly warmer on SW
      const litFactor = clamp(0.5 + sunDot * 0.62, 0.08, 0.88);
      const toneShift = (hash2D(g.tx + ei, g.ty, seed + 967) - 0.5) * 14;

      const topR = clamp(Math.round(lerp(42, 92, litFactor) + toneShift), 24, 128);
      const topG = clamp(Math.round(lerp(44, 88, litFactor) + toneShift), 26, 124);
      const topB = clamp(Math.round(lerp(50, 82, litFactor) + toneShift * 0.7), 30, 118);

      const botR = Math.max(16, Math.round(topR * 0.62));
      const botG = Math.max(18, Math.round(topG * 0.63));
      const botB = Math.max(22, Math.round(topB * 0.68));

      const grad = ctx.createLinearGradient(
        e.p0.x,
        Math.min(e.p0.y, e.p1.y) - CLIFF_HEIGHT,
        e.p0.x,
        Math.max(e.p0.y, e.p1.y)
      );
      grad.addColorStop(0, `rgb(${topR}, ${topG}, ${topB})`);
      grad.addColorStop(0.55, `rgb(${Math.round(lerp(topR, botR, 0.45))}, ${Math.round(lerp(topG, botG, 0.45))}, ${Math.round(lerp(topB, botB, 0.45))})`);
      grad.addColorStop(1, `rgb(${botR}, ${botG}, ${botB})`);

      ctx.beginPath();
      ctx.moveTo(e.p0.x, e.p0.y - CLIFF_HEIGHT);
      ctx.lineTo(e.p1.x, e.p1.y - CLIFF_HEIGHT);
      ctx.lineTo(e.p1.x, e.p1.y);
      ctx.lineTo(e.p0.x, e.p0.y);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();

      // Subtle vertical facet ridge / fissure line down the cliff wall
      const splitT = 0.35 + hash2D(g.tx, g.ty + ei, seed + 971) * 0.32;
      const sx = lerp(e.p0.x, e.p1.x, splitT);
      const sy = lerp(e.p0.y, e.p1.y, splitT);
      ctx.strokeStyle = 'rgba(16, 18, 24, 0.36)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sx, sy - CLIFF_HEIGHT + 1);
      ctx.lineTo(sx + (splitT - 0.5) * 2.5, sy - 1);
      ctx.stroke();

      // Horizontal rock strata band halfway down the 14px cliff
      const strataOffset = 5.5 + (g.variant % 4) * 0.9;
      ctx.strokeStyle = 'rgba(210, 202, 184, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(e.p0.x, e.p0.y - CLIFF_HEIGHT + strataOffset);
      ctx.lineTo(e.p1.x, e.p1.y - CLIFF_HEIGHT + strataOffset);
      ctx.stroke();

      // Ambient occlusion groove where cliff wall meets ground
      ctx.strokeStyle = 'rgba(12, 14, 18, 0.48)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(e.p0.x, e.p0.y);
      ctx.lineTo(e.p1.x, e.p1.y);
      ctx.stroke();
    }
  }

  // Pass 3: Elevated Plateau Top Surface at z = +14px (y - CLIFF_HEIGHT)
  for (const g of geoms) {
    const shade = (g.variant / 255 - 0.5) * 16;
    const baseR = clamp(Math.round(94 + shade), 72, 118);
    const baseG = clamp(Math.round(92 + shade * 0.95), 72, 114);
    const baseB = clamp(Math.round(86 + shade * 0.8), 68, 108);

    tracePoly(ctx, g.poly, 0, -CLIFF_HEIGHT);
    ctx.fillStyle = `rgb(${baseR}, ${baseG}, ${baseB})`;
    ctx.fill();
    // Tiny seam-filler stroke in exact fill color to prevent subpixel gaps between adjacent rock tiles
    ctx.strokeStyle = `rgb(${baseR}, ${baseG}, ${baseB})`;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Sculpted internal rock slab facet on plateau top
    const cx = g.centerX;
    const cy = g.centerY - CLIFF_HEIGHT;
    const fSize = 6.5 + (g.variant % 6);
    const angle = (g.variant % 12) * 0.52;

    // Lit NW ridge facet
    ctx.fillStyle = 'rgba(182, 176, 158, 0.14)';
    ctx.beginPath();
    ctx.moveTo(cx - fSize, cy - fSize * 0.4);
    ctx.lineTo(cx + Math.cos(angle) * fSize * 0.7, cy - fSize * 0.8);
    ctx.lineTo(cx + fSize * 0.3, cy + fSize * 0.1);
    ctx.closePath();
    ctx.fill();

    // Shaded SE ridge facet
    ctx.fillStyle = 'rgba(26, 28, 34, 0.16)';
    ctx.beginPath();
    ctx.moveTo(cx + fSize * 0.3, cy + fSize * 0.1);
    ctx.lineTo(cx + fSize * 0.9, cy + fSize * 0.55);
    ctx.lineTo(cx - fSize * 0.4, cy + fSize * 0.7);
    ctx.closePath();
    ctx.fill();

    // Occasional hardy highland moss/lichen tuft on rocky crown
    if (g.variant > 205) {
      ctx.fillStyle = 'rgba(86, 112, 68, 0.28)';
      ctx.beginPath();
      ctx.ellipse(cx - 3, cy - 2, 4.5, 2.8, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Pass 4: Faceted Plateau Rim Bevels (Sunlit NW Crest & Crisp Cliff Brow)
  ctx.lineCap = 'round';
  for (const g of geoms) {
    for (const e of g.edges) {
      if (!e.exposed) continue;
      const dx = e.p1.x - e.p0.x;
      const dy = e.p1.y - e.p0.y;
      const len = Math.hypot(dx, dy);
      if (len < 1.5) continue;

      const nx = dy / len;
      const ny = -dx / len;
      const sunDot = nx * SUN_X + ny * SUN_Y;

      if (sunDot > 0.12) {
        // Warm NW sunlit bevel highlight
        ctx.strokeStyle = `rgba(228, 220, 198, ${(0.28 + sunDot * 0.32).toFixed(3)})`;
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.moveTo(e.p0.x, e.p0.y - CLIFF_HEIGHT);
        ctx.lineTo(e.p1.x, e.p1.y - CLIFF_HEIGHT);
        ctx.stroke();
      } else if (ny > 0.08) {
        // Crisp sunlit inner lip just above the 14px cliff drop-off + dark cliff brow edge
        ctx.strokeStyle = 'rgba(216, 208, 186, 0.22)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(e.p0.x, e.p0.y - CLIFF_HEIGHT - 1.2);
        ctx.lineTo(e.p1.x, e.p1.y - CLIFF_HEIGHT - 1.2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(22, 24, 30, 0.56)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(e.p0.x, e.p0.y - CLIFF_HEIGHT);
        ctx.lineTo(e.p1.x, e.p1.y - CLIFF_HEIGHT);
        ctx.stroke();
      } else {
        // Shaded East edge rim
        ctx.strokeStyle = 'rgba(24, 26, 32, 0.38)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(e.p0.x, e.p0.y - CLIFF_HEIGHT);
        ctx.lineTo(e.p1.x, e.p1.y - CLIFF_HEIGHT);
        ctx.stroke();
      }
    }
  }

  ctx.restore();
}

/**
 * Bakes the entire static organic terrain (smooth sub-tile biomes, worn looproutes,
 * sandy beaches, shallow turquoise coastlines, micro-foliage, and elevated 2.5D rock
 * plateaus with 14px south cliff faces) into a single offscreen surface.
 */
export function bakeTerrain(map: GameMap): RenderSurface {
  const seed = mapSeedFromMap(map);
  const { canvas, ctx } = createRenderSurface(map.pixelWidth, map.pixelHeight);

  renderSubTileBiomeBase(ctx, map, seed);
  overlayOrganicGrain(ctx, map, seed);
  drawWornLooproutePaths(ctx, map, seed);
  drawSurfaceMicroDetails(ctx, map, seed);
  drawElevatedRockPlateaus(ctx, map, seed);

  return canvas;
}

export const bakeOrganicTerrain = bakeTerrain;

// ============================================================================
// Animated Coastal Wave & Water Shimmer Helper
// ============================================================================

interface ShoreWaveNode {
  x: number;
  y: number;
  nx: number; // unit vector pointing from water toward shore
  ny: number;
  tx: number; // tangent vector along coast
  ty: number;
  halfLen: number;
  phase: number;
  speed: number;
}

interface WaterGlintNode {
  x: number;
  y: number;
  len: number;
  phase: number;
  speed: number;
}

interface WaterShimmerCache {
  waves: ShoreWaveNode[];
  glints: WaterGlintNode[];
}

const waterShimmerCache = new WeakMap<GameMap, WaterShimmerCache>();

function getOrBuildWaterShimmerCache(map: GameMap): WaterShimmerCache {
  const existing = waterShimmerCache.get(map);
  if (existing) return existing;

  const seed = mapSeedFromMap(map);
  const { width, height, tileSize } = map;
  const waves: ShoreWaveNode[] = [];
  const glints: WaterGlintNode[] = [];

  for (let ty = 0; ty < height; ty++) {
    for (let tx = 0; tx < width; tx++) {
      if (map.tiles[ty * width + tx] !== TileType.Water) continue;

      let landDx = 0;
      let landDy = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (ox === 0 && oy === 0) continue;
          if (tileAt(map, tx + ox, ty + oy) !== TileType.Water) {
            const weight = ox === 0 || oy === 0 ? 1.0 : 0.65;
            landDx += ox * weight;
            landDy += oy * weight;
          }
        }
      }

      const cx = (tx + 0.5) * tileSize;
      const cy = (ty + 0.5) * tileSize;
      const mag = Math.hypot(landDx, landDy);

      if (mag > 0.1) {
        const nx = landDx / mag;
        const ny = landDy / mag;
        const h = hash2D(tx, ty, seed + 1201);
        waves.push({
          x: cx + nx * (tileSize * 0.24),
          y: cy + ny * (tileSize * 0.24),
          nx,
          ny,
          tx: -ny,
          ty: nx,
          halfLen: 9 + h * 7,
          phase: h + (tx * 0.07 + ty * 0.05),
          speed: 0.34 + hash2D(tx, ty, seed + 1213) * 0.12,
        });
      } else {
        // Interior open-water caustic glint
        const roll = hash2D(tx, ty, seed + 1229);
        if (roll > 0.42) {
          glints.push({
            x: cx + (hash2D(tx, ty, seed + 1231) - 0.5) * tileSize * 0.8,
            y: cy + (hash2D(tx, ty, seed + 1237) - 0.5) * tileSize * 0.8,
            len: 5 + roll * 9,
            phase: roll * Math.PI * 2,
            speed: 1.1 + hash2D(tx, ty, seed + 1249) * 0.8,
          });
        }
      }
    }
  }

  const cache: WaterShimmerCache = { waves, glints };
  waterShimmerCache.set(map, cache);
  return cache;
}

/**
 * Renders subtle animated coastal waves lapping onto beaches and gentle sunlit water glints.
 * Uses a per-map WeakMap cache so per-frame cost remains minimal at 60 FPS.
 */
export function drawWaterShimmers(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  map: GameMap,
  timeSec: number,
  viewBounds?: ViewBounds
): void {
  const { waves, glints } = getOrBuildWaterShimmerCache(map);
  if (waves.length === 0 && glints.length === 0) return;

  const pad = 40;
  const hasBounds = viewBounds !== undefined;
  const minX = hasBounds ? viewBounds.minX - pad : -Infinity;
  const maxX = hasBounds ? viewBounds.maxX + pad : Infinity;
  const minY = hasBounds ? viewBounds.minY - pad : -Infinity;
  const maxY = hasBounds ? viewBounds.maxY + pad : Infinity;

  ctx.save();
  ctx.lineCap = 'round';

  // 1. Coastal lapping seafoam waves
  for (let i = 0; i < waves.length; i++) {
    const w = waves[i];
    if (w.x < minX || w.x > maxX || w.y < minY || w.y > maxY) continue;

    const cycle = (timeSec * w.speed + w.phase) % 1;
    const alpha = Math.sin(cycle * Math.PI);
    if (alpha < 0.04) continue;

    // Glide gently from shallow water inward toward the sandy edge
    const travel = -6.5 + cycle * 11.0;
    const mx = w.x + w.nx * travel;
    const my = w.y + w.ny * travel;
    const spread = w.halfLen * (0.78 + cycle * 0.32);

    const x0 = mx - w.tx * spread;
    const y0 = my - w.ty * spread;
    const x1 = mx + w.tx * spread;
    const y1 = my + w.ty * spread;
    const bow = 2.4 * Math.sin(cycle * Math.PI);
    const cpx = mx + w.nx * bow;
    const cpy = my + w.ny * bow;

    // Primary foam arc
    ctx.strokeStyle = `rgba(220, 246, 245, ${(alpha * 0.34).toFixed(3)})`;
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cpx, cpy, x1, y1);
    ctx.stroke();

    // Soft trailing turquoise ripple
    const trailX = mx - w.nx * 4.5;
    const trailY = my - w.ny * 4.5;
    ctx.strokeStyle = `rgba(110, 218, 220, ${(alpha * 0.22).toFixed(3)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(trailX - w.tx * spread * 0.72, trailY - w.ty * spread * 0.72);
    ctx.quadraticCurveTo(
      trailX + w.nx * bow * 0.6,
      trailY + w.ny * bow * 0.6,
      trailX + w.tx * spread * 0.72,
      trailY + w.ty * spread * 0.72
    );
    ctx.stroke();
  }

  // 2. Subtle drifting open-water sunlit glints
  ctx.lineWidth = 1.25;
  for (let i = 0; i < glints.length; i++) {
    const g = glints[i];
    if (g.x < minX || g.x > maxX || g.y < minY || g.y > maxY) continue;

    const pulse = 0.5 + 0.5 * Math.sin(timeSec * g.speed + g.phase);
    if (pulse < 0.28) continue;

    const alpha = (pulse - 0.28) * 0.36;
    const driftX = Math.sin(timeSec * 0.6 + g.phase) * 2.8;
    const driftY = Math.cos(timeSec * 0.45 + g.phase) * 1.1;
    const half = g.len * (0.4 + pulse * 0.35);

    ctx.strokeStyle = `rgba(196, 244, 248, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(g.x + driftX - half, g.y + driftY);
    ctx.lineTo(g.x + driftX + half, g.y + driftY - 0.6);
    ctx.stroke();
  }

  ctx.restore();
}

// ============================================================================
// 2. Rich 2.5D Resource Node Renderer (Biomass, Ore, Aether)
// ============================================================================

/**
 * Optional standalone ground shadow pass for resource nodes if a Y-sorted renderer
 * prefers drawing ground shadows before the Y-sorted object pass.
 */
export function drawRichResourceShadow(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  res: ResourceNode
): void {
  if (res.amount <= 0) return;
  const ratio = clamp(res.amount / Math.max(1, res.maxAmount), 0, 1);
  const scale = 0.52 + 0.48 * Math.sqrt(ratio);
  const { x, y } = res;

  ctx.save();
  if (res.kind === 'timber') {
    // Fixed SE ground shadow (never rotates)
    ctx.fillStyle = 'rgba(11, 20, 13, 0.32)';
    ctx.beginPath();
    ctx.ellipse(x + 9.5 * scale, y + 4.8 * scale, 14.5 * scale, 9.2 * scale, 0.22, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(10, 16, 11, 0.28)';
    ctx.beginPath();
    ctx.ellipse(x + 2.2 * scale, y + 1.5 * scale, 6.2 * scale, 3.8 * scale, 0.1, 0, Math.PI * 2);
    ctx.fill();
  } else if (res.kind === 'food') {
    ctx.fillStyle = 'rgba(18, 22, 12, 0.28)';
    ctx.beginPath();
    ctx.ellipse(x + 5.2 * scale, y + 3.6 * scale, 12.2 * scale, 7.6 * scale, 0.15, 0, Math.PI * 2);
    ctx.fill();
  } else if (res.kind === 'stone' || res.kind === 'ore') {
    ctx.fillStyle = 'rgba(12, 15, 19, 0.36)';
    ctx.beginPath();
    ctx.ellipse(x + 6.5 * scale, y + 4.2 * scale, 13.5 * scale, 8.2 * scale, 0.18, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(8, 18, 26, 0.32)';
    ctx.beginPath();
    ctx.ellipse(x + 6.2 * scale, y + 3.8 * scale, 11.8 * scale, 7.0 * scale, 0.15, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawBiomassTree(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  res: ResourceNode,
  timeSec: number,
  ratio: number,
  skipGroundShadow: boolean
): void {
  const { x, y, id } = res;
  const h1 = hash1D(id * 17 + 3);
  const h2 = hash1D(id * 31 + 11);
  const h3 = hash1D(id * 53 + 29);

  const scale = 0.54 + 0.46 * Math.sqrt(ratio);
  const trunkH = (12.5 + h1 * 4.5) * scale;
  const lean = (h2 - 0.5) * 3.2 * scale;
  const windPhase = h3 * Math.PI * 2 + x * 0.014 + y * 0.009;
  const swayX = Math.sin(timeSec * 1.45 + windPhase) * 2.1 * scale;
  const swayY = Math.cos(timeSec * 1.05 + windPhase * 0.7) * 0.65 * scale;

  ctx.save();

  // 1. Fixed SE ground shadow
  if (!skipGroundShadow) {
    drawRichResourceShadow(ctx, res);
  }

  // 2. Root buttresses & visible 2.5D trunk
  const rootW = 4.6 * scale;
  const trunkTopX = x + lean + swayX * 0.18;
  const trunkTopY = y - trunkH;

  // Root collar
  ctx.fillStyle = '#362417';
  ctx.beginPath();
  ctx.ellipse(x, y + 0.6, rootW * 1.15, rootW * 0.58, 0, 0, Math.PI * 2);
  ctx.fill();

  // Shaded SE trunk body
  ctx.fillStyle = '#432d1e';
  ctx.beginPath();
  ctx.moveTo(x - rootW * 0.65, y + 1.2);
  ctx.lineTo(x + rootW * 0.85, y + 1.4);
  ctx.lineTo(trunkTopX + 2.4 * scale, trunkTopY);
  ctx.lineTo(trunkTopX - 2.3 * scale, trunkTopY);
  ctx.closePath();
  ctx.fill();

  // Sunlit NW bark flank
  ctx.fillStyle = '#755338';
  ctx.beginPath();
  ctx.moveTo(x - rootW * 0.65, y + 1.1);
  ctx.lineTo(x + rootW * 0.1, y + 1.2);
  ctx.lineTo(trunkTopX + 0.2 * scale, trunkTopY);
  ctx.lineTo(trunkTopX - 2.3 * scale, trunkTopY);
  ctx.closePath();
  ctx.fill();

  // Bark rim highlight on NW edge
  ctx.strokeStyle = 'rgba(168, 134, 96, 0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x - rootW * 0.55, y + 0.6);
  ctx.lineTo(trunkTopX - 2.0 * scale, trunkTopY + 1);
  ctx.stroke();

  // Small visible branch Y-fork beneath lower crown
  ctx.strokeStyle = '#533926';
  ctx.lineWidth = Math.max(1.2, 1.9 * scale);
  ctx.beginPath();
  ctx.moveTo(trunkTopX, trunkTopY + 3.5 * scale);
  ctx.lineTo(trunkTopX - 4.6 * scale + swayX * 0.25, trunkTopY - 2.2 * scale);
  ctx.moveTo(trunkTopX + 0.5 * scale, trunkTopY + 3.0 * scale);
  ctx.lineTo(trunkTopX + 4.4 * scale + swayX * 0.25, trunkTopY - 1.6 * scale);
  ctx.stroke();

  // Palette variation per tree (rich biogenetic olive-emerald tones)
  const hueShift = (h2 - 0.5) * 18;
  const darkCanopy = `rgb(${Math.round(28 + hueShift * 0.4)}, ${Math.round(58 + hueShift * 0.5)}, 34)`;
  const midCanopy = `rgb(${Math.round(48 + hueShift * 0.6)}, ${Math.round(92 + hueShift * 0.7)}, 46)`;
  const litCanopy = `rgb(${Math.round(86 + hueShift * 0.7)}, ${Math.round(138 + hueShift * 0.6)}, 66)`;
  const rimCanopy = `rgb(${Math.round(134 + hueShift * 0.6)}, ${Math.round(176 + hueShift * 0.5)}, 92)`;

  const drawFoliageCluster = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    isUpper: boolean
  ) => {
    const lobes = isUpper
      ? [
          { ox: -0.42, oy: -0.1, s: 0.68 },
          { ox: 0.42, oy: -0.05, s: 0.64 },
          { ox: 0.02, oy: -0.34, s: 0.74 },
          { ox: -0.16, oy: 0.22, s: 0.66 },
          { ox: 0.26, oy: 0.24, s: 0.62 },
        ]
      : [
          { ox: -0.52, oy: 0.08, s: 0.68 },
          { ox: 0.54, oy: 0.12, s: 0.66 },
          { ox: -0.22, oy: -0.24, s: 0.72 },
          { ox: 0.28, oy: -0.2, s: 0.7 },
          { ox: 0.02, oy: 0.26, s: 0.72 },
        ];

    // Underside shadow belly
    ctx.fillStyle = darkCanopy;
    ctx.beginPath();
    ctx.ellipse(cx + 1.4 * scale, cy + 2.2 * scale, rx * 1.02, ry * 0.96, 0, 0, Math.PI * 2);
    for (const l of lobes) {
      ctx.moveTo(cx + l.ox * rx + rx * l.s * 0.78, cy + l.oy * ry + 1.8 * scale);
      ctx.ellipse(
        cx + l.ox * rx + 1.0 * scale,
        cy + l.oy * ry + 1.8 * scale,
        rx * l.s * 0.78,
        ry * l.s * 0.78,
        0,
        0,
        Math.PI * 2
      );
    }
    ctx.fill();

    // Main mid-tone leafy body
    ctx.fillStyle = midCanopy;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.96, ry * 0.9, 0, 0, Math.PI * 2);
    for (const l of lobes) {
      ctx.moveTo(cx + l.ox * rx + rx * l.s * 0.72, cy + l.oy * ry);
      ctx.ellipse(cx + l.ox * rx, cy + l.oy * ry, rx * l.s * 0.72, ry * l.s * 0.72, 0, 0, Math.PI * 2);
    }
    ctx.fill();

    // Sunlit NW upper-left crown puffs
    ctx.fillStyle = litCanopy;
    ctx.beginPath();
    ctx.ellipse(cx - rx * 0.24, cy - ry * 0.22, rx * 0.66, ry * 0.58, -0.25, 0, Math.PI * 2);
    ctx.ellipse(cx - rx * 0.45, cy - ry * 0.04, rx * 0.42, ry * 0.38, -0.1, 0, Math.PI * 2);
    ctx.ellipse(cx + rx * 0.06, cy - ry * 0.34, rx * 0.44, ry * 0.36, 0.1, 0, Math.PI * 2);
    ctx.fill();

    // Warm sunlit NW rim dappled highlights
    ctx.fillStyle = rimCanopy;
    ctx.beginPath();
    ctx.ellipse(cx - rx * 0.34, cy - ry * 0.32, rx * 0.32, ry * 0.22, -0.35, 0, Math.PI * 2);
    ctx.ellipse(cx - rx * 0.08, cy - ry * 0.42, rx * 0.22, ry * 0.16, -0.1, 0, Math.PI * 2);
    ctx.fill();
  };

  // 3. Lower foliage crown (moves softly in wind)
  const lowerCx = trunkTopX + swayX * 0.72;
  const lowerCy = trunkTopY - 2.6 * scale + swayY * 0.55;
  drawFoliageCluster(lowerCx, lowerCy, 12.2 * scale, 8.8 * scale, false);

  // Subtle self-shadow cast by upper crown onto lower crown
  ctx.fillStyle = 'rgba(14, 32, 18, 0.28)';
  ctx.beginPath();
  ctx.ellipse(
    lowerCx + 1.5 * scale + swayX * 0.35,
    lowerCy - 2.2 * scale,
    8.2 * scale,
    5.4 * scale,
    0.15,
    0,
    Math.PI * 2
  );
  ctx.fill();

  // 4. Upper elevated foliage crown (greater wind sway for parallax depth)
  const upperCx = trunkTopX - 1.1 * scale + swayX * 1.28;
  const upperCy = trunkTopY - 9.4 * scale + swayY;
  drawFoliageCluster(upperCx, upperCy, 8.8 * scale, 6.6 * scale, true);

  ctx.restore();
}

function drawOreFormation(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  res: ResourceNode,
  timeSec: number,
  ratio: number,
  skipGroundShadow: boolean
): void {
  const { x, y, id } = res;
  const h1 = hash1D(id * 23 + 7);
  const h2 = hash1D(id * 41 + 19);
  const scale = 0.50 + 0.50 * Math.sqrt(ratio);

  ctx.save();

  if (!skipGroundShadow) {
    drawRichResourceShadow(ctx, res);
  }

  // Helper to render one angular faceted ore boulder with metallic veins
  const drawFacetedBoulder = (
    bx: number,
    by: number,
    w: number,
    h: number,
    peakOffsetX: number,
    veinSeed: number
  ) => {
    const left: Point2D = { x: bx - w * 0.52, y: by + h * 0.12 };
    const topLeft: Point2D = { x: bx - w * 0.34, y: by - h * 0.55 };
    const apex: Point2D = { x: bx + peakOffsetX, y: by - h * 0.88 };
    const topRight: Point2D = { x: bx + w * 0.38, y: by - h * 0.42 };
    const right: Point2D = { x: bx + w * 0.54, y: by + h * 0.14 };
    const botRight: Point2D = { x: bx + w * 0.24, y: by + h * 0.38 };
    const botLeft: Point2D = { x: bx - w * 0.26, y: by + h * 0.36 };
    const ridge: Point2D = { x: bx + peakOffsetX * 0.35, y: by - h * 0.1 };

    // Left / NW sunlit rock plane
    ctx.fillStyle = '#7b7c80';
    ctx.beginPath();
    ctx.moveTo(left.x, left.y);
    ctx.lineTo(topLeft.x, topLeft.y);
    ctx.lineTo(apex.x, apex.y);
    ctx.lineTo(ridge.x, ridge.y);
    ctx.lineTo(botLeft.x, botLeft.y);
    ctx.closePath();
    ctx.fill();

    // Top-right mid-lit rock plane
    ctx.fillStyle = '#585b63';
    ctx.beginPath();
    ctx.moveTo(apex.x, apex.y);
    ctx.lineTo(topRight.x, topRight.y);
    ctx.lineTo(right.x, right.y);
    ctx.lineTo(ridge.x, ridge.y);
    ctx.closePath();
    ctx.fill();

    // Lower SE shadow plane
    ctx.fillStyle = '#31353e';
    ctx.beginPath();
    ctx.moveTo(botLeft.x, botLeft.y);
    ctx.lineTo(ridge.x, ridge.y);
    ctx.lineTo(right.x, right.y);
    ctx.lineTo(botRight.x, botRight.y);
    ctx.closePath();
    ctx.fill();

    // Crisp NW sunlit facet ridge highlight
    ctx.strokeStyle = 'rgba(224, 220, 210, 0.45)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(left.x + 1, left.y - 1);
    ctx.lineTo(topLeft.x, topLeft.y);
    ctx.lineTo(apex.x, apex.y);
    ctx.stroke();

    // Gleaming metallic ore veins (burnished bronze-gold & bright specular core)
    const v1 = hash1D(veinSeed);
    const v2 = hash1D(veinSeed + 7);
    const startX = lerp(topLeft.x, ridge.x, 0.35 + v1 * 0.3);
    const startY = lerp(topLeft.y, ridge.y, 0.35 + v1 * 0.3);
    const midX = lerp(ridge.x, topRight.x, 0.2 + v2 * 0.45);
    const midY = lerp(ridge.y, apex.y, 0.25 + v2 * 0.35);
    const endX = lerp(botLeft.x, botRight.x, 0.42 + v1 * 0.25);
    const endY = lerp(ridge.y, botRight.y, 0.55);

    // Vein recessed dark border
    ctx.strokeStyle = 'rgba(34, 24, 14, 0.65)';
    ctx.lineWidth = 2.6 * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(midX, midY);
    ctx.lineTo(endX, endY);
    ctx.stroke();

    // Relic-bronze / gold-iron metallic vein fill
    ctx.strokeStyle = '#d49a4e';
    ctx.lineWidth = 1.65 * scale;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(midX, midY);
    ctx.lineTo(endX, endY);
    ctx.stroke();

    // Specular metallic highlight streak
    ctx.strokeStyle = '#fae6b8';
    ctx.lineWidth = 0.85 * scale;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(midX, midY);
    ctx.stroke();

    // Subtle animated metallic glint star
    const glint = Math.pow(Math.max(0, Math.sin(timeSec * 1.9 + veinSeed * 1.7)), 8);
    if (glint > 0.12) {
      const gx = lerp(startX, midX, 0.55);
      const gy = lerp(startY, midY, 0.55);
      const gr = (2.4 + glint * 2.6) * scale;
      ctx.strokeStyle = `rgba(255, 248, 224, ${(glint * 0.9).toFixed(3)})`;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(gx - gr, gy);
      ctx.lineTo(gx + gr, gy);
      ctx.moveTo(gx, gy - gr);
      ctx.lineTo(gx, gy + gr);
      ctx.stroke();
    }
  };

  // Back-left fractured rock
  drawFacetedBoulder(
    x - 5.8 * scale,
    y - 3.6 * scale,
    13.5 * scale,
    11.5 * scale,
    (-1.5 + h1 * 2) * scale,
    id * 11 + 1
  );
  // Central dominant jagged ore spire
  drawFacetedBoulder(
    x + 1.2 * scale,
    y - 1.2 * scale,
    17.5 * scale,
    15.5 * scale,
    (-2.2 + h2 * 3.2) * scale,
    id * 11 + 2
  );
  // Front-right fractured chunk
  if (ratio > 0.28) {
    drawFacetedBoulder(
      x + 6.4 * scale,
      y + 2.8 * scale,
      11.5 * scale,
      8.8 * scale,
      1.2 * scale,
      id * 11 + 3
    );
  }
  // Front-left small metallic shard
  if (ratio > 0.45) {
    drawFacetedBoulder(
      x - 6.8 * scale,
      y + 3.2 * scale,
      9.4 * scale,
      7.4 * scale,
      -1.1 * scale,
      id * 11 + 4
    );
  }

  ctx.restore();
}

function drawAetherCrystalCluster(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  res: ResourceNode,
  timeSec: number,
  ratio: number,
  skipGroundShadow: boolean
): void {
  const { x, y, id } = res;
  const h1 = hash1D(id * 29 + 5);
  const h2 = hash1D(id * 47 + 13);
  const scale = 0.48 + 0.52 * Math.sqrt(ratio);
  const pulse = 0.84 + 0.16 * Math.sin(timeSec * 2.25 + h1 * Math.PI * 2);

  ctx.save();

  // 1. Soft cyan ground glow pooling around crystal base
  const glowR = (21 + pulse * 3.5) * scale;
  const glow = ctx.createRadialGradient(x, y + 0.5, 1, x, y + 0.5, glowR);
  glow.addColorStop(0, `rgba(103, 232, 249, ${(0.38 * pulse).toFixed(3)})`);
  glow.addColorStop(0.45, `rgba(34, 211, 238, ${(0.20 * pulse).toFixed(3)})`);
  glow.addColorStop(1, 'rgba(14, 116, 144, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.ellipse(x, y + 0.5, glowR, glowR * 0.7, 0, 0, Math.PI * 2);
  ctx.fill();

  if (!skipGroundShadow) {
    drawRichResourceShadow(ctx, res);
  }

  // Dark crystalline bedrock socket
  ctx.fillStyle = '#19323f';
  ctx.beginPath();
  ctx.ellipse(x, y + 1.2, 8.8 * scale, 5.1 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  // Helper to draw one angled 2.5D crystal shard with internal luminous core
  const drawShard = (
    ox: number,
    oy: number,
    length: number,
    halfW: number,
    tiltRad: number,
    brightBoost: number
  ) => {
    const bx = x + ox * scale;
    const by = y + oy * scale;
    const ux = Math.sin(tiltRad);
    const uy = -Math.cos(tiltRad);
    const px = Math.cos(tiltRad);
    const py = Math.sin(tiltRad);

    const len = length * scale;
    const hw = halfW * scale;
    const shoulder = len * 0.72;

    const baseL = { x: bx - px * hw * 0.85, y: by - py * hw * 0.85 };
    const baseR = { x: bx + px * hw * 0.85, y: by + py * hw * 0.85 };
    const midL = { x: bx + ux * shoulder - px * hw, y: by + uy * shoulder - py * hw };
    const midR = { x: bx + ux * shoulder + px * hw, y: by + uy * shoulder + py * hw };
    const midC = { x: bx + ux * (shoulder * 0.94) - px * hw * 0.08, y: by + uy * (shoulder * 0.94) - py * hw * 0.08 };
    const tip = { x: bx + ux * len, y: by + uy * len };

    // Left / NW illuminated translucent cyan face
    const leftGrad = ctx.createLinearGradient(baseL.x, baseL.y, tip.x, tip.y);
    leftGrad.addColorStop(0, '#0e7490');
    leftGrad.addColorStop(0.55, '#22d3ee');
    leftGrad.addColorStop(1, brightBoost > 0.5 ? '#cffafe' : '#a5f3fc');
    ctx.fillStyle = leftGrad;
    ctx.beginPath();
    ctx.moveTo(baseL.x, baseL.y);
    ctx.lineTo(midL.x, midL.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.lineTo(midC.x, midC.y);
    ctx.lineTo(bx, by + 1.2 * scale);
    ctx.closePath();
    ctx.fill();

    // Right / SE deeper faceted cerulean face
    const rightGrad = ctx.createLinearGradient(baseR.x, baseR.y, tip.x, tip.y);
    rightGrad.addColorStop(0, '#0c3547');
    rightGrad.addColorStop(0.55, '#0e7490');
    rightGrad.addColorStop(1, '#38bdf8');
    ctx.fillStyle = rightGrad;
    ctx.beginPath();
    ctx.moveTo(bx, by + 1.2 * scale);
    ctx.lineTo(midC.x, midC.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.lineTo(midR.x, midR.y);
    ctx.lineTo(baseR.x, baseR.y);
    ctx.closePath();
    ctx.fill();

    // Internal glowing core ridge & crystalline specular edge
    ctx.strokeStyle = `rgba(224, 252, 255, ${(0.62 + 0.30 * pulse).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.9, 1.3 * scale);
    ctx.beginPath();
    ctx.moveTo(bx + ux * len * 0.16, by + uy * len * 0.16);
    ctx.lineTo(midC.x, midC.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();

    // Crisp NW outer specular rim
    ctx.strokeStyle = 'rgba(236, 254, 255, 0.72)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(baseL.x, baseL.y);
    ctx.lineTo(midL.x, midL.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();
  };

  // Back shards -> Central spire -> Front flanking angled shards
  const tiltBias = (h2 - 0.5) * 0.18;
  drawShard(-4.8, -1.6, 14.5, 3.1, -0.44 + tiltBias, 0.3);
  drawShard(4.6, -1.4, 15.2, 3.2, 0.42 + tiltBias, 0.4);
  drawShard(-0.4, -0.4, 21.5, 4.3, -0.06 + tiltBias, 0.9);
  if (ratio > 0.30) {
    drawShard(-5.6, 2.2, 10.6, 2.5, -0.64 + tiltBias, 0.5);
    drawShard(5.4, 2.4, 11.4, 2.7, 0.58 + tiltBias, 0.6);
  }

  // Subtle floating aether motes rising gently above the crystal tips
  for (let m = 0; m < 2; m++) {
    const cycle = (timeSec * 0.42 + h1 + m * 0.52) % 1;
    const mx = x + Math.sin(timeSec * 1.6 + m * 3.1 + id) * 5.2 * scale;
    const my = y - (6 + cycle * 19) * scale;
    const ma = Math.sin(cycle * Math.PI) * 0.75;
    ctx.fillStyle = `rgba(186, 248, 255, ${ma.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(mx, my, 1.35 * scale, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawFoodBerryGrove(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  res: ResourceNode,
  timeSec: number,
  ratio: number,
  skipGroundShadow: boolean
): void {
  const scale = 0.56 + 0.44 * Math.sqrt(ratio);
  const { x, y } = res;
  const sway = Math.sin(timeSec * 2.1 + res.id * 1.37) * 0.9 * scale;

  ctx.save();
  if (!skipGroundShadow) {
    drawRichResourceShadow(ctx, res);
  }

  // Lush low berry-shrub & fertile golden grain clumps
  const puffs = [
    { ox: -5.5, oy: -2.2, r: 6.2, col: '#2D6A3E' },
    { ox: 5.2, oy: -1.8, r: 5.8, col: '#245834' },
    { ox: 0.4, oy: -5.4, r: 6.8, col: '#3B8249' },
  ];
  for (const p of puffs) {
    ctx.fillStyle = p.col;
    ctx.strokeStyle = 'rgba(12, 24, 15, 0.72)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(x + p.ox * scale + sway * 0.6, y + p.oy * scale, p.r * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Golden grain stalks & bright crimson/amber berries
  ctx.strokeStyle = '#EAB308';
  ctx.lineWidth = 1.2 * scale;
  for (let i = -2; i <= 2; i++) {
    const gx = x + i * 3.1 * scale;
    ctx.beginPath();
    ctx.moveTo(gx, y + 2 * scale);
    ctx.quadraticCurveTo(gx + sway, y - 5 * scale, gx + sway * 1.4 + i * 0.8 * scale, y - 10.5 * scale);
    ctx.stroke();
  }

  const berries = [
    [-4.5, -3.5],
    [-1.2, -7.2],
    [3.8, -4.6],
    [5.8, -1.5],
    [-6.2, -1.2],
    [1.4, -2.5],
  ];
  for (let i = 0; i < berries.length; i++) {
    const [bx, by] = berries[i];
    ctx.fillStyle = i % 2 === 0 ? '#F43F5E' : '#F59E0B';
    ctx.beginPath();
    ctx.arc(x + bx * scale + sway * 0.5, y + by * scale, 1.65 * scale, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawStoneQuarryOutcrop(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  res: ResourceNode,
  ratio: number,
  skipGroundShadow: boolean
): void {
  const scale = 0.54 + 0.46 * Math.sqrt(ratio);
  const { x, y } = res;

  ctx.save();
  if (!skipGroundShadow) {
    drawRichResourceShadow(ctx, res);
  }

  // Multi-faceted pale limestone/granite quarry boulders (lit from NW)
  const blocks = [
    { ox: -5.5, oy: 0.8, w: 9.5, h: 7.5, top: '#CBD5E1', side: '#64748B' },
    { ox: 5.0, oy: 1.5, w: 8.6, h: 6.5, top: '#BCC6D3', side: '#525E6E' },
    { ox: 0.2, oy: -2.4, w: 11.4, h: 10.2, top: '#E2E8F0', side: '#738294' },
  ];

  for (const b of blocks) {
    const bx = x + b.ox * scale;
    const by = y + b.oy * scale;
    const hw = b.w * 0.5 * scale;
    const hh = b.h * 0.5 * scale;

    // Dark right/south bevel
    ctx.fillStyle = b.side;
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(bx - hw, by + hh * 0.35);
    ctx.lineTo(bx - hw * 0.65, by - hh * 0.85);
    ctx.lineTo(bx + hw * 0.55, by - hh);
    ctx.lineTo(bx + hw, by - hh * 0.15);
    ctx.lineTo(bx + hw * 0.72, by + hh * 0.72);
    ctx.lineTo(bx - hw * 0.45, by + hh * 0.82);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Sunlit NW upper face
    ctx.fillStyle = b.top;
    ctx.beginPath();
    ctx.moveTo(bx - hw * 0.92, by + hh * 0.1);
    ctx.lineTo(bx - hw * 0.6, by - hh * 0.8);
    ctx.lineTo(bx + hw * 0.48, by - hh * 0.94);
    ctx.lineTo(bx + hw * 0.28, by - hh * 0.05);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Renders a rich 2.5D resource node (`food`, `timber`, `stone`, `ore`, or `aether`) with fixed NW->SE
 * shadows, depletion scaling, and subtle organic motion.
 */
export function drawRichResourceNode(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  res: ResourceNode,
  timeSec: number,
  skipGroundShadow = false
): void {
  if (res.amount <= 0) return;
  const ratio = clamp(res.amount / Math.max(1, res.maxAmount), 0, 1);

  if (res.kind === 'timber') {
    drawBiomassTree(ctx, res, timeSec, ratio, skipGroundShadow);
  } else if (res.kind === 'food') {
    drawFoodBerryGrove(ctx, res, timeSec, ratio, skipGroundShadow);
  } else if (res.kind === 'stone') {
    drawStoneQuarryOutcrop(ctx, res, ratio, skipGroundShadow);
  } else if (res.kind === 'ore') {
    drawOreFormation(ctx, res, timeSec, ratio, skipGroundShadow);
  } else {
    drawAetherCrystalCluster(ctx, res, timeSec, ratio, skipGroundShadow);
  }
}

// ============================================================================
// 3. Decal & DNA-Terraforming Layer (OffscreenCanvas)
// ============================================================================

interface BuildingTerraformState {
  progress: number;
  stepsStamped: number;
  seed: number;
}

const TERRAFORM_TOTAL_STEPS = 18;
const TERRAFORM_GROW_DURATION_SEC = 14;

/**
 * Persistent OffscreenCanvas layer that gradually stamps faction-specific DNA-Terraforming
 * around completed buildings (~4.5 tile radius) and permanently records battle craters,
 * scorch marks, and building rubble.
 */
export class DecalAndTerraformLayer {
  readonly canvas: RenderSurface;
  readonly width: number;
  readonly height: number;
  readonly tileSize: number;

  private readonly ctx: SurfaceContext2D;
  private readonly map?: GameMap;
  private readonly buildingStates = new Map<string | number, BuildingTerraformState>();

  constructor(mapOrWidth: GameMap | number, height?: number, tileSize = TILE_SIZE) {
    if (typeof mapOrWidth === 'number') {
      this.width = mapOrWidth;
      this.height = height ?? mapOrWidth;
      this.tileSize = tileSize;
    } else {
      this.map = mapOrWidth;
      this.width = mapOrWidth.pixelWidth;
      this.height = mapOrWidth.pixelHeight;
      this.tileSize = mapOrWidth.tileSize;
    }

    const surface = createRenderSurface(this.width, this.height);
    this.canvas = surface.canvas;
    this.ctx = surface.ctx;
  }

  get decalCanvas(): RenderSurface {
    return this.canvas;
  }

  clear(): void {
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.buildingStates.clear();
  }

  private isLandPoint(px: number, py: number): boolean {
    if (px < 0 || py < 0 || px >= this.width || py >= this.height) return false;
    if (!this.map) return true;
    const tx = Math.floor(px / this.tileSize);
    const ty = Math.floor(py / this.tileSize);
    const t = tileAt(this.map, tx, ty);
    return t !== TileType.Water && t !== TileType.Rock;
  }

  private isNotWater(px: number, py: number): boolean {
    if (px < 0 || py < 0 || px >= this.width || py >= this.height) return false;
    if (!this.map) return true;
    const tx = Math.floor(px / this.tileSize);
    const ty = Math.floor(py / this.tileSize);
    return tileAt(this.map, tx, ty) !== TileType.Water;
  }

  /**
   * Advances gradual DNA-Terraforming growth around every completed faction building.
   * Each building expands outward over ~14s in discrete incremental stamps, costing 0
   * draw calls once fully grown.
   */
  updateTerraforming(buildings: readonly TerraformBuildingSource[], dtSec: number): void {
    if (dtSec <= 0) return;

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.completed === false) continue;

      let state = this.buildingStates.get(b.id);
      if (!state) {
        const numericId =
          typeof b.id === 'number'
            ? b.id
            : Array.from(b.id).reduce((acc, ch) => Math.imul(acc ^ ch.charCodeAt(0), 16777619), 2166136261);
        state = {
          progress: 0,
          stepsStamped: 0,
          seed: (numericId ^ Math.round(b.x * 3) ^ Math.round(b.y * 7)) >>> 0,
        };
        this.buildingStates.set(b.id, state);
      }

      if (state.stepsStamped >= TERRAFORM_TOTAL_STEPS) continue;

      state.progress = Math.min(1, state.progress + dtSec / TERRAFORM_GROW_DURATION_SEC);
      const targetSteps = Math.max(1, Math.floor(state.progress * TERRAFORM_TOTAL_STEPS));
      const maxRadiusPx = (b.radiusTiles ?? 4.5) * this.tileSize;

      while (state.stepsStamped < targetSteps) {
        const stepIdx = state.stepsStamped;
        const frac = (stepIdx + 1) / TERRAFORM_TOTAL_STEPS;
        this.stampTerraformStep(
          b.x,
          b.y,
          b.dominantBase,
          maxRadiusPx,
          frac,
          stepIdx,
          state.seed,
          b.teamColor
        );
        state.stepsStamped++;
      }
    }
  }

  /**
   * Stamps a single DNA-Terraforming growth pulse (or full radius if `progress = 1`) at (x, y).
   */
  stampTerraformPulse(
    x: number,
    y: number,
    dominantBase: CoreBase,
    radiusPx = 4.5 * this.tileSize,
    progress = 1,
    seed = Math.round(x * 13 + y * 29),
    teamColor?: string
  ): void {
    const stepIdx = Math.max(0, Math.round(clamp(progress, 0.05, 1) * (TERRAFORM_TOTAL_STEPS - 1)));
    this.stampTerraformStep(x, y, dominantBase, radiusPx, clamp(progress, 0.05, 1), stepIdx, seed, teamColor);
  }

  private stampTerraformStep(
    cx: number,
    cy: number,
    base: CoreBase,
    maxRadius: number,
    frac: number,
    stepIdx: number,
    seed: number,
    teamColor?: string
  ): void {
    const ctx = this.ctx;
    const r = maxRadius * (0.22 + 0.78 * frac);
    const fade = 1 - frac * 0.42;

    ctx.save();

    // Subtle soft soil tint wash expanding outward in early & mid steps
    if (stepIdx % 3 === 0) {
      const washR = r * 0.98;
      const grad = ctx.createRadialGradient(cx, cy, washR * 0.15, cx, cy, washR);
      const tint = this.getSoilTintForBase(base);
      grad.addColorStop(0, `rgba(${tint}, ${(0.10 * fade).toFixed(3)})`);
      grad.addColorStop(0.65, `rgba(${tint}, ${(0.055 * fade).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${tint}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, washR, 0, Math.PI * 2);
      ctx.fill();
    }

    switch (base) {
      case 'V':
        this.stampVitalityMoss(cx, cy, r, frac, stepIdx, seed);
        break;
      case 'F':
        this.stampFortitudePlates(cx, cy, r, frac, stepIdx, seed);
        break;
      case 'A':
        this.stampArcaneLeyLines(cx, cy, r, frac, stepIdx, seed, teamColor);
        break;
      case 'S':
        this.stampCitadelStonework(cx, cy, r, frac, stepIdx, seed);
        break;
      case 'X':
        this.stampCrackedObsidian(cx, cy, r, frac, stepIdx, seed);
        break;
      case 'O':
        this.stampLogisticsPaths(cx, cy, r, frac, stepIdx, seed);
        break;
      case 'K':
        this.stampKineticAsh(cx, cy, r, frac, stepIdx, seed);
        break;
      case 'N':
        this.stampShadowVeilEarth(cx, cy, r, frac, stepIdx, seed);
        break;
    }

    ctx.restore();
  }

  private getSoilTintForBase(base: CoreBase): string {
    switch (base) {
      case 'V':
        return '20, 88, 62';
      case 'F':
        return '32, 28, 25';
      case 'A':
        return '24, 56, 98';
      case 'S':
        return '168, 152, 118';
      case 'X':
        return '26, 16, 36';
      case 'O':
        return '142, 122, 86';
      case 'K':
        return '28, 26, 28';
      case 'N':
        return '18, 22, 36';
    }
  }

  /** V = Bioluminescent wortelmos */
  private stampVitalityMoss(
    cx: number,
    cy: number,
    r: number,
    frac: number,
    stepIdx: number,
    seed: number
  ): void {
    const ctx = this.ctx;
    const count = 4;
    for (let i = 0; i < count; i++) {
      const h = hash1D(seed + stepIdx * 41 + i * 17);
      const ang = (stepIdx * 0.72 + (i * Math.PI * 2) / count) + (h - 0.5) * 0.55;
      const dist = r * (0.68 + h * 0.30);
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist;
      if (!this.isLandPoint(px, py)) continue;

      // Velvety dark emerald moss cushion
      const mr = 6 + h * 8 * (1.1 - frac * 0.35);
      ctx.fillStyle = 'rgba(24, 78, 52, 0.24)';
      ctx.beginPath();
      ctx.ellipse(px, py, mr, mr * 0.72, ang, 0, Math.PI * 2);
      ctx.fill();

      // Creeping root tendril segment
      const rootStartX = cx + Math.cos(ang) * Math.max(10, dist - 22);
      const rootStartY = cy + Math.sin(ang) * Math.max(10, dist - 22);
      const bendX = (rootStartX + px) * 0.5 - Math.sin(ang) * (h - 0.5) * 14;
      const bendY = (rootStartY + py) * 0.5 + Math.cos(ang) * (h - 0.5) * 14;
      ctx.strokeStyle = 'rgba(42, 116, 74, 0.36)';
      ctx.lineWidth = Math.max(1, 2.4 * (1 - frac * 0.5));
      ctx.beginPath();
      ctx.moveTo(rootStartX, rootStartY);
      ctx.quadraticCurveTo(bendX, bendY, px, py);
      ctx.stroke();

      // Bioluminescent spore nodes
      ctx.fillStyle = 'rgba(74, 242, 178, 0.34)';
      ctx.beginPath();
      ctx.arc(px, py, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(167, 255, 224, 0.68)';
      ctx.beginPath();
      ctx.arc(px, py, 1.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** F = IJzeren vloerplaten & roet */
  private stampFortitudePlates(
    cx: number,
    cy: number,
    r: number,
    frac: number,
    stepIdx: number,
    seed: number
  ): void {
    const ctx = this.ctx;
    const count = frac < 0.65 ? 4 : 3;
    for (let i = 0; i < count; i++) {
      const h = hash1D(seed + stepIdx * 53 + i * 23);
      const ang = (stepIdx * 0.85 + (i * Math.PI * 2) / count) + (h - 0.5) * 0.35;
      const dist = r * (0.62 + h * 0.32);
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist;
      if (!this.isLandPoint(px, py)) continue;

      // Industrial soot smudge
      ctx.fillStyle = 'rgba(20, 18, 17, 0.22)';
      ctx.beginPath();
      ctx.ellipse(px + 2, py + 2, 12, 8.5, h * Math.PI, 0, Math.PI * 2);
      ctx.fill();

      // Riveted iron floor plate (stronger near core, weathered slabs further out)
      if (frac < 0.86) {
        const pw = 11 + h * 7;
        const ph = 8 + hash1D(seed + stepIdx + i * 7) * 5;
        const snapAng = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(snapAng);

        ctx.fillStyle = `rgba(68, 72, 78, ${(0.44 * (1 - frac * 0.38)).toFixed(3)})`;
        ctx.fillRect(-pw * 0.5, -ph * 0.5, pw, ph);

        // NW metallic highlight & SE iron edge
        ctx.strokeStyle = 'rgba(154, 148, 136, 0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-pw * 0.5, ph * 0.5);
        ctx.lineTo(-pw * 0.5, -ph * 0.5);
        ctx.lineTo(pw * 0.5, -ph * 0.5);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(22, 20, 20, 0.45)';
        ctx.beginPath();
        ctx.moveTo(pw * 0.5, -ph * 0.5);
        ctx.lineTo(pw * 0.5, ph * 0.5);
        ctx.lineTo(-pw * 0.5, ph * 0.5);
        ctx.stroke();

        // Corner rivets
        ctx.fillStyle = 'rgba(186, 152, 108, 0.42)';
        const rx = pw * 0.34;
        const ry = ph * 0.32;
        ctx.fillRect(-rx, -ry, 1.4, 1.4);
        ctx.fillRect(rx - 1.4, -ry, 1.4, 1.4);
        ctx.fillRect(-rx, ry - 1.4, 1.4, 1.4);
        ctx.fillRect(rx - 1.4, ry - 1.4, 1.4, 1.4);
        ctx.restore();
      }
    }
  }

  /** A = Lichtgevende ley-lijnen */
  private stampArcaneLeyLines(
    cx: number,
    cy: number,
    r: number,
    frac: number,
    stepIdx: number,
    seed: number,
    teamColor?: string
  ): void {
    const ctx = this.ctx;
    const spokes = 6;
    const spokeIdx = stepIdx % spokes;
    const baseAngle = (spokeIdx * Math.PI * 2) / spokes + (hash1D(seed) * Math.PI) / 6;

    const r0 = Math.max(14, r - 20);
    const r1 = r;
    const kink = (hash1D(seed + stepIdx * 19) - 0.5) * 0.22;

    const x0 = cx + Math.cos(baseAngle) * r0;
    const y0 = cy + Math.sin(baseAngle) * r0;
    const x1 = cx + Math.cos(baseAngle + kink) * r1;
    const y1 = cy + Math.sin(baseAngle + kink) * r1;

    if (!this.isLandPoint(x1, y1)) return;

    const alpha = 0.58 * (1 - frac * 0.35);

    // Outer cyan-violet aura stroke
    ctx.strokeStyle = `rgba(56, 189, 248, ${(alpha * 0.36).toFixed(3)})`;
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    // Inner bright ley-line filament
    ctx.strokeStyle = `rgba(186, 244, 255, ${(alpha * 0.85).toFixed(3)})`;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    // Geometric runic node ring at ley intersection
    if (stepIdx % 2 === 0) {
      ctx.strokeStyle = teamColor ? `${teamColor}66` : `rgba(167, 139, 250, ${(alpha * 0.65).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(x1, y1, 3.6 + (1 - frac) * 2.2, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = `rgba(224, 252, 255, ${(alpha * 0.78).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x1, y1, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Concentric arcane arc segment connecting adjacent spokes
    if (stepIdx % 3 === 1) {
      const nextAngle = baseAngle + (Math.PI * 2) / spokes;
      ctx.strokeStyle = `rgba(96, 165, 250, ${(alpha * 0.32).toFixed(3)})`;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(cx, cy, r1 * 0.92, baseAngle, nextAngle);
      ctx.stroke();
    }
  }

  /** S = Citadel-steenwerk */
  private stampCitadelStonework(
    cx: number,
    cy: number,
    r: number,
    frac: number,
    stepIdx: number,
    seed: number
  ): void {
    const ctx = this.ctx;
    const slabs = 6;
    const ringAlpha = 0.48 * (1 - frac * 0.35);

    for (let i = 0; i < slabs; i++) {
      const ang = (i * Math.PI * 2) / slabs + stepIdx * 0.26;
      const px = cx + Math.cos(ang) * r * 0.86;
      const py = cy + Math.sin(ang) * r * 0.86;
      if (!this.isLandPoint(px, py)) continue;

      const h = hash1D(seed + stepIdx * 31 + i * 11);
      const sw = 10 + h * 5;
      const sh = 7 + h * 3.5;

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);

      // Dressed sandstone/limestone flagstone
      ctx.fillStyle = `rgba(186, 172, 142, ${ringAlpha.toFixed(3)})`;
      ctx.fillRect(-sw * 0.5, -sh * 0.5, sw, sh);

      // Crisp dressed stone mortar bevel
      ctx.strokeStyle = `rgba(94, 82, 62, ${(ringAlpha * 0.85).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.strokeRect(-sw * 0.5, -sh * 0.5, sw, sh);

      // Subtle gilded bronze trim line on inner citadel rings
      if (frac < 0.55 && i % 2 === 0) {
        ctx.strokeStyle = `rgba(218, 176, 98, ${(ringAlpha * 0.72).toFixed(3)})`;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(-sw * 0.38, 0);
        ctx.lineTo(sw * 0.38, 0);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  /** X = Gebarsten obsidiaan */
  private stampCrackedObsidian(
    cx: number,
    cy: number,
    r: number,
    frac: number,
    stepIdx: number,
    seed: number
  ): void {
    const ctx = this.ctx;
    const count = 3;

    for (let i = 0; i < count; i++) {
      const h = hash1D(seed + stepIdx * 61 + i * 19);
      const ang = stepIdx * 0.91 + (i * Math.PI * 2) / count + (h - 0.5) * 0.6;
      const r0 = Math.max(10, r * 0.58);
      const r1 = r * (0.86 + h * 0.16);

      const x0 = cx + Math.cos(ang) * r0;
      const y0 = cy + Math.sin(ang) * r0;
      const midX = cx + Math.cos(ang + (h - 0.5) * 0.25) * ((r0 + r1) * 0.52);
      const midY = cy + Math.sin(ang + (h - 0.5) * 0.25) * ((r0 + r1) * 0.52);
      const x1 = cx + Math.cos(ang) * r1;
      const y1 = cy + Math.sin(ang) * r1;

      if (!this.isLandPoint(x1, y1)) continue;

      // Dark obsidian crust patch
      ctx.fillStyle = `rgba(20, 14, 28, ${(0.34 * (1 - frac * 0.3)).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(midX - Math.sin(ang) * 6, midY + Math.cos(ang) * 6);
      ctx.lineTo(x1, y1);
      ctx.lineTo(midX + Math.sin(ang) * 5, midY - Math.cos(ang) * 5);
      ctx.closePath();
      ctx.fill();

      // Jagged dark fracture fissure
      ctx.strokeStyle = 'rgba(10, 6, 16, 0.72)';
      ctx.lineWidth = 2.4 * (1 - frac * 0.4);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(midX, midY);
      ctx.lineTo(x1, y1);
      ctx.stroke();

      // Faint magenta-violet tectonic glow inside deep cracks
      if (frac < 0.78) {
        ctx.strokeStyle = `rgba(217, 70, 239, ${(0.36 * (1 - frac * 0.45)).toFixed(3)})`;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(midX, midY);
        ctx.stroke();
      }
    }
  }

  /** O = Geordende logistieke paden */
  private stampLogisticsPaths(
    cx: number,
    cy: number,
    r: number,
    frac: number,
    stepIdx: number,
    seed: number
  ): void {
    const ctx = this.ctx;
    const dirs = 4; // Neat cardinal/orthogonal logistics arteries
    const dirAngle = ((stepIdx % dirs) * Math.PI) / 2 + (hash1D(seed) > 0.5 ? 0 : Math.PI / 4);
    const r0 = Math.max(12, r - 18);
    const r1 = r;

    const x0 = cx + Math.cos(dirAngle) * r0;
    const y0 = cy + Math.sin(dirAngle) * r0;
    const x1 = cx + Math.cos(dirAngle) * r1;
    const y1 = cy + Math.sin(dirAngle) * r1;
    if (!this.isLandPoint(x1, y1)) return;

    const alpha = 0.36 * (1 - frac * 0.32);

    // Compacted gravel roadway
    ctx.strokeStyle = `rgba(158, 138, 102, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 11.5;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    // Orderly twin bronze-chalk curb borders
    const nx = -Math.sin(dirAngle) * 5.6;
    const ny = Math.cos(dirAngle) * 5.6;
    ctx.strokeStyle = `rgba(214, 198, 162, ${(alpha * 0.85).toFixed(3)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x0 + nx, y0 + ny);
    ctx.lineTo(x1 + nx, y1 + ny);
    ctx.moveTo(x0 - nx, y0 - ny);
    ctx.lineTo(x1 - nx, y1 - ny);
    ctx.stroke();

    // Subtle wheel track centerline
    ctx.strokeStyle = `rgba(88, 74, 54, ${(alpha * 0.65).toFixed(3)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x0 + nx * 0.38, y0 + ny * 0.38);
    ctx.lineTo(x1 + nx * 0.38, y1 + ny * 0.38);
    ctx.moveTo(x0 - nx * 0.38, y0 - ny * 0.38);
    ctx.lineTo(x1 - nx * 0.38, y1 - ny * 0.38);
    ctx.stroke();
  }

  /** K = Donkere as-aarde met kinetische windsporen */
  private stampKineticAsh(
    cx: number,
    cy: number,
    r: number,
    frac: number,
    stepIdx: number,
    seed: number
  ): void {
    const ctx = this.ctx;
    const count = 4;
    for (let i = 0; i < count; i++) {
      const h = hash1D(seed + stepIdx * 43 + i * 13);
      const ang = stepIdx * 0.77 + (i * Math.PI * 2) / count + (h - 0.5) * 0.5;
      const dist = r * (0.58 + h * 0.38);
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist;
      if (!this.isLandPoint(px, py)) continue;

      // Dark ash-earth smudge
      ctx.fillStyle = `rgba(26, 24, 26, ${(0.26 * (1 - frac * 0.3)).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(px, py, 10 + h * 8, 4.5 + h * 3, ang, 0, Math.PI * 2);
      ctx.fill();

      // Windswept ember-ash streak
      ctx.strokeStyle = `rgba(118, 92, 74, ${(0.24 * (1 - frac * 0.35)).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(px - Math.cos(ang) * 7, py - Math.sin(ang) * 7);
      ctx.lineTo(px + Math.cos(ang) * 8, py + Math.sin(ang) * 8);
      ctx.stroke();
    }
  }

  /** N = Donkere schaduw- en as-aarde */
  private stampShadowVeilEarth(
    cx: number,
    cy: number,
    r: number,
    frac: number,
    stepIdx: number,
    seed: number
  ): void {
    const ctx = this.ctx;
    const count = 4;
    for (let i = 0; i < count; i++) {
      const h = hash1D(seed + stepIdx * 47 + i * 29);
      const ang = stepIdx * 0.63 + (i * Math.PI * 2) / count + (h - 0.5) * 0.6;
      const dist = r * (0.55 + h * 0.40);
      const px = cx + Math.cos(ang) * dist;
      const py = cy + Math.sin(ang) * dist;
      if (!this.isLandPoint(px, py)) continue;

      // Deep twilight shadow-ash stain
      const rad = 9 + h * 9;
      const grad = ctx.createRadialGradient(px, py, 1, px, py, rad);
      grad.addColorStop(0, `rgba(14, 18, 30, ${(0.32 * (1 - frac * 0.32)).toFixed(3)})`);
      grad.addColorStop(0.65, `rgba(24, 28, 42, ${(0.16 * (1 - frac * 0.32)).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(24, 28, 42, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();

      // Pale silver-ash dust fleck
      if (h > 0.52) {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.24)';
        ctx.beginPath();
        ctx.arc(px + (h - 0.7) * 8, py + (h - 0.6) * 6, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // --------------------------------------------------------------------------
  // Permanent Battlefield Decals (Scorch Marks, Craters, Destroyed Rubble)
  // --------------------------------------------------------------------------

  /**
   * Permanently stamps a radial scorch/blast burn mark onto the decal layer.
   */
  stampScorch(x: number, y: number, radius = 18, intensity = 0.78, seed = Math.round(x * 19 + y * 37)): void {
    if (!this.isNotWater(x, y)) return;
    const ctx = this.ctx;
    const alpha = clamp(intensity, 0.15, 1);

    ctx.save();
    const grad = ctx.createRadialGradient(x, y, radius * 0.08, x, y, radius);
    grad.addColorStop(0, `rgba(14, 12, 11, ${(0.62 * alpha).toFixed(3)})`);
    grad.addColorStop(0.48, `rgba(28, 22, 18, ${(0.38 * alpha).toFixed(3)})`);
    grad.addColorStop(0.78, `rgba(42, 34, 26, ${(0.16 * alpha).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(42, 34, 26, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(x, y, radius, radius * 0.84, 0, 0, Math.PI * 2);
    ctx.fill();

    // Irregular radial blast soot rays
    const rays = 6 + (Math.abs(seed) % 5);
    ctx.strokeStyle = `rgba(20, 16, 14, ${(0.28 * alpha).toFixed(3)})`;
    ctx.lineCap = 'round';
    for (let i = 0; i < rays; i++) {
      const h = hash1D(seed + i * 17);
      const ang = (i * Math.PI * 2) / rays + (h - 0.5) * 0.4;
      const len = radius * (0.55 + h * 0.58);
      ctx.lineWidth = 1.2 + h * 2.1;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(ang) * radius * 0.15, y + Math.sin(ang) * radius * 0.12);
      ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len * 0.85);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Permanently stamps a 2.5D shaded explosion crater (concave NW-sunlit lighting,
   * raised ejecta rim, radial cracks, and scorch halo) onto the battlefield.
   */
  stampCrater(x: number, y: number, radius = 24, seed = Math.round(x * 23 + y * 41)): void {
    if (!this.isNotWater(x, y)) return;
    const ctx = this.ctx;

    // Outer scorch blast halo
    this.stampScorch(x, y, radius * 1.45, 0.82, seed);

    ctx.save();

    const rx = radius * 0.82;
    const ry = radius * 0.64;

    // Raised outer crater rim (sunlit on NW outer slope, shaded on SE outer slope)
    ctx.strokeStyle = 'rgba(182, 162, 128, 0.32)';
    ctx.lineWidth = Math.max(2, radius * 0.14);
    ctx.beginPath();
    ctx.ellipse(x - 1.2, y - 1.0, rx, ry, 0, Math.PI * 0.85, Math.PI * 1.9);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(18, 16, 14, 0.44)';
    ctx.lineWidth = Math.max(2, radius * 0.15);
    ctx.beginPath();
    ctx.ellipse(x + 1.2, y + 1.2, rx, ry, 0, -0.1, Math.PI * 0.92);
    ctx.stroke();

    // Concave pit interior: NW inner wall is in shadow, SE inner wall catches sunlight
    const pitGrad = ctx.createLinearGradient(x - rx * 0.7, y - ry * 0.7, x + rx * 0.7, y + ry * 0.7);
    pitGrad.addColorStop(0, 'rgba(12, 10, 10, 0.80)');
    pitGrad.addColorStop(0.55, 'rgba(34, 28, 22, 0.66)');
    pitGrad.addColorStop(1, 'rgba(116, 98, 74, 0.48)');
    ctx.fillStyle = pitGrad;
    ctx.beginPath();
    ctx.ellipse(x, y, rx * 0.88, ry * 0.84, 0, 0, Math.PI * 2);
    ctx.fill();

    // Deep charred blast core
    ctx.fillStyle = 'rgba(10, 9, 9, 0.56)';
    ctx.beginPath();
    ctx.ellipse(x - rx * 0.08, y - ry * 0.06, rx * 0.42, ry * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();

    // Scattered ejected dirt & rock debris chunks around crater rim
    const chunks = 7 + (Math.abs(seed) % 5);
    for (let i = 0; i < chunks; i++) {
      const h = hash1D(seed + i * 31);
      const ang = (i * Math.PI * 2) / chunks + (h - 0.5) * 0.5;
      const dist = radius * (0.85 + h * 0.48);
      const dx = x + Math.cos(ang) * dist;
      const dy = y + Math.sin(ang) * dist * 0.82;
      const cr = 1.4 + h * 2.2;

      ctx.fillStyle = 'rgba(14, 14, 14, 0.38)';
      ctx.beginPath();
      ctx.ellipse(dx + 1.2, dy + 1.2, cr, cr * 0.65, ang, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = i % 2 === 0 ? 'rgba(92, 82, 68, 0.72)' : 'rgba(58, 52, 46, 0.76)';
      ctx.beginPath();
      ctx.ellipse(dx, dy, cr, cr * 0.65, ang, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /**
   * Permanently stamps a ruined foundation crater with charred debris when a building is destroyed.
   */
  stampBuildingRubble(
    x: number,
    y: number,
    radius = 30,
    dominantBase?: CoreBase,
    seed = Math.round(x * 31 + y * 17)
  ): void {
    if (!this.isNotWater(x, y)) return;
    this.stampCrater(x, y, radius, seed);

    const ctx = this.ctx;
    ctx.save();
    const pieces = 9;
    const rubbleColor =
      dominantBase === 'S'
        ? '#b8a888'
        : dominantBase === 'V'
          ? '#3b644a'
          : dominantBase === 'A'
            ? '#4d7a9e'
            : dominantBase === 'X'
              ? '#342442'
              : '#625e58';

    for (let i = 0; i < pieces; i++) {
      const h = hash1D(seed + i * 59);
      const ang = (i * Math.PI * 2) / pieces + (h - 0.5) * 0.6;
      const dist = radius * (0.25 + h * 0.78);
      const px = x + Math.cos(ang) * dist;
      const py = y + Math.sin(ang) * dist * 0.82;
      const w = 3.5 + h * 5.2;
      const hh = 2.4 + h * 3.0;

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(h * Math.PI);
      ctx.fillStyle = 'rgba(12, 12, 12, 0.45)';
      ctx.fillRect(-w * 0.5 + 1.4, -hh * 0.5 + 1.4, w, hh);
      ctx.fillStyle = rubbleColor;
      ctx.fillRect(-w * 0.5, -hh * 0.5, w, hh);
      ctx.fillStyle = 'rgba(220, 212, 194, 0.25)';
      ctx.fillRect(-w * 0.5, -hh * 0.5, w, 1);
      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * Draws either the entire decal/terraform layer or a cropped camera viewport onto the target context.
   */
  drawTo(
    targetCtx: CanvasRenderingContext2D,
    sx?: number,
    sy?: number,
    sw?: number,
    sh?: number,
    dx?: number,
    dy?: number,
    dw?: number,
    dh?: number
  ): void {
    if (
      sx !== undefined &&
      sy !== undefined &&
      sw !== undefined &&
      sh !== undefined &&
      dx !== undefined &&
      dy !== undefined &&
      dw !== undefined &&
      dh !== undefined
    ) {
      targetCtx.drawImage(this.canvas, sx, sy, sw, sh, dx, dy, dw, dh);
    } else {
      targetCtx.drawImage(this.canvas, 0, 0);
    }
  }
}
