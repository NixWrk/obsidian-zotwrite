import { parse } from "./citations";
import type { Item } from "./model";
import { pathToFileURL } from "node:url";
export type Profile = "delivery" | "local" | "editing";
export function wordInput(
  markdown: string,
  items: Map<string, Item>,
  profile: Profile,
) {
  const cites = parse(markdown),
    keys = [...new Set(cites.flatMap((c) => c.keys))];
  const missing = keys.filter((k) => !items.has(k));
  if (missing.length) throw Error("Проверьте ключи: " + missing.join(", "));
  const records = keys.map((k) => items.get(k)!);
  if (profile === "editing" && (records.some((a) => !a.uri) || !keys.length))
    throw Error(
      "Для полей Word нужны записи из Zotero с идентификатором пользователя.",
    );
  const byItem = new Map([...items.values()].map((a) => [a.key, a]));
  let text = markdown;
  for (const c of cites.reverse()) {
    const value =
      "[" +
      c.keys
        .map(
          (k, i) =>
            "@" + items.get(k)!.cite + (c.pages[i] ? ", p. " + c.pages[i] : ""),
        )
        .join("; ") +
      "]";
    text = text.slice(0, c.from) + value + text.slice(c.to);
  }
  text = text.replace(/^---\r?\n[\s\S]*?\n(?:---|\.\.\.)(?:\r?\n|$)/, "");
  // Move equation tags outside the mathematical expression for Word's OMML writer.
  text = text.replace(/\$\$([\s\S]*?)\$\$/g, (_, s) => {
    const m = /\\tag\*?\{([^{}]+)\}/.exec(s);
    if (!m) return _;
    const inner = s.replace(m[0], "").trim();
    if (!inner) return "(" + m[1] + ")";
    return "$$" + inner + "$$ (" + m[1] + ")";
  });
  if (profile === "local") {
    text = text.replace(
      /obsidian:\/\/(?:science|zotlit)-fragment\?[^)\s]+/g,
      (url, pos) => {
        const q = new URL(url).searchParams,
          a = byItem.get(q.get("item") || "");
        const f = a?.files.find((x) => x.key === q.get("attachment"));
        if (!f) return url;
        let dest = pathToFileURL(f.path)
          .href.replace(/\(/g, "%28")
          .replace(/\)/g, "%29");
        if (f.kind === "pdf" && /^\d+$/.test(q.get("page") || ""))
          dest += "#page=" + q.get("page");
        if (f.kind === "html" && q.get("ref"))
          dest += "#" + encodeURIComponent(q.get("ref")!);
        else if (f.kind === "html" && q.get("selection")) {
          const para =
            text
              .slice(0, pos)
              .split(/\n\s*\n/)
              .at(-2) || "";
          const quote = para
            .replace(/^>\s*/gm, "")
            .replace(/\\([\[\]*_])/g, "$1")
            .trim();
          if (
            quote.length >= 12 &&
            quote.length < 450 &&
            !/[$\[\]]/.test(quote)
          )
            dest +=
              "#:~:text=" +
              encodeURIComponent(quote)
                .replace(/\(/g, "%28")
                .replace(/\)/g, "%29");
        }
        return dest;
      },
    );
  } else if (/file:\/\/|(?:\]\(|src=")[a-z]:[\\/]/i.test(text))
    throw Error(
      "В тексте остались локальные пути. Уберите их перед передачей.",
    );
  const unique = [...new Map(records.map((a) => [a.cite, a])).values()];
  return {
    text,
    refs: unique.map((a) => a.csl),
    live:
      profile === "editing"
        ? Object.fromEntries(
            unique.map((a) => [a.cite, { uri: a.uri, id: a.id, data: a.csl }]),
          )
        : null,
  };
}
