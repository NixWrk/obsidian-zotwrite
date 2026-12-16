const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("fs");
const { JSDOM } = require("jsdom"),
  { unzipSync } = require("fflate"),
  api = require("../dist/api.cjs");
test.before(api.initDesktop);
const item = {
  cite: "example",
  aliases: [],
  key: "BOOK",
  uri: "http://zotero.org/users/1/items/BOOK",
  id: 12,
  csl: {
    type: "book",
    id: "example",
    title: "Example book",
    author: [{ family: "Test" }],
  },
  files: [
    { key: "PDF", kind: "pdf", path: require("path").resolve("example.pdf") },
  ],
};
const items = api.bind([item]),
  style = fs.readFileSync("resources/default.csl", "utf8");
const src =
  "> Example $a^2$.\n\n[@example, с. 127] · [PDF](obsidian://science-fragment?vault=Demo&item=BOOK&attachment=PDF&page=5)" +
  api.refsBlock();
test("new ZotWrite links and previous Science links resolve to the same PDF", () => {
  const href = api.link("Demo", "BOOK", { attachment: "PDF", page: 5 });
  assert.match(href, /^obsidian:\/\/zotwrite-fragment\?/);
  const updated = src.replace("science-fragment", "zotwrite-fragment");
  for (const note of [src, updated]) {
    assert.ok(api.hasFragment(note));
    assert.match(
      api.wordInput(note, items, "local").text,
      /example\.pdf#page=5/,
    );
    for (const mode of ["delivery", "editing"]) {
      const out = api.wordInput(note, items, mode).text;
      assert.doesNotMatch(out, /obsidian:|· \[PDF/);
      assert.ok(
        out.includes(
          mode === "delivery"
            ? "Example $a^2$ [@example, p. 127]."
            : "Example $a^2$. [@example, p. 127]",
        ),
      );
      assert.match(api.wordInput(note, items, mode, true).text, /obsidian:/);
    }
  }
});
test("CSL rendered, code and metadata ignored", () => {
  const cites = api.parse("---\ntitle: [@bad]\n---\n\x60[@bad]\x60\n" + src);
  assert.equal(cites.length, 1);
  const result = api.renderCitations(
    cites,
    items,
    style,
    fs.readFileSync("resources/ru.xml", "utf8"),
  );
  assert.match(result.labels.get(cites[0].raw), /127/);
  assert.match(result.bibliography.get("example"), /Example book/);
});
test("HTML tables, math, images, anchors, safety", () => {
  const { window } = new JSDOM("<main></main>");
  global.document = window.document;
  const root = document.querySelector("main");
  const { refs } = api.renderHtml(
    root,
    '<p onclick="evil()">Пример <span data-z2m-tex="\\(x_{\\rm max}\\)">incorrect</span> <a href="#ref-10">[10]</a>.</p><script>bad()</script><img src="https://invalid"><img src="data:image/png;base64,QQ=="><table><tr><td colspan="3">2</td></tr></table><p id="ref-10">Record</p>',
    "HTML",
  );
  assert.equal(root.querySelector("td").colSpan, 3);
  assert.equal(root.querySelectorAll("img").length, 1);
  assert.equal(root.querySelector("script,[onclick]"), null);
  const range = document.createRange();
  range.selectNodeContents(root.querySelector("p"));
  const text = api.serialize(range, (s) =>
    api.linkNumbers(s, "Demo", "BOOK", refs),
  );
  assert.ok(text.includes("$x_{\\mathrm{max}}$"), text);
  assert.ok(text.includes("ref=ref-10"));
  assert.equal(api.linkNumbers("[90]", "Demo", "BOOK", refs), "\\[90\\]");
  assert.ok(!text.includes("incorrect"));
});
test("unique multi-page match only, ambiguous match and short strings fail closed", () => {
  const a = "Long distinctive scientific article about substances",
    b = "the second half has no overlap with other text";
  const ix = {
    attachment: "A",
    pages: [a, b].map((s, i) => ({
      number: i + 1,
      label: String(i + 127),
      ...api.pageText([{ str: s }]),
    })),
  };
  assert.equal(api.findPage(a + " " + b, [ix]).locator, "127–128");
  assert.equal(api.findPage(a, [ix, ix]), undefined);
  assert.equal(api.findPage("Long", [ix]), undefined);
  assert.equal(api.completeCitation("a", "aa", "new", 0), undefined);
});
for (const profile of ["delivery", "local", "editing"])
  test("Pandoc WASM " + profile, async () => {
    const input = api.wordInput(src, items, profile);
    const data = await api.convert({
      ...input,
      style,
      template: fs.readFileSync("resources/reference.docx"),
      lua: fs.readFileSync("resources/live.lua", "utf8"),
      wasm: fs.readFileSync("../node_modules/pandoc-wasm/src/pandoc.wasm"),
    });
    const zip = unzipSync(new Uint8Array(data.bytes));
    const xml = Buffer.from(zip["word/document.xml"]).toString(),
      rels = Buffer.from(zip["word/_rels/document.xml.rels"]).toString();
    assert.ok(xml.includes("m:oMath"));
    assert.ok(xml.includes("127"));
    if (profile === "editing") {
      const settings = Buffer.from(zip["docProps/custom.xml"]).toString();
      assert.match(settings, /ZOTERO_PREF_1/);
      assert.match(settings, /ZOTERO_PREF_2/);
      assert.match(settings, /gost-r-7-0-5-2008-numeric-alphabetical/);
      assert.ok(xml.includes("ZOTERO_ITEM CSL_CITATION"));
      assert.ok(xml.includes("ZOTERO_BIBL"));
      assert.match(xml, /"locator":"127"/);
      assert.ok(xml.includes("zotero.org/users/1/items/BOOK"));
    } else {
      assert.ok(xml.includes("Example book"));
      assert.ok(xml.includes('w:anchor="ref-example"'));
    }
    assert.equal(rels.includes("file:///"), profile === "local");
    assert.equal(rels.includes("example.pdf#page=5"), profile === "local");
    assert.deepEqual(data.warnings, []);
    if (profile === "delivery") {
      const { window } = new JSDOM();
      global.DOMParser = window.DOMParser;
      global.XMLSerializer = window.XMLSerializer;
      const extra = { name: "Front", bytes: new Uint8Array(data.bytes) };
      const joined = await api.joinDocx(extra.bytes, {
        before: [extra],
        after: [extra],
        styles: "own",
      });
      const doc = Buffer.from(
        unzipSync(joined)["word/document.xml"],
      ).toString();
      assert.equal((doc.match(/Example book/g) || []).length, 3);
    }
  });

test("citations return to the exact source attachment and the bibliography uses the first linked passage", () => {
  const record = {
    ...item,
    aliases: ["previous"],
    files: [
      ...item.files,
      { key: "RU", kind: "html" },
      { key: "EN", kind: "html" },
    ],
  };
  const records = api.bind([record]);
  const link = (m) => " · [File](" + api.link("Demo", record.key, m) + ")";
  const html = {
    attachment: "RU",
    layout: "1",
    selection: "7,24",
    digest: "hash",
    documentId: "d",
    blocks: "b-1,b-2",
  };
  const pdf = {
    attachment: "PDF",
    page: 4,
    selection: "10,21",
    pdfHash: "verified",
  };
  const md = [
    "[@example]",
    "\u0060[@example]" + link(pdf) + "\u0060",
    "[@previous]" + link(html) + link({ attachment: "EN" }) + link(pdf),
    "[@example, p. 4]" + link(pdf),
  ].join("\n\n");
  assert.deepEqual(api.citedMark(md, record, records, "Demo"), html);
  assert.deepEqual(
    api.citedMark(md, record, records, "Demo", md.lastIndexOf("[@example")),
    pdf,
  );
  assert.equal(api.citedMark(md, record, records, "Demo", 0), undefined);
  assert.equal(api.citedMark(md, record, records, "Other"), undefined);
  assert.equal(
    api.citedMark(
      "[@example]" + link({ attachment: "outside" }),
      record,
      records,
      "Demo",
    ),
    undefined,
  );
  assert.equal(
    api.citedMark(
      "[@example] plain prose" + link(html),
      record,
      records,
      "Demo",
    ),
    undefined,
  );
  assert.equal(
    api.citedMark(
      "[@example]" + link(html).replace("BOOK", "other"),
      record,
      records,
      "Demo",
    ),
    undefined,
  );
  assert.deepEqual(
    api.citedMark(
      "[@example]" +
        link(html).replace("zotwrite-fragment", "science-fragment"),
      record,
      records,
      "Demo",
    ),
    html,
  );
});
