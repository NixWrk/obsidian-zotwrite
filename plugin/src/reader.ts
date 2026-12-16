import { paint, region, alongside, htmlMaterial } from "./material";
import { saveClip, highlights } from "./desk";
import { cslTitle, workInfo } from "./work";
import { t } from "./i18n";
import {
  type ViewStateResult,
  ItemView,
  setIcon,
  type MarkdownView,
  WorkspaceLeaf,
  Notice,
} from "obsidian";
import { hash, readHtml } from "./catalog";
import { type Item, type Clip, type Mark, versionLabels, clean } from "./model";
import {
  renderHtml,
  serialize,
  offsets,
  highlight,
  linkNumbers,
  jumpTarget,
} from "./html";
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
  paintMarks?: () => void;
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
    const headingInfo = workInfo(heading, item, () =>
      this.plugin.articleCard(item),
    );
    const title = headingInfo.querySelector<HTMLButtonElement>(".zs-title");
    if (title) title.title = t("card11") + " · " + cslTitle(item);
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
      holder = root.createDiv("zs-reading-panes"),
      scroller = holder.createDiv("zs-scroll");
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
    this.paintMarks = () => paint(this.plugin, item, article, mark);
    cleanups.push(() => {
      this.paintMarks = undefined;
      scroller.onscroll = null;
    });
    const button = (
      name: string,
      label: string,
      run: () => void,
      icon?: string,
    ) => {
      const b = controls.createEl("button", {
        text: name,
        attr: { title: label, "aria-label": label },
      });
      if (icon) {
        b.empty();
        setIcon(b, icon);
        b.addClass("zs-tool-icon");
      }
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
          digest: hash(raw).slice(0, 20),
        };
        draw = async () => {
          article.style.fontSize = zoom + "em";
        };
        if (state.object !== undefined) {
          const el =
            state.digest === mark.digest &&
            article.querySelectorAll("img,table")[Number(state.object)];
          if (el) {
            el.classList.add("zs-hit");
            el.scrollIntoView({ block: "center" });
          } else new Notice(t("noHighlight"));
        } else if (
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
          const target = rendered.targets.get(state.ref);
          if (target) {
            const el = jumpTarget(target, article);
            el.classList.add("zs-hit");
            el.scrollIntoView({ block: "center" });
          } else new Notice(t("missingLink"));
        } else if (state.selection) new Notice(t("noHighlight"));
      } else {
        const { pdf, js, digest } = await openPdf(file, state.pdfHash);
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
          const printed = regions.find((r) => r.page === n)?.printed;
          count.setText(
            "/ " +
              pdf.numPages +
              (printed ? " · " + t("paperPage") + " " + printed : ""),
          );
          count.title = t("pdfHint");
          article.empty();
          scroller.scrollTop = 0;
          mark = { attachment: file.key, page: n, pdfHash: digest };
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
          if (Number(state.page) === n && state.area) {
            const region = state.area.split(",").map(Number);
            const [x, y, w, h] = region;
            if (
              region.length === 4 &&
              region.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) &&
              x + w <= 1.00001 &&
              y + h <= 1.00001 &&
              w * h > 0
            ) {
              const box = article.createDiv("zs-pdf-region");
              Object.assign(box.style, {
                left: x * 100 + "%",
                top: y * 100 + "%",
                width: w * 100 + "%",
                height: h * 100 + "%",
              });
              box.scrollIntoView({ block: "center" });
            }
          }
          this.paintMarks = () =>
            paint(
              this.plugin,
              this.plugin.catalog?.items.find(
                (i) => i.identity === item.identity,
              ) || item,
              article,
              mark,
              viewport,
              state.annotation,
            );
          this.paintMarks();
          if (state.annotation && Number(state.page) === n)
            article
              .querySelector(".zs-pdf-annotation.zs-current-block")
              ?.scrollIntoView({ block: "center" });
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
      if (file.kind === "pdf") {
        button(
          t("readingWidth"),
          t("readingHint"),
          () =>
            scaleTo(Math.max(1, 850 / Math.max(1, scroller.clientWidth - 24))),
          "maximize-2",
        );
      }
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
      cleanups.push(this.bind(article, capture, cite));
      if (file.kind === "html") this.paintMarks();
      button(
        t("marks11"),
        t("marks11"),
        () => highlights(this.plugin, item),
        "highlighter",
      );
      const annot = button(
        t("annotate11"),
        t("annotate11"),
        () => {
          const clip = capture();
          if (!clip) return void new Notice(t("missing11"));
          void saveClip(this.plugin, clip).catch((e) => this.plugin.warn(e));
        },
        "bookmark-plus",
      );
      annot.onmousedown = (e) => e.preventDefault();
      if (file.kind === "pdf")
        button(
          t("area11"),
          t("area11"),
          () => region(this.plugin, item, mark, article),
          "scan",
        );
      else {
        const materials = t("materialLabel");
        if (article.querySelector("table,img"))
          button(
            materials,
            materials,
            () => htmlMaterial(this.plugin, item, mark, article),
            "table-2",
          );
        if (item.files.some((a) => a.kind === "html" && a.key !== file.key)) {
          const pair = button(
            t("compare11"),
            t("compare11"),
            () =>
              void alongside(
                this.plugin,
                item,
                file,
                sourceMap,
                scroller,
                article,
                pair,
              ).catch((e) => this.plugin.warn(e)),
            "columns-2",
          );
        }
      }
    } catch (e) {
      if (token === this.seq) {
        article.setText(t("readError") + String(e));
        this.plugin.warn(e);
      }
    }
  }
  bind(
    article: HTMLElement,
    capture: () => Clip | undefined,
    cite: HTMLButtonElement,
  ) {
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
    const help = doc.adoptNode(createSpan({ cls: "zs-drag-help" }));
    help.textContent = t("dragAlternative");
    handle.append(help);
    const hint = doc.adoptNode(
      createDiv({
        cls: "zs-selection-hint",
        attr: { "aria-live": "polite" },
      }),
    );
    const marker = doc.adoptNode(
      createDiv({
        cls: "zs-insert-point",
        attr: { "aria-hidden": "true" },
      }),
    );
    const label = doc.adoptNode(createSpan({ cls: "zs-insert-label" }));
    marker.append(label);
    let clip: Clip | undefined,
      pointer: number | undefined,
      fromButton = false,
      frame = 0;
    // Keep the frame outside the article so it cannot change quote offsets,
    // serialized Markdown or the PDF text layer. It scrolls with the page.
    const scroller = article.parentElement!;
    const outline = doc.adoptNode(
      createDiv({
        cls: "zs-quote-frame",
        attr: { "aria-hidden": "true" },
      }),
    );
    const drawOutline = () => {
      if (!clip) return;
      const rect = clip.range.getBoundingClientRect();
      if (!rect.width || !rect.height) return outline.remove();
      const bounds = scroller.getBoundingClientRect();
      const left = Math.max(
        3,
        rect.left - bounds.left + scroller.scrollLeft - 4,
      );
      const right = Math.min(
        scroller.scrollWidth - 3,
        rect.right - bounds.left + scroller.scrollLeft + 4,
      );
      Object.assign(outline.style, {
        left: left + "px",
        top: rect.top - bounds.top + scroller.scrollTop - 2 + "px",
        width: Math.max(0, right - left) + "px",
        height: rect.height + 4 + "px",
      });
      if (!outline.isConnected) scroller.append(outline);
    };
    const observer = win.ResizeObserver && new win.ResizeObserver(drawOutline);
    const describe = (view: MarkdownView, pos: number) => {
      const { line, ch } = view.editor.offsetToPos(pos);
      return [
        view.file?.basename,
        t("lineNumber") + (line + 1),
        t("columnNumber") + (ch + 1),
      ].join(" · ");
    };
    const clear = () => {
      const id = pointer;
      pointer = undefined;
      if (id !== undefined && handle.hasPointerCapture?.(id))
        handle.releasePointerCapture(id);
      marker.remove();
      observer?.disconnect();
      outline.remove();
      hint.remove();
      handle.replaceWith(cite);
      clip = undefined;
      win.cancelAnimationFrame(frame);
    };
    handle.onclick = () => {
      if (!clip) return;
      const dest = this.plugin.note();
      if (dest) this.plugin.insert(dest, clip.item, clip);
      else new Notice(t("editNote"));
      clear();
    };
    const refresh = (evt: PointerEvent | KeyboardEvent) => {
      if (pointer !== undefined || ("key" in evt && evt.key === "Escape"))
        return;
      if (!article.contains(evt.target as Node)) return clear();
      win.cancelAnimationFrame(frame);
      frame = win.requestAnimationFrame(() => {
        clip = capture();
        if (!clip) return clear();
        cite.replaceWith(handle);
        const dest = this.plugin.note();
        const editor = dest?.editor;
        const where =
          dest && editor && dest.getMode() === "source"
            ? (editor.somethingSelected() ? t("selectedText") : t("clickAt")) +
              " · " +
              describe(dest, editor.posToOffset(editor.getCursor("from")))
            : t("editNote");
        hint.textContent = where;
        handle.title = t("dragSelection") + "  ·  " + where;
        // A status line below the panes keeps the selection under the pointer.
        (article.closest(".zs-reading-panes") ?? handle).after(hint);
        observer?.observe(article);
        drawOutline();
      });
    };
    const start = (event: PointerEvent) => {
      if (!clip || event.button !== 0 || pointer !== undefined) return;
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
      fromButton = event.target === handle;
      pointer = event.pointerId;
      handle.setPointerCapture(event.pointerId);
    };
    // Measure the actual CodeMirror text position. Never move the user's
    // selection to preview a drop or accept a toolbar as an editor.
    const preview = (e: PointerEvent) => {
      const target = doc.elementFromPoint(e.clientX, e.clientY);
      const view = this.plugin
        .markdownViews()
        .find(
          (v) =>
            v.getMode() === "source" &&
            v.file &&
            (v.editor.cm.contentDOM.contains(target) ||
              v.editor.cm.scrollDOM === target),
        );
      const cm = view?.editor.cm;
      const pos = cm?.posAtCoords({ x: e.clientX, y: e.clientY });
      const rect = pos == null ? null : cm?.coordsAtPos(pos);
      if (
        !view ||
        !cm ||
        pos == null ||
        !rect ||
        cm.state.readOnly ||
        cm.contentDOM.contentEditable === "false"
      ) {
        marker.remove();
        return;
      }
      const bounds = cm.scrollDOM.getBoundingClientRect();
      if (rect.bottom < bounds.top || rect.top > bounds.bottom) {
        marker.remove();
        return;
      }
      if (!marker.isConnected) doc.body.append(marker);
      label.textContent = t("dropHere") + " · " + describe(view, pos);
      const left = Math.round(rect.left),
        top = Math.round(rect.top);
      Object.assign(marker.style, {
        left: left + "px",
        top: top + "px",
        height: Math.max(14, rect.bottom - rect.top) + "px",
      });
      label.style.left =
        Math.max(
          8 - left,
          Math.min(-8, win.innerWidth - left - label.offsetWidth - 8),
        ) + "px";
      marker.classList.toggle("is-below", top < 42);
      return { view, pos };
    };
    handle.onpointermove = (e) => {
      if (pointer !== undefined && pointer === e.pointerId) preview(e);
    };
    handle.onpointerup = (e) => {
      const selected = clip;
      if (!selected || pointer !== e.pointerId) return;
      const target = doc.elementFromPoint(e.clientX, e.clientY);
      if (fromButton && target === handle) return handle.click();
      const drop = preview(e);
      clear();
      if (target === handle || article.contains(target)) return;
      if (!drop) return void new Notice(t("drop"));
      this.plugin.insert(drop.view, selected.item, selected, drop.pos);
    };
    const cancel = (e: KeyboardEvent) => {
      if (e.key === "Escape" && clip) clear();
    };
    handle.onpointercancel = clear;
    handle.onlostpointercapture = () => {
      if (pointer !== undefined) clear();
    };
    win.addEventListener("keydown", cancel, true);
    win.addEventListener("blur", clear);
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
    article.addEventListener("scroll", drawOutline, true);
    article.addEventListener("keyup", refresh);
    article.addEventListener("copy", copy, true);
    return () => {
      clear();
      win.removeEventListener("keydown", cancel, true);
      win.removeEventListener("blur", clear);
      win.removeEventListener("focusin", dismiss, true);
      win.removeEventListener("contextmenu", clear, true);
      win.removeEventListener("resize", clear);
      win.removeEventListener("pointerdown", start, true);
      win.removeEventListener("pointerup", refresh, true);
      article.removeEventListener("scroll", drawOutline, true);
      article.removeEventListener("keyup", refresh);
      article.removeEventListener("copy", copy, true);
    };
  }
}
