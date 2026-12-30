import { it, expect } from "vitest";
import { makePart, rectangle, type Contour } from "./model";
import { newJob, sheetProject, parseJobEdit } from "./job";
import { transformed } from "./geometry";
import { splitParts } from "./split-parts";

function square(x: number, size: number, hole = false): Contour {
  return {
    closed: true,
    hole,
    points: rectangle(size, size).points.map((p) => ({
      x: p.x + x,
      y: p.y + x,
    })),
  };
}

it("preserves holes, islands, cut settings, picks and nested locations across a split", () => {
  const job = newJob();
  const hole = {
    ...square(5, 20, true),
    tabMode: "manual" as const,
    tabs: [{ position: 0.3, width: 0.8 }],
  };
  const part = {
    ...makePart("kit.svg", [square(0, 30), square(40, 10), hole, square(9, 5)]),
    rotation: 31,
    scale: 1.3,
    materialId: job.materials[0].id,
    quantity: 2,
  };
  job.parts = [part];
  job.cutOrder = "pick-order";
  const sheet = job.sheets[0];
  sheet.placements = [0, 90].map((rotation, i) => ({
    id: String(i),
    partId: part.id,
    x: 100 + i * 120,
    y: 100,
    scale: 0.9,
    rotation,
    locked: true,
  }));
  sheet.cutPicks = [{ placementId: "1", contourIndex: 2 }];
  const next = parseJobEdit(job, splitParts(job, part));
  expect(next.parts.map((p) => p.contours.length)).toEqual([2, 1, 1]);
  expect(
    next.parts.every(
      (p) => p.quantity === 2 && p.materialId === part.materialId,
    ),
  ).toBe(true);
  expect(next.parts[0].contours[1].tabs).toEqual(hole.tabs);
  const before = sheetProject(job, sheet.id).parts.flatMap(transformed);
  const after = sheetProject(next, sheet.id);
  expect(after.parts).toHaveLength(6);
  expect(after.parts.every((p) => p.locked)).toBe(true);
  expect(after.cutPicks![0]).toMatchObject({
    placementId: after.parts[3].id,
    contourIndex: 1,
  });
  for (const c of before) {
    const match = after.parts
      .flatMap(transformed)
      .find(
        (d) =>
          Math.hypot(
            c.points[0].x - d.points[0].x,
            c.points[0].y - d.points[0].y,
          ) < 1e-8,
      )!;
    c.points.forEach((p, i) => {
      expect(match.points[i].x).toBeCloseTo(p.x, 8);
      expect(match.points[i].y).toBeCloseTo(p.y, 8);
    });
  }
  expect(sheet.placements).toHaveLength(2);
});

it("keeps attached strokes together and separates independent open cuts", () => {
  const job = newJob();
  const stroke = (x: number): Contour => ({
    closed: false,
    hole: false,
    points: [
      { x, y: 4 },
      { x: x + 10, y: 4 },
    ],
  });
  const part = {
    ...makePart("strokes.svg", [
      square(0, 10),
      stroke(5),
      stroke(15),
      stroke(40),
    ]),
    quantity: 0,
    materialId: job.materials[0].id,
  };
  job.parts = [part];
  const next = splitParts(job, part);
  expect(next.parts.map((p) => p.contours.length)).toEqual([3, 1]);
  expect(next.parts[0].quantity).toBe(0);
  expect(() => splitParts(next, next.parts[0])).toThrow(/one connected part/);
});
