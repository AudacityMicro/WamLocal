import { expect, it } from "vitest";
import { partBounds, transformed } from "./geometry";
import { jobSchema, newJob, sheetCutPicks, sheetProject } from "./job";
import { mirrorPart } from "./job-ops";
import { makePart, rectangle } from "./model";

it.each(["x", "y"] as const)("reflects the displayed %s axis and preserves cut settings and copies", axis => {
  const job = newJob();
  const part = {
    ...makePart("Plate", [
      { ...rectangle(30, 20), startPosition: .2, tabs: [{ position: .7, width: .6 }] },
      { ...rectangle(4, 3), hole: true, points: [{x:2,y:2},{x:6,y:2},{x:6,y:5},{x:2,y:5}] },
    ]),
    materialId: job.materials[0].id, quantity: 2, rotation: 37, scale: 1.5, x: 12, y: 35,
  };
  job.parts = [part];
  const sheet = job.sheets[0];
  sheet.placements = ["a","b"].map((id,i) => ({
    id, partId: part.id, x: 20 + i * 100, y: 20, rotation: 0, scale: 1,
  }));
  sheet.cutPicks = [{ placementId: "a", contourIndex: 1 }];
  sheet.cutPicks = sheetCutPicks(job, sheet);
  const next = jobSchema.parse(mirrorPart(job, part.id, axis));
  const before = transformed(part), after = transformed(next.parts[0]);
  const b = partBounds(part);
  const sum = axis === "x" ? 2 * b.x + b.width : 2 * b.y + b.height;
  const other = axis === "x" ? "y" : "x";
  before.forEach((c,i) => c.points.forEach((p,j) => {
    expect(after[i].points[j][axis]).toBeCloseTo(sum - p[axis]);
    expect(after[i].points[j][other]).toBeCloseTo(p[other]);
  }));
  expect(after[0].tabs).toEqual(before[0].tabs);
  expect(after[0].startPosition).toBe(.2);
  expect(after[1].hole).toBe(true);
  expect(next.sheets[0].placements).toEqual(sheet.placements);
  expect(sheetCutPicks(next,next.sheets[0])).toHaveLength(1);
  const copies = sheetProject(next,sheet.id).parts;
  expect(copies[0].contours).toEqual(copies[1].contours);
  expect(copies[0].contours).not.toEqual(sheetProject(job,sheet.id).parts[0].contours);
});
