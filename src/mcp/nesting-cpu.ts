import { availableParallelism } from "node:os";
import { MessageChannel, type MessagePort } from "node:worker_threads";
import { searchCapacity } from "../core/nesting-capacity";
import { nestingPool } from "../core/nesting-parallel";

// Foreground MCP calls and background search sessions share this server's CPU
// slots. Closing a worker's port (including termination) releases all its slots.
export const serverNestingPool = nestingPool(
  searchCapacity(availableParallelism()),
);
export function sessionCpuPort(pool = serverNestingPool) {
  const { port1, port2 } = new MessageChannel();
  const held = new Map<number, () => void>();
  let closed = false;
  port1.on("close", () => {
    closed = true;
    for (const release of held.values()) release();
    held.clear();
  });
  port1.on("message", ({ id, weight, priority }) => {
    if (weight === undefined) {
      held.get(id)?.();
      held.delete(id);
      return;
    }
    void pool(weight, priority, async (waves) => {
      if (closed) return;
      await new Promise<void>((resolve) => {
        held.set(id, resolve);
        port1.postMessage({ id, waves });
      });
    });
  });
  port1.unref();
  return port2;
}

export function sessionCpuPool(port: MessagePort): typeof serverNestingPool {
  let next = 0;
  const pending = new Map<
    number,
    { resolve: (waves: number) => void; reject: (error: Error) => void }
  >();
  port.on("message", ({ id, waves }) => {
    pending.get(id)?.resolve(waves);
    pending.delete(id);
  });
  port.on("close", () => {
    for (const p of pending.values()) p.reject(Error("Nesting session closed"));
    pending.clear();
  });
  return async (weight, priority, work) => {
    const id = next++;
    const waves = await new Promise<number>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      port.postMessage({ id, weight, priority });
    });
    try {
      return await work(waves);
    } finally {
      port.postMessage({ id });
    }
  };
}
