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
export type Entry = { key: string; kind: Locator; value: string };
export const locatorKinds = Object.keys(locatorNames) as Locator[];
const byName = new Map<string, Locator>();
for (const kind of locatorKinds)
  for (const word of locatorNames[kind])
    byName.set(word.toLowerCase().replace(/\.$/, ""), kind);

export const locatorTitle = (kind: Locator) =>
  locatorNames[kind][language === "ru" ? 1 : 0];
export function validLocation(s: string) {
  return (
    s.length <= 64 &&
    /^(?:\p{L}?\d+(?:[.-]\d+)*\p{L}?|[ivxlcdm]+|\p{L})(?:\s*[-–—]\s*(?:\p{L}?\d+(?:[.-]\d+)*\p{L}?|[ivxlcdm]+|\p{L}))?$/iu.test(
      s,
    )
  );
}
export function parseEntry(part: string): Entry | undefined {
  const match = /^@([\p{L}\d_:.+-]+)(?:,\s*(.+))?$/u.exec(part);
  if (!match) return;
  const [, key, rest] = match;
  if (!rest) return { key, kind: "page", value: "" };
  const m = /^([\p{L}]+|[§¶])(?:\.\s*|\s+)(.+)$/u.exec(rest);
  const kind = m ? byName.get(m[1].toLowerCase()) : "page";
  const value = (m?.[2] ?? rest).trim();
  if (!kind || !validLocation(value)) return;
  return { key, kind, value };
}
export function formatGroup(entries: Entry[], lang = language) {
  return (
    "[" +
    entries
      .map(
        ({ key, kind, value }) =>
          "@" +
          key +
          (value
            ? ", " + locatorNames[kind][lang === "ru" ? 3 : 2] + " " + value
            : ""),
      )
      .join("; ") +
    "]"
  );
}
