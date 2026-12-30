import type { Contour, Part, Project } from "./model";

export const DEFAULT_MIN_HOLE_AREA_MM2 = 2580.64; // 4 in²

export function minimumHoleTabArea(material: Project["material"]) {
  return Number(
    material.settingDefaults?.["tabs.minHoleArea"] ?? DEFAULT_MIN_HOLE_AREA_MM2,
  );
}

/** A role inherits shared job and material values until an independent value is set. */
export function contourCutDefaults(
  material: Project["material"],
  rules: Project["tabRules"],
  role: "holes" | "outer",
) {
  const overrides = rules?.[role];
  return {
    pierceOnlyExtra: overrides?.pierceOnlyExtra ?? 1,
    thinSlots: overrides?.thinSlots ?? true,
    width: overrides?.width ?? rules?.width ?? material.tabWidth,
    count: overrides?.count ?? rules?.count ?? material.tabCount,
    maxPartArea:
      overrides?.maxPartArea === undefined
        ? (rules?.maxPartArea ?? null)
        : overrides.maxPartArea,
    lead: overrides?.lead ?? material.lead,
    leadStyle: overrides?.leadStyle ?? material.leadStyle ?? "arc",
    leadInOverlap: overrides?.leadInOverlap ?? material.leadInOverlap ?? 0,
    leadOutOverlap: overrides?.leadOutOverlap ?? material.leadOutOverlap ?? 0,
  };
}

export function contourProcess(project: Project, part: Part, contour: Contour) {
  const base = part.process ?? project.material;
  const rules = contourCutDefaults(
    base,
    project.tabRules,
    contour.hole ? "holes" : "outer",
  );
  return {
    ...base,
    pierceOnlyExtra: rules.pierceOnlyExtra,
    thinSlots: rules.thinSlots,
    kerf: project.machineSettings?.kerf ?? base.kerf,
    abrasive: project.machineSettings?.abrasive ?? base.abrasive,
    tabCount: rules.count,
    tabWidth: rules.width,
    maxPartArea: rules.maxPartArea,
    lead: contour.lead ?? rules.lead,
    leadStyle: contour.leadStyle ?? rules.leadStyle,
    leadInOverlap: contour.leadInOverlap ?? rules.leadInOverlap,
    leadOutOverlap: contour.leadOutOverlap ?? rules.leadOutOverlap,
  };
}

/** Editable starting widths: .040 in at .020 in stock, .010 in by .320 in stock. */
export function defaultTabWidth(thicknessMm: number): number {
  return Number(
    Math.max(
      0.254,
      Math.min(1.016, 1.016 * Math.sqrt(0.508 / thicknessMm)),
    ).toFixed(4),
  );
}
