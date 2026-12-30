import { occupiedFootprint, rotationAngles } from "./advanced-nesting";
import { glassKey, type NestingJob } from "./glass-nesting";
import {
  definitionContours,
  BED,
  materialsCompatible,
  sheetProject,
  type Job,
} from "./job";
import type { NestingProgress } from "./job-nesting";
import {
  searchBaseline,
  type RunBaseline,
  type Workspace,
  type Progress,
} from "./nesting-baseline";
import { id, type Part, type Project } from "./model";
import { nestingFootprint, packSheet } from "./nesting";
import { bounds } from "./geometry";
import {
  layoutMetrics,
  newSearchSeed,
  processClearance,
  searchBudget,
  searchSettings,
} from "./nesting-search";

export const engines = ["PackingSolver", "Sparrow", "OR-Tools"] as const;
export type Engine = (typeof engines)[number];
export type Problem = {
  width: number;
  height: number;
  bins: number;
  seed: number;
  objective?: "compact" | "width" | "height";
  completeSets?: boolean;
  groups: {
    polygon: number[][];
    holes?: number[][][];
    angles: number[];
    count: number;
    setKey?: string;
  }[];
};
export type EngineReply = {
  rows?: number[][];
  alternatives?: number[][][];
  error?: string;
  workers?: number;
};
export type RunCandidate = (
  problem: Problem,
  deadline: number,
) => Promise<EngineReply>;
export type RunEngine = (
  name: Engine,
  problem: Problem,
  deadline: number,
  workers?: number,
) => Promise<EngineReply>;
const isJob = (v: Workspace): v is NestingJob => "sheets" in v;

function prepare(value: Workspace, rotate: boolean, seed: number) {
  const cfg = searchSettings(value.nesting);
  const template = isJob(value) ? value.sheets[0] : undefined;
  // Single-stock solvers cannot enforce distinct sheet colors.
  if (isJob(value) && value.matchGlassColors &&
      (value.parts.some(p => p.quantity && glassKey(p) !== glassKey(template!)) ||
       value.sheets.some(s => glassKey(s) !== glassKey(template!)))) return;
  // Preparation only needs sheet settings. Requested copies are expanded below.
  const project = isJob(value)
    ? sheetProject(
        { ...value, sheets: [{ ...template!, placements: [] }] },
        template!.id,
      )
    : value;
  const unsupported =
    project.stock.outline ||
    project.stock.exclusions?.length ||
    (isJob(value)
      ? value.sheets.some(
          (s) =>
            s.placements.some((p) => p.locked || cfg.preservePlaced) ||
            JSON.stringify([s.stock, s.wcs]) !==
              JSON.stringify([template!.stock, template!.wcs]),
        )
      : value.parts.some((p) => p.locked) || cfg.preservePlaced);
  if (unsupported) return;
  const edge = project.stock.margin - project.stock.spacing / 2;
  const width =
    Math.min(
      project.stock.width,
      (project.machineSettings?.width ?? BED.width) -
        (project.bedOffset?.x ?? 0),
    ) -
    2 * edge;
  const height =
    Math.min(
      project.stock.height,
      (project.machineSettings?.height ?? BED.height) -
        (project.bedOffset?.y ?? 0),
    ) -
    2 * edge;
  if (width <= 0 || height <= 0) return;
  const count = isJob(value)
    ? value.parts.reduce((n, p) => n + p.quantity, 0)
    : value.parts.length;
  // Keep native model size and serialization bounded. The built-in solver handles larger jobs.
  if (!count || count > 2000) return;
  const copies: Part[] = [];
  if (isJob(value)) {
    const placements = value.sheets.flatMap((s) => s.placements);
    const material = value.materials.find((m) => m.id === template!.materialId);
    if (
      value.sheets.some(
        (s) =>
          !materialsCompatible(
            material,
            value.materials.find((m) => m.id === s.materialId),
          ),
      )
    )
      return;
    for (const def of value.parts.filter((p) => p.quantity)) {
      const stock = value.materials.find((m) => m.id === def.materialId);
      if (!materialsCompatible(material, stock) || !def.contours.length) return;
      const contours = definitionContours(def);
      const existing = placements.filter((p) => p.partId === def.id);
      for (let index = 0; index < def.quantity; ++index) {
        const old = existing[index];
        copies.push({
          ...def,
          definitionId: def.id,
          contours,
          process: def.process ?? stock,
          id: old?.id ?? id(),
          x: 0,
          y: 0,
          rotation: old?.rotation ?? 0,
          scale: old?.scale ?? 1,
        });
      }
    }
  } else copies.push(...value.parts);
  const groups: Part[][] = [];
  const indices = new Map<string, number>();
  const problem: Problem = {
    width,
    height,
    seed,
    objective: cfg.objective,
    completeSets: cfg.completeSets,
    bins: isJob(value)
      ? Math.min(
          count,
          Math.max(value.sheets.length, cfg.allowNewSheets ? cfg.maxSheets : 0),
        )
      : 1,
    groups: [],
  };
  let vertices = 0;
  for (const p of copies) {
    const clearance = processClearance(p, project);
    const angles = rotationAngles(p, cfg.rotationStep, rotate).map(
      (a) => ((a % 360) + 360) % 360,
    );
    const key = JSON.stringify([
      p.definitionId ?? p.id,
      p.scale,
      angles,
      clearance,
    ]);
    let i = indices.get(key);
    if (i === undefined) {
      // Native engines rotate an already tessellated offset. Allow for rounding
      // differences when the final validator offsets the rotated source geometry.
      const [polygon, ...holes] = occupiedFootprint(
        { ...p, x: 0, y: 0, rotation: 0 },
        clearance + 0.02,
        cfg.insideHoles,
      ).map((path) => path.map((v) => [v.x, v.y]));
      vertices +=
        polygon.length + holes.reduce((sum, path) => sum + path.length, 0);
      if (vertices > 40_000) return;
      i = groups.length;
      indices.set(key, i);
      groups.push([]);
      problem.groups.push({
        polygon,
        holes,
        angles,
        count: 0,
        setKey: p.definitionId ?? p.id,
      });
    }
    groups[i].push(p);
    problem.groups[i].count++;
  }
  return { problem, groups, project, edge, copies };
}

