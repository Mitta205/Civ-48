import {
  GameMap,
  findNearestWalkableTile,
  isTileWalkable,
  tileToWorldCenter,
  worldToTile,
} from './mapGen';
import { SpatialHash, SpatialItem } from './spatialHash';

export interface Vec2 {
  x: number;
  y: number;
}

export interface MovableUnit extends SpatialItem {
  vx: number;
  vy: number;
  facing: number;
  speed: number;
  path: Vec2[];
  pathIndex: number;
  moving: boolean;
}

export interface StaticObstacle {
  x: number;
  y: number;
  radius: number;
}

const SQRT2 = Math.SQRT2;
const DIRS: readonly [number, number, number][] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

// Reusable A* buffers to avoid per-order GC pressure
let scratchCapacity = 0;
let gScoreBuf = new Float32Array(0);
let cameFromBuf = new Int32Array(0);
let stateBuf = new Uint8Array(0); // 0=unvisited, 1=open, 2=closed

function ensureScratch(size: number) {
  if (scratchCapacity < size) {
    scratchCapacity = size;
    gScoreBuf = new Float32Array(size);
    cameFromBuf = new Int32Array(size);
    stateBuf = new Uint8Array(size);
  }
  gScoreBuf.fill(Infinity, 0, size);
  cameFromBuf.fill(-1, 0, size);
  stateBuf.fill(0, 0, size);
}

class MinHeap {
  private nodes: number[] = [];
  private scores: number[] = [];

  get size(): number {
    return this.nodes.length;
  }

  push(node: number, fScore: number): void {
    this.nodes.push(node);
    this.scores.push(fScore);
    let idx = this.nodes.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.scores[idx] >= this.scores[parent]) break;
      this.swap(idx, parent);
      idx = parent;
    }
  }

  pop(): number {
    const top = this.nodes[0];
    const lastNode = this.nodes.pop()!;
    const lastScore = this.scores.pop()!;
    if (this.nodes.length > 0) {
      this.nodes[0] = lastNode;
      this.scores[0] = lastScore;
      let idx = 0;
      const len = this.nodes.length;
      while (true) {
        const left = (idx << 1) + 1;
        const right = left + 1;
        let smallest = idx;
        if (left < len && this.scores[left] < this.scores[smallest]) smallest = left;
        if (right < len && this.scores[right] < this.scores[smallest]) smallest = right;
        if (smallest === idx) break;
        this.swap(idx, smallest);
        idx = smallest;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    const tn = this.nodes[a];
    this.nodes[a] = this.nodes[b];
    this.nodes[b] = tn;
    const ts = this.scores[a];
    this.scores[a] = this.scores[b];
    this.scores[b] = ts;
  }
}

function octileHeuristic(ax: number, ay: number, bx: number, by: number): number {
  const dx = Math.abs(ax - bx);
  const dy = Math.abs(ay - by);
  return Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy);
}

/**
 * Grid A* pathfinding with corner-cutting prevention and a hard node-expansion cap.
 * Returns a simplified array of world-space waypoints.
 */
