import { language } from "./i18n";

export const locatorNames = {
  page: ["Page", "Страница", "p.", "с.", "pp", "стр", "c"],
  chapter: ["Chapter", "Глава", "chap.", "гл.", "ch"],
  section: ["Section", "Раздел", "sec.", "разд.", "§"],
  paragraph: ["Paragraph", "Параграф", "para.", "п.", "абз", "¶"],
  figure: ["Figure", "Рисунок", "fig.", "рис."],
  table: ["Table", "Таблица", "tbl.", "табл."],
  volume: ["Volume", "Том", "vol.", "т."],
  appendix: ["Appendix", "Приложение", "app.", "прил."],
} as const;
export type Locator = keyof typeof locatorNames;
export type Entry = {
  key: string;
  kind: Locator;
  value: string;
  prefix?: string;
  suffix?: string;
  mode?: "suppress" | "author";
};
export const locatorKinds = Object.keys(locatorNames) as Locator[];
const byName = new Map<string, Locator>();
for (const kind of locatorKinds)
  for (const word of locatorNames[kind])
    byName.set(word.toLowerCase().replace(/\.$/, ""), kind);

export const locatorTitle = (kind: Locator) =>
  locatorNames[kind][language === "ru" ? 1 : 0];
export function validLocation(s: string) {
  return (
    s.length <= 160 &&
    s
      .split(/\s*,\s*/)
      .every((part) =>
        /^(?:\p{L}?\d+(?:[.-]\d+)*\p{L}?|[ivxlcdm]+|\p{L})(?:\s*[-–—]\s*(?:\p{L}?\d+(?:[.-]\d+)*\p{L}?|[ivxlcdm]+|\p{L}))?$/iu.test(
          part,
        ),
      )
  );
}
export function parseEntry(part: string): Entry | undefined {
  const match = /^(?:(.+?)\s+)?(-?)@([\p{L}\d_:.+-]+)(.*)$/u.exec(part.trim());
  if (!match) return;
  const [, prefix, minus, key, tail] = match;
  const entry: Entry = { key, kind: "page", value: "" };
  if (prefix) {
    if (/[@;[\]]/.test(prefix)) return;
    entry.prefix = prefix;
  }
  if (minus) entry.mode = "suppress";
  if (!tail) return entry;
  if (/[@;[\]\r\n]/.test(tail)) return;
  if (/^\s+\S/.test(tail)) return { ...entry, suffix: tail.trim() };
  if (!tail.startsWith(",")) return;
  const rest = tail.slice(1).trim();
  const m = /^([\p{L}]+|[§¶])(?:\.\s*|\s+)(.+)$/u.exec(rest);
  const kind = m ? byName.get(m[1].toLowerCase()) : "page";
  const value = (m?.[2] ?? rest).trim();
  if (!kind && !/\d/u.test(rest)) return { ...entry, suffix: tail };
  if (!kind || !value || value.length > 512) return;
  if (!validLocation(value)) {
    const split = /^(.+?)\s+([^\d,\s].*)$/u.exec(value);
    if (split && validLocation(split[1]) && !/^[-–—]/.test(split[2]))
      return { ...entry, kind, value: split[1], suffix: split[2] };
  }
  if (validLocation(value)) return { ...entry, kind, value };
  const cut = /^,\s*[^,\d\s]/u;
  for (
    let i = value.lastIndexOf(",");
    i > 0;
    i = value.lastIndexOf(",", i - 1)
  ) {
    const tail = value.slice(i);
    if (
      validLocation(value.slice(0, i)) &&
      cut.test(tail) &&
      !validLocation(tail.slice(1).trim())
    )
      return { ...entry, kind, value: value.slice(0, i), suffix: tail };
  }
  if (/^[\p{L}]+$/u.test(rest)) return { ...entry, suffix: tail };
}
export function formatGroup(entries: Entry[], lang = language) {
  const locator = (e: Entry) =>
    e.value ? locatorNames[e.kind][lang === "ru" ? 3 : 2] + " " + e.value : "";
  const suffix = (e: Entry) =>
    e.suffix ? (/^[,.:!?]/.test(e.suffix) ? "" : " ") + e.suffix : "";
  const first = entries[0];
  if (entries.length === 1 && first.mode === "author") {
    const extra = locator(first) + suffix(first);
    return "@" + first.key + (extra ? " [" + extra.trim() + "]" : "");
  }
  return (
    "[" +
    entries
      .map(
        (e) =>
          (e.prefix ? e.prefix + " " : "") +
          (e.mode === "suppress" ? "-" : "") +
          "@" +
          e.key +
          (e.value ? ", " + locator(e) : "") +
          suffix(e),
      )
      .join("; ") +
    "]"
  );
}
export function citeOptions(e: Entry) {
  return {
    ...(e.mode ? { "suppress-author": true } : {}),
    ...(e.prefix ? { prefix: e.prefix + " " } : {}),
    ...(e.suffix
      ? { suffix: (/^[,.:!?]/.test(e.suffix) ? "" : " ") + e.suffix }
      : {}),
    ...(e.value ? { locator: e.value, label: e.kind } : {}),
  };
}
