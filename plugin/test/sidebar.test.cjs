const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const api = require("../dist/api.cjs");
test.before(api.initDesktop);
const { buildSync } = require("esbuild");
const vm = require("node:vm");

test("translation labels distinguish a matching PDF key from unrelated source tags", () => {
  const html = (path) => ({ kind: "html", lang: "RU", path });
  const files = [
    { kind: "pdf", key: "Z1234567" },
    html("translation.html"),
    html("article [SRC Z1234567].html"),
    html("other [SRC Z9999999].html"),
    html("folder [SRC Z1234567]/third.html"),
  ];
  assert.deepEqual(api.versionLabels({ files }), [
    "PDF",
    "HTML RU · 1",
    "HTML RU · PDF",
    "HTML RU · 2",
    "HTML RU · 3",
  ]);
});

function domHelpers(window) {
  const el = window.HTMLElement.prototype;
  el.empty = function () {
    this.replaceChildren();
  };
  el.addClass = function (cls) {
    this.classList.add(cls);
  };
  el.setText = function (text) {
    this.textContent = text;
  };
  el.createEl = function (tag, opts = {}) {
    const node = this.ownerDocument.createElement(tag);
    node.className = typeof opts === "string" ? opts : opts.cls || "";
    if (opts.text) node.textContent = opts.text;
    if (opts.type) node.type = opts.type;
    if (opts.placeholder) node.placeholder = opts.placeholder;
    for (const [k, v] of Object.entries(opts.attr || {}))
      node.setAttribute(k, v);
    this.append(node);
    return node;
  };
  el.createDiv = function (opts) {
    return this.createEl("div", opts);
  };
  el.createSpan = function (opts) {
    return this.createEl("span", opts);
  };
}
function example() {
  const folders = {
    "Моя библиотека": [
      { name: "Методы / Анализ", path: "1" },
      { name: "Статьи", path: "1 / 2" },
      { name: "Статьи", path: "3" },
    ],
    Группа: [],
  };
  const items = Array.from({ length: 44 }, (_, i) => ({
    key: "SECRET" + i,
    cite: "KEY" + i,
    library: i === 43 ? "Группа" : "Моя библиотека",
    folders: i === 43 ? [] : i === 42 ? ["3"] : i === 41 ? ["1"] : ["1 / 2"],
    files: [
      { kind: "pdf", key: "file" + i, path: "D:/foo.pdf" },
      { kind: "html", lang: "RU", key: "ru" + i, path: "D:/translation.html" },
    ],
    csl: {
      title: i ? "Работа " + i : "<i>Данные</i> &amp; методы",
      author: [
        { family: "Иванов", given: "Алексей Петрович" },
        { literal: "Исследовательская группа" },
      ],
      issued: { "date-parts": [[2025]] },
      "container-title": "Вестник исследований",
    },
    search: i ? "работа " + i : "данные методы",
  }));
  return { folders, items };
}
test("sidebar selects nested and same-name collections, retains filters and opens or cites the selected item", async () => {
  const { window } = new JSDOM("<section class='view-content'></section>");
  domHelpers(window);
  const root = window.document.querySelector("section");
  const host = {
    ItemView: class {
      async open() {
        await this.onOpen();
      }
      constructor() {
        this.contentEl = root;
      }
    },
    setIcon: (el, id) => (el.dataset.icon = id),
  };
  const code = buildSync({
    stdin: {
      contents:
        'export * from "./src/sidebar"; export {setLanguage} from "./src/i18n";',
      resolveDir: process.cwd(),
    },
    bundle: true,
    external: ["obsidian"],
    format: "cjs",
    write: false,
  }).outputFiles[0].text;
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module,
    require: (key) => {
      assert.equal(key, "obsidian");
      return host;
    },
  });
  const { LibraryView, setLanguage } = module.exports;
  setLanguage("ru");
  const events = [];
  const plugin = {
    catalog: example(),
    note: () => ({}),
    insert: (_, item) => events.push(item.key),
    open: async (_, mark) => events.push(mark.attachment),
    openSource: (item) => events.push(item.cite),
    actions: { reload: () => events.push("reload") },
  };
  const view = new LibraryView({}, plugin);
  await view.open();
  const get = (sel) => root.querySelector(sel);
  const all = (sel) => Array.from(root.querySelectorAll(sel));
  const folder = (title) => get('.zs-folder[title="' + title + '"]');
  assert.equal(all(".zs-result").length, 40);
  get(".zs-more").click();
  assert.equal(all(".zs-result").length, 44);
  view.refresh();
  assert.equal(all(".zs-result").length, 44);
  folder("Моя библиотека").click();
  folder("Методы / Анализ").click();
  assert.match(get(".zs-library-line").textContent, /42/);
  assert.equal(get(".zs-split-count").textContent, "1 + 41");
  assert.match(get(".zs-split-count").title, /Всего · 42/);
  assert.deepEqual(
    all(".zs-group-title").map((e) => e.textContent),
    ["В этой коллекции · 1", "Статьи · 41"],
  );
  assert.equal(get(".zs-result .zs-title").textContent, "Работа 41");
  get(".zs-direct input").click();
  assert.equal(all(".zs-result").length, 1);
  get(".zs-direct input").click();
  all('[title="Статьи"].zs-folder')[0].click();
  get(".zs-scope").click();
  assert.equal(
    get(".zs-scope").title,
    "Моя библиотека › Методы / Анализ › Статьи",
  );
  assert.equal(get(".zs-scope .zs-folder-name").textContent, "Статьи");
  get(".zs-scope").click();
  const input = get('input[type="search"]');
  input.value = "данные";
  input.dispatchEvent(new window.Event("input"));
  await new Promise((resolve) => window.setTimeout(resolve, 130));
  view.refresh();
  assert.equal(all(".zs-result").length, 1);
  assert.equal(get(".zs-title").textContent, "Данные & методы");
  assert.match(get(".zs-authors").textContent, /Иванов А. П./);
  assert.equal(get(".zs-year").textContent, "2025");
  assert.doesNotMatch(root.textContent, /SECRET|KEY|D:|<i>/);
  assert.equal(get('.zs-folder[aria-pressed="true"]').title, "Статьи");
  assert.equal(
    get('.zs-folder[aria-pressed="true"]').closest("[hidden]"),
    null,
  );
  get(".zs-title").click();
  all(".zs-formats button")[1].click();
  get(".zs-cite-button").click();
  get(".zs-library-search button").click();
  assert.deepEqual(events, ["KEY0", "ru0", "SECRET0", "reload"]);
  input.value = "";
  all('[title="Статьи"].zs-folder')[1].click();
  assert.equal(get(".zs-title").textContent, "Работа 42");
  folder("Группа").click();
  assert.equal(get(".zs-title").textContent, "Работа 43");
  folder("Моя библиотека").click();
  input.focus();
  const key = (key, shiftKey = false) =>
    input.dispatchEvent(new window.KeyboardEvent("keydown", { key, shiftKey }));
  for (let i = 0; i < 40; i++) key("ArrowDown");
  assert.equal(all(".zs-result").length, 43);
  assert.equal(get(".is-current .zs-title").textContent, "Работа 40");
  input.value = "работа";
  input.dispatchEvent(new window.Event("input"));
  key("ArrowDown");
  assert.equal(get(".is-current .zs-title").textContent, "Работа 2");
  assert.equal(get(".zs-key-hint").hidden, false);
  key("Enter");
  key("Enter", true);
  assert.deepEqual(events.slice(-2), ["KEY2", "SECRET2"]);
  key("ArrowUp");
  assert.equal(get(".is-current .zs-title").textContent, "Работа 1");
  input.value = "работа 43";
  input.dispatchEvent(new window.Event("input"));
  key("Enter");
  assert.equal(all(".zs-result").length, 0);
  assert.equal(events.at(-1), "SECRET2");
  all(".zs-empty button")[1].click();
  assert.equal(get(".is-current .zs-title").textContent, "Работа 43");
  input.value = "нет такой статьи";
  input.dispatchEvent(new window.Event("input"));
  key("Enter");
  get(".zs-empty button").click();
  assert.equal(input.value, "");
  input.blur();
  assert.equal(get(".zs-key-hint").hidden, true);
  assert.equal(get(".is-current"), null);
  get(".zs-scope").click();
  assert.equal(get(".zs-scope").getAttribute("aria-expanded"), "false");
  input.value = "unrelated search";
  view.reveal(plugin.catalog.items[40]);
  assert.equal(input.value, "");
  assert.equal(get(".zs-scope").getAttribute("aria-expanded"), "true");
  assert.equal(
    get(".zs-scope").title,
    "Моя библиотека › Методы / Анализ › Статьи",
  );
  assert.equal(
    get('.zs-folder[aria-pressed="true"]').closest("[hidden]"),
    null,
  );
  assert.equal(get("[aria-current=true] .zs-title").textContent, "Работа 40");
  assert.equal(all(".zs-result").length, 40);
  view.markOpened("SECRET3");
  assert.equal(all("[aria-current=true]").length, 1);
  assert.equal(get("[aria-current=true] .zs-title").textContent, "Работа 3");
  view.refresh();
  assert.equal(get("[aria-current=true] .zs-title").textContent, "Работа 3");
  await view.onClose();
  window.close();
});
test("display fields stay separate from original CSL data and omit placeholder values", () => {
  api.setLanguage("en");
  const item = example().items[0];
  item.csl.author.push({ family: "Li" }, { family: "Kim" });
  const before = JSON.stringify(item);
  const display = api.details(item);
  assert.match(display.authors, /et al\./);
  assert.match(display.full, /Kim/);
  assert.equal(JSON.stringify(item), before);
  assert.equal(
    api.details({ cite: "ABC123", csl: { title: "N/A" } }).title,
    "Untitled work",
  );
});