type Prepared = NonNullable<ReturnType<typeof prepare>>;
function candidate(value: Workspace, setup: Prepared, rows: number[][]) {
  const { problem, groups, project, edge } = setup;
  if (!Array.isArray(rows) || !rows.length) throw Error("No usable placements");
  if (rows.length > setup.copies.length) throw Error("Placed too many copies");
  const taken = groups.map(() => 0);
  const bins = new Map<number, Part[]>();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 5 || !row.every(Number.isFinite))
      throw Error("Invalid coordinates");
    const [i, b, x, y, rotation] = row;
    if (
      !Number.isInteger(i) ||
      !groups[i] ||
      !Number.isInteger(b) ||
      b < 0 ||
      b >= problem.bins
    )
      throw Error("Invalid sheet or part");
    const p = groups[i][taken[i]++];
    const angle = problem.groups[i].angles.find(
      (a) =>
        Math.abs(((((a - rotation + 180) % 360) + 360) % 360) - 180) < 0.001,
    );
    if (!p || angle === undefined) throw Error("Invalid copy or rotation");
    if (!bins.has(b)) bins.set(b, []);
    bins.get(b)!.push({ ...p, x: x + edge, y: y + edge, rotation: angle });
  }
  const packed = [...bins.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, parts]) => parts);
  const cfg = searchSettings(value.nesting);
  const definitions = [
    ...new Set(setup.copies.map((p) => p.definitionId ?? p.id)),
  ];
  for (const [i, parts] of packed.entries()) {
    if (cfg.completeSets) {
      const counts = new Map<string, number>();
      for (const p of parts) {
        const key = p.definitionId ?? p.id;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      const sets = Math.min(...definitions.map((k) => counts.get(k) ?? 0));
      counts.clear();
      packed[i] = parts.filter((p) => {
        const key = p.definitionId ?? p.id,
          n = counts.get(key) ?? 0;
        counts.set(key, n + 1);
        return n < sets;
      });
    }
    if (packed[i].length) {
      try {
        packSheet(
          { ...project, parts: packed[i].map((p) => ({ ...p, locked: true })) },
          false,
          0,
        );
      } catch {
        throw Error("Rejected by sheet boundary or spacing check");
      }
    }
  }
  const used = packed.filter((parts) => parts.length);
  if (!used.length) throw Error("No usable placements");
  const metrics = scoreParts(used, cfg.objective);
  if (!isJob(value)) return { value: { ...value, parts: used[0] }, metrics };
  return {
    metrics,
    value: {
      ...value,
      sheets: Array.from(
        { length: Math.max(value.sheets.length, used.length) },
        (_, i) => ({
          ...(value.sheets[i] ?? {
            ...value.sheets[0],
            id: id(),
            name: `Sheet ${i + 1}`,
          }),
          placements: (used[i] ?? []).map((p) => ({
            id: p.id,
            partId: p.definitionId!,
            x: p.x,
            y: p.y,
            rotation: p.rotation,
            scale: p.scale,
          })),
        }),
      ),
    },
  };
}

