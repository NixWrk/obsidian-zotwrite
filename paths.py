"""All generated files belong to this checkout."""
from hashlib import sha256
import os
from pathlib import Path
import shutil

HERE = Path(__file__).resolve().parent
CACHE = HERE / "cache"
VAULT = HERE / "runtime" / "Science"
SETUP = VAULT.with_name(VAULT.name + "-setup")
PROFILE = SETUP / "obsidian-profile"
VAULT_ID = sha256(str(VAULT).encode()).hexdigest()[:16]


def executable(name):
    key = name.upper() + "_EXE"
    if override := os.environ.get(key):
        path = Path(override)
        if path.is_absolute() and path.is_file():
            return path
        raise FileNotFoundError(f"Check {key}")
    local = Path(os.environ["LOCALAPPDATA"])
    roots = [Path(os.environ["ProgramFiles"]), local / "Programs", local, Path("C:/PC")]
    for root in roots:
        candidate = root / name / (name + ".exe")
        if candidate.is_file():
            return candidate
    if found := shutil.which(name + ".exe"):
        return Path(found)
    raise FileNotFoundError(f"Install {name} or set {key}")
