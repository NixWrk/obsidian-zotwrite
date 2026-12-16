// Load the exact plugin bundle with only Obsidian's host interfaces stubbed.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  vm = require("node:vm");
const { JSDOM } = require("jsdom");
const { window } = new JSDOM("<!doctype html>");
const doc = window.document;
const api = require("../dist/api.cjs");
const pdfjs = () => import("pdfjs-dist/legacy/build/pdf.mjs");
function bundle(Platform, imports) {
  const host = new Proxy(
    {
      Platform,
      loadPdfJs: pdfjs,
      getLanguage: () => "en",
      FileSystemAdapter: class {},
    },
    { get: (target, key) => target[key] || class {} },
  );
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync("dist/zotwrite/main.js", "utf8"), {
    module,
    require(key) {
      if (key === "obsidian") return host;
      imports.push(key);
      return require(key);
    },
    window,
    document: doc,
    console,
    Buffer,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    Blob,
    crypto,
    atob,
    DOMParser: window.DOMParser,
    process: { env: { APPDATA: path.resolve("dist/empty-profile") } },
  });
  return { Plugin: module.exports.default, host };
}

test("the desktop layout alone cannot enable Node APIs", async () => {
  for (const flags of [{ isDesktop: true }, { isDesktopApp: true }, {}]) {
    const imports = [];
    const { Plugin } = bundle(flags, imports);
    await Promise.resolve();
    assert.equal(typeof Plugin.prototype.onload, "function");
    assert.equal(Plugin.prototype.insert, undefined);
    assert.deepEqual(imports, []);
  }
});

const imports = [];
const { Plugin, host } = bundle(
  { isDesktop: true, isDesktopApp: true },
  imports,
);
async function startDesktop() {
  const p = new Plugin();
  const noop = () => {};
  p.app = {
    workspace: { containerEl: doc.body, on: noop, onLayoutReady: noop },
    vault: {
      adapter: new host.FileSystemAdapter(),
      on: noop,
      getName: () => "Test",
    },
    metadataCache: { on: noop },
  };
  p.loadData = async () => null;
  for (const method of [
    "registerEvent",
    "registerView",
    "addRibbonIcon",
    "registerEditorExtension",
    "registerDomEvent",
    "registerMarkdownPostProcessor",
    "registerEditorSuggest",
    "addSettingTab",
    "registerObsidianProtocolHandler",
    "addCommand",
    "register",
  ])
    p[method] = noop;
  p.addStatusBarItem = () => ({ setText: noop, addClass: noop });
  p.registerInterval = (id) => window.clearInterval(id);
  await p.onload();
  return p;
}

test("desktop loads Node only at startup and can decompress its bundled resources", async () => {
  assert.deepEqual(
    imports.filter((key) => key.startsWith("node:")),
    [],
  );
  const plugin = await startDesktop();
  assert.ok(imports.includes("node:fs"));
  assert.ok(imports.includes("node:zlib"));
  assert.ok(
    plugin.template.equals(fs.readFileSync("resources/reference.docx")),
  );
  assert.equal(typeof plugin.insert, "function");
  assert.ok(!imports.includes("child_process"));
});
if (process.env.ZOTWRITE_FIXTURE)
  test("insert updates a note with HTML and verified PDF links using the production bundle", async () => {
    const plugin = await startDesktop();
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
      assert.deepEqual(structuredClone(plugin.settings[k]), v);
    for (const k of ["marks", "searches", "journals", "portableLibraries"])
      assert.deepEqual(structuredClone(plugin.settings[k]), []);
    const a = { cite: "current", identity: "abc", aliases: [] };
    api.preserveKeys([a], plugin.settings.history);
    if (old) assert.equal(api.bind([a]).get("old"), a);
  }
});

test("a bibliography click reveals the library and opens the linked HTML even when PDF comes first", async () => {
  const plugin = await startDesktop();
  const item = {
    cite: "paper",
    key: "PAPER",
    aliases: [],
    csl: { type: "article-journal", title: "Test paper" },
    files: [
      { key: "PDF", kind: "pdf" },
      { key: "RU", kind: "html" },
    ],
  };
  plugin.items = api.bind([item]);
  plugin.note = () => undefined;
  const states = [];
  const locations = [];
  const reader = { setViewState: async ({ state }) => states.push(state) };
  Object.assign(plugin.app.workspace, {
    getLeavesOfType: () => [reader],
    ensureSideLeaf: async (_, side, opts) => {
      locations.push([side, opts.reveal, opts.active]);
      return { view: null };
    },
    revealLeaf: async () => {},
  });
  const html = { attachment: "RU", selection: "5,18", layout: "1" };
  const pdf = { attachment: "PDF", page: 2 };
  const text = [html, pdf]
    .map((mark) => "[@paper] · [File](" + api.link("Test", item.key, mark) + ")")
    .join("\n\n");
  for (const position of [undefined, text.lastIndexOf("[@paper]")]) {
    const link = doc.createElement("a");
    link.addClass = (cls) => link.classList.add(cls);
    plugin.citationLink(link, ["paper"], undefined, () => ({ text, position }));
    link.click();
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(structuredClone(states), [
    { ...html, item: item.key },
    { ...pdf, item: item.key },
  ]);
  assert.deepEqual(locations, [
    ["right", true, false],
    ["right", true, false],
  ]);
});
