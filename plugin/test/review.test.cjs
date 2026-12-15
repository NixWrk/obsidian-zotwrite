const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { JSDOM, ResourceLoader } = require("jsdom");
const api = require("../dist/api.cjs");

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
  const self = {};
  vm.runInNewContext(code, {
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
  } finally {
    db.close();
  }
});
