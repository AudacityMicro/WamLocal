import {
  nativeThreads,
  searchWorkers,
  searchCapacity,
} from "./nesting-capacity";
import type {
  EngineReply,
  Problem,
  RunCandidate,
  RunEngine,
} from "./nesting-competition";
import type { RunBaseline } from "./nesting-baseline";
import { searchBudget } from "./nesting-search";

export type Solver = "scanline" | "beam" | "skyline";
export type LocalTask = {
  solver: Solver;
  problem: Problem;
  deadline: number;
  lane: number;
  lanes: number;
};
const extraPassPriority = 4;

// Defer dispatch one microtask so all methods in a competition enter the same
// queue. As a task finishes, the next one that fits takes the freed slots.
export function nestingPool(capacity: number) {
  const slots = Math.max(1, Math.floor(capacity) || 1);
  let free = slots;
  const queue: {
    weight: number;
    priority: number;
    start: (waves: number) => void;
  }[] = [];
  const dispatch = () => {
    queue.sort((a, b) => a.priority - b.priority);
    for (;;) {
      const index = queue.findIndex((t) => t.weight <= free);
      if (index < 0) return;
      // Extra passes use freed slots. Their presence in the queue shouldn't
      // halve every method's time budget when all primary searches already fit.
      const extraPass = queue[index].priority === extraPassPriority;
      const pendingWeight = queue.reduce(
        (n, t) =>
          extraPass || t.priority !== extraPassPriority ? n + t.weight : n,
        0,
      );
      const waves = Math.ceil((slots - free + pendingWeight) / slots);
      const [task] = queue.splice(index, 1);
      free -= task.weight;
      task.start(waves);
    }
  };
  return <T>(
    weight: number,
    priority: number,
    work: (waves: number) => Promise<T>,
  ): Promise<T> =>
    new Promise((resolve, reject) => {
      weight = Math.min(weight, slots);
      queue.push({
        weight,
        priority,
        start: (waves) => {
          Promise.resolve()
            .then(() => work(waves))
            .then(resolve, reject)
            .finally(() => {
              free += weight;
              dispatch();
            });
        },
      });
      queueMicrotask(dispatch);
    });
}

export function nestingRunners(
  processors: number,
  native: RunEngine | undefined,
  launch: (task: LocalTask) => Promise<EngineReply>,
  baseline: RunBaseline,
  shared?: ReturnType<typeof nestingPool>,
) {
  const cpus =
    Number.isFinite(processors) && processors >= 1 ? Math.floor(processors) : 1;
  const queue = nestingPool(searchCapacity(cpus));
  const schedule: typeof queue = shared
    ? (weight, priority, work) =>
        queue(weight, priority, (localWaves) =>
          shared(weight, priority, (hostWaves) =>
            work(Math.max(localWaves, hostWaves)),
          ),
        )
    : queue;
  const slice = (deadline: number, waves: number) =>
    Math.min(deadline, Date.now() + Math.ceil((deadline - Date.now()) / waves));
  const run: RunEngine | undefined =
    native &&
    ((name, p, d) => {
      const threads =
        name === "PackingSolver"
          ? 1
          : nativeThreads(
              cpus,
              p.groups.reduce((n, g) => n + g.count, 0),
              d - Date.now(),
            );
      return schedule(threads, 3, async (waves) => {
        if (Date.now() >= d)
          return { error: "Search budget elapsed in queue", workers: 0 };
        const result = await native(name, p, slice(d, waves), threads);
        return { ...result, workers: result.workers ?? threads };
      });
    });
  const local = (name: Solver) =>
    localSearch(name, cpus, !!native, (task) =>
      schedule(1, task.lane ? extraPassPriority : 0, async (waves) =>
        Date.now() >= task.deadline
          ? { error: "Search budget elapsed in queue", workers: 0 }
          : launch({ ...task, deadline: slice(task.deadline, waves) }),
      ),
    );
  const layout: RunBaseline = (value, rotate, seed, progress) => {
    const end = Date.now() + searchBudget(value, rotate).initialMs;
    return schedule(1, 1, (waves) =>
      baseline(
        value,
        rotate,
        seed,
        progress,
        waves > 1
          ? slice(end, waves)
          : value.nesting?.budgetMode === "fixed"
            ? end
            : undefined,
      ),
    );
  };
  return [
    run,
    local("scanline"),
    local("beam"),
    layout,
    local("skyline"),
  ] as const;
}

export function localSearch(
  solver: Solver,
  cpus: number,
  native: boolean,
  launch: (task: LocalTask) => Promise<EngineReply>,
): RunCandidate {
  return async (problem, deadline) => {
    const copies = problem.groups.reduce((n, g) => n + g.count, 0);
    const lanes =
      solver === "skyline"
        ? 1
        : searchWorkers(cpus, native, copies, deadline - Date.now())[solver];
    const results = await Promise.allSettled(
      Array.from({ length: lanes }, (_, lane) =>
        launch({ solver, problem, deadline, lane, lanes }),
      ),
    );
    const layouts: number[][][] = [];
    let error = "No feasible placement found";
    let workers = 0;
    for (const r of results) {
      if (r.status === "rejected") {
        error = String(r.reason);
        continue;
      }
      workers += r.value.workers ?? 1;
      if (r.value.rows?.length) layouts.push(r.value.rows);
      else if (r.value.error) error = r.value.error;
    }
    return layouts.length
      ? { rows: layouts[0], alternatives: layouts.slice(1), workers }
      : { error, workers };
  };
}
