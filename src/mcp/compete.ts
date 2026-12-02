import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

import path from "node:path";
import {
  compete,
  type RunEngine,
  type RunCandidate,
} from "../core/nesting-competition";
import { fillOneSheet } from "../core/fill-sheet";
import { runNestingEngine } from "../desktop/nesting-engine";
export function nodeCompetition(
  value: Parameters<typeof compete>[0],
  rotate?: boolean,
  progress?: Parameters<typeof compete>[2],
  fillSheetId?: string,
) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(
    here,
    path.basename(here) === "mcp" ? "../.." : "..",
  );
  const run: RunEngine = (name, problem, deadline) =>
    runNestingEngine(root, name, problem, deadline);
  const local =
    (solver: "scanline" | "beam"): RunCandidate =>
    (problem, deadline) =>
      new Promise((resolve) => {
        const worker = new Worker(path.join(here, "local-nesting-worker.mjs"), {
          workerData: { solver, problem, deadline },
        });
        worker.once("message", resolve);
        worker.once("error", (error) => resolve({ error: error.message }));
        worker.once("exit", () =>
          resolve({ error: "Nesting worker exited without a layout" }),
        );
      });
  if (fillSheetId && "sheets" in value)
    return fillOneSheet(
      value,
      fillSheetId,
      rotate,
      progress,
      run,
      local("scanline"),
      local("beam"),
    );
  return compete(
    value,
    rotate,
    progress,
    run,
    local("scanline"),
    local("beam"),
  );
}
