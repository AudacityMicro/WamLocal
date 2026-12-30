import { _electron as electron } from "@playwright/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdtemp, rm, access, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { verifyWorkbench } from "./verify-workbench.mjs";
const root = await mkdtemp(path.join(tmpdir(), "wam-electron-"));
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([k, v]) => k !== "ELECTRON_RUN_AS_NODE" && v !== undefined,
  ),
);
const executablePath = path.resolve(
  process.env.WAM_ELECTRON_EXE || "node_modules/electron/dist/electron.exe",
);
const args = process.env.WAM_ELECTRON_EXE ? [] : ["."];
await access(executablePath);
let app, client;
try {
  app = await electron.launch({
    executablePath,
    args,
    env: { ...env, WAM_USER_DATA_DIR: path.join(root, "editor") },
    timeout: 30000,
  });
  // The smoke flow uses disposable jobs. Test the renderer workflow without
  // opening OS confirmation dialogs; job-files unit tests cover prompt choices.
  await app.evaluate(({dialog}) => {
    const original = dialog.showMessageBox.bind(dialog);
    dialog.showMessageBox = async (...args) => {
      const options = args.at(-1);
      if (options.title === "Unsaved job") return {response:1,checkboxChecked:false};
      return original(...args);
    };
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(10000);
  await page.getByRole("heading", { name: "Jobs", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => typeof window.require), "undefined");
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.log("Electron console:", msg.text());
  });
  await page.context().setOffline(true);
  await page
    .locator('input[type=file][multiple]')
    .setInputFiles({
      name: "offline.svg",
      mimeType: "image/svg+xml",
      buffer: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="30mm" height="20mm" viewBox="0 0 30 20"><path d="M0 0H30V20H0Z M6 5H20V5.7H13.35V15H12.65V5.7H6Z"/></svg>',
      ),
    });
  await page.getByRole("status").waitFor();
  console.log("Electron SVG:", await page.getByRole("status").innerText());
  assert.equal(await page.getByRole("button", {name:"offline.svg",exact:true}).count(), 1);
  // The T-shaped slot exercises the triangulation library in the packaged
  // main process as well as in the renderer.
  const postedPath = path.join(root, "slot.gcode");
  await app.evaluate(({ dialog }, filePath) => {
    const original = dialog.showSaveDialog.bind(dialog);
    dialog.showSaveDialog = async (...args) => {
      if (args.at(-1).title !== "Post sheet") return original(...args);
      dialog.showSaveDialog = original;
      return { canceled: false, filePath };
    };
  }, postedPath);
  await page.getByRole("button", {name:"Add part to Sheet 1", exact:true}).click();
  await page.getByRole("button", {name:"Post sheet Sheet 1", exact:true}).click();
  const report = page.getByRole("dialog");
  assert.match(await report.innerText(), /Posted 1 sheet/i);
  assert.match(await report.innerText(), /single-kerf centerlines/i);
  assert.match(await readFile(postedPath,"utf8"), /^G1 X/m);
  await report.getByRole("button", {name:"Close"}).click();
  await page.keyboard.press("Control+z");
  const toggleGlass = () => app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu().getMenuItemById("stained-glass").click());
  const partColor = page.getByRole("button", { name: "Part color offline.svg" });
  assert.equal(await partColor.count(), 0);
  await toggleGlass();
  await partColor.click();
  await page.getByRole("button", { name: "#bf3644" }).click();
  await page.locator('.part-thumbnail path[fill="#bf3644"]').waitFor();
  await page.getByRole("button", { name: "Sheet color Sheet 1" }).click();
  await page.getByLabel("Hex color").fill("#4488aa");
  await page.getByRole("dialog").getByRole("button", {name:"Apply"}).click();
  await page.locator('[data-layer="stock"][fill="#4488aa"]').waitFor();
  await toggleGlass();
  await partColor.waitFor({state:"detached"});
  assert.equal(await page.locator('.part-thumbnail path[fill="#bf3644"]').count(), 0);
  await page.context().setOffline(false);
  await verifyWorkbench(page);
  assert.equal(
    await page.evaluate(async () => {
      try {
        await fetch("https://example.com");
        return false;
      } catch {
        return true;
      }
    }),
    true,
  );
  assert.deepEqual(errors, []);
  await app.close();
  app = null;
  client = new Client({ name: "electron-mcp-verification", version: "1.0.0" });
  const serverPath = process.env.WAM_ELECTRON_EXE
    ? path.join(
        path.dirname(executablePath),
        "resources/app.asar/dist-mcp/server.mjs",
      )
    : path.resolve("dist-mcp/server.mjs");
  const transport = new StdioClientTransport({
    command: executablePath,
    args: [serverPath],
    stderr: "pipe",
    env: {
      ...env,
      ELECTRON_RUN_AS_NODE: "1",
      WAM_PROJECT_DIR: path.join(root, "projects"),
    },
  });
  transport.stderr?.on("data", (d) => console.log("MCP stderr:", d.toString()));
  await client.connect(transport);
  const tools = await client.listTools();
  assert.ok(tools.tools.some(t=>t.name==='nest_job'));
  const r = await client.callTool({
    name: "create_project",
    arguments: {
      file: "test.wam.json",
      name: "Electron MCP",
      machine: "desktop",
    },
  });
  assert.ok(!r.isError, JSON.stringify(r));
  console.log(
    "Electron verified: local file startup, sandboxed renderer, SVG import with network offline, blocked outbound fetch, bundled MCP stdio tools and project creation.",
  );
} finally {
  if (client) await client.close();
  if (app) await app.close();
  await rm(root, { recursive: true, force: true });
}
