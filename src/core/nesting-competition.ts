import { occupiedFootprint, rotationAngles } from "./advanced-nesting";
import {
  definitionContours,
  materialsCompatible,
  sheetProject,
  type Job,
} from "./job";
import { nestJobDetailed, type NestingProgress } from "./job-nesting";
import { id, type Part, type Project } from "./model";
import { packSheet } from "./nesting";
import {
  layoutMetrics,
  newSearchSeed,
  processClearance,
  searchBudget,
  searchSettings,
} from "./nesting-search";
import { nestSheetDetailed } from "./sheet-nesting";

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
export type EngineReply = { rows?: number[][]; error?: string };
export type RunCandidate = (
  problem: Problem,
  deadline: number,
) => Promise<EngineReply>;
export type RunEngine = (
  name: Engine,
  problem: Problem,
  deadline: number,
) => Promise<EngineReply>;
type Workspace = Job | Project;
type Progress = (progress: NestingProgress, checkpoint?: Workspace) => void;
const isJob = (v: Workspace): v is Job => "sheets" in v;

function prepare(value: Workspace, rotate: boolean, seed: number) {
  const cfg = searchSettings(value.nesting);
  const template = isJob(value) ? value.sheets[0] : undefined;
  const project = isJob(value) ? sheetProject(value, template!.id) : value;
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
      (project.machineSettings?.width ?? Infinity) -
        (project.bedOffset?.x ?? 0),
    ) -
    2 * edge;
  const height =
    Math.min(
      project.stock.height,
      (project.machineSettings?.height ?? Infinity) -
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
  if (!isJob(value)) return { ...value, parts: used[0] };
  return {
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
  };
}

function score(value: Workspace) {
  const sheets = isJob(value)
    ? value.sheets
        .filter((s) => s.placements.length)
        .map((s) => sheetProject(value, s.id).parts)
    : [value.parts];
  const objective = searchSettings(value.nesting).objective;
  const metrics = sheets.map((parts) => layoutMetrics(parts, objective));
  return {
    placed: sheets.reduce((n, ps) => n + ps.length, 0),
    sheets: sheets.filter((ps) => ps.length).length,
    footprint: metrics.reduce((n, m) => n + m.score, 0),
    measure: metrics.reduce((n, m) => n + m.measure, 0),
  };
}
type Score = ReturnType<typeof score>;
function better(a: Score, b: Score) {
  return a.placed !== b.placed
    ? a.placed > b.placed
    : a.sheets !== b.sheets
      ? a.sheets < b.sheets
      : a.footprint < b.footprint - 1e-6;
}
export async function compete(
  value: Workspace,
  rotateArg?: boolean,
  onProgress?: Progress,
  run?: RunEngine,
  runScanline?: RunCandidate,
  runBeam?: RunCandidate,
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
    (run || runScanline || runBeam) && cfg.method === "auto"
      ? prepare(value, rotate, seed)
      : undefined;
  const participants: Promise<EngineReply & { name: string }>[] =
    setup && run
      ? engines.map(async (name) => {
          if (
            name === "OR-Tools" &&
            setup.problem.groups.reduce(
              (n, g) => n + g.count * g.angles.length,
              0,
            ) > 4000
          )
            return { name, error: "Rectangle model exceeds search size" };
          try {
            return { name, ...(await run(name, setup.problem, deadline)) };
          } catch (error) {
            return { name, error: String(error) };
          }
        })
      : [];
  for (const [name, solve] of [
    ["Wam Scanline", runScanline],
    ["Wam Beam", runBeam],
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
  const baseline = isJob(value)
    ? (() => {
        const { job, ...report } = nestJobDetailed(value, rotate, {
          onProgress,
          seed,
        });
        return { value: job, report };
      })()
    : nestSheetDetailed(value, rotate, onProgress, seed);
  let best: Workspace = baseline.value,
    winner = "Built-in";
  const trials: {
    name: string;
    status: string;
    placed?: number;
    sheets?: number;
    measure?: number;
  }[] = [];
  if (!participants.length)
    return { ...baseline, report: { ...baseline.report, winner, trials } };
  let bestScore = score(best);
  trials.push({
    name: winner,
    status: "valid",
    placed: bestScore.placed,
    sheets: bestScore.sheets,
    measure: bestScore.measure,
  });
  const progress = (phase: string) =>
    onProgress?.(
      {
        phase,
        placed: bestScore.placed,
        total: baseline.report.total,
        sheets: bestScore.sheets,
        pass: baseline.report.passes,
        elapsedMs: Date.now() - start,
        budgetMs: baseline.report.budgetMs,
        capMs: budget.capMs,
        extensions: baseline.report.extensions,
      },
      best,
    );
  progress("Comparing nesting engines");
  // Process results as engines finish, so Stop and keep best includes validated challengers.
  const pending = new Map(
    participants.map((p, i) => [i, p.then((reply) => ({ i, reply }))]),
  );
  while (pending.size) {
    const { i, reply } = await Promise.race(pending.values());
    pending.delete(i);
    try {
      if (!("rows" in reply) || !reply.rows?.length)
        throw Error(reply.error ?? "No layout returned");
      const trial = candidate(value, setup!, reply.rows);
      const s = score(trial);
      trials.push({
        name: reply.name,
        status: "valid",
        placed: s.placed,
        sheets: s.sheets,
        measure: s.measure,
      });
      if (better(s, bestScore)) {
        best = { ...trial, nesting: baseline.value.nesting };
        bestScore = s;
        winner = reply.name;
        progress(`${winner} improved the layout`);
      }
    } catch (e) {
      trials.push({ name: reply.name, status: (e as Error).message });
    }
  }
  const counts = new Map<string, number>();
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
      trials,
    },
  };
}
