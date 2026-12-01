import { it, expect } from "vitest";
import { makePart, rectangle, circle, newProject } from "./model";
import { readJob, sheetProject } from "./job";
import { nestJobDetailed } from "./job-nesting";
import { packSheet } from "./nesting";
function panels() {
  const project = newProject();
  project.stock = {
    width: 457.2,
    height: 304.8,
    margin: 3.175,
    spacing: 3.175,
  };
  project.material = {
    ...project.material,
    kerf: 0.9652,
    lead: 0.72,
    pierceDiameter: 0,
  };
  const hole = {
    ...circle(1.3),
    hole: true,
    points: circle(1.3).points.map((p) => ({ x: p.x + 20, y: p.y + 20 })),
  };
  project.parts = [makePart("Panel", [rectangle(159.004, 137.414), hole])];
  const job = readJob(project);
  job.parts[0].quantity = 24;
  job.sheets[0].placements = [];
  job.nesting = {
    rotationStep: 90,
    budgetSeconds: 2,
    budgetMode: "fixed",
    effort: "fast",
    method: "auto",
    objective: "width",
    insideHoles: true,
    optimize: false,
  };
  return job;
}
it.each([false, true])(
  "fits four panels per sheet instead of three under a width objective (complete sets=%s)",
  (completeSets) => {
    const job = panels();
    job.nesting!.completeSets = completeSets;
    const result = nestJobDetailed(job);
    expect(result.reason).toBe("complete");
    expect(
      result.job.sheets
        .filter((s) => s.placements.length)
        .map((s) => s.placements.length),
    ).toEqual([4, 4, 4, 4, 4, 4]);
    for (const sheet of result.job.sheets) {
      const project = sheetProject(result.job, sheet.id);
      expect(() =>
        packSheet(
          {
            ...project,
            parts: project.parts.map((p) => ({ ...p, locked: true })),
          },
          false,
          0,
        ),
      ).not.toThrow();
    }
  },
);
it("respects disabled rotation even when rotating could fit more", () => {
  const job = panels();
  const prototype = {
    ...job.parts[0],
    definitionId: job.parts[0].id,
    rotation: 90,
  };
  const project = {
    ...newProject(),
    stock: job.sheets[0].stock,
    material: job.materials[0],
    nesting: job.nesting,
    parts: Array.from({ length: 8 }, (_, i) => ({
      ...prototype,
      id: String(i),
    })),
  };
  const result = packSheet(project, false, 1000);
  expect(result.parts).toHaveLength(3);
  expect(result.parts.every((p) => p.rotation === 90)).toBe(true);
});
