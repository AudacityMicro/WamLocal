import { expect, it } from "vitest";
import { solveBeam } from "./beam-nesting";
import { fillOneSheet } from "./fill-sheet";
import { readJob } from "./job";
import { makePart, newProject, rectangle } from "./model";
import { polygonIntersectionArea } from "./nesting";
import { compete, type Problem } from "./nesting-competition";
import { solveScanline } from "./scanline-nesting";
import { assertSheetSpacing } from "./sheet-placement";

function plate(w: number, h: number, count = 1) {
  return {
    polygon: [
      [0, 0],
      [w, 0],
      [w, h],
      [0, h],
    ],
    count,
    angles: [0, 90],
  };
}

function checkedRows(problem: Problem) {
  const rows = solveBeam(problem, Date.now() + 2000).rows ?? [];
  const paths = rows.map(([id, bin, tx, ty, degrees]) => {
    expect(bin).toBeGreaterThanOrEqual(0);
    expect(bin).toBeLessThan(problem.bins);
    expect(problem.groups[id].angles).toContain(degrees);
    const a = (degrees * Math.PI) / 180;
    return problem.groups[id].polygon.map(([x, y]) => {
      const point = {
        x: tx + x * Math.cos(a) - y * Math.sin(a),
        y: ty + x * Math.sin(a) + y * Math.cos(a),
      };
      expect(point.x).toBeGreaterThanOrEqual(-1e-6);
      expect(point.y).toBeGreaterThanOrEqual(-1e-6);
      expect(point.x).toBeLessThanOrEqual(problem.width + 1e-6);
      expect(point.y).toBeLessThanOrEqual(problem.height + 1e-6);
      return point;
    });
  });
  for (const [i, row] of rows.entries())
    for (let j = 0; j < i; j++)
      if (rows[j][1] === row[1])
        expect(
          polygonIntersectionArea([paths[i]], [paths[j]], true),
        ).toBeLessThan(1e-5);
  for (const [i, g] of problem.groups.entries())
    expect(rows.filter((row) => row[0] === i).length).toBeLessThanOrEqual(
      g.count,
    );
  return rows;
}

it("keeps alternatives that fit all eight mixed blanks on one sheet", () => {
  const groups = [
    [2, 9],
    [6, 9],
    [6, 9],
    [12, 4],
    [12, 3],
    [2, 7],
    [4, 16],
    [2, 16],
  ].map(([w, h]) => plate(w, h));
  expect(
    checkedRows({ width: 20, height: 16, bins: 1, seed: 17, groups }),
  ).toHaveLength(8);
});

it("packs complementary pairs across sheets and honors a fixed rotation", () => {
  const triangle = {
    polygon: [
      [6, -10],
      [103, -10],
      [6, 87],
    ],
    count: 5,
    angles: [0, 180],
  };
  const problem = {
    width: 103,
    height: 103,
    bins: 2,
    seed: 7,
    groups: [triangle],
  };
  const rows = checkedRows(problem);
  for (const bin of [0, 1]) {
    expect(
      rows
        .filter((row) => row[1] === bin)
        .map((row) => row[4])
        .sort((a, b) => a - b),
    ).toEqual([0, 180]);
  }
  expect(
    checkedRows({ ...problem, groups: [{ ...triangle, angles: [0] }] }),
  ).toHaveLength(2);
});

it("accepts only complete sets per sheet, combining rotation groups of the same part", () => {
  const groups = [
    { ...plate(50, 52, 2), angles: [0], setKey: "plate" },
    { ...plate(50, 52, 2), angles: [180], setKey: "plate" },
    { ...plate(45, 52, 3), angles: [0], setKey: "spacer" },
  ];
  const rows = checkedRows({
    width: 103,
    height: 103,
    bins: 4,
    seed: 9,
    completeSets: true,
    groups,
  });
  expect(rows).toHaveLength(6);
  for (const bin of new Set(rows.map((row) => row[1]))) {
    const members = rows.filter((row) => row[1] === bin);
    expect(members.filter((row) => row[0] === 2)).toHaveLength(
      members.length / 2,
    );
  }
});

it("reports an expired budget and an oversized blank without emitting placements", () => {
  const problem = {
    width: 10,
    height: 10,
    groups: [plate(11, 2)],
    bins: 1,
    seed: 3,
  };
  expect(solveBeam(problem, 0)).toEqual({
    error: expect.stringMatching(/Time limit/),
  });
  expect(solveBeam(problem, Date.now() + 1000)).toEqual({
    error: expect.stringMatching(/No feasible placement/),
  });
});

it("can shift both axes to pair rounded CAM clearance outlines inside a tight sheet", async () => {
  const project = newProject();
  project.stock = { width: 106, height: 106, margin: 1, spacing: 0.5 };
  project.parts = [
    makePart("Triangle", [
      {
        ...rectangle(),
        points: [
          { x: 0, y: 0 },
          { x: 95, y: 0 },
          { x: 0, y: 95 },
        ],
      },
    ]),
  ];
  const job = readJob(project);
  job.sheets[0].placements = [];
  job.parts[0].quantity = 6;
  job.nesting = {
    method: "auto",
    rotationStep: 90,
    budgetSeconds: 2,
    budgetMode: "fixed",
    effort: "fast",
    optimize: false,
    insideHoles: false,
  };
  const { report } = await compete(
    job,
    true,
    undefined,
    undefined,
    undefined,
    async (p, d) => solveBeam(p, d),
  );
  expect(report.trials).toContainEqual(
    expect.objectContaining({
      name: "Wam Beam",
      status: "valid",
      placed: 6,
      sheets: 3,
    }),
  );
});

it("enters Beam and Scanline into the same fill-sheet competition and validates spacing", async () => {
  const project = newProject();
  project.stock = { width: 117, height: 95, spacing: 3, margin: 5 };
  project.parts = [makePart("Plate", [rectangle(20, 20)])];
  const job = readJob(project);
  const sheet = job.sheets[0];
  sheet.placements = [];
  job.nesting = {
    rotationStep: 90,
    insideHoles: false,
    optimize: false,
    method: "auto",
    budgetMode: "fixed",
    budgetSeconds: 4,
    allowRotation: false,
  };
  const { report, value } = await fillOneSheet(
    job,
    sheet.id,
    false,
    undefined,
    undefined,
    async (p, d) => solveScanline(p, d),
    async (p, d) => solveBeam(p, d),
  );
  for (const name of ["Wam Beam", "Wam Scanline"])
    expect(report.trials).toContainEqual(
      expect.objectContaining({ name, status: "valid", placed: 12, sheets: 1 }),
    );
  assertSheetSpacing(value, sheet.id);
});
