import { t } from "./i18n";
export type Attachment = {
  key: string;
  path: string;
  kind: "html" | "pdf";
  lang: string;
};
type Creator = { literal?: string; given?: string; family?: string };
export type CslRecord = {
  [field: string]: unknown;
  title?: string;
  DOI?: string;
  "container-title"?: string;
  id?: string;
  page?: string;
  issued?: { "date-parts": number[][] };
  author?: Creator[];
  editor?: Creator[];
  translator?: Creator[];
  "container-author"?: Creator[];
  "collection-editor"?: Creator[];
};
export type Highlight = {
  id: string;
  identity: string;
  body: string;
  comment: string;
  color: string;
  mark: Mark;
  locator?: string;
  imported?: boolean;
  original?: string;
  rects?: number[][];
};
export type Item = {
  abstract?: string;
  profileId?: string;
  libraryId?: number;
  itemKey?: string;
  tags?: string[];
  annotations?: Highlight[];
  related?: string[];
  cites?: string[];
  key: string;
  library: string;
  folders: string[];
  files: Attachment[];
  cite: string;
  raw: string;
  aliases: string[];
  identity: string;
  csl: CslRecord;
  uri: string;
  id: number;
  search: string;
};
export type Catalog = {
  primary?: string;
  items: Item[];
  folders: Record<string, { path: string; name: string }[]>;
  errors: string[];
  stamp: string;
  profile: string;
};
export type Mark = {
  attachment: string;
  page?: number;
  selection?: string;
  ref?: string;
  digest?: string;
  html?: string;
  layout?: string;
  documentId?: string;
  blocks?: string;
  mapFile?: string;
  partner?: string;
  pdfHash?: string;
  area?: string;
  annotation?: string;
  object?: string;
};
export type Clip = {
  item: Item;
  file: Attachment;
  mark: Mark;
  body: string;
  plain: string;
  mapped?: import("./source-map").SelectionMap;
  locator?: string;
  range: Range;
  refs?: Map<string, Mark>;
  original?: string;
};
export type Page = { number: number; label?: string; text: string };
export type Hit = {
  firstStop?: number;
  endStart?: number;
  page: number;
  end: number;
  start: number;
  stop: number;
  mapped?: import("./source-map").SelectionMap;
  locator?: string;
  attachment: string;
};
export const clean = (s: string) =>
  s
    .normalize("NFC")
    .replaceAll("\u0000", "")
    .replaceAll("\u00ad", "")
    .replace(/\s+/gu, " ")
    .trim();
export const fold = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\d]/gu, "");
// Zotero Science links in existing notes and exported documents remain valid.
export const hasFragment = (text: string) =>
  /obsidian:\/\/(?:zotwrite|science)-fragment\?/.test(text);
export function link(vault: string, item: string, m: Mark) {
  const data = new URLSearchParams({ vault, item });
  for (const [k, v] of Object.entries(m))
    if (v !== undefined) data.set(k, String(v));
  return "obsidian://zotwrite-fragment?" + data.toString();
}
export function esc(s: string) {
  return s.replace(/[\\\x60*_[\]<>@~$|]/g, "\\$&");
}

export function versionLabels(item: Item) {
  const raw = item.files.map((f) => {
    const label = [f.kind.toUpperCase(), f.lang].filter(Boolean).join(" ");
    if (f.kind !== "html") return label;
    const source = f.path
      .split(/[\\/]/)
      .pop()
      ?.match(/\[SRC ([A-Z0-9]{8})\]/i)?.[1];
    return source &&
      item.files.some((p) => p.kind === "pdf" && p.key === source.toUpperCase())
      ? label + " · PDF"
      : label;
  });
  return raw.map((s, i) =>
    raw.indexOf(s) === raw.lastIndexOf(s)
      ? s
      : s + " · " + (1 + raw.slice(0, i).filter((x) => x === s).length),
  );
}
export const cite = (key: string, page?: string) =>
  "[@" + key + (page ? t("locator") + page : "") + "]";
export function mdQuote(body: string) {
  return (
    body
      .trim()
      // Live Preview can display literal quote markers inside multiline math.
      .replace(/\$\$\n([^$]+?)\n\$\$/g, (raw, eq: string) =>
        eq.includes("%") ? raw : "$$" + eq.replace(/\s*\n\s*/g, " ") + "$$",
      )
      .split("\n")
      .map((line) => "> " + line)
      .join("\n")
  );
}
