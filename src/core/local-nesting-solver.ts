import { solveBeam } from "./beam-nesting";
import type { LocalTask } from "./nesting-parallel";
import { solveScanline } from "./scanline-nesting";
import { solveSkyline } from "./skyline-nesting";

export function solveLocal({
  solver,
  problem,
  deadline,
  lane,
  lanes,
}: LocalTask) {
  const solve = {
    beam: solveBeam,
    scanline: solveScanline,
    skyline: solveSkyline,
  }[solver];
  return solve(problem, deadline, lane, lanes);
}
