import type { EngineReply, Problem } from "./nesting-competition";

// Coordinates along the scan direction are continuous. Across it we reserve the
// entire projection of each polygon band. See docs/nesting-research.md.
type Span = [number, number];
type Group = Problem["groups"][number];
type Profile = {
  angle: number;
  left: number;
  top: number;
  width: number;
  height: number;
  bands: Span[][];
};
type Pose = { profile: Profile; x: number; band: number; rank: number };
type Trial = { rows: number[][]; bins: number; footprint: number };
const EPS = 1e-8;

function improves(trial: Trial, best: Trial) {
  if (trial.rows.length !== best.rows.length)
    return trial.rows.length > best.rows.length;
  if (trial.bins !== best.bins) return trial.bins < best.bins;
  return trial.footprint < best.footprint - EPS;
}

function merge(spans: Span[]) {
  const result: Span[] = [];
  for (const [a, b] of spans.sort((p, q) => p[0] - q[0])) {
    const last = result.at(-1);
    if (last && a <= last[1] + EPS) last[1] = Math.max(last[1], b);
    else result.push([a, b]);
  }
  return result;
}

function profile(
  group: Group,
  angle: number,
  transpose: boolean,
  pitch: number,
  widthLimit: number,
  heightLimit: number,
  expired: () => boolean,
): Profile | undefined {
  const rad = (angle * Math.PI) / 180,
    c = Math.cos(rad),
    s = Math.sin(rad);
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  const paths = [group.polygon, ...(group.holes ?? [])].map((path) =>
    path.map(([x, y]) => {
      const rx = c * x - s * y,
        ry = s * x + c * y;
      const u = transpose ? ry : rx,
        v = transpose ? rx : ry;
      left = Math.min(left, u);
      right = Math.max(right, u);
      top = Math.min(top, v);
      bottom = Math.max(bottom, v);
      return [u, v];
    }),
  );
  const width = right - left,
    height = bottom - top;
  if (
    !(width > EPS && height > EPS) ||
    width > widthLimit + EPS ||
    height > heightLimit + EPS
  )
    return;
  const count = Math.max(1, Math.ceil(height / pitch - 1e-10));
  const bands: Span[][] = Array.from({ length: count }, () => []);
  const crossings: number[][] = Array.from({ length: count }, () => []);
  let projections = 0;
  for (const path of paths) {
    for (let i = 0; i < path.length; i++) {
      if ((i & 127) === 0 && expired()) return;
      const a = path[i],
        b = path[(i + 1) % path.length];
      const x = a[0] - left,
        y = a[1] - top,
        dx = b[0] - a[0],
        dy = b[1] - a[1];
      const low = Math.min(y, y + dy),
        high = Math.max(y, y + dy);
      const first = Math.min(count - 1, Math.max(0, Math.floor(low / pitch)));
      const last = Math.min(count - 1, Math.floor(high / pitch));
      projections += last - first + 1;
      // Highly oscillatory contours can cross every band on every edge.
      // Bound scratch memory per orientation before allocating its intervals.
      if (projections > 200000) return;
      for (let j = first; j <= last; j++) {
        const bottomEdge = j * pitch,
          topEdge = (j + 1) * pitch,
          mid = (j + 0.5) * pitch;
        // The midline interior plus every boundary projection covers the
        // whole band, including thin fingers falling between two midlines.
        if (Math.abs(dy) < EPS)
          bands[j].push([Math.min(x, x + dx), Math.max(x, x + dx)]);
        else {
          const at = (v: number) => x + ((v - y) * dx) / dy;
          const u = at(Math.max(bottomEdge, low)),
            v = at(Math.min(topEdge, high));
          bands[j].push([Math.min(u, v), Math.max(u, v)]);
          if (low <= mid && mid < high) crossings[j].push(at(mid));
        }
      }
    }
  }
  for (let j = 0; j < count; j++) {
    const xs = crossings[j].sort((a, b) => a - b);
    for (let k = 1; k < xs.length; k += 2) bands[j].push([xs[k - 1], xs[k]]);
    bands[j] = merge(bands[j]);
  }
  return { angle, left, top, width, height, bands };
}

