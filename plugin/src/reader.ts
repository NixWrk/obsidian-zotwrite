import { cslTitle, workInfo } from "./work";
import { t } from "./i18n";
import {
  type ViewStateResult,
  ItemView,
  WorkspaceLeaf,
  Notice,
  MarkdownView,
} from "obsidian";
import { readHtml } from "./catalog";
import { createHash } from "node:crypto";
import { type Item, type Clip, type Mark, versionLabels, clean } from "./model";
import { renderHtml, serialize, offsets, highlight, linkNumbers } from "./html";
import {
  readMap,
  selectedMap,
  mappedPages,
  viewportRect,
  type ArticleMap,
  type Span,
} from "./source-map";
import { openPdf } from "./pdf";
import type ZotWrite from "./main";
type ReaderState = Partial<Omit<Mark, "page">> & {
  item?: string;
  page?: string | number;
};
export const READER = "zotwrite-article";
export class Reader extends ItemView {
  item?: Item;
  state: ReaderState = {};
  seq = 0;
  dispose?: () => void;
  constructor(
    leaf: WorkspaceLeaf,
    public plugin: ZotWrite,
  ) {
    super(leaf);
  }
  getDisplayText() {
    return this.item ? cslTitle(this.item) : t("article");
  }
  getViewType() {
    return READER;
  }
  getIcon() {
    return "book-open";
  }
  getState() {
    return this.state;
  }
  async onClose() {
    this.seq++;
    this.dispose?.();
  }
  async setState(state: ReaderState, result: ViewStateResult) {
    await super.setState(state, result);
    this.state = state;
    if (!this.plugin.catalog) {
      this.contentEl.setText(t("loading"));
      return;
    }
    await this.show(state);
  }
  async show(state: ReaderState) {
    this.dispose?.();
    const token = ++this.seq;
    const root = this.contentEl;
    root.empty();
    root.addClass("zs-reader");
    const item = this.plugin.catalog?.items.find((i) => i.key === state.item);
    const file = item?.files.find((f) => f.key === state.attachment);
    if (!item || !file) {
      root.setText(t("unavailableAttachment"));
      return;
    }
    this.item = item;
    const heading = root.createDiv("zs-heading");
    workInfo(heading, item);
    const cite = heading.createEl("button", { text: t("insert") });
    cite.onclick = () => {
      const note = this.plugin.note();
      if (note) this.plugin.insert(note, item);
      else new Notice(t("editNote"));
    };
    const bar = root.createDiv("zs-toolbar");
    const tabs = bar.createDiv("zs-tabs");
    const labels = versionLabels(item);
    if (item.files.length <= 4) {
      for (const [i, f] of item.files.entries()) {
        const tab = tabs.createEl("button", {
          text: labels[i],
          attr: {
            "aria-pressed": String(f.key === file.key),
            title: f.path.split(/[\\/]/).pop()!,
          },
        });
        tab.onclick = () => {
          if (f.key !== file.key)
            void this.plugin.open(item, { attachment: f.key });
        };
      }
    } else {
      tabs.remove();
      const select = bar.createEl("select", {
        attr: { "aria-label": t("version") },
      });
      for (const [i, f] of item.files.entries())
        select.createEl("option", {
          text: labels[i],
          attr: { title: f.path.split(/[\\/]/).pop()! },
          value: f.key,
        });
      select.value = file.key;
      select.onchange = () =>
        void this.plugin.open(item, { attachment: select.value });
    }
    if (item.files.length === 1) tabs.remove();
    const controls = bar.createDiv("zs-controls"),
      scroller = root.createDiv("zs-scroll");
    const article = scroller.createDiv(
      file.kind === "html" ? "zs-article" : "zs-paper",
    );
    const cleanups: (() => void)[] = [];
    this.dispose = () => cleanups.splice(0).forEach((f) => f());
    let sourceMap: ArticleMap | undefined;
    let zoom = 1,
      mark: Mark = { attachment: file.key },
      refs = new Map<string, Mark>(),
      draw = async () => {};
    const button = (name: string, label: string, run: () => void) => {
      const b = controls.createEl("button", {
        text: name,
        attr: { title: label, "aria-label": label },
      });
      b.onclick = run;
      return b;
    };
    try {
      if (file.kind === "html") {
        const raw = await readHtml(file);
        if (this.seq !== token) return;
        const rendered = renderHtml(article, raw, file.key);
        sourceMap = rendered.sourceMap;
        refs = rendered.refs;
        mark = {
          ...mark,
          html: "1",
          digest: createHash("sha256").update(raw).digest("hex").slice(0, 20),
        };
        draw = async () => {
          article.style.fontSize = zoom + "em";
        };
        if (
          state.selection &&
          state.digest === mark.digest &&
          state.layout === "1" &&
          highlight(article, state.selection)
        ) {
          // Prefer the exact range while the translated attachment is unchanged.
        } else if (state.blocks && state.documentId) {
          const ids = String(state.blocks).split(",");
          const hits = Array.from(
            article.querySelectorAll<HTMLElement>("[data-z2m-block-id]"),
          ).filter((el) => ids.includes(el.dataset.z2mBlockId!));
          if (
            sourceMap?.id === state.documentId &&
            hits.length === ids.length
          ) {
            hits.forEach((el) => el.classList.add("zs-hit"));
            hits[0].scrollIntoView({ block: "center" });
          } else new Notice(t("noHighlight"));
        } else if (state.ref) {
          const el = rendered.targets.get(state.ref);
          if (el) {
            el.classList.add("zs-hit");
            el.scrollIntoView({ block: "center" });
          } else new Notice(t("missingLink"));
        } else if (state.selection) new Notice(t("noHighlight"));
      } else {
        const { pdf, js } = await openPdf(file, state.pdfHash);
        if (token !== this.seq) {
          await pdf.destroy();
          return;
        }
        cleanups.push(() => void pdf.destroy());
        let regions: Span[] = [];
        if (state.mapFile && state.blocks && state.pdfHash) {
          const source = item.files.find(
            (f) => f.key === state.mapFile && f.kind === "html",
          );
          const partner = item.files.find(
            (f) => f.key === state.partner && f.kind === "html",
          );
          if (source && partner) {
            const [raw, original] = await Promise.all(
              [source, partner].map((f) => readHtml(f).catch(() => "")),
            );
            if (token !== this.seq) return;
            const map = readMap(article.ownerDocument, raw);
            const other = readMap(article.ownerDocument, original);
            if (map && other && map.id === state.documentId)
              regions =
                mappedPages(
                  { map, ids: String(state.blocks).split(","), whole: false },
                  other,
                  state.pdfHash,
                  pdf.numPages,
                )?.pages || [];
          }
          if (!regions.some((r) => r.page === Number(state.page)))
            new Notice(t("noHighlight"));
        }
        let num = Math.min(pdf.numPages, Math.max(1, Number(state.page) || 1)),
          version = 0;
        const turn = (n: number) => {
          num = Math.max(1, Math.min(pdf.numPages, Math.round(n) || 1));
          void draw().catch((e) => this.plugin.warn(e));
        };
        const prev = button("‹", t("prevPage"), () => turn(num - 1));
        const pageNo = controls.createEl("input", {
          type: "number",
          attr: {
            min: "1",
            max: String(pdf.numPages),
            "aria-label": t("pdfSheet"),
          },
        });
        pageNo.onchange = () => turn(Number(pageNo.value));
        const count = controls.createSpan();
        const next = button("›", t("nextSheet"), () => turn(num + 1));
        draw = async () => {
          const current = ++version,
            n = num;
          const page = await pdf.getPage(n);
          const scale =
            Math.min(
              3,
              Math.max(
                0.35,
                (scroller.clientWidth > 50 ? scroller.clientWidth - 24 : 600) /
                  page.getViewport({ scale: 1 }).width,
              ),
            ) * zoom;
          const viewport = page.getViewport({ scale }),
            ratio = Math.min(
              2,
              article.ownerDocument.defaultView?.devicePixelRatio || 1,
            );
          if (current !== version || token !== this.seq) return;
          prev.disabled = n === 1;
          next.disabled = n === pdf.numPages;
          pageNo.value = String(n);
          count.setText("/ " + pdf.numPages);
          count.title = t("pdfHint");
          article.empty();
          scroller.scrollTop = 0;
          mark = { attachment: file.key, page: n };
          article.style.width = viewport.width + "px";
          article.style.height = viewport.height + "px";
          article.style.setProperty("--scale-factor", String(scale));
          article.style.setProperty("--total-scale-factor", String(scale));
          const canvas = article.createEl("canvas");
          canvas.width = viewport.width * ratio;
          canvas.height = viewport.height * ratio;
          const layer = article.createDiv("textLayer");
          const content = await page.getTextContent({
            disableNormalization: true,
          });
          const painting = page.render({
            canvasContext: canvas.getContext("2d")!,
            viewport,
            transform: [ratio, 0, 0, ratio, 0, 0],
          });
          const text = new js.TextLayer({
            textContentSource: content,
            container: layer,
            viewport,
          });
          await Promise.all([painting.promise, text.render()]);
          if (current !== version || token !== this.seq) return;
          const region = regions.find((s) => s.page === n);
          if (region) {
            for (const rect of region.rects) {
              const { left, top, width, height } = viewportRect(
                page.view,
                viewport,
                rect,
              );
              const box = article.createDiv("zs-pdf-region");
              Object.assign(box.style, {
                left: left + "px",
                top: top + "px",
                width: width + "px",
                height: height + "px",
              });
            }
            article
              .querySelector(".zs-pdf-region")
              ?.scrollIntoView({ block: "center" });
          }
          if (Number(state.page) === n && state.selection) {
            let sel = String(state.selection);
            if (/^\d+,\d+,\d+,\d+$/.test(sel)) {
              const [a, b, c, d] = sel.split(",").map(Number);
              const pos = (i: number) =>
                content.items
                  .slice(0, i)
                  .reduce((sum, t) => sum + ("str" in t ? t.str.length : 0), 0);
              sel = pos(a) + b + "," + (pos(c) + d);
            }
            if (!highlight(layer, sel)) new Notice(t("noSelection"));
          }
        };
        await draw();
      }
      if (token !== this.seq) return;
      const scaleTo = (value: number) => {
        zoom = Math.min(2.5, Math.max(0.55, Math.round(value * 100) / 100));
        reset.setText(Math.round(zoom * 100) + "%");
        smaller.disabled = zoom <= 0.55;
        larger.disabled = zoom >= 2.5;
        void draw().catch((e) => this.plugin.warn(e));
      };
      const smaller = button("−", t("zoomOut"), () => scaleTo(zoom - 0.15));
      const reset = button("100%", t("resetZoom"), () => scaleTo(1));
      reset.addClass("zs-zoom");
      const larger = button("+", t("zoomIn"), () => scaleTo(zoom + 0.15));
      const capture = (): Clip | undefined => {
        const win = article.ownerDocument.defaultView!,
          s = win.getSelection();
        if (!s?.rangeCount || s.isCollapsed) return;
        const range = s.getRangeAt(0).cloneRange();
        const node =
          file.kind === "html"
            ? article
            : article.querySelector<HTMLElement>(".textLayer");
        if (!node?.contains(range.commonAncestorContainer)) return;
        const plain = clean(s.toString());
        if (!plain) return;
        const body =
          file.kind === "html"
            ? serialize(range, (str) =>
                linkNumbers(str, this.app.vault.getName(), item.key, refs),
              )
            : plain;
        if (!body) return;
        const mapped = sourceMap
          ? selectedMap(article, range, sourceMap)
          : undefined;
        return {
          item,
          file,
          plain,
          range,
          mapped,
          body,
          refs,
          mark: {
            ...mark,
            ...(mapped
              ? { documentId: mapped.map.id, blocks: mapped.ids.join(",") }
              : {}),
            selection: offsets(node, range),
            ...(file.kind === "html" ? { layout: "1" } : {}),
          },
        };
      };
      cleanups.push(this.bind(article, capture));
    } catch (e) {
      if (token === this.seq) {
        article.setText(t("readError") + String(e));
        this.plugin.warn(e);
      }
    }
  }
  bind(article: HTMLElement, capture: () => Clip | undefined) {
    const doc = article.ownerDocument,
      win = doc.defaultView!;
    const handle = doc.adoptNode(
      createEl("button", {
        cls: "zs-drag",
        text: t("quote"),
        title: t("quoteHint"),
        attr: { type: "button" },
      }),
    );
    handle.onkeydown = (e) => {
      if (clip && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        const dest = this.plugin.note();
        if (dest) this.plugin.insert(dest, clip.item, clip);
        clear();
      }
    };
    let clip: Clip | undefined,
      dragging = false,
      frame = 0;
    const clear = () => {
      handle.remove();
      clip = undefined;
      dragging = false;
      win.cancelAnimationFrame(frame);
    };
    const refresh = (evt: PointerEvent) => {
      if (dragging) return;
      if (!article.contains(evt.target as Node)) return clear();
      win.cancelAnimationFrame(frame);
      frame = win.requestAnimationFrame(() => {
        clip = capture();
        if (!clip) return clear();
        doc.body.append(handle);
        const rect = clip.range.getBoundingClientRect();
        const lines = clip.range.getClientRects();
        const last = lines[lines.length - 1];
        const bounds = pane.getBoundingClientRect();
        const width = handle.offsetWidth,
          height = handle.offsetHeight;
        const right = Math.min(win.innerWidth, bounds.right) - width - 8;
        const bottom = Math.min(win.innerHeight, bounds.bottom) - height - 4;
        // Prefer whitespace at the end of the selection over covering adjacent lines.
        const beside =
          last &&
          last.right + 8 <= right &&
          last.bottom <= bounds.bottom &&
          last.top >= bounds.top;
        const x = beside ? last.right + 8 : rect.left;
        const y = beside
          ? (last.top + last.bottom - height) / 2
          : rect.top - height - 6 >= bounds.top
            ? rect.top - height - 6
            : rect.bottom + 6;
        handle.style.left = Math.max(0, Math.min(x, right)) + "px";
        handle.style.top = Math.max(bounds.top, Math.min(y, bottom)) + "px";
      });
    };
    const start = (event: PointerEvent) => {
      if (!clip || event.button !== 0) return;
      if (
        event.target !== handle &&
        (!article.contains(event.target as Node) ||
          !Array.from(clip.range.getClientRects()).some(
            (r) =>
              event.clientX >= r.left &&
              event.clientX <= r.right &&
              event.clientY >= r.top &&
              event.clientY <= r.bottom,
          ))
      )
        return clear();
      event.preventDefault();
      event.stopPropagation();
      dragging = true;
      handle.setPointerCapture(event.pointerId);
    };
    handle.onpointerup = (e) => {
      const selected = clip;
      if (!selected || !dragging) return;
      const target = doc.elementFromPoint(e.clientX, e.clientY);
      const view = this.app.workspace
        .getLeavesOfType("markdown")
        .map((l) => l.view as MarkdownView)
        .find(
          (v) => v.getMode() === "source" && v.containerEl.contains(target),
        );
      const pos = view?.editor.cm?.posAtCoords({
        x: e.clientX,
        y: e.clientY,
      });
      const click = target === handle;
      clear();
      const dest = view || (click ? this.plugin.note() : null);
      if (!dest || (!click && pos == null)) {
        new Notice(t("drop"));
        return;
      }
      this.plugin.insert(dest, selected.item, selected, pos ?? undefined);
    };
    handle.onpointercancel = clear;
    const copy = (e: ClipboardEvent) => {
      const c = capture();
      if (!c || !e.clipboardData) return;
      const token = crypto.randomUUID();
      e.clipboardData.setData("text/plain", c.body);
      e.clipboardData.setData("application/x-zotwrite", token);
      e.preventDefault();
      e.stopPropagation();
      this.plugin.rememberCopy(c, token);
    };
    const dismiss = (e: FocusEvent) => {
      if ((e.target as Element)?.closest?.(".modal-container,.prompt,.menu"))
        clear();
    };
    win.addEventListener("focusin", dismiss, true);
    win.addEventListener("contextmenu", clear, true);
    win.addEventListener("resize", clear);
    win.addEventListener("pointerdown", start, true);
    win.addEventListener("pointerup", refresh, true);
    article.addEventListener("copy", copy, true);
    const pane = article.parentElement!;
    pane.addEventListener("scroll", clear);
    return () => {
      clear();
      win.removeEventListener("focusin", dismiss, true);
      win.removeEventListener("contextmenu", clear, true);
      win.removeEventListener("resize", clear);
      win.removeEventListener("pointerdown", start, true);
      win.removeEventListener("pointerup", refresh, true);
      article.removeEventListener("copy", copy, true);
      pane.removeEventListener("scroll", clear);
    };
  }
}
