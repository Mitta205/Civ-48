export interface SpatialItem {
  id: number;
  x: number;
  y: number;
  radius: number;
}

/**
 * Uniform Spatial Hash Grid for O(1) cell indexing and fast proximity queries.
 */
export class SpatialHash<T extends SpatialItem> {
  private readonly cellSize: number;
  private readonly invCellSize: number;
  private readonly buckets = new Map<number, T[]>();

  constructor(cellSize = 96) {
    this.cellSize = cellSize;
    this.invCellSize = 1 / cellSize;
  }

  private key(cx: number, cy: number): number {
    // Supports coordinates up to ±32k cells without collision
    return ((cx + 32768) << 16) | ((cy + 32768) & 0xffff);
  }

  clear(): void {
    this.buckets.clear();
  }

  insert(item: T): void {
    const cx = Math.floor(item.x * this.invCellSize);
    const cy = Math.floor(item.y * this.invCellSize);
    const k = this.key(cx, cy);
    let bucket = this.buckets.get(k);
    if (!bucket) {
      bucket = [];
      this.buckets.set(k, bucket);
    }
    bucket.push(item);
  }

  rebuild(items: readonly T[]): void {
    this.buckets.clear();
    for (let i = 0; i < items.length; i++) {
      this.insert(items[i]);
    }
  }

  queryRadius(x: number, y: number, radius: number, out: T[] = []): T[] {
    out.length = 0;
    const minCx = Math.floor((x - radius) * this.invCellSize);
    const maxCx = Math.floor((x + radius) * this.invCellSize);
    const minCy = Math.floor((y - radius) * this.invCellSize);
    const maxCy = Math.floor((y + radius) * this.invCellSize);
    const r2 = radius * radius;

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.buckets.get(this.key(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          const dx = item.x - x;
          const dy = item.y - y;
          const maxDist = radius + item.radius;
          if (dx * dx + dy * dy <= Math.max(r2, maxDist * maxDist)) {
            out.push(item);
          }
        }
      }
    }
    return out;
  }

  queryRect(minX: number, minY: number, maxX: number, maxY: number, out: T[] = []): T[] {
    out.length = 0;
    const minCx = Math.floor(minX * this.invCellSize);
    const maxCx = Math.floor(maxX * this.invCellSize);
    const minCy = Math.floor(minY * this.invCellSize);
    const maxCy = Math.floor(maxY * this.invCellSize);

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.buckets.get(this.key(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          if (
            item.x + item.radius >= minX &&
            item.x - item.radius <= maxX &&
            item.y + item.radius >= minY &&
            item.y - item.radius <= maxY
          ) {
            out.push(item);
          }
        }
      }
    }
    return out;
  }
}
