import katex from "katex";
import { gunzipSync } from "node:zlib";
import { esc, clean, link, fold, type Mark } from "./model";
export function formula(src: string) {
  const s = src.trim();
  const block = s.startsWith("\\[") || s.startsWith("$$");
  const n = block || s.startsWith("\\(") ? 2 : s.startsWith("$") ? 1 : 0;
  const tex = (n ? s.slice(n, -n) : s)
    .trim()
    .replace(/\{\\rm\s+([a-zA-Z]+)\}/g, "{\\mathrm{$1}}");
  return {
    block,
    tex,
    md: block ? "\n\n$$\n" + tex + "\n$$\n\n" : "$" + tex + "$",
  };
}
const allowed = new Set(
  "article main header section div p span h1 h2 h3 h4 h5 h6 strong em b i blockquote small br sub sup table caption thead tbody tr th td ul ol li pre code figure figcaption dl dt dd hr".split(
    " ",
  ),
);
const skip = new Set(
  "script style noscript iframe object embed form button nav footer head title template svg audio video canvas link meta select textarea".split(
    " ",
  ),
);
export function renderHtml(root: HTMLElement, source: string, fileKey: string) {
  const doc = root.ownerDocument,
    t = doc.createElement("template");
  t.innerHTML = source;
  const targets = new Map<string, HTMLElement>(),
    refs = new Map<string, Mark>(),
    ambiguous = new Set<string>();
  function record(n: string, id: string) {
    if (refs.has(n) && refs.get(n)?.ref !== id) ambiguous.add(n);
    refs.set(n, { attachment: fileKey, html: "1", ref: id });
  }
  const visit = (node: Node, parent: HTMLElement) => {
    if (node.nodeType === 3) {
      parent.append(node.nodeValue || "");
      return;
    }
    if (node.nodeType !== 1) return;
    const src = node as HTMLElement,
      tag = src.localName;
    if (
      skip.has(tag) ||
      src.hidden ||
      (src.getAttribute("aria-hidden") === "true" &&
        tag !== "img" &&
        !src.querySelector("img")) ||
      /(?:^|;)\s*display\s*:\s*none/i.test(src.getAttribute("style") || "")
    )
      return;
    const raw =
      src.dataset.z2mTex ||
      src.dataset.tex ||
      src.dataset.latex ||
      (tag === "math" || src.classList.contains("katex")
        ? src.querySelector('annotation[encoding="application/x-tex"]')
            ?.textContent
        : "");
    if (raw) {
      const f = formula(raw);
      const math = doc.createElement("span");
      math.className = f.block ? "zs-math zs-block" : "zs-math";
      math.dataset.md = f.md;
      try {
        katex.render(f.tex, math, {
          displayMode: f.block,
          trust: false,
          strict: "ignore",
          maxExpand: 500,
          maxSize: 20,
          output: "html",
        });
      } catch {
        math.textContent = f.md;
      }
      parent.append(math);
      if (src.id) targets.set(src.id, math);
      return;
    }
    if (tag === "img") {
      const data = src.getAttribute("src") || "";
      if (
        /^data:image\/(?:jpeg|jpg|gif|png|webp|avif|svg\+xml);base64,/i.test(
          data,
        )
      ) {
        const img = doc.createElement("img");
        img.loading = "lazy";
        img.alt = src.getAttribute("alt") || "";
        // Keep SVG in a non-interactive image context, never insert its markup.
        if (data.startsWith("data:image/svg+xml;base64,H4sI")) {
          try {
            img.src =
              "data:image/svg+xml;base64," +
              gunzipSync(Buffer.from(data.split(",")[1], "base64"), {
                maxOutputLength: 16 * 1024 * 1024,
              }).toString("base64");
          } catch {
            parent.append(img.alt);
            return;
          }
        } else img.src = data;
        parent.append(img);
      } else if (src.getAttribute("alt"))
        parent.append(src.getAttribute("alt")!);
      return;
    }
    let el = doc.createElement(allowed.has(tag) ? tag : "span");
    if (tag === "p" && src.id) el.dataset.sourceId = src.id;
    if (tag === "table") {
      const wrapper = doc.createElement("div");
      wrapper.className = "zs-table";
      parent.append(wrapper);
      parent = wrapper;
    }
    if (tag === "td" || tag === "th")
      for (const k of ["rowspan", "colspan"]) {
        const v = src.getAttribute(k) || "";
        if (/^\d{1,3}$/.test(v)) el.setAttribute(k, v);
      }
    if (src.id) targets.set(src.id, el);
    if (tag === "a") {
      const ref = src.getAttribute("href")?.split("#")[1];
      if (ref) {
        const no = /^\[?(\d{1,4})\]?$/.exec(src.textContent?.trim() || "");
        if (no && /ref|bib|^b\d|^r\d/i.test(ref)) record(no[1], ref);
        el.className = "zs-jump";
        el.onclick = () =>
          targets.get(ref)?.scrollIntoView({ block: "center" });
        el.dataset.target = ref;
      }
    }
    for (const ch of src.childNodes) visit(ch, el);
    parent.append(el);
  };
  const main = t.content.querySelector("article,main") || t.content;
  for (const n of main.childNodes) visit(n, root);
  for (const id of targets.keys()) {
    const m = /^(?:ref|bib|b|r)[-_.:]?0*(\d{1,4})$/i.exec(id);
    if (m) record(m[1], id);
  }
  for (const [n, v] of refs)
    if (ambiguous.has(n) || !targets.has(v.ref!)) refs.delete(n);
  return { refs, targets };
}
export function linkNumbers(
  text: string,
  vault: string,
  key: string,
  refs: Map<string, Mark>,
) {
  return esc(text).replace(
    /\\\[(\d{1,4}(?:\s*[,;–—-]\s*\d{1,4})*)\\\]/gu,
    (_, s) =>
      "\\[" +
      s.replace(/\d+/g, (n) =>
        refs.has(n) ? "[" + n + "](" + link(vault, key, refs.get(n)!) + ")" : n,
      ) +
      "\\]",
  );
}
export function serialize(range: Range, fn: (s: string) => string = esc) {
  const r = range.cloneRange();
  const parent = (n: Node) =>
    (n.nodeType === 1 ? (n as Element) : n.parentElement)?.closest(".zs-math");
  const a = parent(r.startContainer),
    b = parent(r.endContainer);
  if (a) r.setStartBefore(a);
  if (b) r.setEndAfter(b);
  const walk = (n: Node): string => {
    if (n.nodeType === 3) return fn((n.nodeValue || "").replace(/\s+/g, " "));
    const el = n as HTMLElement;
    if (el.dataset?.md) return el.dataset.md;
    const inner = Array.from(n.childNodes, walk).join("");
    if (el.localName === "br") return "\n";
    if (
      [
        "p",
        "li",
        "blockquote",
        "h1",
        "h2",
        "h3",
        "h4",
        "tr",
        "section",
      ].includes(el.localName)
    )
      return "\n\n" + inner + "\n\n";
    return inner + (["td", "th"].includes(el.localName) ? " " : "");
  };
  return walk(r.cloneContents())
    .replace(/ *\n[ \t]*\n(?:[ \t]*\n)*/g, "\n\n")
    .trim();
}
export function offsets(root: HTMLElement, r: Range) {
  const pre = r.cloneRange();
  pre.selectNodeContents(root);
  pre.setEnd(r.startContainer, r.startOffset);
  const a = pre.toString().length;
  return a + "," + (a + r.toString().length);
}
export function highlight(root: HTMLElement, selector: string) {
  if (!/^\d{1,9},\d{1,9}$/.test(selector)) return false;
  const [start, end] = selector.split(",").map(Number);
  if (end <= start || end > (root.textContent?.length || 0)) return false;
  const walker = root.ownerDocument.createTreeWalker(root, 4);
  let i = 0,
    node: Node | null;
  const parts: Range[] = [];
  while ((node = walker.nextNode()) && i < end) {
    const n = node.nodeValue?.length || 0;
    if (i + n > start && n) {
      const r = root.ownerDocument.createRange();
      r.setStart(node, Math.max(0, start - i));
      r.setEnd(node, Math.min(n, end - i));
      parts.push(r);
    }
    i += n;
  }
  for (const r of parts) {
    const mark = root.ownerDocument.createElement("mark");
    mark.className = "zs-hit";
    r.surroundContents(mark);
  }
  root.querySelector(".zs-hit")?.scrollIntoView({ block: "center" });
  return parts.length > 0;
}
// Never infer a translation by paragraph position alone. Match unique anchors.
export function originalBlock(el: Element, html: string) {
  const p = el.closest<HTMLElement>("p,li,blockquote");
  if (!p) return;
  const t = el.ownerDocument.createElement("template");
  t.innerHTML = html;
  const evidence = (n: Element) =>
    Array.from(
      n.querySelectorAll("[data-z2m-tex],a[href*='#'],[data-md],[data-target]"),
    ).map((x) => {
      const tex = x.getAttribute("data-z2m-tex");
      return tex
        ? formula(tex).md
        : x.getAttribute("data-md") ||
            x.getAttribute("data-target") ||
            x.getAttribute("href")!.split("#")[1];
    });
  const anchors = evidence(p);
  if (!anchors.length || (!p.dataset.sourceId && new Set(anchors).size < 2))
    return;
  const matches = (e: Element) =>
    JSON.stringify(evidence(e)) === JSON.stringify(anchors);
  if (
    Array.from(
      p.closest(".zs-article")?.querySelectorAll("p,li,blockquote") || [],
    ).filter(matches).length !== 1
  )
    return;
  const candidates = Array.from(
    t.content.querySelectorAll("p,li,blockquote"),
  ).filter(
    (x) => (!p.dataset.sourceId || x.id === p.dataset.sourceId) && matches(x),
  );
  if (candidates.length !== 1) return;
  const other = candidates[0];
  return clean(other.textContent || "");
}
// A formula from the PDF text layer is often scrambled. Require both surrounding
// text anchors in one paragraph before substituting the HTML source.
export function restoreMath(
  quote: string,
  html: string,
  fn: (s: string) => string,
) {
  const t = document.createElement("template");
  t.innerHTML = html;
  const starts = fold(quote);
  if (starts.length < 72) return;
  const choices: string[] = [];
  for (const p of t.content.querySelectorAll("p")) {
    if (!p.querySelector("[data-z2m-tex]")) continue;
    const data = Array.from(
      p.querySelectorAll<HTMLElement>("[data-z2m-tex]"),
    ).map((node) => {
      const md = formula(node.dataset.z2mTex!).md;
      node.replaceWith("\uFFFC");
      return md;
    });
    const chunks = (p.textContent || "").split("\uFFFC");
    if (chunks.length !== data.length + 1) continue;
    const a = fold(chunks[0]),
      b = fold(chunks[chunks.length - 1]);
    if (
      a.length < 30 ||
      b.length < 30 ||
      !starts.startsWith(a) ||
      !starts.endsWith(b)
    )
      continue;
    let at = a.length;
    const ok = chunks.slice(1, -1).every((s) => {
      const v = fold(s);
      const k = starts.indexOf(v, at);
      at = k + v.length;
      return k >= 0;
    });
    if (ok && at <= starts.length - b.length)
      choices.push(
        chunks
          .map((part, i) => fn(part) + (data[i] || ""))
          .join("")
          .trim(),
      );
  }
  if (choices.length === 1) return choices[0];
}
