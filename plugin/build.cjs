const fs = require("node:fs"),
  esbuild = require("esbuild"),
  { deflateRawSync } = require("node:zlib");
process.chdir(__dirname);
const pandoc = process.argv.includes("--pandoc");
const out = pandoc ? "dist/pandoc/zotwrite" : "dist/zotwrite";
fs.mkdirSync(out, { recursive: true });
const external = [
  "fs",
  "path",
  "crypto",
  "obsidian",
  "@codemirror/view",
  "@codemirror/state",
];
function build(entry, outfile, platform = "node", footer = "") {
  return esbuild.buildSync({
    absWorkingDir: __dirname,
    write: !!outfile,
    footer: { js: footer },
    define: { ZOTWRITE_PANDOC: String(pandoc) },
    entryPoints: [entry],
    outfile,
    bundle: true,
    target: "es2022",
    // Obsidian evaluates main.js as CommonJS. Resolve dynamic imports via
    // its desktop loader only when the guarded branch actually executes.
    supported: platform === "node" ? { "dynamic-import": false } : {},
    platform,
    format: platform === "node" ? "cjs" : "iife",
    external:
      entry === "test/api.ts"
        ? external.filter((x) => x !== "obsidian")
        : external,
    alias:
      entry === "test/api.ts" ? { obsidian: "./test/desktop.cjs" } : undefined,
    legalComments: "eof",
    minify: true,
  });
}
const embedded = {};
for (const [name, entry] of Object.entries({
  "indexer.cjs": "src/indexer.ts",
  ...(pandoc ? { "word.js": "src/word-worker.ts" } : {}),
})) {
  embedded[name] = build(entry, undefined, "browser").outputFiles[0].contents;
}
for (const name of [
  "default.csl",
  "publication.csl",
  "reference.docx",
  "ru.xml",
  "en.xml",
  ...(pandoc ? ["live.lua"] : []),
])
  embedded[name] = fs.readFileSync("resources/" + name);
if (pandoc)
  embedded["pandoc.wasm"] = fs.readFileSync(
    "../node_modules/pandoc-wasm/src/pandoc.wasm",
  );
embedded["sql-wasm.wasm"] = fs.readFileSync(
  "../node_modules/sql.js/dist/sql-wasm.wasm",
);
const payload = Object.fromEntries(
  Object.entries(embedded).map(([name, bytes]) => [
    name,
    deflateRawSync(bytes, { level: 6 }).toString("base64"),
  ]),
);
if (!pandoc) build("test/api.ts", "dist/api.cjs");
const manifest = require("../manifest.json");
if (
  manifest.version !== require("../package.json").version ||
  manifest.id !== "zotwrite" ||
  require("../versions.json")[manifest.version] !== manifest.minAppVersion
)
  throw Error("Check plugin version and ID");
fs.copyFileSync("../manifest.json", out + "/manifest.json");
const css = fs
  .readFileSync("../node_modules/katex/dist/katex.min.css", "utf8")
  .replace(
    /url\(fonts\/([^)]*)\)/g,
    (_, name) =>
      "url(data:font/" +
      name.split(".").pop() +
      ";base64," +
      fs
        .readFileSync("../node_modules/katex/dist/fonts/" + name)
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
  "parse5",
  "ini",
  "sql.js",
  ...(pandoc ? ["pandoc-wasm", "@bjorn3/browser_wasi_shim"] : []),
  "markdown-it",
  "mathml2omml",
  "entities",
  "linkify-it",
  "mdurl",
  "punycode.js",
  "uc.micro",
  "citeproc",
]) {
  const root = "../node_modules/" + dir;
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
const licenses = ["LICENSE", "NOTICES.md"]
  .map((name) => fs.readFileSync(name, "utf8"))
  .concat(notices)
  .join("\n");
fs.writeFileSync("dist/ThirdParty.txt", licenses);
build(
  "src/entry.cjs",
  out + "/main.js",
  "node",
  "function scienceAssets(){return " +
    JSON.stringify(payload) +
    ";}\n/*!\n" +
    licenses.replaceAll("*/", "* /") +
    "\n*/",
);
if (!pandoc && fs.statSync(out + "/main.js").size >= 5_000_000)
  throw Error("Obsidian Sync file limit exceeded");
const { zipSync } = require("fflate");
const release = ["manifest.json", "main.js", "styles.css"];
fs.writeFileSync(
  out + ".zip",
  zipSync(
    Object.fromEntries(
      release.map((f) => ["zotwrite/" + f, fs.readFileSync(out + "/" + f)]),
    ),
    { level: 3 },
  ),
);