function score(value: Workspace) {
  const objective = searchSettings(value.nesting).objective;
  if (!isJob(value)) return scoreParts([value.parts], objective);
  const definitions = new Map(value.parts.map((p) => [p.id, p]));
  const geometry = new Map<string, Part>();
  const sheets = value.sheets.map((sheet) =>
    sheet.placements.flatMap((placement) => {
      const def = definitions.get(placement.partId)!;
      if (!def.contours.length) return [];
      let part = geometry.get(def.id);
      if (!part) {
        part = { ...def, contours: definitionContours(def) };
        geometry.set(def.id, part);
      }
      return [{ ...part, ...placement }];
    }),
  );
  return scoreParts(sheets, objective);
}

function scoreParts(
  sheets: Part[][],
  objective: ReturnType<typeof searchSettings>["objective"],
) {
  const metrics = sheets.map((parts) => layoutMetrics(parts, objective));
  return {
    placed: sheets.reduce((n, ps) => n + ps.length, 0),
    sheets: sheets.filter((ps) => ps.length).length,
    footprint: metrics.reduce((n, m) => n + m.score, 0),
    measure: metrics.reduce((n, m) => n + m.measure, 0),
  };
}
type Score = ReturnType<typeof score>;
function compareScore(a: Score, b: Score) {
  return (
    b.placed - a.placed ||
    a.sheets - b.sheets ||
    (Math.abs(a.footprint - b.footprint) <= 1e-6
      ? 0
      : a.footprint - b.footprint)
  );
}

// For one unplaced part, translation cannot change the objective. A validated
// pose attaining the minimum over every permitted angle proves optimality.
function singlePartOptimum(job: Job, setup: Prepared) {
  if (setup.copies.length !== 1 || job.sheets.some((s) => s.placements.length))
    return;
  const part = setup.copies[0],
    angles = setup.problem.groups[0].angles;
  if (
    angles.length * part.contours.reduce((n, c) => n + c.points.length, 0) >
    150_000
  )
    return;
  let lowest = Infinity,
    rotation = part.rotation;
  const objective = searchSettings(job.nesting).objective;
  for (const angle of angles) {
    const { score } = layoutMetrics([{ ...part, rotation: angle }], objective);
    if (score < lowest) {
      lowest = score;
      rotation = angle;
    }
  }
  const b = bounds(
    nestingFootprint(
      { ...part, rotation },
      processClearance(part, setup.project),
    ),
  );
  if (b.width > setup.problem.width || b.height > setup.problem.height) return;
  try {
    return candidate(job, setup, [[0, 0, -b.x, -b.y, rotation]]);
  } catch {
    // Boundary rounding may rule out this pose. Run the full search.
    return;
  }
}

