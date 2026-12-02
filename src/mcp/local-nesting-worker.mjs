import { parentPort, workerData } from "node:worker_threads";
import { solveLocal } from "../core/local-nesting-solver.ts";

parentPort.postMessage(solveLocal(workerData));
