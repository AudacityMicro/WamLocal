import type { EngineReply, Problem } from "./nesting-competition";

// Beam search over placement order, orientation and free rectangles. A block
// contains either a single clearance outline or two separated copies.
type Rect = { x: number; y: number; w: number; h: number };
type Member = { x: number; y: number; angle: number };
type Block = {
  group: number;
  w: number;
  h: number;
  members: Member[];
  area: number;
};
type Pose = { block: Block; x: number; y: number };
type Chain = Pose & { parent?: Chain };
type State = {
  free: Rect[];
  left: number[];
  sets: number[];
  tail?: Chain;
  copies: number;
  w: number;
  h: number;
  area: number;
};
type Trial = { rows: number[][]; sheets: number; score: number };
const EPS = 1e-8;
const axes = Array.from({ length: 16 }, (_, i) => [
  Math.cos((i * Math.PI) / 16),
  Math.sin((i * Math.PI) / 16),
]);
const key = (n: number) => Math.round(n * 1e5);

function footprint(w: number, h: number, problem: Problem) {
  if (problem.objective === "width") return w * 10000 + h;
  if (problem.objective === "height") return h * 10000 + w;
  return w * h;
}

function orientations(problem: Problem, group: number, deadline: number) {
  const { polygon, angles } = problem.groups[group];
  if (Date.now() >= deadline) return [];
  // Keep a spread of legal angles as well as angles that square a long edge
  // to the sheet. Fixed and grain-restricted groups can only use their list.
  let edge = 0,
    longest = 0,
    area = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x, y] = polygon[i],
      [u, v] = polygon[(i + 1) % polygon.length];
    area += x * v - u * y;
    const d = (x - u) ** 2 + (y - v) ** 2;
    if (d > longest) {
      longest = d;
      edge = (Math.atan2(v - y, u - x) * 180) / Math.PI;
    }
  }
  const allowed = new Set<number>();
  const samples = Math.min(12, angles.length);
  for (let i = 0; i < samples; i++)
    allowed.add(angles[Math.floor((i * angles.length) / samples)]);
  for (let turn = 0; turn < 360; turn += 90) {
    const distance = (a: number) =>
      Math.abs(((a + edge - turn + 900) % 360) - 180);
    if (angles.length)
      allowed.add(
        angles.reduce((a, b) => (distance(a) <= distance(b) ? a : b)),
      );
  }
  const result = [];
  for (const angle of allowed) {
    if (Date.now() >= deadline) break;
    const radians = (angle * Math.PI) / 180,
      c = Math.cos(radians),
      s = Math.sin(radians);
    const points = polygon.map(([x, y]) => [c * x - s * y, s * x + c * y]);
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const [x, y] of points) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    const w = x1 - x0,
      h = y1 - y0;
    if (
      w <= EPS ||
      h <= EPS ||
      w > problem.width + EPS ||
      h > problem.height + EPS
    )
      continue;
    const single: Block = {
      group,
      w,
      h,
      area: Math.abs(area) / 2,
      members: [{ x: -x0, y: -y0, angle }],
    };
    const limits = axes.map(([nx, ny]) => {
      let lo = Infinity,
        hi = -Infinity;
      for (const [x, y] of points) {
        const v = nx * (x - x0) + ny * (y - y0);
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      return [lo, hi];
    });
    result.push({ single, limits });
  }
  return result;
}
type Orientation = ReturnType<typeof orientations>[number];

