import { citeOptions, parseEntry, type Entry } from "./locator";
import { t } from "./i18n";
import CSL from "citeproc";
import type { Item, Mark } from "./model";
export type Citation = {
  from: number;
  to: number;
  raw: string;
  keys: string[];
  pages: string[];
  entries: Entry[];
};
export function visible(text: string) {
  const hidden = (s: string) => s.replace(/[^\n]/g, " ");
  return text
    .replace(/^---\r?\n[\s\S]*?\n(?:---|\.\.\.)(?=\r?\n|$)/, hidden)
    .replace(
      /^(?:[ \t]*)(\x60{3,}|~{3,})[^\n]*\n[\s\S]*?^\s*\1\s*$|<!--[\s\S]*?-->|%%[\s\S]*?%%|\x60+[^\n\x60]*\x60+|\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\./gm,
      hidden,
    );
}
export function parse(text: string) {
  const body = visible(text);
  const found: Citation[] = [];
  for (const m of body.matchAll(
    /\[[^[\]\n]*@[^[\]\n]*\]|@([\p{L}\d_][\p{L}\d_:.+-]*)(?:[ \t]+\[([^[\]\n]+)\])?/gu,
  )) {
    const start = m.index;
    let raw = text.slice(start, start + m[0].length);
    if (
      raw !== m[0] ||
      (m[1] &&
        /[\p{L}\d_@/\\:.+-]$/u.test(
          body.slice(Math.max(0, start - 2), start),
        )) ||
      body[start - 1] === "[" ||
      body[start + raw.length] === "(" ||
      body[start + raw.length] === "]"
    )
      continue;
    const entries: Entry[] = [];
    if (m[1]) {
      const key = m[1].replace(/[.:]+$/, "");
      if (!m[2]) raw = "@" + key;
      const tail = m[2];
      let entry = parseEntry("@" + key + (tail ? ", " + tail : ""));
      if (tail && (!entry || !entry.value))
        entry = parseEntry("@" + key + " " + tail);
      if (!entry) continue;
      entries.push({ ...entry, mode: "author" });
    } else {
      const parts = raw
        .slice(1, -1)
        .split(/\s*;\s*/)
        .map(parseEntry);
      if (!parts.every((e): e is Entry => !!e)) continue;
      entries.push(...parts);
    }
    if (entries.some((e) => /^(fig|tbl|eq):/.test(e.key))) continue;
    found.push({
      from: start,
      to: m.index + raw.length,
      raw,
      entries,
      keys: entries.map((x) => x.key),
      pages: entries.map((x) => x.value),
    });
  }
  return found;
}
// Generated links follow a citation in source order. The first is the
// selected attachment. Later links can point to translations or mapped PDFs.
export function fragmentMark(
  href: string,
  item: Item,
  vault: string,
): Mark | undefined {
  if (!/^obsidian:\/\/(?:zotwrite|science|zotlit)-fragment\?/i.test(href))
    return;
  const q = new URLSearchParams(href.slice(href.indexOf("?") + 1));
  const attachment = q.get("attachment");
  if (
    q.get("item") !== item.key ||
    (q.has("vault") && q.get("vault") !== vault) ||
    !attachment ||
    !item.files.some((f) => f.key === attachment)
  )
    return;
  const mark: Mark = { attachment };
  for (const key of [
    "selection",
    "ref",
    "digest",
    "html",
    "layout",
    "documentId",
    "blocks",
    "mapFile",
    "partner",
    "pdfHash",
    "area",
    "annotation",
    "object",
  ] as const) {
    const value = q.get(key);
    if (value) mark[key] = value;
  }
  const page = Number(q.get("page"));
  if (Number.isSafeInteger(page) && page > 0) mark.page = page;
  return mark;
}
export function citedMark(
  text: string,
  item: Item,
  items: Map<string, Item>,
  vault: string,
  position?: number,
) {
  const cites = parse(text).filter((c) =>
    c.keys.some((k) => items.get(k) === item),
  );
  const origin = (c: Citation) => {
    const end = text.indexOf("\n", c.to);
    const tail = text.slice(c.to, end < 0 ? undefined : end);
    for (const group of tail.matchAll(
      /[ \t]*(?:·[ \t]*)?\[[^\]\n]*\]\((obsidian:\/\/(?:zotwrite|science|zotlit)-fragment\?[^)\s]+)\)/gy,
    )) {
      const mark = fragmentMark(group[1], item, vault);
      if (mark) return mark;
    }
  };
  if (position !== undefined) {
    const exact = cites.find((c) => c.from === position);
    if (exact) return origin(exact);
  }
  for (const cite of cites) {
    const mark = origin(cite);
    if (mark) return mark;
  }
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
export function authorText(
  c: Citation,
  items: Map<string, Item>,
  lang: string,
) {
  if (c.entries[0]?.mode !== "author") return "";
  const rec = items.get(c.keys[0])?.csl;
  const people = rec?.author?.length ? rec.author : rec?.editor || [];
  const names = people
    .map((a) => {
      if (
        a.family &&
        a.given &&
        people.some(
          (other) =>
            other !== a && other.family === a.family && other.given !== a.given,
        )
      ) {
        const initials = a.given
          .split(/[.\s-]+/u)
          .filter(Boolean)
          .map((part) => part.charAt(0) + ".")
          .join(" ");
        return initials + " " + a.family;
      }
      return a.literal || a.family || a.given;
    })
    .filter(Boolean);
  const en = lang === "en-US";
  return (
    (names.length > 2
      ? names[0] + (en ? " et al." : " и др.")
      : names.join(en ? " and " : " и ") || rec?.title || c.keys[0]) + " "
  );
}
export function renderCitations(
  cites: Citation[],
  items: Map<string, Item>,
  style: string,
  locale: string,
  lang = "ru-RU",
  noteIndex?: Map<Citation, number>,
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
    lang,
    true,
  );
  engine.setOutputFormat("text");
  engine.updateItems(ids);
  const valid = cites.filter((c) => c.keys.every((k) => items.has(k)));
  const clusters = valid.map((c, i) => ({
    citationID: "z" + i,
    properties: { noteIndex: noteIndex?.get(c) || 0 },
    citationItems: c.keys.map((k, j) => ({
      id: items.get(k)!.cite,
      ...citeOptions(c.entries[j]),
    })),
  }));
  if (clusters.length) {
    const rendered = engine.rebuildProcessorState(clusters, "text");
    for (const [id, , value] of rendered) {
      const c = valid[Number(id.slice(1))];
      labels.set(c.raw, authorText(c, items, lang) + value.trim());
    }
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
