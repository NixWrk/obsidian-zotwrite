const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const { buildSync } = require("esbuild");

test("vault defaults group related controls and refresh the visible counts", async () => {
  const code = buildSync({
    stdin: {
      contents:
        'export { globalDefinitions } from "./src/actions"; export { setLanguage } from "./src/i18n";',
      resolveDir: process.cwd(),
    },
    platform: "node",
    bundle: true,
    external: ["obsidian", "@codemirror/view"],
    format: "cjs",
    write: false,
  }).outputFiles[0].text;
  const module = { exports: {} };
  vm.runInNewContext(code, {
    module,
    require: (key) =>
      key === "obsidian"
        ? { Platform: { isDesktopApp: true }, Modal: class {} }
        : require(key),
  });
  const { globalDefinitions, setLanguage } = module.exports;
  for (const locale of ["ru", "en"]) {
    setLanguage(locale);
    let status = "Zotero · 1 · 42";
    const p = {
      statusEl: { getText: () => status },
      actions: {
        reload: async () => {
          status = "Zotero · 1 · 57";
        },
      },
    };
    const [format, workflow] = globalDefinitions(p);
    assert.equal(
      format.heading,
      locale === "ru" ? "Цитирование и Word" : "Citations and Word",
    );
    assert.equal(
      format.items.map((r) => r.id).join(),
      "journal,csl,template,before,after",
    );
    assert.equal(
      workflow.items.map((r) => r.id).join(),
      "toolbar,openOnStart,catalog",
    );
    let desc, click;
    const disabled = [];
    workflow.items
      .find((r) => r.id === "catalog")
      .render({
        setDesc(text) {
          desc = text;
          return this;
        },
        addButton(bind) {
          bind({
            setButtonText() {
              return this;
            },
            onClick(callback) {
              click = callback;
            },
            setDisabled(state) {
              disabled.push(state);
            },
          });
        },
      });
    assert.ok(desc.startsWith(status));
    await click();
    assert.match(desc, /1 · 57/);
    assert.deepEqual(disabled, [true, false]);
    p.actions.reload = async () => {
      throw Error("offline");
    };
    await assert.rejects(click, /offline/);
    assert.equal(disabled.at(-1), false);
  }
});
