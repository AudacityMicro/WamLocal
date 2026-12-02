import { expect, it, vi } from "vitest";
import { compete, type Problem } from "./nesting-competition";
import { solveScanline } from "./scanline-nesting";
import { readJob } from "./job";
import { makePart, newProject, rectangle } from "./model";
import { packSheet, polygonIntersectionArea } from "./nesting";
import Clipper from "clipper-lib";
import { assertSheetSpacing } from "./sheet-placement";
import { occupiedFootprint } from "./advanced-nesting";

const box = (w: number, h: number) => [
  [0, 0],
  [w, 0],
  [w, h],
  [0, h],
];
const group = (polygon: number[][], count = 1, angles = [0]) => ({
  polygon,
  count,
  angles,
});
const run = (groups: Problem["groups"], options: Partial<Problem> = {}) => {
  const problem = {
    width: 103,
    height: 103,
    bins: 1,
    seed: 11,
    groups,
    ...options,
  };
  const rows = solveScanline(problem, Date.now() + 1500).rows ?? [];
  const occupied = rows.map(([id, , x, y, angle]) => {
    expect(groups[id].angles).toContain(angle);
    const radians = (angle * Math.PI) / 180,
      c = Math.cos(radians),
      s = Math.sin(radians);
    return [groups[id].polygon, ...(groups[id].holes ?? [])].map((path) =>
      path.map(([u, v]) => {
        const point = { x: x + c * u - s * v, y: y + s * u + c * v };
        expect(point.x).toBeGreaterThanOrEqual(-1e-6);
        expect(point.y).toBeGreaterThanOrEqual(-1e-6);
        expect(point.x).toBeLessThanOrEqual(problem.width + 1e-6);
        expect(point.y).toBeLessThanOrEqual(problem.height + 1e-6);
        return point;
      }),
    );
  });
  for (let i = 0; i < rows.length; i++)
    for (let j = 0; j < i; j++)
      if (rows[j][1] === rows[i][1])
        expect(
          polygonIntersectionArea(occupied[i], occupied[j], true),
        ).toBeLessThan(1e-5);
  return rows;
};

it("fits opposing triangles and replays their pattern across identical sheets", () => {
  const triangles = group(
    [
      [6, -10],
      [103, -10],
      [6, 87],
    ],
    8,
    [0, 180],
  );
  const rows = run([triangles], { bins: 4 });
  expect(rows).toHaveLength(8);
  for (let i = 0; i < 4; i++)
    expect(rows.filter((row) => row[1] === i)).toHaveLength(2);
  expect(run([{ ...triangles, angles: [0] }])).toHaveLength(1);
});

it("uses concavities and permitted holes, preserving narrow ribs", () => {
  const notched = group([
    [0, 0],
    [95, 0],
    [95, 18],
    [12, 18],
    [12, 81],
    [95, 81],
    [95, 99],
    [0, 99],
  ]);
  const insert = group(box(70, 45));
  expect(run([notched, insert])).toHaveLength(2);
  const ring = {
    ...group(box(100, 100)),
    holes: [
      [
        [6, 6],
        [94, 6],
        [94, 94],
        [6, 94],
      ],
    ],
  };
  expect(run([ring, insert])).toHaveLength(2);
  expect(run([group(box(100, 100)), insert])).toHaveLength(1);
  const rib = {
    ...ring,
    holes: [
      [
        [4, 4],
        [99, 4],
        [99, 49.1],
        [4, 49.1],
      ],
      [
        [4, 49.3],
        [99, 49.3],
        [99, 96],
        [4, 96],
      ],
    ],
  };
  expect(run([rib, group(box(90, 80))])).toHaveLength(1);
});

it("commits complete sets by definition across rotation groups and restores unfinished rounds", () => {
  const groups = [
    { ...group(box(50, 52), 2), setKey: "plate" },
    { ...group(box(50, 52), 2, [180]), setKey: "plate" },
    { ...group(box(45, 52), 3), setKey: "spacer" },
  ];
  const rows = run(groups, { completeSets: true, bins: 4 });
  expect(rows).toHaveLength(6);
  for (const bin of new Set(rows.map((row) => row[1]))) {
    const subset = rows.filter((row) => row[1] === bin);
    expect(subset.filter((row) => row[0] === 2)).toHaveLength(
      subset.length / 2,
    );
  }
});

