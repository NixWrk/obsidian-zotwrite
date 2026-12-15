import { Modal, Notice } from "obsidian";
import { t } from "./i18n";
import {
  type Item,
  type Mark,
  type Attachment,
  cite,
  link,
  esc,
} from "./model";
import { tableMarkdown, mergeMarks } from "./research";
import type ZotWrite from "./main";
import { insertText } from "./desk";
import { readHtml } from "./catalog";
import { renderHtml } from "./html";
import { readMap, resolveMap, type ArticleMap } from "./source-map";
import { inspectPdf } from "./pdf";
import { printed } from "./match";

export function paint(
  p: ZotWrite,
  item: Item,
  article: HTMLElement,
  mark: Mark,
  viewport?: { convertToViewportRectangle: (r: number[]) => number[] },
  active?: string,
) {
  const root = mark.html
    ? article
    : article.querySelector<HTMLElement>(".textLayer");
  if (!root) return;
  for (const old of article.querySelectorAll(".zs-pdf-annotation"))
    old.remove();
  for (const n of root.querySelectorAll("mark.zs-saved-mark"))
    n.replaceWith(...Array.from(n.childNodes));
  const list = mergeMarks(
    [item],
    p.settings.marks.filter((m) => m.identity === item.identity),
  );
  for (const hit of list) {
    const pos = hit.mark;
    if (
      pos.attachment !== mark.attachment ||
      (pos.pdfHash && pos.pdfHash !== mark.pdfHash) ||
      pos.page !== mark.page ||
      pos.digest !== mark.digest
    )
      continue;
    if (viewport && hit.rects?.length) {
      for (const rect of hit.rects) {
        const [x, y, a, b] = viewport.convertToViewportRectangle(rect);
        const left = Math.max(0, Math.min(x, a)),
          top = Math.max(0, Math.min(y, b));
        const w = Math.min(article.clientWidth, Math.max(x, a)) - left,
          h = Math.min(article.clientHeight, Math.max(y, b)) - top;
        if (!(w > 0 && h > 0)) continue;
        const box = article.createDiv("zs-pdf-annotation");
        Object.assign(box.style, {
          top: top + "px",
          left: left + "px",
          width: w + "px",
          height: h + "px",
          backgroundColor: hit.color + "55",
        });
        if (active === pos.annotation) box.addClass("zs-current-block");
      }
      continue;
    }
    let coords = pos.selection;
    if (!coords && hit.body) {
      const body = root.textContent || "";
      const x = body.indexOf(hit.body);
      if (x !== -1 && x === body.lastIndexOf(hit.body))
        coords = x + "," + (x + hit.body.length);
    }
    if (!coords || !/^\d+,\d+$/.test(coords)) continue;
    const [start, end] = coords.split(",").map(Number);
    if (end <= start || end > (root.textContent?.length || 0)) continue;
    const walker = root.ownerDocument.createTreeWalker(root, 4);
    let node: Node | null,
      i = 0;
    const parts: Range[] = [];
    while ((node = walker.nextNode()) && i < end) {
      const n = node.nodeValue?.length || 0;
      if (n && i + n > start && !node.parentElement?.closest(".zs-math")) {
        const r = root.ownerDocument.createRange();
        r.setStart(node, Math.max(0, start - i));
        r.setEnd(node, Math.min(n, end - i));
        parts.push(r);
      }
      i += n;
    }
    for (const r of parts) {
      const m = root.ownerDocument.adoptNode(
        createEl("mark", { cls: "zs-saved-mark" }),
      );
      m.style.backgroundColor = hit.color + "72";
      m.title = hit.comment;
      r.surroundContents(m);
    }
  }
}
function imageCanvas(el: HTMLImageElement) {
  const canvas = el.ownerDocument.adoptNode(createEl("canvas"));
  const scale = Math.min(1, 3600 / Math.max(el.naturalWidth, el.naturalHeight));
  canvas.width = el.naturalWidth * scale;
  canvas.height = el.naturalHeight * scale;
  canvas.getContext("2d")!.drawImage(el, 0, 0, canvas.width, canvas.height);
  return canvas;
}
function tableCanvas(el: HTMLTableElement) {
  const rect = el.getBoundingClientRect();
  const canvas = el.ownerDocument.adoptNode(createEl("canvas"));
  const ratio = Math.min(2, 4500 / Math.max(rect.width, rect.height));
  canvas.width = rect.width * ratio;
  canvas.height = rect.height * ratio;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(ratio, ratio);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, rect.width, rect.height);
  ctx.fillStyle = "#111";
  ctx.strokeStyle = "#888";
  for (const cell of Array.from(el.rows).flatMap((row) =>
    Array.from(row.cells),
  )) {
    const box = cell.getBoundingClientRect(),
      x = box.left - rect.left,
      y = box.top - rect.top;
    ctx.strokeRect(x, y, box.width, box.height);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, box.width, box.height);
    ctx.clip();
    const walker = el.ownerDocument.createTreeWalker(cell, 4);
    let n: Node | null;
    while ((n = walker.nextNode())) {
      const style = el.ownerDocument.defaultView!.getComputedStyle(
        n.parentElement!,
      );
      ctx.font = style.font || style.fontSize + " sans-serif";
      const r = el.ownerDocument.createRange();
      for (let i = 0; i < (n.nodeValue?.length || 0); i++) {
        r.setStart(n, i);
        r.setEnd(n, i + 1);
        const b = r.getBoundingClientRect();
        if (b.width)
          ctx.fillText(
            n.nodeValue![i],
            b.left - rect.left,
            b.bottom - rect.top - b.height * 0.18,
          );
      }
    }
    ctx.restore();
  }
  return canvas;
}
function attach(
  p: ZotWrite,
  item: Item,
  mark: Mark,
  source: string | HTMLCanvasElement,
  kind: "fig" | "tbl",
  caption: string,
) {
  const view = p.note(),
    file = view?.file;
  if (!view || !file || view.getMode() !== "source") throw Error(t("editNote"));
  const modal = new Modal(p.app),
    root = modal.contentEl;
  modal.setTitle(t(kind === "tbl" ? "table11" : "fig11"));
  root.addClass("zs-desk");
  if (mark.area) {
    const choice = root.createEl("select");
    for (const k of ["fig", "tbl"] as const)
      choice.createEl("option", {
        value: k,
        text: t(k === "fig" ? "fig11" : "table11"),
      });
    choice.onchange = () => {
      kind = choice.value === "tbl" ? "tbl" : "fig";
      modal.setTitle(t(kind === "tbl" ? "table11" : "fig11"));
    };
  }
  const input = root.createEl("input", {
    type: "text",
    placeholder: t("caption11"),
    value: caption,
    cls: "zs-caption11",
  });
  if (typeof source !== "string") root.append(source);
  else root.createEl("pre", { text: source });
  const save = root.createEl("button", {
    text: t("addMaterial"),
    cls: "mod-cta",
  });
  save.onclick = async () => {
    save.disabled = true;
    try {
      const id = crypto.randomUUID().slice(0, 12);
      const label = "{#" + kind + ":" + id + "} " + esc(input.value.trim());
      const attachment = item.files.find((f) => f.key === mark.attachment);
      let locator: string | undefined;
      if (attachment && mark.page) {
        const ix = await p.cache.get(attachment);
        const page = ix.pages[mark.page - 1];
        if (page) locator = printed(page, item.csl.page || "", ix.pages);
      }
      const ref =
        cite(item.cite, locator) +
        " · [" +
        (mark.html ? "HTML" : "PDF") +
        "](" +
        link(p.app.vault.getName(), item.key, mark) +
        ")";
      let value: string;
      if (typeof source === "string") value = source;
      else {
        const blob = await new Promise<Blob | null>((ok) =>
          source.toBlob(ok, "image/png"),
        );
        if (!blob) throw Error(t("missingPicture"));
        const bytes = await blob.arrayBuffer();
        if (view.file !== file) throw Error(t("changedNote"));
        const path = await p.app.fileManager.getAvailablePathForAttachment(
          "zotwrite-" + id + ".png",
          file.path,
        );
        const asset = await p.app.vault.createBinary(path, bytes);
        value = "![[" + asset.path + "]]";
      }
      if (view.file !== file) throw Error(t("changedNote"));
      insertText(
        view,
        kind === "fig"
          ? value + "\n\n" + label + " " + ref
          : label + " " + ref + "\n\n" + value,
      );
      modal.close();
    } catch (e) {
      save.disabled = false;
      p.warn(e);
    }
  };
  modal.open();
}
export function htmlMaterial(
  p: ZotWrite,
  item: Item,
  mark: Mark,
  root: HTMLElement,
) {
  const m = new Modal(p.app);
  m.setTitle(t("materialLabel"));
  const list = m.contentEl;
  list.addClass("zs-desk");
  const targets = Array.from(
    root.querySelectorAll<HTMLImageElement | HTMLTableElement>("img,table"),
  );
  if (!targets.length) list.createEl("p", { text: t("noResults") });
  for (const [index, el] of targets.entries()) {
    const table =
      el.localName === "table" ? (el as HTMLTableElement) : undefined;
    const caption =
      table?.caption?.textContent ||
      el.closest("figure")?.querySelector("figcaption")?.textContent ||
      (el as HTMLImageElement).alt ||
      "";
    const b = list.createEl("button", {
      cls: "zs-review-row",
      text:
        index +
        1 +
        " · " +
        (table ? t("table11") : t("fig11")) +
        " · " +
        (caption || el.textContent || "").slice(0, 90),
    });
    const token = { ...mark, object: String(index) };
    b.onclick = async () => {
      try {
        if (table) {
          const data = tableMarkdown(table);
          if (!data) new Notice(t("unsafeTable"));
          attach(p, item, token, data || tableCanvas(table), "tbl", caption);
        } else {
          const img = el as HTMLImageElement;
          img.loading = "eager";
          await img.decode();
          attach(p, item, token, imageCanvas(img), "fig", caption);
        }
        m.close();
      } catch (e) {
        p.warn(e);
      }
    };
  }
  m.open();
}
export function region(p: ZotWrite, item: Item, mark: Mark, root: HTMLElement) {
  const canvas = root.querySelector("canvas");
  if (!canvas) return;
  root.querySelector(".zs-crop")?.remove();
  const overlay = root.createDiv("zs-crop"),
    box = overlay.createDiv("zs-crop-box");
  overlay.tabIndex = 0;
  overlay.focus();
  overlay.onkeydown = (e) => {
    if (e.key === "Escape") overlay.remove();
  };
  overlay.onpointercancel = () => overlay.remove();
  new Notice(t("drag11"));
  overlay.onpointerdown = (e) => {
    e.preventDefault();
    overlay.setPointerCapture(e.pointerId);
    const r = overlay.getBoundingClientRect(),
      startX = e.clientX - r.left,
      startY = e.clientY - r.top;
    const update = (ev: PointerEvent) => {
      const endX = Math.max(0, Math.min(r.width, ev.clientX - r.left)),
        endY = Math.max(0, Math.min(r.height, ev.clientY - r.top));
      const x = Math.min(startX, endX),
        y = Math.min(startY, endY),
        w = Math.abs(startX - endX),
        h = Math.abs(startY - endY);
      Object.assign(box.style, {
        left: x + "px",
        top: y + "px",
        width: w + "px",
        height: h + "px",
      });
      return [x / r.width, y / r.height, w / r.width, h / r.height];
    };
    overlay.onpointermove = update;
    overlay.onpointerup = (ev) => {
      const [x, y, w, h] = update(ev);
      overlay.remove();
      if (w * canvas.width < 8 || h * canvas.height < 8) return;
      const cropped = root.ownerDocument.adoptNode(createEl("canvas"));
      cropped.width = w * canvas.width;
      cropped.height = h * canvas.height;
      cropped
        .getContext("2d")!
        .drawImage(
          canvas,
          x * canvas.width,
          y * canvas.height,
          cropped.width,
          cropped.height,
          0,
          0,
          cropped.width,
          cropped.height,
        );
      try {
        attach(
          p,
          item,
          { ...mark, area: [x, y, w, h].join(",") },
          cropped,
          "fig",
          "",
        );
      } catch (error) {
        p.warn(error);
      }
    };
  };
}
export async function alongside(
  p: ZotWrite,
  item: Item,
  file: Attachment,
  map: ArticleMap | undefined,
  left: HTMLElement,
  article: HTMLElement,
  button: HTMLButtonElement,
) {
  const root = left.parentElement!;
  const old = root.querySelector(".zs-side11");
  if (old) {
    left.onscroll = null;
    article.onclick = null;
    article
      .querySelector(".zs-current-block")
      ?.classList.remove("zs-current-block");
    old.remove();
    root.removeClass("zs-split11");
    button.setAttribute("aria-pressed", "false");
    return;
  }
  const options = item.files.filter(
    (a) => a.kind === "html" && a.key !== file.key,
  );
  const side = root.createDiv("zs-side11"),
    tools = side.createDiv("zs-tools11"),
    select = tools.createEl("select");
  root.addClass("zs-split11");
  button.setAttribute("aria-pressed", "true");
  for (const a of options)
    select.createEl("option", {
      value: a.key,
      text: a.lang + " · " + (a.path.split(/[\\/]/).pop() || a.key),
    });
  const check = tools.createEl("label", { cls: "zs-keep-links" });
  const sync = check.createEl("input", { type: "checkbox" });
  check.createSpan({ text: t("sync11") });
  const pdf = tools.createEl("button", { text: t("pdf11") });
  const info = side.createDiv("zs-meta");
  const right = side.createDiv("zs-scroll"),
    opposite = right.createDiv("zs-article");
  let active = "",
    lock = false;
  const load = async () => {
    left.onscroll = right.onscroll = null;
    opposite.onclick = null;
    const partner = options.find((a) => a.key === select.value)!;
    const key = (active = partner.key);
    article.onclick = null;
    article
      .querySelector(".zs-current-block")
      ?.classList.remove("zs-current-block");
    sync.checked = false;
    sync.disabled = pdf.disabled = true;
    opposite.empty();
    const raw = await readHtml(partner);
    if (!side.isConnected || active !== key) return;
    const other = renderHtml(opposite, raw, key).sourceMap;
    const ids = (el: HTMLElement) =>
      new Map(
        Array.from(
          el.querySelectorAll<HTMLElement>("[data-z2m-block-id]"),
          (node) => [node.dataset.z2mBlockId!, node],
        ),
      );
    const a = ids(article),
      b = ids(opposite);
    const common =
      map &&
      other &&
      map.id === other.id &&
      map.lang !== other.lang &&
      map.hash === other.hash
        ? [...a.keys()].filter(
            (id) => b.has(id) && map.blocks.has(id) && other.blocks.has(id),
          )
        : [];
    info.setText(
      common.length ? t("map11") + " · " + common.length : t("noMap11"),
    );
    sync.disabled = !common.length;
    pdf.disabled = true;
    let selected = "";
    if (common.length) {
      const label = info.textContent;
      info.setText(label + " · " + t("chooseBlock"));
      const pick = (event: MouseEvent) => {
        const node = (event.target as Element)?.closest<HTMLElement>(
          "[data-z2m-block-id]",
        );
        const id = node?.dataset.z2mBlockId;
        if (!id || !common.includes(id)) {
          selected = "";
          pdf.disabled = true;
          for (const node of [article, opposite])
            node
              .querySelector(".zs-current-block")
              ?.classList.remove("zs-current-block");
          info.setText(label + " · " + t("chooseBlock"));
          return;
        }
        selected = id;
        for (const targets of [a, b]) {
          for (const entry of targets.values())
            entry.classList.remove("zs-current-block");
          targets.get(id)!.classList.add("zs-current-block");
        }
        if (sync.checked)
          (article.contains(node) ? b : a)
            .get(id)!
            .scrollIntoView({ block: "nearest" });
        pdf.disabled =
          !map?.blocks.get(id)?.spans.length ||
          !item.files.some((f) => f.kind === "pdf");
        info.setText(
          label + " · " + (pdf.disabled ? t("cancelled11") : t("pdf11")),
        );
      };
      article.onclick = opposite.onclick = pick;
    }
    sync.checked = !!common.length;
    const nearest = (box: HTMLElement, nodes: Map<string, HTMLElement>) => {
      const top = box.getBoundingClientRect().top + 10;
      return (
        common.find(
          (id) => nodes.get(id)!.getBoundingClientRect().bottom >= top,
        ) || common.at(-1)
      );
    };
    const scroll = (
      from: HTMLElement,
      to: HTMLElement,
      src: Map<string, HTMLElement>,
      dst: Map<string, HTMLElement>,
    ) => {
      if (lock || sync.disabled || !sync.checked || !side.isConnected) return;
      const id = nearest(from, src);
      if (!id) return;
      lock = true;
      to.scrollTop +=
        dst.get(id)!.getBoundingClientRect().top -
        to.getBoundingClientRect().top;
      left.ownerDocument.defaultView!.requestAnimationFrame(() => {
        lock = false;
      });
    };
    left.onscroll = () => scroll(left, right, a, b);
    right.onscroll = () => scroll(right, left, b, a);
    pdf.onclick = async () => {
      const id = selected;
      if (!id || !map) return;
      try {
        const result = await resolveMap(
          { map, ids: [id], whole: true },
          file,
          [file, partner, ...item.files.filter((f) => f.kind === "pdf")],
          async (f) => readMap(root.ownerDocument, await readHtml(f)),
          inspectPdf,
        );
        if (active !== key || !side.isConnected || id !== selected) return;
        if (!("hit" in result) || !result.hit || !result.pdf)
          return void new Notice(t("cancelled11"));
        await p.open(item, {
          attachment: result.pdf.key,
          page: result.hit.pages[0].page,
          pdfHash: map.hash,
          mapFile: file.key,
          partner: key,
          blocks: id,
          documentId: map.id,
        });
      } catch (e) {
        p.warn(e);
      }
    };
    scroll(left, right, a, b);
  };
  select.onchange = () => void load().catch((e) => p.warn(e));
  await load();
}