// A separating line between the projections certifies every pair offered to
// the beam. Slide along that line until two bounding edges align. This tests
// close contacts without a quadratic polygon-pair construction.
function pairBlocks(shapes: Orientation[], problem: Problem, deadline: number) {
  const pairs: Block[] = [];
  for (const a of shapes)
    for (const b of shapes) {
      if (Date.now() >= deadline) return pairs;
      const p = a.single,
        q = b.single;
      const separateArea = p.w * p.h + q.w * q.h;
      if (p.area + q.area >= separateArea * 0.995) continue;
      const add = (dx: number, dy: number) => {
        const x0 = Math.min(0, dx),
          y0 = Math.min(0, dy);
        const w = Math.max(p.w, dx + q.w) - x0,
          h = Math.max(p.h, dy + q.h) - y0;
        if (
          w > problem.width + EPS ||
          h > problem.height + EPS ||
          w * h >= separateArea * 0.995
        )
          return;
        if (pairs.some((r) => r.w <= w + EPS && r.h <= h + EPS)) return;
        for (let i = pairs.length - 1; i >= 0; i--)
          if (w <= pairs[i].w + EPS && h <= pairs[i].h + EPS)
            pairs.splice(i, 1);
        const m = p.members[0],
          n = q.members[0];
        pairs.push({
          group: p.group,
          w,
          h,
          area: p.area + q.area,
          members: [
            { ...m, x: m.x - x0, y: m.y - y0 },
            { ...n, x: n.x + dx - x0, y: n.y + dy - y0 },
          ],
        });
      };
      for (const [i, [nx, ny]] of axes.entries()) {
        for (const contact of [
          a.limits[i][1] - b.limits[i][0],
          a.limits[i][0] - b.limits[i][1],
        ]) {
          // Rounded clearance outlines can need a small shift on both axes.
          // Try the closest contact to aligned centers and both ends of the
          // contact segment that still fit the sheet.
          const cx = (p.w - q.w) / 2,
            cy = (p.h - q.h) / 2;
          const shift = contact - nx * cx - ny * cy;
          add(cx + shift * nx, cy + shift * ny);
          if (Math.abs(nx) > EPS)
            for (const dy of [
              0,
              p.h - q.h,
              p.h,
              -q.h,
              p.h - problem.height,
              problem.height - q.h,
            ])
              add((contact - ny * dy) / nx, dy);
          if (Math.abs(ny) > EPS)
            for (const dx of [
              0,
              p.w - q.w,
              p.w,
              -q.w,
              p.w - problem.width,
              problem.width - q.w,
            ])
              add(dx, (contact - nx * dx) / ny);
        }
      }
    }
  return pairs;
}

// Split every intersecting free rectangle. The surviving maximal rectangles
// can overlap one another, but each is disjoint from all reserved blocks.
function reserve(free: Rect[], box: Rect) {
  const result: Rect[] = [];
  const right = box.x + box.w,
    top = box.y + box.h;
  for (const r of free) {
    const rx = r.x + r.w,
      ry = r.y + r.h;
    if (
      right <= r.x + EPS ||
      box.x >= rx - EPS ||
      top <= r.y + EPS ||
      box.y >= ry - EPS
    ) {
      result.push(r);
      continue;
    }
    if (box.x > r.x + EPS) result.push({ ...r, w: box.x - r.x });
    if (right < rx - EPS) result.push({ ...r, x: right, w: rx - right });
    if (box.y > r.y + EPS) result.push({ ...r, h: box.y - r.y });
    if (top < ry - EPS) result.push({ ...r, y: top, h: ry - top });
  }
  // Examine larger spaces first so equal rectangles keep one representative.
  result.sort((a, b) => b.w * b.h - a.w * a.h);
  const maximal: Rect[] = [];
  for (const r of result)
    if (
      !maximal.some(
        (q) =>
          r.x >= q.x - EPS &&
          r.y >= q.y - EPS &&
          r.x + r.w <= q.x + q.w + EPS &&
          r.y + r.h <= q.y + q.h + EPS,
      )
    )
      maximal.push(r);
  return maximal;
}

