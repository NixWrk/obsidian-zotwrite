import { desktop } from "./desktop";
import { parseArticle, articleNode, displayTag } from "./article-dom";
import { readMap } from "./source-map";
import katex from "katex";
import { esc, link, fold, type Mark } from "./model";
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
// Prefer the visible object to a zero-width anchor or a caption inside it.
export function jumpTarget(el: HTMLElement, root: HTMLElement) {
  const block = el.closest<HTMLElement>("figure, .zs-table, li");
  if (block && root.contains(block)) return block;
  if (
    el.matches("img, .zs-math") ||
    el.textContent?.trim() ||
    el.querySelector("img, table")
  )
    return el;
  const next = el.nextElementSibling;
  if (
    next?.matches(
      "figure, .zs-table, img, .zs-block, div, p, h1, h2, h3, h4, h5, h6",
    )
  )
    return next as HTMLElement;
  return el.parentElement && el.parentElement !== root ? el.parentElement : el;
}
export function renderHtml(root: HTMLElement, source: string, fileKey: string) {
  const doc = root.ownerDocument,
    article = parseArticle(doc, source);
  const sourceMap = readMap(doc, source, article);
  function bindBlock(src: HTMLElement, el: HTMLElement) {
    const id = src.getAttribute("data-z2m-block-id");
    if (id && sourceMap?.blocks.has(id)) el.dataset.z2mBlockId = id;
  }
  const targets = new Map<string, HTMLElement>(),
    refs = new Map<string, Mark>(),
    ambiguous = new Set<string>();
  let clearJump: (() => void) | undefined;
  function jump(id: string) {
    const target = targets.get(id);
    const win = doc.defaultView;
    if (!target || !win) return;
    clearJump?.();
    const focus = jumpTarget(target, root);
    const center = () =>
      focus.scrollIntoView({ block: "center", inline: "nearest" });
    // Lazy images may initially have zero height. Recenter after decoding,
    // until the user moves on or another link is followed.
    const pending = new win.AbortController();
    const cancel = () => pending.abort();
    const options = { capture: true, signal: pending.signal };
    if (focus.matches("img") || focus.querySelector("img")) {
      focus.addEventListener("load", center, options);
      const pane = root.closest(".zs-scroll") ?? root;
      for (const event of ["wheel", "pointerdown", "keydown"])
        pane.addEventListener(event, cancel, options);
    }
    focus.classList.add("zs-jump-target");
    center();
    const clear = () => {
      cancel();
      win.clearTimeout(timeout);
      focus.classList.remove("zs-jump-target");
      clearJump = undefined;
    };
    const timeout = win.setTimeout(clear, 4200);
    clearJump = clear;
  }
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
      src.hidden ||
      (src.getAttribute("aria-hidden") === "true" &&
        tag !== "img" &&
        !src.querySelector("img"))
    )
      return;
    const raw =
      src.getAttribute("data-z2m-tex") ||
      src.getAttribute("data-tex") ||
      src.getAttribute("data-latex") ||
      (tag === "math" || src.classList.contains("katex")
        ? src.querySelector('annotation[encoding="application/x-tex"]')
            ?.textContent
        : "");
    if (raw) {
      const f = formula(raw);
      const math = articleNode(doc, "span");
      math.className = f.block ? "zs-math zs-block" : "zs-math";
      math.dataset.md = f.md;
      bindBlock(src, math);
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
      const data = src.dataset.image || "";
      if (
        /^data:image\/(?:jpeg|jpg|gif|png|webp|avif|svg\+xml);base64,/i.test(
          data,
        )
      ) {
        const img = articleNode(doc, "img");
        img.loading = "lazy";
        bindBlock(src, img);
        img.alt = src.getAttribute("alt") || "";
        // Keep SVG in a non-interactive image context, never insert its markup.
        if (data.startsWith("data:image/svg+xml;base64,H4sI")) {
          try {
            img.src =
              "data:image/svg+xml;base64," +
              desktop()
                .gunzipSync(Buffer.from(data.split(",")[1], "base64"), {
                  maxOutputLength: 16 * 1024 * 1024,
                })
                .toString("base64");
          } catch {
            parent.append(img.alt);
            return;
          }
        } else img.src = data;
        if (src.id) targets.set(src.id, img);
        parent.append(img);
      } else if (src.getAttribute("alt"))
        parent.append(src.getAttribute("alt")!);
      return;
    }
    const el = articleNode(doc, displayTag(tag));
    bindBlock(src, el);
    if (tag === "p" && src.id) el.dataset.sourceId = src.id;
    if (tag === "table") {
      const wrapper = articleNode(doc, "div");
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
      if (src.dataset.anchor && !targets.has(src.dataset.anchor))
        targets.set(src.dataset.anchor, el);
      let ref = src.getAttribute("href")?.slice(1);
      if (ref) {
        try {
          ref = decodeURIComponent(ref);
        } catch {
          // A literal percent in an old anchor is still a valid map key.
        }
        const no = /^\[?(\d{1,4})\]?$/.exec(src.textContent?.trim() || "");
        if (no && /ref|bib|^b\d|^r\d/i.test(ref)) record(no[1], ref);
        el.className = "zs-jump";
        el.dataset.target = ref;
        el.tabIndex = 0;
        el.setAttribute("role", "link");
        const id = ref;
        el.onclick = (event) => {
          event.stopPropagation();
          jump(id);
        };
        el.onkeydown = (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            el.click();
          }
        };
      }
    }
    for (const ch of src.childNodes) visit(ch, el);
    parent.append(el);
  };
  const main = article.querySelector("article,main") || article.body;
  for (const n of main.childNodes) visit(n, root);
  for (const id of targets.keys()) {
    const m = /^(?:ref|bib|b|r)[-_.:]?0*(\d{1,4})$/i.exec(id);
    if (m) record(m[1], id);
  }
  for (const [n, v] of refs)
    if (ambiguous.has(n) || !targets.has(v.ref!)) refs.delete(n);
  return { refs, targets, sourceMap };
}
export function linkNumbers(
  text: string,
  vault: string,
  key: string,
  refs: Map<string, Mark>,
) {
  return esc(text).replace(
    /\\\[(\d{1,4}(?:\s*[,;–—-]\s*\d{1,4})*)\\\]/gu,
    (_, s: string) =>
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
  return (
    walk(r.cloneContents())
      .replace(/ *\n[ \t]*\n(?:[ \t]*\n)*/g, "\n\n")
      // Some converters emit the equation number as its own display block.
      .replace(
        /\$\$\n([^$]+?)\n\$\$\s+\$\$\n\((\d+(?:[.-]\d+)*)\)\n\$\$/g,
        (raw, eq: string, n: string) =>
          eq.includes("\\tag") ? raw : "$$\n" + eq + "\\tag{" + n + "}\n$$",
      )
      .trim()
  );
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
    const mark = articleNode(root.ownerDocument, "mark");
    mark.className = "zs-hit";
    r.surroundContents(mark);
  }
  root.querySelector(".zs-hit")?.scrollIntoView({ block: "center" });
  return parts.length > 0;
}
// A formula from the PDF text layer is often scrambled. Require both surrounding
// text anchors in one paragraph before substituting the HTML source.
export function restoreMath(
  quote: string,
  html: string,
  fn: (s: string) => string,
  doc: Document,
) {
  const starts = fold(quote);
  if (starts.length < 72) return;
  const choices: string[] = [];
  for (const p of parseArticle(doc, html).querySelectorAll("p")) {
    if (!p.querySelector("[data-z2m-tex]")) continue;
    const data = Array.from(
      p.querySelectorAll<HTMLElement>("[data-z2m-tex]"),
    ).map((node) => {
      const md = formula(node.getAttribute("data-z2m-tex")!).md;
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
