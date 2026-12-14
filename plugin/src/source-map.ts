import type { Attachment } from "./model";

type Rect = [number, number, number, number];
export type Span = {
  page: number;
  rects: Rect[];
  printed: string | null;
  evidence?: string;
};
type Block = { status: string; spans: Span[] };
export type ArticleMap = {
  id: string;
  hash: string;
  lang: string;
  blocks: Map<string, Block>;
};
export type SelectionMap = { map: ArticleMap; ids: string[]; whole: boolean };
const sha = /^[a-f0-9]{64}$/;
const blockId = /^b-[1-9]\d{0,8}$/;
function validRect(r: unknown): r is Rect {
  return (
    Array.isArray(r) &&
    r.length === 4 &&
    r.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) &&
    r[0] < r[2] &&
    r[1] < r[3]
  );
}
function block(el: Element): Block | null {
  const status = el.getAttribute("data-z2m-pdf-status") || "";
  const raw = el.getAttribute("data-z2m-pdf-spans");
  if (["ambiguous", "unmapped"].includes(status))
    return raw === null ? { status, spans: [] } : null;
  if (!["located", "page-only"].includes(status) || !raw || raw.length > 262144)
    return null;
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr) || !arr.length || arr.length > 256) return null;
    const spans: Span[] = [];
    for (const s of arr) {
      if (
        !Number.isSafeInteger(s?.page) ||
        s.page < 1 ||
        s.page < (spans.at(-1)?.page ?? 1) ||
        !Array.isArray(s.rects) ||
        s.rects.length > 2048 ||
        !s.rects.every(validRect) ||
        (status === "located" && !s.rects.length)
      )
        return null;
      const evidence = typeof s.evidence === "string" ? s.evidence.trim() : "";
      const printed =
        evidence &&
        typeof s.printed === "string" &&
        /^(?:[eE]?\d+|[ivxlcdm]+)(?:-\d+)?$/i.test(s.printed) &&
        s.printed.length < 32
          ? s.printed
          : null;
      spans.push({ page: s.page, rects: s.rects, printed, evidence });
    }
    return { status, spans };
  } catch {
    return null;
  }
}