// Each collision forbids every translation up to the end of the occupied
// interval minus the moving interval's left edge. Jump over that whole range.
function firstGap(
  board: Span[][],
  p: Profile,
  band: number,
  limit: number,
  expired: () => boolean,
) {
  let x = 0;
  while (x + p.width <= limit + EPS) {
    let next = x;
    for (let i = 0; i < p.bands.length; i++) {
      const fixed = board[band + i];
      if (!fixed.length) continue;
      let first = 0;
      for (const [a, b] of p.bands[i]) {
        // Both interval lists are sorted. Once a fixed span is left of the
        // moving span it is left of every remaining span in this band.
        while (first < fixed.length && fixed[first][1] <= x + a + EPS) first++;
        for (
          let k = first;
          k < fixed.length && fixed[k][0] < x + b - EPS;
          k++
        ) {
          next = Math.max(next, fixed[k][1] - a);
          // Every position from x to next is already ruled out. No later band
          // can reopen that interval if it reaches beyond the sheet edge.
          if (next + p.width > limit + EPS) return Infinity;
        }
      }
    }
    if (next === x) return x;
    if (expired()) break;
    x = next;
  }
  return Infinity;
}

function measure(
  width: number,
  height: number,
  objective: Problem["objective"],
) {
  if (objective === "width") return width * 10000 + height;
  if (objective === "height") return height * 10000 + width;
  return width * height;
}

function sampledAngles(angles: number[], pass: number) {
  if (angles.length <= 12) return angles;
  // Keep principal orientations available while sampling other permitted
  // angles at a new phase on each pass. Grain and fixed angles come from CAM.
  const selected = new Set<number>([angles[0]]);
  for (const angle of angles) if (angle % 90 === 0) selected.add(angle);
  for (let i = 0; i < 12; i++)
    selected.add(
      angles[(Math.floor((i * angles.length) / 12) + pass) % angles.length],
    );
  return [...selected];
}

