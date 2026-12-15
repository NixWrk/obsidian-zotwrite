import { fold, type Page, type Hit, type Mark } from "./model";
function numbered(p: Page, pages: string) {
  const m = /^(\d+)\s*[-–—]\s*(\d+)$/.exec(pages);
  if (
    p.label &&
    /^(?:\d+|[ivxlcdm]+)$/i.test(p.label) &&
    p.label !== String(p.number) &&
    (!m || (+p.label >= +m[1] && +p.label <= +m[2]))
  )
    return p.label;
  const expected = m ? String(+m[1] + p.number - 1) : "";
  const lines = p.text.trim().split("\n"),
    edge = [...lines.slice(0, 2), ...lines.slice(-2)];
  if (
    expected &&
    +expected <= +m![2] &&
    edge.some((x) => x.trim() === expected)
  )
    return expected;
  if (p.label && /^\d+$/.test(p.label) && p.label === expected) return p.label;
  return undefined;
}
// Electronic articles often have only an article ID in Zotero. Require a
// repeated running number, not an article ID or a default PDF counter.
function runningPage(p: Page, pages: string, all: Page[]) {
  const scores = new Map<number, Set<number>>();
  for (const x of all) {
    const lines = x.text
      .trim()
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    for (const l of [...lines.slice(0, 2), ...lines.slice(-3)]) {
      if (
        l.length > 190 ||
        /^(?:figure|fig\.|таблица|table|chapter|section)\s/i.test(l)
      )
        continue;
      const candidates = [
        /^(\d{1,5})(?=\s|$)/.exec(l)?.[1],
        /(?:^|\s)(\d{1,5})$/.exec(l)?.[1],
        /\bPage\s+(\d+)\s+of\s+\d+$/i.exec(l)?.[1],
      ];
      for (const token of candidates) {
        if (!token || !+token || /^0/.test(token)) continue;
        const offset = +token - x.number;
        if (offset < -4) continue;
        if (!scores.has(offset)) scores.set(offset, new Set());
        scores.get(offset)!.add(x.number);
      }
    }
  }
  const offsets = [...scores].filter(
    ([, nums]) =>
      nums.size >= Math.max(3, Math.ceil(all.length * 0.55)) &&
      [...nums].some((n) => nums.has(n + 1) && nums.has(n + 2)),
  );
  if (offsets.length !== 1) return;
  const [offset, nums] = offsets[0],
    value = p.number + offset;
  if (
    value < 1 ||
    (!nums.has(p.number) && !(nums.has(p.number - 1) && nums.has(p.number + 1)))
  )
    return;
  if (
    /^\d+$/.test(pages) &&
    offset > 0 &&
    +pages !== offset + Math.min(...nums)
  )
    return;
  return String(value);
}
export function pageRange(first?: string, last?: string) {
  if (!first || !last) return;
  const a = /^(\d+-)?(\d+)$/.exec(first),
    b = /^(\d+-)?(\d+)$/.exec(last);
  if (a && b && a[1] === b[1] && +a[2] + 1 === +b[2]) return first + "–" + last;
}
export function printed(p: Page, pages: string, all: Page[]) {
  // A preprint with different pagination cannot confirm the journal page.
  if (
    /\b(?:bioRxiv|medRxiv)\s+preprint\b/i.test(all[0]?.text || "") &&
    /\b(?:bioRxiv|medRxiv)\s+preprint\b/i.test(all[1]?.text || "")
  )
    return;
  if (!/^\d+\s*[-–—]\s*\d+$/.test(pages)) {
    if (/^\d{4,9}$/.test(pages)) {
      const marker = new RegExp("\\b" + pages + "[-–](\\d{1,4})\\b");
      const n = marker.exec(p.text)?.[1];
      if (
        n &&
        all.filter(
          (x) => Number(marker.exec(x.text)?.[1]) === +n + x.number - p.number,
        ).length >= 3
      )
        return pages + "-" + n;
    }
    if (
      /^e\d+$/i.test(pages) &&
      p.label === pages &&
      all.length === 1 &&
      p.text.includes(pages)
    )
      return pages;
    const running = runningPage(p, pages, all);
    if (running) return running;
  }
  const label = numbered(p, pages);
  if (label) return label;
  const m = /^(\d+)\s*[-–—]\s*(\d+)$/.exec(pages);
  if (m && all.length > 1) {
    const first = +m[1],
      last = +m[2],
      spare = all.length - (last - first + 1);
    if (spare < 0 || spare > 4) return;
    const candidates: number[] = [];
    for (let cover = 0; cover <= spare; cover++) {
      const offset = first - 1 - cover;
      const verified = all.filter((x) => {
        const n = x.number + offset;
        if (n < first || n > last) return false;
        const lines = x.text.trim().split("\n");
        const edges = [...lines.slice(0, 2), ...lines.slice(-2)];
        return edges.some((line) => {
          const nums = line.match(/\b\d+\b/g) || [];
          return (
            nums.length > 0 &&
            nums.length < 7 &&
            (nums[0] === String(n) || nums.at(-1) === String(n))
          );
        });
      });
      if (
        verified.length >= Math.min(3, all.length) &&
        verified.some((x, i) => verified[i - 1]?.number === x.number - 1)
      )
        candidates.push(offset);
    }
    const n = candidates[0] + p.number;
    if (candidates.length === 1 && n >= first && n <= last) return String(n);
  }
}
export function pageText(
  items: import("pdfjs-dist/types/src/display/api").TextContent["items"],
) {
  let text = "",
    display = "";
  const lines: { text: string; start: number; stop: number }[] = [];
  let start = 0,
    line = "";
  const map: number[] = [];
  for (const item of items) {
    if (!("str" in item)) continue;
    for (const ch of item.str) {
      const normal = fold(ch);
      for (let j = 0; j < normal.length; j++) map.push(display.length);
      display += ch;
      text += ch;
    }
    line += item.str;
    if (item.hasEOL) {
      lines.push({ text: line, start, stop: display.length });
      line = "";
      start = display.length;
    }
    text += item.hasEOL ? "\n" : " ";
  }
  if (line) lines.push({ text: line, start, stop: display.length });
  return { text, display, map, flat: fold(display), lines };
}
export type IndexPage = Page & ReturnType<typeof pageText>;
export type Index = { attachment: string; pages: IndexPage[] };
export function findPage(
  quote: string,
  indices: Index[],
  pages = "",
  resolvePages = true,
): Hit | undefined {
  const needle = fold(quote);
  if (needle.length < 32 || new Set(needle).size < 9) return;
  const hits: Hit[] = [];
  for (const { attachment, pages: all } of indices) {
    for (const [i, p] of all.entries()) {
      const next = all[i + 1],
        combined = p.flat + (next?.flat.slice(0, needle.length) || "");
      let pos = -1;
      while (
        (pos = combined.indexOf(needle, pos + 1)) >= 0 &&
        pos < p.flat.length
      ) {
        const end = pos + needle.length;
        const q = end > p.flat.length ? next : p;
        if (!q || hits.length) return;
        const a = resolvePages ? printed(p, pages, all) : undefined,
          b = resolvePages && p !== q ? printed(q, pages, all) : undefined;
        const locator = p === q ? a : pageRange(a, b);
        const stop = q.map[end - (q === p ? 0 : p.flat.length) - 1] + 1;
        hits.push({
          attachment,
          page: p.number,
          end: q.number,
          start: p.map[pos],
          stop,
          locator,
        });
      }
    }
  }
  return hits[0];
}
export function pdfRefs(index: Index) {
  const out = new Map<string, Mark>(),
    ambiguous = new Set<string>();
  let found = false;
  for (const p of index.pages.slice(-30)) {
    for (const line of p.lines) {
      const raw = line.text.trim();
      if (
        /^(?:\d+[.)]?\s*)?(references(?: cited)?|bibliography|литература|список (?:использованной )?(?:литературы|источников))[:.]?$/iu.test(
          raw,
        )
      ) {
        found = true;
        out.clear();
        ambiguous.clear();
      }
      const m = /^(?:\[(\d{1,4})\]|(\d{1,4})[.)])\s*\S/u.exec(raw);
      if (found && m) {
        const n = m[1] || m[2];
        if (out.has(n)) ambiguous.add(n);
        out.set(n, {
          attachment: index.attachment,
          page: p.number,
          selection: line.start + "," + line.stop,
        });
      }
    }
  }
  for (const n of ambiguous) out.delete(n);
  return out;
}
export function completeCitation(
  original: string,
  current: string,
  updated: string,
  initial: number,
) {
  const pos = current.indexOf(original);
  if (pos < 0 || current.indexOf(original, pos + 1) !== -1 || pos !== initial)
    return;
  return { from: pos, to: pos + original.length, insert: updated };
}
