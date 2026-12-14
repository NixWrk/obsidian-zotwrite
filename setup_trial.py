"""Provision a standalone Windows test vault, without touching other vaults."""
import argparse
from hashlib import sha256
import json
import shutil
import tarfile
from urllib.request import urlopen

from build_prototype import FILES, install_zotlit
from paths import CACHE, HERE, PROFILE, SETUP, VAULT, VAULT_ID, executable

GUI = {
    "main.js": "743be19001782a532bf139476975f63f71a60e3610e9cabc441c796a7e6bdad7",
    "manifest.json": "50f8da56edb7f4eaebaeaa1df57e5b5863edc622fead4ce2ecb92e416d7693e8",
    "styles.css": "e181eec0ce8e9e5f0755c3f6f5a47ca94b81ca04f7cd307c99f000632c287123",
}
ARCHIVE_HASH = "693bf76c2365254378500a2370a5995ebeb5f859248784ea827eb687878614a2"
ENGINE_HASH = "b47c9de52b5b45f103c2dac6fea52591aeafe3dd6cafed13331b67575233a2ff"


def fetch(path, url, expected, offline):
    target = CACHE / path
    if target.exists() or offline:
        data = target.read_bytes()
    else:
        print("Downloading", path)
        with urlopen(url, timeout=120) as response:
            data = response.read()
    if sha256(data).hexdigest() != expected:
        raise ValueError(f"SHA-256 mismatch: {path}")
    if not target.exists():
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    return target


def dependencies(offline):
    for folder, repo, release, hashes in [
        ("zotlit", "aidenlx/zotlit", "2.2.4", FILES),
        ("pandoc-gui", "pan4ratte/obsidian-pandoc-gui", "3.1.0", GUI),
    ]:
        for name, digest in hashes.items():
            fetch(f"{folder}/{name}", f"https://github.com/{repo}/releases/download/{release}/{name}",
                  digest, offline)
    archive = fetch("pandoc-wasm.tgz", "https://registry.npmjs.org/pandoc-wasm/-/pandoc-wasm-1.1.0.tgz",
                    ARCHIVE_HASH, offline)
    with tarfile.open(archive, "r:gz") as package:
        engine = package.extractfile("package/src/pandoc.wasm").read()
    if sha256(engine).hexdigest() != ENGINE_HASH:
        raise ValueError("Invalid pandoc.wasm")
    return engine


def save(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def setup(offline):
    marker = SETUP / "managed"
    if marker.is_file() and marker.read_text(encoding="utf-8") != str(VAULT):
        raise RuntimeError("The runtime folder belongs to a different checkout.")
    if VAULT.exists() and not marker.exists():
        raise FileExistsError(f"Unmanaged vault: {VAULT}")
    pandoc = executable("pandoc")
    engine = dependencies(offline)
    PROFILE.mkdir(parents=True, exist_ok=True)
    marker.write_text(str(VAULT), encoding="utf-8")
    config = VAULT / ".obsidian"
    plugins = config / "plugins"
    gui = plugins / "pandoc-gui"
    resources = VAULT / "_Trial/Resources"
    output = VAULT / "_Trial/Exports"
    for folder in (gui, resources, output):
        folder.mkdir(parents=True, exist_ok=True)
    install_zotlit()
    if not (plugins / "zotlit/data.json").exists():
        (VAULT / "Templates").mkdir(exist_ok=True)
        save(plugins / "zotlit/data.json", {
            "__VERSION__": 11, "release.previous-version": "2.2.4", "template.folder": "Templates"
        })
    (plugins / "zotlit/pandoc.wasm").write_bytes(engine)
    for name in GUI:
        shutil.copyfile(CACHE / "pandoc-gui" / name, gui / name)
    for name in ("reference-scientific-base.docx", "word-local.lua", "word-profiles.json",
                 "gost-r-7-0-5-2008-numeric-alphabetical.csl"):
        shutil.copyfile(HERE / "resources" / name, resources / name)
    profiles = json.loads((resources / "word-profiles.json").read_text(encoding="utf-8"))
    save(gui / "data.json", {
        "items": profiles, "lastExportType": profiles[0]["name"],
        "pandocPath": {"win32": str(pandoc)}, "openExportedFile": False,
        "defaultExportDirectoryMode": "Custom", "customDefaultExportDirectory": {"win32": str(output)}
    })
    save(config / "community-plugins.json", ["zotlit", "pandoc-gui"])
    if not (config / "app.json").exists():
        save(config / "app.json", {"propertiesInDocument": "hidden", "livePreview": True})
    save(PROFILE / "obsidian.json", {"vaults": {
        VAULT_ID: {"path": str(VAULT), "ts": 1, "open": True}
    }})
    note = VAULT / "Start.md"
    if not note.exists():
        note.write_text("# Черновик\n\nНажмите Ctrl+Shift+J и найдите статью. "
                        "Enter открывает файл справа, Shift+Enter вставляет ссылку.\n\n"
                        "Выделите фрагмент и перетащите его за ручку «Перетащить цитату» сюда.\n\n",
                        encoding="utf-8")
    (SETUP / "ready").touch()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--offline", action="store_true", help="Use only verified assets from cache/")
    setup(parser.parse_args().offline)
