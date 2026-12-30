import Delaunator from "delaunator";
import type { Point } from "./model";
import { pathLength, pointInPaths, pointOnPath } from "./path-math";
import { simplifyOpen } from "./artwork-trace";
import { segmentDistance } from "./tab-leads";

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a: Point, b: Point, t: number) => ({
  x: a.x + t * (b.x - a.x),
  y: a.y + t * (b.y - a.y),
});

// Use the interior Voronoi edges of a densely sampled boundary as an
// approximation of the medial axis. Work in physical sheet coordinates.
export function slotCenterlines(
  points: Point[],
  area: number,
  kerf: number,
): Point[][] {
  const perimeter = pathLength(points, true);
  const width = (2 * area) / perimeter;
  // Compact holes should keep a circular cut or a stationary pierce.
  if (
    perimeter < 3 * kerf ||
    (4 * Math.PI * area) / perimeter ** 2 > 0.69 ||
    width > kerf * 1.08 ||
    width < 1e-5
  )
    return [];
  // Exact straight slot, including long or arbitrarily rotated rectangles.
  if (points.length === 4) {
    const [a, b, c, d] = points;
    const long = distance(a, b) > distance(b, c);
    const ends = long
      ? [lerp(a, d, 0.5), lerp(b, c, 0.5)]
      : [lerp(a, b, 0.5), lerp(c, d, 0.5)];
    const length = distance(ends[0], ends[1]);
    if (
      length > kerf &&
      distance(lerp(a, c, 0.5), lerp(b, d, 0.5)) < 1e-7 &&
      Math.abs(distance(a, b) * distance(b, c) - area) < 1e-7
    ) {
      const t = kerf / (2 * length);
      return [[lerp(ends[0], ends[1], t), lerp(ends[0], ends[1], 1 - t)]];
    }
  }
  const step = width / 9;
  if (perimeter / step + points.length > 24000) return [];
  const samples: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    const n = Math.ceil(distance(a, b) / step);
    for (let j = 0; j < n; j++) samples.push(lerp(a, b, j / n));
  }
  const { triangles, halfedges } = Delaunator.from(
    samples,
    (p) => p.x,
    (p) => p.y,
  );
  const centers: Point[] = [],
    radii: number[] = [],
    graph: Set<number>[] = [];
  for (let i = 0; i < triangles.length; i += 3) {
    const a = samples[triangles[i]],
      b = samples[triangles[i + 1]],
      c = samples[triangles[i + 2]];
    const bx = b.x - a.x,
      by = b.y - a.y,
      cx = c.x - a.x,
      cy = c.y - a.y;
    const den = 2 * (bx * cy - by * cx);
    if (Math.abs(den) < 1e-14) continue;
    const u = (bx * bx + by * by) / den,
      v = (cx * cx + cy * cy) / den;
    const center = { x: a.x + cy * u - by * v, y: a.y + bx * v - cx * u };
    const r = distance(center, a);
    if (r < width * 0.22 || r > kerf * 0.85 || !pointInPaths([points], center))
      continue;
    const id = i / 3;
    centers[id] = center;
    radii[id] = r;
    graph[id] = new Set();
    for (let j = i; j < i + 3; j++) {
      const other = Math.floor(halfedges[j] / 3);
      if (!graph[other]) continue;
      graph[id].add(other);
      graph[other].add(id);
    }
  }
  const remove = (a: number, b: number) => {
    graph[a].delete(b);
    graph[b].delete(a);
  };
  // Remove short corner spurs up to their junction. Keep both ends of
  // isolated strokes, and never traverse a branch twice.
  const leaves = graph.flatMap((adj, i) => (adj.size === 1 ? [i] : []));
  const spurs: number[][] = [];
  for (const start of leaves) {
    if (graph[start].size !== 1) continue;
    const chain = [start];
    let length = 0,
      at = start;
    do {
      const next = [...graph[at]].find((n) => n !== chain.at(-2))!;
      length += distance(centers[at], centers[next]);
      at = next;
      chain.push(at);
    } while (graph[at].size === 2);
    if (graph[at].size >= 3 && length < radii[at] * 1.55) {
      spurs.push(chain);
    }
  }
  for (const chain of spurs)
    for (let i = 1; i < chain.length; i++) remove(chain[i - 1], chain[i]);
  const paths: Point[][] = [];
  const tips = graph.flatMap((adj, i) => (adj.size === 1 ? [i] : []));
  const junctions = new Set(
    graph.flatMap((adj, i) => (adj.size >= 3 ? [i] : [])),
  );
  // Start at a tip rather than piercing again at a junction.
  for (const start of [...tips, ...junctions]) {
    if (!graph[start].size) continue;
    let at = start;
    const line = [centers[at]];
    while (graph[at].size) {
      const next = graph[at].values().next().value!;
      remove(at, next);
      at = next;
      line.push(centers[at]);
    }
    const length = pathLength(line, false);
    if (length < width * 0.55) continue;
    // Allow for the round jet footprint at the ends of a narrow stroke.
    const inset = (id: number) =>
      junctions.has(id) ? 0 : Math.max(0, kerf / 2 - radii[id]);
    const left = inset(start),
      right = inset(at);
    if (left + right >= length) continue;
    const first = pointOnPath(line, false, left / length);
    const last = pointOnPath(line, false, 1 - right / length);
    let walked = 0;
    const interior = line.filter((p, i) => {
      if (i) walked += distance(line[i - 1], p);
      return walked > left && walked < length - right;
    });
    const path = simplifyOpen(
      [first, ...interior, last],
      Math.min(0.02, width * 0.04),
    );
    if (path.length > 1) paths.push(path);
  }
  // Reject a simplified chord that shortcuts across a concavity. All
  // circumcenters are interior, but a line between them may cross the outline.
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      for (let j = 0; j < points.length; j++) {
        if (
          segmentDistance(
            path[i - 1],
            path[i],
            points[j],
            points[(j + 1) % points.length],
          ) < 1e-8
        )
          return [];
      }
    }
  }
  return paths;
}
