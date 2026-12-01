import { it, expect } from "vitest";
import { makePart, newProject, rectangle } from "./model";
import { readJob, jobSchema, sheetProject } from "./job";
import {
  addSheetPart,
  assertSheetSpacing,
  removeSheetPlacement,
  updateSheetPlacement,
  updateSheetPlacements,
} from "./sheet-placement";
import { snapPartAlignment } from "./alignment-snap";
function fixture() {
  const project = newProject();
  project.stock = { width: 100, height: 80, margin: 3, spacing: 4 };
  project.material = {
    ...project.material,
    kerf: 0,
    lead: 0,
    pierceDiameter: 0,
  };
  project.parts = [makePart("Plate", [rectangle(20, 10)], 5, 5)];
  return readJob(project);
}
it("adds copies into free space without moving existing parts, increments exhausted quantity and removes just the placement", () => {
  const job = fixture(),
    sheet = job.sheets[0],
    original = structuredClone(sheet.placements[0]);
  const added = addSheetPart(job, sheet.id, job.parts[0].id);
  expect(added.job.sheets[0].placements[0]).toEqual(original);
  expect(added.job.parts[0].quantity).toBe(2);
  expect(() => assertSheetSpacing(added.job, sheet.id)).not.toThrow();
  const removed = removeSheetPlacement(added.job, sheet.id, added.placementId);
  expect(removed.parts[0].quantity).toBe(2);
  expect(removed.sheets[0].placements).toEqual([original]);
  expect(job.parts[0].quantity).toBe(1);
});
it("uses remaining requested quantity before increasing it and fails atomically when stock is full", () => {
  const job = fixture();
  job.parts[0].quantity = 3;
  const added = addSheetPart(job, job.sheets[0].id, job.parts[0].id);
  expect(added.job.parts[0].quantity).toBe(3);
  job.sheets[0].stock = { width: 30, height: 20, margin: 3, spacing: 4 };
  expect(() => addSheetPart(job, job.sheets[0].id, job.parts[0].id)).toThrow(
    /No space/,
  );
  expect(job.sheets[0].placements).toHaveLength(1);
});
it("rejects overlap, spacing violations and edge violations; override is persisted and permits them", () => {
  const job = fixture();
  const sheet = job.sheets[0];
  const added = addSheetPart(job, sheet.id, job.parts[0].id);
  expect(() =>
    updateSheetPlacement(added.job, sheet.id, added.placementId, {
      x: 26,
      y: 5,
    }),
  ).toThrow(/spacing/);
  expect(() =>
    updateSheetPlacement(added.job, sheet.id, added.placementId, {
      x: -10,
      y: 5,
    }),
  ).toThrow(/bounds/);
  added.job.sheets[0].enforceSpacing = false;
  added.job.sheets[0].snapAlignment = false;
  const overlapped = updateSheetPlacement(
    added.job,
    sheet.id,
    added.placementId,
    { x: 5, y: 5 },
  );
  expect(overlapped.sheets[0].placements[1].x).toBe(5);
  expect(jobSchema.parse(overlapped).sheets[0]).toMatchObject({
    enforceSpacing: false,
    snapAlignment: false,
  });
  expect(() =>
    addSheetPart(overlapped, sheet.id, job.parts[0].id),
  ).not.toThrow();
});
it("moves groups atomically and enforces exclusion regions", () => {
  const job = fixture(),
    s = job.sheets[0];
  const added = addSheetPart(job, s.id, job.parts[0].id);
  const changes = added.job.sheets[0].placements.map((p) => ({
    id: p.id,
    change: { x: p.x + 10, y: p.y + 20 },
  }));
  expect(() =>
    assertSheetSpacing(updateSheetPlacements(added.job, s.id, changes), s.id),
  ).not.toThrow();
  expect(() =>
    updateSheetPlacements(
      added.job,
      s.id,
      changes.map((c) => ({ ...c, change: { x: -10 } })),
    ),
  ).toThrow();
  job.sheets[0].stock.exclusions = [
    [
      { x: 40, y: 20 },
      { x: 70, y: 20 },
      { x: 70, y: 50 },
      { x: 40, y: 50 },
    ],
  ];
  expect(() =>
    updateSheetPlacement(job, s.id, s.placements[0].id, { x: 45, y: 25 }),
  ).toThrow();
});
it("snaps edges and centers with a tolerance and preserves group offsets", () => {
  const moving = makePart("moving", [rectangle(20, 10)], 0, 0);
  const fixed = makePart("fixed", [rectangle(20, 10)], 40, 30);
  const snap = snapPartAlignment([moving], [fixed], { x: 39, y: 29 }, 2);
  expect(snap.delta).toEqual({ x: 40, y: 30 });
  expect(snap.guides.x).toBeDefined();
  expect(snapPartAlignment([moving], [fixed], { x: 5, y: 5 }, 1).delta).toEqual(
    { x: 5, y: 5 },
  );
  const group = [moving, { ...moving, id: "second", x: 25 }];
  expect(snapPartAlignment(group, [fixed], { x: 39, y: 0 }, 2).delta.x).toBe(
    40,
  );
  const rotated = { ...moving, rotation: 90 };
  expect(
    snapPartAlignment([rotated], [fixed], { x: 49, y: 29 }, 2).delta,
  ).toEqual({ x: 50, y: 30 });
});
