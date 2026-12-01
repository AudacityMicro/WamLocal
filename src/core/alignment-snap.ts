import type { Part, Point } from "./model";
import { partBounds } from "./geometry";

/** Snap a moving selection's bounding edges/center to stationary part bounds. */
export function snapPartAlignment(
  moving: Part[],
  stationary: Part[],
  delta: Point,
  tolerance: number,
) {
  if (!moving.length || !stationary.length)
    return { delta, guides: {} as Partial<Point> };
  const boxes = moving.map(partBounds);
  const left = Math.min(...boxes.map((b) => b.x)) + delta.x;
  const top = Math.min(...boxes.map((b) => b.y)) + delta.y;
  const right = Math.max(...boxes.map((b) => b.x + b.width)) + delta.x;
  const bottom = Math.max(...boxes.map((b) => b.y + b.height)) + delta.y;
  const sources = {
    x: [left, (left + right) / 2, right],
    y: [top, (top + bottom) / 2, bottom],
  };
  const result = { delta: { ...delta }, guides: {} as Partial<Point> };
  for (const axis of ["x", "y"] as const) {
    let closest = tolerance + 1e-9;
    for (const part of stationary) {
      const b = partBounds(part);
      const size = axis === "x" ? b.width : b.height;
      for (const target of [b[axis], b[axis] + size / 2, b[axis] + size])
        for (const source of sources[axis]) {
          const offset = target - source;
          if (Math.abs(offset) < closest) {
            closest = Math.abs(offset);
            result.delta[axis] = delta[axis] + offset;
            result.guides[axis] = target;
          }
        }
    }
  }
  return result;
}
