const fs = require("node:fs/promises");
const path = require("node:path");
const { Arch } = require("builder-util");
module.exports = async function packNesting(context) {
  // The 32-bit Windows package uses the built-in engines.
  if (context.electronPlatformName !== "win32" || context.arch === Arch.ia32)
    return;
  const source = path.join(
    context.packager.projectDir,
    "artifacts",
    "nesting-tools",
    "wam-nesting",
  );
  await fs.access(path.join(source, "wam-nesting.exe"));
  await fs.cp(
    source,
    path.join(context.appOutDir, "resources", "nesting-tools"),
    { recursive: true },
  );
};
