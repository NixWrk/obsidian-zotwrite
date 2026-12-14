const fs = require("node:fs"),
  esbuild = require("esbuild"),
  path = require("node:path");
const out = "dist/zotero-science";
fs.mkdirSync(out, { recursive: true });
const external = [
  "fs",
  "path",
  "crypto",
  "obsidian",
  "@codemirror/view",
  "@codemirror/state",
];
function build(entry, outfile, platform = "node") {
  esbuild.buildSync({
    entryPoints: [entry],
    outfile,
    bundle: true,
    target: "es2022",
    platform,
    format: platform === "node" ? "cjs" : "iife",
    external,
    legalComments: "eof",
    minify: true,
  });
}
build("src/main.ts", out + "/main.js");
build("src/indexer.ts", out + "/indexer.cjs", "browser");
build("src/word-worker.ts", out + "/word.js", "browser");
build("test/api.ts", "dist/api.cjs");
const assets = [
  "manifest.json",
  "LICENSE",
  "NOTICES.md",
  "resources/default.csl",
  "resources/reference.docx",
  "resources/ru.xml",
  "resources/live.lua",
  "node_modules/pandoc-wasm/src/pandoc.wasm",
  "node_modules/sql.js/dist/sql-wasm.wasm",
];
for (let file of assets) {
  fs.copyFileSync(file, out + "/" + path.basename(file));
}
const css = fs
  .readFileSync("node_modules/katex/dist/katex.min.css", "utf8")
  .replace(
    /url\(fonts\/([^)]*)\)/g,
    (_, name) =>
      "url(data:font/" +
      name.split(".").pop() +
      ";base64," +
      fs
        .readFileSync("node_modules/katex/dist/fonts/" + name)
        .toString("base64") +
      ")",
  );
fs.writeFileSync(
  out + "/styles.css",
  css.replace(/@font-face\{[^}]+\}/g, (m) => m.replace(/,url\([^}]+/, ";")) +
    "\n" +
    fs.readFileSync("styles.css", "utf8"),
);
let notices =
  "DOCX merger, Pandoc GUI\n" + fs.readFileSync("src/vendor/LICENSE", "utf8");
for (const dir of [
  "katex",
  "fflate",
  "ini",
  "sql.js",
  "pandoc-wasm",
  "@bjorn3/browser_wasi_shim",
  "citeproc",
]) {
  const root = "node_modules/" + dir;
  const license = fs.readdirSync(root).find((f) => /^LICEN[CS]E/i.test(f));
  notices +=
    "\n" +
    dir +
    "\n" +
    (license
      ? fs.readFileSync(root + "/" + license, "utf8")
      : fs
          .readFileSync(root + "/citeproc_commonjs.js", "utf8")
          .split("*/")[0]) +
    "\n";
}
fs.writeFileSync(out + "/ThirdParty.txt", notices);
const { zipSync } = require("fflate");
const release = [
  ...assets.map((f) => path.basename(f)),
  "main.js",
  "indexer.cjs",
  "word.js",
  "styles.css",
  "ThirdParty.txt",
];
fs.writeFileSync(
  "dist/zotero-science.zip",
  zipSync(
    Object.fromEntries(
      release.map((f) => [
        "zotero-science/" + f,
        fs.readFileSync(out + "/" + f),
      ]),
    ),
    { level: 3 },
  ),
);
