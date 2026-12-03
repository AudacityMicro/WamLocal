import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { availableParallelism } from "node:os";
import path from "node:path";
import { nativeThreads } from "../core/nesting-capacity";
import type { Engine, EngineReply, Problem } from "../core/nesting-competition";

function nativeBinary(root: string) {
  const exe = "wam-nesting.exe";
  const resources = (process as NodeJS.Process & { resourcesPath?: string })
    .resourcesPath;
  return [
    resources && path.join(resources, "nesting-tools", exe),
    path.basename(root) === "app.asar" &&
      path.join(path.dirname(root), "nesting-tools", exe),
    path.join(root, "artifacts", "nesting-tools", "wam-nesting", exe),
  ].find((p): p is string => !!p && existsSync(p));
}
export function nestingCapacity(root: string) {
  return {
    processors: availableParallelism(),
    native: process.platform === "win32" && !!nativeBinary(root),
  };
}
export function runNestingEngine(
  root: string,
  name: Engine,
  problem: Problem,
  deadline: number,
  signal?: AbortSignal,
  requestedWorkers?: number,
): Promise<EngineReply> {
  const binary = nativeBinary(root);
  if (process.platform !== "win32" || !binary)
    return Promise.resolve({ error: "Native engine unavailable" });
  const remaining = deadline - Date.now();
  if (remaining <= 0 || signal?.aborted)
    return Promise.resolve({ error: "Time limit or cancellation" });
  const copies = problem.groups.reduce((sum, group) => sum + group.count, 0);
  const limit = nativeThreads(availableParallelism(), copies, remaining);
  const workers =
    name === "PackingSolver"
      ? 1
      : Math.max(
          1,
          Math.min(
            limit,
            Number.isInteger(requestedWorkers) ? requestedWorkers! : limit,
          ),
        );
  return new Promise((resolve) => {
    const child = spawn(binary, [], {
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
    });
    let output = "",
      finished = false;
    const end = (reply: EngineReply) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      child.stdin.destroy();
      if (child.exitCode === null) child.kill();
      resolve({ ...reply, workers });
    };
    const abort = () => end({ error: "Cancelled" });
    const timer = setTimeout(() => end({ error: "Time limit" }), remaining);
    signal?.addEventListener("abort", abort, { once: true });
    child.once("error", (error) => end({ error: error.message }));
    child.stdin.on("error", () => end({ error: "Engine stopped" }));
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      output += chunk;
      if (output.length > 1_000_000) end({ error: "Invalid engine output" });
    });
    child.once("close", () => {
      try {
        end(JSON.parse(output));
      } catch {
        end({ error: "Engine exited without a layout" });
      }
    });
    // Leave stdin open as a lifetime signal to the helper.
    child.stdin.write(
      JSON.stringify({ engine: name, problem, deadline, workers }) + "\n",
    );
  });
}
