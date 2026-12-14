const test = require("node:test"),
  assert = require("node:assert/strict");
const { JSDOM } = require("jsdom"),
  api = require("../dist/api.cjs");
test("cover page never shifts printed numbering without evidence", () => {
  const pages = [0, 1, 2, 3, 4].map((i) => ({
    number: i + 1,
    text: i ? "Running title " + (200 + i) + "\nBody" : "Cover",
  }));
  assert.equal(api.printed(pages[0], "201-204", pages), undefined);
  assert.equal(api.printed(pages[2], "201-204", pages), "202");
  assert.equal(
    api.printed({ number: 2, label: "2", text: "" }, "", []),
    undefined,
  );
});
test("inline and block TeX and an equation number remain separate", () => {
  assert.equal(api.formula("\\(\\Delta x\\)").md, "$\\Delta x$");
  const eq = api.formula("\\[x^2\\tag{2.1}\\]").md;
  const txt = api.wordInput(eq, new Map(), "delivery").text;
  assert.ok(txt.includes("$$x^2$$ (2.1)"));
});
test("unknown keys are reported instead of silently dropped", () => {
  assert.throws(() => api.wordInput("[@missing]", new Map(), "delivery"));
});
test("a unique translated paragraph needs independent evidence", () => {
  const { window } = new JSDOM('<div class="zs-article"></div>');
  global.document = window.document;
  const root = document.querySelector("div");
  const anchors = '<a href="#ref-13">13</a> <a href="#ref-14">14</a>';
  api.renderHtml(root, "<p>Перевод " + anchors + "</p>", "a");
  const html = "<p>Original " + anchors + "</p>";
  assert.ok(api.originalBlock(root.firstChild, html).startsWith("Original"));
  assert.equal(api.originalBlock(root.firstChild, html + html), undefined);
});
test("reconstruct equations only where both text boundaries match", () => {
  const { window } = new JSDOM();
  global.document = window.document;
  const left = "The following expression describes the measured signal ",
    right = " in the second phase of the experiment.";
  const html =
    "<p>" + left + '<span data-z2m-tex="\\(x^2\\)"></span>' + right + "</p>";
  assert.equal(
    api.restoreMath(left + "x2" + right, html, (s) => s),
    left + "$x^2$" + right,
  );
  assert.equal(
    api.restoreMath(left + "x2" + right, html + html, (s) => s),
    undefined,
  );
});
test("an active Zotero WAL is read from memory without touching the original", async () => {
  const { DatabaseSync } = require("node:sqlite"),
    fs = require("fs"),
    path = require("path"),
    os = require("os");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "science-")),
    file = path.join(dir, "example.db");
  const db = new DatabaseSync(file);
  try {
    db.exec(
      "PRAGMA journal_mode=WAL; CREATE TABLE example (name TEXT); INSERT INTO example VALUES ('trial')",
    );
    const bytes = api.snapshot(
      fs.readFileSync(file),
      fs.readFileSync(file + "-wal"),
    );
    const SQL = await require("sql.js")(),
      copy = new SQL.Database(bytes);
    assert.equal(
      copy.exec("SELECT name FROM example")[0].values[0][0],
      "trial",
    );
    copy.close();
  } finally {
    db.close();
    fs.unlinkSync(file);
    fs.rmdirSync(dir);
  }
});
