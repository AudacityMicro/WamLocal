import { expect, it } from "vitest";
import { canFillOneSheet, fillOneSheet } from "./fill-sheet";
import { newJob } from "./job";
import { makePart, rectangle } from "./model";
import { searchSettings } from "./nesting-search";
import { assertSheetSpacing } from "./sheet-placement";

function fixture(count: number) {
  const job = newJob();
  const sheet = job.sheets[0];
  sheet.stock = { width: 117, height: 95, spacing: 3, margin: 5 };
  job.nesting = { ...searchSettings(), method: "bounds", allowRotation: false };
  job.parts = Array.from({ length: count }, (_, i) => ({
    ...makePart(`Plate ${i + 1}`, [rectangle(20, 20)]),
    materialId: sheet.materialId,
    quantity: 1,
  }));
  return job;
}

it("fills the selected sheet beyond the original quantity and preserves other sheets", async () => {
  const job = fixture(1);
  const other = job.sheets[0];
  other.placements.push({
    id: "existing",
    partId: job.parts[0].id,
    x: 10,
    y: 10,
    scale: 1,
    rotation: 0,
  });
  const target = {
    ...other,
    id: "target",
    name: "Target sheet",
    placements: [],
  };
  job.sheets.push(target);
  const { value, report } = await fillOneSheet(job, target.id);
  expect(report.placed).toBe(12);
  expect(value.parts[0].quantity).toBe(13);
  expect(value.sheets[0]).toEqual(other);
  expect(value.sheets).toHaveLength(2);
  expect(job.sheets[1].placements).toHaveLength(0);
  assertSheetSpacing(value, target.id);
});

it("fills a sheet with equal copies of each included part when complete sets are enabled", async () => {
  const job = fixture(3);
  job.parts[0].quantity = 30;
  job.parts[2].quantity = 0;
  expect(canFillOneSheet(job)).toBe(false);
  await expect(fillOneSheet(job, job.sheets[0].id)).rejects.toThrow(
    /complete-set/,
  );
  job.nesting!.completeSets = true;
  const { value, report } = await fillOneSheet(job, job.sheets[0].id);
  expect(report.placed).toBe(12);
  expect(value.parts.map((p) => p.quantity)).toEqual([30, 6, 0]);
  expect(
    value.sheets[0].placements.filter((p) => p.partId === job.parts[0].id),
  ).toHaveLength(6);
  assertSheetSpacing(value, job.sheets[0].id);
});