export async function compete(
  value: Workspace,
  rotateArg?: boolean,
  onProgress?: Progress,
  run?: RunEngine,
  runScanline?: RunCandidate,
  runBeam?: RunCandidate,
  runBaseline?: RunBaseline,
  runSkyline?: RunCandidate,
) {
  const start = Date.now(),
    cfg = searchSettings(value.nesting),
    rotate = rotateArg ?? cfg.allowRotation;
  const budget = searchBudget(value, rotate);
  const deadline =
    start +
    Math.min(
      budget.initialMs,
      cfg.budgetMode === "fixed"
        ? Infinity
        : { fast: 2000, balanced: 6000, thorough: 20000 }[cfg.effort],
    );
  const seed = newSearchSeed();
  const setup =
    (run || runScanline || runBeam || runSkyline) && cfg.method === "auto"
      ? prepare(value, rotate, seed)
      : undefined;
  const exact =
    setup && isJob(value) ? singlePartOptimum(value, setup) : undefined;
  if (exact) {
    const method = "Exact orientation search";
    const layout = { ...exact.value, nesting: { ...cfg, seed } };
    const elapsedMs = Date.now() - start;
    const stats = {
      placed: 1,
      total: 1,
      elapsedMs,
      budgetMs: budget.initialMs,
      capMs: budget.capMs,
      extensions: 0,
    };
    onProgress?.(
      {
        ...stats,
        phase: "Optimal orientation found",
        sheets: 1,
        pass: 1,
        methodsDone: 1,
        methodsTotal: 1,
      },
      layout,
    );
    return {
      value: layout,
      report: {
        ...stats,
        method,
        winner: method,
        bestMethods: [method],
        seed,
        passes: 1,
        timedOut: false,
        reason: "complete",
        unplaced: [] as { partId?: string; name?: string; quantity: number }[],
        trials: [
          {
            name: method,
            status: "valid",
            placed: 1,
            sheets: 1,
            measure: exact.metrics.measure,
            workers: 1,
          },
        ],
      },
    };
  }
  const participants: Promise<EngineReply & { name: string }>[] =
    setup && run
      ? engines.map(async (name) => {
          if (name === "OR-Tools") {
            const combinations = setup.problem.groups.reduce(
              (n, g) => n + g.count * g.angles.length,
              0,
            );
            if (combinations > 4000)
              return {
                name,
                error: `Skipped · ${combinations.toLocaleString("en-US")} copy–rotation combinations exceed this method’s 4,000 limit`,
                workers: 0,
              };
          }
          try {
            return { name, ...(await run(name, setup.problem, deadline)) };
          } catch (error) {
            return { name, error: String(error) };
          }
        })
      : [];
  for (const [name, solve] of [
    ["Scanline", runScanline],
    ["Beam", runBeam],
    ["Skyline", runSkyline],
  ] as const) {
    if (!setup || !solve) continue;
    participants.push(
      (async () => {
        try {
          return { name, ...(await solve(setup.problem, deadline)) };
        } catch (error) {
          return { name, error: String(error) };
        }
      })(),
    );
  }
  // Validation can accept another worker's result while the sheet search is
  // still packing. Keep every emitted checkpoint at least as good as the last.
  let checkpointScore: Score | undefined;
  const methodsTotal = participants.length + 1;
  let methodsDone = 0;
  let live: NestingProgress = {
    phase: participants.length
      ? "Comparing nesting methods"
      : "Searching sheet layouts",
    placed: 0,
    total: budget.copies,
    sheets: 0,
    pass: 0,
    elapsedMs: 0,
    budgetMs: budget.initialMs,
    capMs: budget.capMs,
    extensions: 0,
  };
  const publish = (
    p: NestingProgress,
    checkpoint?: Workspace,
    metrics?: Score,
  ) => {
    if (!onProgress) return;
    live = { ...p, methodsDone, methodsTotal };
    if (checkpoint) {
      const s = metrics ?? score(checkpoint);
      if (!checkpointScore || compareScore(s, checkpointScore) <= 0) {
        checkpointScore = s;
        onProgress(
          {
            ...live,
            placed: s.placed,
            sheets: s.sheets,
            elapsedMs: Date.now() - start,
          },
          checkpoint,
        );
        return;
      }
    }
    onProgress({
      ...live,
      placed: checkpointScore?.placed ?? p.placed,
      sheets: checkpointScore?.sheets ?? p.sheets,
      elapsedMs: Date.now() - start,
    });
  };
  publish(live);
  const results = participants.map(async (task) => {
    const { name, rows, alternatives, workers, error } = await task;
    let layout: ReturnType<typeof candidate> | undefined;
    let status = error ?? "No layout returned";
    for (const proposal of [rows, ...(alternatives ?? [])]) {
      if (!proposal?.length) continue;
      try {
        const trial = candidate(value, setup!, proposal);
        if (!layout || compareScore(trial.metrics, layout.metrics) < 0)
          layout = trial;
      } catch (e) {
        status = (e as Error).message;
      }
    }
    methodsDone++;
    if (layout) status = "valid";
    if (
      layout &&
      onProgress &&
      (!checkpointScore || compareScore(layout.metrics, checkpointScore) < 0)
    ) {
      publish(
        { ...live, phase: name + " improved the layout" },
        { ...layout.value, nesting: { ...cfg, seed } },
        layout.metrics,
      );
    } else publish(live);
    return { name, layout, status, workers };
  });
  const reportProgress =
    onProgress &&
    (participants.length
      ? publish
      : (p: NestingProgress, checkpoint?: Workspace) => {
          live = { ...p, methodsDone, methodsTotal };
          onProgress(live, checkpoint);
        });
  const baseline = runBaseline
    ? await runBaseline(value, rotate, seed, reportProgress).catch(() =>
        searchBaseline(
          value,
          rotate,
          seed,
          reportProgress,
          start + budget.initialMs,
        ),
      )
    : searchBaseline(value, rotate, seed, reportProgress);
  let best: Workspace = baseline.value,
    winner = baseline.report.method;
  const trials: {
    name: string;
    status: string;
    workers?: number;
    placed?: number;
    sheets?: number;
    measure?: number;
  }[] = [];
  let bestScore = score(best);
  methodsDone++;
  if (
    participants.length &&
    bestScore.placed &&
    (!checkpointScore || compareScore(bestScore, checkpointScore) < 0)
  )
    publish(live, best, bestScore);
  else publish(live);
  const scores = new Map([[winner, bestScore]]);
  trials.push({
    name: winner,
    status: "valid",
    placed: bestScore.placed,
    sheets: bestScore.sheets,
    measure: bestScore.measure,
    workers: 1,
  });
  // Fair, repeatable tie selection using the search seed, independent of worker
  // completion order. A fully retained input layout avoids needless movement.
  const tieOrder = [
    ...new Set([winner, ...engines, "Scanline", "Beam", "Skyline"]),
  ].sort();
  let random = seed;
  for (let i = tieOrder.length - 1; i > 0; i--) {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((random / 0x100000000) * (i + 1));
    [tieOrder[i], tieOrder[j]] = [tieOrder[j], tieOrder[i]];
  }
  for (const { name, status, workers, layout } of await Promise.all(results)) {
    if (!layout) {
      trials.push({ name, status, workers });
      continue;
    }
    const s = layout.metrics;
    scores.set(name, s);
    trials.push({
      name,
      status,
      workers,
      placed: s.placed,
      sheets: s.sheets,
      measure: s.measure,
    });
    const order = compareScore(s, bestScore);
    if (
      order < 0 ||
      (order === 0 &&
        winner !== "Existing layout" &&
        tieOrder.indexOf(name) < tieOrder.indexOf(winner))
    ) {
      best = { ...layout.value, nesting: baseline.value.nesting };
      bestScore = s;
      winner = name;
    }
  }
  const counts = new Map<string, number>();
  trials.sort((a, b) => {
    const left = scores.get(a.name),
      right = scores.get(b.name);
    const order =
      left && right
        ? compareScore(left, right)
        : Number(!!right) - Number(!!left);
    return order || a.name.localeCompare(b.name);
  });
  const bestMethods = bestScore.placed
    ? trials
        .filter((t) => {
          const s = scores.get(t.name);
          return s && compareScore(s, bestScore) === 0;
        })
        .map((t) => t.name)
    : [];
  if (isJob(best))
    for (const s of best.sheets)
      for (const p of s.placements)
        counts.set(p.partId, (counts.get(p.partId) ?? 0) + 1);
  const unplaced = isJob(value)
    ? value.parts.flatMap((p) => {
        const quantity = p.quantity - (counts.get(p.id) ?? 0);
        return quantity > 0 ? [{ partId: p.id, name: p.name, quantity }] : [];
      })
    : [{ quantity: baseline.report.total - bestScore.placed }];
  return {
    value: best,
    report: {
      ...baseline.report,
      placed: bestScore.placed,
      unplaced,
      reason:
        bestScore.placed === baseline.report.total
          ? "complete"
          : baseline.report.reason,
      elapsedMs: Date.now() - start,
      winner,
      method: winner,
      bestMethods,
      trials,
    },
  };
}
