import { describe, it, expect } from "vitest";
import { makePart, rectangle, newProject } from "./model";
import { transformed } from "./geometry";
import { pointOnPath } from "./path-math";
import { planForPosting } from "./postprocessor";
import { readJob, sheetProject, viewProject } from "./job";
import { editableTabs, moveCutHandle } from "./part-cut-handles";

it.each([0, 17])(
  "keeps the editor's tab locations on rotated sheet copies of a %i° definition",
  (angle) => {
    const p = newProject();
    p.parts = [
      makePart("plate", [
        rectangle(48, 27),
        {
          ...rectangle(15, 8),
          hole: true,
          points: rectangle(15, 8).points.map(({ x, y }) => ({
            x: x + 8,
            y: y + 7,
          })),
        },
      ]),
    ];
    const job = readJob(p),
      def = job.parts[0],
      sheet = job.sheets[0];
    Object.assign(def, {
      rotation: angle,
      x: 4.12345,
      y: -3.67891,
      quantity: 3,
    });
    job.tabRules = {
      width: 0.8,
      count: 1,
      automaticWidth: false,
      minHoleArea: 0,
    };
    sheet.placements = [45, 90, 213].map((rotation, i) => ({
      id: String(i),
      partId: def.id,
      x: 65 + i * 105,
      y: 90,
      scale: 1,
      rotation,
    }));
    const editor = viewProject(job, { kind: "part", id: def.id });
    const original = planForPosting(editor);
    const placed = sheetProject(job, sheet.id),
      preview = planForPosting(placed);
    for (const index of [0, 1]) {
      const reference = editableTabs(editor.parts[0], index, original);
      expect(reference).toHaveLength(1);
      for (const copy of placed.parts) {
        const tabs = editableTabs(copy, index, preview);
        expect(tabs).toHaveLength(1);
        expect(tabs[0].position).toBeCloseTo(reference[0].position, 7);
        expect(tabs[0].width).toEqual(reference[0].width);
      }
    }
  },
);
describe("editable part cut handles", () => {
  it("moves automatic tabs into manual overrides while preserving widths and other locations", () => {
    const project = newProject(),
      part = {
        ...makePart("plate", [rectangle(50, 30)], 30, 30),
        rotation: 27,
        scale: 1.5,
      };
    project.parts = [part];
    const tabs = editableTabs(part, 0, planForPosting(project));
    expect(tabs).toHaveLength(2);
    const target = pointOnPath(transformed(part)[0].points, true, 0.7);
    const moved = moveCutHandle(
      part,
      { kind: "tab", contourIndex: 0, tabIndex: 0, tabs },
      target,
      project,
    );
    expect(moved.contours[0].tabMode).toBe("manual");
    expect(moved.contours[0].tabs![0].position).toBeCloseTo(0.7, 8);
    expect(moved.contours[0].tabs![0].width).toBe(tabs[0].width);
    expect(moved.contours[0].tabs![1]).toEqual(tabs[1]);
    expect(part.contours[0].tabs).toBeUndefined();
  });
  it("moves a lead entry on the outline and changes length independently of tabs", () => {
    const project = newProject(),
      part = makePart(
        "plate",
        [{ ...rectangle(40, 30), tabMode: "none" }],
        30,
        30,
      );
    project.parts = [part];
    const contours = transformed(part),
      target = pointOnPath(contours[0].points, true, 0.5);
    const moved = moveCutHandle(
      part,
      { kind: "entry", contourIndex: 0, entryFraction: 0 },
      target,
      project,
    );
    expect(moved.contours[0].startPosition).toBeCloseTo(0.5, 9);
    expect(moved.contours[0].tabMode).toBe("none");
    project.material.leadStyle = "straight";
    const longer = moveCutHandle(
      moved,
      { kind: "lead", contourIndex: 0, entryFraction: 0.5 },
      { x: target.x + 5, y: target.y },
      project,
    );
    expect(longer.contours[0].lead).toBe(5);
    expect(
      planForPosting({ ...project, parts: [longer] }).operations.length,
    ).toBe(1);
    expect(
      editableTabs(longer, 0, planForPosting({ ...project, parts: [longer] })),
    ).toEqual([]);
  });
  it("honors area rules, bounds lead lengths and identifies the original contours in sorted operations", () => {
    const project = newProject(),
      part = makePart(
        "plate",
        [
          rectangle(40, 30),
          {
            ...rectangle(2, 2),
            hole: true,
            points: rectangle(2, 2).points.map((p) => ({
              x: p.x + 10,
              y: p.y + 10,
            })),
          },
        ],
        30,
        30,
      );
    project.parts = [part];
    project.tabRules = {
      width: 0.5,
      count: 2,
      automaticWidth: false,
      minHoleArea: 10,
    };
    const preview = planForPosting(project);
    expect(preview.operations[0].contourIndex).toBe(1);
    expect(editableTabs(part, 1, preview)).toEqual([]);
    expect(editableTabs(part, 0, preview)).toHaveLength(2);
    const moved = moveCutHandle(
      part,
      { kind: "lead", contourIndex: 0, entryFraction: 0 },
      { x: 999, y: 999 },
      project,
    );
    expect(moved.contours[0].lead).toBe(30);
  });
});
