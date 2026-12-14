"""Smoke-test both DOCX profiles with synthetic metadata and attachment links."""
import json
from pathlib import Path
import shlex
import shutil
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from paths import HERE, executable


def check(root):
    vault = root / "Science"
    resources = vault / "_Trial/Resources"
    shutil.copytree(HERE / "resources", resources)
    catalog = root / "Science-setup/zotlit-catalog"
    catalog.mkdir(parents=True)
    (catalog / "links.json").write_text(json.dumps({
        "demo/pdf": "file:///C:/Example/demo.pdf", "demo/html": "file:///C:/Example/demo.html"
    }), encoding="utf-8")
    (resources / "zotlit-cited.json").write_text(json.dumps([{
        "id": "demo", "type": "article-journal", "title": "Synthetic example",
        "author": [{"family": "Example"}], "issued": {"date-parts": [[2026]]}
    }]), encoding="utf-8")
    (vault / "example.md").write_text("""---
lang: ru-RU
csl: _Trial/Resources/gost-r-7-0-5-2008-numeric-alphabetical.csl
bibliography: _Trial/Resources/zotlit-cited.json
---

> Example [10](obsidian://zotlit-fragment?item=demo&attachment=html&html=1&ref=ref-10)

[@demo, с. 3] · [PDF](obsidian://zotlit-fragment?item=demo&attachment=pdf&page=3)

## Список литературы

::: {#refs}
:::
""", encoding="utf-8")
    profiles = json.loads((resources / "word-profiles.json").read_text(encoding="utf-8"))
    assert {p["extension"] for p in profiles} == {".local.docx", ".delivery.docx"}
    for profile in profiles:
        name = "example" + profile["extension"]
        options = profile["customArguments"].replace("$" + "{fromFormat}", "markdown")
        options = options.replace("$" + "{vaultDir}", ".")
        subprocess.run([executable("pandoc"), "example.md", "-o", name, *shlex.split(options)],
                       cwd=vault, check=True)
        with ZipFile(vault / name) as doc:
            body = doc.read("word/document.xml").decode()
            links = doc.read("word/_rels/document.xml.rels").decode()
        assert "Synthetic example" in body and "w:hyperlink" in body and "w:bookmarkStart" in body
        if name.endswith(".local.docx"):
            assert "demo.pdf#page=3" in links and "demo.html#ref-10" in links
        else:
            assert "file:///" not in links and links.count("obsidian://zotlit-fragment") == 2
        print(name, "OK")


if __name__ == "__main__":
    with TemporaryDirectory() as folder:
        check(Path(folder))
