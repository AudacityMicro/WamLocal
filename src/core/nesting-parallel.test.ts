import { searchWorkers } from "./nesting-capacity";
import { describe, expect, it } from "vitest";
import { nestingPool, nestingRunners } from "./nesting-parallel";
import { searchBaseline } from "./nesting-baseline";
import { compete, type Problem } from "./nesting-competition";
import { newProject, makePart, rectangle } from "./model";
import { readJob } from "./job";
import { solveScanline } from "./scanline-nesting";
import { solveBeam } from "./beam-nesting";

const problem: Problem = {
  width: 22,
  height: 11,
  bins: 8,
  seed: 11,
  groups: [
    {
      polygon: [
        [0, 0],
        [5, 0],
        [5, 5],
        [0, 5],
      ],
      angles: [0, 90],
      count: 48,
    },
  ],
};
const job = () => {
  const p = newProject();
  p.stock = { width: 100, height: 60, margin: 2, spacing: 2 };
  p.parts = [makePart("plate", [rectangle(10, 10)])];
  const j = readJob(p);
  j.parts[0].quantity = 2;
  j.sheets[0].placements = [];
  return j;
};

describe("automatic CPU allocation", () => {
  it.each([1, 2, 4, 6, 8, 12, 16, 24, 32, 64])(
    "stays inside a %i-processor budget as slots are released",
    async (cpus) => {
      let used = 0,
        peak = 0;
      const calls = new Set<string>();
      const timed = async (name: string, weight: number) => {
        calls.add(name);
        used += weight;
        peak = Math.max(used, peak);
        await new Promise((resolve) => setTimeout(resolve, 2));
        used -= weight;
        return { error: "no layout", workers: weight };
      };
      const [native, scanline, beam, layout, skyline] = nestingRunners(
        cpus,
        (name, _p, _d, threads) => timed(name, threads!),
        (t) => timed(t.solver, 1),
        async (...args) => {
          await timed("layout", 1);
          return searchBaseline(...args);
        },
      );
      const d = Date.now() + 6000;
      await Promise.all([
        native!("PackingSolver", problem, d),
        native!("OR-Tools", problem, d),
        native!("Sparrow", problem, d),
        scanline(problem, d),
        beam(problem, d),
        skyline(problem, d),
        layout(job(), true, 11),
      ]);
      expect([...calls].sort()).toEqual([
        "OR-Tools",
        "PackingSolver",
        "Sparrow",
        "beam",
        "layout",
        "scanline",
        "skyline",
      ]);
      expect(peak).toBeLessThanOrEqual(Math.max(1, cpus - (cpus >= 4 ? 1 : 0)));
      if (cpus >= 4) expect(peak).toBeGreaterThan(1);
      expect(used).toBe(0);
    },
  );

  it("adds workers for larger jobs and uses available capacity without native engines", () => {
    expect(searchWorkers(32, true, 3, 6000)).toEqual({ scanline: 1, beam: 1 });
    expect(searchWorkers(32, true, 300, 300)).toEqual({ scanline: 1, beam: 1 });
    expect(searchWorkers(12, false, 100, 6000).scanline).toBeGreaterThan(
      searchWorkers(12, true, 100, 6000).scanline,
    );
    expect(searchWorkers(64, true, 400, 6000)).toEqual({
      scanline: 12,
      beam: 3,
    });
  });
  it("releases worker slots when a task fails", async () => {
    const run = nestingPool(1);
    const sequence: number[] = [];
    const result = await Promise.allSettled([
      run(1, 0, async () => {
        sequence.push(1);
        throw Error("worker failed");
      }),
      run(1, 0, async () => {
        sequence.push(2);
        return 7;
      }),
    ]);
    expect(sequence).toEqual([1, 2]);
    expect(result[1]).toEqual({ status: "fulfilled", value: 7 });
  });
  it("keeps the full primary search budget when Skyline and the other methods fit together", async () => {
    const deadlines: number[] = [];
    const [native, scan, beam, layout, skyline] = nestingRunners(
      12,
      async (_name, _p, end) => {
        deadlines.push(end);
        return {};
      },
      async (task) => {
        if (!task.lane) deadlines.push(task.deadline);
        return {};
      },
      async (...args) => searchBaseline(...args),
    );
    const d = Date.now() + 6000;
    await Promise.all([
      scan(problem, d),
      beam(problem, d),
      skyline(problem, d),
      layout(job(), true, 11),
      ...(["Sparrow", "OR-Tools", "PackingSolver"] as const).map((name) =>
        native!(name, problem, d),
      ),
    ]);
    expect(deadlines).toEqual(Array(6).fill(d));
  });
  it("checks every lane and offers a valid result before the sheet search finishes", async () => {
    const j = job();
    let resume!: () => void;
    const gate = new Promise<void>((r) => (resume = r));
    let gotCheckpoint = false;
    const winner = compete(
      j,
      false,
      (p, v) => {
        if (v && p.phase.startsWith("Scanline") && p.placed === 2) {
          gotCheckpoint = true;
          resume();
        }
      },
      undefined,
      async () => ({
        workers: 2,
        rows: [
          [0, 0, 10, 10, 0],
          [0, 0, 10, 10, 0],
        ],
        alternatives: [
          [
            [0, 0, 10, 10, 0],
            [0, 0, 35, 10, 0],
          ],
        ],
      }),
      undefined,
      async (...args) => {
        await gate;
        return searchBaseline(...args);
      },
    );
    const { report } = await winner;
    expect(gotCheckpoint).toBe(true);
    expect(report.trials).toContainEqual(
      expect.objectContaining({
        name: "Scanline",
        status: "valid",
        placed: 2,
        workers: 2,
      }),
    );
  });
  it.each([solveScanline, solveBeam])(
    "retains full demand across partitioned passes",
    (solve) => {
      const serial = solve(problem, Date.now() + 3000);
      expect(serial.rows).toHaveLength(48);
      const lanes = Array.from({ length: 3 }, (_, i) =>
        solve(problem, Date.now() + 3000, i, 3),
      );
      const sheetCount = (rows: number[][]) =>
        new Set(rows.map((r) => r[1])).size;
      expect(
        lanes.some(
          (r) =>
            r.rows?.length === 48 &&
            sheetCount(r.rows) <= sheetCount(serial.rows!),
        ),
      ).toBe(true);
    },
  );
});
