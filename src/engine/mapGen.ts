export const TILE_SIZE = 32;
export const DEFAULT_MAP_SIZE = 120;

export enum TileType {
  Grass = 0,
  Dirt = 1,
  ForestFloor = 2,
  Water = 3,
  Rock = 4,
}

export type ResourceKind = 'food' | 'timber' | 'stone' | 'ore' | 'aether';

export interface ResourceNode {
  id: number;
  kind: ResourceKind;
  tileX: number;
  tileY: number;
  x: number;
  y: number;
  radius: number;
  amount: number;
  maxAmount: number;
}

export interface SpawnPoint {
  factionIndex: number;
  tileX: number;
  tileY: number;
  x: number;
  y: number;
}

export interface GameMap {
  width: number;
  height: number;
  tileSize: number;
  pixelWidth: number;
  pixelHeight: number;
  tiles: Uint8Array;
  blocked: Uint8Array; // 1 = impassable terrain or building footprint
  roads: Uint8Array; // 0 = no road, 1 = road tile
  roadFaction: Int8Array; // -1 = none, 0..N = faction index for era-evolving visuals
  variant: Uint8Array; // deterministic visual variation 0..255
  resources: ResourceNode[];
  spawns: SpawnPoint[];
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;

  const hash = (ix: number, iy: number) => {
    let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
    n = (n ^ (n >>> 13)) >>> 0;
    n = Math.imul(n, 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };

  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const n00 = hash(xi, yi);
  const n10 = hash(xi + 1, yi);
  const n01 = hash(xi, yi + 1);
  const n11 = hash(xi + 1, yi + 1);
  const nx0 = n00 + (n10 - n00) * u;
  const nx1 = n01 + (n11 - n01) * u;
  return nx0 + (nx1 - nx0) * v;
}

function fbm(x: number, y: number, seed: number): number {
  return (
    valueNoise2D(x * 0.065, y * 0.065, seed) * 0.55 +
    valueNoise2D(x * 0.14, y * 0.14, seed + 17) * 0.30 +
    valueNoise2D(x * 0.30, y * 0.30, seed + 53) * 0.15
  );
}

export function tileToWorldCenter(tx: number, ty: number, tileSize = TILE_SIZE): { x: number; y: number } {
  return { x: (tx + 0.5) * tileSize, y: (ty + 0.5) * tileSize };
}

export function worldToTile(x: number, y: number, tileSize = TILE_SIZE): { tx: number; ty: number } {
  return { tx: Math.floor(x / tileSize), ty: Math.floor(y / tileSize) };
}

export function isTileWalkable(map: GameMap, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
  return map.blocked[ty * map.width + tx] === 0;
}

export function hasRoadAtTile(map: GameMap, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
  return map.roads[ty * map.width + tx] > 0;
}

export function findNearestWalkableTile(
  map: GameMap,
  startTx: number,
  startTy: number,
  maxRadius = 10
): { tx: number; ty: number } | null {
  const cx = Math.max(0, Math.min(map.width - 1, startTx));
  const cy = Math.max(0, Math.min(map.height - 1, startTy));
  if (isTileWalkable(map, cx, cy)) return { tx: cx, ty: cy };

  for (let r = 1; r <= maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = cx + dx;
        const ty = cy + dy;
        if (isTileWalkable(map, tx, ty)) return { tx, ty };
      }
    }
  }
  return null;
}

function carvePath(
  tiles: Uint8Array,
  blocked: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  brushRadius: number
) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 0 : i / steps;
    const cx = Math.round(x0 + (x1 - x0) * t);
    const cy = Math.round(y0 + (y1 - y0) * t);
    for (let dy = -brushRadius; dy <= brushRadius; dy++) {
      for (let dx = -brushRadius; dx <= brushRadius; dx++) {
        if (dx * dx + dy * dy > brushRadius * brushRadius + 1) continue;
        const tx = cx + dx;
        const ty = cy + dy;
        if (tx <= 1 || ty <= 1 || tx >= width - 2 || ty >= height - 2) continue;
        const idx = ty * width + tx;
        if (blocked[idx] === 1) {
          tiles[idx] = TileType.Grass;
          blocked[idx] = 0;
        }
      }
    }
  }
}

