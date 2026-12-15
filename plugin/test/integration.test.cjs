// Load the exact plugin bundle with only Obsidian's host interfaces stubbed.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  Module = require("node:module");
const { JSDOM } = require("jsdom");
const { window } = new JSDOM();
const doc = window.document;
const api = require("../dist/api.cjs");
const pdfjs = () => import("pdfjs-dist/legacy/build/pdf.mjs");
function loadPlugin() {
  const original = Module._load;
  const host = new Proxy(
    { Platform: { isDesktopApp: true }, loadPdfJs: pdfjs },
    { get: (target, key) => target[key] || class {} },
  );
  try {
    Module._load = function (name, ...args) {
      if (name === "obsidian") return host;
      return original.call(this, name, ...args);
    };
    return require("../dist/zotwrite/main.js").default;
  } finally {
    Module._load = original;
  }
}
test("production bundle loads without Pandoc or a shell", () => {
  const Plugin = loadPlugin();
  assert.equal(typeof Plugin.prototype.insert, "function");
});
if (process.env.ZOTWRITE_FIXTURE)
  test("insert updates a note with HTML and verified PDF links using the production bundle", async () => {
    const Plugin = loadPlugin();
    const plugin = new Plugin();
    plugin.app = { vault: { getName: () => "Test" } };
    const files = ["ru.html", "original.html", "source.pdf"].map((name, i) => ({
      path: path.join(process.env.ZOTWRITE_FIXTURE, name),
      kind: i === 2 ? "pdf" : "html",
      lang: ["RU", "EN", ""][i],
      key: "A" + i,
    }));
    const item = { key: "P", cite: "sample", files, csl: {} };
    const root = doc.createElement("section");
    doc.body.append(root);
    const { sourceMap } = api.renderHtml(
      root,
      fs.readFileSync(files[0].path, "utf8"),
      "A0",
    );
    for (const [id, partial, page, locator] of [
      ["b-2", false, "1", "101"],
      ["b-8", false, "2", "102"],
      ["b-13", false, "2", "102–103"],
      ["b-13", true, "2", ""],
    ]) {
      const el = root.querySelector('[data-z2m-block-id="' + id + '"]');
      const range = doc.createRange();
      range.selectNodeContents(el);
      if (partial) range.setEnd(el.firstChild, 6);
      const clip = {
        range,
        body: range.toString(),
        plain: range.toString(),
        mark: { attachment: "A0", html: "1" },
        file: files[0],
        item,
        mapped: api.selectedMap(root, range, sourceMap),
      };
      let text = "";
      await new Promise((ok, fail) => {
        const watchdog = setTimeout(
          () => fail(Error("No citation enrichment")),
          6000,
        );
        plugin.warn = (e) => {
          clearTimeout(watchdog);
          fail(e);
        };
        const editor = {
          focus() {},
          getValue: () => text,
          cm: {
            dispatch({ changes }) {
              if (Array.isArray(changes))
                text = changes.map((c) => c.insert).join("");
              else {
                text =
                  text.slice(0, changes.from) +
                  changes.insert +
                  text.slice(changes.to);
                clearTimeout(watchdog);
                ok();
              }
            },
          },
        };
        plugin.insert(
          { file: {}, containerEl: root, getMode: () => "source", editor },
          item,
          clip,
          0,
        );
      });
      const urls = [...text.matchAll(/\]\((obsidian:[^)]+)\)/g)].map(
        (m) => new URL(m[1]).searchParams,
      );
      assert.equal(urls[1].get("blocks"), id);
      assert.equal(urls[1].get("attachment"), "A1");
      assert.equal(urls[2].get("attachment"), "A2");
      assert.equal(urls[2].get("page"), page);
      assert.equal(urls[2].get("pdfHash"), sourceMap.hash);
      assert.equal(api.parse(text)[0].pages[0], locator);
      if (id === "b-13") assert.equal(urls[3].get("page"), "3");
    }
  });

test("clean installation and settings from 0.8.2 and 0.9.0 retain templates, keys and note links", () => {
  const Plugin = loadPlugin();
  for (const old of [
    null,
    {
      toolbar: false,
      openOnStart: false,
      csl: "local.csl",
      template: "reference.docx",
      before: "a",
      after: "b",
      history: { abc: ["old"] },
      primary: "primary",
    },
    { toolbar: true, history: { abc: ["new", "old"] }, primary: "second" },
  ]) {
    const plugin = new Plugin();
    plugin.restoreSettings(old);
    for (const [k, v] of Object.entries(old || {}))
      assert.deepEqual(plugin.settings[k], v);
    for (const k of ["marks", "searches", "journals", "portableLibraries"])
      assert.deepEqual(plugin.settings[k], []);
    const a = { cite: "current", identity: "abc", aliases: [] };
    api.preserveKeys([a], plugin.settings.history);
    if (old) assert.equal(api.bind([a]).get("old"), a);
  }
});
