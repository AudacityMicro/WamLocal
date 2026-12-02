const { runNestingEngine, nestingCapacity } = require("../dist-electron/nesting.cjs");
function registerNesting({ win, ipcMain, app }) {
  const active = new Map();
  const trusted = (e) =>
    e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame;
  const stop = (id) => {
    for (const controller of active.get(id) ?? []) controller.abort();
    active.delete(id);
  };
  ipcMain.on("wam:nest-stop", (e, id) => {
    if (trusted(e)) stop(id);
  });
  const stopAll = () => {
    for (const id of active.keys()) stop(id);
  };
  win.webContents.on("render-process-gone", stopAll);
  win.once("closed", stopAll);
  ipcMain.handle("wam:nest-capacity", e => {
    if (!trusted(e)) throw Error("Invalid nesting request");
    return nestingCapacity(app.getAppPath());
  });
  ipcMain.handle("wam:nest-engine", async (e, id, name, problem, deadline, workers) => {
    if (
      !trusted(e) ||
      typeof id !== "string" ||
      id.length > 80 ||
      !["PackingSolver", "Sparrow", "OR-Tools"].includes(name) ||
      !Number.isFinite(deadline) ||
      deadline > Date.now() + 900_000 ||
      !Array.isArray(problem?.groups) ||
      problem.groups.length > 2000 ||
      JSON.stringify(problem).length > 7_000_000
    )
      throw Error("Invalid nesting request");
    if (!active.has(id)) {
      if (active.size) throw Error("Nesting search already active");
      active.set(id, new Set());
    }
    const group = active.get(id);
    if (group.size >= 3) throw Error("All engines are running");
    const controller = new AbortController();
    group.add(controller);
    try {
      return await runNestingEngine(
        app.getAppPath(),
        name,
        problem,
        deadline,
        controller.signal,
        workers,
      );
    } finally {
      group.delete(controller);
      if (!group.size && active.get(id) === group) active.delete(id);
    }
  });
}
module.exports = { registerNesting };
