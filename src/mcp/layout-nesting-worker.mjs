import { parentPort, workerData } from "node:worker_threads";
import { searchBaseline } from "../core/nesting-baseline.ts";
const { value, rotate, seed, progress, deadline } = workerData;
const result = searchBaseline(
  value,
  rotate,
  seed,
  progress
    ? (progress, checkpoint) => parentPort.postMessage({ progress, checkpoint })
    : undefined,
  deadline,
);
parentPort.postMessage({ result });
