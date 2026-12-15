import { Platform } from "obsidian";
import { t } from "./i18n";
import { formatGroup } from "./locator";
import { parse } from "./citations";
import type { Item } from "./model";
const { pathToFileURL } = (() => {
  if (!Platform.isDesktopApp) throw Error("Desktop API required");
  const { pathToFileURL } = require("node:url") as typeof import("node:url");
  return { pathToFileURL };
})();
export type Profile = "delivery" | "local" | "editing";
export function wordInput(
  markdown: string,
  items: Map<string, Item>,
  profile: Profile,
  keepLinks = false,
  publicationPunctuation = profile === "delivery",
  lang = "ru-RU",
) {
  const cites = parse(markdown),
    keys = [...new Set(cites.flatMap((c) => c.keys))];
  const missing = keys.filter((k) => !items.has(k));
  if (missing.length) throw Error(t("keys") + missing.join(", "));
  const records = keys.map((k) => items.get(k)!);
  if (profile === "editing" && (records.some((a) => !a.uri) || !keys.length))
    throw Error(t("wordFields"));
  const byItem = new Map([...items.values()].map((a) => [a.key, a]));
  let text = markdown;
  for (const c of cites.reverse()) {
    const value = formatGroup(
      c.entries.map((entry) => ({ ...entry, key: items.get(entry.key)!.cite })),
      "en",
    );
    text = text.slice(0, c.from) + value + text.slice(c.to);
  }
  text = text.replace(/^---\r?\n[\s\S]*?\n(?:---|\.\.\.)(?:\r?\n|$)/, "");
  if (profile !== "local" && !keepLinks) {
    // Drop generated reader controls, preserving internal reference numbers inside quotations.
    text = text.replace(
      /^(?:[ \t]*)(\x60{3,}|~{3,})[^\n]*\n[\s\S]*?^\s*\1\s*$|\x60+[^\n\x60]*\x60+|([ \t]*·[ \t]*|[ \t]+(?=\[(?:лист|page) \d+\]))?\[([^\]\n]*)\]\(obsidian:\/\/(?:zotwrite|science|zotlit)-fragment\?[^)\s]+\)/gm,
      (full, _fence, separator, label: string | undefined) => {
        if (label === undefined) return full;
        return /^(?:PDF|HTML|(?:лист|page) \d+)(?:\s|$)/i.test(label)
          ? ""
          : (separator || "") + label;
      },
    );
    text = text.replace(
      /\[([^\]\n]*)\]\((?:obsidian|zotero):\/\/[^)\n]*\)/gi,
      "$1",
    );
    const citationOffsets = new Set(parse(text).map((c) => c.from));
    // Keep the citation with the quoted paragraph, including a numbered equation.
    text = text.replace(
      /^(> [^\r\n]+)\r?\n\r?\n(\[@[^\]\r\n]+\])(?=[ \t]*\r?$)/gm,
      (full, line: string, citation: string, offset: number) => {
        if (!citationOffsets.has(offset + full.length - citation.length))
          return full;
        const quote = line.trimEnd();
        if (
          publicationPunctuation &&
          quote.endsWith(".") &&
          !quote.endsWith("..")
        )
          return quote.slice(0, -1) + " " + citation + ".";
        return quote + " " + citation;
      },
    );
  }
  // Pandoc splits trailing prose off display math. Keep a plain number in OMML.
  text = text.replace(
    /(^[ \t]*(?:>[ \t]?)+)?\$\$([\s\S]*?)\$\$/gm,
    (_, prefix: string = "", s: string) => {
      const m = /\\tag\*?\{([^{}]+)\}/.exec(s);
      if (!m) return _;
      const body = prefix
        ? s
            .split("\n")
            .map((line, i) =>
              i && line.startsWith(prefix) ? line.slice(prefix.length) : line,
            )
            .join("\n")
        : s;
      const inner = body
        .replace(m[0], "")
        .trim()
        .replace(/\s*\r?\n\s*/g, " ");
      if (inner && /^[\p{L}\d.:–-]+$/u.test(m[1]))
        return prefix + "$$" + inner + "\\qquad\\text{(" + m[1] + ")}$$";
      return prefix + (inner ? "$$" + inner + "$$ " : "") + "(" + m[1] + ")";
    },
  );
  if (profile === "local") {
    text = text.replace(
      /obsidian:\/\/(?:zotwrite|science|zotlit)-fragment\?[^)\s]+/g,
      (url, pos: number) => {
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
            .replace(/\\([[\]*_])/g, "$1")
            .trim();
          if (quote.length >= 12 && quote.length < 450 && !/[$[\]]/.test(quote))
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
    throw Error(t("paths"));
  const unique = [...new Map(records.map((a) => [a.cite, a])).values()];
  return {
    text,
    lang,
    refs: unique.map((a) => a.csl),
    live:
      profile === "editing"
        ? Object.fromEntries(
            unique.map((a) => [a.cite, { uri: a.uri, id: a.id, data: a.csl }]),
          )
        : null,
  };
}
