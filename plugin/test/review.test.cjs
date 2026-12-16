const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { JSDOM, ResourceLoader } = require("jsdom");
const api = require("../dist/api.cjs");
test.before(api.initDesktop);

test("reader reconstructs only safe elements, without fetching article resources", () => {
  const requests = [];
  class Offline extends ResourceLoader {
    fetch(url) {
      requests.push(url);
      return null;
    }
  }
  const { window } = new JSDOM("<main></main>", { resources: new Offline() });
  const root = window.document.querySelector("main");
  let activated = false;
  window.customElements.define(
    "article-hook",
    class extends window.HTMLElement {
      connectedCallback() {
        activated = true;
      }
    },
  );
  const html =
    '<!doctype html><html lang="ru" data-z2m-map-version="1" data-z2m-document-id="d-' +
    "f".repeat(64) +
    '"><head><link rel="stylesheet" href="https://invalid.test/css"></head><body>' +
    '<article><script>hidden1</script><iframe src="https://invalid.test/frame"></iframe>' +
    '<form><button>hidden2</button></form><svg onload="bad()"><text>hidden3</text></svg>' +
    '<p style="display: none">hidden4</p><article-hook>ok</article-hook>' +
    '<img src="https://invalid.test/image" onerror="bad()" alt="figure">' +
    '<p id="a" data-z2m-block-id="b-1" data-z2m-pdf-status="unmapped" onmouseover="bad()">' +
    '<a href="javascript:bad()">label</a> <math><semantics><annotation encoding="application/x-tex">x^2</annotation></semantics></math></p>' +
    "</article></body></html>";
  const { sourceMap } = api.renderHtml(root, html, "html");
  assert.deepEqual(requests, []);
  assert.equal(activated, false);
  assert.equal(
    root.querySelector(
      "script,form,svg,iframe,img,style,link,article-hook,[onmouseover],[href]",
    ),
    null,
  );
  assert.doesNotMatch(root.textContent, /hidden/);
  assert.match(root.textContent, /okfigurelabel/);
  assert.equal(root.querySelector(".zs-math").dataset.md, "$x^2$");
  assert.equal(sourceMap.lang, "ru");
  assert.equal(sourceMap.blocks.get("b-1").status, "unmapped");
  assert.deepEqual(sourceMap, api.readMap(window.document, html));
});