export function generateMap(
  factionCount: number,
  seedString?: string,
  width = DEFAULT_MAP_SIZE,
  height = DEFAULT_MAP_SIZE
): GameMap {
  const seed = seedString
    ? hashSeed(seedString)
    : (crypto.getRandomValues(new Uint32Array(1))[0] >>> 0);
  const rng = createRng(seed);

  const tiles = new Uint8Array(width * height);
  const blocked = new Uint8Array(width * height);
  const roads = new Uint8Array(width * height);
  const roadFaction = new Int8Array(width * height);
  roadFaction.fill(-1);
  const variant = new Uint8Array(width * height);

  // 1. Base terrain: fertile valleys, forest zones, lakes, and rocky hills
  for (let ty = 0; ty < height; ty++) {
    for (let tx = 0; tx < width; tx++) {
      const idx = ty * width + tx;
      variant[idx] = Math.floor(rng() * 256);

      // Map edge rocky border (1 tile thick)
      if (tx === 0 || ty === 0 || tx === width - 1 || ty === height - 1) {
        tiles[idx] = TileType.Rock;
        blocked[idx] = 1;
        continue;
      }

      const elev = fbm(tx, ty, seed);
      const moisture = fbm(tx + 140, ty + 140, seed + 99);

      if (elev < 0.27) {
        tiles[idx] = TileType.Water;
        blocked[idx] = 1;
      } else if (elev > 0.76) {
        tiles[idx] = TileType.Rock;
        blocked[idx] = 1;
      } else if (moisture > 0.56) {
        tiles[idx] = TileType.ForestFloor;
      } else {
        tiles[idx] = TileType.Grass;
      }
    }
  }

  // 2. Fairly distributed spawn locations with calmer citybuilder spacing on 120x120
  const spawns: SpawnPoint[] = [];
  const centerX = width / 2;
  const centerY = height / 2;
  const ringRadius = Math.min(width, height) * 0.37;
  // Player always spawns bottom-left quadrant for comfortable RTS orientation
  const baseAngle = Math.PI * 0.75;

  for (let i = 0; i < factionCount; i++) {
    const angle = baseAngle + (i * Math.PI * 2) / factionCount;
    const tx = Math.max(14, Math.min(width - 15, Math.round(centerX + Math.cos(angle) * ringRadius)));
    const ty = Math.max(14, Math.min(height - 15, Math.round(centerY + Math.sin(angle) * ringRadius)));
    const world = tileToWorldCenter(tx, ty, TILE_SIZE);
    spawns.push({ factionIndex: i, tileX: tx, tileY: ty, x: world.x, y: world.y });

    // Generous flat city-building plateau around each starting Town Hall
    for (let dy = -13; dy <= 13; dy++) {
      for (let dx = -13; dx <= 13; dx++) {
        const dist = Math.hypot(dx, dy);
        if (dist > 13.2) continue;
        const x = tx + dx;
        const y = ty + dy;
        if (x <= 1 || y <= 1 || x >= width - 2 || y >= height - 2) continue;
        const idx = y * width + x;
        blocked[idx] = 0;
        tiles[idx] = dist < 5.0 ? TileType.Dirt : TileType.Grass;
      }
    }
  }

  // Guarantee broad walkable trade corridors from every spawn to center & neighboring spawns
  const midX = Math.round(centerX);
  const midY = Math.round(centerY);
  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[i];
    const next = spawns[(i + 1) % spawns.length];
    carvePath(tiles, blocked, width, height, s.tileX, s.tileY, midX, midY, 3);
    carvePath(tiles, blocked, width, height, s.tileX, s.tileY, next.tileX, next.tileY, 3);
  }

  // 3. Fair 5-resource cluster placement (food, timber, stone, ore, aether)
  const resources: ResourceNode[] = [];
  const occupiedRes = new Set<number>();
  let nextResId = 1;

  const placeCluster = (
    cx: number,
    cy: number,
    kind: ResourceKind,
    count: number,
    spread: number,
    amountPerNode: number
  ) => {
    let placed = 0;
    for (let attempt = 0; attempt < count * 10 && placed < count; attempt++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * spread;
      const tx = Math.max(2, Math.min(width - 3, Math.round(cx + Math.cos(a) * r)));
      const ty = Math.max(2, Math.min(height - 3, Math.round(cy + Math.sin(a) * r)));
      const idx = ty * width + tx;
      if (occupiedRes.has(idx)) continue;

      // Never overlap a spawn's immediate Town Hall plaza
      const tooCloseToSpawn = spawns.some((s) => Math.hypot(s.tileX - tx, s.tileY - ty) < 5.2);
      if (tooCloseToSpawn) continue;

      tiles[idx] =
        kind === 'timber'
          ? TileType.ForestFloor
          : kind === 'food'
          ? TileType.Grass
          : TileType.Dirt;
      blocked[idx] = 0;
      occupiedRes.add(idx);
      const world = tileToWorldCenter(tx, ty, TILE_SIZE);
      resources.push({
        id: nextResId++,
        kind,
        tileX: tx,
        tileY: ty,
        x: world.x,
        y: world.y,
        radius: kind === 'timber' ? 12 : kind === 'food' ? 11 : 11,
        amount: amountPerNode,
        maxAmount: amountPerNode,
      });
      placed++;
    }
  };

  // Fair starting clusters of ALL 5 raw resources around every spawn
  for (const spawn of spawns) {
    const toCenter = Math.atan2(centerY - spawn.tileY, centerX - spawn.tileX);
    const startingSpecs: Array<{
      kind: ResourceKind;
      angleOffset: number;
      dist: number;
      count: number;
      spread: number;
      amount: number;
    }> = [
      { kind: 'food', angleOffset: 1.05, dist: 7.5, count: 7, spread: 2.4, amount: 380 },
      { kind: 'timber', angleOffset: -1.15, dist: 8.2, count: 9, spread: 2.8, amount: 360 },
      { kind: 'stone', angleOffset: 2.25, dist: 8.5, count: 6, spread: 2.3, amount: 460 },
      { kind: 'ore', angleOffset: -2.25, dist: 9.2, count: 5, spread: 2.2, amount: 420 },
      { kind: 'aether', angleOffset: Math.PI, dist: 10.2, count: 4, spread: 2.0, amount: 360 },
    ];

    for (const spec of startingSpecs) {
      const a = toCenter + spec.angleOffset;
      const cx = spawn.tileX + Math.cos(a) * spec.dist;
      const cy = spawn.tileY + Math.sin(a) * spec.dist;
      placeCluster(cx, cy, spec.kind, spec.count, spec.spread, spec.amount);
    }
  }

  // Contested central Aether & Ore valley
  placeCluster(midX, midY, 'aether', 7, 3.8, 600);
  placeCluster(midX - 7, midY + 5, 'ore', 5, 2.5, 500);
  placeCluster(midX + 7, midY - 5, 'stone', 5, 2.5, 520);

  // Inner expansion ring (10 rich clusters)
  const innerKinds: ResourceKind[] = [
    'food',
    'timber',
    'stone',
    'ore',
    'aether',
    'food',
    'timber',
    'stone',
    'ore',
    'aether',
  ];
  for (let i = 0; i < innerKinds.length; i++) {
    const a = (i * Math.PI * 2) / innerKinds.length + 0.25;
    const ex = Math.round(centerX + Math.cos(a) * (width * 0.21));
    const ey = Math.round(centerY + Math.sin(a) * (height * 0.21));
    const kind = innerKinds[i];
    placeCluster(
      ex,
      ey,
      kind,
      kind === 'timber' ? 8 : kind === 'food' ? 7 : 5,
      2.8,
      kind === 'aether' ? 480 : 450
    );
  }

  // Outer frontier expansion ring (10 clusters for long-term Anno city expansion)
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI * 2) / 10 + 0.55;
    const ex = Math.round(centerX + Math.cos(a) * (width * 0.39));
    const ey = Math.round(centerY + Math.sin(a) * (height * 0.39));
    // Skip if right on top of a spawn
    if (spawns.some((s) => Math.hypot(s.tileX - ex, s.tileY - ey) < 12)) continue;
    const kind = innerKinds[(i + 2) % innerKinds.length];
    placeCluster(ex, ey, kind, kind === 'timber' ? 9 : 6, 3.0, 500);
  }

  return {
    width,
    height,
    tileSize: TILE_SIZE,
    pixelWidth: width * TILE_SIZE,
    pixelHeight: height * TILE_SIZE,
    tiles,
    blocked,
    roads,
    roadFaction,
    variant,
    resources,
    spawns,
  };
}
