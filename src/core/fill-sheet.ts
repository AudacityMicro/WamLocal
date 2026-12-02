import { area } from "./geometry";
import {
  definitionContours,
  jobSchema,
  materialsCompatible,
  type Job,
} from "./job";
import {
  compete,
  type RunEngine,
  type RunCandidate,
} from "./nesting-competition";
import { searchSettings } from "./nesting-search";
import type { RunBaseline } from "./nesting-baseline";

export function canFillOneSheet(job: Job) {
  const count = job.parts.filter((part) => part.quantity > 0).length;
  return count === 1 || (count > 1 && job.nesting?.completeSets === true);
}

export async function fillOneSheet(
  job: Job,
  sheetId: string,
  rotate?: boolean,
  onProgress?: Parameters<typeof compete>[2],
  run?: RunEngine,
  runScanline?: RunCandidate,
  runBeam?: RunCandidate,
  runBaseline?: RunBaseline,
  runSkyline?: RunCandidate,
) {
  if (!canFillOneSheet(job))
    throw Error(
      "Fill one sheet requires one included part or complete-set nesting.",
    );
  const sheet = job.sheets.find((value) => value.id === sheetId);
  if (!sheet) throw Error("Unknown sheet");
  const parts = job.parts.filter((part) => part.quantity > 0);
  const sheetMaterial = job.materials.find(
    (material) => material.id === sheet.materialId,
  );
  for (const part of parts) {
    if (
      !materialsCompatible(
        sheetMaterial,
        job.materials.find((material) => material.id === part.materialId),
      )
    )
      throw Error(`${part.name} uses a different material from ${sheet.name}.`);
    if (!part.contours.length) throw Error(`${part.name}: no geometry to nest`);
  }
  const otherCounts = new Map<string, number>();
  const targetCounts = new Map<string, number>();
  let otherCopies = 0;
  for (const candidate of job.sheets) {
    const counts = candidate === sheet ? targetCounts : otherCounts;
    for (const placement of candidate.placements)
      counts.set(placement.partId, (counts.get(placement.partId) ?? 0) + 1);
    if (candidate !== sheet) otherCopies += candidate.placements.length;
  }
  const cfg = searchSettings(job.nesting);
  const setArea = parts.reduce((sum, part) => {
    let largestProfile = 0,
      holeArea = 0;
    for (const contour of definitionContours(part)) {
      if (!contour.closed) continue;
      const contourArea = Math.abs(area(contour.points));
      if (contour.hole) holeArea += contourArea;
      else largestProfile = Math.max(largestProfile, contourArea);
    }
    let minScale = 1;
    for (const placement of sheet.placements)
      if (placement.partId === part.id)
        minScale = Math.min(minScale, placement.scale);
    return (
      sum +
      Math.max(0, largestProfile - (cfg.insideHoles ? holeArea : 0)) *
        minScale ** 2
    );
  }, 0);
  const capacity = Math.min(
    Math.floor(Math.min(2000, 20000 - otherCopies) / parts.length),
    ...parts.map((part) => 2000 - (otherCounts.get(part.id) ?? 0)),
    // Ignore kerf, margins and spacing here. The geometric search enforces them.
    setArea > 0
      ? Math.ceil((sheet.stock.width * sheet.stock.height) / setArea)
      : Infinity,
  );
  if (capacity < 1) throw Error("This job has reached its placement limit.");

  const trial: Job = {
    ...job,
    parts: parts.map((part) => ({
      ...part,
      quantity: Math.max(capacity, targetCounts.get(part.id) ?? 0),
    })),
    sheets: [sheet],
    nesting: { ...cfg, allowNewSheets: false },
  };
  const applyLayout = (result: Job): Job => {
    const placements = result.sheets[0].placements;
    if (!placements.length) return job;
    const counts = new Map(otherCounts);
    for (const p of placements)
      counts.set(p.partId, (counts.get(p.partId) ?? 0) + 1);
    return jobSchema.parse({
      ...job,
      parts: job.parts.map((part) => ({
        ...part,
        quantity: Math.max(part.quantity, counts.get(part.id) ?? 0),
      })),
      sheets: job.sheets.map((value) =>
        value === sheet ? { ...sheet, placements } : value,
      ),
    });
  };
  const result = await compete(
    trial,
    rotate,
    (progress, checkpoint) =>
      onProgress?.(
        progress,
        checkpoint && "sheets" in checkpoint
          ? applyLayout(checkpoint)
          : undefined,
      ),
    run,
    runScanline,
    runBeam,
    runBaseline,
    runSkyline,
  );
  const value = "sheets" in result.value ? applyLayout(result.value) : job;
  return {
    value,
    report: {
      ...result.report,
      fillSheetId: sheetId,
      total: result.report.placed,
      unplaced: [],
      reason: result.report.timedOut
        ? "budget"
        : result.report.placed
          ? "complete"
          : "stalled",
    },
  };
}
