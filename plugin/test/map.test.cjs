const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const api = require("../dist/api.cjs");
const doc = new JSDOM().window.document;
const hash = "a".repeat(64);
const root =
  '<html data-z2m-map-version="1" data-z2m-document-id="d-' +
  hash +
  '" data-z2m-source-pdf-sha256="' +
  hash +
  '" lang="ru">';
const span = (page = 1, printed = "101") => ({
  page,
  printed,
  evidence: "running-header",
  rects: [[0.1, 0.2, 0.3, 0.4]],
});
const p = (id, spans, status = "located") =>
  '<p data-z2m-block-id="b-' +
  id +
  '" data-z2m-pdf-status="' +
  status +
  '"' +
  (spans ? " data-z2m-pdf-spans='" + JSON.stringify(spans) + "'" : "") +
  ">signal</p>";
function read(s) {
  return api.readMap(doc, root + s);
}
function pick(map, whole = false) {
  return { map, whole, ids: ["b-1"] };
}
test("rotated PDF crop and separate columns", () => {
  const view = [20, 30, 420, 490];
  const result = api.viewportRect(
    view,
    {
      convertToViewportRectangle: ([x, y, a, b]) => [
        y - 30,
        x - 20,
        b - 30,
        a - 20,
      ],
    },
    [0.1, 0.25, 0.5, 0.75],
  );
  assert.deepEqual(result, { left: 115, top: 40, width: 230, height: 160 });
  const map = read(
    p(1, [
      {
        ...span(),
        rects: [
          [0, 0, 0.4, 0.4],
          [0.6, 0, 1, 0.4],
        ],
      },
    ]),
  );
  assert.equal(
    api.mappedPages(pick(map), map, hash, 1).pages[0].rects.length,
    2,
  );
});
test("reject duplicate IDs, malformed coordinates, ambiguous pages and wrong file", () => {
  const good = p(1, [span()]);
  assert.equal(read(good + good), undefined);
  assert.equal(
    api.readMap(doc, root.replace('version="1"', 'version="2"') + good),
    undefined,
  );
  const m = read(good);
  for (const bad of [
    p(1, [span(2)]),
    p(1, [{ ...span(), rects: [[-1, 0, 1, 1]] }]),
    p(1, null, "ambiguous"),
    p(1, null, "unmapped"),
    good.replace("[{", "garbage"),
  ]) {
    const b = read(bad);
    assert.equal(api.mappedPages(pick(b), b, hash, 1), undefined);
  }
  assert.equal(api.mappedPages(pick(m), m, "b".repeat(64), 1), undefined);
  assert.equal(
    api.mappedPages(pick(m), read(p(1, [span(2)])), hash, 2),
    undefined,
  );
  const pageOnly = read(
    p(1, [{ page: 1, printed: "101", rects: [] }], "page-only"),
  );
  const result = api.mappedPages(pick(pageOnly), pageOnly, hash, 1);
  assert.equal(result.locator, undefined);
  assert.equal(result.pages.length, 1);
});
test("a partial two-page block never implies a printed locator", () => {
  const m = read(p(1, [span(), span(2, "102")]));
  assert.equal(api.mappedPages(pick(m), m, hash, 2).locator, undefined);
  assert.equal(api.mappedPages(pick(m, true), m, hash, 2).locator, "101–102");
});
test("matching blocks keep the HTML link even if PDF hashes disagree", async () => {
  const m = read(p(1, [span()]));
  const files = [
    { kind: "html", key: "A" },
    { kind: "html", key: "B" },
    { kind: "pdf", key: "P" },
  ];
  const result = await api.resolveMap(
    pick(m),
    files[0],
    files,
    async () => ({ ...m, lang: "en", hash: "b".repeat(64) }),
    async () => {
      throw Error("unexpected lookup");
    },
  );
  assert.equal(result.partner.key, "B");
  assert.ok(!result.pdf);
});
test("multi-block selection resolves repeated passages in reading order", () => {
  const el = doc.createElement("section");
  const { sourceMap } = api.renderHtml(
    el,
    root + p(1, [span()]) + p(2, [span(2, "102")]),
    "X",
  );
  const range = doc.createRange();
  range.selectNodeContents(el);
  assert.deepEqual(api.selectedMap(el, range, sourceMap).ids, ["b-1", "b-2"]);
  range.selectNodeContents(el.lastElementChild);
  assert.deepEqual(api.selectedMap(el, range, sourceMap).ids, ["b-2"]);
});
if (process.env.ZOTWRITE_FIXTURE)
  test("Zotero Automation source-map v1 fixture, actual PDF.js viewports", async () => {
    const readFile = (name) =>
      fs.readFileSync(path.join(process.env.ZOTWRITE_FIXTURE, name));
    const expected = JSON.parse(readFile("expected.json"));
    const data = new Uint8Array(readFile("source.pdf"));
    const digest = crypto.createHash("sha256").update(data).digest("hex");
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const pdf = await getDocument({ data, isEvalSupported: false }).promise;
    try {
      const el = doc.createElement("section");
      const { sourceMap } = api.renderHtml(
        el,
        readFile("ru.html").toString(),
        "RU",
      );
      const original = api.readMap(doc, readFile("original.html").toString());
      assert.equal(sourceMap.id, expected.document_id);
      assert.equal(sourceMap.blocks.size, expected.blocks.length);
      assert.equal(original.blocks.size, expected.blocks.length);
      let areas = 0;
      for (const block of expected.blocks) {
        const node = el.querySelector(
          '[data-z2m-block-id="' + block.block_id + '"]',
        );
        assert.ok(node, block.block_id);
        const range = doc.createRange();
        range.selectNodeContents(node);
        const s = api.selectedMap(el, range, sourceMap);
        assert.deepEqual(s.ids, [block.block_id]);
        assert.ok(s.whole);
        const match = api.mappedPages(s, original, digest, pdf.numPages);
        assert.deepEqual(match.pages, block.spans);
        assert.equal(
          api.mappedPages(
            { ...s, whole: false },
            original,
            digest,
            pdf.numPages,
          ).locator ?? null,
          block.selection_printed,
        );
        if (block.block_id === "b-13") assert.equal(match.locator, "102–103");
        for (const entry of match.pages) {
          const page = await pdf.getPage(entry.page);
          assert.deepEqual(page.view, expected.cropbox);
          assert.equal(page.rotate, expected.rotation[entry.page - 1]);
          const vp = page.getViewport({ scale: 1.75 });
          for (const rect of entry.rects) {
            const r = api.viewportRect(page.view, vp, rect);
            assert.ok(
              r.width > 0 &&
                r.height > 0 &&
                r.top >= 0 &&
                r.left >= 0 &&
                r.top + r.height <= vp.height &&
                r.left + r.width <= vp.width,
            );
            areas++;
          }
        }
      }
      assert.equal(areas, 16);
    } finally {
      await pdf.destroy();
    }
  });
