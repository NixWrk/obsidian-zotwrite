import { inflateRawSync } from "node:zlib";

// build.cjs embeds the compressed resources in main.js. Decode on demand so
// opening a note never allocates the full Pandoc binary.
type Asset =
  | "default.csl"
  | "reference.docx"
  | "ru.xml"
  | "live.lua"
  | "indexer.cjs"
  | "word.js"
  | "sql-wasm.wasm"
  | "pandoc.wasm";
declare function scienceAssets(): Record<Asset, string>;

export function asset(name: Asset) {
  return inflateRawSync(Buffer.from(scienceAssets()[name], "base64"));
}
