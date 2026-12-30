import type { Move } from "../core/geometry";
import type { Project } from "../core/model";
import { planForPosting } from "../core/postprocessor";

export function pathRuns(moves: Move[]) {
  const runs: { kind: Move["kind"]; segments: string[] }[] = [];
  for (const { from, to, kind } of moves) {
    let run = runs.at(-1);
    if (run?.kind !== kind) {
      run = { kind, segments: [] };
      runs.push(run);
    }
    run.segments.push(`M${from.x},${from.y}L${to.x},${to.y}`);
  }
  return runs.map(({ kind, segments }) => ({ kind, d: segments.join(" ") }));
}

export function previewPaths(project: Project) {
  const { moves, operations, issues, minutes, cutLength, pierces } =
    planForPosting(project);
  return {
    runs: pathRuns(moves),
    operations: operations.map(({ partId, contourIndex, start }) => ({
      partId,
      contourIndex,
      start,
    })),
    issues,
    minutes,
    cutLength,
    pierces,
  };
}
