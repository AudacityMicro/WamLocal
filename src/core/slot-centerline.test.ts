import { expect, it } from "vitest";
import { circle, makePart, rectangle, type Contour } from "./model";
import { jobSchema, newJob, sheetProject } from "./job";
import { placeDefinition } from "./job-ops";
import { parseSimulation } from "./gcode-simulation";
import { planForPosting, postJob } from "./postprocessor";
import { pointInPaths, pathLength } from "./path-math";
import { transformed } from "./geometry";

it("cuts a narrow curved stroke as one continuous arc", () => {
  const arc = (radius: number) =>
    Array.from({ length: 65 }, (_, i) => ({
      x: 8 + radius * Math.cos((Math.PI * i) / 64),
      y: 8 + radius * Math.sin((Math.PI * i) / 64),
    }));
  const job = plate({
    closed: true,
    hole: true,
    points: [...arc(5.4), ...arc(4.6).reverse()],
  });
  const ops = planForPosting(
    sheetProject(job, job.sheets[0].id),
  ).operations.filter((o) => o.contourIndex === 1);
  expect(ops).toHaveLength(1);
  const length = pathLength(
    [ops[0].start, ...ops[0].moves.map((m) => m.to)],
    false,
  );
  expect(length).toBeGreaterThan(14);
  expect(length).toBeLessThan(16);
});

function plate(feature: Contour) {
  const job = newJob("pro");
  Object.assign(job.materials[0], { kerf: 1, pierce: 1, lead: 2 });
  job.tabRules!.count = 0;
  const part = {
    ...makePart("sample", [
      rectangle(40, 30),
      {
        ...feature,
        hole: true,
        points: feature.points.map((p) => ({ x: p.x + 10, y: p.y + 10 })),
      },
    ]),
    materialId: job.materials[0].id,
    quantity: 1,
  };
  job.parts.push(part);
  return placeDefinition(job, part.id, job.sheets[0].id);
}

it("extends only stationary pierces and includes the extra dwell in the simulation and estimate", () => {
  const j = plate(circle(0.3));
  const posted = postJob(j)[0];
  expect(posted.pierceOnlyOperations).toBe(1);
  expect(posted.pierceSeconds).toBe(3);
  expect(posted.content).toContain("M1407 S2");
  const events = parseSimulation(posted.content).events.filter(
    (e) => e.kind === "pierce",
  );
  expect(events[0].end - events[0].start).toBeCloseTo(2);
  expect(events[1].end - events[1].start).toBeCloseTo(1);
  j.tabRules!.holes = { pierceOnlyExtra: 0 };
  expect(postJob(jobSchema.parse(j))[0].pierceSeconds).toBe(2);
});

it.each([0.55, 1, 1.04])(
  "cuts a %s mm slot once, with end clearance and normal dwell",
  (width) => {
    const j = plate(rectangle(12, width));
    const project = sheetProject(j, j.sheets[0].id);
    const plan = planForPosting(project);
    const ops = plan.operations.filter((o) => o.contourIndex === 1);
    expect(ops).toHaveLength(1);
    const op = ops[0];
    const corner = transformed(project.parts[0])[1].points[0];
    expect(op.pierce).toBe(1);
    expect(op.start.x - corner.x).toBeCloseTo(0.5);
    expect(op.start.y - corner.y).toBeCloseTo(width / 2);
    expect(
      pathLength([op.start, ...op.moves.map((m) => m.to)], false),
    ).toBeCloseTo(11);
    expect(postJob(j)[0].pierceOnlyOperations).toBe(0);
  },
);

it("follows branches of a rotated thin T with no powered movement outside the outline", () => {
  const j = plate({
    closed: true,
    hole: true,
    points: [
      [0, 0],
      [10, 0],
      [10, 0.8],
      [5.4, 0.8],
      [5.4, 9],
      [4.6, 9],
      [4.6, 0.8],
      [0, 0.8],
    ].map(([x, y]) => ({ x, y })),
  });
  j.parts[0].rotation = 33;
  const project = sheetProject(j, j.sheets[0].id);
  const source = transformed(project.parts[0])[1];
  const ops = planForPosting(project).operations.filter(
    (o) => o.contourIndex === 1,
  );
  expect(ops).toHaveLength(2);
  let length = 0;
  for (const op of ops) {
    const path = [op.start, ...op.moves.map((m) => m.to)];
    expect(path.every((p) => pointInPaths([source.points], p))).toBe(true);
    length += pathLength(path, false);
  }
  expect(length).toBeGreaterThan(16);
  expect(length).toBeLessThan(18);
});

it("keeps ordinary holes, explicit centerline profiles and disabled conversion intact", () => {
  for (const shape of [
    rectangle(10, 2),
    circle(0.6),
    { ...rectangle(10, 0.5), cut: "centerline" as const },
  ]) {
    const j = plate(shape);
    const plan = planForPosting(sheetProject(j, j.sheets[0].id));
    expect(
      plan.contourPlans.every(
        (c) => c.contour.closed && !c.singleKerf && !c.pierceOnly,
      ),
    ).toBe(true);
  }
  const job = plate(rectangle(10, 0.5));
  job.tabRules!.holes = { thinSlots: false };
  expect(postJob(job)[0].pierceOnlyOperations).toBe(1);
});
