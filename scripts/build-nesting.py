"""Build the self-contained Windows x64 solver helper in an isolated build environment."""
from pathlib import Path
import hashlib
import importlib.metadata
import os
import platform
import shutil
import subprocess
import sys
import venv

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "native" / "nesting"
ARTIFACTS = ROOT / "artifacts"
VENV = ARTIFACTS / "nesting-python"
OUTPUT = ARTIFACTS / "nesting-tools"
PYTHON = VENV / "Scripts" / "python.exe"


def build():
    if os.name != "nt" or sys.version_info[:2] != (3, 12) or platform.machine().lower() not in ("amd64", "x86_64"):
        sys.exit("Build the Windows helper with 64-bit x86 Python 3.12.")
    digest = hashlib.sha256()
    extra_notices = [ROOT / "licenses" / "Sparrow-MIT.txt", ROOT / "licenses" / "jagua-rs-MPL-2.0.txt"]
    for file in [SOURCE / "solve.py", SOURCE / "requirements.txt", Path(__file__), *extra_notices]:
        digest.update(file.read_bytes())
    stamp = OUTPUT / "wam-nesting" / "build.sha256"
    if stamp.exists() and stamp.read_text() == digest.hexdigest() and (stamp.parent / "wam-nesting.exe").exists():
        return
    if Path(sys.executable).resolve() != PYTHON.resolve():
        if not PYTHON.exists():
            venv.create(VENV, with_pip=True)
        subprocess.run([PYTHON, "-m", "pip", "install", "--only-binary=:all:", "-r", SOURCE / "requirements.txt"], check=True)
        subprocess.run([PYTHON, __file__], check=True)
        return
    work = ARTIFACTS / "nesting-build"
    work.mkdir(parents=True, exist_ok=True)
    args = [sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--onedir",
            "--name", "wam-nesting", "--distpath", OUTPUT, "--workpath", work,
            "--specpath", work, "--collect-binaries", "ortools", "--exclude-module", "numpy",
            "--exclude-module", "pandas", "--exclude-module", "plotly", str(SOURCE / "solve.py")]
    subprocess.run(args, check=True)
    notices = stamp.parent / "licenses"
    notices.mkdir(exist_ok=True)
    for name in ("packingsolver", "spyrrow", "ortools", "pyinstaller"):
        dist = importlib.metadata.distribution(name)
        for file in dist.files:
            if file.name.lower().startswith(("license", "copying", "notice")):
                shutil.copyfile(dist.locate_file(file), notices / (name + "-" + file.name))
    for file in extra_notices:
        shutil.copyfile(file, notices / file.name)
    (notices / "jagua-source.txt").write_text("Unmodified jagua-rs 2.0.0 source: https://static.crates.io/crates/jagua-rs/jagua-rs-2.0.0.crate\n")
    shutil.copyfile(Path(sys.base_prefix) / "LICENSE.txt", notices / "Python-LICENSE.txt")
    stamp.write_text(digest.hexdigest())


if __name__ == "__main__":
    build()
