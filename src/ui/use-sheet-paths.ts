import { useEffect, useMemo, useState } from "react";
import type { Project } from "../core/model";
import { previewPaths } from "./preview-paths";

type Preview = ReturnType<typeof previewPaths>;
const queue = new Set<() => void>();
let running = 0;
const limit = Math.max(
  1,
  Math.min(2, (navigator.hardwareConcurrency || 2) - 1),
);

function schedule() {
  while (running < limit && queue.size) {
    const start = queue.values().next().value!;
    queue.delete(start);
    running++;
    start();
  }
}

function requestPreview(project: Project, complete: (paths: Preview) => void) {
  let worker: Worker | undefined;
  let active = false;
  function finish() {
    queue.delete(start);
    if (!active) return;
    active = false;
    worker?.terminate();
    running--;
    schedule();
  }
  function fallback() {
    if (!active) return;
    finish();
    complete(previewPaths(project));
  }
  function start() {
    active = true;
    try {
      worker = new Worker(
        new URL("./sheet-preview.worker.ts", import.meta.url),
        { type: "module" },
      );
      worker.onmessage = ({ data }) => {
        if (!active) return;
        finish();
        complete(data);
      };
      worker.onerror = fallback;
      worker.onmessageerror = fallback;
      worker.postMessage(project);
    } catch {
      fallback();
    }
  }
  queue.add(start);
  schedule();
  return finish;
}

export function useSheetPaths(project: Project, enabled: boolean) {
  const background =
    enabled && project.parts.length >= 20 && typeof Worker !== "undefined";
  const [result, setResult] = useState<{ project: Project; paths: Preview }>();
  useEffect(() => {
    if (!background || result?.project === project) return;
    return requestPreview(project, (paths) => setResult({ project, paths }));
  }, [background, project, result]);
  const immediate = useMemo(
    () => (enabled && !background ? previewPaths(project) : null),
    [enabled, background, project],
  );
  return background && result?.project === project ? result.paths : immediate;
}