// A template is inert, including images and scripts. Its parser drops the html
// tag, so read the actual root attributes separately through another template.
export function readMap(
  doc: Document,
  raw: string,
  fragment?: DocumentFragment,
): ArticleMap | undefined {
  const head =
    /^(?:\s|<!doctype[^>]*>|<!--[\s\S]*?-->)*<html\b((?:[^>"']|"[^"]*"|'[^']*')*)>/i.exec(
      raw,
    )?.[1];
  if (!head || !/data-z2m-map-version/i.test(head)) return;
  const root = doc.createElement("template");
  root.innerHTML = "<div" + head + "></div>";
  const data = (root.content.firstElementChild as HTMLElement)?.dataset;
  const id = data?.z2mDocumentId || "";
  if (data?.z2mMapVersion !== "1" || !/^d-[a-f0-9]{64}$/.test(id)) return;
  if (!fragment) {
    const template = doc.createElement("template");
    template.innerHTML = raw;
    fragment = template.content;
  }
  const blocks = new Map<string, Block>(),
    seen = new Set<string>();
  for (const el of fragment.querySelectorAll("[data-z2m-block-id]")) {
    const key = el.getAttribute("data-z2m-block-id")!;
    if (seen.has(key) || el.parentElement?.closest("[data-z2m-block-id]"))
      return;
    seen.add(key);
    if (!blockId.test(key)) continue;
    const parsed = block(el);
    if (parsed) blocks.set(key, parsed);
  }
  return {
    id,
    lang: (root.content.firstElementChild?.getAttribute("lang") || "")
      .toLowerCase()
      .split("-")[0],
    hash: data.z2mSourcePdfSha256 || "",
    blocks,
  };
}

export function selectedMap(
  root: HTMLElement,
  range: Range,
  map: ArticleMap,
): SelectionMap | undefined {
  const ids: string[] = [],
    chunks: string[] = [];
  let whole = true;
  for (const el of root.querySelectorAll<HTMLElement>("[data-z2m-block-id]")) {
    if (!range.intersectsNode(el)) continue;
    const part = root.ownerDocument.createRange();
    part.selectNodeContents(el);
    if (part.compareBoundaryPoints(0, range) < 0)
      part.setStart(range.startContainer, range.startOffset);
    if (part.compareBoundaryPoints(2, range) > 0)
      part.setEnd(range.endContainer, range.endOffset);
    if (!part.toString().trim()) continue;
    const id = el.dataset.z2mBlockId!;
    if (!map.blocks.has(id)) return;
    ids.push(id);
    chunks.push(part.toString());
    if (part.toString().trim() !== el.textContent?.trim()) whole = false;
  }
  if (!ids.length || ids.length > 256) return;
  // Refuse to attribute a mixed selection when part lies outside mapped blocks.
  if (
    chunks.join("").replace(/\s/g, "") !== range.toString().replace(/\s/g, "")
  )
    return;
  return { map, ids, whole };
}
export function htmlPair(map: ArticleMap, other: ArticleMap, ids: string[]) {
  return (
    map.id === other.id &&
    ids.length > 0 &&
    ids.every((id) => map.blocks.has(id) && other.blocks.has(id))
  );
}
export function mappedPages(
  source: SelectionMap,
  other: ArticleMap,
  hash: string,
  numPages: number,
) {
  const { map, ids, whole } = source;
  if (
    ids.length > 256 ||
    new Set(ids).size !== ids.length ||
    !htmlPair(map, other, ids) ||
    !sha.test(hash) ||
    hash !== map.hash ||
    hash !== other.hash
  )
    return;
  const pages = new Map<number, Span>();
  let uncertain = false;
  for (const id of ids) {
    const b = map.blocks.get(id)!;
    if (
      !b.spans.length ||
      JSON.stringify(b) !== JSON.stringify(other.blocks.get(id))
    )
      return;
    if (!whole && b.spans[0].page !== b.spans.at(-1)!.page) uncertain = true;
    for (const s of b.spans) {
      if (
        s.page > numPages ||
        (pages.size && s.page < [...pages.keys()].at(-1)!)
      )
        return;
      const existing = pages.get(s.page);
      if (existing) {
        if (existing.printed !== s.printed) existing.printed = null;
        existing.rects.push(...s.rects);
      } else pages.set(s.page, { ...s, rects: [...s.rects] });
    }
  }
  const list = [...pages.values()];
  if (!list.length) return;
  if (list.length > 1 && !whole) uncertain = true;
  let locator: string | undefined;
  if (!uncertain && list.every((s) => s.printed)) {
    const start = list[0].printed!,
      end = list.at(-1)!.printed!;
    if (list.length === 1) locator = start;
    else if (
      list.every(
        (s, i) =>
          s.page === list[0].page + i &&
          /^e?\d+$/i.test(s.printed!) &&
          s.printed!.replace(/\d+$/, "") === start.replace(/\d+$/, "") &&
          Number(s.printed!.replace(/^e/i, "")) ===
            Number(start.replace(/^e/i, "")) + i,
      )
    )
      locator = start + "–" + end;
  }
  return { pages: list, locator };
}

export function viewportRect(
  view: number[],
  viewport: { convertToViewportRectangle: (r: number[]) => number[] },
  rect: Rect,
) {
  const [l, b, r, t] = view,
    [x0, y0, x1, y1] = rect;
  const [x, y, a, z] = viewport.convertToViewportRectangle([
    l + x0 * (r - l),
    t - y1 * (t - b),
    l + x1 * (r - l),
    t - y0 * (t - b),
  ]);
  return {
    left: Math.min(x, a),
    top: Math.min(y, z),
    width: Math.abs(x - a),
    height: Math.abs(y - z),
  };
}
export async function resolveMap(
  selection: SelectionMap,
  file: Attachment,
  files: Attachment[],
  load: (f: Attachment) => Promise<ArticleMap | undefined>,
  inspect: (f: Attachment, expected: string) => Promise<number | undefined>,
) {
  const { map, ids } = selection;
  const pairs: { file: Attachment; map: ArticleMap }[] = [];
  for (const f of files) {
    if (f.kind !== "html" || f.key === file.key) continue;
    const other = await load(f).catch(() => undefined);
    if (
      !other ||
      !htmlPair(map, other, ids) ||
      (map.lang && other.lang === map.lang)
    )
      continue;
    pairs.push({ file: f, map: other });
  }
  const originals = pairs.filter(
    (p) => p.map.lang === "en" || p.file.lang === "EN",
  );
  const pair =
    originals.length === 1
      ? originals[0]
      : pairs.length === 1
        ? pairs[0]
        : undefined;
  const html = {
    partner: pair?.file,
    language: pair?.map.lang || pair?.file.lang?.toLowerCase(),
  };
  if (
    !pair ||
    !sha.test(map.hash) ||
    pair.map.hash !== map.hash ||
    !ids.every((id) => map.blocks.get(id)?.spans.length)
  )
    return html;
  for (const f of files) {
    if (f.kind !== "pdf") continue;
    const count = await inspect(f, map.hash).catch(() => undefined);
    if (!count) continue;
    const hit = mappedPages(selection, pair.map, map.hash, count);
    if (hit) return { ...html, pdf: f, hit };
  }
  return html;
}
