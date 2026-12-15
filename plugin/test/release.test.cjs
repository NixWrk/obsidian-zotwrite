const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { unzipSync } = require("fflate");
const { inflateRawSync } = require("node:zlib");
const api = require("../dist/api.cjs");

test("Obsidian UI locale, citations and fallback", () => {
  for (const [locale, ru] of [
    ["ru", true],
    ["ru-RU", true],
    ["RU_ru", true],
    ["en-GB", false],
    ["de", false],
    ["", false],
  ]) {
    api.setLanguage(locale);
    assert.equal(api.t("find"), ru ? "Найти статью" : "Find article");
    assert.equal(api.t("collections"), ru ? "Коллекции" : "Collections");
    assert.equal(api.t("thisNote"), ru ? "Эта заметка" : "This note");
    assert.equal(api.t("quote"), ru ? "⠿ Вставить цитату" : "⠿ Insert quote");
    assert.equal(
      api.cite("example", "12"),
      ru ? "[@example, с. 12]" : "[@example, p. 12]",
    );
    assert.equal(
      api.refsSuffix("Body"),
      "\n\n## " +
        (ru ? "Список литературы" : "References") +
        "\n\n::: {#refs}\n:::\n",
    );
    for (const heading of ["References", "Список литературы"]) {
      assert.equal(api.refsSuffix("## " + heading), "\n\n::: {#refs}\n:::\n");
    }
    assert.equal(api.refsSuffix("::: {#refs}\n:::"), "");
    assert.deepEqual(api.parse("[@a, p. 11; @b, с. 9]")[0].pages, ["11", "9"]);
  }
});

test("the repository root exposes a valid ZotWrite manifest for installers", () => {
  const manifest = require("../../manifest.json");
  assert.equal(manifest.id, "zotwrite");
  assert.equal(manifest.name, "ZotWrite");
  assert.equal(manifest.isDesktopOnly, false);
  assert.ok(manifest.author && manifest.description);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(manifest.version, require("../../package.json").version);
  assert.equal(
    require("../../versions.json")[manifest.version],
    manifest.minAppVersion,
  );
  assert.ok(
    fs
      .readFileSync("../manifest.json")
      .equals(fs.readFileSync("dist/zotwrite/manifest.json")),
  );
});

test("installable ZIP contains exactly the three release assets with embedded resources", () => {
  const zip = unzipSync(fs.readFileSync("dist/zotwrite.zip"));
  const prefix = "zotwrite/";
  const files = ["main.js", "manifest.json", "styles.css"];
  assert.deepEqual(
    Object.keys(zip).sort(),
    files.map((f) => prefix + f),
  );
  for (const name of files)
    assert.ok(
      fs.readFileSync("dist/" + prefix + name).equals(zip[prefix + name]),
    );
  assert.deepEqual(
    JSON.parse(Buffer.from(zip[prefix + "manifest.json"]).toString()),
    require("../../manifest.json"),
  );
  const js = Buffer.from(zip[prefix + "main.js"]).toString();
  const packed = JSON.parse(
    /function scienceAssets\(\)\{return (.+?);\}\n/.exec(js)[1],
  );
  const unpack = (name) => inflateRawSync(Buffer.from(packed[name], "base64"));
  for (const [name, path] of Object.entries({
    "sql-wasm.wasm": "../node_modules/sql.js/dist/sql-wasm.wasm",
    "default.csl": "resources/default.csl",
    "reference.docx": "resources/reference.docx",
    "ru.xml": "resources/ru.xml",
  }))
    assert.ok(unpack(name).equals(fs.readFileSync(path)), name);
  assert.ok(zip[prefix + "main.js"].length < 5000000);
  assert.deepEqual(
    Object.keys(packed).filter((name) => name.endsWith(".wasm")),
    ["sql-wasm.wasm"],
  );
  const digest = require("node:crypto")
    .createHash("sha256")
    .update(unpack("sql-wasm.wasm"))
    .digest("hex");
  assert.ok(
    fs.readFileSync("NOTICES.md", "utf8").includes(digest),
    "Update the documented SQLite WASM checksum when changing sql.js",
  );
  assert.doesNotMatch(js, /child_process|navigator\.clipboard|\.getFiles\(\)/);
  for (const name of ["indexer.cjs"]) {
    const self = {};
    require("node:vm").runInNewContext(unpack(name).toString(), {
      self,
      TextEncoder,
      TextDecoder,
      URL,
      Blob,
      console,
      crypto,
      performance,
    });
    assert.equal(typeof self.onmessage, "function");
  }
});
