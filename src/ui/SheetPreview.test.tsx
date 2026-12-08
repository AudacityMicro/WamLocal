// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SheetPreview } from "./SheetPreview";
import { newJob } from "../core/job";
import { makePart, rectangle } from "../core/model";

let host: HTMLDivElement, root: Root;
const transform = vi.fn();
const addPart = vi.fn(),
  deleteMany = vi.fn(),
  enforceSpacing = vi.fn(),
  snapAlignment = vi.fn();
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "DOMPoint",
    class {
      constructor(
        public x: number,
        public y: number,
      ) {}
      matrixTransform() {
        return this;
      }
    },
  );
  Object.defineProperty(SVGElement.prototype, "getScreenCTM", {
    configurable: true,
    value: () => ({ inverse: () => ({}) }),
  });
  Object.defineProperty(Element.prototype, "setPointerCapture", {
    configurable: true,
    value: () => {},
  });
  Object.defineProperty(Element.prototype, "hasPointerCapture", {
    configurable: true,
    value: () => false,
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  transform.mockClear();
  for (const callback of [addPart, deleteMany, enforceSpacing, snapAlignment])
    callback.mockClear();
});
afterEach(async () => {
  await act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
async function fixture(
  settings: { enforceSpacing?: boolean; snapAlignment?: boolean } = {},
) {
  const job = newJob();
  Object.assign(job.sheets[0], settings);
  job.parts = [0, 1, 2].map((i) => ({
    ...makePart("Part " + i, [rectangle(20, 20)], 0, 0),
    materialId: job.materials[0].id,
    quantity: 1,
  }));
  job.sheets[0].placements = job.parts.map((p, i) => ({
    id: "p" + i,
    partId: p.id,
    x: 10 + i * 30,
    y: 10,
    rotation: 0,
    scale: 1,
  }));
  function Harness() {
    const [ids, select] = useState<string[]>([]);
    return (
      <SheetPreview
        job={job}
        sheet={job.sheets[0]}
        counts={new Map()}
        selectedId={ids.at(-1) ?? null}
        selectedIds={ids}
        controlsId={null}
        showLabels
        showPaths={false}
        onSelectMany={(_, ids) => select(ids)}
        onSelect={(_, id) => select(id ? [id] : [])}
        onTransformMany={transform}
        onTransform={vi.fn()}
        onControls={vi.fn()}
        onShowPaths={vi.fn()}
        onCutPicks={vi.fn()}
        onDuplicate={vi.fn()}
        onDelete={vi.fn()}
        onDeleteMany={deleteMany}
        onAdd={addPart}
        onEnforceSpacing={enforceSpacing}
        onSnapAlignment={snapAlignment}
        onEdit={vi.fn()}
        onNest={vi.fn()}
        onPost={vi.fn()}
      />
    );
  }
  await act(() => root.render(<Harness />));
  return host.querySelector("svg.sheet-preview-svg")!;
}
async function pointer(
  el: Element,
  type: string,
  x: number,
  y: number,
  ctrlKey = false,
) {
  await act(() =>
    el.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        clientX: x,
        clientY: y,
        button: 0,
        pointerId: 1,
        ctrlKey,
      }),
    ),
  );
}
const selected = () =>
  [...host.querySelectorAll('[data-placement-id] path[stroke="#f5b174"]')].map(
    (e) => e.parentElement!.getAttribute("data-placement-id"),
  );