test("reader CSS stays compatible with the reviewed Obsidian version", () => {
  const css = fs.readFileSync("styles.css", "utf8");
  assert.doesNotMatch(
    css,
    /!important|:has\(|\b(?:text-indent|text-decoration)\s*:/,
  );
});

test("bundled SQLite worker receives a binary module and reads a snapshot", async () => {
  const init = require("sql.js");
  const vm = require("node:vm");
  const { inflateRawSync } = require("node:zlib");
  const bundle = fs.readFileSync("dist/zotwrite/main.js", "utf8");
  const assets = JSON.parse(
    /function scienceAssets\(\)\{return (\{[^\n]+\});\}/.exec(bundle)[1],
  );
  const unpack = (name) => inflateRawSync(Buffer.from(assets[name], "base64"));
  const code = unpack("indexer.cjs").toString("utf8");
  const requests = [];
  const self = { location: { href: "blob:app://obsidian/worker" } };
  vm.runInNewContext(code, {
    importScripts() {},
    fetch(url) {
      requests.push(url);
      throw Error("unexpected fetch");
    },
    XMLHttpRequest: class {
      constructor() {
        requests.push("XHR");
        throw Error("unexpected XHR");
      }
    },
    self,
    WebAssembly,
    TextDecoder,
    TextEncoder,
    Uint8Array,
    ArrayBuffer,
    console,
    setTimeout,
    clearTimeout,
  });
  const wasm = new Uint8Array(unpack("sql-wasm.wasm")).buffer;
  await self.onmessage({ data: { wasm } });
  const SQL = await init();
  const db = new SQL.Database();
  try {
    db.exec("CREATE TABLE sample (n INTEGER); INSERT INTO sample VALUES (123)");
    const snapshot = db.export();
    let message;
    self.postMessage = (value) => {
      message = value;
    };
    await self.onmessage({
      data: { db: snapshot, sql: ["SELECT n FROM sample"] },
    });
    assert.equal(message.error, undefined);
    assert.equal(message.rows[0][0][0], 123);
    assert.deepEqual(requests, []);
  } finally {
    db.close();
  }
});

test("attachment readers reject nonlocal or mismatched paths before doing I/O", async () => {
  const path = require("node:path");
  const err = { message: api.t("unavailableAttachment") };
  for (const name of [
    "relative.html",
    "//server/share/doc.html",
    path.resolve("prefs.js"),
    path.resolve("data.pdf"),
  ]) {
    await assert.rejects(api.readHtml({ path: name, kind: "html" }), err);
  }
  const invalid = { path: path.resolve("file.html"), kind: "pdf" };
  await assert.rejects(api.pdfStat(invalid), err);
  await assert.rejects(api.readPdf(invalid), err);
  await assert.rejects(
    api.readPdf({ path: path.resolve("doc.pdf"), kind: "html" }),
    err,
  );
});

test("Zotero style discovery reads only CSL files in the registered styles folder", async () => {
  const os = require("node:os"),
    path = require("node:path");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "zw-style-"));
  const home = path.join(root, "Zotero", "Zotero"),
    styles = path.join(home, "styles");
  const previous = process.env.APPDATA;
  fs.mkdirSync(styles, { recursive: true });
  const files = new Map([
    [path.join(home, "profiles.ini"), "[Profile0]\nName=default\nPath=.\n"],
    [
      path.join(home, "prefs.js"),
      'user_pref("extensions.zotero.useDataDir", true);\nuser_pref("extensions.zotero.dataDir", ' +
        JSON.stringify(home) +
        ");\n",
    ],
    [path.join(styles, "example.csl"), "<style><citation/></style>"],
    [path.join(styles, "ignore.txt"), "irrelevant"],
    [path.join(home, "other.csl"), "outside"],
  ]);
  try {
    for (const [name, value] of files) fs.writeFileSync(name, value);
    process.env.APPDATA = root;
    const seen = [];
    for await (const style of api.installedStyles())
      seen.push([style.key, await style.read()]);
    assert.deepEqual(seen, [["zotero:example", "<style><citation/></style>"]]);
  } finally {
    if (previous === undefined) delete process.env.APPDATA;
    else process.env.APPDATA = previous;
    for (const name of files.keys())
      if (fs.existsSync(name)) fs.unlinkSync(name);
    for (const dir of [styles, home, path.dirname(home), root])
      fs.rmdirSync(dir);
  }
});