export function findPathAStar(
  map: GameMap,
  startX: number,
  startY: number,
  goalX: number,
  goalY: number,
  maxExpandedNodes = 1200,
  roadCostFactor = 0.72
): Vec2[] {
  const startRaw = worldToTile(startX, startY, map.tileSize);
  const goalRaw = worldToTile(goalX, goalY, map.tileSize);

  const startTile = findNearestWalkableTile(map, startRaw.tx, startRaw.ty, 6);
  const goalTile = findNearestWalkableTile(map, goalRaw.tx, goalRaw.ty, 10);
  if (!startTile || !goalTile) return [];

  if (startTile.tx === goalTile.tx && startTile.ty === goalTile.ty) {
    return [{ x: goalX, y: goalY }];
  }

  const w = map.width;
  const total = w * map.height;
  ensureScratch(total);

  const startIdx = startTile.ty * w + startTile.tx;
  const goalIdx = goalTile.ty * w + goalTile.tx;

  const heap = new MinHeap();
  gScoreBuf[startIdx] = 0;
  stateBuf[startIdx] = 1;
  const startH = octileHeuristic(startTile.tx, startTile.ty, goalTile.tx, goalTile.ty);
  heap.push(startIdx, startH);

  let bestNode = startIdx;
  let bestH = startH;
  let expanded = 0;
  let reachedGoal = false;

  while (heap.size > 0 && expanded < maxExpandedNodes) {
    const current = heap.pop();
    if (stateBuf[current] === 2) continue;
    stateBuf[current] = 2;
    expanded++;

    if (current === goalIdx) {
      bestNode = current;
      reachedGoal = true;
      break;
    }

    const cx = current % w;
    const cy = (current / w) | 0;
    const curG = gScoreBuf[current];

    for (let i = 0; i < DIRS.length; i++) {
      const [dx, dy, stepCost] = DIRS[i];
      const nx = cx + dx;
      const ny = cy + dy;
      if (!isTileWalkable(map, nx, ny)) continue;

      // Prevent diagonal corner cutting around rock/water/building edges
      if (dx !== 0 && dy !== 0) {
        if (!isTileWalkable(map, cx + dx, cy) || !isTileWalkable(map, cx, cy + dy)) {
          continue;
        }
      }

      const nIdx = ny * w + nx;
      if (stateBuf[nIdx] === 2) continue;

      // Prefer road tiles so units and especially trade caravans follow the road network
      const roadFactor = map.roads[nIdx] > 0 ? roadCostFactor : 1.0;
      const tentativeG = curG + stepCost * roadFactor;
      if (tentativeG < gScoreBuf[nIdx]) {
        cameFromBuf[nIdx] = current;
        gScoreBuf[nIdx] = tentativeG;
        const h = octileHeuristic(nx, ny, goalTile.tx, goalTile.ty);
        if (h < bestH) {
          bestH = h;
          bestNode = nIdx;
        }
        stateBuf[nIdx] = 1;
        // Slight tie-breaker favors straighter, faster paths
        heap.push(nIdx, tentativeG + h * 1.001);
      }
    }
  }

  // Reconstruct tile chain from bestNode back to startIdx
  const rawTiles: Array<{ tx: number; ty: number }> = [];
  let cursor = bestNode;
  while (cursor !== -1 && cursor !== startIdx) {
    rawTiles.push({ tx: cursor % w, ty: (cursor / w) | 0 });
    cursor = cameFromBuf[cursor];
  }
  rawTiles.reverse();
  if (rawTiles.length === 0) return [];

  // Simplify collinear segments
  const waypoints: Vec2[] = [];
  for (let i = 0; i < rawTiles.length; i++) {
    const curr = rawTiles[i];
    if (i > 0 && i < rawTiles.length - 1) {
      const prev = rawTiles[i - 1];
      const next = rawTiles[i + 1];
      if (curr.tx - prev.tx === next.tx - curr.tx && curr.ty - prev.ty === next.ty - curr.ty) {
        continue;
      }
    }
    waypoints.push(tileToWorldCenter(curr.tx, curr.ty, map.tileSize));
  }

  // Preserve exact clicked destination if walkable and goal was reached
  if (reachedGoal && isTileWalkable(map, goalRaw.tx, goalRaw.ty) && waypoints.length > 0) {
    waypoints[waypoints.length - 1] = { x: goalX, y: goalY };
  }
  return waypoints;
}

/**
 * Computes evenly spaced formation target points around a clicked destination.
 */
export function computeFormationTargets(
  map: GameMap,
  centerX: number,
  centerY: number,
  count: number,
  spacing = 30
): Vec2[] {
  if (count <= 1) return [{ x: centerX, y: centerY }];
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const targets: Vec2[] = [];

  for (let i = 0; i < count; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const ox = (col - (cols - 1) / 2) * spacing;
    const oy = (row - (rows - 1) / 2) * spacing;
    const tx = centerX + ox;
    const ty = centerY + oy;
    const tile = worldToTile(tx, ty, map.tileSize);
    if (isTileWalkable(map, tile.tx, tile.ty)) {
      targets.push({ x: tx, y: ty });
    } else {
      const near = findNearestWalkableTile(map, tile.tx, tile.ty, 6);
      targets.push(near ? tileToWorldCenter(near.tx, near.ty, map.tileSize) : { x: centerX, y: centerY });
    }
  }
  return targets;
}

const neighborScratch: MovableUnit[] = [];

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Advances a unit along its A* path while applying smooth Boids separation and obstacle collision.
 */
