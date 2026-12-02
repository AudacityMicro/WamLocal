import { parentPort, workerData } from "node:worker_threads";
import { solveScanline } from "../core/scanline-nesting.ts";
import { solveBeam } from "../core/beam-nesting.ts";

const solve = workerData.solver === "beam" ? solveBeam : solveScanline;
parentPort.postMessage(solve(workerData.problem, workerData.deadline, workerData.lane, workerData.lanes));
