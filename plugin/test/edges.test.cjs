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
  assert.equal(txt.trim(), "$$x^2\\qquad\\text{(2.1)}$$");
  assert.equal(
    api.wordInput(api.mdQuote(eq), new Map(), "delivery").text,
    "> " + txt.trim(),
  );
});
test("a detached HTML equation number stays with the quoted equation", () => {
  const { window } = new JSDOM("<div></div>");
  const root = window.document.querySelector("div");
  api.renderHtml(
    root,
    '<p><span data-z2m-tex="\\[a > b\\]"></span><span data-z2m-tex="\\[(1)\\]"></span></p>',
    "math",
  );
  const r = window.document.createRange();
  r.selectNodeContents(root);
  const quote = api.mdQuote(api.serialize(r));
  assert.equal(quote, "> $$a > b\\tag{1}$$");
  assert.equal(
    api.wordInput(quote, new Map(), "delivery").text,
    "> $$a > b\\qquad\\text{(1)}$$",
  );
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
test("translated paragraphs require consistent landmarks, even after leading inserts", () => {
  const { window } = new JSDOM('<div class="zs-article"></div>');
  const root = window.document.querySelector("div");
  const a = '<p><a href="#ref-13">13</a></p>',
    b = '<p><a href="#ref-14">14</a></p>';
  api.renderHtml(root, a + "<p>Пример на русском языке</p>" + b, "ru");
  const p = root.children[1],
    mid = "<p>English language example</p>";
  assert.equal(
    api.originalBlock(p, "<p>Title</p>" + a + mid + b),
    "English language example",
  );
  for (const s of [
    a + mid,
    a + mid + mid + b,
    a + mid + "<p>extra</p>" + b,
    b + mid + a,
    a + mid.replace("example", "version 23") + b,
  ])
    assert.equal(api.originalBlock(p, s), undefined);
});
test("PDF text gaps require two unique, ordered boundaries within adjacent pages", () => {
  const left =
      "The authors studied the first significant patterns and found the following ",
    right =
      " with a significant benefit in this investigation of the remaining samples.";
  const text = left + "noise" + right;
  const ix = {
    attachment: "pdf",
    pages: [{ ...api.pageText([{ str: text }]), number: 1 }],
  };
  assert.equal(api.findParagraph(left + right, [ix]).page, 1);
  assert.equal(api.findParagraph(left + right, [ix, ix]), undefined);
  const spread = {
    ...ix,
    pages: [left + " running title ", right].map((str, i) => ({
      ...api.pageText([{ str }]),
      number: i + 1,
      label: String(101 + i),
    })),
  };
  const hit = api.findParagraph(left + right, [spread], "101-102");
  assert.equal(hit.end, 2);
  assert.equal(hit.locator, "101–102");
  assert.equal(hit.firstStop, left.trimEnd().length);
  assert.equal(hit.endStart, 1);
  assert.equal(
    api.findParagraph(left + right, [
      {
        ...spread,
        pages: [
          spread.pages[0],
          { ...api.pageText([{ str: "unrelated" }]), number: 2 },
          { ...spread.pages[1], number: 3 },
        ],
      },
    ]),
    undefined,
  );
});
test("reconstruct equations only where both text boundaries match", () => {
  const { window } = new JSDOM();
  global.document = window.document;
  const left = "The following expression describes the measured signal ",
    right = " in the second phase of the experiment.";
  const html =
    "<p>" + left + '<span data-z2m-tex="\\(x^2\\)"></span>' + right + "</p>";
  assert.equal(
    api.restoreMath(left + "x2" + right, html, (s) => s, window.document),
    left + "$x^2$" + right,
  );
  assert.equal(
    api.restoreMath(
      left + "x2" + right,
      html + html,
      (s) => s,
      window.document,
    ),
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

test("internal HTML links frame the visible target, restart on repeat and preserve citation marks", () => {
  const { window } = new JSDOM("<main></main>");
  const root = window.document.querySelector("main");
  const calls = [];
  window.HTMLElement.prototype.scrollIntoView = function () {
    calls.push(this);
  };
  let timer = 0;
  const pending = new Map();
  window.setTimeout = (fn) => {
    pending.set(++timer, fn);
    return timer;
  };
  window.clearTimeout = (id) => pending.delete(id);
  const image = '<img id="image" src="data:image/png;base64,QQ==">';
  api.renderHtml(
    root,
    `
    <p><a href="#fig-2">Figure 2</a><a href="#image">Image</a>
    <a href="#table">Table</a><a href="#eq%201">Equation</a>
    <a href="#ref-1">1</a><a href="#bad%">Broken</a></p>
    <div id="fig-2">${image}<p>Caption</p></div>
    <figure><a name="legacy"></a><figcaption>Caption</figcaption></figure>
    <table id="table"><tr><td>42</td></tr></table>
    <div id="eq 1">x + y</div>
    <ul><li><a id="ref-1"></a>Reference text</li></ul>
    <a href="#legacy">Figure 3</a>`,
    "source",
  );
  const original = root.textContent;
  const [fig, img, table, eq, ref, broken, legacy] =
    root.querySelectorAll(".zs-jump");
  const click = (link, target) => {
    link.click();
    assert.equal(calls.at(-1), target);
    assert.deepEqual([...root.querySelectorAll(".zs-jump-target")], [target]);
    assert.equal(pending.size, 1);
  };
  const block = root.querySelector("img").parentElement;
  block.classList.add("zs-hit");
  click(fig, block);
  const loaded = () =>
    root.querySelector("img").dispatchEvent(new window.Event("load"));
  loaded();
  assert.equal(calls.length, 2);
  assert.equal(calls.at(-1), block);
  click(fig, block);
  root.dispatchEvent(new window.Event("wheel"));
  loaded();
  assert.equal(calls.length, 3);
  click(img, root.querySelector("img"));
  click(table, root.querySelector(".zs-table"));
  click(eq, root.querySelector(".zs-table").nextElementSibling);
  click(ref, root.querySelector("li"));
  click(legacy, root.querySelector("figure"));
  broken.click();
  loaded();
  assert.equal(calls.length, 8);
  pending.get(timer)();
  assert.equal(root.querySelector(".zs-jump-target"), null);
  assert.ok(block.classList.contains("zs-hit"));
  assert.equal(root.textContent, original);
  window.close();
});