type Ranked<T> = { value: T; rank: number; signature: string };
function retain<T>(list: Ranked<T>[], entry: Ranked<T>, limit: number) {
  if (list.length === limit && entry.rank >= list[list.length - 1].rank) return;
  const duplicate = list.findIndex((v) => v.signature === entry.signature);
  if (duplicate >= 0) {
    if (list[duplicate].rank <= entry.rank) return;
    list.splice(duplicate, 1);
  }
  const index = list.findIndex((other) => other.rank > entry.rank);
  list.splice(index < 0 ? list.length : index, 0, entry);
  if (list.length > limit) list.pop();
}

function searchSheet(
  problem: Problem,
  blocks: Block[],
  demand: number[],
  families: number[],
  familyCount: number,
  width: number,
  deadline: number,
) {
  const seed: State = {
    free: [{ x: 0, y: 0, w: problem.width, h: problem.height }],
    left: demand,
    sets: Array(familyCount).fill(0),
    w: 0,
    h: 0,
    area: 0,
    copies: 0,
  };
  const round = problem.completeSets ? familyCount : 1;
  let best = seed;
  // Index frontiers by individual copies. A two-piece block joins the same
  // competition as a branch that placed two singles in successive steps.
  let frontier: Ranked<State>[] = [{ value: seed, rank: 0, signature: "" }],
    next: Ranked<State>[] = [],
    twoAhead: Ranked<State>[] = [];
  const scale = problem.width * problem.height;
  while ((frontier.length || next.length) && Date.now() < deadline) {
    for (const { value: state } of frontier) {
      const moves: [Ranked<Pose>[], Ranked<Pose>[]] = [[], []];
      for (const block of blocks) {
        if (Date.now() >= deadline) break;
        const id = block.group,
          n = block.members.length;
        if (state.left[id] < n) continue;
        if (
          round > 1 &&
          (n !== 1 ||
            state.sets[families[id]] > Math.floor(state.copies / round))
        )
          continue;
        const choices = moves[n - 1];
        for (const r of state.free) {
          if (block.w > r.w + EPS || block.h > r.h + EPS) continue;
          const w = Math.max(state.w, r.x + block.w),
            h = Math.max(state.h, r.y + block.h);
          const envelope =
            problem.objective === "width"
              ? w / problem.width
              : problem.objective === "height"
                ? h / problem.height
                : (w * h) / scale;
          // Reward filling the current envelope and using awkward spaces.
          // Larger pieces get priority on a multi-sheet job.
          const shortFit = Math.min(
            (r.w - block.w) / problem.width,
            (r.h - block.h) / problem.height,
          );
          const guide =
            envelope -
            ((problem.bins === 1 ? 1 : 1.9) * (state.area + block.area)) /
              scale +
            0.08 * shortFit;
          if (
            choices.length >= width &&
            guide >= choices[choices.length - 1].rank
          )
            continue;
          const signature = [
            id,
            key(block.w),
            key(block.h),
            key(r.x),
            key(r.y),
          ].join("/");
          retain(
            choices,
            { value: { block, x: r.x, y: r.y }, rank: guide, signature },
            width,
          );
        }
      }
      for (const choices of moves)
        for (const { value: pose, rank } of choices) {
          const { block, x, y } = pose,
            n = block.members.length;
          const target = n === 1 ? next : twoAhead;
          if (target.length >= width && rank >= target[target.length - 1].rank)
            continue;
          const left = state.left.slice();
          left[block.group] -= n;
          const sets = state.sets.slice();
          sets[families[block.group]] += n;
          const free = reserve(state.free, { x, y, w: block.w, h: block.h });
          const child: State = {
            left,
            sets,
            free,
            w: Math.max(state.w, x + block.w),
            h: Math.max(state.h, y + block.h),
            copies: state.copies + n,
            area: state.area + block.area,
            tail: { ...pose, parent: state.tail },
          };
          if (
            child.copies % round === 0 &&
            (child.copies > best.copies ||
              (child.copies === best.copies &&
                footprint(child.w, child.h, problem) <
                  footprint(best.w, best.h, problem)))
          )
            best = child;
          const signature =
            left.join(",") +
            "|" +
            free
              .map((r) => [r.x, r.y, r.w, r.h].map(key).join(","))
              .sort()
              .join("/");
          retain(target, { value: child, rank, signature }, width);
        }
      if (Date.now() >= deadline) break;
    }
    frontier = next;
    next = twoAhead;
    twoAhead = [];
  }
  return best;
}