test("quote button uses the reader window and is removed on close", async () => {
  const { buildSync } = require("esbuild");
  const vm = require("node:vm");
  const code = buildSync({
    entryPoints: ["src/reader.ts"],
    platform: "node",
    bundle: true,
    external: ["obsidian"],
    format: "cjs",
    write: false,
  }).outputFiles[0].text;
  const main = new JSDOM();
  const popout = new JSDOM(
    "<header><button>Cite</button></header><section class='zs-reading-panes'><article>Text</article></section>",
    {
      pretendToBeVisual: true,
    },
  );
  const win = popout.window;
  const module = { exports: {} };
  const host = { Platform: { isDesktopApp: true }, ItemView: class {} };
  vm.runInNewContext(code, {
    module,
    require: (key) => (key === "obsidian" ? host : require(key)),
    createDiv(opts) {
      const el = main.window.document.createElement("div");
      el.className = opts.cls;
      return el;
    },
    createSpan(opts) {
      const el = main.window.document.createElement("span");
      el.className = opts.cls;
      return el;
    },
    createEl(tag, opts) {
      const el = main.window.document.createElement(tag);
      el.className = opts.cls;
      el.textContent = opts.text;
      return el;
    },
  });
  const inserted = [];
  const target = win.document.createElement("main");
  win.document.body.append(target);
  const view = {
    file: { basename: "Manuscript" },
    getMode: () => "source",
    editor: {
      offsetToPos: (p) => ({ line: 1, ch: p - 2 }),
      posToOffset: () => 5,
      getCursor: () => ({ line: 1, ch: 3 }),
      somethingSelected: () => false,
      cm: {
        contentDOM: target,
        scrollDOM: { getBoundingClientRect: () => ({ top: 12, bottom: 400 }) },
        state: { readOnly: false },
        posAtCoords: ({ x }) => (x === 210 ? 11 : null),
        coordsAtPos: () => ({ top: 80, left: 208, bottom: 102 }),
      },
    },
  };
  const reader = new module.exports.Reader(
    {},
    {
      note: () => view,
      markdownViews: () => [view],
      insert: (...args) => inserted.push(args),
    },
  );
  const article = win.document.querySelector("article");
  const cite = win.document.querySelector("button");
  Object.defineProperty(article.parentElement, "scrollWidth", { value: 340 });
  article.parentElement.scrollTop = 90;
  const clip = {
    range: {
      getBoundingClientRect: () => ({
        left: 10,
        right: 50,
        top: 15,
        width: 40,
        height: 15,
      }),
      getClientRects: () => [{ left: 10, right: 50, top: 15, bottom: 30 }],
    },
  };
  const release = reader.bind(article, () => clip, cite);
  win.document.elementFromPoint = (x) => (x === 210 ? target : article);
  main.window.HTMLElement.prototype.setPointerCapture = () => {};
  const start = () =>
    article.dispatchEvent(
      Object.assign(
        new win.MouseEvent("pointerdown", {
          clientX: 21,
          clientY: 20,
          button: 0,
          bubbles: true,
        }),
        { pointerId: 5 },
      ),
    );
  const move = { pointerId: 5, clientX: 210, clientY: 86 };
  try {
    article.dispatchEvent(new win.Event("pointerup", { bubbles: true }));
    await new Promise((resolve) => win.requestAnimationFrame(resolve));
    const button = win.document.querySelector("button.zs-drag");
    const outline = win.document.querySelector(".zs-quote-frame");
    assert.equal(outline.parentElement, article.parentElement);
    assert.equal(outline.style.left, "6px");
    assert.equal(outline.style.top, "103px");
    assert.equal(outline.style.width, "48px");
    assert.equal(outline.style.height, "19px");
    assert.equal(article.textContent, "Text");
    assert.equal(button.ownerDocument, win.document);
    assert.equal(button.parentElement.tagName, "HEADER");
    assert.equal(cite.isConnected, false);
    assert.equal(main.window.document.querySelector("button"), null);
    article.parentElement.dispatchEvent(new win.Event("scroll"));
    assert.equal(button.isConnected, true);
    button.click();
    assert.equal(inserted.length, 1);
    assert.equal(outline.isConnected, false);
    assert.equal(inserted[0][0], view);
    assert.equal(inserted[0][2], clip);
    assert.equal(win.document.querySelector("button"), cite);
    article.dispatchEvent(new win.Event("pointerup", { bubbles: true }));
    await new Promise((resolve) => win.requestAnimationFrame(resolve));
    const hint = win.document.querySelector(".zs-selection-hint");
    assert.match(button.textContent, /or drag the text/);
    assert.match(button.title, /Drag the selection/);
    assert.equal(hint.previousElementSibling, article.parentElement);
    assert.match(hint.textContent, /Manuscript.*Line 2.*Column 4/);
    start();
    button.onpointermove(move);
    const marker = win.document.querySelector(".zs-insert-point");
    assert.equal(marker.style.left, "208px");
    assert.match(marker.textContent, /Insert here.*Line 2.*Column 10/);
    win.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape" }));
    assert.equal(marker.isConnected, false);
    assert.equal(outline.isConnected, false);
    button.onpointerup(move);
    assert.equal(inserted.length, 1);
    article.dispatchEvent(new win.Event("pointerup", { bubbles: true }));
    await new Promise((resolve) => win.requestAnimationFrame(resolve));
    start();
    button.onpointermove(move);
    button.onpointerup(move);
    assert.equal(inserted.length, 2);
    assert.equal(inserted[1][0], view);
    assert.equal(inserted[1][2], clip);
    assert.equal(inserted[1][3], 11);
    assert.equal(
      win.document.querySelector(
        ".zs-insert-point,.zs-selection-hint,.zs-quote-frame",
      ),
      null,
    );
    release();
    assert.equal(win.document.querySelector("button"), cite);
  } finally {
    win.close();
    main.window.close();
  }
});
