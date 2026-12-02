// Read local drawings in place. Output contains counts, dimensions and scores only.
import { readFile } from "node:fs/promises";
import path from "node:path";
import init from "occt-import-js";
import { importDxf } from "../src/core/import";
import { stepPart } from "../src/core/step-import";
import { decodeDxf } from "../src/core/dxf-decode";
import { readJob, sheetProject, type Job } from "../src/core/job";
import { newProject, type Part } from "../src/core/model";
import { partBounds } from "../src/core/geometry";
import { packSheet } from "../src/core/nesting";
import { nodeCompetition } from "../src/mcp/compete";

const fill = process.argv.includes("--fill");
const inputs = process.argv.slice(2).filter((arg) => arg !== "--fill");
if (!inputs.length) throw Error("Pass one or more DXF, STEP or WAM files.");
let kernel: Awaited<ReturnType<typeof init>> | undefined;
const parts: Part[] = [];
async function compare(label: string, job: Job) {
  job.nesting = {
    ...job.nesting,
    rotationStep: 90,
    allowRotation: true,
    method: "auto",
    objective: "compact",
    budgetMode: "fixed",
    budgetSeconds: 6,
    effort: "balanced",
    optimize: false,
    insideHoles: job.nesting?.insideHoles ?? false,
    completeSets:
      (fill && job.parts.filter((p) => p.quantity > 0).length > 1) ||
      job.nesting?.completeSets,
  };
  const { value, report } = await nodeCompetition(
    job,
    undefined,
    undefined,
    fill ? job.sheets[0].id : undefined,
  );
  if (!("sheets" in value)) throw Error("Expected a job");
  for (const sheet of value.sheets.filter((s) => s.placements.length)) {
    const project = sheetProject(value, sheet.id);
    packSheet(
      { ...project, parts: project.parts.map((p) => ({ ...p, locked: true })) },
      false,
      0,
    );
  }
  console.log(
    JSON.stringify({
      label,
      mode: fill ? "fill" : "job",
      total: report.total,
      seed: report.seed,
      winner: report.winner,
      elapsedMs: report.elapsedMs,
      trials: report.trials,
    }),
  );
}
async function packParts(label: string, parts: Part[], copies: number) {
  const job = readJob({ ...newProject(), parts });
  job.sheets[0].placements = [];
  for (const p of job.parts) p.quantity = copies;
  await compare(label, job);
}
for (const [i, input] of inputs.entries()) {
  const bytes = await readFile(input),
    label = `input-${i + 1}`,
    ext = path.extname(input).toLowerCase();
  if (ext === ".wam") {
    await compare(
      label,
      readJob(JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, ""))),
    );
    continue;
  }
  let part: Part;
  if (ext === ".dxf")
    part = importDxf(decodeDxf(Uint8Array.from(bytes).buffer), label);
  else if (ext === ".step" || ext === ".stp") {
    kernel ??= await init({ print: () => {}, printErr: () => {} });
    part = stepPart(
      label,
      kernel.ReadStepFile(bytes, {
        linearUnit: "millimeter",
        linearDeflectionType: "absolute_value",
        linearDeflection: 0.01,
        angularDeflection: 0.1,
      }),
    );
  } else throw Error("Expected DXF, STEP or WAM");
  parts.push(part);
  const { width, height } = partBounds(part);
  console.log(
    JSON.stringify({
      label,
      imported: true,
      contours: part.contours.length,
      width,
      height,
    }),
  );
  await packParts(label, [part], 8);
}
if (parts.length > 1) await packParts("mixed", parts, 2);
