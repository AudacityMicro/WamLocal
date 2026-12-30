import { expect, it, vi } from "vitest";
import { glassNestingJob, glassMismatch } from "./glass-nesting";
import { jobSchema, newJob, sheetProject, type Job } from "./job";
import { editView } from "./job-ops";
import { makePart, rectangle } from "./model";
import { compete } from "./nesting-competition";
import { nestJobDetailed } from "./job-nesting";

function pieces(...colors: (string | undefined)[]) {
  const job = newJob();
  job.parts = colors.map((glassColor, i) => ({
    ...makePart(String(i), [rectangle(20, 20)]),
    glassColor, quantity: 1, materialId: job.materials[0].id,
  }));
  job.nesting = { optimize: false, rotationStep: 90, budgetSeconds: 2, insideHoles: false };
  return job;
}

function check(job: Job) {
  for (const s of job.sheets) expect(glassMismatch(job, s)).toBeUndefined();
  return job.sheets.map(s => s.placements.length);
}

it("assigns the blank sheet, groups matching colors and never mixes a checkpoint", async () => {
  const job = pieces("#ffaaaa", "#FFAAAA", "#0000ff");
  const engine = vi.fn();
  const result = await compete(glassNestingJob(job), false, (_, checkpoint) => {
    if (checkpoint && "sheets" in checkpoint) check(checkpoint);
  }, engine);
  expect(engine).not.toHaveBeenCalled();
  expect(check(result.value as Job)).toEqual([2, 1]);
  expect(job.sheets[0].glassColor).toBeUndefined();
  expect(nestJobDetailed(job).job.sheets).toHaveLength(1);
});

it("keeps unassigned parts separate, respects sheet limits and rejects mixed fill", () => {
  const job = pieces("#ffaaaa", undefined, "#0000ff");
  job.nesting!.maxSheets = 2;
  const result = nestJobDetailed(glassNestingJob(job));
  expect(check(result.job)).toEqual([1, 1]);
  expect(result.job.sheets[0].glassColor).toBeUndefined();
  expect(result.placed).toBe(2);
  expect(() => glassNestingJob(job, job.sheets[0].id)).toThrow(/Fill one/);
});

it("moves recolored pieces on a new search but refuses to move locked copies", () => {
  const original = pieces("#111111", "#111111");
  const { job } = nestJobDetailed(glassNestingJob(original));
  job.parts[1].glassColor = "#222222";
  expect(check(nestJobDetailed(glassNestingJob(job)).job)).toEqual([1, 1]);
  job.sheets[0].placements.forEach(p => p.locked = true);
  expect(() => nestJobDetailed(glassNestingJob(job))).toThrow(/locked/);
});

it("keeps independent sheet sizes through edits and nests overflow on matching stock", () => {
  const job = pieces("#ffaaaa", "#0000ff");
  job.parts[1].quantity = 2;
  const nested = nestJobDetailed(glassNestingJob(job)).job;
  nested.independentSheetSizes = true;
  const second = nested.sheets[1];
  second.stock = { ...second.stock, width: 45, height: 45 };
  const edited = editView(nested, { kind: "sheet", id: second.id }, sheetProject(nested, second.id));
  const reopened = jobSchema.parse(JSON.parse(JSON.stringify(edited)));
  const next = nestJobDetailed(glassNestingJob(reopened)).job;
  expect(check(next)).toEqual([1, 1, 1]);
  expect(next.sheets.map(s => s.stock.width)).toEqual([job.sheets[0].stock.width, 45, 45]);
});
