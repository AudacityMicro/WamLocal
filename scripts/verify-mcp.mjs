import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
const root = await mkdtemp(path.join(tmpdir(), "wam-mcp-test-"));
const transport = new StdioClientTransport({
  command: process.env.WAM_MCP_EXE || process.execPath,
  args: process.env.WAM_MCP_EXE
    ? [
        path.join(
          path.dirname(process.env.WAM_MCP_EXE),
          "resources/app.asar/dist-mcp/server.mjs",
        ),
      ]
    : ["node_modules/tsx/dist/cli.mjs", "src/mcp/server.ts"],
  env: {
    ...process.env,
    ...(process.env.WAM_MCP_EXE ? { ELECTRON_RUN_AS_NODE: "1" } : {}),
    WAM_PROJECT_DIR: root,
    WAM_MATERIAL_LIBRARY: path.join(root, "material-library.json"),
  },
});
const client = new Client({ name: "wam-verification", version: "1.0.0" });
try {
  await client.connect(transport);
  const tools = await client.listTools();
  assert.ok(tools.tools.some((t) => t.name === "nest_job"));
  const call = async (name, args) => {
    const r = await client.callTool({ name, arguments: args });
    assert.ok(!r.isError, JSON.stringify(r));
    return JSON.parse(r.content[0].text);
  };
  await call("create_project", {
    file: "test.wam.json",
    name: "test job",
    machine: "pro",
  });
  await call("add_shape", {
    file: "test.wam.json",
    shape: "rectangle",
    width: 30,
    height: 20,
    x: 10,
    y: 10,
  });
  await call("add_shape", {
    file: "test.wam.json",
    shape: "circle",
    width: 15,
    height: 15,
    x: 10,
    y: 10,
  });
  const nested = await call("nest_project", {
    file: "test.wam.json",
    rotate: true,
  });
  assert.equal(nested.parts.length, 2);
  const planned = await call("inspect_toolpaths", { file: "test.wam.json" });
  assert.ok(planned.moves.length > 20);
  assert.deepEqual(planned.issues, []);
  const exported = await client.callTool({
    name: "export_svg",
    arguments: { file: "test.wam.json" },
  });
  assert.match(exported.content[0].text, /<svg/);
  nested.material.feed = 120;
  const written = await call("write_project", {
    file: "test.wam.json",
    project: nested,
  });
  assert.equal(written.material.feed, 120);
  await Promise.all(
    [1, 2].map((i) =>
      call("add_shape", {
        file: "test.wam.json",
        shape: "rectangle",
        width: 10,
        height: 10,
        x: 100 + i * 20,
        y: 100,
      }),
    ),
  );
  const reread = await call("read_project", { file: "test.wam.json" });
  assert.equal(reread.parts.length, 4);
  const catalog = await call("list_material_presets", {
    machine: "pro",
    name: "Aluminum - 6061",
  });
  const bundledPresets = JSON.parse(
    await readFile(
      new URL("../src/core/material-presets.json", import.meta.url),
      "utf8",
    ),
  );
  assert.equal(
    catalog.presets.length,
    bundledPresets.filter((p) => p.name === "Aluminum - 6061").length,
  );
  const thinAluminum = catalog.presets.find((p) => p.thicknessIn === 0.02);
  assert.ok(thinAluminum);
  assert.ok(Math.abs(thinAluminum.feeds.fine - 470.55) < 1e-8);
  assert.equal(
    (await call("list_material_presets", { machine: "desktop" })).presets
      .length,
    0,
  );
  const preset = catalog.presets.find((p) => p.thicknessIn === 0.125);
  const applied = await call("apply_material_preset", {
    file: "test.wam.json",
    presetId: preset.id,
    quality: "fine",
  });
  assert.equal(applied.material.feed, preset.feeds.fine);
  assert.equal(applied.material.thickness, 3.175);
  assert.equal(applied.material.pierce, preset.pierce);
  const replacedTabOutlier = await call("apply_material_preset", {
    file: "test.wam.json",
    presetId: "pro-18-0.001",
    quality: "medium",
  });
  assert.equal(replacedTabOutlier.material.tabWidth, 1.016);
  const preferences = await call("read_material_library", {});
  preferences.defaultMachine = "pro";
  preferences.importSettings={curveToleranceMm:0.01,traceDpi:600,traceThreshold:128};
  preferences.machines.pro.abrasiveCostPerKg = 1.17;
  preferences.machines.pro.runningCostPerHour = 5.22;
  await call("write_material_library", { library: preferences });
  assert.equal((await call('read_material_library',{})).importSettings.curveToleranceMm,0.01);
  const job = await call("create_job", {
    file: "multi.job.json",
    name: "Multi-sheet test",
  });
  assert.equal(job.machine, "pro");
  assert.equal(job.machineSettings.runningCostPerHour, 5.22);
  const materialId = job.materials[0].id;
  await call("add_job_part", {
    file: "multi.job.json",
    part: {
      id: "job-part",
      name: "Plate",
      contours: [
        {
          closed: true,
          hole: false,
          points: [
            { x: 0, y: 0 },
            { x: 70, y: 0 },
            { x: 70, y: 40 },
            { x: 0, y: 40 },
          ],
        },
      ],
      x: 0,
      y: 0,
      rotation: 0,
      scale: 1,
      cut: "outside",
      materialId,
      quantity: 3,
    },
  });
  job.parts = (await call("read_job", { file: "multi.job.json" })).parts;
  job.sheets[0].stock = { width: 100, height: 70, margin: 3, spacing: 2 };
  await call("write_job", { file: "multi.job.json", job });
  const { nestingResult, ...multi } = await call("nest_job", {
    file: "multi.job.json",
  });
  assert.equal(nestingResult.reason, "complete");
  assert.equal(nestingResult.unplaced.length, 0);
  assert.equal(multi.sheets.length, 3);
  assert.equal(
    multi.sheets.reduce((sum, s) => sum + s.placements.length, 0),
    3,
  );
  const inspected = await call("inspect_job", { file: "multi.job.json" });
  await call("write_job", { file: "transfer.wam", job: multi });
  assert.deepEqual(await call("read_job", { file: "transfer.wam" }), multi);
  await call("configure_job", { file: "transfer.wam", tabRules: {
    holes: { count: 0, lead: 1, leadStyle: "straight" }, outer: { width: 0.8 },
  } });
  await call("configure_job", { file: "transfer.wam", tabRules: { holes: { lead: 2 } } });
  const rules = (await call("read_job", { file: "transfer.wam" })).tabRules;
  assert.deepEqual(rules.holes, { count: 0, lead: 2, leadStyle: "straight" });
  assert.deepEqual(rules.outer, { width: 0.8 });
  await call("configure_job", { file: "transfer.wam", cutOrder: "part-priority" });
  await call("edit_part", { file: "transfer.wam", partId: "job-part", changes: { cutPriority: 7 } });
  const orderedJob = await call("read_job", { file: "transfer.wam" });
  assert.equal(orderedJob.cutOrder, "part-priority");
  assert.equal(orderedJob.parts[0].cutPriority, 7);
  const sheet = orderedJob.sheets[0];
  const placementId = sheet.placements[0].id;
  await call("configure_job", { file: "transfer.wam", cutOrder: "pick-order" });
  await call("set_sheet_cut_picks", {
    file: "transfer.wam", sheetId: sheet.id, picks: [{ placementId, contourIndex: 0 }],
  });
  const pickedJob = await call("read_job", { file: "transfer.wam" });
  assert.equal(pickedJob.sheets[0].cutPicks[0].placementId, placementId);
  assert.ok(pickedJob.sheets[0].cutPicks[0].geometryKey);
  assert.equal(inspected.sheets.length, 3);
  assert.ok(inspected.sheets[0].pierces.length);
  const posted = await call("post_all", { file: "multi.job.json" });
  assert.ok(posted.sheets.every(s => s.abrasiveGrams > 0 && s.cost.total > 0 && s.cutSeconds > 0));
  assert.equal(posted.paths.length, 3);
  for (const output of posted.paths) {
    const nc = await readFile(output, "utf8");
    assert.match(nc, /G90\r?\nG21\r?\nM1403/);
    assert.match(nc, /M1404\r?\n$/);
  }
  const overwritten = await call("post_sheet", {
    file: "multi.job.json",
    sheetId: multi.sheets[0].id,
    replace: true,
  });
  assert.equal(overwritten.paths.length, 1);
  const sharedUpdate = await call("update_sheet", {
    file: "multi.job.json",
    sheet: {...multi.sheets[1], stock: {...multi.sheets[1].stock, width: 200}, workOrigin: "bottom-right"},
  });
  assert.ok(sharedUpdate.sheets.every(s => s.stock.width === 200 && s.workOrigin === "bottom-right"));
  assert.deepEqual(sharedUpdate.sheets.map(s => s.placements), multi.sheets.map(s => s.placements));
  assert.equal(sharedUpdate.tabRules.width, job.tabRules.width);
  const library = await call("read_material_library", {});
  library.materials[0].feed = 321;
  await call("write_material_library", { library });
  assert.equal(
    (await call("read_material_library", {})).materials[0].feed,
    321,
  );
  const bad = await client.callTool({
    name: "read_project",
    arguments: { file: "../outside.wam.json" },
  });
  assert.ok(bad.isError);
  console.log(
    "MCP verified over stdio: discovery, jobs, nesting, planning, SVG, WAZER sheet/all posting and filename validation.",
  );
} finally {
  await client.close();
  await rm(root, { recursive: true, force: true });
}
