import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  cutGeometryKey,
  newJob,
  jobSchema,
  readJob,
  sheetProject,
} from "./job";
import { makePart, rectangle, circle } from "./model";
import { postJob, planForPosting } from "./postprocessor";
import { inspectReferenceNc } from "./nc-inspect";
import { distance } from "./geometry";
import { ORIGIN_ANCHORS } from "./work-origin";
import { closestOnPath } from "./path-math";
import { parseSimulation } from "./gcode-simulation";
import { defaultMachineSettings } from "./machine-settings";
import { packSheet } from "./nesting";

function fixture(machine: "desktop" | "pro" = "pro") {
  const j = newJob(machine);
  // Exercise legacy per-material process fixtures; shared job rules have separate coverage.
  j.sharedSetup = false;
  j.tabRules = undefined;
  j.materials[0] = {
    ...j.materials[0],
    feed: 120,
    pierce: 2.5,
    kerf: 0.8,
    lead: 2,
    tabCount: 0,
    tabWidth: 2,
    requiresVerification: false,
  };
  j.parts = [
    {
      ...makePart("plate", [
        rectangle(40, 30),
        {
          ...circle(5),
          hole: true,
          points: circle(5).points.map((p) => ({ x: p.x + 10, y: p.y + 10 })),
        },
      ]),
      materialId: j.materials[0].id,
      quantity: 1,
    },
  ];
  j.sheets[0].placements = [
    {
      id: "placement",
      partId: j.parts[0].id,
      x: 20,
      y: 20,
      scale: 1,
      rotation: 0,
    },
  ];
  return j;
}
it("posts an open centerline from the first node alongside a compensated perimeter", () => {
  const job = fixture();
  const part = job.parts[0];
  part.stockToLeave = 0.2;
  part.contours = [
    rectangle(40, 30),
    {
      closed: false,
      hole: false,
      cut: "inside",
      lead: 4,
      points: [{ x: 5, y: 6 }, { x: 21, y: 6 }, { x: 21, y: 15 }],
    },
  ];
  const preview = planForPosting(sheetProject(job, job.sheets[0].id));
  const line = preview.operations.find((op) => op.contourIndex === 1)!;
  expect(line.start).toEqual({ x: 25, y: 26 });
  expect(line.moves.at(-1)?.to).toEqual({ x: 41, y: 35 });
  expect(line.moves.every((m) => m.to.y === 26 || m.to.x === 41)).toBe(true);
  const perimeter = preview.contourPlans.find((c) => c.contourIndex === 0)!;
  expect(Math.min(...perimeter.contour.points.map((p) => p.x))).toBeCloseTo(19.4);
  const simulated = parseSimulation(postJob(job)[0].content);
  expect(simulated.events.find((event) => event.kind === "pierce")?.to).toEqual(line.start);
});