function packPass(
  problem: Problem,
  order: number[],
  pass: number,
  expired: () => boolean,
) {
  const transpose = pass % 2 === 1;
  const width = transpose ? problem.height : problem.width,
    height = transpose ? problem.width : problem.height;
  const strips = [40, 72, 112][Math.floor(pass / 2) % 3],
    pitch = height / strips;
  const remaining = problem.groups.map((g) => g.count);
  const families = new Map<string, number[]>();
  for (const id of order) {
    const key = problem.groups[id].setKey ?? String(id);
    if (!families.has(key)) families.set(key, []);
    families.get(key)!.push(id);
  }
  const profiles = new Map<number, Profile[]>();
  const orientations = (id: number) => {
    let result = profiles.get(id);
    if (result) return result;
    result = [];
    const seen = new Set<string>(),
      group = problem.groups[id];
    const angles = sampledAngles(group.angles, pass);
    // The leading orientation of an otherwise equal first piece can expose
    // or block a notch. Vary that choice on later passes.
    const first = Math.floor(pass / 2) % angles.length;
    for (const angle of [...angles.slice(first), ...angles.slice(0, first)]) {
      if (expired()) break;
      const p = profile(group, angle, transpose, pitch, width, height, expired);
      if (!p) continue;
      // Different source angles may produce the same translated shape.
      const signature =
        p.bands
          .map((row) =>
            row
              .map(([a, b]) => [a.toFixed(4), b.toFixed(4)].join(","))
              .join("/"),
          )
          .join("|") +
        ":" +
        p.height.toFixed(4);
      if (!seen.has(signature)) {
        seen.add(signature);
        result.push(p);
      }
    }
    profiles.set(id, result);
    return result;
  };
  const score = (w: number, h: number) =>
    transpose
      ? measure(h, w, problem.objective)
      : measure(w, h, problem.objective);
  // A full-width row sometimes leaves room for a second row that a locally
  // compact cluster would strand. Only final scoring uses the job objective.
  const placementScore = (w: number, h: number) =>
    pass % 6 < 2
      ? score(w, h)
      : measure(w, h, pass % 6 < 4 ? "height" : "width");
  const rows: number[][] = [];
  let bins = 0,
    footprint = 0;
  while (bins < problem.bins && remaining.some((n) => n > 0) && !expired()) {
    const board: Span[][] = Array.from({ length: strips }, () => []);
    const pattern: number[][] = [];
    let usedW = 0,
      usedH = 0;
    const place = (id: number) => {
      let best: Pose | undefined;
      for (const p of orientations(id)) {
        for (let band = 0; band + p.bands.length <= strips; band++) {
          if (expired()) return false;
          const y = band * pitch;
          const minScore = placementScore(
            Math.max(usedW, p.width),
            Math.max(usedH, y + p.height),
          );
          if (best && minScore > best.rank + EPS) break;
          if (
            best &&
            minScore >= best.rank - EPS &&
            (band > best.band || (band === best.band && best.x === 0))
          )
            break;
          const x = firstGap(board, p, band, width, expired);
          if (!Number.isFinite(x)) continue;
          const rank = placementScore(
            Math.max(usedW, x + p.width),
            Math.max(usedH, y + p.height),
          );
          if (
            !best ||
            rank < best.rank - EPS ||
            (Math.abs(rank - best.rank) <= EPS &&
              (band < best.band || (band === best.band && x < best.x)))
          ) {
            best = { profile: p, x, band, rank };
          }
          if (x === 0 && rank === minScore) break;
        }
      }
      if (!best) return false;
      const { profile: p, x, band } = best,
        y = band * pitch;
      for (let i = 0; i < p.bands.length; i++) {
        const shifted = p.bands[i].map(([a, b]): Span => [a + x, b + x]);
        board[band + i] = merge(board[band + i].concat(shifted));
      }
      const u = x - p.left,
        v = y - p.top;
      pattern.push([id, bins, transpose ? v : u, transpose ? u : v, p.angle]);
      usedW = Math.max(usedW, x + p.width);
      usedH = Math.max(usedH, y + p.height);
      remaining[id]--;
      return true;
    };
    if (problem.completeSets) {
      // Commit whole rounds. A failed round's partial board is discarded when
      // this sheet closes. Restore counts so another sheet can try the set.
      while (!expired()) {
        const start = pattern.length,
          w = usedW,
          h = usedH;
        let full = true;
        for (const members of families.values()) {
          if (!members.some((id) => remaining[id] > 0 && place(id))) {
            full = false;
            break;
          }
        }
        if (!full) {
          for (const row of pattern.splice(start)) remaining[row[0]]++;
          usedW = w;
          usedH = h;
          break;
        }
      }
    } else {
      for (const id of order) {
        while (remaining[id] > 0 && !expired() && place(id)) {
          /* fill current sheet */
        }
        if (expired()) break;
      }
    }
    if (!pattern.length) break;
    rows.push(...pattern);
    footprint += score(usedW, usedH);
    bins++;
    // Replay the identical pattern on matching stock while demand supports
    // every member. This saves a full geometric search per repeated sheet.
    const counts = new Map<number, number>();
    for (const [id] of pattern) counts.set(id, (counts.get(id) ?? 0) + 1);
    const repeats = Math.min(
      problem.bins - bins,
      ...[...counts].map(([id, n]) => Math.floor(remaining[id] / n)),
    );
    for (let repeat = 0; repeat < repeats; repeat++) {
      for (const [id, , x, y, a] of pattern) {
        rows.push([id, bins, x, y, a]);
        remaining[id]--;
      }
      bins++;
      footprint += score(usedW, usedH);
    }
  }
  return { rows, bins, footprint };
}

// With a known horizontal offset, compare facing silhouettes on every common
// column. Their most restrictive separation is a safe pitch for the next row.
function rowGap(p: Profile, shift: number, pitch: number) {
  if (Math.abs(shift) >= p.height - EPS) return 0;
  const low = Math.floor(shift / pitch),
    high = Math.ceil(shift / pitch);
  let gap = 0;
  for (let i = 0; i < p.bands.length; i++) {
    const moving = p.bands[i];
    if (!moving.length) continue;
    for (
      let j = Math.max(0, i + low);
      j <= Math.min(i + high, p.bands.length - 1);
      j++
    ) {
      const fixed = p.bands[j];
      if (fixed.length) gap = Math.max(gap, fixed.at(-1)![1] - moving[0][0]);
    }
  }
  return gap;
}