function pack(
  problem: Problem,
  blocks: Block[],
  families: number[],
  familyCount: number,
  width: number,
  deadline: number,
): Trial {
  const remaining = problem.groups.map((g) => g.count);
  const trial: Trial = { rows: [], sheets: 0, score: 0 };
  while (
    trial.sheets < problem.bins &&
    remaining.some((n) => n > 0) &&
    Date.now() < deadline
  ) {
    const sheet = searchSheet(
      problem,
      blocks,
      remaining,
      families,
      familyCount,
      width,
      deadline,
    );
    if (!sheet.copies) break;
    const used = remaining.map((n, i) => n - sheet.left[i]);
    let repeats = problem.bins - trial.sheets;
    for (const [i, n] of used.entries())
      if (n) repeats = Math.min(repeats, Math.floor(remaining[i] / n));
    for (let repeat = 0; repeat < repeats; repeat++) {
      for (let pose = sheet.tail; pose; pose = pose.parent) {
        const group = pose.block.group;
        for (const member of pose.block.members)
          trial.rows.push([
            group,
            trial.sheets,
            pose.x + member.x,
            pose.y + member.y,
            member.angle,
          ]);
        remaining[group] -= pose.block.members.length;
      }
      trial.sheets++;
      trial.score += footprint(sheet.w, sheet.h, problem);
    }
  }
  return trial;
}

export function solveBeam(
  problem: Problem,
  deadline: number,
  lane = 0,
  lanes = 1,
): EngineReply {
  const start = Date.now(),
    budget = deadline - start;
  if (budget <= 0) return { error: "Time limit before a placement" };
  const shapes = problem.groups.map((_, i) =>
    orientations(problem, i, deadline),
  );
  const blocks: Block[] = [];
  for (const group of shapes) {
    const seen = new Set<string>();
    for (const { single } of group) {
      const signature = key(single.w) + "/" + key(single.h);
      if (!seen.has(signature)) {
        seen.add(signature);
        blocks.push(single);
      }
    }
  }
  const keys = new Map<string, number>();
  const families = problem.groups.map((g, i) => {
    const k = g.setKey ?? String(i);
    if (!keys.has(k)) keys.set(k, keys.size);
    return keys.get(k)!;
  });
  let best: Trial =
    lane === 0
      ? pack(problem, blocks, families, keys.size, 1, start + budget * 0.18)
      : { rows: [], sheets: 0, score: Infinity };
  if (!problem.completeSets || keys.size === 1) {
    const until = start + budget * 0.32;
    for (const [i, group] of shapes.entries()) {
      if (Date.now() >= until) break;
      if (problem.groups[i].count >= 2)
        blocks.push(...pairBlocks(group, problem, until));
    }
  }
  const passes = [
    [2, start + budget * 0.48],
    [6, start + budget * 0.72],
    [16, deadline],
  ];
  for (const [i, [width, serialUntil]] of passes.entries()) {
    if (i % lanes !== lane) continue;
    const until = i + lanes >= passes.length ? deadline : serialUntil;
    if (Date.now() >= until) continue;
    const trial = pack(problem, blocks, families, keys.size, width, until);
    if (
      trial.rows.length > best.rows.length ||
      (trial.rows.length === best.rows.length &&
        (trial.sheets < best.sheets ||
          (trial.sheets === best.sheets && trial.score < best.score)))
    )
      best = trial;
  }
  return best.rows.length
    ? { rows: best.rows }
    : {
        error:
          Date.now() >= deadline
            ? "Time limit before a placement"
            : "No feasible placement found",
      };
}
