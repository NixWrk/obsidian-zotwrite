import { inflateRawSync } from "node:zlib";

// The optional local Pandoc build adds its worker, Lua filter and WASM.
type Asset =
  | "default.csl"
  | "publication.csl"
  | "reference.docx"
  | "ru.xml"
  | "en.xml"
  | "live.lua"
  | "indexer.cjs"
  | "word.js"
  | "sql-wasm.wasm"
  | "pandoc.wasm";
declare function scienceAssets(): Record<Asset, string>;

export function asset(name: Asset) {
  return inflateRawSync(Buffer.from(scienceAssets()[name], "base64"));
}
