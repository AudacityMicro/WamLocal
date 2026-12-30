import type { NestingJob } from "./glass-nesting";
import type { Project } from "./model";
import { nestJobDetailed, type NestingProgress } from "./job-nesting";
import { nestSheetDetailed } from "./sheet-nesting";

export type Workspace = NestingJob | Project;
export type Progress = (
  progress: NestingProgress,
  checkpoint?: Workspace,
) => void;

export function searchBaseline(
  value: Workspace,
  rotate: boolean,
  seed: number,
  onProgress?: Progress,
  deadline?: number,
) {
  if ("sheets" in value) {
    const { job, ...report } = nestJobDetailed(value, rotate, {
      seed,
      onProgress,
      deadline,
    });
    return { value: job, report };
  }
  return nestSheetDetailed(value, rotate, onProgress, seed, deadline);
}

export type RunBaseline = (
  ...args: Parameters<typeof searchBaseline>
) => Promise<ReturnType<typeof searchBaseline>>;
