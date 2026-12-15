const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
const api = require("../dist/api.cjs");
const { unzipSync } = require("fflate");
const { window } = new (require("jsdom").JSDOM)();
global.DOMParser = window.DOMParser;
global.XMLSerializer = window.XMLSerializer;
const style = fs.readFileSync("resources/default.csl", "utf8");
const locale = fs.readFileSync("resources/ru.xml", "utf8");
const template = fs.readFileSync("resources/reference.docx");
const paper = (cite, id, aliases = []) => ({
  key: cite,
  cite,
  id,
  aliases,
  uri: "https://zotero.org/users/1/items/" + cite,
  csl: {
    id: cite,
    title: "Study " + cite,
    type: "article-journal",
    author: [{ family: cite }],
  },
});
const records = api.bind([
  paper("Bravo", 1, ["old", "conflict"]),
  paper("Alpha", 2, ["conflict"]),
]);
const sample = "[@Bravo, рис. 2; @Alpha, с. 17–19]";
test("locator syntax round-trips through both languages and CSL", () => {
  for (const kind of api.locatorKinds)
    for (const lang of ["ru", "en"]) {
      const entries = [{ key: "Bravo", kind, value: "2.1" }];
      assert.deepEqual(
        api.parse(api.formatGroup(entries, lang))[0].entries,
        entries,
      );
    }
  assert.equal(api.parse("[@Bravo, § 3]")[0].entries[0].kind, "section");
  assert.equal(
    api.parse("[@Bravo, invented 3] [@Alpha, p. 12; bad]").length,
    0,
  );
  assert.equal(api.validLocation("12; @other"), false);
  assert.equal(api.validLocation("12]"), false);
  const c = api.parse(sample);
  const out = api.renderCitations(c, records, style, locale);
  assert.equal(out.bibliography.size, 2);
  assert.match(out.labels.get(sample), /рис\./);
  assert.match(out.labels.get(sample), /17/);
  assert.equal(
    api.wordInput(sample, records, "delivery").text,
    "[@Bravo, fig. 2; @Alpha, p. 17–19]",
  );
});
test("migration only replaces known, unambiguous aliases in prose", () => {
  const text =
    "---\ntitle: [@old]\n---\n`[@old]` <!-- [@old] --> $[@old]$ [@conflict] [@old, рис. 2; @Alpha] [@old] [@other]";
  const changes = api.keyChanges(text, records);
  assert.equal(changes.length, 2);
  assert.equal(records.has("conflict"), false);
  let after = text;
  for (const { from, to, insert } of changes.reverse())
    after = after.slice(0, from) + insert + after.slice(to);
  assert.equal(
    after,
    text.replace(
      "[@old, рис. 2; @Alpha] [@old]",
      "[@Bravo, рис. 2; @Alpha] [@Bravo]",
    ),
  );
});
test("dependent style uses installed parent without losing journal identity", () => {
  const id = "https://www.zotero.org/styles/sample-journal";
  const child =
    '<style xmlns="http://purl.org/net/xbiblio/csl" version="1.0" default-locale="ru-RU"><info><title>Journal</title><id>' +
    id +
    '</id><link rel="independent-parent" href="https://www.zotero.org/styles/gost-r-7-0-5-2008-numeric-alphabetical"/></info></style>';
  const resolved = api.inheritStyle(child, style);
  assert.equal(api.styleInfo(resolved).id, id);
  assert.equal(
    api.renderCitations(api.parse(sample), records, resolved, locale)
      .bibliography.size,
    2,
  );
  assert.ok(Object.values(api.zoteroPrefs(resolved)).join("").includes(id));
  assert.equal(api.inheritStyle(child, child), undefined);
  assert.equal(
    api.inheritStyle(child.replace("gost-r", "missing"), style),
    undefined,
  );
});
for (const engine of ["compact", "pandoc"])
  test(engine + " stores separate locators on live Word fields", async () => {
    const input = {
      style,
      locale,
      template,
      base: template,
      images: {},
      ...api.wordInput(
        sample + "\n\n[@Bravo, гл. 4]" + api.refsBlock(),
        records,
        "editing",
      ),
    };
    const doc =
      engine === "compact"
        ? await api.compactDocx(input)
        : await api.convert({
            ...input,
            wasm: fs.readFileSync(
              "../node_modules/pandoc-wasm/src/pandoc.wasm",
            ),
            lua: fs.readFileSync("resources/live.lua", "utf8"),
          });
    const xml = Buffer.from(
      unzipSync(new Uint8Array(doc.bytes))["word/document.xml"],
    ).toString();
    const fields = [
      ...new DOMParser()
        .parseFromString(xml, "application/xml")
        .getElementsByTagNameNS("*", "instrText"),
    ]
      .map((e) => e.textContent)
      .filter((t) => t.includes("CSL_CITATION"))
      .map((t) =>
        JSON.parse(t.split("CSL_CITATION ")[1]).citationItems.map((i) => [
          i.label,
          i.locator,
        ]),
      );
    assert.deepEqual(fields, [
      [
        ["figure", "2"],
        ["page", "17–19"],
      ],
      [["chapter", "4"]],
    ]);
  });

test("publication DOCX links numeric group members in CSL order, not insertion order", async () => {
  const data = await api.compactDocx({
    style,
    locale,
    template,
    base: template,
    images: {},
    ...api.wordInput(sample, records, "delivery"),
  });
  const xml = Buffer.from(
    unzipSync(new Uint8Array(data.bytes))["word/document.xml"],
  ).toString();
  const links = [
    ...new DOMParser()
      .parseFromString(xml, "application/xml")
      .getElementsByTagNameNS("*", "hyperlink"),
  ];
  assert.equal(links.length, 2);
  assert.equal(links[0].getAttribute("w:anchor"), "zw_ref_1");
  assert.match(links[0].textContent, /^1, .*17/);
  assert.equal(links[1].getAttribute("w:anchor"), "zw_ref_2");
  assert.match(links[1].textContent, /^2, .*рис/);
});
