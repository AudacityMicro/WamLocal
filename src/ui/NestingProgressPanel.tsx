import { useEffect, useState } from "react";
import type { NestingProgress } from "../core/job-nesting";

export function NestingProgressPanel({
  progress,
  started,
  fill,
  canKeep,
  onStop,
}: {
  progress: NestingProgress | null;
  started: number;
  fill: boolean;
  canKeep: boolean;
  onStop: (keep: boolean) => void;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const elapsed = Math.max(0, now - started, progress?.elapsedMs ?? 0);
  const total = progress?.methodsTotal ?? 0;
  const done = progress?.methodsDone ?? 0;
  const budget = progress?.budgetMs ?? 0;
  const label =
    total > 1
      ? "Methods checked"
      : budget
        ? "Search time used"
        : "Preparing search";
  const value =
    total > 1 ? done : budget ? Math.min(budget, elapsed) : undefined;
  const maximum = total > 1 ? total : budget || 1;
  const count =
    total > 1
      ? `${done} / ${total}`
      : budget
        ? `${Math.floor(elapsed / 1000)}s / ${Math.ceil(budget / 1000)}s`
        : "";
  return (
    <div className="nesting-progress">
      <b role="status">{progress?.phase ?? "Preparing nesting search"}</b>
      <div className="nesting-progress-label">
        <span>{label}</span>
        <span>{count}</span>
      </div>
      <progress
        aria-label={label}
        aria-valuetext={count || undefined}
        value={value}
        max={maximum}
      />
      {progress && (
        <p>
          {progress.placed}
          {!fill && ` / ${progress.total}`} copies placed
          {progress.pass > 0 && ` · Pass ${progress.pass}`}
        </p>
      )}
      {(total > 1 || !!progress?.extensions) && (
        <p>
          {total > 1 && `${Math.floor(elapsed / 1000)}s elapsed`}
          {total > 1 &&
            budget > 0 &&
            ` / ${Math.ceil(budget / 1000)}s current budget`}
          {!!progress?.extensions &&
            `${total > 1 ? " · " : ""}${progress.extensions} time extension${progress.extensions === 1 ? "" : "s"}`}
        </p>
      )}
      <div className="button-row">
        <button disabled={!canKeep} onClick={() => onStop(true)}>
          Stop &amp; keep best
        </button>
        <button onClick={() => onStop(false)}>Cancel search</button>
      </div>
    </div>
  );
}