function repeatedRows(problem: Problem, expired: () => boolean): Trial {
  let best: Trial = { rows: [], bins: 0, footprint: Infinity };
  const group = problem.groups[0];
  for (const transpose of [false, true]) {
    const width = transpose ? problem.height : problem.width,
      height = transpose ? problem.width : problem.height;
    for (const angle of sampledAngles(group.angles, 0)) {
      if (expired()) return best;
      // About 512 bands across the sheet keep contact checks cheap. The pitch
      // used to place rows below is continuous, independent of this resolution.
      const pitch = width / 512;
      const p = profile(
        group,
        angle,
        !transpose,
        pitch,
        height,
        width,
        expired,
      );
      if (!p) continue;
      const w = p.height,
        h = p.width;
      const maxColumns = Math.floor((width + EPS) / w);
      const spacings = new Set([w, w * 1.06]);
      if (maxColumns > 1) spacings.add((width - w) / (maxColumns - 1));
      for (const spacing of spacings)
        for (const fraction of [0, 0.25, 0.5, 0.75]) {
          if (expired()) return best;
          const phase = spacing * fraction;
          const down = Math.max(
            rowGap(p, phase, pitch),
            rowGap(p, phase - spacing, pitch),
          );
          const back = Math.max(
            rowGap(p, -phase, pitch),
            rowGap(p, spacing - phase, pitch),
          );
          // Same-phase rows two apart must also clear one another.
          const period = Math.max(h, down + back);
          const pattern: Span[] = [];
          for (let r = 0; pattern.length < group.count; r++) {
            const offset = r % 2 ? phase : 0;
            const y = Math.floor(r / 2) * period + (r % 2 ? down : 0);
            if (y + h > height + EPS) break;
            for (let col = 0; pattern.length < group.count; col++) {
              const x = offset + col * spacing;
              if (x + w > width + EPS) break;
              pattern.push([x, y]);
            }
          }
          if (!pattern.length) continue;
          const placed = Math.min(group.count, problem.bins * pattern.length);
          const bins = Math.ceil(placed / pattern.length);
          if (
            placed < best.rows.length ||
            (placed === best.rows.length && bins > best.bins)
          )
            continue;
          const rows: number[][] = [];
          let footprint = 0;
          for (let bin = 0; bin < bins; bin++) {
            let usedW = 0,
              usedH = 0;
            for (const [x, y] of pattern) {
              if (rows.length === placed) break;
              const u = x - p.top,
                v = y - p.left;
              rows.push([0, bin, transpose ? v : u, transpose ? u : v, angle]);
              usedW = Math.max(usedW, x + w);
              usedH = Math.max(usedH, y + h);
            }
            footprint += transpose
              ? measure(usedH, usedW, problem.objective)
              : measure(usedW, usedH, problem.objective);
          }
          const trial = { rows, bins, footprint };
          if (improves(trial, best)) best = trial;
        }
    }
  }
  return best;
}

export function solveScanline(
  problem: Problem,
  deadline: number,
  lane = 0,
  lanes = 1,
): EngineReply {
  const expired = () => Date.now() >= deadline;
  const area = (path: number[][]) =>
    Math.abs(
      path.reduce((sum, [x, y], i) => {
        const [nx, ny] = path[(i + 1) % path.length];
        return sum + x * ny - y * nx;
      }, 0),
    ) / 2;
  const sizes = problem.groups.map((g) => area(g.polygon));
  const initial = sizes.map((_, i) => i).sort((a, b) => sizes[b] - sizes[a]);
  // Mixed jobs keep their original adaptive order search on lane zero. Each
  // additional lane starts at a different family and explores its own swaps.
  if (lane && initial.length > 1) {
    const shift =
      1 +
      Math.floor(((lane - 1) * (initial.length - 1)) / Math.max(1, lanes - 1));
    initial.push(...initial.splice(0, shift));
  }
  let best: Trial = { rows: [], bins: 0, footprint: Infinity },
    bestOrder = initial;
  if (!lane && initial.length === 1 && problem.groups[0].count >= 4) {
    const rowDeadline =
      Date.now() + Math.min(400, Math.max(0, (deadline - Date.now()) / 5));
    best = repeatedRows(problem, () => Date.now() >= rowDeadline);
  }
  let seed = (problem.seed + Math.imul(lane, 2654435761)) >>> 0;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * n);
  };
  for (let pass = 0; pass < 12 && !expired() && initial.length; pass++) {
    // The order of a single family cannot change between passes. Its axis,
    // pitch and rotation trials can be divided without a dependency barrier.
    if (initial.length === 1 && pass % lanes !== lane) continue;
    const order =
      pass < 2 ? initial : pass < 4 ? [...initial].reverse() : [...bestOrder];
    if (pass >= 4 && order.length > 1) {
      const a = draw(order.length),
        b = (a + 1 + draw(order.length - 1)) % order.length;
      [order[a], order[b]] = [order[b], order[a]];
    }
    const trial = packPass(problem, order, pass, expired);
    if (improves(trial, best)) {
      best = trial;
      bestOrder = order;
    }
  }
  return best.rows.length
    ? { rows: best.rows }
    : {
        error: expired()
          ? "Time limit before a placement"
          : "No feasible placement found",
      };
}
