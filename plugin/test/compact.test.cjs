const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { JSDOM } = require("jsdom");
const { unzipSync } = require("fflate");
const api = require("../dist/api.cjs");
test.before(api.initDesktop);
const { window } = new JSDOM();
global.DOMParser = window.DOMParser;
global.XMLSerializer = window.XMLSerializer;
const base = fs.readFileSync("resources/reference.docx");
const record = {
  cite: "sample",
  aliases: [],
  key: "BOOK",
  id: 12,
  uri: "http://zotero.org/users/1/items/BOOK",
  files: [
    { key: "PDF", kind: "pdf", path: require("path").resolve("sample.pdf") },
  ],
  csl: { type: "book", id: "sample", title: "A & B <example>" },
};
const items = api.bind([record]);
const input = {
  base,
  template: base,
  locale: fs.readFileSync("resources/ru.xml", "utf8"),
  style: fs.readFileSync("resources/default.csl", "utf8"),
  images: {
    "image0.png": new Blob([
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+X6WnGQAAAABJRU5ErkJggg==",
        "base64",
      ),
    ]),
  },
};
const text =
  "# Title\n\n> Наука **test** $a<b$ and $x^2$.\n\n$$\\frac{x}{y}$$\n\n[@sample, p. 102] · [PDF](obsidian://zotwrite-fragment?item=BOOK&attachment=PDF&page=2)\n\n![Test](image0.png)\n\n| Left | Right |\n|--|--|\n|12|23|\n\n" +
  api.refsBlock();
for (const profile of ["editing", "local", "delivery"])
  test("Compact DOCX " + profile, async () => {
    const data = await api.compactDocx({
      ...input,
      ...api.wordInput(text, items, profile),
    });
    const z = unzipSync(new Uint8Array(data.bytes));
    const get = (k) => Buffer.from(z[k]).toString();
    for (const k of Object.keys(z).filter((k) => /\.(xml|rels)$/.test(k)))
      assert.equal(
        new DOMParser()
          .parseFromString(get(k), "application/xml")
          .querySelector("parsererror"),
        null,
        k,
      );
    const xml = get("word/document.xml");
    const rels = get("word/_rels/document.xml.rels");
    assert.deepEqual(data.warnings, []);
    assert.match(xml, /A &amp; B &lt;example&gt;/);
    assert.match(xml, /<m:sSup>/);
    assert.match(xml, /<m:f>/);
    assert.match(xml, /a&lt;b/);
    assert.match(xml, /w:val="Heading1"/);
    assert.match(xml, /w:val="BlockText"/);
    assert.match(xml, /<w:tbl>/);
    assert.match(xml, /<w:drawing>/);
    assert.ok(z["word/media/image0.png"]);
    assert.equal(rels.includes("file:///"), profile === "local");
    assert.equal(rels.includes("sample.pdf#page=2"), profile === "local");
    assert.ok(!rels.includes("example.com"));
    assert.ok(!xml.includes(":::"));
    if (profile === "editing") {
      assert.match(xml, /ZOTERO_ITEM CSL_CITATION/);
      assert.match(xml, /ZOTERO_BIBL/);
      const target = new DOMParser()
        .parseFromString(xml, "application/xml")
        .getElementsByTagNameNS("*", "instrText")[0].textContent;
      const item = JSON.parse(target.split("CSL_CITATION ")[1])
        .citationItems[0];
      assert.equal(item.locator, "102");
      assert.equal(item.uris[0], record.uri);
      assert.match(get("docProps/custom.xml"), /ZOTERO_PREF_2/);
    } else {
      assert.match(xml, /w:anchor="zw_ref_1"/);
      assert.match(xml, /w:name="zw_ref_1"/);
      assert.ok(!xml.includes("ZOTERO_ITEM"));
    }
    if (profile === "delivery") {
      const extra = { name: "cover", bytes: new Uint8Array(data.bytes) };
      const joined = await api.joinDocx(extra.bytes, {
        before: [extra],
        after: [extra],
        styles: "own",
      });
      assert.equal(
        (
          Buffer.from(unzipSync(joined)["word/document.xml"])
            .toString()
            .match(/A &amp; B/g) || []
        ).length,
        3,
      );
    }
  });
test("unsupported TeX is preserved with a warning", async () => {
  const data = await api.compactDocx({
    ...input,
    ...api.wordInput("$\\notARealCommand{z}$", items, "delivery"),
  });
  assert.equal(data.warnings.length, 1);
  assert.match(
    Buffer.from(
      unzipSync(new Uint8Array(data.bytes))["word/document.xml"],
    ).toString(),
    /notARealCommand/,
  );
});

test("journal metadata, web access, DOI and publication text", async () => {
  const paper = {
    ...record,
    csl: {
      ...record.csl,
      type: "article-journal",
      "container-title": "Journal X",
      volume: "3",
      issue: "6",
      page: "102-111",
      DOI: "10.1234/abc",
      URL: "https://journal.example/reader",
      issued: { "date-parts": [[2025]] },
    },
  };
  const site = {
    ...record,
    cite: "web",
    csl: {
      id: "web",
      type: "webpage",
      title: "Real site",
      URL: "https://example.org",
      accessed: { "date-parts": [[2025, 2, 7]] },
    },
  };
  const style = fs.readFileSync("resources/publication.csl", "utf8");
  const ref = "obsidian://zotwrite-fragment?item=BOOK&attachment=PDF&page=2";
  const md =
    "> Source \\[[7](" +
    ref +
    ")\\]\n\n[@sample, p. 103] · [HTML · перевод](" +
    ref +
    ") · [PDF · лист 2](" +
    ref +
    ") [лист 3](" +
    ref +
    ")\n\nSee [@web]. [web link](https://external.example/)\n\n" +
    api.refsBlock();
  const snapshot = api.wordInput(md, api.bind([paper, site]), "delivery");
  const data = await api.compactDocx({ ...input, ...snapshot, style });
  const files = unzipSync(new Uint8Array(data.bytes));
  const xml = Buffer.from(files["word/document.xml"]).toString(),
    rels = Buffer.from(files["word/_rels/document.xml.rels"]).toString();
  assert.match(xml, /Journal X\. 2025\. Т\. 3\. № 6\. С\. 102.111\. DOI/);
  assert.match(xml, /07\.02\.2025/);
  assert.match(xml, /Source \[7\]/);
  assert.match(xml, /w:anchor="zw_ref_/);
  assert.match(rels, /https:\/\/doi\.org\/10\.1234\/abc/);
  assert.match(rels, /https:\/\/external\.example/);
  assert.doesNotMatch(
    xml + rels,
    /obsidian:|HTML ·|лист 3|journal\.example|@sample|file:\/\/|ZOTERO_ITEM/,
  );
});
