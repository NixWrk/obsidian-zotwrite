import { t } from "./i18n";
import { createPandocInstance } from "../node_modules/pandoc-wasm/src/core.js";
export async function convert(data: any) {
  const { wasm, template, style, text, refs, live, lua } = data;
  const engine = await createPandocInstance(wasm);
  const options: any = {
    from: "markdown",
    to: "docx",
    standalone: true,
    "output-file": "result.docx",
    "reference-doc": "template.docx",
    metadata: {
      lang: "ru-RU",
      "link-citations": true,
      "link-bibliography": true,
    },
    filters: live ? [{ type: "lua", path: "live.lua" }] : ["citeproc"],
  };
  const files: any = { "template.docx": new Blob([template]), ...data.images };
  if (live) {
    // Zotero reads the document preferences in numbered Word properties.
    const id =
      /<id>\s*(https?:\/\/www\.zotero\.org\/styles\/[\w.-]+)\s*<\/id>/i.exec(
        style,
      )?.[1];
    if (id) {
      const session = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
      const prefs =
        '<data data-version="3" zotero-version="7.0"><session id="' +
        session +
        '"/><style id="' +
        id +
        '" locale="ru-RU" hasBibliography="1" bibliographyStyleHasBeenSet="0"/><prefs><pref name="fieldType" value="Field"/><pref name="delayCitationUpdates" value="false"/></prefs></data>';
      for (let i = 0; i < prefs.length; i += 255)
        options.metadata["ZOTERO_PREF_" + (1 + i / 255)] = prefs.slice(
          i,
          i + 255,
        );
    }
    files["live.lua"] = lua;
    files["items.json"] = JSON.stringify(live);
  } else {
    files["refs.json"] = JSON.stringify(refs);
    files["style.csl"] = style;
    options.metadata.bibliography = "refs.json";
    options.metadata.csl = "style.csl";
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