export function stepUnitMovement<T extends MovableUnit>(
  unit: T,
  unitHash: SpatialHash<T>,
  obstacles: readonly StaticObstacle[],
  map: GameMap,
  dt: number
): void {
  let desiredVx = 0;
  let desiredVy = 0;

  // +45% movement speed bonus on constructed road tiles
  const curTile = worldToTile(unit.x, unit.y, map.tileSize);
  const onRoad =
    curTile.tx >= 0 &&
    curTile.ty >= 0 &&
    curTile.tx < map.width &&
    curTile.ty < map.height &&
    map.roads[curTile.ty * map.width + curTile.tx] > 0;
  const effectiveSpeed = onRoad ? unit.speed * 1.45 : unit.speed;

  if (unit.moving && unit.pathIndex < unit.path.length) {
    const wp = unit.path[unit.pathIndex];
    const dx = wp.x - unit.x;
    const dy = wp.y - unit.y;
    const dist = Math.hypot(dx, dy);
    const isFinal = unit.pathIndex === unit.path.length - 1;
    const arriveDist = isFinal ? 8 : 16;

    if (dist <= arriveDist) {
      unit.pathIndex++;
      if (unit.pathIndex >= unit.path.length) {
        unit.moving = false;
        unit.path.length = 0;
        unit.pathIndex = 0;
      }
    } else {
      desiredVx = (dx / dist) * effectiveSpeed;
      desiredVy = (dy / dist) * effectiveSpeed;
    }
  }

  // Boids local separation to prevent unit stacking
  const sepRadius = unit.radius * 2.55;
  const neighbors = unitHash.queryRadius(unit.x, unit.y, sepRadius, neighborScratch as unknown as T[]);
  let sepX = 0;
  let sepY = 0;

  for (let i = 0; i < neighbors.length; i++) {
    const other = neighbors[i];
    if (other.id === unit.id) continue;
    const dx = unit.x - other.x;
    const dy = unit.y - other.y;
    const distSq = dx * dx + dy * dy;
    const minDist = unit.radius + other.radius + 5;
    if (distSq < minDist * minDist) {
      const dist = Math.sqrt(distSq) || 0.01;
      const overlap = (minDist - dist) / minDist;
      const nx = distSq < 0.001 ? Math.cos(unit.id * 1.7) : dx / dist;
      const ny = distSq < 0.001 ? Math.sin(unit.id * 1.7) : dy / dist;
      const strength = unit.moving ? effectiveSpeed * 1.15 : effectiveSpeed * 0.72;
      sepX += nx * overlap * strength;
      sepY += ny * overlap * strength;
    }
  }

  const targetVx = desiredVx + sepX;
  const targetVy = desiredVy + sepY;
  const totalSpeed = Math.hypot(targetVx, targetVy);
  const maxAllowed = effectiveSpeed * 1.12;
  const scale = totalSpeed > maxAllowed ? maxAllowed / totalSpeed : 1;

  // Smooth velocity blend for organic movement feel
  const blend = unit.moving ? 0.42 : 0.35;
  unit.vx += (targetVx * scale - unit.vx) * blend;
  unit.vy += (targetVy * scale - unit.vy) * blend;

  if (!unit.moving && Math.hypot(unit.vx, unit.vy) < 4) {
    unit.vx = 0;
    unit.vy = 0;
    return;
  }

  // Axis-separated tile slide collision
  const nextX = Math.max(map.tileSize, Math.min(map.pixelWidth - map.tileSize, unit.x + unit.vx * dt));
  const nextY = Math.max(map.tileSize, Math.min(map.pixelHeight - map.tileSize, unit.y + unit.vy * dt));

  const tileXCheck = worldToTile(nextX, unit.y, map.tileSize);
  if (isTileWalkable(map, tileXCheck.tx, tileXCheck.ty)) {
    unit.x = nextX;
  } else {
    unit.vx *= -0.15;
  }

  const tileYCheck = worldToTile(unit.x, nextY, map.tileSize);
  if (isTileWalkable(map, tileYCheck.tx, tileYCheck.ty)) {
    unit.y = nextY;
  } else {
    unit.vy *= -0.15;
  }

  // Push cleanly out of buildings
  for (let i = 0; i < obstacles.length; i++) {
    const ob = obstacles[i];
    const dx = unit.x - ob.x;
    const dy = unit.y - ob.y;
    const minDist = unit.radius + ob.radius + 2;
    const distSq = dx * dx + dy * dy;
    if (distSq < minDist * minDist && distSq > 0.0001) {
      const dist = Math.sqrt(distSq);
      const push = minDist - dist;
      unit.x += (dx / dist) * push;
      unit.y += (dy / dist) * push;
    }
  }

  // Smoothly turn facing angle toward movement vector
  const moveSpeed = Math.hypot(unit.vx, unit.vy);
  if (moveSpeed > 10) {
    const desiredAngle = Math.atan2(unit.vy, unit.vx);
    const diff = normalizeAngle(desiredAngle - unit.facing);
    unit.facing = normalizeAngle(unit.facing + diff * Math.min(1, dt * 12));
  }
}
