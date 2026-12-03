import { describe, expect, it, vi } from "vitest";
import { compete, type RunEngine } from "./nesting-competition";
import { readJob, sheetProject } from "./job";
import { makePart, newProject, rectangle } from "./model";

function example() {
  const p = newProject();
  p.stock = { width: 100, height: 100, spacing: 1, margin: 2 };
  p.parts = [makePart("A", [rectangle(15, 20)])];
  const job = readJob(p);
  job.parts[0].quantity = 2;
  job.sheets[0].placements = [];
  job.nesting = {
    rotationStep: 90,
    budgetSeconds: 1,
    allowRotation: false,
    insideHoles: false,
    optimize: false,
  };
  return job;
}
describe("competing nesting engines", () => {
  it("counts every finished method once, including the rectangle size skip", async () => {
    const job = example();
    job.parts[0].quantity = 12;
    job.nesting!.rotationStep = 1;
    const updates: number[] = [];
    const run = vi.fn(async () => ({ error: "No layout" }));
    const { report } = await compete(
      job,
      true,
      (p) => {
        expect(p.methodsTotal).toBe(5);
        updates.push(p.methodsDone!);
      },
      run,
      undefined,
      undefined,
      undefined,
      async () => ({ error: "No layout" }),
    );
    expect([...new Set(updates)]).toEqual([0, 1, 2, 3, 4, 5]);
    expect(updates).toEqual([...updates].sort((a, b) => a - b));
    expect(run).toHaveBeenCalledTimes(2);
    expect(report.trials.find((t) => t.name === "OR-Tools")).toMatchObject({
      workers: 0,
      status: expect.stringContaining("4,320"),
    });
  });
  it("retains the validated layout when engines overlap, exceed the sheet limit or rotate forbidden copies", async () => {
    const job = example();
    job.nesting!.allowNewSheets = false;
    const run: RunEngine = async (name) => ({
      rows:
        name === "Sparrow"
          ? [
              [0, 0, 10, 10, 0],
              [0, 0, 10, 10, 0],
            ]
          : name === "PackingSolver"
            ? [[0, 1, 10, 10, 0]]
            : [[0, 0, 10, 10, 90]],
    });
    const { report } = await compete(job, false, undefined, run);
    expect(report).toMatchObject({ winner: "MaxRects", placed: 2 });
    expect(report.trials.filter((t) => t.status === "valid")).toHaveLength(1);
  });
  it("reports invalid multiplicities and failed engines without dropping copies", async () => {
    const { report } = await compete(
      example(),
      false,
      undefined,
      async (name) => {
        if (name === "Sparrow") throw Error("Unavailable");
        return {
          rows: [
            [0, 0, 10, 10, 0],
            [0, 0, 40, 10, 0],
            [0, 0, 70, 10, 0],
          ],
        };
      },
    );
    expect(report.winner).toBe("MaxRects");
    expect(report.trials.map((t) => t.status)).toContain(
      "Placed too many copies",
    );
    expect(report.placed).toBe(2);
  });
  it("enforces equal sets on each proposed sheet", async () => {
    const job = example();
    job.parts.push({ ...job.parts[0], id: "second", name: "B" });
    job.nesting!.completeSets = true;
    const { report } = await compete(job, false, undefined, async () => ({
      rows: [
        [0, 0, 10, 10, 0],
        [0, 0, 40, 10, 0],
        [1, 1, 10, 10, 0],
        [1, 1, 40, 10, 0],
      ],
    }));
    expect(report.winner).toBe("MaxRects");
    expect(report.trials.filter((t) => t.status === "valid")).toHaveLength(1);
  });
  it("preserves locked placements and explicit packing methods", async () => {
    const job = example();
    job.sheets[0].placements = [
      {
        id: "fixed",
        partId: job.parts[0].id,
        x: 12,
        y: 18,
        scale: 1,
        rotation: 0,
        locked: true,
      },
    ];
    const run = vi.fn();
    const result = await compete(job, false, undefined, run);
    expect(result.report.winner).toBe("Contour contact search");
    expect(
      "sheets" in result.value && result.value.sheets[0].placements[0],
    ).toMatchObject({ id: "fixed", x: 12, y: 18 });
    job.sheets[0].placements = [];
    job.nesting!.method = "bounds";
    const explicit = await compete(job, false, undefined, run);
    expect(explicit.report.trials).toMatchObject([
      { name: "MaxRects", placed: 2 },
    ]);
    expect(run).not.toHaveBeenCalled();
  });
  it("reports ties across methods and preserves a valid input layout at the same score", async () => {
    const job = example();
    job.parts[0].quantity = 1;
    job.sheets[0].placements = [
      {
        id: "kept",
        partId: job.parts[0].id,
        x: 20,
        y: 20,
        rotation: 0,
        scale: 1,
      },
    ];
    const solve = async () => ({ rows: [[0, 0, 8, 8, 0]] });
    const { report, value } = await compete(
      job,
      false,
      undefined,
      solve,
      solve,
      solve,
    );
    expect(report.winner).toBe("Existing layout");
    expect(report.bestMethods).toEqual([
      "Beam",
      "Existing layout",
      "OR-Tools",
      "PackingSolver",
      "Scanline",
      "Sparrow",
    ]);
    expect(report.trials.map((t) => t.name)).toEqual(report.bestMethods);
    expect("sheets" in value && value.sheets[0].placements[0]).toMatchObject({
      id: "kept",
      x: 20,
      y: 20,
    });
  });
  it("finishes a single unplaced part when a validated orientation attains the objective lower bound", async () => {
    const job = example();
    job.parts[0].quantity = 1;
    job.nesting!.objective = "height";
    const run = vi.fn();
    const { value, report } = await compete(job, true, undefined, run);
    expect(report.winner).toBe("Exact orientation search");
    expect(report.trials[0].measure).toBeCloseTo(15);
    expect(
      "sheets" in value && value.sheets[0].placements[0].rotation % 180,
    ).toBe(90);
    expect(run).not.toHaveBeenCalled();
    job.sheets[0].stock.width = 23;
    const fallback = await compete(job, true, undefined, run);
    expect(run).toHaveBeenCalled();
    expect(fallback.report.placed).toBe(1);
  });
  it("credits MaxRects when an outline search finishes with the initial rectangular placement", async () => {
    const job = example();
    job.parts[0].quantity = 1;
    job.nesting!.method = "outline";
    const { report } = await compete(job, false);
    expect(report).toMatchObject({
      winner: "MaxRects",
      bestMethods: ["MaxRects"],
      trials: [{ name: "MaxRects", placed: 1 }],
    });
  });
  it("sheet searches only offer copies already placed on that sheet", async () => {
    const job = example();
    job.sheets[0].placements = [
      {
        id: "instance",
        partId: job.parts[0].id,
        x: 15,
        y: 10,
        rotation: 0,
        scale: 1,
      },
    ];
    const { value, report } = await compete(
      sheetProject(job, job.sheets[0].id),
      false,
      undefined,
      async (_name, p) => {
        expect(p.groups.map((g) => g.count)).toEqual([1]);
        expect(p.bins).toBe(1);
        return { rows: [[0, 0, 8, 8, 0]] };
      },
    );
    expect(value.parts.map((p) => p.id)).toEqual(["instance"]);
    expect(report.trials.filter((t) => t.status === "valid")).toHaveLength(4);
  });
});
