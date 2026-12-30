import { NumericInput } from "./NumericInput";
import { boxSelectParts } from "../core/box-selection";
import { GcodeSimulator } from "./GcodeSimulator";
import { glassKey, glassMismatch } from "../core/glass-nesting";
import {
  useMemo,
  useState,
  useRef,
  useEffect,
  useId,
  type PointerEvent,
} from "react";
import {
  ZoomIn,
  ZoomOut,
  Maximize,
  ScanLine,
  Copy,
  Trash2,
  Pencil,
  Magnet,
  Plus,
} from "lucide-react";
import {
  previewSheetProject,
  cutGeometryKey,
  BED,
  materialsCompatible,
  type Job,
  type Sheet,
} from "../core/job";
import { transformed, partBounds } from "../core/geometry";
import { useSheetPaths } from "./use-sheet-paths";
import type { CutPicks, Part, Point } from "../core/model";
import {
  isSheetLayoutLegal,
  type PlacementChange,
} from "../core/sheet-placement";
import { partCenter, rotatePartFromPointer } from "../core/part-transform";
import { workOriginPoint } from "../core/work-origin";
import { LengthInput, useDisplayUnits } from "./display-units";
import { PartControls } from "./PartControls";
import { snapPartAlignment } from "../core/alignment-snap";

const localPartPaths = new WeakMap<Part["contours"], string>();
function partPath(contours: Part["contours"], closedOnly = false) {
  if (closedOnly && contours.some(c => !c.closed)) return partPath(contours.filter(c => c.closed));
  const cached = localPartPaths.get(contours);
  if (cached !== undefined) return cached;
  const path = contours
    .map(
      (c) =>
        `M${c.points.map(({ x, y }) => `${x},${y}`).join(" L")}${c.closed ? " Z" : ""}`,
    )
    .join(" ");
  localPartPaths.set(contours, path);
  return path;
}

