import { useState } from "react";
import { Plus, Pencil } from "lucide-react";
import { NumericInput } from "./NumericInput";
import {
  defaultJobMaterial,
  matchingDefaultMaterial,
  materialTabDefaults,
} from "../core/setting-defaults";
import { SettingsScope } from "./SettingDefaults";
import type { Job, JobMaterial, MaterialLibrary } from "../core/job";
import type { ContourRules } from "../core/model";
import { BED, parseJobEdit } from "../core/job";
import { MAX_BED_DIMENSION_MM } from "../core/machine-settings";
import { setJobMaterial } from "../core/job-ops";
import {
  DEFAULT_MIN_HOLE_AREA_MM2,
  contourCutDefaults,
} from "../core/tab-defaults";
import { AreaInput, LengthInput, useDisplayUnits } from "./display-units";
import { PresetSelector } from "./PresetSelector";
import { WorkOriginPicker } from "./WorkOriginPicker";
export function JobSettings({
  job,
  materials,
  library,
  onChange,
  onMaterialEdit,
}: {
  job: Job;
  materials: JobMaterial[];
  library: MaterialLibrary;
  onChange: (job: Job) => void;
  onMaterialEdit?: (mode: "new" | "edit", material: JobMaterial) => void;
}) {
  const u = useDisplayUnits(),
    sheet = job.sheets[0];
  const material = job.materials.find((m) => m.id === sheet.materialId)!;
  const bed = job.machineSettings ?? BED;
  const [role, setRole] = useState<"holes" | "outer">("outer");
  const tabs = job.tabRules ?? materialTabDefaults(material);
  const values = contourCutDefaults(material, tabs, role);
  const preset = matchingDefaultMaterial(library, material) ?? material;
  const defaults = contourCutDefaults(
    preset,
    materialTabDefaults(preset),
    role,
  );
  const updateTabs = (change: Partial<typeof tabs>) =>
    onChange(
      parseJobEdit(job, {
        ...job,
        sharedSetup: true,
        tabRules: { ...tabs, ...change },
      }),
    );
  const updateRole = (change: ContourRules) =>
    updateTabs({ [role]: { ...tabs[role], ...change } });
  const updateStock = (change: Partial<typeof sheet.stock>) =>
    onChange(
      parseJobEdit(job, {
        ...job,
        sharedSetup: true,
        sheets: job.sheets.map((s) => ({ ...s, stock: { ...s.stock, ...change } })),
      }),
    );
  return (
    <>
      <SettingsScope
        title="Job defaults"
        values={{
          [`job.materialId.${job.machine}`]:
            matchingDefaultMaterial(library, material)?.id ?? material.id,
          ...Object.fromEntries(
            Object.entries(sheet.stock).map(([k, v]) => [`stock.${k}`, v]),
          ),
          "job.workOrigin": sheet.workOrigin ?? "top-left",
          "job.workOriginReference": sheet.workOriginReference ?? "sheet",
        }}
        fallbacks={{
          "stock.width": bed.width,
          "stock.height": bed.height,
          "stock.margin": 8,
          "stock.spacing": 4,
          "job.workOrigin": "top-left",
          "job.workOriginReference": "sheet",
          [`job.materialId.${job.machine}`]:
            defaultJobMaterial(library, job.machine)?.id ?? material.id,
        }}
        onRevert={(key, v) =>
          key.startsWith("job.materialId.")
            ? onChange(
                setJobMaterial(
                  job,
                  library.materials.find((m) => m.id === v) ??
                    materials.find((m) => m.id === v)!,
                ),
              )
            : onChange(
                parseJobEdit(job, {
                  ...job,
                  sheets: job.sheets.map((s) => ({
                    ...s,
                    ...(key === "job.workOrigin"
                      ? { workOrigin: v }
                      : key === "job.workOriginReference"
                        ? { workOriginReference: v }
                        : { stock: { ...s.stock, [key.slice(6)]: v } }),
                  })),
                }),
              )
        }
      >
        <details className="job-nesting-options" open>
          <summary>Material &amp; sheets</summary>
          <div
            className="job-material-selection-row"
            data-default-key={`job.materialId.${job.machine}`}
          >
            <PresetSelector
              labelSuffix="job"
              records={materials}
              current={material}
              machine={job.machine}
              onChange={(m) =>
                onChange(
                  setJobMaterial(job, matchingDefaultMaterial(library, m) ?? m),
                )
              }
            />
            {onMaterialEdit && (
              <div className="button-row job-material-actions">
                <button
                  title="New material"
                  aria-label="New material from job"
                  onClick={() => onMaterialEdit("new", material)}
                >
                  <Plus size={16} />
                </button>
                <button
                  title="Edit material preset"
                  aria-label="Edit material from job"
                  onClick={() => onMaterialEdit("edit", material)}
                >
                  <Pencil size={16} />
                </button>
              </div>
            )}
          </div>
          <div className="field-grid">
            {(["width", "height", "margin", "spacing"] as const).map((key) => (
              <label className="field" key={key}>
                <span>
                  {
                    {
                      width: "Sheet width",
                      height: "Sheet height",
                      margin: "Edge margin",
                      spacing: "Part spacing",
                    }[key]
                  }{" "}
                  · {u.unit}
                </span>
                <LengthInput
                  data-default-key={`stock.${key}`}
                  aria-label={`Job ${key}`}
                  value={sheet.stock[key]}
                  min={key === "width" || key === "height" ? 1 : 0}
                  max={
                    key === "width" || key === "height" ? MAX_BED_DIMENSION_MM : 100
                  }
                  onChange={(value) => updateStock({ [key]: value })}
                />
              </label>
            ))}
          </div>
          <button
            type="button"
            onClick={() => updateStock({ width: bed.width, height: bed.height })}
          >
            Use bed dimensions for sheets
          </button>
          <label className="field">
            <span>WCS reference</span>
            <select
              aria-label="WCS reference"
              data-default-key="job.workOriginReference"
              value={sheet.workOriginReference ?? "sheet"}
              onChange={(e) =>
                onChange(
                  parseJobEdit(job, {
                    ...job,
                    sheets: job.sheets.map((s) => ({
                      ...s,
                      workOriginReference: e.target.value as "sheet" | "parts",
                    })),
                  }),
                )
              }
            >
              <option value="sheet">Sheet</option>
              <option value="parts">Parts bounding box</option>
            </select>
          </label>
          {sheet.workOriginReference === "parts" && (
            <p className="micro">
              Uses the combined outline bounds of all placed parts on each
              sheet, before kerf and leads. With no placed parts, the origin
              uses the sheet.
            </p>
          )}
          <div data-default-key="job.workOrigin">
            <WorkOriginPicker
              label={
                sheet.workOriginReference === "parts"
                  ? "Job parts WCS origin"
                  : "Job sheet WCS origin"
              }
              value={sheet.workOrigin}
              onChange={(workOrigin) =>
                onChange(
                  parseJobEdit(job, {
                    ...job,
                    sharedSetup: true,
                    sheets: job.sheets.map((s) => ({ ...s, workOrigin })),
                  }),
                )
              }
            />
          </div>
          <p className="micro">
            Every part and sheet in this job uses this material and thickness.
            New sheets use the same size, spacing and origin.
          </p>
        </details>
      </SettingsScope>
      <details className="job-nesting-options" open>
        <summary>Tabs &amp; lead-ins</summary>
        <label className="field">
          <span>Contour type</span>
          <select
            aria-label="Contour type"
            value={role}
            onChange={(e) => setRole(e.target.value as typeof role)}
          >
            <option value="outer">Outer perimeters</option>
            <option value="holes">Holes</option>
          </select>
        </label>
        <SettingsScope
          title={`${material.name} · ${role === "holes" ? "holes" : "outer perimeters"}`}
          material={material}
          prefix={`tabs.${role}.`}
          values={values}
          fallbacks={defaults}
          onRevert={(key, value) => {
            const inherited = contourCutDefaults(
              material,
              { ...tabs, [role]: undefined },
              role,
            );
            const isInherited =
              !Object.hasOwn(
                preset.settingDefaults ?? {},
                `tabs.${role}.${key}`,
              ) && value === inherited[key as keyof ContourRules];
            updateRole({ [key]: isInherited ? undefined : value });
          }}
        >
          <div className="field-grid">
            <label className="field">
              <span>Tab width · {u.unit}</span>
              <LengthInput
                data-default-key="width"
                aria-label="Job tab width"
                min={0}
                max={20}
                step={0.0254}
                value={values.width}
                onChange={(width) => updateRole({ width })}
              />
            </label>
            <label className="field">
              <span>Tabs per contour</span>
              <NumericInput
                data-default-key="count"
                aria-label="Job tab count"
                integer
                min={0}
                max={20}
                value={values.count}
                onChange={(count) => updateRole({ count })}
              />
            </label>
            {(["lead", "leadInOverlap", "leadOutOverlap"] as const).map(
              (key) => {
                const label = {
                  lead: "Lead-in length",
                  leadInOverlap: "Lead-in overlap",
                  leadOutOverlap: "Lead-out overlap",
                }[key];
                return (
                  <label className="field" key={key}>
                    <span>
                      {label} · {u.unit}
                    </span>
                    <LengthInput
                      data-default-key={key}
                      aria-label={`Job ${label.toLowerCase()}`}
                      min={0}
                      max={30}
                      value={values[key]}
                      onChange={(value) => updateRole({ [key]: value })}
                    />
                  </label>
                );
              },
            )}
            <label className="field">
              <span>Lead-in shape</span>
              <select
                data-default-key="leadStyle"
                aria-label="Job lead-in shape"
                value={values.leadStyle}
                onChange={(e) =>
                  updateRole({
                    leadStyle: e.target.value as ContourRules["leadStyle"],
                  })
                }
              >
                <option value="arc">Tangent arc</option>
                <option value="straight">Straight</option>
              </select>
            </label>
          </div>
          <p className="micro">
            Set the tab count to zero to skip automatic tabs. Set the lead-in
            length to zero to disable the lead-in.
          </p>
          {role === "holes" && <>
            <label className="field">
              <span>Extra pierce-only time · s</span>
              <NumericInput data-default-key="pierceOnlyExtra" aria-label="Extra pierce-only time"
                min={0} max={60} value={values.pierceOnlyExtra}
                onChange={pierceOnlyExtra => updateRole({ pierceOnlyExtra })} />
            </label>
            <label className="check">
              <input type="checkbox" data-default-key="thinSlots" checked={values.thinSlots}
                onChange={e => updateRole({ thinSlots: e.target.checked })} />
              Cut thin slots with a single kerf
            </label>
            <p className="micro">
              Narrow strokes can widen to the kerf. Check the toolpath preview
              for gaps between letters. Extra time applies only to stationary pierces.
            </p>
          </>}
          <div className="field-grid">
            {role === "holes" && (
              <SettingsScope
                title={material.name}
                material={material}
                prefix="tabs."
                values={{ minHoleArea: tabs.minHoleArea }}
                fallbacks={{ minHoleArea: DEFAULT_MIN_HOLE_AREA_MM2 }}
                onRevert={(_, minHoleArea) => updateTabs({ minHoleArea })}
              >
                <label className="field">
                  <span>Minimum hole area for tabs · {u.areaUnit}</span>
                  <AreaInput
                    data-default-key="minHoleArea"
                    aria-label="Minimum hole area for tabs"
                    value={tabs.minHoleArea}
                    onChange={(minHoleArea) => updateTabs({ minHoleArea })}
                  />
                </label>
              </SettingsScope>
            )}
            <label className="field">
              <span>Maximum part area for tabs · {u.areaUnit}</span>
              <AreaInput
                data-default-key="maxPartArea"
                aria-label="Maximum part area for tabs"
                disabled={values.maxPartArea === null}
                value={values.maxPartArea ?? 0}
                onChange={(maxPartArea) => {
                  if (maxPartArea > 0) updateRole({ maxPartArea });
                }}
              />
            </label>
          </div>
          <label className="check">
            <input
              type="checkbox"
              data-default-key="maxPartArea"
              checked={values.maxPartArea !== null}
              onChange={(e) =>
                updateRole({
                  maxPartArea: e.target.checked
                    ? sheet.stock.width * sheet.stock.height
                    : null,
                })
              }
            />
            Limit automatic tabs by part area
          </label>
          <p className="micro">
            Area limits apply to automatic tabs. You can place a tab on any
            closed contour in the part editor.
          </p>
        </SettingsScope>
      </details>
    </>
  );
}
