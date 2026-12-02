import { parentPort, workerData } from "node:worker_threads";
import { solveScanline } from "../core/scanline-nesting.ts";

parentPort.postMessage(solveScanline(workerData.problem, workerData.deadline));
