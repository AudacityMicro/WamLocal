import {
  compete,
  type EngineReply,
  type RunEngine,
} from "../core/nesting-competition";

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
    const result = await compete(
      e.data.value,
      e.data.rotate,
      progress,
      e.data.native ? run : undefined,
    );
    self.postMessage({ ok: true, ...result });
  } catch (error) {
    self.postMessage({ ok: false, error: (error as Error).message });
  }
};
