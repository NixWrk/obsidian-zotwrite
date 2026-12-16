const test = require("node:test");
const assert = require("node:assert/strict");
const api = require("../dist/api.cjs");
const { JSDOM } = require("jsdom");
test("collection browsing includes nested items once and reaches records after 80", () => {
  const catalog = {
    folders: {
      A: ["Root", "Root / Leaf", "Root2"].map((path) => ({
        path,
        name: path.split(" / ").at(-1),
      })),
      B: [{ path: "Root", name: "Root" }],
    },
    items: Array.from({ length: 104 }, (_, i) => ({
      library: i === 103 ? "B" : "A",
      folders:
        i < 100
          ? ["Root / Leaf"]
          : i === 100
            ? ["Root", "Root / Leaf"]
            : i === 101
              ? ["Root2"]
              : ["Root"],
      files: i === 102 ? [] : [{ kind: "pdf" }],
      csl: { title: "Paper " + i },
      search: "paper " + i,
    })),
  };
  const scope = { library: "A", path: "Root", direct: false };
  const result = api.queryLibrary(catalog, scope, "");
  assert.equal(result.length, 102);
  assert.equal(result[101].item.csl.title, "Paper 102");
  assert.equal(api.queryLibrary(catalog, scope, "pdf").length, 101);
  assert.equal(
    api.queryLibrary(catalog, { ...scope, direct: true }, "").length,
    2,
  );
  assert.equal(api.queryLibrary(catalog, api.allWorks(), "").length, 104);
  const tree = api.collectionTree(catalog);
  assert.equal(tree.get("A").children.get("Root").count, 102);
  assert.equal(tree.get("B").children.get("Root").count, 1);
  assert.equal(tree.get("A").children.get("Root").own, 2);
  const groups = api.groupedWorks(catalog, scope, result);
  assert.deepEqual(
    groups.map((g) => [g.label, g.choices.length]),
    [
      ["", 2],
      ["Leaf", 100],
    ],
  );
  assert.equal(api.itemFolder(catalog.items[100], scope), "Root");
  assert.equal(
    api.itemFolder(catalog.items[100], api.allWorks()),
    "Root / Leaf",
  );
});
test("printed sequence overrides misleading page labels but not a different journal range", () => {
  const pages = Array.from({ length: 6 }, (_, i) => ({
    number: i + 1,
    text: i ? "Journal article " + (87 + i) + "\nBody" : "Cover",
    label: String(i),
  }));
  assert.equal(api.printed(pages[4], "88", pages), "91");
  assert.equal(api.printed(pages[4], "201-205", pages), undefined);
  const electronic = pages.map((p, i) => ({
    ...p,
    label: undefined,
    text: "Authors\nJournal 321 Page " + (i + 1) + " of 6",
  }));
  assert.equal(api.printed(electronic[4], "321", electronic), "5");
  assert.equal(
    api.printed(
      electronic[4],
      "",
      electronic.map((p) => ({ ...p, text: "Figure " + p.number })),
    ),
    undefined,
  );
  const pre = electronic.map((p) => ({
    ...p,
    text: "bioRxiv preprint\n" + p.text,
  }));
  assert.equal(api.printed(pre[4], "321", pre), undefined);
});
test("single electronic page and article-prefixed ranges survive citation parsing", () => {
  const pages = [1, 2, 3, 4].map((number) => ({
    number,
    text: "022105-" + number + " Journal",
  }));
  assert.equal(api.printed(pages[1], "022105", pages), "022105-2");
  assert.equal(api.pageRange("022105-2", "022105-3"), "022105-2–022105-3");
  assert.equal(api.pageRange("022105-2", "022105-4"), undefined);
  assert.deepEqual(
    api.parse("[@a, с. e879; @b, с. 022105-2–022105-3]")[0].pages,
    ["e879", "022105-2–022105-3"],
  );
});
test("an isolated equation can shift paragraph indexes without disrupting alignment", () => {
  const doc = new JSDOM('<div class="zs-article"></div>').window.document;
  const root = doc.querySelector("div");
  const l =
    "<p>Alpha2015 " + "Materials used in the experiments. ".repeat(4) + "</p>";
  const r =
    "<p>Omega2023 " +
    "The discussion on the topic follows. ".repeat(4) +
    "</p>";
  const mid = "These are the observations on the samples. ".repeat(5);
  const translated = "Результаты наблюдений за образцами. ".repeat(6);
  api.renderHtml(
    root,
    l + "<p>small text</p><p>" + translated + "</p>" + r,
    "ru",
  );
  assert.equal(
    api.originalBlock(root.children[2], l + "<p>" + mid + "</p>" + r),
    mid.trim(),
  );
  assert.equal(
    api.originalBlock(root.children[2], l + "<p>" + mid + " 95</p>" + r),
    undefined,
  );
});
test("distributed PDF matches reject duplicated text, disordered pages and unrelated passages", () => {
  const s = Array.from(
    { length: 60 },
    (_, i) => "Term" + i + "alpha" + i * i,
  ).join(" ");
  const idx = (str, attachment) => ({
    attachment,
    pages: [{ ...api.pageText([{ str }]), number: 1 }],
  });
  const pdf = idx(s.slice(4, -4), "a");
  const result = api.findParagraph(s, [pdf]);
  assert.equal(result?.page, 1);
  assert.equal(
    api.findParagraph(s, [pdf, idx(s.slice(4, -4), "b")]),
    undefined,
  );
  assert.equal(
    api.findParagraph(s, [
      idx(s.slice(0, 120) + "unrelated".repeat(60) + s.slice(-90), "c"),
    ]),
    undefined,
  );
});
