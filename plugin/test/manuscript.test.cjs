const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
const api = require("../dist/api.cjs"),
  { unzipSync } = require("fflate");
const { window } = new (require("jsdom").JSDOM)();
global.DOMParser = window.DOMParser;
global.XMLSerializer = window.XMLSerializer;
const style = fs.readFileSync("resources/default.csl", "utf8");
const ru = fs.readFileSync("resources/ru.xml", "utf8"),
  en = fs.readFileSync("resources/en.xml", "utf8"),
  template = fs.readFileSync("resources/reference.docx");
const paper = (cite, id, type = "article-journal") => ({
  cite,
  id,
  uri: "https://zotero.org/users/1/items/" + cite,
  aliases: [],
  csl: {
    id: cite,
    title: "Study " + cite,
    type,
    author: [{ family: cite }],
    issued: { "date-parts": [[2025]] },
    "container-title": "Journal",
    page: "12-42",
  },
});
const items = api.bind([
  paper("Lee", 1),
  paper("Smith", 2),
  paper("Book", 3, "book"),
  paper("Site", 4, "webpage"),
]);
test("Pandoc narrative, affixes, suppressed author, multi-ranges and punctuation", () => {
  const s =
    "As @Lee [pp. 12–14, 20, 34–40] noted [see -@Smith, fig. 2, for comparison; @Book]. @Lee.";
  const c = api.parse(s);
  assert.equal(c.length, 3);
  assert.equal(c[0].entries[0].mode, "author");
  assert.equal(c[0].pages[0], "12–14, 20, 34–40");
  assert.deepEqual(c[1].entries[0], {
    key: "Smith",
    mode: "suppress",
    prefix: "see",
    suffix: ", for comparison",
    kind: "figure",
    value: "2",
  });
  assert.equal(c[2].raw, "@Lee");
  for (const group of c)
    for (const lang of ["en", "ru"])
      assert.deepEqual(
        api.parse(api.formatGroup(group.entries, lang))[0].entries,
        group.entries,
      );
  assert.equal(
    api.parse(
      "me@domain.org `@Lee` $@Book$ <!-- @Lee --> [@Lee](https://a) [[@Smith]] [@fig:abc]",
    ).length,
    0,
  );
  assert.equal(api.validLocation("2, , 5"), false);
  assert.equal(api.validLocation("2.1, 3.2–3.4"), true);
  const labels = api.renderCitations(c, items, style, en, "en-US").labels;
  assert.match(labels.get(c[0].raw), /^Lee \[\d+, p\. 12/);
  assert.match(labels.get(c[1].raw), /for comparison/);
  assert.equal(
    api.parse("[@Lee, p. 12 see also]")[0].entries[0].suffix,
    "see also",
  );
});
test("profile overrides, typed requirements and advisory groups", () => {
  const profile = {
    ...api.defaults(),
    id: "a",
    lang: "en-US",
    template: "one.docx",
    doi: true,
    issue: true,
    web: true,
  };
  const base = {
    csl: "general",
    template: "base",
    journal: "a",
    journals: [profile],
  };
  const j = api.journalFor(base, {
    csl: "here",
    "reference-doc": "two.docx",
    lang: "ru",
  });
  assert.deepEqual(
    [j.lang, j.csl, j.template, j.doi],
    ["ru-RU", "here", "two.docx", true],
  );
  assert.equal(
    api.journalFor(base, { "zotwrite-journal": "default" }).csl,
    "general",
  );
  assert.equal(
    api.journalFor(base, { "zotwrite-journal": "lost" }).unknown,
    "lost",
  );
  const text =
    "[@Lee] · [HTML](obsidian://zotwrite-fragment?item=1)\n\n[@Book; @Site; @Lost]\n\n[@fig:bad] `[@ignored]`";
  const issues = api.audit(text, items, j).issues;
  for (const group of [
    "mandatory",
    "recommended",
    "lostRecord",
    "unconfirmed",
    "crossIssue",
  ])
    assert.ok(
      issues.some((i) => i.group === group),
      group,
    );
  assert.ok(
    issues.some(
      (i) => i.group === "mandatory" && i.detail.includes("publisher"),
    ),
  );
  assert.ok(
    issues.some((i) => i.group === "mandatory" && i.detail.includes("DOI")),
  );
  assert.equal(issues.filter((i) => i.group === "lostRecord").length, 1);
  for (const i of issues) assert.ok(text.slice(i.from, i.to).startsWith("[@"));
});
function move(text, dest) {
  const c = api.parse(text)[0];
  for (const d of api
    .moveCitation(text, c.from, c.to, c.raw, dest)
    .sort((a, b) => b.from - a.from))
    text = text.slice(0, d.from) + d.insert + text.slice(d.to);
  return text;
}
test("inline to footnote to endnote and back keeps comments and punctuation", () => {
  const note = "Result [@Smith, p. 12], then.";
  const foot = move(note, "footnote");
  assert.equal(
    foot.trim(),
    "Result [^zw-f-1], then.\n\n[^zw-f-1]: [@Smith, p. 12]",
  );
  const end = move(
    foot.replace(": [@", ": Compare [@").replace("12]\n", "12] below.\n"),
    "endnote",
  );
  assert.match(end, /\[\^zw-e-1\], then/);
  assert.equal(
    move(end, "inline").trim(),
    "Result Compare [@Smith, p. 12] below., then.",
  );
  assert.throws(() => move(foot + " [^zw-f-1]", "inline"));
});
const sample =
  "See [@fig:shape], [@eq:mass], [@tbl:values].\n\n{#fig:shape} Image\n\n{#tbl:values} Values\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n$$x^2$$ {#eq:mass}\n\n@Lee [p. 12, 16–18] wrote this.[^a] Compare.[^zw-e-1]\n\n[^a]: Source [see -@Smith, p. 31, for comparison].\n\n[^zw-e-1]: See [@Lee, fig. 2].\n\n## References\n\n::: {#refs}\n:::";
async function doc(text, profile = "delivery") {
  const input = {
    ...api.wordInput(text, items, profile, false, false, "en-US"),
    locale: en,
    style,
    template,
    base: template,
    images: {},
  };
  const out = await api.compactDocx(input);
  const z = unzipSync(new Uint8Array(out.bytes));
  const get = (n) => Buffer.from(z[n]).toString();
  for (const n of Object.keys(z).filter((n) => /\.(xml|rels)$/.test(n)))
    assert.equal(
      new DOMParser()
        .parseFromString(get(n), "application/xml")
        .querySelector("parsererror"),
      null,
      n,
    );
  return get;
}
for (const profile of ["editing", "delivery"])
  test(
    profile + " Word fields, bookmarks, footnotes, endnotes and CSL output",
    async () => {
      const get = await doc(sample, profile);
      const xml = get("word/document.xml"),
        foot = get("word/footnotes.xml"),
        end = get("word/endnotes.xml");
      assert.match(xml, /w:footnoteReference/);
      assert.match(xml, /w:endnoteReference/);
      assert.match(xml, /m:oMath/);
      assert.doesNotMatch(
        xml + foot + end,
        /\[\^|@Smith|\{#|Footnote Text|file:\/\/|obsidian:/,
      );
      assert.match(foot, /for comparison/);
      assert.match(end, /fig\./i);
      for (const k of ["fig", "tbl", "eq"]) {
        assert.match(xml, new RegExp("SEQ ZW" + k));
        assert.ok(xml.includes("REF zw_" + k + "_1 \\h"));
        assert.ok(xml.includes('w:name="zw_' + k + '_1"'));
      }
      assert.match(get("word/_rels/document.xml.rels"), /endnotes.xml/);
      assert.match(get("[Content_Types].xml"), /endnotes/);
      if (profile === "editing") {
        assert.match(get("docProps/custom.xml"), /en-US/);
        const fields = (s) =>
          [
            ...new DOMParser()
              .parseFromString(s, "application/xml")
              .getElementsByTagNameNS("*", "instrText"),
          ]
            .map((e) => e.textContent)
            .filter((s) => s.includes("CSL_CITATION"))
            .map((s) => JSON.parse(s.split("CSL_CITATION ")[1]));
        const row = fields(foot)[0].citationItems[0];
        assert.equal(row["suppress-author"], true);
        assert.equal(row.prefix.trim(), "see");
        assert.equal(row.suffix.trim(), ", for comparison");
        assert.equal(fields(end)[0].citationItems[0].label, "figure");
        assert.equal(fields(xml)[0].citationItems[0].locator, "12, 16–18");
        assert.equal(fields(xml)[0].citationItems[0]["suppress-author"], true);
        assert.match(xml, /ZOTERO_BIBL/);
      } else {
        assert.doesNotMatch(xml + foot + end, /ZOTERO_ITEM|ZOTERO_BIBL/);
        assert.match(foot, /w:anchor="zw_ref_2"/);
      }
    },
  );
test("cross references ignore code and reject ambiguous labels and orphaned notes", async () => {
  assert.equal(
    api
      .objects("`{#fig:skip}` {#fig:first} {#fig:second} [@fig:first]")
      .map.get("fig:second").number,
    2,
  );
  for (const bad of [
    "{#fig:a} {#fig:a}",
    "[@eq:missing]",
    "Text[^x]",
    "[^x]: Unused",
  ])
    await assert.rejects(() => doc(bad));
});

test("reference order follows the footnote marker and unavailable labels stay visible", () => {
  const text = "Note[^a]. Then [@Lee].\n\n[^a]: [@Smith].";
  assert.deepEqual(
    api.orderedCitations(text).map((c) => c.raw),
    ["[@Smith]", "[@Lee]"],
  );
  const marks = api.objects("[@eq:a] {#eq:a} [@fig:lost]").marks;
  assert.deepEqual(
    marks.map((m) => api.objectText(m, false)),
    ["Формула (1)", "(1)", "[@fig:lost]"],
  );
  const duplicate = "Note[^a].\n\n[^a]: [@Smith].\n\n[^a]: [@Lee].";
  assert.ok(
    api
      .audit(duplicate, items, api.defaults())
      .issues.some((i) => i.group === "crossIssue"),
  );
  assert.throws(() => move(duplicate, "inline"));
});
test("a prefixed numeric cluster retains separate targets and note punctuation", async () => {
  const get = await doc(
    "Details [see @Lee, fig. 3; @Smith, p. 12–14, 16, for comparison].\n\nText [^a].\n\n[^a]: Note [@Lee].",
  );
  const xml = get("word/document.xml");
  assert.match(xml, /w:anchor="zw_ref_1"[^>]*>.*?see 1/);
  assert.match(xml, /w:anchor="zw_ref_2"[^>]*>.*?for comparison/);
  assert.doesNotMatch(xml, /Text <\/w:t>/);
  assert.match(get("word/footnotes.xml"), /Note/);
});
test("same surname narrative authors, disjoint pages and guarded notes", async () => {
  const a = paper("Study", 1);
  a.csl.author = [
    { given: "J.M.", family: "Lee" },
    { given: "T.", family: "Lee" },
  ];
  const c = api.parse("@Study [pp. 12, 14–16]")[0];
  assert.equal(
    api.authorText(c, api.bind([a]), "en-US"),
    "J. M. Lee and T. Lee ",
  );
  await assert.rejects(() => doc("Text[^x].\n\n[^x]: first\n\n[^x]: second"));
  assert.equal(
    move("Text [^a].\n\n[^a]: [@Lee].", "inline").trim(),
    "Text [@Lee].",
  );
});
