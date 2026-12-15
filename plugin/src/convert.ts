import { zoteroPrefs } from "./zotero-prefs";
import { t } from "./i18n";
import { createPandocInstance } from "../../node_modules/pandoc-wasm/src/core.js";
import type { wordInput } from "./word";
type Request = ReturnType<typeof wordInput> & {
  wasm: Uint8Array;
  template: Uint8Array<ArrayBuffer>;
  style: string;
  lua: string;
  images: Record<string, Blob>;
  language: string;
};
export async function convert(data: Request) {
  const { wasm, template, style, text, refs, live, lua } = data;
  const engine = await createPandocInstance(wasm);
  const options = {
    from: "markdown",
    to: "docx",
    standalone: true,
    "output-file": "result.docx",
    "reference-doc": "template.docx",
    metadata: {
      lang: data.lang || "ru-RU",
      "link-citations": true,
      "link-bibliography": true,
    },
    filters: live ? [{ type: "lua", path: "live.lua" }] : ["citeproc"],
  };
  const files: Record<string, Blob | string> = {
    "template.docx": new Blob([template]),
    ...data.images,
  };
  if (live) {
    Object.assign(options.metadata, zoteroPrefs(style, data.lang));
    files["live.lua"] = lua;
    files["items.json"] = JSON.stringify(live);
  } else {
    files["refs.json"] = JSON.stringify(refs);
    files["style.csl"] = style;
    Object.assign(options.metadata, {
      bibliography: "refs.json",
      csl: "style.csl",
    });
  }
  const result = await engine.convert(options, text, files);
  const out = result.files["result.docx"];
  if (!out?.size) throw Error(result.stderr || t("noOutput"));
  return {
    bytes: await out.arrayBuffer(),
    warnings: result.warnings
      .filter((w) => w.verbosity !== "INFO")
      .map((w) => w.pretty || w.type),
  };
}
