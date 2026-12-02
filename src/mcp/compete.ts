import { fileURLToPath } from "node:url";

import path from "node:path";
import { compete, type RunEngine } from "../core/nesting-competition";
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
  if (fillSheetId && "sheets" in value)
    return fillOneSheet(value, fillSheetId, rotate, progress, run);
  return compete(value, rotate, progress, run);
}
