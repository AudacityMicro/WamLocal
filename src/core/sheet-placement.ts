import { id, type Project } from "./model";
import {
  jobSchema,
  sheetProject,
  materialsCompatible,
  placedCount,
  type Job,
  type Sheet,
} from "./job";
import { packSheet } from "./nesting";
import { defaultMachineSettings } from "./machine-settings";
function withMachineBounds(project: Project): Project {
  if (project.machineSettings) return project;
  const machine = defaultMachineSettings(project.machine);
  return {
    ...project,
    machineSettings: {
      ...machine,
      kerf: project.material.kerf,
      abrasive: project.material.abrasive ?? machine.abrasive,
    },
  };
}

export function isSheetLayoutLegal(project: Project): boolean {
  try {
    packSheet(
      {
        ...withMachineBounds(project),
        parts: project.parts.map((p) => ({ ...p, locked: true })),
      },
      false,
      0,
    );
    return true;
  } catch {
    return false;
  }
}

export function assertSheetSpacing(job: Job, sheetId: string) {
  const sheet = job.sheets.find((s) => s.id === sheetId);
  if (!sheet) throw Error("Unknown sheet");
  if (sheet.enforceSpacing === false || !sheet.placements.length) return;
  if (!isSheetLayoutLegal(sheetProject(job, sheetId)))
    throw Error(
      "Placement violates nesting spacing, edge margin, stock cutouts or machine bounds. Move it elsewhere or turn off Enforce nesting spacing.",
    );
}
export type PlacementChange = Partial<
  Pick<Sheet["placements"][number], "x" | "y" | "rotation" | "locked">
>;
export function updateSheetPlacement(
  job: Job,
  sheetId: string,
  placementId: string,
  change: PlacementChange,
): Job {
  return updateSheetPlacements(job, sheetId, [{ id: placementId, change }]);
}
export function updateSheetPlacements(
  job: Job,
  sheetId: string,
  changes: { id: string; change: PlacementChange }[],
): Job {
  const next = jobSchema.parse({
    ...job,
    sheets: job.sheets.map((s) =>
      s.id === sheetId
        ? {
            ...s,
            placements: s.placements.map((p) => ({
              ...p,
              ...changes.find((c) => c.id === p.id)?.change,
            })),
          }
        : s,
    ),
  });
  if (
    changes.some(
      ({ change }) =>
        change.x !== undefined ||
        change.y !== undefined ||
        change.rotation !== undefined,
    )
  )
    assertSheetSpacing(next, sheetId);
  return next;
}
export function addSheetPart(
  job: Job,
  sheetId: string,
  partId: string,
  template?: Sheet["placements"][number],
) {
  const sheet = job.sheets.find((s) => s.id === sheetId);
  const part = job.parts.find((p) => p.id === partId);
  if (!sheet || !part) throw Error("Unknown part or sheet");
  if (!part.contours.length)
    throw Error("Draw or import geometry for this part first");
  if (
    !materialsCompatible(
      job.materials.find((m) => m.id === part.materialId),
      job.materials.find((m) => m.id === sheet.materialId),
    )
  )
    throw Error("Part and sheet must use the same material and thickness");
  const placement = {
    id: id(),
    partId,
    x: template ? template.x + 8 : sheet.stock.margin + 2,
    y: template ? template.y + 8 : sheet.stock.margin + 2,
    rotation: template?.rotation ?? 0,
    scale: template?.scale ?? 1,
  };
  let next = jobSchema.parse({
    ...job,
    parts: job.parts.map((p) =>
      p.id === partId
        ? { ...p, quantity: Math.max(p.quantity, placedCount(job, partId) + 1) }
        : p,
    ),
    sheets: job.sheets.map((s) =>
      s.id === sheetId ? { ...s, placements: [...s.placements, placement] } : s,
    ),
  });
  if (sheet.enforceSpacing !== false) {
    const project = withMachineBounds(sheetProject(next, sheetId));
    const packed = packSheet(
      {
        ...project,
        parts: project.parts.map((p) => ({
          ...p,
          locked: p.id !== placement.id,
        })),
      },
      false,
      1500,
    );
    const fitted = packed.parts.find((p) => p.id === placement.id);
    if (!fitted)
      throw Error(
        "No space for this part with nesting spacing enforced. Remove or move parts, or turn off Enforce nesting spacing.",
      );
    next = updateSheetPlacement(next, sheetId, placement.id, {
      x: fitted.x,
      y: fitted.y,
      rotation: fitted.rotation,
    });
  }
  return { job: next, placementId: placement.id };
}
export function removeSheetPlacement(
  job: Job,
  sheetId: string,
  placementId: string,
): Job {
  return {
    ...job,
    sheets: job.sheets.map((s) =>
      s.id === sheetId
        ? { ...s, placements: s.placements.filter((p) => p.id !== placementId) }
        : s,
    ),
  };
}
export function duplicateSheetPlacement(
  job: Job,
  sheetId: string,
  placementId: string,
) {
  const part = job.sheets
    .find((s) => s.id === sheetId)
    ?.placements.find((p) => p.id === placementId);
  if (!part) throw Error("Select a placed part first");
  return addSheetPart(job, sheetId, part.partId, part);
}
