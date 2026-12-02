import type { EngineReply, Problem } from "./nesting-competition";

type Box = { w: number; h: number; dx: number; dy: number; angle: number };
type Step = { left: number; right: number; height: number };
type Pose = { box: Box; x: number; y: number; waste: number; score: number };
const EPS = 1e-8;

// Each angle is measured once per family, regardless of its copy count.
function boxes(
  group: Problem["groups"][number],
  problem: Problem,
  deadline: number,
) {
  const options: Box[] = [];
  const seen = new Set<string>();
  for (const angle of group.angles) {
    if (Date.now() >= deadline) break;
    const rad = (angle * Math.PI) / 180,
      c = Math.cos(rad),
      s = Math.sin(rad);
    let left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity;
    for (const [x, y] of group.polygon) {
      const u = x * c - y * s,
        v = x * s + y * c;
      left = Math.min(left, u);
      right = Math.max(right, u);
      top = Math.min(top, v);
      bottom = Math.max(bottom, v);
    }
    const w = right - left,
      h = bottom - top;
    if (
      w <= EPS ||
      h <= EPS ||
      w > problem.width + EPS ||
      h > problem.height + EPS
    )
      continue;
    const key = w.toFixed(6) + "/" + h.toFixed(6);
    if (!seen.has(key)) {
      seen.add(key);
      options.push({ w, h, dx: -left, dy: -top, angle });
    }
  }
  // At equal local cost, prefer the orientation that can tile more copies
  // across the whole sheet. This avoids starting a row that strands the next.
  const capacity = (b: Box) =>
    Math.floor((problem.width + EPS) / b.w) *
    Math.floor((problem.height + EPS) / b.h);
  return options.sort(
    (a, b) => capacity(b) - capacity(a) || a.w * a.h - b.w * b.h,
  );
}

function measure(w: number, h: number, objective: Problem["objective"]) {
  if (objective === "width") return w * 10000 + h;
  if (objective === "height") return h * 10000 + w;
  return w * h;
}

// Anchor either end of a box to a skyline corner. The tallest covered step
// supports the box. The area between its base and the steps is lost space.
function findPose(
  steps: Step[],
  options: Box[],
  width: number,
  height: number,
  usedW: number,
  usedH: number,
  objective: Problem["objective"],
  minWaste: boolean,
  deadline: number,
) {
  let best: Pose | undefined;
  for (const box of options) {
    for (let i = 0; i < steps.length; i++) {
      if (Date.now() >= deadline) return best;
      for (const dir of [1, -1]) {
        const x = dir === 1 ? steps[i].left : steps[i].right - box.w;
        if (x < -EPS || x + box.w > width + EPS) continue;
        let y = 0,
          occupied = 0;
        for (let j = i; j >= 0 && j < steps.length; j += dir) {
          const step = steps[j];
          const overlap =
            Math.min(x + box.w, step.right) - Math.max(x, step.left);
          if (overlap <= EPS) break;
          y = Math.max(y, step.height);
          occupied += overlap * step.height;
        }
        if (y + box.h > height + EPS) continue;
        const waste = Math.max(0, y * box.w - occupied);
        const score = measure(
          Math.max(usedW, x + box.w),
          Math.max(usedH, y + box.h),
          objective,
        );
        if (best) {
          const first = minWaste ? waste - best.waste : score - best.score;
          const second = minWaste ? score - best.score : waste - best.waste;
          const order =
            Math.abs(first) > EPS
              ? first
              : Math.abs(second) > EPS
                ? second
                : y - best.y || x - best.x;
          if (order >= 0) continue;
        }
        best = { box, x, y, waste, score };
      }
    }
  }
  return best;
}

function raise(steps: Step[], { box, x, y }: Pose) {
  const next: Step[] = [];
  const append = (left: number, right: number, height: number) => {
    if (right - left <= EPS) return;
    const last = next.at(-1);
    if (last && last.height === height) last.right = right;
    else next.push({ left, right, height });
  };
  for (const step of steps) {
    append(step.left, Math.min(step.right, x), step.height);
    append(Math.max(step.left, x), Math.min(step.right, x + box.w), y + box.h);
    append(Math.max(step.left, x + box.w), step.right, step.height);
  }
  return next;
}

