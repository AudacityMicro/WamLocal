import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

import path from "node:path";
import {
  compete,
  type RunEngine,
  type RunScanline,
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
  const runScanline: RunScanline = (problem, deadline) =>
    new Promise((resolve) => {
      const worker = new Worker(
        path.join(here, "scanline-worker.mjs"),
        { workerData: { problem, deadline } },
      );
      worker.once("message", resolve);
      worker.once("error", (error) => resolve({ error: error.message }));
      worker.once("exit", () =>
        resolve({ error: "Scanline worker exited without a layout" }),
      );
    });
  if (fillSheetId && "sheets" in value)
    return fillOneSheet(value, fillSheetId, rotate, progress, run, runScanline);
  return compete(value, rotate, progress, run, runScanline);
}
