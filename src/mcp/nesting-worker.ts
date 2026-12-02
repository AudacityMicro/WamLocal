import { parentPort, workerData } from "node:worker_threads";
import { nodeCompetition } from "./compete";
import type { Project } from "../core/model";
import { sheetProject } from "../core/job";
import { editView } from "../core/job-ops";
import { sessionCpuPool } from "./nesting-cpu";
try {
  const pool = sessionCpuPool(workerData.cpu);
  const progress = (progress: unknown, checkpoint?: unknown) =>
    parentPort!.postMessage({ type: "progress", progress, checkpoint });
  if (workerData.sheetId) {
    const result = await nodeCompetition(
      sheetProject(workerData.job, workerData.sheetId),
      workerData.rotate,
      progress,
      undefined,
      pool,
    );
    parentPort!.postMessage({
      type: "done",
      job: editView(
        workerData.job,
        { kind: "sheet", id: workerData.sheetId },
        result.value as Project,
      ),
      report: result.report,
    });
  } else {
    const { value: job, report } = await nodeCompetition(
      workerData.job,
      workerData.rotate,
      progress,
      undefined,
      pool,
    );
    parentPort!.postMessage({ type: "done", job, report });
  }
} catch (error) {
  parentPort!.postMessage({ type: "error", error: (error as Error).message });
} finally {
  workerData.cpu.close();
}
