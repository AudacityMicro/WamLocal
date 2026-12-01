import assert from "node:assert/strict";
import path from "node:path";
import { compete, engines } from "../src/core/nesting-competition";
import { runNestingEngine } from "../src/desktop/nesting-engine";
import { makePart, newProject } from "../src/core/model";
import { jobSchema, readJob, sheetProject } from "../src/core/job";
import { packSheet } from "../src/core/nesting";

const root = path.resolve(process.argv[2] ?? ".");
const p = newProject();
p.stock = { width: 106, height: 106, spacing: 0.5, margin: 1 };
p.material = { ...p.material, kerf: 0.5, lead: 0.4, pierceDiameter: 0 };
p.parts = [
  makePart("Right triangle", [
    {
      closed: true,
      hole: false,
      points: [
        { x: 0, y: 0 },
        { x: 95, y: 0 },
        { x: 0, y: 95 },
      ],
    },
  ]),
];
const job = readJob(p);
job.parts[0].quantity = 6;
job.sheets[0].placements = [];
job.nesting = {
  rotationStep: 90,
  budgetSeconds: 10,
  budgetMode: "fixed",
  effort: "fast",
  method: "auto",
  insideHoles: false,
  optimize: false,
};
const result = await compete(job, true, undefined, (name, problem, deadline) =>
  runNestingEngine(root, name, problem, deadline),
);
const checked = jobSchema.parse(result.value);
const used = checked.sheets.filter((s) => s.placements.length);
console.table(result.report.trials);
assert.equal(result.report.placed, 6);
assert.equal(used.length, 3, "Six triangles fit as three opposing pairs");
for (const name of engines)
  assert.ok(
    result.report.trials.some((t) => t.name === name && t.status === "valid"),
    name,
  );
for (const sheet of used) {
  const project = sheetProject(checked, sheet.id);
  packSheet(
    { ...project, parts: project.parts.map((p) => ({ ...p, locked: true })) },
    false,
    0,
  );
}
