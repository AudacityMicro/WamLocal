import {
  compete,
  type EngineReply,
  type RunEngine,
} from "../core/nesting-competition";
import { fillOneSheet } from "../core/fill-sheet";
import { nestingRunners, type LocalTask } from "../core/nesting-parallel";
import type { RunBaseline } from "../core/nesting-baseline";

const pending = new Map<string, (result: EngineReply) => void>();
const local = (task: LocalTask) =>
  new Promise<EngineReply>((resolve) => {
    const worker = new Worker(
      new URL("./local-nesting.worker.ts", import.meta.url),
      { type: "module" },
    );
    const finish = (reply: EngineReply) => {
      worker.terminate();
      resolve(reply);
    };
    worker.onmessage = ({ data }) => finish(data);
    worker.onerror = (event) =>
      finish({ error: event.message || "Nesting worker failed" });
    worker.postMessage(task);
  });
const layout: RunBaseline = (value, rotate, seed, progress, deadline) =>
  new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL("./layout-nesting.worker.ts", import.meta.url),
      { type: "module" },
    );
    worker.onmessage = ({ data }) => {
      if (data.progress) {
        progress?.(data.progress, data.checkpoint);
        return;
      }
      worker.terminate();
      if (data.error) reject(Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(Error(event.message || "Sheet search worker failed"));
    };
    worker.postMessage({ value, rotate, seed, progress: !!progress, deadline });
  });
const run: RunEngine = (name, problem, deadline, workers) =>
  new Promise((resolve) => {
    pending.set(name, resolve);
    self.postMessage({ type: "engine", name, problem, deadline, workers });
  });
self.onmessage = async (e) => {
  if (e.data.type === "engine-result") {
    pending.get(e.data.name)?.(e.data.result);
    pending.delete(e.data.name);
    return;
  }
  try {
    const progress = (progress: unknown, checkpoint?: unknown) =>
      self.postMessage({ type: "progress", progress, checkpoint });
    const runners = nestingRunners(
      e.data.processors ?? navigator.hardwareConcurrency,
      e.data.native ? run : undefined,
      local,
      layout,
    );
    const result = e.data.fillSheetId
      ? await fillOneSheet(
          e.data.value,
          e.data.fillSheetId,
          e.data.rotate,
          progress,
          ...runners,
        )
      : await compete(e.data.value, e.data.rotate, progress, ...runners);
    self.postMessage({ ok: true, ...result });
  } catch (error) {
    self.postMessage({ ok: false, error: (error as Error).message });
  }
};
