import { spawnSync } from "node:child_process";
if (process.platform === "win32") {
  const candidates = [
    ["python", []],
    ["py", ["-3.12-64"]],
  ];
  const probe =
    "import sys,platform;sys.exit(0 if sys.version_info[:2]==(3,12) and sys.maxsize>2**32 and platform.machine().lower() in ('amd64','x86_64') else 1)";
  const python = candidates.find(
    ([cmd, args]) =>
      spawnSync(cmd, [...args, "-c", probe], { windowsHide: true }).status ===
      0,
  );
  if (!python)
    throw Error(
      "Building the Windows nesting helper requires x64 Python 3.12.",
    );
  const [cmd, args] = python;
  process.exitCode =
    spawnSync(cmd, [...args, "scripts/build-nesting.py"], {
      stdio: "inherit",
      windowsHide: true,
    }).status ?? 1;
}