export function SheetPreview({
  job,
  stainedGlass = false,
  sheet,
  counts,
  selectedId,
  selectedIds,
  onSelectMany,
  onTransformMany,
  controlsId,
  showLabels,
  onSelect,
  onControls,
  onTransform,
  onDuplicate,
  onDelete,
  onDeleteMany,
  onAdd,
  onEnforceSpacing,
  onSnapAlignment,
  onEdit,
  onNest,
  onPost,
  showPaths,
  onShowPaths,
  onCutPicks,
  disabled = false,
}: {
  showPaths: boolean;
  onShowPaths: (value: boolean) => void;
  onCutPicks: (picks: CutPicks) => void;
  job: Job;
  stainedGlass?: boolean;
  sheet: Sheet;
  counts: ReadonlyMap<string, number>;
  selectedId: string | null;
  selectedIds: string[];
  onSelectMany: (sheetId: string, ids: string[]) => void;
  onTransformMany: (
    sheetId: string,
    changes: { id: string; change: PlacementChange }[],
  ) => void;
  controlsId: string | null;
  showLabels: boolean;
  onSelect: (sheetId: string, partId: string | null) => void;
  onControls: (id: string | null) => void;
  onTransform: (sheetId: string, id: string, change: PlacementChange) => void;
  onDuplicate: (sheetId: string, id: string) => void;
  onDelete: (sheetId: string, id: string) => void;
  onDeleteMany: (sheetId: string, ids: string[]) => void;
  onAdd: (sheetId: string, partId: string) => void;
  onEnforceSpacing: (sheetId: string, enforce: boolean) => void;
  onSnapAlignment: (sheetId: string, enabled: boolean) => void;
  onEdit: (id: string, panel?: "cuts") => void;
  onNest: (id: string) => void;
  onPost: (id?: string) => void;
  disabled?: boolean;
}) {
  const u = useDisplayUnits(),
    svg = useRef<SVGSVGElement>(null),
    patternId = useId().replace(/:/g, "");
  const [simulating, setSimulating] = useState(false);
  const [showOrder, setShowOrder] = useState(false);
  const [pickingOrder, setPickingOrder] = useState(false);
  const [addPartId, setAddPartId] = useState("");
  const [alignmentGuides, setAlignmentGuides] = useState<Partial<Point>>({});
  const availableParts = useMemo(() => {
    const materials = new Map(job.materials.map((m) => [m.id, m]));
    const stock = materials.get(sheet.materialId);
    const compatible = new Set(
      job.materials
        .filter((m) => materialsCompatible(m, stock))
        .map((m) => m.id),
    );
    return job.parts.filter(
      (p) => p.contours.length && compatible.has(p.materialId) &&
        (!stainedGlass || glassKey(p) === glassKey(sheet)),
    );
  }, [job.parts, job.materials, sheet.materialId, sheet.glassColor, stainedGlass]);
  const partOptions = useMemo(
    () =>
      availableParts.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name} · {Math.max(0, p.quantity - (counts.get(p.id) ?? 0))}{" "}
          unplaced
        </option>
      )),
    [availableParts, counts],
  );
  const chosenPartId = availableParts.some((p) => p.id === addPartId)
    ? addPartId
    : (availableParts[0]?.id ?? "");
  const [snap, setSnap] = useState(true),
    [zoom, setZoom] = useState(1),
    [fit, setFit] = useState<"stock" | "bed">("stock"),
    [pan, setPan] = useState({ x: 0, y: 0 }),
    [size, setSize] = useState({ width: 600, height: 400 });
  const [draft, setDraft] = useState<{
      parts: Part[];
      changes: { id: string; change: PlacementChange }[];
    } | null>(null),
    draftRef = useRef<typeof draft>(null);
  const drag = useRef<{
    kind: "move" | "rotate" | "pan" | "box";
    members?: Part[];
    lastSample?: { change: PlacementChange; guides: Partial<Point> };
    source: typeof project;
    initialSelection?: string[];
    part?: Part;
    start: Point;
    client: Point;
    pan: Point;
  } | null>(null);
  const [box, setBox] = useState<{ start: Point; end: Point } | null>(null);
  const boxRef = useRef<typeof box>(null);
  const selectedSet = new Set(selectedIds);
  const stockColor = stainedGlass ? sheet.glassColor : undefined;
  const project = useMemo(() => previewSheetProject(job, sheet.id), [job, sheet.id]);
  const warning = useMemo(() => {
    const mismatch = stainedGlass && glassMismatch(job, sheet);
    if (mismatch) return mismatch;
    if (job.independentSheetSizes && project.parts.some(p => {
      const b = partBounds(p);
      return b.x < 0 || b.y < 0 || b.x + b.width > sheet.stock.width + 1e-6 ||
        b.y + b.height > sheet.stock.height + 1e-6;
    })) return "Parts extend beyond this sheet. Resize the sheet or nest again.";
  }, [job, sheet, stainedGlass, project]);
  const picking = pickingOrder && job.cutOrder === "pick-order" && !disabled;
  const picks = project.cutPicks ?? [];
  const needPaths = showPaths || showOrder || picking;
  const paths = useSheetPaths(project, needPaths);
  const pickable = useMemo(
    () =>
      new Set(
        picking
          ? paths?.operations.map((op) => `${op.partId}:${op.contourIndex}`)
          : [],
      ),
    [picking, paths],
  );
  const pickContour = (part: Part, contourIndex: number) => {
    if (
      picks.some(
        (pick) =>
          pick.placementId === part.id && pick.contourIndex === contourIndex,
      )
    )
      return;
    const contour = job.parts.find((p) => p.id === part.definitionId)?.contours[
      contourIndex
    ];
    if (contour && picks.length < 20000)
      onCutPicks([
        ...picks,
        {
          placementId: part.id,
          contourIndex,
          geometryKey: cutGeometryKey(contour),
        },
      ]);
  };
  const parts = draft?.parts ?? project.parts;
  const labels = useMemo(
    () =>
      showLabels ? new Map(parts.map((p) => [p.id, partBounds(p)])) : null,
    [parts, showLabels],
  );
  const selected = parts.find((p) => p.id === selectedId),
    origin = sheet.wcs,
    workOrigin = useMemo(() => workOriginPoint(sheet, project.parts), [sheet, project.parts]),
    machine = job.machineSettings ?? BED;
  const base =
    fit === "bed"
      ? {
          x: -12,
          y: -12,
          width: machine.width + 24,
          height: machine.height + 24,
        }
      : {
          x: origin.x - 12,
          y: origin.y - 12,
          width: sheet.stock.width + 24,
          height: sheet.stock.height + 24,
        };
  const view = {
      x: base.x + pan.x,
      y: base.y + pan.y,
      width: base.width / zoom,
      height: base.height / zoom,
    },
    pixelsPerMm = Math.min(size.width / view.width, size.height / view.height);
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setSize({ width: r.width, height: r.height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
        setZoom((z) =>
          Math.max(0.25, Math.min(10, z * (e.deltaY < 0 ? 1.1 : 1 / 1.1))),
        );
      }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  const point = (e: { clientX: number; clientY: number }) => {
    const m = svg.current?.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x - origin.x, y: p.y - origin.y };
  };
  const begin = (
    e: PointerEvent,
    kind: "move" | "rotate" | "pan" | "box",
    part?: Part,
  ) => {
    e.preventDefault();
    if (disabled && (kind === "move" || kind === "rotate")) return;
    e.stopPropagation();
    drag.current = {
      kind,
      source: project,
      part,
      members:
        kind === "move"
          ? project.parts.filter(
              (p) =>
                p.id === part?.id ||
                (selectedSet.has(part?.id ?? "") && selectedSet.has(p.id)),
            )
          : undefined,
      initialSelection: e.ctrlKey || e.metaKey ? selectedIds : [],
      start: point(e),
      client: { x: e.clientX, y: e.clientY },
      pan,
    };
    // Keep the original hit target so double-clicks still reach the part.
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const end = (e: PointerEvent) => {
    const change = draftRef.current;
    const d = drag.current;
    if (d?.kind === "box") {
      const end = point(e);
      const hits =
        Math.hypot(e.clientX - d.client.x, e.clientY - d.client.y) > 3
          ? boxSelectParts(project.parts, d.start, end)
          : [];
      onSelectMany(sheet.id, [
        ...new Set([...(d.initialSelection ?? []), ...hits]),
      ]);
    } else if (change && d?.source === project) {
      onTransformMany(sheet.id, change.changes);
    }
    setBox(null);
    setAlignmentGuides({});
    boxRef.current = null;
    drag.current = null;
    draftRef.current = null;
    setDraft(null);
    const target = e.target as Element;
    if (target.hasPointerCapture?.(e.pointerId))
      target.releasePointerCapture(e.pointerId);
  };
  const fitView = (mode: "stock" | "bed") => {
    setFit(mode);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };
  return (
    <div className="sheet-preview" data-sheet-preview={sheet.id}>
      {warning && <div role="alert" className="sheet-warning">{warning}</div>}
      {simulating && (
        <GcodeSimulator
          job={job}
          sheet={sheet}
          stockColor={stockColor}
          glassPreview={stainedGlass && project.parts.map(p => p.glassColor && (
            <path key={p.id} d={partPath(p.contours, true)}
              transform={`translate(${p.x} ${p.y}) rotate(${p.rotation}) scale(${p.scale})`}
              fill={p.glassColor} fillRule="evenodd" />
          ))}
          onClose={() => setSimulating(false)}
        />
      )}
      <div className="sheet-placement-controls sheet-manual-controls">
        <label>
          Add part
          <select
            aria-label={`Part to add ${sheet.name}`}
            value={chosenPartId}
            disabled={disabled || !availableParts.length}
            onChange={(e) => setAddPartId(e.target.value)}
          >
            {!availableParts.length && (
              <option value="">No compatible parts</option>
            )}
            {partOptions}
          </select>
        </label>
        <button
          title="Place an unplaced copy; increase quantity if all copies are already placed"
          aria-label={`Add part to ${sheet.name}`}
          disabled={disabled || !chosenPartId}
          onClick={() => onAdd(sheet.id, chosenPartId)}
        >
          <Plus size={15} /> Add part
        </button>
        <button
          aria-label={`Remove selected parts ${sheet.name}`}
          disabled={disabled || !selectedIds.length}
          onClick={() => onDeleteMany(sheet.id, selectedIds)}
        >
          <Trash2 size={15} /> Remove selected
        </button>
        <label className="check">
          <input
            type="checkbox"
            aria-label={`Enforce nesting spacing ${sheet.name}`}
            checked={sheet.enforceSpacing !== false}
            disabled={disabled}
            onChange={(e) => onEnforceSpacing(sheet.id, e.target.checked)}
          />
          Enforce nesting spacing
        </label>
        <label
          className="check"
          title="Align edges and centers while dragging. Hold Shift to bypass snapping."
        >
          <input
            type="checkbox"
            aria-label={`Snap to parts ${sheet.name}`}
            checked={sheet.snapAlignment !== false}
            disabled={disabled}
            onChange={(e) => onSnapAlignment(sheet.id, e.target.checked)}
          />
          Snap to parts
        </label>
      </div>
      <div className="sheet-preview-toolbar">
        <button
          onClick={() => onPost(sheet.id)}
          disabled={disabled || !project.parts.length}
          aria-label={`Post sheet ${sheet.name}`}
        >
          Post sheet
        </button>
        <button
          onClick={() => onPost()}
          disabled={disabled || !job.sheets.some((s) => s.placements.length)}
          aria-label={`Post all sheets from ${sheet.name}`}
        >
          Post all
        </button>
        <button
          aria-label={`Simulate ${sheet.name}`}
          disabled={disabled || !project.parts.length}
          onClick={() => setSimulating(true)}
        >
          Simulate
        </button>
        <label className="check">
          <input
            type="checkbox"
            aria-label={`Show toolpaths ${sheet.name}`}
            checked={showPaths}
            onChange={(e) => onShowPaths(e.target.checked)}
          />
          Show toolpaths
        </label>
        <label className="check">
          <input
            type="checkbox"
            aria-label={`Show cut order ${sheet.name}`}
            checked={showOrder || picking}
            disabled={picking}
            onChange={(e) => setShowOrder(e.target.checked)}
          />
          Show cut order
        </label>
        {job.cutOrder === "pick-order" && (
          <button
            disabled={disabled || !project.parts.length}
            aria-pressed={picking}
            onClick={() => {
              setPickingOrder(!picking);
              setShowOrder(true);
              onControls(null);
            }}
          >
            {picking ? "Done picking" : "Pick cuts"}
          </button>
        )}
        {picking && (
          <>
            <button
              disabled={!picks.length}
              onClick={() => onCutPicks(picks.slice(0, -1))}
            >
              Undo last pick
            </button>
            <button disabled={!picks.length} onClick={() => onCutPicks([])}>
              Clear picks
            </button>
          </>
        )}
        <button
          onClick={() => onNest(sheet.id)}
          disabled={disabled || !project.parts.length}
        >
          Nest sheet
        </button>
        <span />
        <button
          aria-label={`Zoom out ${sheet.name}`}
          title="Zoom out"
          onClick={() => setZoom((z) => Math.max(0.25, z / 1.25))}
        >
          <ZoomOut size={15} />
        </button>
        <button
          aria-label={`Zoom in ${sheet.name}`}
          title="Zoom in"
          onClick={() => setZoom((z) => Math.min(10, z * 1.25))}
        >
          <ZoomIn size={15} />
        </button>
        <button
          aria-label={`Fit sheet ${sheet.name}`}
          title="Fit sheet"
          onClick={() => fitView("stock")}
        >
          <ScanLine size={15} />
        </button>
        <button
          aria-label={`Fit bed ${sheet.name}`}
          title="Fit bed"
          onClick={() => fitView("bed")}
        >
          <Maximize size={15} />
        </button>
        <button
          aria-label={`Snap placement ${sheet.name}`}
          title={`Snap to ${u.length(1)} grid`}
          aria-pressed={snap}
          onClick={() => setSnap((v) => !v)}
        >
          <Magnet size={15} />
        </button>
      </div>
      {needPaths && !paths && <div role="status" className="preview-loading">Updating toolpaths…</div>}
      <div className="sheet-preview-canvas">
        <svg
          ref={svg}
          className="sheet-preview-svg"
          aria-label={`${sheet.name} layout preview`}
          tabIndex={0}
          onKeyDown={(e) => {
            if (picking) {
              if (e.key === "Escape") setPickingOrder(false);
              e.stopPropagation();
              return;
            }
            if (
              (e.key === "Delete" || e.key === "Backspace") &&
              !disabled &&
              selectedIds.length
            ) {
              e.preventDefault();
              e.stopPropagation();
              onDeleteMany(sheet.id, selectedIds);
            } else if (
              (e.ctrlKey || e.metaKey) &&
              e.key.toLowerCase() === "a"
            ) {
              e.preventDefault();
              e.stopPropagation();
              onSelectMany(
                sheet.id,
                project.parts.map((p) => p.id),
              );
              onControls(null);
            } else if (e.key === "Escape") {
              onSelectMany(sheet.id, []);
              onControls(null);
            }
          }}
          viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
          onPointerDown={(e) => {
            if (e.altKey || e.button === 1) begin(e, "pan");
            else if (!picking && e.button === 0) {
              svg.current?.focus();
              onControls(null);
              begin(e, "box");
              boxRef.current = { start: point(e), end: point(e) };
              setBox(boxRef.current);
            }
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            if (d.kind === "pan") {
              setPan({
                x: d.pan.x - (e.clientX - d.client.x) / pixelsPerMm,
                y: d.pan.y - (e.clientY - d.client.y) / pixelsPerMm,
              });
              return;
            }
            if (d.kind === "box") {
              boxRef.current = { start: d.start, end: point(e) };
              setBox(boxRef.current);
              return;
            }
            if (!d.part || d.source !== project) return;
            const at = point(e);
            let change: PlacementChange;
            let guides: Partial<Point> = {};
            if (d.kind === "rotate") {
              const p = rotatePartFromPointer(
                d.part,
                partCenter(d.part),
                d.start,
                at,
                e.shiftKey,
              );
              change = { x: p.x, y: p.y, rotation: p.rotation };
            } else {
              const round = (n: number) =>
                snap && !e.shiftKey ? Math.round(n) : n;
              change = {
                x: round(d.part.x + at.x - d.start.x),
                y: round(d.part.y + at.y - d.start.y),
              };
              if (sheet.snapAlignment !== false && !e.shiftKey) {
                const members = d.members ?? [d.part];
                const ids = new Set(members.map((p) => p.id));
                const snapped = snapPartAlignment(
                  members,
                  project.parts.filter((p) => !ids.has(p.id)),
                  { x: change.x! - d.part.x, y: change.y! - d.part.y },
                  Math.min(20, 6 / pixelsPerMm),
                );
                change = {
                  x: d.part.x + snapped.delta.x,
                  y: d.part.y + snapped.delta.y,
                };
                guides = snapped.guides;
              }
            }
            if (
              d.lastSample &&
              d.lastSample.change.x === change.x &&
              d.lastSample.change.y === change.y &&
              d.lastSample.change.rotation === change.rotation &&
              d.lastSample.guides.x === guides.x &&
              d.lastSample.guides.y === guides.y
            )
              return;
            d.lastSample = { change, guides };
            const dx = change.x! - d.part.x,
              dy = change.y! - d.part.y;
            const changes =
              d.kind === "move"
                ? (d.members ?? [d.part]).map((p) => ({
                    id: p.id,
                    change: { x: p.x + dx, y: p.y + dy },
                  }))
                : [{ id: d.part.id, change }];
            const byId = new Map(changes.map(({ id, change }) => [id, change]));
            const proposed = project.parts.map((p) =>
              byId.has(p.id) ? { ...p, ...byId.get(p.id) } : p,
            );
            if (
              sheet.enforceSpacing !== false &&
              !isSheetLayoutLegal({ ...project, parts: proposed })
            )
              return;
            setAlignmentGuides(guides);
            // Returning to the starting pose leaves the job and undo history alone.
            draftRef.current =
              dx ||
              dy ||
              (change.rotation !== undefined &&
                change.rotation !== d.part.rotation)
                ? { parts: proposed, changes }
                : null;
            setDraft(draftRef.current);
          }}
          onPointerUp={end}
          onPointerCancel={() => {
            setAlignmentGuides({});
            setBox(null);
            boxRef.current = null;
            drag.current = null;
            draftRef.current = null;
            setDraft(null);
          }}
        >
          <defs>
            <pattern
              id={patternId}
              width="10"
              height="10"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M10 0H0V10"
                fill="none"
                stroke="#90acb0"
                strokeOpacity=".12"
                strokeWidth=".2"
              />
            </pattern>
          </defs>
          <rect
            data-layer="machine-bed"
            x={0}
            y={0}
            width={machine.width}
            height={machine.height}
            fill="#172328"
            stroke="#53656b"
            strokeWidth=".6"
          />
          <rect
            data-layer="cutting-area"
            x={0}
            y={0}
            width={machine.width}
            height={machine.height}
            fill="none"
            stroke="#e9a66d"
            strokeDasharray="3 2"
            strokeWidth=".5"
          />
          {sheet.stock.outline ? (
            <polygon
              data-layer="stock"
              points={sheet.stock.outline
                .map((p) => `${p.x + origin.x},${p.y + origin.y}`)
                .join(" ")}
              fill={stockColor ?? "#384b43"}
              stroke="#a9b6ae"
              strokeWidth=".5"
            />
          ) : (
            <rect
              data-layer="stock"
              x={origin.x}
              y={origin.y}
              width={sheet.stock.width}
              height={sheet.stock.height}
              fill={stockColor ?? "#384b43"}
              stroke="#a9b6ae"
              strokeWidth=".5"
            />
          )}
          <rect
            x={0}
            y={0}
            width={machine.width}
            height={machine.height}
            fill={`url(#${patternId})`}
            pointerEvents="none"
          />
          <rect
            data-layer="sheet-layout"
            x={origin.x + sheet.stock.margin}
            y={origin.y + sheet.stock.margin}
            width={Math.max(0, sheet.stock.width - 2 * sheet.stock.margin)}
            height={Math.max(0, sheet.stock.height - 2 * sheet.stock.margin)}
            fill={stockColor ? "none" : "#1a485025"}
            stroke="#b5bd8b"
            strokeWidth=".4"
            strokeDasharray="2 2"
            pointerEvents="none"
          />
          <g transform={`translate(${origin.x} ${origin.y})`}>
            {alignmentGuides.x !== undefined && (
              <line
                data-alignment-guide="x"
                x1={alignmentGuides.x}
                x2={alignmentGuides.x}
                y1={0}
                y2={sheet.stock.height}
                stroke="#77cde5"
                strokeWidth={1 / pixelsPerMm}
                strokeDasharray={`${4 / pixelsPerMm} ${3 / pixelsPerMm}`}
                pointerEvents="none"
              />
            )}
            {alignmentGuides.y !== undefined && (
              <line
                data-alignment-guide="y"
                y1={alignmentGuides.y}
                y2={alignmentGuides.y}
                x1={0}
                x2={sheet.stock.width}
                stroke="#77cde5"
                strokeWidth={1 / pixelsPerMm}
                strokeDasharray={`${4 / pixelsPerMm} ${3 / pixelsPerMm}`}
                pointerEvents="none"
              />
            )}
            {(sheet.stock.exclusions ?? []).map((p, i) => (
              <polygon
                key={i}
                points={p.map((v) => `${v.x},${v.y}`).join(" ")}
                fill="#172328"
                stroke="#c67e66"
                strokeDasharray="2 1"
                strokeWidth=".5"
              />
            ))}
            {parts.map((p) => (
              <g
                key={p.id}
                data-placement-id={p.id}
                onPointerDown={(e) => {
                  if (e.altKey || e.button === 1) {
                    begin(e, "pan");
                    return;
                  }
                  if (e.button !== 0) return;
                  if (picking) return;
                  svg.current?.focus();
                  if (e.ctrlKey || e.metaKey) {
                    e.preventDefault();
                    e.stopPropagation();
                    onSelectMany(
                      sheet.id,
                      selectedSet.has(p.id)
                        ? selectedIds.filter((id) => id !== p.id)
                        : [...selectedIds, p.id],
                    );
                    onControls(null);
                    return;
                  }
                  if (!selectedSet.has(p.id)) onSelectMany(sheet.id, [p.id]);
                  if (controlsId !== p.id) onControls(null);
                  begin(e, "move", p);
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (picking) return;
                  onSelect(sheet.id, p.id);
                  onControls(p.id);
                }}
              >
                <path
                  d={partPath(p.contours, !!(stainedGlass && p.glassColor))}
                  transform={`translate(${p.x} ${p.y}) rotate(${p.rotation}) scale(${p.scale})`}
                  fill={stainedGlass && p.glassColor ? p.glassColor : selectedSet.has(p.id) ? "#e7a66c25" : "#a0bfba14"}
                  fillRule="evenodd"
                  stroke={selectedSet.has(p.id) ? "#f5b174" : "#aec7c8"}
                  strokeWidth={selectedSet.has(p.id) ? 1.5 : 1}
                  vectorEffect="non-scaling-stroke"
                />
                {stainedGlass && p.glassColor && p.contours.some(c => !c.closed) && (
                  <path d={partPath(p.contours.filter(c => !c.closed))}
                    transform={`translate(${p.x} ${p.y}) rotate(${p.rotation}) scale(${p.scale})`}
                    fill="none" stroke={selectedSet.has(p.id) ? "#f5b174" : p.glassColor}
                    strokeWidth={2} vectorEffect="non-scaling-stroke" />
                )}
                {labels && (
                  <text
                    className="part-label"
                    x={labels.get(p.id)!.x}
                    y={labels.get(p.id)!.y - 2}
                    pointerEvents="none"
                  >
                    {p.name}
                  </text>
                )}
              </g>
            ))}
            {picking && paths && (
              <g data-layer="cut-picks">
                {project.parts.flatMap((part) =>
                  transformed(part).map((contour, index) => {
                    const key = `${part.id}:${index}`;
                    if (!pickable.has(key)) return null;
                    const picked = picks.some(
                      (pick) =>
                        pick.placementId === part.id &&
                        pick.contourIndex === index,
                    );
                    return (
                      <path
                        key={key}
                        aria-label={`Pick ${part.name} contour ${index + 1}`}
                        aria-pressed={picked}
                        role="button"
                        tabIndex={0}
                        className="cut-pick-target"
                        d={`M${contour.points.map((p) => `${p.x},${p.y}`).join(" L")}${contour.closed ? " Z" : ""}`}
                        vectorEffect="non-scaling-stroke"
                        onPointerDown={(e) => {
                          if (e.altKey || e.button !== 0) return;
                          e.preventDefault();
                          e.stopPropagation();
                          svg.current?.focus();
                          pickContour(part, index);
                        }}
                        onKeyDown={(e) => {
                          if (e.key !== "Enter" && e.key !== " ") return;
                          e.preventDefault();
                          pickContour(part, index);
                        }}
                      />
                    );
                  }),
                )}
              </g>
            )}
            {showPaths && !draft && paths && (
              <g data-layer="toolpaths" pointerEvents="none">
                {paths.runs.map(({ kind, d }, i) => (
                  <path
                    key={i}
                    d={d}
                    fill="none"
                    stroke={
                      kind === "rapid"
                        ? "#83a7b1"
                        : kind === "tab"
                          ? "#eac76e"
                          : "#89d6ac"
                    }
                    strokeWidth={kind === "rapid" ? 0.5 : 1.5}
                    strokeDasharray={kind === "rapid" ? "3 2" : undefined}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                {paths.pierces.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.point.x}
                    cy={p.point.y}
                    r={Math.max(0.25, p.radius)}
                    fill={p.warning ? "#e58d6b66" : "#85d5ab44"}
                    stroke={p.warning ? "#ec996d" : "#a1dfc1"}
                    strokeWidth=".4"
                  />
                ))}
              </g>
            )}
            {(showOrder || picking) && !draft && paths && (
              <g data-layer="cut-order" pointerEvents="none">
                {paths.operations.map((op, index) => (
                  <text
                    key={index}
                    x={op.start.x + 4 / pixelsPerMm}
                    y={op.start.y - 4 / pixelsPerMm}
                    fontSize={11 / pixelsPerMm}
                    fontWeight={700}
                    fill="#fff0d8"
                    stroke="#131b20"
                    strokeWidth={3 / pixelsPerMm}
                    paintOrder="stroke"
                  >
                    {index + 1}
                  </text>
                ))}
              </g>
            )}
            <path
              data-layer="work-origin"
              transform={`translate(${workOrigin.x} ${workOrigin.y})`}
              d="M-3 0H3M0-3V3"
              stroke="#efad76"
              strokeWidth=".6"
              pointerEvents="none"
            />
            {box && (
              <rect
                data-layer="selection-box"
                data-selection-mode={
                  box.end.x >= box.start.x ? "window" : "crossing"
                }
                x={Math.min(box.start.x, box.end.x)}
                y={Math.min(box.start.y, box.end.y)}
                width={Math.abs(box.end.x - box.start.x)}
                height={Math.abs(box.end.y - box.start.y)}
                fill={box.end.x >= box.start.x ? "#f39a382e" : "#52c4872e"}
                stroke={box.end.x >= box.start.x ? "#f5a34c" : "#64d69b"}
                strokeDasharray={box.end.x >= box.start.x ? undefined : "5 3"}
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
                pointerEvents="none"
              />
            )}
            {selectedIds.length === 1 &&
              selected &&
              controlsId === selected.id && (
                <PartControls
                  part={selected}
                  pixelsPerMm={pixelsPerMm}
                  view={{ ...view, x: view.x - origin.x, y: view.y - origin.y }}
                  onRotate={(e) => begin(e, "rotate", selected)}
                  onDuplicate={() => onDuplicate(sheet.id, selected.id)}
                  onDelete={() => onDelete(sheet.id, selected.id)}
                />
              )}
          </g>
        </svg>
      </div>
      <div className="sheet-preview-help">
        {picking
          ? `${picks.length} picked. Select contours in cut order. Unpicked contours follow afterward. Esc to finish.`
          : "Ctrl+click to select parts / Ctrl+A selects all / Box right: enclosed · left: touching / Alt + drag to pan"}
      </div>
      {selectedIds.length > 1 && (
        <div className="sheet-placement-controls">
          <b>{selectedIds.length} parts selected</b>
          <span>Drag to move together · Ctrl+C to copy · Delete to remove</span>
        </div>
      )}
      {selectedIds.length === 1 && selected && (
        <div className="sheet-placement-controls">
          <b>{selected.name}</b>
          <label>
            X ({u.unit})
            <LengthInput
              aria-label={`${sheet.name} selected part X`}
              value={selected.x - workOrigin.x}
              min={-10000}
              max={10000}
              onChange={(x) =>
                onTransform(sheet.id, selected.id, { x: x + workOrigin.x })
              }
            />
          </label>
          <label>
            Y ({u.unit})
            <LengthInput
              aria-label={`${sheet.name} selected part Y`}
              value={selected.y - workOrigin.y}
              min={-10000}
              max={10000}
              onChange={(y) =>
                onTransform(sheet.id, selected.id, { y: y + workOrigin.y })
              }
            />
          </label>
          <label>
            Rotation
            <NumericInput
              aria-label={`${sheet.name} selected part rotation`}
              unit="deg"

              value={Number(selected.rotation.toFixed(3))}
              onChange={(e) => {
                const rotation = e;
                if (Number.isFinite(rotation))
                  onTransform(sheet.id, selected.id, { rotation });
              }}
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={selected.locked ?? false}
              onChange={(e) =>
                onTransform(sheet.id, selected.id, { locked: e.target.checked })
              }
            />
            Lock for nesting
          </label>
          <div className="button-row">
            <button
              title="Edit source part"
              aria-label={`Edit source part ${sheet.name}`}
              onClick={() =>
                selected.definitionId && onEdit(selected.definitionId)
              }
            >
              <Pencil size={15} />
            </button>
            <button
              title="Edit tabs on every copy of this part"
              aria-label={`Edit tabs for ${selected.name} on ${sheet.name}`}
              onClick={() => selected.definitionId && onEdit(selected.definitionId, "cuts")}
            >
              Edit tabs
            </button>
            <button
              title="Duplicate placement"
              aria-label={`Duplicate placement ${sheet.name}`}
              onClick={() => onDuplicate(sheet.id, selected.id)}
            >
              <Copy size={15} />
            </button>
            <button
              title="Remove placement"
              aria-label={`Remove placement ${sheet.name}`}
              onClick={() => onDelete(sheet.id, selected.id)}
            >
              <Trash2 size={15} />
            </button>
          </div>
        </div>
      )}
      {paths && (
        <details className="sheet-preview-checks">
          <summary>
            Cut checks ({paths.issues.length}) / {u.number(paths.cutLength)}{" "}
            {u.unit} / {paths.minutes.toFixed(1)} min
          </summary>
          {paths.issues.length ? (
            paths.issues.map((s, i) => <p key={i}>{s}</p>)
          ) : (
            <p>No basic geometry warnings.</p>
          )}
        </details>
      )}
    </div>
  );
}
