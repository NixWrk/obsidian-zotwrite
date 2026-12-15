const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");
const api = require("../dist/api.cjs");
const item = (id, group = false) => ({
  cite: id,
  key: "ZZZZZZZZ",
  aliases: [],
  identity: id,
  library: group ? "Group" : "Personal",
  folders: ["A / B"],
  tags: ["blue"],
  files: [],
  search: "study",
  uri:
    "http://zotero.org/" +
    (group ? "groups/121" : "users/1") +
    "/items/ZZZZZZZZ",
  csl: {
    id,
    title: "Study | " + id,
    type: "article-journal",
    issued: { "date-parts": [[2025]] },
    author: [{ family: "Gray", given: "A." }],
    "container-title": "Science",
    URL: "https://example.org/study",
  },
});
test("dynamic searches stay scoped when another library has the same item key", () => {
  const a = item("first"),
    b = item("second", true);
  const catalog = { items: [a, b] };
  const s = {
    library: "Personal",
    path: "A",
    q: "study",
    year: "2025",
    journal: "sci",
    tag: "Blue",
  };
  assert.deepEqual(api.collection(catalog, s), [a]);
  catalog.items.push(item("new"));
  assert.equal(api.collection(catalog, s).length, 2);
  assert.equal(api.collection(catalog, { ...s, direct: true }).length, 0);
  assert.equal(api.zoteroLink(b), "zotero://select/groups/121/items/ZZZZZZZZ");
  assert.equal(api.zoteroLink(a), "zotero://select/library/items/ZZZZZZZZ");
});
test("imported annotations preserve local comments and take updated text without duplication", () => {
  const a = item("first"),
    base = { id: "1", body: "source", comment: "original", imported: true };
  a.annotations = [base, base];
  const local = { ...base, comment: "comment", color: "#ffd400", body: "old" };
  const result = api.mergeMarks([a], [local]);
  assert.equal(result.length, 1);
  assert.equal(result[0].original, "original");
  assert.equal(result[0].body, "source");
  assert.equal(result[0].comment, "comment");
  assert.equal(base.comment, "original");
});
test("graphs distinguish explicit relations from grouped references and comparisons retain citations", () => {
  const a = item("first"),
    b = item("second", true);
  assert.equal(api.graph([a, b], "[@first; @second]")[0].explicit, false);
  a.related = [b.uri];
  assert.equal(api.graph([a, b], "")[0].explicit, true);
  a.cites = ["second"];
  assert.ok(
    api.graph([a, b], "").some((edge) => edge.directed && edge.b === b),
  );
  const md = api.comparison([a, b]);
  assert.deepEqual(
    api.parse(md).flatMap((x) => x.keys),
    ["first", "second"],
  );
  assert.ok(md.includes("Study \\| first"));
});
test("table extraction guards merged cells and keeps units and escaped separators", () => {
  const table = new JSDOM(
    "<table><tr><th>m<sup>2</sup></th><th>X</th></tr><tr><td>12.5</td><td>a|b</td></tr></table>",
  ).window.document.querySelector("table");
  const md = api.tableMarkdown(table);
  assert.ok(md.includes("12.5") && md.includes("a\\|b") && md.includes("m²"));
  table.rows[0].cells[0].colSpan = 2;
  assert.equal(api.tableMarkdown(table), undefined);
});
test("portable copy excludes private data, detects collisions and does not change inputs", () => {
  const a = item("one"),
    b = item("two", true);
  Object.assign(a.csl, {
    abstract: "personal",
    publisher: "C:\\Users\\Me",
    note: "hidden",
    DOI: "10.1/test",
    editor: [{ given: "B", path: "private" }],
  });
  const rows = api.portableRows([a, b]),
    text = JSON.stringify({ version: 1, records: rows });
  assert.doesNotMatch(text, /private|Users|personal|hidden/);
  assert.equal(api.readPortable(text)[0].data.URL, "https://example.org/study");
  assert.throws(() =>
    api.readPortable(
      JSON.stringify({ version: 1, records: [rows[0], rows[0]] }),
    ),
  );
  assert.throws(() => api.reconcile([], [rows[0], rows[0]]));
  const changed = [{ ...rows[0], origin: "other" }];
  assert.equal(api.reconcile(rows, changed).conflicts.length, 1);
  assert.deepEqual(api.reconcile(rows, changed).rows, rows);
  assert.equal(
    api.reconcile(rows, changed, new Map([["one", true]])).rows[0].origin,
    "other",
  );
  assert.equal(rows[0].origin, "one");
});
test("mobile build loads, searches, cites and renders offline without any Node or desktop module", async () => {
  const module = { exports: {} },
    commands = {},
    events = {};
  const { window } = new JSDOM(
    "<main><p>[@one]</p><p>::: {#refs}\n:::</p></main>",
  );
  window.HTMLElement.prototype.setText = function (text) {
    this.textContent = text;
  };
  let dialog, processor;
  class TFile {}
  const host = {
    Platform: { isMobile: true, isMobileApp: true },
    getLanguage: () => "en",
    TFile,
    Plugin: class {},
    SuggestModal: class {
      open() {
        dialog = this;
      }
    },
  };
  vm.runInNewContext(fs.readFileSync("dist/zotwrite/main.js", "utf8"), {
    module,
    require: (key) => {
      assert.equal(key, "obsidian");
      return host;
    },
    atob,
    TextDecoder,
    TextEncoder,
    console,
    URL,
    window,
    document: window.document,
  });
  const p = new module.exports.default(),
    file = new TFile(),
    note = "[@one]\n\n::: {#refs}\n:::";
  let data = JSON.stringify({
    version: 1,
    records: api.portableRows([item("one")]),
  });
  p.app = {
    workspace: { activeEditor: { file } },
    vault: {
      on: (n, cb) => (events[n] = cb),
      getFileByPath: () => file,
      read: async () => data,
      cachedRead: async () => note,
    },
  };
  p.addCommand = (c) => (commands[c.id] = c);
  p.addRibbonIcon = p.registerEvent = () => {};
  p.registerMarkdownPostProcessor = (cb) => (processor = cb);
  await p.onload();
  let tx;
  commands["offline-cite"].editorCallback({
    getValue: () => "",
    getCursor: () => ({ line: 0, ch: 0 }),
    offsetToPos: () => ({ line: 0, ch: 0 }),
    transaction: (x) => (tx = x),
  });
  const hits = dialog.getSuggestions("gray 2025");
  assert.equal(hits.length, 1);
  dialog.onChooseSuggestion(hits[0]);
  assert.equal(
    tx.changes.map((c) => c.text).join(""),
    "[@one]" + api.refsSuffix(""),
  );
  const root = window.document.querySelector("main");
  await processor(root, { sourcePath: "note.md" });
  assert.doesNotMatch(root.textContent, /@one|#refs/);
  assert.match(root.textContent, /Study/);
  assert.equal(
    api.bind([item("one")]).get(api.parse(tx.changes[0].text)[0].keys[0]).cite,
    "one",
  );
});
