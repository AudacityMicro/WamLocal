import { expect, it } from "vitest";
import { solveSkyline } from "./skyline-nesting";
import { compete } from "./nesting-competition";
import { newProject, makePart, rectangle } from "./model";
import { readJob } from "./job";

it("uses the allowed rotation and compensates for a displaced source origin", () => {
  const group = {
    polygon: [
      [3, -4],
      [11, -4],
      [11, 0],
      [3, 0],
    ],
    count: 4,
    angles: [90],
  };
  const p = { width: 4, height: 16, bins: 2, seed: 3, groups: [group] };
  const rows = solveSkyline(p, Date.now() + 2000).rows!;
  expect(rows).toHaveLength(4);
  for (const bin of [0, 1]) {
    const plate = rows.filter((r) => r[1] === bin).sort((a, b) => a[3] - b[3]);
    expect(plate.map((r) => r[4])).toEqual([90, 90]);
    expect(plate[0][2]).toBeCloseTo(0);
    expect(plate[1][2]).toBeCloseTo(0);
    expect(plate[0][3]).toBeCloseTo(-3);
    expect(plate[1][3]).toBeCloseTo(5);
  }
  expect(
    solveSkyline(
      { ...p, groups: [{ ...group, angles: [0] }] },
      Date.now() + 2000,
    ).rows,
  ).toBeUndefined();
  expect(solveSkyline(p, 0).rows).toBeUndefined();
});

it("rolls back incomplete sets and groups different orientations of the same definition", () => {
  const group = {
    polygon: [
      [0, 0],
      [3, 0],
      [3, 2],
      [0, 2],
    ],
    angles: [0],
    count: 3,
    setKey: "A",
  };
  const p = {
    width: 9,
    height: 2,
    bins: 3,
    seed: 3,
    completeSets: true,
    groups: [
      { ...group, count: 1 },
      { ...group, angles: [180] },
      { ...group, setKey: "B" },
    ],
  };
  const rows = solveSkyline(p, Date.now() + 2000).rows!;
  expect(rows).toHaveLength(6);
  for (const bin of [0, 1, 2])
    expect(
      rows
        .filter((r) => r[1] === bin)
        .map((r) => p.groups[r[0]].setKey)
        .sort(),
    ).toEqual(["A", "B"]);
});

it("offers mixed plate layouts to the common CAM boundary and spacing validator", async () => {
  const p = newProject();
  p.stock = { width: 110, height: 75, spacing: 1, margin: 2 };
  p.parts = [
    makePart("large", [rectangle(33, 29)]),
    makePart("small", [rectangle(15, 12)]),
  ];
  const j = readJob(p);
  j.sheets[0].placements = [];
  for (const part of j.parts) part.quantity = 4;
  const { report } = await compete(
    j,
    true,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    async (p, d) => solveSkyline(p, d),
  );
  expect(report.trials.find((t) => t.name === "Skyline")).toMatchObject({
    status: "valid",
    placed: 8,
    sheets: 1,
  });
});
