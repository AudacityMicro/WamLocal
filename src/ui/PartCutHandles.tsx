import { useMemo, useRef, useState, type PointerEvent } from "react";
import type { Part, Point, Project } from "../core/model";
import { transformed } from "../core/geometry";
import { contourProcess } from "../core/tab-defaults";
import { closestOnPath, pointOnPath } from "../core/path-math";
import { planForPosting } from "../core/postprocessor";
import {
  editableTabs,
  moveCutHandle,
  type CutDrag,
  type ContourTabs,
} from "../core/part-cut-handles";
import { useDisplayUnits } from "./display-units";

export function PartCutHandles({
  part,
  project,
  preview,
  placing = false,
  pixelsPerMm,
  selectedContour,
  selectedTab,
  tabsByContour,
  onSelect,
  onDeleteTab,
  onChange,
}: {
  part: Part;
  project: Project;
  preview: ReturnType<typeof planForPosting>;
  placing?: boolean;
  pixelsPerMm: number;
  selectedContour: number;
  selectedTab: number | null;
  tabsByContour: ContourTabs[];
  onSelect: (contourIndex: number, tabIndex?: number) => void;
  onDeleteTab: (contourIndex: number, tabIndex: number) => void;
  onChange: (part: Part) => void;
}) {
  const u = useDisplayUnits(),
    [draft, setDraft] = useState<Part | null>(null);
  const layer = useRef<SVGGElement>(null);
  const drag = useRef<{
    part: Part;
    handle: CutDrag;
    start: Point;
    moved: boolean;
    draft?: Part;
    target: Element;
    pointerId: number;
  } | null>(null);
  const shown = draft ?? part;
  const replannedDraft = drag.current?.handle.kind === "tab" ? null : draft;
  const planned = useMemo(() => {
    try {
      return replannedDraft
        ? planForPosting({ ...project, parts: [replannedDraft] })
        : preview;
    } catch {
      return null;
    }
  }, [replannedDraft, preview, project]);
  const contours = useMemo(() => transformed(part), [part]);
  if (!planned?.operations || !planned.contourPlans) return null;
  const size = 5 / Math.max(0.01, pixelsPerMm);
  const point = (e: PointerEvent) => {
    const svg = (e.currentTarget as SVGElement).ownerSVGElement!,
      matrix = svg.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      matrix.inverse(),
    );
    return {
      x: p.x - (project.bedOffset?.x ?? 0),
      y: p.y - (project.bedOffset?.y ?? 0),
    };
  };
  const begin = (e: PointerEvent, handle: CutDrag) => {
    if (e.button !== 0 || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    onSelect(
      handle.contourIndex,
      handle.kind === "tab" ? handle.tabIndex : undefined,
    );
    drag.current = {
      part,
      handle,
      start: { x: e.clientX, y: e.clientY },
      moved: false,
      target: e.currentTarget,
      pointerId: e.pointerId,
    };
    (e.currentTarget as SVGElement).focus();
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const finish = (e: PointerEvent, cancel = false) => {
    if (!drag.current) return;
    e.preventDefault();
    e.stopPropagation();
    const d = drag.current;
    if (!cancel && d.moved && d.draft) onChange(d.draft);
    drag.current = null;
    setDraft(null);
    if (d.target.hasPointerCapture(d.pointerId))
      d.target.releasePointerCapture(d.pointerId);
  };
  return (
    <g
      ref={layer}
      tabIndex={-1}
      data-layer="part-cut-handles"
      pointerEvents={placing ? "none" : undefined}
      onFocus={(e) => {
        const tab = (e.target as Element).getAttribute("data-tab-handle");
        if (tab) {
          const [ci, ti] = tab.split("-").map(Number);
          onSelect(ci, ti);
        } else {
          const ci =
            (e.target as Element).getAttribute("data-entry-handle") ??
            (e.target as Element).getAttribute("data-lead-handle");
          if (ci !== null) onSelect(Number(ci));
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Delete" || e.key === "Backspace") {
          e.preventDefault();
          e.stopPropagation();
          const handle = (e.target as Element).getAttribute("data-tab-handle");
          if (!handle || e.repeat) return;
          if (drag.current?.target.hasPointerCapture(drag.current.pointerId))
            drag.current.target.releasePointerCapture(drag.current.pointerId);
          drag.current = null;
          setDraft(null);
          layer.current?.focus();
          const [ci, ti] = handle.split("-").map(Number);
          onDeleteTab(ci, ti);
          return;
        }
        if (e.key === "Escape" && drag.current) {
          e.preventDefault();
          e.stopPropagation();
          const d = drag.current;
          drag.current = null;
          setDraft(null);
          if (d.target.hasPointerCapture(d.pointerId))
            d.target.releasePointerCapture(d.pointerId);
        }
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        e.stopPropagation();
        if (
          !d.moved &&
          Math.hypot(e.clientX - d.start.x, e.clientY - d.start.y) < 2
        )
          return;
        d.moved = true;
        d.draft = moveCutHandle(
          d.part,
          d.handle,
          point(e),
          project,
          contours[d.handle.contourIndex].points,
        );
        setDraft(d.draft);
      }}
      onPointerUp={(e) => finish(e)}
      onPointerCancel={(e) => finish(e, true)}
    >
      {contours.flatMap((c, ci) => {
        if (!c.closed) return [];
        const tabs =
            shown.contours[ci].tabMode === "manual"
              ? (shown.contours[ci].tabs ?? [])
              : replannedDraft
                ? editableTabs(shown, ci, planned, c.points)
                : tabsByContour[ci],
          op = planned.operations.find(
            (op) => op.partId === part.id && op.contourIndex === ci,
          );
        const fraction =
          shown.contours[ci].startPosition ??
          (op ? closestOnPath(c.points, true, op.entry).fraction : 0);
        const entry = pointOnPath(c.points, true, fraction);
        const supportsLead =
          (shown.contours[ci].cut ?? shown.cut) !== "centerline";
        const lead = supportsLead ? contourProcess(project, shown, c).lead : 0;
        const leadAt = op?.start ?? entry,
          dx = leadAt.x - entry.x,
          dy = leadAt.y - entry.y;
        const distance = Math.hypot(dx, dy),
          direction = {
            x: distance ? dx / distance : 1,
            y: distance ? dy / distance : 0,
          };
        const tabPoints = tabs.map((t) =>
          pointOnPath(c.points, true, t.position),
        );
        const crowded = tabPoints.some(
          (at) => Math.hypot(at.x - entry.x, at.y - entry.y) < 3 * size,
        );
        const entryOffset =
          drag.current?.handle.kind === "entry" &&
          drag.current.handle.contourIndex === ci
            ? (drag.current.handle.offset ?? { x: 0, y: 0 })
            : {
                x: crowded ? direction.x * 3 * size : 0,
                y: crowded ? direction.y * 3 * size : 0,
              };
        const entryHandle = {
          x: entry.x + entryOffset.x,
          y: entry.y + entryOffset.y,
        };
        const reach = Math.max(
          distance,
          (Math.hypot(entryOffset.x, entryOffset.y) > 0 ? 6 : 3) * size,
        );
        const handleAt = {
          x: entry.x + direction.x * reach,
          y: entry.y + direction.y * reach,
        };
        return [
          <g key={`contour-${ci}`}>
            {tabs.map((t, ti) => {
              const at = tabPoints[ti];
              const selected = selectedContour === ci && selectedTab === ti;
              return (
                <g key={`tab-${ti}`}>
                  {selected && (
                    <g pointerEvents="none">
                      <circle
                        cx={at.x}
                        cy={at.y}
                        r={size * 1.65}
                        fill="none"
                        stroke="#ffdf86"
                        strokeWidth={2 / pixelsPerMm}
                      />
                      <text
                        x={at.x + size * 2}
                        y={at.y - size * 1.5}
                        fontSize={size * 2.4}
                        fontWeight={600}
                        fill="#ffdf86"
                        stroke="#152025"
                        strokeWidth={size * 0.6}
                        paintOrder="stroke"
                      >
                        Tab {ti + 1}
                      </text>
                    </g>
                  )}
                  <circle
                    role="button"
                    tabIndex={0}
                    aria-label={`Drag tab ${ti + 1} contour ${ci + 1}`}
                    aria-pressed={selected}
                    data-tab-handle={`${ci}-${ti}`}
                    cx={at.x}
                    cy={at.y}
                    r={size}
                    fill="#f5ce6c"
                    stroke={selected ? "#fff" : "#18232a"}
                    strokeWidth={1 / pixelsPerMm}
                    style={{ cursor: "grab", touchAction: "none" }}
                    onPointerDown={(e) =>
                      begin(e, {
                        kind: "tab",
                        contourIndex: ci,
                        tabIndex: ti,
                        tabs,
                      })
                    }
                  >
                    <title>
                      Tab {ti + 1} · {u.length(t.width)} wide · Drag to move
                    </title>
                  </circle>
                </g>
              );
            })}
            <line
              x1={entry.x}
              y1={entry.y}
              x2={entryHandle.x}
              y2={entryHandle.y}
              stroke="#86d0df"
              strokeDasharray="2 2"
              strokeWidth={1 / pixelsPerMm}
              pointerEvents="none"
            />
            <circle
              role="button"
              tabIndex={0}
              aria-label={`Drag ${supportsLead ? "lead-in" : "cut"} entry contour ${ci + 1}`}
              data-entry-handle={ci}
              cx={entryHandle.x}
              cy={entryHandle.y}
              r={size}
              fill="#86d0df"
              stroke="#17232b"
              strokeWidth={1 / pixelsPerMm}
              style={{ cursor: "grab", touchAction: "none" }}
              onPointerDown={(e) =>
                begin(e, {
                  kind: "entry",
                  contourIndex: ci,
                  entryFraction: fraction,
                  offset: { x: point(e).x - entry.x, y: point(e).y - entry.y },
                })
              }
            >
              <title>Drag entry along profile</title>
            </circle>
            {supportsLead &&
              (lead > 0 ||
                (drag.current?.handle.kind === "lead" &&
                  drag.current.handle.contourIndex === ci)) &&
              op && (
                <g>
                  <line
                    x1={entry.x}
                    y1={entry.y}
                    x2={handleAt.x}
                    y2={handleAt.y}
                    stroke="#86d0df"
                    strokeWidth={1 / pixelsPerMm}
                    pointerEvents="none"
                  />
                  <rect
                    role="button"
                    tabIndex={0}
                    aria-label={`Drag lead-in length contour ${ci + 1}`}
                    data-lead-handle={ci}
                    x={handleAt.x - size}
                    y={handleAt.y - size}
                    width={2 * size}
                    height={2 * size}
                    fill="#b6e5ed"
                    stroke="#17232b"
                    strokeWidth={1 / pixelsPerMm}
                    style={{ cursor: "ew-resize", touchAction: "none" }}
                    onPointerDown={(e) =>
                      begin(e, {
                        kind: "lead",
                        contourIndex: ci,
                        entryFraction: fraction,
                        entryPoint: op.entry,
                        offset: {
                          x: point(e).x - op.start.x,
                          y: point(e).y - op.start.y,
                        },
                      })
                    }
                  >
                    <title>Drag lead-in length · {u.length(lead)}</title>
                  </rect>
                </g>
              )}
          </g>,
        ];
      })}
    </g>
  );
}
