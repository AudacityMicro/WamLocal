import { Check, Plus, Trash2 } from "lucide-react";
import type { JobMaterial } from "../core/job";
import type { Contour } from "../core/model";
import type { ContourTabs } from "../core/part-cut-handles";
import { LengthInput, useDisplayUnits } from "./display-units";
import { NumericInput } from "./NumericInput";
import { SettingsScope } from "./SettingDefaults";

export function PartTabEditor({
  contour,
  contourIndex,
  tabs,
  tabIndex,
  placing,
  material,
  defaultWidth,
  hasClosedContour,
  onSelect,
  onChange,
  onTogglePlace,
  onDelete,
}: {
  contour?: Contour;
  contourIndex: number;
  tabs: ContourTabs;
  tabIndex: number | null;
  placing: boolean;
  material?: JobMaterial;
  defaultWidth: number;
  hasClosedContour: boolean;
  onSelect: (index: number | null) => void;
  onChange: (change: Partial<Contour>) => void;
  onTogglePlace: () => void;
  onDelete: (index: number) => void;
}) {
  const u = useDisplayUnits();
  const selected = tabIndex === null ? undefined : tabs[tabIndex];
  const role = contour?.hole ? "holes" : "outer";
  const mode = contour?.tabMode ?? "auto";
  function setMode(value: NonNullable<Contour["tabMode"]>) {
    onSelect(null);
    // A previously customized layout can be restored after trying Automatic or No tabs.
    onChange(
      value === "manual"
        ? { tabMode: value, tabs: contour?.tabs ?? tabs }
        : { tabMode: value },
    );
  }
  function changeTab(change: Partial<ContourTabs[number]>) {
    onChange({
      tabMode: "manual",
      tabs: tabs.map((tab, i) =>
        i === tabIndex ? { ...tab, ...change } : tab,
      ),
    });
  }
  return (
    <section className="part-tab-editor" aria-label="Part tabs">
      <div className="tab-editor-heading">
        <h3>Tabs</h3>
        {hasClosedContour && (
          <button type="button" aria-pressed={placing} onClick={onTogglePlace}>
            {placing ? <Check size={14} /> : <Plus size={14} />}
            {placing ? "Done placing" : "Add tab"}
          </button>
        )}
      </div>
      {placing && (
        <p className="tab-place-hint" role="status">
          Click a closed edge for each new tab. Press Esc to finish.
        </p>
      )}
      {contour?.closed ? (
        <>
          <p className="tab-contour-name">
            Contour {contourIndex + 1} ·{" "}
            {contour.hole ? "Hole" : "Outer perimeter"} · {tabs.length}{" "}
            {tabs.length === 1 ? "tab" : "tabs"}
          </p>
          <SettingsScope
            title={`${material?.name ?? "Material"} · contour defaults`}
            material={material}
            prefix={`contour.${role}.`}
            values={{ tabMode: mode }}
            fallbacks={{ tabMode: "auto" }}
            onRevert={(_, value) => setMode(value)}
          >
            <label className="field">
              <span>Tab placement</span>
              <select
                data-default-key="tabMode"
                value={mode}
                onChange={(e) => setMode(e.target.value as typeof mode)}
              >
                <option value="auto">Automatic</option>
                <option value="manual">Manual</option>
                <option value="none">No tabs</option>
              </select>
            </label>
          </SettingsScope>
          {tabs.length > 0 && (
            <div
              className="tab-choices"
              role="group"
              aria-label="Tabs on selected contour"
            >
              {tabs.map((tab, i) => (
                <div className="tab-choice" key={i}>
                  <button
                    type="button"
                    aria-label={`Tab ${i + 1}`}
                    aria-pressed={i === tabIndex}
                    title={`Tab ${i + 1} · ${u.length(tab.width)} wide`}
                    onClick={() => onSelect(i)}
                  >
                    <span>Tab {i + 1}</span>
                    <span>{u.length(tab.width)}</span>
                    <span>{Number((tab.position * 100).toFixed(2))}%</span>
                  </button>
                  <button
                    aria-label={`Remove tab ${i + 1}`}
                    title={`Delete tab ${i + 1}`}
                    onClick={() => onDelete(i)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {selected && tabIndex !== null ? (
            <div
              className="selected-tab-editor"
              key={`${contourIndex}-${tabIndex}`}
            >
              <div className="tab-editor-heading">
                <strong>Tab {tabIndex + 1}</strong>
                <button
                  type="button"
                  onClick={() => onDelete(tabIndex)}
                  aria-label={`Delete tab ${tabIndex + 1}`}
                >
                  <Trash2 size={13} /> Delete tab
                </button>
              </div>
              <div className="field-grid">
                <SettingsScope
                  title={`${material?.name ?? "Material"} · tab defaults`}
                  material={material}
                  prefix={`tabs.${role}.`}
                  values={{ width: selected.width }}
                  fallbacks={{ width: defaultWidth }}
                  onRevert={(_, width) => changeTab({ width })}
                >
                  <label className="field">
                    <span>Width · {u.unit}</span>
                    <LengthInput
                      data-default-key="width"
                      aria-label={`Tab ${tabIndex + 1} width`}
                      min={0.01}
                      max={20}
                      value={selected.width}
                      onChange={(width) => changeTab({ width })}
                    />
                  </label>
                </SettingsScope>
                <label className="field">
                  <span>Along contour · %</span>
                  <NumericInput
                    aria-label={`Tab ${tabIndex + 1} location`}
                    unit="%"
                    min={0}
                    max={100}
                    value={Number((selected.position * 100).toFixed(3))}
                    onChange={(percent) =>
                      changeTab({ position: percent / 100 })
                    }
                  />
                </label>
              </div>
            </div>
          ) : tabs.length > 0 ? (
            <p className="micro">
              Select a yellow handle or a tab above to edit it.
            </p>
          ) : null}
          {mode === "auto" && (
            <p className="micro">
              Editing a tab switches this contour to manual placement.
            </p>
          )}
        </>
      ) : (
        <p className="micro">
          {hasClosedContour
            ? "Select a closed contour or a yellow tab handle in the preview."
            : "Tabs are available on closed contours."}
        </p>
      )}
    </section>
  );
}