describe("sheet selection gestures", () => {
  it("exposes manual addition, deletion and independent spacing/alignment controls", async () => {
    const svg = await fixture();
    const spacing = host.querySelector<HTMLInputElement>(
      '[aria-label^="Enforce nesting spacing"]',
    )!;
    const alignment = host.querySelector<HTMLInputElement>(
      '[aria-label^="Snap to parts"]',
    )!;
    expect(spacing.checked).toBe(true);
    expect(alignment.checked).toBe(true);
    await act(() => spacing.click());
    await act(() => alignment.click());
    expect(enforceSpacing.mock.calls[0][1]).toBe(false);
    expect(snapAlignment.mock.calls[0][1]).toBe(false);
    await act(() =>
      host
        .querySelector<HTMLButtonElement>('[aria-label^="Add part to"]')!
        .click(),
    );
    expect(addPart).toHaveBeenCalledTimes(1);
    expect(
      host.querySelector<HTMLButtonElement>(
        '[aria-label^="Remove selected parts"]',
      )!.disabled,
    ).toBe(true);
    await act(() =>
      svg.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "a",
          ctrlKey: true,
          bubbles: true,
        }),
      ),
    );
    await act(() =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label^="Remove selected parts"]',
        )!
        .click(),
    );
    expect(deleteMany.mock.calls[0][1]).toEqual(["p0", "p1", "p2"]);
    await act(() =>
      svg.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Delete", bubbles: true }),
      ),
    );
    expect(deleteMany.mock.calls[1][1]).toEqual(["p0", "p1", "p2"]);
  });
  it("shows and clears alignment guides when dragging near another part", async () => {
    const svg = await fixture();
    await pointer(
      host.querySelector('[data-placement-id="p0"]')!,
      "pointerdown",
      15,
      15,
    );
    await pointer(svg, "pointermove", 44, 75);
    expect(host.querySelector('[data-alignment-guide="x"]')).not.toBeNull();
    await pointer(svg, "pointerup", 44, 75);
    expect(host.querySelector("[data-alignment-guide]")).toBeNull();
    expect(transform.mock.calls[0][1][0].change.x).toBe(40);
  });
  it("keeps the last legal preview and commits it after an invalid drag sample", async () => {
    const svg = await fixture({ snapAlignment: false });
    const part = host.querySelector('[data-placement-id="p0"]')!;
    const path = part.querySelector("path")!;
    await pointer(part, "pointerdown", 15, 15);
    await pointer(svg, "pointermove", 15, 45);
    const legal = path.getAttribute("transform");
    expect(legal).toContain("translate(10 40)");
    await pointer(svg, "pointermove", 45, 15);
    expect(path.getAttribute("transform")).toBe(legal);
    await pointer(svg, "pointermove", -15, 45);
    expect(path.getAttribute("transform")).toBe(legal);
    await pointer(svg, "pointerup", -15, 45);
    expect(transform.mock.calls[0][1]).toEqual([
      { id: "p0", change: { x: 10, y: 40 } },
    ]);
  });
  it("allows dragging through an overlap when spacing enforcement is off", async () => {
    const svg = await fixture({ enforceSpacing: false, snapAlignment: false });
    const part = host.querySelector('[data-placement-id="p0"]')!;
    await pointer(part, "pointerdown", 15, 15);
    await pointer(svg, "pointermove", 45, 15);
    expect(part.querySelector("path")?.getAttribute("transform")).toContain("translate(40 10)");
    await pointer(svg, "pointerup", 45, 15);
    expect(transform.mock.calls[0][1]).toEqual([
      { id: "p0", change: { x: 40, y: 10 } },
    ]);
  });
  it("toggles Ctrl-click and selects every part with Ctrl+A", async () => {
    const svg = await fixture(),
      parts = host.querySelectorAll("[data-placement-id]");
    await pointer(parts[0], "pointerdown", 15, 15);
    await pointer(svg, "pointerup", 15, 15);
    await pointer(parts[1], "pointerdown", 45, 15, true);
    expect(selected()).toEqual(["p0", "p1"]);
    await pointer(parts[0], "pointerdown", 15, 15, true);
    expect(selected()).toEqual(["p1"]);
    await act(() =>
      svg.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "a",
          ctrlKey: true,
          bubbles: true,
        }),
      ),
    );
    expect(selected()).toEqual(["p0", "p1", "p2"]);
  });
  it("shows orange enclosure and green crossing boxes, with additive Ctrl-box selection", async () => {
    const svg = await fixture();
    await pointer(svg, "pointerdown", 5, 5);
    await pointer(svg, "pointermove", 45, 35);
    expect(
      host
        .querySelector('[data-selection-mode="window"]')
        ?.getAttribute("fill"),
    ).toBe("#f39a382e");
    await pointer(svg, "pointerup", 45, 35);
    expect(selected()).toEqual(["p0"]);
    await pointer(svg, "pointerdown", 75, 15, true);
    await pointer(svg, "pointermove", 65, 25, true);
    expect(
      host
        .querySelector('[data-selection-mode="crossing"]')
        ?.getAttribute("fill"),
    ).toBe("#52c4872e");
    await pointer(svg, "pointerup", 65, 25, true);
    expect(selected()).toEqual(["p0", "p2"]);
    expect(host.querySelector('[data-layer="selection-box"]')).toBeNull();
  });
  it("moves a group in one commit with unchanged relative spacing and cancels cleanly", async () => {
    const svg = await fixture();
    await act(() =>
      svg.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "a",
          ctrlKey: true,
          bubbles: true,
        }),
      ),
    );
    await pointer(
      host.querySelector('[data-placement-id="p0"]')!,
      "pointerdown",
      15,
      15,
    );
    await pointer(svg, "pointermove", 25, 20);
    await pointer(svg, "pointerup", 25, 20);
    expect(transform).toHaveBeenCalledTimes(1);
    expect(transform.mock.calls[0][1]).toEqual(
      [0, 1, 2].map((i) => ({
        id: "p" + i,
        change: { x: 20 + i * 30, y: 15 },
      })),
    );
    await pointer(svg, "pointerdown", 0, 0);
    await pointer(svg, "pointermove", 100, 100);
    await pointer(svg, "pointercancel", 100, 100);
    expect(host.querySelector('[data-layer="selection-box"]')).toBeNull();
    expect(transform).toHaveBeenCalledTimes(1);
  });
});
