import { parse, visible } from "./citations";
import { t } from "./i18n";
import type { Item } from "./model";

export type Journal = {
  id: string;
  name: string;
  csl: string;
  template: string;
  lang: "ru-RU" | "en-US";
  doi: boolean;
  issue: boolean;
  pages: boolean;
  web: boolean;
};
export function defaults(): Journal {
  return {
    id: "",
    name: "",
    csl: "",
    template: "",
    lang: "ru-RU",
    doi: false,
    issue: false,
    pages: false,
    web: false,
  };
}
export function journalFor(
  settings: {
    journals: Journal[];
    journal: string;
    csl: string;
    template: string;
  },
  meta: Record<string, unknown> = {},
) {
  const id =
    typeof meta["zotwrite-journal"] === "string"
      ? meta["zotwrite-journal"]
      : settings.journal;
  const match = settings.journals.find((p) => p.id === id);
  const journal = {
    ...defaults(),
    csl: settings.csl,
    template: settings.template,
    ...match,
  };
  if (typeof meta.csl === "string" && meta.csl) journal.csl = meta.csl;
  if (typeof meta["reference-doc"] === "string")
    journal.template = meta["reference-doc"];
  if (meta.lang === "en-US" || meta.lang === "en") journal.lang = "en-US";
  if (meta.lang === "ru-RU" || meta.lang === "ru") journal.lang = "ru-RU";
  return { ...journal, unknown: id && id !== "default" && !match ? id : "" };
}
export type Placement = "inline" | "footnote" | "endnote";
export type NoteDef = {
  id: string;
  kind: Exclude<Placement, "inline">;
  body: string;
  from: number;
  to: number;
  refs: number[];
  duplicate?: boolean;
};
export function footnotes(text: string) {
  const notes = new Map<string, NoteDef>();
  const clean = visible(text);
  for (const m of clean.matchAll(
    /^\[\^([\p{L}\d_.-]+)\]:[ \t]*[^\n]*(?:\n(?:[ \t]*\n)?(?: {4}|\t)[^\n]*)*/gmu,
  )) {
    const id = m[1],
      from = m.index,
      to = from + m[0].length;
    const body = text
      .slice(from, to)
      .replace(/^\[\^[^\]]+\]:[ \t]*/, "")
      .replace(/\n(?: {4}|\t)/g, "\n")
      .trimEnd();
    const existing = notes.get(id);
    if (existing) existing.duplicate = true;
    else
      notes.set(id, {
        id,
        body,
        from,
        to,
        kind: id.startsWith("zw-e-") ? "endnote" : "footnote",
        refs: [],
      });
  }
  for (const m of clean.matchAll(/\[\^([\p{L}\d_.-]+)\](?!:)/gu))
    notes.get(m[1])?.refs.push(m.index);
  return notes;
}
export function placementAt(text: string, pos: number) {
  return [...footnotes(text).values()].find((n) => pos >= n.from && pos < n.to);
}
export function moveCitation(
  text: string,
  from: number,
  to: number,
  insert: string,
  kind: Placement,
) {
  const current = placementAt(text, from);
  const change = { from, to, insert };
  if ((current?.kind || "inline") === kind) return [change];
  if (
    current &&
    (current.duplicate ||
      current.refs.length !== 1 ||
      (current.refs[0] >= current.from && current.refs[0] < current.to))
  )
    throw Error(t("sharedNote"));
  const oldRef = current ? "[^" + current.id + "]" : "";
  const start = current?.refs[0] ?? from;
  const end = current ? start + oldRef.length : to;
  const body = current
    ? text.slice(current.from, from).replace(/^\[\^[^\]]+\]:[ \t]*/, "") +
      insert +
      text.slice(to, current.to).replace(/\r$/, "")
    : insert;
  if (kind === "inline") {
    const inline = body.replace(/\n(?: {4}|\t)/g, "\n").replace(/[ \t]+$/, "");
    const punct =
      /[.!?,;:]/.test(text[end] || "") && inline.endsWith(text[end]);
    return [
      { from: start, to: end + (punct ? 1 : 0), insert: inline },
      { from: current!.from, to: current!.to, insert: "" },
    ];
  }
  let n = 1;
  const stem = kind === "footnote" ? "zw-f-" : "zw-e-";
  while (text.includes("[^" + stem + n + "]")) n++;
  const ref = "[^" + stem + n + "]";
  const marker = { from: start, to: end, insert: ref };
  if (current)
    return [
      marker,
      { from: current.from, to: current.to, insert: ref + ": " + body },
    ];
  return [
    marker,
    {
      from: text.length,
      to: text.length,
      insert: "\n\n" + ref + ": " + body + "\n",
    },
  ];
}
export const objectPattern =
  /\{#((?:fig|tbl|eq):[\p{L}\d_.-]+)\}|\[@((?:fig|tbl|eq):[\p{L}\d_.-]+)\]/gu;
export type ObjectMark = {
  key: string;
  number: number;
  kind: string;
  bookmark: string;
  from: number;
};
export function objects(text: string) {
  const map = new Map<string, ObjectMark>(),
    counts = new Map<string, number>(),
    bad: { from: number; key: string }[] = [];
  const matches = [...visible(text).matchAll(objectPattern)];
  for (const m of matches)
    if (m[1]) {
      const key = m[1],
        kind = key.split(":")[0];
      if (map.has(key)) {
        bad.push({ from: m.index, key });
        continue;
      }
      const number = (counts.get(kind) || 0) + 1;
      counts.set(kind, number);
      map.set(key, {
        key,
        kind,
        number,
        bookmark: "zw_" + kind + "_" + number,
        from: m.index,
      });
    }
  for (const m of matches)
    if (m[2] && !map.has(m[2])) bad.push({ from: m.index, key: m[2] });
  return {
    map,
    bad,
    marks: matches.map((m) => ({
      from: m.index,
      to: m.index + m[0].length,
      raw: m[0],
      target: map.get(m[1] || m[2]),
      ref: !!m[2],
    })),
  };
}
export function objectLabel(kind: string, en: boolean) {
  return kind === "fig"
    ? en
      ? "Figure"
      : "Рисунок"
    : kind === "tbl"
      ? en
        ? "Table"
        : "Таблица"
      : en
        ? "Equation"
        : "Формула";
}
export function objectText(
  mark: ReturnType<typeof objects>["marks"][number],
  en: boolean,
) {
  const target = mark.target;
  if (!target) return mark.raw;
  const label = objectLabel(target.kind, en);
  if (target.kind === "eq")
    return (mark.ref ? label + " " : "") + "(" + target.number + ")";
  return label + " " + target.number;
}
export function orderedCitations(text: string) {
  const groups = parse(text);
  if (!text.includes("[^")) return groups;
  const notes = [...footnotes(text).values()].filter((n) => n.refs.length);
  const rank = (pos: number) =>
    notes.find((n) => n.from <= pos && pos < n.to)?.refs[0] ?? pos;
  return groups.sort((a, b) => rank(a.from) - rank(b.from));
}
export type Issue = {
  group:
    | "lostRecord"
    | "mandatory"
    | "unconfirmed"
    | "recommended"
    | "aliasIssue"
    | "crossIssue";
  from: number;
  to: number;
  detail: string;
  record?: string;
};
export function audit(
  text: string,
  items: Map<string, Item>,
  journal: Journal,
) {
  const issues: Issue[] = [],
    groups = parse(text);
  for (const c of groups) {
    for (const entry of c.entries) {
      const add = (group: Issue["group"], detail: string) =>
        issues.push({
          group,
          from: c.from,
          to: c.to,
          detail,
          record: entry.key,
        });
      const key = entry.key,
        item = items.get(key);
      if (!item) {
        add("lostRecord", key);
        continue;
      }
      if (item.cite !== key) add("aliasIssue", key + " → " + item.cite);
      const a = item.csl,
        title = a.title || key;
      const fields: string[] = [],
        optional: string[] = [];
      if (!a.title) fields.push(t("titleField"));
      const web = a.type === "webpage" || a.type === "post-weblog";
      if (!a.issued?.["date-parts"]?.[0]?.[0]) fields.push(t("yearField"));
      if (!a.author?.length && !a.editor?.length && !web)
        fields.push(t("authorsField"));
      if (web) {
        if (!a.URL) fields.push("URL");
        if (!a.accessed) optional.push(t("accessField"));
        (journal.web ? fields : optional).push(t("webRecords"));
      }
      if (a.type === "article-journal") {
        if (!a["container-title"]) fields.push(t("journalField"));
        if (!a.page && !a["article-number"] && !a.number)
          fields.push(t("pagesField"));
        if (!a.volume) optional.push(t("volumeField"));
        if (!a.issue) (journal.issue ? fields : optional).push(t("issueField"));
      }
      if (a.type === "book" || a.type === "chapter") {
        if (!a.publisher) fields.push(t("publisherField"));
        if (a.type === "chapter" && !a["container-title"])
          fields.push(t("bookField"));
        if (!a.ISBN) optional.push("ISBN");
      }
      if (a.type === "thesis" && !a.publisher) fields.push(t("institution"));
      if (
        a.type === "paper-conference" &&
        !a["container-title"] &&
        !a["event-title"]
      )
        fields.push(t("conference"));
      if (!web && !a.DOI) (journal.doi ? fields : optional).push("DOI");
      if (fields.length) add("mandatory", fields.join(", ") + " · " + title);
      if (optional.length)
        add("recommended", optional.join(", ") + " · " + title);
      const fragment =
        /^[ \t·]*(?:\[[^\]\n]*\]\(obsidian:\/\/(?:zotwrite|science|zotlit)-fragment\?)/.test(
          text.slice(c.to, c.to + 200),
        );
      if (
        !(entry.kind === "page" && entry.value) &&
        (journal.pages || fragment)
      )
        add(
          "unconfirmed",
          t(
            fragment && /^\s*·?\s*\[HTML/.test(text.slice(c.to, c.to + 40))
              ? "unmapped11"
              : "noLocator11",
          ) +
            " · " +
            title,
        );
    }
  }
  const notes = footnotes(text);
  for (const note of notes.values())
    if (note.duplicate || !note.refs.length)
      issues.push({
        group: "crossIssue",
        from: note.from,
        to: note.to,
        detail: t("notesInvalid") + " · " + note.id,
      });
  for (const m of visible(text).matchAll(/\[\^([\p{L}\d_.-]+)\](?!:)/gu))
    if (!notes.has(m[1]))
      issues.push({
        group: "crossIssue",
        from: m.index,
        to: m.index + m[0].length,
        detail: t("notesInvalid") + " · " + m[1],
      });
  for (const err of objects(text).bad)
    issues.push({
      group: "crossIssue",
      from: err.from,
      to: err.from + err.key.length + 3,
      detail: err.key,
    });
  return { issues, count: new Set(groups.flatMap((g) => g.keys)).size };
}
