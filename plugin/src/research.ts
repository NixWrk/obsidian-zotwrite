import type { Item, Highlight, Catalog, CslRecord } from "./model";
import { esc, clean } from "./model";
import { parse, bind } from "./citations";
import { queryLibrary, type Scope } from "./library";
import { t } from "./i18n";
import { details } from "./work";

export type Search = Scope & {
  name: string;
  q: string;
  tag: string;
  year: string;
  journal: string;
};
export function collection(catalog: Catalog, s: Search) {
  return queryLibrary(catalog, s, s.q)
    .map((c) => c.item)
    .filter(
      (a) =>
        (!s.year ||
          String(a.csl.issued?.["date-parts"]?.[0]?.[0]) === s.year) &&
        (!s.journal ||
          a.csl["container-title"]
            ?.toLowerCase()
            .includes(s.journal.toLowerCase())) &&
        (!s.tag ||
          a.tags?.some((tag) => tag.toLowerCase() === s.tag.toLowerCase())),
    );
}
export function mergeMarks(items: Item[], local: Highlight[]) {
  const merged = new Map<string, Highlight>();
  for (const i of items)
    for (const m of i.annotations || []) merged.set(m.id, m);
  for (const m of local) {
    const original = merged.get(m.id);
    merged.set(
      m.id,
      original
        ? {
            ...original,
            comment: m.comment,
            color: m.color,
            original: original.comment,
          }
        : m,
    );
  }
  return [...merged.values()];
}
export function zoteroLink(item: Item) {
  const group = /\/groups\/(\d+)\/items\//.exec(item.uri)?.[1];
  const key = item.itemKey || item.key.slice(0, 8);
  return /^[A-Z0-9]{8}$/.test(key)
    ? "zotero://select/" +
        (group ? "groups/" + group : "library") +
        "/items/" +
        key
    : "";
}
export function graph(items: Item[], text: string) {
  const cited = bind(items);
  const edges = new Map<
    string,
    { a: Item; b: Item; explicit: boolean; directed: boolean }
  >();
  const link = (a: Item, b: Item, explicit: boolean, directed = false) => {
    if (a === b) return;
    const key = directed
      ? a.identity + ">" + b.identity
      : [a.identity, b.identity].sort().join(":");
    if (!edges.has(key) || explicit)
      edges.set(key, { a, b, explicit, directed });
  };
  const uri = new Map(items.filter((a) => a.uri).map((a) => [a.uri, a]));
  for (const a of items)
    for (const r of a.related || []) {
      const b = uri.get(r);
      if (b) link(a, b, true);
    }
  for (const a of items)
    for (const id of a.cites || []) {
      const dest = cited.get(id);
      if (dest) link(a, dest, true, true);
    }
  for (const c of parse(text)) {
    const group = c.keys.map((k) => cited.get(k)).filter((a): a is Item => !!a);
    for (const [i, a] of group.entries())
      for (const b of group.slice(i + 1)) link(a, b, false);
  }
  return [...edges.values()];
}
export function tableCell(text: string) {
  return esc(clean(text));
}
export function comparison(items: Item[]) {
  const header = [
    t("article"),
    t("authorsField"),
    t("year11"),
    t("journal11"),
    "DOI",
    t("materialSource"),
  ];
  return [
    "| " + header.join(" | ") + " |",
    "|" + header.map(() => " --- |").join(""),
    ...items.map((item) => {
      const d = details(item);
      return (
        "| " +
        [d.title, d.full, String(d.year || ""), d.source, item.csl.DOI || ""]
          .map(tableCell)
          .join(" | ") +
        " | [@" +
        item.cite +
        "] |"
      );
    }),
  ].join("\n");
}
function unitIndex(kind: string, text: string) {
  const src = "0123456789+-=";
  const map = kind === "sup" ? "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼" : "₀₁₂₃₄₅₆₇₈₉₊₋₌";
  if ([...text].every((c) => src.includes(c)))
    return [...text].map((c) => map[src.indexOf(c)]).join("");
  return (kind === "sup" ? "^" : "_") + "(" + text + ")";
}
export function tableMarkdown(table: HTMLTableElement) {
  const rows = Array.from(table.rows);
  if (!rows.length || rows.length > 500) return;
  const width = rows[0].cells.length;
  if (
    !width ||
    width > 50 ||
    table.querySelector("table,img,.zs-math") ||
    rows.some(
      (row) =>
        row.cells.length !== width ||
        Array.from(row.cells).some((c) => c.rowSpan !== 1 || c.colSpan !== 1),
    )
  )
    return;
  const lines = rows.map(
    (row) =>
      "| " +
      Array.from(row.cells, (c) => {
        const clone = c.cloneNode(true) as HTMLElement;
        clone
          .querySelectorAll("sup,sub")
          .forEach((n) =>
            n.replaceWith(unitIndex(n.localName, n.textContent || "")),
          );
        return tableCell(clone.textContent || "");
      }).join(" | ") +
      " |",
  );
  lines.splice(1, 0, "|" + " --- |".repeat(width));
  return lines.join("\n");
}
export const offlineFile = "ZotWrite-library.json";
export type Portable = { key: string; origin: string; data: CslRecord };
const safeKey = /^[\p{L}\d_][\p{L}\d_.:+-]*$/u;
const portableKeys = new Set(
  "title type author editor translator issued accessed container-title collection-title volume issue page number article-number DOI URL ISBN ISSN publisher publisher-place edition language event-title".split(
    " ",
  ),
);
export function portableData(data: CslRecord) {
  const result: CslRecord = {};
  for (const [k, v] of Object.entries(data)) {
    if (
      !portableKeys.has(k) ||
      !v ||
      (k === "URL" && (typeof v !== "string" || !/^https?:\/\//i.test(v)))
    )
      continue;
    if (
      /(?:file|obsidian|zotero):|(?:^|[\s"])[A-Za-z]:[\\/]|\\\\\\\\|(?:^|[\s"])(?:\/Users\/|\/home\/)/i.test(
        JSON.stringify(v),
      )
    )
      continue;
    if (
      (typeof v === "string" || typeof v === "number") &&
      !["author", "editor", "translator", "issued", "accessed"].includes(k)
    )
      result[k] = v;
    else if (
      ["author", "editor", "translator"].includes(k) &&
      Array.isArray(v)
    ) {
      result[k] = v.map((a: Record<string, unknown>) =>
        Object.fromEntries(
          Object.entries(a || {}).filter(
            ([field, name]) =>
              [
                "family",
                "given",
                "literal",
                "suffix",
                "non-dropping-particle",
              ].includes(field) && typeof name === "string",
          ),
        ),
      );
    } else if ((k === "issued" || k === "accessed") && typeof v === "object") {
      const parts = (v as Record<string, unknown>)["date-parts"];
      if (
        Array.isArray(parts) &&
        parts.every((row) => Array.isArray(row) && row.every(Number.isFinite))
      )
        result[k] = { "date-parts": parts };
    }
  }
  return result;
}
export function portableRows(items: Item[]): Portable[] {
  return items.map((a) => ({
    key: a.cite,
    origin: a.identity,
    data: portableData(a.csl),
  }));
}
export function readPortable(text: string): Portable[] {
  const obj = JSON.parse(text) as { version: number; records: Portable[] };

  if (
    obj?.version !== 1 ||
    !Array.isArray(obj.records) ||
    obj.records.some(
      (r) =>
        !r ||
        typeof r.key !== "string" ||
        !safeKey.test(r.key) ||
        typeof r.origin !== "string" ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(r.origin) ||
        !r.data ||
        typeof r.data !== "object" ||
        Array.isArray(r.data),
    )
  )
    throw Error(t("offlineError"));
  if (new Set(obj.records.map((r) => r.key)).size !== obj.records.length)
    throw Error(t("offlineError"));
  return obj.records.map((r) => ({
    key: r.key,
    origin: r.origin,
    data: portableData(r.data),
  }));
}
export function reconcile(
  previous: Portable[],
  next: Portable[],
  choices = new Map<string, boolean>(),
) {
  if (new Set(next.map((a) => a.key)).size !== next.length)
    throw Error(t("offlineError"));
  const rows = new Map(previous.map((a) => [a.key, a])),
    conflicts: { old: Portable; fresh: Portable }[] = [];
  for (const a of next) {
    const old = rows.get(a.key);
    if (
      old &&
      (old.origin !== a.origin ||
        JSON.stringify(old.data) !== JSON.stringify(a.data))
    ) {
      if (!choices.has(a.key)) conflicts.push({ old, fresh: a });
      if (!choices.get(a.key)) continue;
    }
    rows.set(a.key, a);
  }
  return { rows: [...rows.values()], conflicts };
}
export function offlineItems(rows: Portable[]): Item[] {
  return rows.map(({ key, origin, data }, i) => ({
    cite: key,
    identity: origin,
    key,
    aliases: [],
    csl: { ...data, id: key },
    uri: "",
    id: i + 1,
    library: t("snapshot11"),
    files: [],
    folders: [],
    raw: key,
    search: (key + " " + JSON.stringify(data)).toLowerCase(),
  }));
}
