import { GlassColor } from "./GlassColor";
import { NumericInput } from "./NumericInput";
import { PartThumbnail } from "./PartThumbnail";
import { JobSettings } from "./JobSettings";
import { Pencil, Scissors, Trash2, Upload } from "lucide-react";
import { splitParts } from "../core/split-parts";
import { JobPanel } from "./JobPanel";
import { useMemo, useState, type ReactNode } from "react";
import {
  placementCounts,
  type Job,
  type JobView,
  type JobMaterial,
  type MaterialLibrary,
} from "../core/job";
import { updatePartQuantity } from "../core/job-ops";
import { cutOrderSchema, DEFAULT_CUT_PRIORITY } from "../core/model";
import { SettingsScope } from "./SettingDefaults";

export function JobSetup({
  job,
  library,
  colors,
  onChange,
  onOpen,
  onUpload,
  onNewPart,
  onNest,
  onPost,
  activeSheetId,
  renderSheetPreview,
  onClearSelection,
  onSelectSheet,
  nestingPanel,
  nestingBusy = false,
  onMaterialEdit,
  onMessage,
}: {
  onMessage: (message: string) => void;
  onMaterialEdit?: (mode: "new" | "edit", material: JobMaterial) => void;
  activeSheetId?: string;
  renderSheetPreview?: (
    sheet: Job["sheets"][number],
    counts: ReadonlyMap<string, number>,
  ) => ReactNode;
  onClearSelection?: () => void;
  onSelectSheet?: (id: string) => void;
  nestingPanel?: ReactNode;
  nestingBusy?: boolean;
  job: Job;
  library: MaterialLibrary;
  colors?: string[];
  onChange: (job: Job) => void;
  onOpen: (view: JobView) => void;
  onUpload: () => void;
  onNewPart: () => void;
  onNest: () => void;
  onPost: () => void;
}) {
  const [selected, select] = useState<string>();
  const cutOrder = job.cutOrder ?? "smallest";
  const part = job.parts.find((p) => p.id === selected) ?? job.parts[0];
  const counts = useMemo(() => placementCounts(job.sheets), [job.sheets]);
  const materials = useMemo(() => {
    const ids = new Set(job.materials.map((m) => m.id));
    return [
      ...job.materials,
      ...library.materials.filter((m) => !ids.has(m.id)),
    ];
  }, [job.materials, library.materials]);
  const removePart = (id: string) =>
    onChange({
      ...job,
      parts: job.parts.filter((p) => p.id !== id),
      sheets: job.sheets.map((s) => ({
        ...s,
        placements: s.placements.filter((p) => p.partId !== id),
      })),
    });
  return (
    <main
      className="job-setup"
      onPointerDown={(e) => {
        if (!(e.target as Element).closest(".sheet-preview"))
          onClearSelection?.();
      }}
    >
      <header className="setup-heading">
        <div>
          <span className="eyebrow">JOB SETUP</span>
          <h1>{job.name}</h1>
        </div>
      </header>
      <p className="job-machine-summary">
        WAZER {job.machine === "pro" ? "Pro" : "Desktop"}
      </p>
      <div className="setup-columns">
        <section className="setup-parts">
          <div className="setup-section-heading">
            <h2>Parts</h2>
            <span>
              {job.parts.length} parts · {job.sheets.length} sheets
            </span>
          </div>
          <div className={colors ? "setup-table glass-mode" : "setup-table"}>
            <div className="setup-row setup-labels">
              <span>Part</span>
              {colors && <span>Color</span>}
              <span>Quantity</span>
              <span>Actions</span>
              <span>Placed</span>
            </div>
            {job.parts.map((p) => (
              <div
                className={`setup-row ${part?.id === p.id ? "active" : ""}`}
                key={p.id}
              >
                <button
                  className="part-name-button"
                  onClick={() => select(p.id)}
                >
                  <PartThumbnail contours={p.contours} color={colors && p.glassColor} />
                  <span>{p.name}</span>
                </button>
                {colors && (
                  <GlassColor label={`Part color ${p.name}`} value={p.glassColor} colors={colors}
                    onChange={glassColor => onChange({
                      ...job,
                      parts: job.parts.map(a => a.id === p.id ? { ...a, glassColor } : a),
                    })} />
                )}
                <NumericInput
                  aria-label={`Quantity ${p.name}`}
                  integer

                  min="0"
                  max="2000"
                  value={p.quantity}
                  onFocus={() => select(p.id)}
                  onChange={(e) => {
                    const n = e;
                    if (Number.isInteger(n) && n >= 0 && n <= 2000)
                      onChange(updatePartQuantity(job, p.id, n));
                  }}
                />
                <div className="row-part-actions">
                  {!p.stepSource && p.contours.filter(c => !c.hole).length > 1 && (
                    <button
                      title="Split into parts · Keep holes with their outlines"
                      aria-label={`Split into parts ${p.name}`}
                      disabled={nestingBusy}
                      onClick={() => {
                        try {
                          const next = splitParts(job, p);
                          onChange(next);
                          select(next.parts[job.parts.indexOf(p)].id);
                          onMessage(`Split ${p.name} into ${next.parts.length - job.parts.length + 1} parts. Ctrl+Z to undo.`);
                        } catch (error) {
                          onMessage((error as Error).message);
                        }
                      }}
                    >
                      <Scissors size={15} /> Split
                    </button>
                  )}
                  <button
                    title="Edit part"
                    aria-label={`Edit part ${p.name}`}
                    onClick={() => onOpen({ kind: "part", id: p.id })}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    title="Delete part"
                    aria-label={`Delete part ${p.name}`}
                    onClick={() => removePart(p.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
                <span>
                  {counts.get(p.id) ?? 0} / {p.quantity}
                </span>
              </div>
            ))}
          </div>
          {!job.parts.length && (
            <div className="setup-empty">
              <p>Add a part to begin setting up this job.</p>
              <button onClick={onUpload}>
                <Upload size={16} /> Upload parts
              </button>
            </div>
          )}
        </section>
      </div>
      <JobSettings
        onMaterialEdit={onMaterialEdit}
        job={job}
        materials={materials}
        library={library}
        onChange={onChange}
      />
      <details className="job-nesting-options" open>
        <summary>Cut order</summary>
        <SettingsScope
          title="Job defaults"
          values={{ "job.cutOrder": cutOrder }}
          fallbacks={{ "job.cutOrder": "smallest" }}
          onRevert={(_, value) =>
            onChange({ ...job, cutOrder: cutOrderSchema.parse(value) })
          }
        >
          <label className="field">
            <span>Cut sequence</span>
            <select
              data-default-key="job.cutOrder"
              value={cutOrder}
              onChange={(e) =>
                onChange({
                  ...job,
                  cutOrder: cutOrderSchema.parse(e.target.value),
                })
              }
            >
              <option value="smallest">Smallest contours first</option>
              <option value="inside-first">Holes and open cuts first</option>
              <option value="nearest">Nearest next cut</option>
              <option value="part-priority">Part priority</option>
              <optgroup label="Across the sheet">
                <option value="left-to-right">Left to right</option>
                <option value="right-to-left">Right to left</option>
                <option value="top-to-bottom">Top to bottom</option>
                <option value="bottom-to-top">Bottom to top</option>
                <option value="horizontal-zigzag">Horizontal zigzag</option>
                <option value="vertical-zigzag">Vertical zigzag</option>
              </optgroup>
              <optgroup label="Contours">
                <option value="inside-to-outside">Inside to outside</option>
                <option value="outside-to-inside">Outside to inside</option>
                <option value="pick-order">Pick order</option>
              </optgroup>
            </select>
          </label>
        </SettingsScope>
        <p className="micro">
          {cutOrder === "outside-to-inside"
            ? "Surrounding contours cut first. Secure parts and slugs that still have cuts inside them."
            : cutOrder === "pick-order"
              ? "Use Pick cuts on each sheet to set its sequence. If you pick a surrounding contour first, secure the material inside it."
              : cutOrder === "horizontal-zigzag"
                ? "Start at the top and alternate left-to-right and right-to-left by row."
                : cutOrder === "vertical-zigzag"
                  ? "Start at the left and alternate top-to-bottom and bottom-to-top by column."
                  : "Enclosed cuts finish before their surrounding contours."}
        </p>
        {cutOrder === "part-priority" && (
          <>
            <p className="micro">
              Lower numbers cut first. Ties follow sheet placement order.
            </p>
            <div className="nesting-option-fields">
              {job.parts.map((p) => (
                <label key={p.id} className="field">
                  <span>{p.name}</span>
                  <NumericInput
                    aria-label={`Cut priority ${p.name}`}
                    integer
                    min={1}
                    max={9999}
                    value={p.cutPriority ?? DEFAULT_CUT_PRIORITY}
                    onChange={(cutPriority) =>
                      onChange({
                        ...job,
                        parts: job.parts.map((part) =>
                          part.id === p.id ? { ...part, cutPriority } : part,
                        ),
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </>
        )}
      </details>
      {nestingPanel && (
        <details className="job-nesting-options" open>
          <summary>Nesting options</summary>
          {nestingPanel}
        </details>
      )}
      <div className="job-sheets">
        <JobPanel
          colors={colors}
          sheetsOnly
          renderPreview={
            renderSheetPreview && ((sheet) => renderSheetPreview(sheet, counts))
          }
          onSelectSheet={onSelectSheet}
          job={job}
          view={{ kind: "sheet", id: activeSheetId ?? job.sheets[0].id }}
          onChange={onChange}
          presets={materials}
          onOpen={onOpen}
          onNewPart={onNewPart}
          onUpload={onUpload}
          onNest={onNest}
          onError={(message) => window.alert(message)}
        />
      </div>
    </main>
  );
}
