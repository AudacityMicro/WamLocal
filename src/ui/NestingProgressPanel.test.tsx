// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { NestingProgressPanel } from "./NestingProgressPanel";
import type { NestingProgress } from "../core/job-nesting";

const running = {
  placed: 20,
  total: 20,
  pass: 2,
  sheets: 1,
  phase: "Searching",
  budgetMs: 6000,
  capMs: 12000,
  elapsedMs: 1500,
  extensions: 0,
};
function panel(progress: NestingProgress | null, fill = false) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(
    <NestingProgressPanel
      started={Date.now()}
      progress={progress}
      fill={fill}
      canKeep={!!progress?.placed}
      onStop={() => {}}
    />,
  );
  return { host, bar: host.querySelector("progress")! };
}

it("starts indeterminate and keeps counting methods after all copies are placed", () => {
  expect(panel(null).bar.hasAttribute("value")).toBe(false);
  const { host, bar } = panel({ ...running, methodsDone: 2, methodsTotal: 7 });
  expect(bar.getAttribute("value")).toBe("2");
  expect(bar.getAttribute("max")).toBe("7");
  expect(host.textContent).toContain("20 / 20 copies placed");
});

it("uses the extended time budget for a single search and hides target quantity for a sheet fill", () => {
  const { host, bar } = panel(
    {
      ...running,
      methodsDone: 0,
      methodsTotal: 1,
      budgetMs: 9000,
      extensions: 1,
    },
    true,
  );
  expect(bar.getAttribute("aria-label")).toBe("Search time used");
  expect(bar.getAttribute("value")).toBe("1500");
  expect(bar.getAttribute("max")).toBe("9000");
  expect(host.textContent).toContain("20 copies placed");
  expect(host.textContent).toContain("1 time extension");
});
