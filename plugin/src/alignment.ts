import { parseArticle } from "./article-dom";
import { clean, fold } from "./model";
import { findPage, pageRange, printed, type Index } from "./match";
const blocks = "p,li,blockquote";
type Block = { text: string; keys: string[]; id: string };
function describe(n: Element): Block {
  const keys = new Set<string>();
  const copy = n.cloneNode(true) as Element;
  for (const x of copy.querySelectorAll("script,style,[hidden],noscript"))
    x.remove();
  for (const x of copy.querySelectorAll(
    "[data-target],a[href*='#'],[data-md],[data-z2m-tex],[data-tex],[data-latex]",
  )) {
    const ref =
      x.getAttribute("data-target") || x.getAttribute("href")?.split("#")[1];
    const math =
      x.getAttribute("data-md") ||
      x.getAttribute("data-z2m-tex") ||
      x.getAttribute("data-tex") ||
      x.getAttribute("data-latex");
    if (ref) keys.add("ref:" + ref);
    if (math)
      keys.add(
        "tex:" +
          math
            .trim()
            .replace(/^(?:\\[[(]|\$+)|(?:\\[\])]|[$]+)$/g, "")
            .replace(/\s/g, ""),
      );
    if (math) x.replaceWith(" ");
  }
  const text = clean(copy.textContent || "");
  for (const x of copy.querySelectorAll("[data-target],a[href*='#']"))
    x.replaceWith(" ");
  for (const word of copy.textContent?.match(
    /[A-Za-z][A-Za-z0-9-]{2,}|\d+(?:[.,]\d+)?/g,
  ) || []) {
    if (/^\d/.test(word)) keys.add("n:" + word.replace(",", "."));
    else if (/[A-Z]/.test(word)) keys.add("w:" + word);
  }
  return {
    id: n.getAttribute("data-source-id") || n.id,
    keys: [...keys],
    text,
  };
}
function paragraphs(root: ParentNode) {
  return Array.from(root.querySelectorAll(blocks)).filter(
    (n) => !n.querySelector(blocks) && !n.closest("table,nav,footer,[hidden]"),
  );
}
function positions(list: Block[]) {
  const map = new Map<string, number>();
  list.forEach((b, i) => {
    for (const k of [...b.keys, ...(b.id ? ["id:" + b.id] : [])])
      map.set(k, map.has(k) ? -1 : i);
  });
  return map;
}
export function translationContext(el: Element) {
  const p = el.closest(blocks),
    root = p?.closest(".zs-article");
  if (!p || !root) return;
  const nodes = paragraphs(root),
    index = nodes.indexOf(p);
  if (index < 0) return;
  const source = nodes.map(describe);
  return { source, index, doc: el.ownerDocument };
}
function anchored(
  ctx: NonNullable<ReturnType<typeof translationContext>>,
  other: Block[],
) {
  const { source, index } = ctx;
  const a = positions(source),
    b = positions(other);
  // A figure can occur many times but a reference sequence can still be unique.
  function sequence(block: Block) {
    const refs = block.keys.filter((k) => /^(ref:|tex:)/.test(k));
    return refs.length > 1 ? JSON.stringify(refs) : "";
  }
  const sig = sequence(source[index]);
  const seq =
    sig && source.filter((x) => sequence(x) === sig).length === 1
      ? other.flatMap((x, i) => (sequence(x) === sig ? [i] : []))
      : [];
  function anchor(i: number) {
    const block = source[i];
    const hits = new Set<number>();
    for (const key of [
      ...block.keys,
      ...(block.id ? ["id:" + block.id] : []),
    ]) {
      const n = b.get(key) ?? -1;
      if (a.get(key) === i && n >= 0) hits.add(n);
    }
    if (hits.size > 1) return -2;
    return [...hits][0] ?? -1;
  }
  const current = source[index];
  let direct = anchor(index);
  if (direct === -2) return;
  if (seq.length === 1) {
    if (direct >= 0 && direct !== seq[0]) return;
    direct = seq[0];
  }
  // Bracket an unmarked paragraph between independent, unique landmarks.
  function neighbor(dir: number) {
    for (let d = 1; d <= 8; d++) {
      const i = index + d * dir;
      if (!source[i]) break;
      const target = anchor(i);
      if (target === -2) break;
      if (target >= 0) return target - d * dir;
    }
  }
  const left = neighbor(-1),
    right = neighbor(1);
  const bracket = left !== undefined && left === right;
  const j = direct >= 0 ? direct : bracket ? left : -1;
  const match = other[j];
  if (
    !match ||
    !match.text ||
    (current.id && match.id && current.id !== match.id)
  )
    return;
  if (bracket && j !== left) return;
  const shared = current.keys.filter((k) => match.keys.includes(k));
  const sameId = current.id && current.id === match.id;
  const informative = shared.some((k) => !/^n:\d{1,2}$/.test(k));
  const strong = informative && (shared.length >= 2 || sameId);
  if (!strong && !bracket && !(informative && (left === j || right === j)))
    return;
  if (!strong) {
    const core = (k: string) => /^(ref:|tex:|n:)/.test(k);
    if (
      current.keys.some((k) => core(k) && !shared.includes(k)) ||
      match.keys.some((k) => core(k) && !shared.includes(k))
    )
      return;
    const ratio = current.text.length / Math.max(1, match.text.length);
    if (ratio < 0.45 || ratio > 2.3) return;
  }
  if (other.filter((p) => p.text === match.text).length !== 1) return;
  return match.text;
}
// Match the sequence of substantial paragraphs after excluding isolated
// figures, captions and equations. Use only independently unique landmarks.
function alignBlocks(source: Block[], index: number, other: Block[]) {
  const current = source[index];
  if (!current || current.text.length < 120) return;
  const body = (x: Block) => x.text.length >= 85;
  const src = source.filter(body),
    dst = other.filter(body),
    pos = src.indexOf(current);
  const keys = (b: Block) =>
    new Set([
      ...b.keys.filter((k) => k.startsWith("ref:") || k.startsWith("tex:")),
      ...Array.from(
        b.text.matchAll(/[A-Z][A-Za-z0-9-]{2,}|\d+(?:[.,]\d+)?/g),
        (m) => m[0].replace(",", "."),
      ),
    ]);
  const a = src.map(keys),
    b = dst.map(keys);
  const unique = (list: Set<string>[]) => {
    const seen = new Map<string, number>();
    list.forEach((xs, i) =>
      xs.forEach((k) => seen.set(k, seen.has(k) ? -1 : i)),
    );
    return seen;
  };
  const left = unique(a),
    right = unique(b);
  const links = a.map((xs, i) => {
    const indices = new Set<number>();
    for (const k of xs) {
      const j = right.get(k) ?? -1;
      if (j >= 0 && left.get(k) === i && !/^\d{1,2}$/.test(k)) indices.add(j);
    }
    return indices.size === 1 ? [...indices][0] : indices.size ? -2 : -1;
  });
  if (links[pos] === -2) return;
  let before = -1,
    after = -1;
  for (let d = 1; d <= 10; d++) {
    if (before < 0 && links[pos - d] >= 0) before = pos - d;
    if (after < 0 && links[pos + d] >= 0) after = pos + d;
  }
  const l = before >= 0 ? links[before] + pos - before : -1,
    r = after >= 0 ? links[after] + pos - after : -1;
  const j = links[pos] >= 0 ? links[pos] : l === r ? l : -1;
  if (!dst[j] || !(j === l || j === r)) return;
  if ((before >= 0 && links[before] >= j) || (after >= 0 && links[after] <= j))
    return;
  const text = dst[j].text,
    ratio = current.text.length / text.length;
  if (
    ratio < 0.65 ||
    ratio > 1.85 ||
    dst.filter((x) => x.text === text).length !== 1 ||
    (current.id && dst[j].id && current.id !== dst[j].id)
  )
    return;
  const shared = [...a[pos]].filter((k) => b[j].has(k));
  if (l !== r && (!shared.length || links[pos] < 0)) return;
  const numbers = (s: Set<string>) => [...s].filter((k) => /^\d/.test(k));
  if (
    numbers(a[pos]).some((k) => !b[j].has(k)) ||
    numbers(b[j]).some((k) => !a[pos].has(k))
  )
    return;
  if (
    !shared.length &&
    (before < 0 ||
      after < 0 ||
      after - before > 6 ||
      ratio < 0.8 ||
      ratio > 1.55)
  )
    return;
  return text;
}
export function align(
  ctx: NonNullable<ReturnType<typeof translationContext>>,
  html: string,
) {
  const article = parseArticle(ctx.doc, html);
  const other = paragraphs(
    article.querySelector("article,main") || article.body,
  ).map(describe);
  return anchored(ctx, other) ?? alignBlocks(ctx.source, ctx.index, other);
}
export function originalBlock(el: Element, html: string) {
  const ctx = translationContext(el);
  return ctx && align(ctx, html);
}
// Equations, reference marks and page furniture can interrupt a PDF text layer.
// Both boundaries must be unique and span at most two consecutive sheets.
function bounded(text: string, indices: Index[], pages = "") {
  const exact = findPage(text, indices, pages);
  if (exact) return exact;
  const s = fold(text);
  if (s.length < 100) return;
  const first = findPage(s.slice(0, 44), indices, pages),
    last = findPage(s.slice(-44), indices, pages);
  if (
    !first ||
    !last ||
    first.attachment !== last.attachment ||
    first.page !== first.end ||
    last.page !== last.end ||
    last.page < first.page ||
    last.page > first.page + 1 ||
    (first.page === last.page && last.start < first.stop)
  )
    return;
  const all = indices.find((x) => x.attachment === first.attachment)!.pages;
  const page = all[first.page - 1],
    end = all[last.page - 1];
  // Text extraction may put a whole unrelated column or footer between sheets.
  // Only keep the two exact runs if together they account for the full text.
  if (page !== end) {
    const a = page.flat.indexOf(s.slice(0, 44)),
      b = end.flat.indexOf(s.slice(-44)) + 44;
    let prefix = 44,
      suffix = 44;
    while (prefix < s.length && page.flat[a + prefix] === s[prefix]) prefix++;
    while (
      suffix < s.length &&
      end.flat[b - suffix - 1] === s[s.length - suffix - 1]
    )
      suffix++;
    if (prefix + suffix < s.length || prefix + suffix > s.length + 3) return;
    const locator = pageRange(first.locator, last.locator);
    return {
      ...first,
      end: last.page,
      stop: last.stop,
      locator,
      firstStop: page.map[a + prefix - 1] + 1,
      endStart: end.map[b - (s.length - prefix)],
    };
  }
  const span = fold(page.display.slice(first.start, last.stop));
  if (span.length > s.length * 1.35 || span.length < s.length * 0.8) return;
  const chunks = s.match(/.{20}/gu)!;
  let at = 0;
  if (
    chunks.filter((c) => {
      const pos = span.indexOf(c, at);
      if (pos < 0) return false;
      at = pos + c.length;
      return true;
    }).length <
    chunks.length * 0.65
  )
    return;
  return { ...first, stop: last.stop };
}

