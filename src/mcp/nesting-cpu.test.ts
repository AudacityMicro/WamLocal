import { expect, it } from "vitest";
import { nestingPool } from "../core/nesting-parallel";
import { sessionCpuPool, sessionCpuPort } from "./nesting-cpu";

it("shares a server slot between sessions and releases it when its owner disconnects", async () => {
  const host = nestingPool(1);
  const a = sessionCpuPort(host),
    b = sessionCpuPort(host);
  const first = sessionCpuPool(a),
    second = sessionCpuPool(b);
  let started!: () => void, finish!: () => void;
  const entered = new Promise<void>((r) => (started = r));
  const running = first(
    1,
    0,
    () =>
      new Promise<void>((r) => {
        started();
        finish = r;
      }),
  );
  try {
    await entered;
    const next = second(1, 0, async () => 42);
    a.close();
    expect(await next).toBe(42);
    finish();
    await running;
  } finally {
    a.close();
    b.close();
  }
});