test("Zotero rows give distinct paths for duplicate names and literal separators", async () => {
  const fs = require("node:fs"),
    path = require("node:path"),
    os = require("node:os");
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "zotwrite-tree-"));
  const ini = path.join(folder, "profiles.ini"),
    db = path.join(folder, "zotero.sqlite"),
    prefs = path.join(folder, "prefs.js");
  try {
    fs.writeFileSync(ini, "[Profile0]\nName=default\nPath=.\nDefault=1\n");
    fs.writeFileSync(
      prefs,
      'user_pref("extensions.zotero.useDataDir", true);\nuser_pref("extensions.zotero.dataDir", ' +
        JSON.stringify(folder) +
        ");\n",
    );
    const sql = await require("sql.js")(),
      database = new sql.Database();
    database.run("CREATE TABLE example (name TEXT)");
    fs.writeFileSync(db, database.export());
    database.close();
    const catalog = await api.scan(
      async () => [
        [["ok"]],
        [],
        [
          [1, "user", null, null],
          [2, "group", "Group", 23],
        ],
        [
          [2, "Results", 1, 1],
          [1, "A / B", null, 1],
          [3, "Results", 1, 1],
          [4, "Results", null, 2],
        ],
        [
          [10, "AAAAAAAA", 1, "journalArticle"],
          [11, "BBBBBBBB", 1, "journalArticle"],
          [12, "CCCCCCCC", 2, "book"],
        ],
        [
          [10, "publicationTitle", "Journal X"],
          [10, "title", "Paper A"],
          [
            10,
            "extra",
            "DOI: 10.1234/old\nPMID: 456\nArticle Number: e778\nPrivate comment",
          ],
          [10, "DOI", "https://doi.org/10.1234/new"],
          [10, "date", "2020-03-00 March 2020"],
          [10, "accessDate", "2024-08-16 14:55:12"],
          [10, "journalAbbreviation", "J X"],
          [11, "title", "Paper B"],
        ],
        [],
        [
          [10, 2],
          [10, 1],
          [11, 3],
          [12, 4],
        ],
        [],
      ],
      "",
      "",
      folder,
    );
    const data = catalog.items.find((i) => i.id === 10).csl;
    assert.equal(data.type, "article-journal");
    assert.equal(data.DOI, "10.1234/new");
    assert.equal(data.number, "e778");
    assert.equal(data.PMID, "456");
    assert.equal(data["container-title-short"], "J X");
    assert.deepEqual(data.issued["date-parts"], [[2020, 3]]);
    assert.deepEqual(data.accessed["date-parts"], [[2024, 8, 16]]);
    assert.doesNotMatch(JSON.stringify(data), /Private comment/);
    const tree = api.collectionTree(catalog);
    const branch = tree.get("My library").children.get("1");
    assert.equal(branch.name, "A / B");
    assert.equal(branch.children.size, 2);
    assert.equal(branch.count, 2);
    assert.equal(tree.get("Group").count, 1);
    const scope = { library: "My library", path: "1 / 2", direct: false };
    assert.equal(
      api.queryLibrary(catalog, scope, "journal x results")[0].item.key,
      "AAAAAAAA",
    );
    assert.equal(api.queryLibrary(catalog, scope, "").length, 1);
  } finally {
    for (const name of [db, ini, prefs])
      if (fs.existsSync(name)) fs.unlinkSync(name);
    fs.rmdirSync(folder);
  }
});