// For disrupted text layers, keep only confirmed runs. A column break
// may reverse PDF extraction order, so highlight the longer run there.
export function findParagraph(text: string, indices: Index[], pages = "") {
  const exact = bounded(text, indices, pages);
  if (exact) return exact;
  const s = fold(text);
  if (s.length < 150) return;
  const width = 32;
  const offsets = Array.from({ length: 21 }, (_, i) =>
    Math.round((i * (s.length - width)) / 20),
  );
  type Probe = { i: number; hit: NonNullable<ReturnType<typeof findPage>> };
  const runs: Probe[][] = [[]];
  let n = 0;
  for (const i of offsets) {
    const hit = findPage(s.slice(i, i + width), indices, pages, false);
    if (!hit) continue;
    const last = runs.at(-1)!.at(-1)?.hit;
    if (
      hit.page !== hit.end ||
      (last &&
        (hit.attachment !== last.attachment ||
          hit.page < last.page ||
          hit.page > last.page + 1))
    )
      return;
    if (last && (hit.page !== last.page || hit.start <= last.start))
      runs.push([]);
    if (runs.length > 2) return;
    runs.at(-1)!.push({ i, hit });
    n++;
  }
  if (
    n < 12 ||
    runs[0][0].i > s.length * 0.14 ||
    runs.at(-1)!.at(-1)!.i + width < s.length * 0.86
  )
    return;
  const all = indices.find(
    (ix) => ix.attachment === runs[0][0].hit.attachment,
  )!.pages;
  for (const run of runs) {
    const a = run[0],
      z = run.at(-1)!;
    const page = all[a.hit.page - 1];
    const length = fold(page.display.slice(a.hit.start, z.hit.stop)).length;
    const expected = z.i - a.i + width;
    if (length < expected * 0.85 || length > expected * 1.16) return;
  }
  const [one, two] = runs;
  if (!two || one[0].hit.page === two[0].hit.page) {
    if (two && (n < 16 || two.at(-1)!.hit.stop > one[0].hit.start)) return;
    const run = two && two.length > one.length ? two : one;
    return {
      ...run[0].hit,
      stop: run.at(-1)!.hit.stop,
      locator: printed(all[run[0].hit.page - 1], pages, all),
    };
  }
  if (n < 16 || one.length < 2 || two.length < 2) return;
  const first = one[0].hit,
    last = two.at(-1)!.hit;
  return {
    ...first,
    firstStop: one.at(-1)!.hit.stop,
    endStart: two[0].hit.start,
    end: last.page,
    stop: last.stop,
    locator: pageRange(
      printed(all[first.page - 1], pages, all),
      printed(all[last.page - 1], pages, all),
    ),
  };
}