it("returns promptly without placements on an expired deadline", () => {
  expect(
    solveScanline(
      { width: 10, height: 10, bins: 1, seed: 7, groups: [group(box(2, 2))] },
      0,
    ),
  ).toMatchObject({ error: expect.stringMatching(/Time limit/) });
});

it("keeps dense concave pairs out of the uninterruptible Minkowski calculation", () => {
  const project = newProject();
  project.stock = { width: 120, height: 102, spacing: 0, margin: 0 };
  project.material = {
    ...project.material,
    kerf: 0,
    lead: 0,
    pierceDiameter: 0,
  };
  const points = Array.from({ length: 240 }, (_, i) => {
    const r = i % 2 ? 42 : 49,
      a = (Math.PI * i) / 120;
    return { x: 50 + r * Math.cos(a), y: 50 + r * Math.sin(a) };
  });
  project.parts = [1, 2].map((i) =>
    makePart(String(i), [{ ...rectangle(), points }]),
  );
  const minkowski = vi.spyOn(Clipper.Clipper, "MinkowskiSum");
  try {
    const result = packSheet(project, false, 100);
    expect(result.parts.length).toBeGreaterThan(0);
    expect(minkowski).not.toHaveBeenCalled();
  } finally {
    minkowski.mockRestore();
  }
});

it("fits three staggered rows of round blanks in space for two aligned rows", () => {
  const disk = Array.from({ length: 96 }, (_, i) => [
    10 * Math.cos((i * Math.PI) / 48),
    10 * Math.sin((i * Math.PI) / 48),
  ]);
  expect(run([group(disk, 12)], { width: 61, height: 56 })).toHaveLength(8);
});

it("reserves a pocket that contains a retained island when nesting inside holes is enabled", () => {
  const shifted = (size: number, shift: number, hole: boolean) => ({
    ...rectangle(size, size),
    hole,
    points: rectangle(size, size).points.map((p) => ({
      x: p.x + shift,
      y: p.y + shift,
    })),
  });
  const part = makePart("Island plate", [
    rectangle(100, 100),
    shifted(80, 10, true),
    shifted(30, 35, false),
  ]);
  expect(occupiedFootprint(part, 1, true)).toHaveLength(1);
  expect(
    occupiedFootprint(
      { ...part, contours: part.contours.slice(0, 2) },
      1,
      true,
    ),
  ).toHaveLength(2);
});

it("races the baseline with actual kerf, clearance and grain constraints and no native worker", async () => {
  const project = newProject();
  project.stock = { width: 106, height: 106, spacing: 0.5, margin: 1 };
  project.parts = [
    {
      ...makePart("Triangle", [
        {
          ...rectangle(),
          points: [
            { x: 0, y: 0 },
            { x: 95, y: 0 },
            { x: 0, y: 95 },
          ],
        },
      ]),
      rotationPolicy: "grain-x",
    },
  ];
  const job = readJob(project);
  job.sheets[0].placements = [];
  job.parts[0].quantity = 6;
  job.nesting = {
    rotationStep: 90,
    budgetSeconds: 2,
    budgetMode: "fixed",
    effort: "fast",
    method: "auto",
    insideHoles: false,
    optimize: false,
  };
  const result = await compete(job, true, undefined, undefined, async (p, d) =>
    solveScanline(p, d),
  );
  expect(result.report.trials).toContainEqual(
    expect.objectContaining({
      name: "Wam Scanline",
      status: "valid",
      placed: 6,
      sheets: 3,
    }),
  );
  if (!("sheets" in result.value)) throw Error("Expected job");
  for (const sheet of result.value.sheets)
    assertSheetSpacing(result.value, sheet.id);
});
