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
    expect(report).toMatchObject({ winner: "Built-in", placed: 2 });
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
    expect(report.winner).toBe("Built-in");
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
    expect(report.winner).toBe("Built-in");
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
    expect(
      "sheets" in result.value && result.value.sheets[0].placements[0],
    ).toMatchObject({ id: "fixed", x: 12, y: 18 });
    job.sheets[0].placements = [];
    job.nesting!.method = "bounds";
    await compete(job, false, undefined, run);
    expect(run).not.toHaveBeenCalled();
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