function pack(
  problem: Problem,
  variants: Box[][],
  transpose: boolean,
  minWaste: boolean,
  deadline: number,
) {
  const width = transpose ? problem.height : problem.width;
  const height = transpose ? problem.width : problem.height;
  const objective =
    transpose && problem.objective === "width"
      ? "height"
      : transpose && problem.objective === "height"
        ? "width"
        : problem.objective;
  const options = transpose
    ? variants.map((group) => group.map((b) => ({ ...b, w: b.h, h: b.w })))
    : variants;
  const priority = options.map((group) =>
    group.length
      ? Math.min(
          ...group.map((b) => (minWaste ? b.w * b.h : Math.max(b.w, b.h))),
        )
      : 0,
  );
  const order = options
    .map((_, i) => i)
    .sort((a, b) => priority[b] - priority[a]);
  const remaining = problem.groups.map((g) => g.count);
  const families = new Map<string, number[]>();
  for (const i of order) {
    const key = problem.groups[i].setKey ?? String(i);
    if (!families.has(key)) families.set(key, []);
    families.get(key)!.push(i);
  }
  const rows: number[][] = [];
  const rounds = [...families.values()];
  let sheets = 0,
    score = 0;
  for (let bin = 0; bin < problem.bins && Date.now() < deadline; bin++) {
    const start = rows.length;
    let steps: Step[] = [{ left: 0, right: width, height: 0 }];
    let usedW = 0,
      usedH = 0;
    const place = (i: number) => {
      if (!remaining[i] || Date.now() >= deadline) return false;
      const pose = findPose(
        steps,
        options[i],
        width,
        height,
        usedW,
        usedH,
        objective,
        minWaste,
        deadline,
      );
      if (!pose) return false;
      const { box, x, y } = pose;
      steps = raise(steps, pose);
      usedW = Math.max(usedW, x + box.w);
      usedH = Math.max(usedH, y + box.h);
      rows.push([
        i,
        bin,
        (transpose ? y : x) + box.dx,
        (transpose ? x : y) + box.dy,
        box.angle,
      ]);
      remaining[i]--;
      return true;
    };
    if (problem.completeSets) {
      while (Date.now() < deadline) {
        const before = rows.length,
          w = usedW,
          h = usedH;
        if (!rounds.every((group) => group.some(place))) {
          for (const [i] of rows.splice(before)) remaining[i]++;
          usedW = w;
          usedH = h;
          break;
        }
      }
    } else {
      for (const i of order)
        while (place(i)) {
          /* fill this sheet */
        }
    }
    if (rows.length === start) break;
    sheets++;
    score += measure(usedW, usedH, objective);
    if (!remaining.some((n) => n > 0)) break;
  }
  return { rows, sheets, score };
}

export function solveSkyline(problem: Problem, deadline: number): EngineReply {
  if (!problem.groups.length) return { error: "No parts to place" };
  const variants = problem.groups.map((group) =>
    boxes(group, problem, deadline),
  );
  // A compact local pose can still turn a row of four into a row of three.
  // Give the best tiling orientation a full pass before mixing angles.
  const angleSets = variants.some((group) => group.length > 1)
    ? [variants.map((group) => group.slice(0, 1)), variants]
    : [variants];
  let best: ReturnType<typeof pack> | undefined;
  for (const choices of angleSets) {
    for (const transpose of [false, true]) {
      for (const minWaste of [true, false]) {
        if (Date.now() >= deadline) break;
        const trial = pack(problem, choices, transpose, minWaste, deadline);
        if (
          !best ||
          trial.rows.length > best.rows.length ||
          (trial.rows.length === best.rows.length &&
            (trial.sheets < best.sheets ||
              (trial.sheets === best.sheets && trial.score < best.score)))
        )
          best = trial;
      }
    }
  }
  return best?.rows.length
    ? { rows: best.rows }
    : {
        error:
          Date.now() >= deadline
            ? "Time limit before a placement"
            : "No feasible placement found",
      };
}
