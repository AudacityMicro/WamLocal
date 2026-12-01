import { describe, it, expect } from "vitest";
import { makePart, newProject, rectangle } from "./model";
import { jobSchema, readJob, sheetProject, type Job } from "./job";
import { nestJobDetailed } from "./job-nesting";
import { nestSheetDetailed } from "./sheet-nesting";

function fixture(quantities = [5, 5, 5, 5, 5]) {
  const p = newProject();
  p.stock = { width: 50, height: 20, margin: 0, spacing: 0 };
  p.material = { ...p.material, kerf: 0, lead: 0, pierceDiameter: 0 };
  p.parts = quantities.map((_, i) =>
    makePart(`Part ${i + 1}`, [rectangle(10, 10)]),
  );
  const job = readJob(p);
  job.parts.forEach((part, i) => {
    part.quantity = quantities[i];
  });
  job.sheets[0].placements = [];
  job.nesting = {
    rotationStep: 90,
    budgetSeconds: 2,
    budgetMode: "fixed",
    method: "bounds",
    effort: "fast",
    insideHoles: false,
    optimize: false,
    completeSets: true,
  };
  return job;
}
function counts(job: Job) {
  return job.sheets
    .filter((s) => s.placements.length)
    .map((sheet) =>
      job.parts
        .filter((p) => p.quantity > 0)
        .map(
          (part) => sheet.placements.filter((p) => p.partId === part.id).length,
        ),
    );
}
describe("complete-set nesting", () => {
  it("fills sheets with multiple complete sets before opening the next sheet", () => {
    const job = fixture();
    const report = nestJobDetailed(job);
    expect(report.reason).toBe("complete");
    expect(counts(report.job)).toEqual([
      [2, 2, 2, 2, 2],
      [2, 2, 2, 2, 2],
      [1, 1, 1, 1, 1],
    ]);
    expect(report.placed).toBe(25);
    expect(job.sheets[0].placements).toEqual([]);
    expect(jobSchema.parse(report.job).nesting?.completeSets).toBe(true);
  });
  it("leaves surplus quantities unplaced and excludes quantity-zero parts", () => {
    const report = nestJobDetailed(fixture([3, 2, 0]));
    expect(counts(report.job)).toEqual([[2, 2]]);
    expect(report.unplaced).toEqual([
      { partId: report.job.parts[0].id, name: "Part 1", quantity: 1 },
    ]);
  });
  it("does not accept an unbalanced incumbent or partial pack when one member cannot fit", () => {
    const job = fixture([2, 2]);
    job.parts[1].contours = [rectangle(60, 10)];
    job.sheets[0].placements = [
      { id: "old", partId: job.parts[0].id, x: 0, y: 0, rotation: 0, scale: 1 },
    ];
    const report = nestJobDetailed(job);
    expect(report.placed).toBe(0);
    expect(report.job.sheets.flatMap((s) => s.placements)).toEqual([]);
    expect(report.unplaced.map((p) => p.quantity)).toEqual([2, 2]);
  });
  it("respects sheet limits without committing an incomplete set", () => {
    const job = fixture();
    job.nesting!.allowNewSheets = false;
    const report = nestJobDetailed(job);
    expect(report.reason).toBe("sheet-limit");
    expect(counts(report.job)).toEqual([[2, 2, 2, 2, 2]]);
    expect(report.unplaced.map((p) => p.quantity)).toEqual([3, 3, 3, 3, 3]);
  });
  it("rejects unbalanced locks but retains balanced locked sets", () => {
    const job = fixture([2, 2]);
    const fixed = {
      id: "lock-a",
      partId: job.parts[0].id,
      x: 0,
      y: 0,
      rotation: 0,
      scale: 1,
      locked: true,
    };
    job.sheets[0].placements = [fixed];
    expect(() => nestJobDetailed(job)).toThrow(
      /locked or preserved placements.*equal copies/,
    );
    job.sheets[0].placements.push({
      ...fixed,
      id: "lock-b",
      partId: job.parts[1].id,
      x: 10,
    });
    const report = nestJobDetailed(job);
    expect(counts(report.job)).toEqual([[2, 2]]);
    expect(
      report.job.sheets[0].placements.find((p) => p.id === fixed.id),
    ).toEqual(fixed);
  });
  it("keeps progress checkpoints balanced when the search budget expires", () => {
    const job = fixture([100, 100, 100, 100, 100]);
    let now = 0;
    const report = nestJobDetailed(job, false, {
      now: () => (now += 25),
      onProgress: (_, checkpoint) => {
        if (checkpoint)
          for (const sheetCounts of counts(checkpoint))
            expect(new Set(sheetCounts).size).toBe(1);
      },
    });
    expect(report.timedOut).toBe(true);
    expect(report.placed).toBeLessThan(report.total);
    for (const sheetCounts of counts(report.job))
      expect(new Set(sheetCounts).size).toBe(1);
  });
  it("leaves ordinary quantity-based nesting unchanged when the option is off", () => {
    const job = fixture([3, 2]);
    job.nesting!.completeSets = false;
    const report = nestJobDetailed(job);
    expect(report.reason).toBe("complete");
    expect(report.placed).toBe(5);
    expect(counts(report.job)).toEqual([[3, 2]]);
  });
  it("requires an unbalanced sheet to be rebuilt through Nest job", () => {
    const job = fixture([2, 2]);
    job.sheets[0].placements = [
      { id: "a", partId: job.parts[0].id, x: 0, y: 0, rotation: 0, scale: 1 },
      { id: "b", partId: job.parts[0].id, x: 10, y: 0, rotation: 0, scale: 1 },
      { id: "c", partId: job.parts[1].id, x: 20, y: 0, rotation: 0, scale: 1 },
    ];
    expect(() =>
      nestSheetDetailed(sheetProject(job, job.sheets[0].id)),
    ).toThrow(/Use Nest job/);
  });
});
