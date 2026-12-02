import {
  compete,
  type EngineReply,
  type RunEngine,
} from "../core/nesting-competition";
import { fillOneSheet } from "../core/fill-sheet";

const pending = new Map<string, (result: EngineReply) => void>();
const run: RunEngine = (name, problem, deadline) =>
  new Promise((resolve) => {
    pending.set(name, resolve);
    self.postMessage({ type: "engine", name, problem, deadline });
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
    const engine = e.data.native ? run : undefined;
    const result = e.data.fillSheetId
      ? await fillOneSheet(
          e.data.value,
          e.data.fillSheetId,
          e.data.rotate,
          progress,
          engine,
        )
      : await compete(e.data.value, e.data.rotate, progress, engine);
    self.postMessage({ ok: true, ...result });
  } catch (error) {
    self.postMessage({ ok: false, error: (error as Error).message });
  }
};
