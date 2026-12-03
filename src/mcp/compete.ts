import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

import path from "node:path";
import {
  compete,
  type RunEngine,
  type EngineReply,
} from "../core/nesting-competition";
import { fillOneSheet } from "../core/fill-sheet";
import { runNestingEngine, nestingCapacity } from "../desktop/nesting-engine";
import { nestingRunners, type LocalTask } from "../core/nesting-parallel";
import type { RunBaseline } from "../core/nesting-baseline";
import { serverNestingPool } from "./nesting-cpu";
export function nodeCompetition(
  value: Parameters<typeof compete>[0],
  rotate?: boolean,
  progress?: Parameters<typeof compete>[2],
  fillSheetId?: string,
  pool = serverNestingPool,
) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(
    here,
    path.basename(here) === "mcp" ? "../.." : "..",
  );
  const capacity = nestingCapacity(root);
  const run: RunEngine = (name, problem, deadline, workers) =>
    runNestingEngine(root, name, problem, deadline, undefined, workers);
  const local = (task: LocalTask) =>
    new Promise<EngineReply>((resolve) => {
      const worker = new Worker(path.join(here, "local-nesting-worker.mjs"), {
        workerData: task,
      });
      worker.once("message", resolve);
      worker.once("error", (error) => resolve({ error: error.message }));
      worker.once("exit", () =>
        resolve({ error: "Nesting worker exited without a layout" }),
      );
    });
  const layout: RunBaseline = (value, rotate, seed, progress, deadline) =>
    new Promise((resolve, reject) => {
      const worker = new Worker(path.join(here, "layout-nesting-worker.mjs"), {
        workerData: { value, rotate, seed, progress: !!progress, deadline },
      });
      worker.on("message", (data) => {
        if (data.progress) progress?.(data.progress, data.checkpoint);
        else resolve(data.result);
      });
      worker.once("error", reject);
      worker.once("exit", () =>
        reject(Error("Sheet search worker exited without a layout")),
      );
    });
  const runners = nestingRunners(
    capacity.processors,
    capacity.native ? run : undefined,
    local,
    layout,
    pool,
  );
  if (fillSheetId && "sheets" in value)
    return fillOneSheet(value, fillSheetId, rotate, progress, ...runners);
  return compete(value, rotate, progress, ...runners);
}
