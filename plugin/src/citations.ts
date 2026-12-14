import CSL from "citeproc";
import type { Item } from "./model";
export type Citation = {
  from: number;
  to: number;
  raw: string;
  keys: string[];
  pages: string[];
};
export function parse(text: string) {
  const hidden = (s: string) => s.replace(/[^\n]/g, " ");
  const body = text
    .replace(/^---\r?\n[\s\S]*?\n(?:---|\.\.\.)(?=\r?\n|$)/, hidden)
    .replace(
      /^(?:[ \t]*)(\x60{3,}|~{3,})[^\n]*\n[\s\S]*?^\s*\1\s*$|<!--[\s\S]*?-->|%%[\s\S]*?%%|\x60+[^\n\x60]*\x60+|\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\./gm,
      hidden,
    );
  const found: Citation[] = [];
  for (const m of body.matchAll(/\[@[^\[\]\n]+\]/gu)) {
    const parts = m[0]
      .slice(1, -1)
      .split(/\s*;\s*/)
      .map((s) =>
        /^@([\p{L}\d_:.+-]+)(?:,\s*(?:(?:с|c|pp?|стр)\.?\s*)?([eE]\d+|[\dIVXLCDMivxlcdm–—-]+))?$/u.exec(
          s,
        ),
      );
    if (parts.some((x) => !x)) continue;
    found.push({
      from: m.index!,
      to: m.index! + m[0].length,
      raw: m[0],
      keys: parts.map((x) => x![1]),
      pages: parts.map((x) => x![2] || ""),
    });
  }
  return found;
}
export function bind(items: Item[]) {
  const map = new Map<string, Item>();
  for (const item of items) map.set(item.cite, item);
  for (const item of items)
    for (const alias of item.aliases) if (!map.has(alias)) map.set(alias, item);
  return map;
}
export function renderCitations(
  cites: Citation[],
  items: Map<string, Item>,
  style: string,
  locale: string,
) {
  const ids = [
    ...new Set(
      cites
        .flatMap((c) => c.keys)
        .filter((k) => items.has(k))
        .map((k) => items.get(k)!.cite),
    ),
  ];
  const bibliography = new Map<string, string>(),
    labels = new Map<string, string>();
  if (!ids.length) return { labels, bibliography };
  const engine = new CSL.Engine(
    {
      retrieveLocale: () => locale,
      retrieveItem: (key: string) => ({ ...items.get(key)!.csl }),
    },
    style,
    "ru-RU",
    true,
  );
  engine.setOutputFormat("text");
  engine.updateItems(ids);
  const valid = cites.filter((c) => c.keys.every((k) => items.has(k)));
  const clusters = valid.map((c, i) => ({
    citationID: "z" + i,
    properties: { noteIndex: 0 },
    citationItems: c.keys.map((k, j) => ({
      id: items.get(k)!.cite,
      ...(c.pages[j] ? { locator: c.pages[j], label: "page" } : {}),
    })),
  }));
  if (clusters.length) {
    const rendered = engine.rebuildProcessorState(clusters, "text");
    for (const [id, , value] of rendered)
      labels.set(valid[Number(id.slice(1))].raw, value.trim());
  }
  const bib = engine.makeBibliography();
  if (bib)
    bib[1].forEach((value, i) =>
      bibliography.set(String(bib[0].entry_ids[i][0]), value.trim()),
    );
  return { labels, bibliography };
}
export const refsBlock = "\n\n## Список литературы\n\n::: {#refs}\n:::\n";
export function refsSuffix(text: string) {
  if (/\{#refs\}|<div[^>]*id=["']refs["']/i.test(text)) return "";
  return /^#{1,6}\s+(Список литературы|Литература|References)\s*$/im.test(text)
    ? "\n\n::: {#refs}\n:::\n"
    : refsBlock;
}
export function preserveKeys(items: Item[], prior: Record<string, string[]>) {
  const history: Record<string, string[]> = { ...prior };
  for (const a of items) {
    const names = prior[a.identity] || [];
    a.aliases = names.filter((k) => k !== a.cite);
    history[a.identity] = [a.cite, ...a.aliases].slice(0, 12);
  }
  return history;
}