it("uses a saved enlarged bed for the stock, nesting and posted travel", () => {
  const job = fixture();
  const machine = { ...defaultMachineSettings("pro"), width: 700, height: 500 };
  const custom = newJob("pro", machine);
  job.machineSettings = custom.machineSettings;
  job.sheets[0].stock = custom.sheets[0].stock;
  expect(job.sheets[0].stock).toMatchObject({ width: 700, height: 500 });
  job.parts[0].contours = [rectangle(550, 355)];
  const saved = readJob(JSON.parse(JSON.stringify(job)));
  const project = sheetProject(saved, job.sheets[0].id);
  expect(packSheet(project, false, 100).unplaced).toEqual([]);
  const simulation = parseSimulation(postJob(saved)[0].content);
  expect(simulation.events.some((event) => event.kind === "cut" && event.to.x > 460)).toBe(true);
  expect(simulation.events.some((event) => event.kind === "cut" && event.to.y > 305)).toBe(true);
  const standard = { ...saved, machineSettings: defaultMachineSettings("pro") };
  expect(() => postJob(standard)).toThrow(/machine cutting area/);
});
it("applies the saved cut strategy to preview, posting and simulation while preserving enclosing cuts", () => {
  const job = fixture();
  job.materials[0].lead = 0;
  job.parts[0].cutPriority = 1;
  job.parts[0].contours[1] = {
    ...rectangle(18, 18),
    hole: true,
    points: rectangle(18, 18).points.map((p) => ({ x: p.x + 8, y: p.y + 6 })),
  };
  const add = (
    name: string,
    side: number,
    x: number,
    y: number,
    cutPriority: number,
  ) => {
    job.parts.push({
      ...makePart(name, [rectangle(side, side)]),
      id: name,
      materialId: job.materials[0].id,
      quantity: 1,
      cutPriority,
    });
    job.sheets[0].placements.push({
      id: name,
      partId: name,
      x,
      y,
      scale: 1,
      rotation: 0,
    });
  };
  add("insert", 4, 32, 31, 100);
  add("distant", 6, 220, 70, 2);
  job.sheets[0].cutPicks = [
    {
      placementId: "placement",
      contourIndex: 0,
      geometryKey: cutGeometryKey(job.parts[0].contours[0]),
    },
    { placementId: "distant", contourIndex: 0 },
  ];
  for (const [strategy, expected] of [
    ["smallest", ["insert:0", "distant:0", "placement:1", "placement:0"]],
    ["inside-first", ["insert:0", "placement:1", "distant:0", "placement:0"]],
    ["nearest", ["insert:0", "placement:1", "placement:0", "distant:0"]],
    ["part-priority", ["distant:0", "insert:0", "placement:1", "placement:0"]],
    [
      "inside-to-outside",
      ["insert:0", "placement:1", "distant:0", "placement:0"],
    ],
    [
      "outside-to-inside",
      ["placement:0", "distant:0", "placement:1", "insert:0"],
    ],
    ["pick-order", ["placement:0", "distant:0", "insert:0", "placement:1"]],
  ] as const) {
    const saved = readJob(
      JSON.parse(JSON.stringify({ ...job, cutOrder: strategy })),
    );
    const preview = planForPosting(sheetProject(saved, job.sheets[0].id));
    expect(
      preview.operations.map((op) => `${op.partId}:${op.contourIndex}`),
    ).toEqual(expected);
    expect(
      preview.moves.filter((m) => m.kind === "rapid").map((m) => m.to),
    ).toEqual(preview.operations.map((op) => op.start));
    expect(preview.pierces.map((p) => p.point)).toEqual(
      preview.operations.map((op) => op.start),
    );
    const simulation = parseSimulation(postJob(saved)[0].content);
    const locations = simulation.events
      .filter((e) => e.kind === "pierce")
      .map((e) => e.to);
    expect(locations).toHaveLength(expected.length);
    locations.forEach((location, index) => {
      expect(distance(location, preview.operations[index].start)).toBeLessThan(
        0.0001,
      );
    });
  }
});
it("orders sheet placements by each direction and alternates rows and columns in zigzags", () => {
  const job = fixture();
  job.materials[0].lead = 0;
  job.parts[0].contours = [rectangle(15, 15)];
  const points = [
    [30, 30],
    [70, 30],
    [110, 30],
    [30, 70],
    [70, 70],
    [110, 70],
  ];
  job.parts[0].quantity = points.length;
  job.sheets[0].placements = points
    .map(([x, y], i) => ({
      id: String(i + 1),
      partId: job.parts[0].id,
      x,
      y,
      rotation: 0,
      scale: 1,
    }))
    .reverse();
  for (const [strategy, expected] of [
    ["left-to-right", "142536"],
    ["right-to-left", "362514"],
    ["top-to-bottom", "123456"],
    ["bottom-to-top", "456123"],
    ["horizontal-zigzag", "123654"],
    ["vertical-zigzag", "145236"],
  ] as const) {
    job.cutOrder = strategy;
    const plan = planForPosting(sheetProject(job, job.sheets[0].id));
    expect(plan.operations.map((op) => op.partId).join("")).toBe(expected);
  }
});
it("keeps a selected contour attached to its geometry when indexes change", () => {
  const job = fixture();
  const [perimeter, hole] = job.parts[0].contours;
  job.cutOrder = "pick-order";
  job.sheets[0].cutPicks = [
    {
      placementId: "placement",
      contourIndex: 1,
      geometryKey: cutGeometryKey(hole),
    },
  ];
  job.parts[0].contours = [hole, perimeter];
  expect(sheetProject(job, job.sheets[0].id).cutPicks?.[0].contourIndex).toBe(
    0,
  );
  job.parts[0].contours = [perimeter];
  expect(sheetProject(job, job.sheets[0].id).cutPicks).toEqual([]);
});
it("defaults posted filenames to the descriptive job name", () => {
  const job = fixture();
  job.name = "Mounting plate revision 2";
  expect(postJob(job)[0].filename).toBe("Mounting plate revision 2.gcode");
  job.parts[0].quantity = 2;
  job.sheets.push({
    ...structuredClone(job.sheets[0]),
    id: "second-sheet",
    name: "Second",
    placements: job.sheets[0].placements.map((p) => ({
      ...p,
      id: p.id + "-second",
    })),
  });
  expect(postJob(job).map((f) => f.filename)).toEqual([
    "Mounting plate revision 2 - Sheet 1.gcode",
    "Second.gcode",
  ]);
  expect(postJob(job, "second-sheet")[0].filename).toBe("Second.gcode");
});
it("posts a named sheet under its sanitized name and removes automatic date prefixes", () => {
  const job = fixture();
  job.name = "2026-12-01 · Aluminum 6061 · 0.02 in";
  expect(postJob(job)[0].filename).toBe("Aluminum 6061 · 0_02 in.gcode");
  job.sheets[0].name = "Customer bracket rev.2";
  expect(postJob(job)[0].filename).toBe("Customer bracket rev_2.gcode");
  expect(postJob(job, job.sheets[0].id)[0].filename).toBe(
    "Customer bracket rev_2.gcode",
  );
});
it("keeps colliding sheet filenames unique and stable for single-sheet posting", () => {
  const job = fixture();
  job.parts[0].quantity = 2;
  job.sheets[0].name = "Plate:1";
  job.sheets.push({
    ...structuredClone(job.sheets[0]),
    id: "second-sheet",
    name: "plate?1",
    placements: job.sheets[0].placements.map((p) => ({
      ...p,
      id: p.id + "-2",
    })),
  });
  const files = postJob(job);
  expect(files.map((f) => f.filename)).toEqual([
    "Plate_1.gcode",
    "plate_1 - 2.gcode",
  ]);
  expect(postJob(job, "second-sheet")[0].filename).toBe(files[1].filename);
});
/** Independent controller-state replay: no G0 with power, no unpowered G1. */
function replay(source: string) {
  let water = false,
    abrasive = false,
    initialized = false,
    finished = false,
    absolute = false,
    mm = false,
    feed = 0;
  const controls: string[] = [];
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.split(";")[0].trim();
    if (!line) continue;
    const code = line.split(" ")[0];
    expect(finished).toBe(false);
    if (code === "G90") absolute = true;
    else if (code === "G21") mm = true;
    else if (code === "M1403") initialized = true;
    else if (code === "M3") {
      expect(water).toBe(false);
      water = true;
    } else if (code === "M8") {
      expect(water).toBe(true);
      expect(abrasive).toBe(false);
      abrasive = true;
    } else if (code === "M9") abrasive = false;
    else if (code === "M5") {
      expect(abrasive).toBe(false);
      water = false;
    } else if (code === "G0" || code === "G1") {
      expect(initialized && absolute && mm).toBe(true);
      if (code === "G0") expect(water || abrasive).toBe(false);
      else {
        expect(water && abrasive).toBe(true);
        feed = Number(line.match(/F([\d.]+)/)?.[1] ?? feed);
        expect(feed).toBeGreaterThan(0);
      }
    } else if (code === "M1404") {
      expect(water || abrasive).toBe(false);
      finished = true;
    }
    if (/^M/.test(code)) controls.push(code);
  }
  expect(finished).toBe(true);
  return controls;
}
describe("WAZER posting", () => {
  it("sanitizes metadata and rejects a feed that would round to zero", () => {
    const j = fixture();
    j.name = "x\nM3*33";
    j.materials[0].name = "metal\r\nG0 X999*12";
    const source = postJob(j)[0].content;
    expect(source).not.toContain("*");
    expect(replay(source).filter((code) => code === "M3")).toHaveLength(2);
    j.materials[0].feed = 0.000001;
    expect(() => postJob(j)).toThrow(/output precision/);
  });
  it("keeps cut-extents positioning inside the bed and rejects the wrong machine's settings", () => {
    const j = fixture();
    const nc = inspectReferenceNc(postJob(j)[0].content);
    const file = postJob(j)[0].content;
    const top = file.match(/M1405 X([\d.-]+) Y([\d.-]+)/)!;
    const bottom = file.match(/M1406 X([\d.-]+) Y([\d.-]+)/)!;
    expect(Number(top[1])).toBeLessThan(nc.bounds!.x);
    expect(-Number(top[2])).toBeLessThan(nc.bounds!.y);
    expect(Number(bottom[1])).toBeGreaterThan(nc.bounds!.x + nc.bounds!.width);
    expect(-Number(bottom[2])).toBeGreaterThan(
      nc.bounds!.y + nc.bounds!.height,
    );
    j.materials[0].machine = "desktop";
    expect(() => postJob(j)).toThrow(/different machine/);
  });
  it.each(["pro", "desktop"] as const)(
    "posts %s with metric absolute motion, explicit feeds and balanced controls",
    (machine) => {
      const j = fixture(machine),
        file = postJob(j)[0],
        nc = inspectReferenceNc(file.content);
      replay(file.content);
      expect(file.content).toContain("; Generated by Wam Local");
      expect(file.content).not.toContain("Generated on Wam");
      expect(nc.unsupportedCodes).toEqual([]);
      expect(nc.segments).toBe(2);
      expect(file.operations).toBe(2);
      expect(file.filename.endsWith(".gcode")).toBe(true);
      expect(
        nc.moves
          .filter((m) => !m.rapid)
          .every((m) => m.feed > 0 && m.feed <= 120),
      ).toBe(true);
      expect(nc.dwellSeconds).toBe(11);
    },
  );
  it("matches the on/off and final shutdown sequence in the independent WAM capture", () => {
    const reference = readFileSync(
      new URL(
        "../../fixtures/wam-reference/pro/sq-centerline.gcode",
        import.meta.url,
      ),
      "utf8",
    );
    const ours = postJob(fixture())[0].content;
    const stop = (s: string) =>
      s
        .slice(s.lastIndexOf("M9"))
        .split(/\r?\n/)
        .filter((s) => /^M[359]|^G4/.test(s))
        .map((s) => s.replace(/\.$/, ""));
    expect(stop(ours)).toEqual(stop(reference));
    expect(ours).toContain("G90\r\nG21\r\nM1403");
  });
  it("leaves automatic and wrapped manual tab gaps uncut and re-pierces from scrap", () => {
    const j = fixture();
    j.materials[0].leadStyle = "straight";
    j.parts[0].contours = [rectangle(40, 30)];
    j.materials[0].tabCount = 2;
    const p = planForPosting(sheetProject(j, j.sheets[0].id));
    expect(p.operations).toHaveLength(2);
    const tabs = p.moves.filter((m) => m.kind === "tab");
    expect(tabs.reduce((n, m) => n + distance(m.from, m.to), 0)).toBeCloseTo(
      2 * (2 + j.materials[0].kerf),
      4,
    );
    const file = postJob(j)[0];
    replay(file.content);
    const nc = inspectReferenceNc(file.content);
    expect(nc.segments).toBe(2);
    expect(nc.cutLength).toBeCloseTo(p.cutLength, 2);
    for (const tab of tabs) {
      const midpoint = {
        x: (tab.from.x + tab.to.x) / 2,
        y: (tab.from.y + tab.to.y) / 2,
      };
      expect(
        nc.moves
          .filter((m) => !m.rapid)
          .every(
            (m) =>
              closestOnPath([m.from, m.to], false, midpoint).distance > 0.01,
          ),
      ).toBe(true);
    }
    const c = j.parts[0].contours[0];
    c.tabMode = "manual";
    c.tabs = [
      { position: 0, width: 3 },
      { position: 0.5, width: 4 },
    ];
    const manual = planForPosting(sheetProject(j, j.sheets[0].id));
    expect(manual.operations).toHaveLength(2);
    expect(
      manual.moves
        .filter((m) => m.kind === "tab")
        .reduce((n, m) => n + distance(m.from, m.to), 0),
    ).toBeCloseTo(7 + 2 * j.materials[0].kerf, 4);
    replay(postJob(j)[0].content);
  });
  it("maps all nine sheet origins to the same absolute bed coordinates", () => {
    const j = fixture();
    j.sheets[0].wcs = { x: 12, y: 15 };
    const baseline = inspectReferenceNc(postJob(j)[0].content).moves;
    for (const workOrigin of ORIGIN_ANCHORS) {
      j.sheets[0].workOrigin = workOrigin;
      expect(inspectReferenceNc(postJob(j)[0].content).moves).toEqual(baseline);
    }
    expect(
      baseline
        .filter((m) => !m.rapid)
        .every((m) => m.to.x >= 12 && m.to.y >= 15),
    ).toBe(true);
  });
  it("blocks concave stock violations, exclusions and pierce footprints outside the bed", () => {
    const j = fixture();
    j.parts[0].contours = [rectangle(40, 30)];
    j.sheets[0].stock.exclusions = [
      [
        { x: 30, y: 18 },
        { x: 40, y: 18 },
        { x: 40, y: 22 },
        { x: 30, y: 22 },
      ],
    ];
    expect(() => postJob(j)).toThrow(/exclusion/);
    delete j.sheets[0].stock.exclusions;
    j.sheets[0].stock.outline = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 60, y: 100 },
      { x: 60, y: 40 },
      { x: 40, y: 40 },
      { x: 40, y: 100 },
      { x: 0, y: 100 },
    ];
    expect(() => postJob(j)).toThrow(/stock outline/);
    delete j.sheets[0].stock.outline;
    j.parts[0].contours[0].startPosition = 0.9;
    const pierced = planForPosting(sheetProject(j, j.sheets[0].id)).pierces[0];
    j.sheets[0].wcs.x = -pierced.point.x + pierced.radius - 0.1;
    expect(() => postJob(j)).toThrow(/footprint exceeds the machine/);
  });
  it("detects a lead crossing even a narrow neighboring part", () => {
    const j = fixture();
    j.parts[0].contours = [{ ...rectangle(40, 30), startPosition: 0.1 }];
    const lead = planForPosting(sheetProject(j, j.sheets[0].id)).operations[0]
      .moves[3];
    const center = {
      x: (lead.from.x + lead.to.x) / 2,
      y: (lead.from.y + lead.to.y) / 2,
    };
    const other = {
      ...j.parts[0],
      id: "narrow",
      name: "narrow",
      contours: [rectangle(0.02, 0.02)],
    };
    j.parts.push(other);
    j.sheets[0].placements.push({
      id: "narrow-copy",
      partId: other.id,
      x: center.x - 0.01,
      y: center.y - 0.01,
      rotation: 0,
      scale: 1,
    });
    expect(() => postJob(j)).toThrow(/lead crosses retained material/);
  });
  it.each(["desktop", "pro"] as const)(
    "posts legacy review-flagged %s presets using their actual values",
    (machine) => {
      const j = fixture(machine),
        before = postJob(j);
      j.materials[0].requiresVerification = true;
      j.materials[0].source = "Estimated process settings";
      const snapshot = structuredClone(j);
      const project = sheetProject(j, j.sheets[0].id);
      expect(
        planForPosting(project).issues.some((s) =>
          /verification|settings.*review/i.test(s),
        ),
      ).toBe(false);
      expect(postJob(j)).toEqual(before);
      expect(j).toEqual(snapshot);
    },
  );
  it("rejects bounds, overlap and incomplete post-all without changing the job", () => {
    const j = fixture(),
      before = structuredClone(j);
    postJob(j);
    expect(j).toEqual(before);
    j.sheets[0].placements[0].x = 450;
    expect(() => postJob(j)).toThrow(/outside|cutting area/);
    j.sheets[0].placements[0].x = 20;
    j.parts[0].quantity = 2;
    expect(() => postJob(j)).toThrow(/not all requested/);
    expect(postJob(j, j.sheets[0].id)).toHaveLength(1);
    j.sheets[0].placements.push({
      ...j.sheets[0].placements[0],
      id: "overlap",
    });
    expect(() => postJob(j)).toThrow(/overlap/);
  });
  it("uses per-part feeds and pierce dwell and never cuts tab gaps as G1", () => {
    const j = fixture();
    j.parts[0].contours = [rectangle(20, 15)];
    const m = { ...j.materials[0], id: "custom-feed", feed: 61, pierce: 7 };
    j.materials.push(m);
    j.parts.push({
      ...j.parts[0],
      id: "second",
      name: "second",
      materialId: m.id,
    });
    j.sheets[0].placements.push({
      id: "second-copy",
      partId: "second",
      x: 80,
      y: 50,
      rotation: 17,
      scale: 0.9,
    });
    const source = postJob(j)[0].content;
    replay(source);
    expect(source).toContain("G4 S7");
    const postedPlan = planForPosting(sheetProject(j, j.sheets[0].id));
    for (const [partId, nominal] of [
      ["placement", 120],
      ["second-copy", 61],
    ] as const) {
      const moves = postedPlan.operations
        .filter((o) => o.partId === partId)
        .flatMap((o) => o.moves);
      expect(moves.length).toBeGreaterThan(0);
      expect(moves.every((m) => m.feed! > 0 && m.feed! <= nominal)).toBe(true);
      expect(moves.some((m) => m.feed! < nominal)).toBe(true);
    }
    const original = structuredClone(j);
    postJob(j);
    expect(j).toEqual(original);
  });
  it("posts all populated sheets with unique filenames and keeps single-sheet selection isolated", () => {
    const j = fixture();
    j.parts[0].quantity = 2;
    const first = j.sheets[0];
    j.sheets.push({
      ...first,
      id: "second-sheet",
      name: "Sheet 2",
      placements: [{ ...first.placements[0], id: "other-placement" }],
    });
    j.sheets.push({ ...first, id: "empty", placements: [] });
    const files = postJob(jobSchema.parse(j));
    expect(files).toHaveLength(2);
    expect(new Set(files.map((f) => f.filename)).size).toBe(2);
    expect(postJob(j, "second-sheet")[0].sheetId).toBe("second-sheet");
    expect(() => postJob(j, "empty")).toThrow(/no placed parts/);
  });
});
