import { parseEntry, type Entry } from "./locator";
import { t } from "./i18n";
import CSL from "citeproc";
import type { Item } from "./model";
export type Citation = {
  from: number;
  to: number;
  raw: string;
  keys: string[];
  pages: string[];
  entries: Entry[];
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
  for (const m of body.matchAll(/\[@[^[\]\n]+\]/gu)) {
    const raw = text.slice(m.index, m.index + m[0].length);
    if (raw !== m[0]) continue;
    const entries = raw
      .slice(1, -1)
      .split(/\s*;\s*/)
      .map(parseEntry);
    if (!entries.every((entry): entry is Entry => !!entry)) continue;
    found.push({
      from: m.index,
      to: m.index + m[0].length,
      raw: m[0],
      entries,
      keys: entries.map((x) => x.key),
      pages: entries.map((x) => x.value),
    });
  }
  return found;
}
export function bind(items: Item[]) {
  const map = new Map<string, Item>();
  for (const item of items) map.set(item.cite, item);
  const legacy = new Map<string, Item | null>();
  for (const item of items)
    for (const alias of item.aliases)
      legacy.set(alias, legacy.has(alias) ? null : item);
  for (const [alias, item] of legacy)
    if (item && !map.has(alias)) map.set(alias, item);
  return map;
}
export function keyChanges(text: string, items: Map<string, Item>) {
  const changes: { from: number; to: number; insert: string; old: string }[] =
    [];
  for (const c of parse(text)) {
    for (const entry of c.raw.matchAll(/@([\p{L}\d_:.+-]+)/gu)) {
      const old = entry[1],
        item = items.get(old);
      if (!item || item.cite === old || items.get(item.cite) !== item) continue;
      const from = c.from + entry.index + 1;
      changes.push({ from, to: from + old.length, insert: item.cite, old });
    }
  }
  return changes;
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
      ...(c.pages[j] ? { locator: c.pages[j], label: c.entries[j].kind } : {}),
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
export const refsBlock = () => t("refs");
export function refsSuffix(text: string) {
  if (/\{#refs\}|<div[^>]*id=["']refs["']/i.test(text)) return "";
  return /^#{1,6}\s+(Список литературы|Литература|References)\s*$/im.test(text)
    ? "\n\n::: {#refs}\n:::\n"
    : refsBlock();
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
