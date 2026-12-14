import { ItemView, WorkspaceLeaf, Notice, MarkdownView } from "obsidian";
import { promises as fs } from "node:fs";
import { createHash } from "node:crypto";
import {
  type Item,
  type Attachment,
  type Clip,
  type Mark,
  cslTitle,
  versionLabels,
  clean,
} from "./model";
import { renderHtml, serialize, offsets, highlight, linkNumbers } from "./html";
import { openPdf } from "./pdf";
import type Science from "./main";
export const READER = "science-article";
export class Reader extends ItemView {
  item?: Item;
  state: any = {};
  seq = 0;
  dispose?: () => void;
  constructor(
    leaf: WorkspaceLeaf,
    public plugin: Science,
  ) {
    super(leaf);
  }
  getDisplayText() {
    return this.item ? cslTitle(this.item) : "Статья";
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
  async setState(state: any, result: any) {
    await super.setState(state, result);
    this.state = state;
    if (!this.plugin.catalog) {
      this.contentEl.setText("Загрузка каталога…");
      return;
    }
    await this.show(state);
  }
  async show(state: any) {
    this.dispose?.();
    const token = ++this.seq;
    const root = this.contentEl;
    root.empty();
    root.addClass("zs-reader");
    const item = this.plugin.catalog?.items.find((i) => i.key === state.item);
    const file = item?.files.find((f) => f.key === state.attachment);
    if (!item || !file) {
      root.setText("Вложение недоступно в текущем каталоге.");
      return;
    }
    this.item = item;
    const heading = root.createDiv("zs-heading");
    heading.createSpan({
      text: cslTitle(item),
      attr: { title: cslTitle(item) },
    });
    const cite = heading.createEl("button", { text: "Вставить ссылку" });
    cite.onclick = () => {
      const note = this.plugin.note();
      if (note) this.plugin.insert(note, item);
      else new Notice("Откройте заметку для редактирования");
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
        attr: { "aria-label": "Версия статьи" },
      });
      for (const f of item.files)
        select.createEl("option", {
          text: [f.kind.toUpperCase(), f.lang, f.path.split(/[\\/]/).pop()]
            .filter(Boolean)
            .join(" · "),
          value: f.key,
        });
      select.value = file.key;
      select.onchange = () =>
        void this.plugin.open(item, { attachment: select.value });
    }
    const controls = bar.createDiv("zs-controls"),
      scroller = root.createDiv("zs-scroll");
    const article = scroller.createDiv(
      file.kind === "html" ? "zs-article" : "zs-paper",
    );
    const cleanups: (() => void)[] = [];
    this.dispose = () => cleanups.splice(0).forEach((f) => f());
    let zoom = 1,
      mark: Mark = { attachment: file.key },
      refs = new Map<string, Mark>(),
      draw = async () => {};
    const button = (name: string, run: () => void) => {
      const b = controls.createEl("button", { text: name });
      b.onclick = run;
      return b;
    };
    try {
      if (file.kind === "html") {
        const raw = await fs.readFile(file.path, "utf8");
        if (this.seq !== token) return;
        const rendered = renderHtml(article, raw, file.key);
        refs = rendered.refs;
        mark = {
          ...mark,
          html: "1",
          digest: createHash("sha256").update(raw).digest("hex").slice(0, 20),
        };
        draw = async () => {
          article.style.fontSize = zoom + "em";
        };
        if (state.ref) {
          const el = rendered.targets.get(state.ref);
          if (el) {
            el.classList.add("zs-hit");
            el.scrollIntoView({ block: "center" });
          } else new Notice("Ссылка на источник в статье не найдена");
        } else if (state.selection) {
          if (
            state.digest !== mark.digest ||
            state.layout !== "1" ||
            !highlight(article, state.selection)
          )
            new Notice(
              "Версия или разметка изменилась. Открыта статья без подсветки.",
            );
        }
      } else {
        const { pdf, js } = await openPdf(file);
        if (token !== this.seq) {
          await pdf.destroy();
          return;
        }
        cleanups.push(() => void pdf.destroy());
        let num = Math.min(pdf.numPages, Math.max(1, Number(state.page) || 1)),
          version = 0;
        const labels = await pdf.getPageLabels();
        const turn = (n: number) => {
          num = Math.max(1, Math.min(pdf.numPages, Math.round(n) || 1));
          void draw().catch((e) => this.plugin.warn(e));
        };
        button("‹", () => turn(num - 1));
        const pageNo = controls.createEl("input", {
          type: "number",
          attr: {
            min: "1",
            max: String(pdf.numPages),
            "aria-label": "Лист PDF",
          },
        });
        pageNo.onchange = () => turn(Number(pageNo.value));
        const count = controls.createSpan();
        button("›", () => turn(num + 1));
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
            ratio = Math.min(2, window.devicePixelRatio || 1);
          if (current !== version || token !== this.seq) return;
          pageNo.value = String(n);
          count.setText(
            "/ " +
              pdf.numPages +
              (labels?.[n - 1] ? " · " + labels[n - 1] : ""),
          );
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
            canvasContext: canvas.getContext("2d"),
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
          if (Number(state.page) === n && state.selection) {
            let sel = String(state.selection);
            if (/^\d+,\d+,\d+,\d+$/.test(sel)) {
              const [a, b, c, d] = sel.split(",").map(Number);
              const pos = (i: number) =>
                content.items
                  .slice(0, i)
                  .reduce((sum, t) => sum + (t.str?.length || 0), 0);
              sel = pos(a) + b + "," + (pos(c) + d);
            }
            if (!highlight(layer, sel))
              new Notice("Открыта страница. Точное выделение недоступно.");
          }
        };
        await draw();
      }
      if (token !== this.seq) return;
      for (const [name, step] of [
        ["−", -0.15],
        ["+", 0.15],
      ] as const)
        button(name, () => {
          zoom = Math.min(2.5, Math.max(0.55, zoom + step));
          void draw().catch((e) => this.plugin.warn(e));
        });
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
        return {
          item,
          file,
          plain,
          range,
          body,
          refs,
          mark: {
            ...mark,
            selection: offsets(node, range),
            ...(file.kind === "html" ? { layout: "1" } : {}),
          },
        };
      };
      cleanups.push(this.bind(article, capture));
    } catch (e) {
      if (token === this.seq) {
        article.setText("Ошибка чтения. " + String(e));
        this.plugin.warn(e);
      }
    }
  }
  bind(article: HTMLElement, capture: () => Clip | undefined) {
    const doc = article.ownerDocument,
      win = doc.defaultView!;
    const handle = doc.createElement("button");
    handle.textContent = "⠿ Вставить цитату";
    handle.title =
      "Нажмите для вставки в заметку или перетащите в нужное место";
    handle.onkeydown = (e) => {
      if (clip && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        const dest = this.plugin.note();
        if (dest) this.plugin.insert(dest, clip.item, clip);
        clear();
      }
    };
    handle.className = "zs-drag";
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
        const rect = clip.range.getBoundingClientRect();
        handle.style.left =
          Math.max(0, Math.min(rect.left, win.innerWidth - 200)) + "px";
        handle.style.top = Math.max(0, rect.top - 36) + "px";
        doc.body.append(handle);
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
      const pos = (view?.editor as any)?.cm?.posAtCoords({
        x: e.clientX,
        y: e.clientY,
      });
      const click = target === handle;
      clear();
      const dest = view || (click ? this.plugin.note() : null);
      if (!dest || (!click && pos == null)) {
        new Notice("Перетащите в текст заметки");
        return;
      }
      this.plugin.insert(dest, selected.item, selected, pos);
    };
    handle.onpointercancel = clear;
    const copy = (e: ClipboardEvent) => {
      const c = capture();
      if (!c || !e.clipboardData) return;
      const token = crypto.randomUUID();
      e.clipboardData.setData("text/plain", c.body);
      e.clipboardData.setData("application/x-zotero-science", token);
      e.preventDefault();
      e.stopPropagation();
      this.plugin.clipboard = { token, clip: c, time: Date.now() };
    };
    win.addEventListener("pointerdown", start, true);
    win.addEventListener("pointerup", refresh, true);
    doc.addEventListener("copy", copy, true);
    const pane = article.parentElement!;
    pane.addEventListener("scroll", clear);
    return () => {
      clear();
      win.removeEventListener("pointerdown", start, true);
      win.removeEventListener("pointerup", refresh, true);
      doc.removeEventListener("copy", copy, true);
      pane.removeEventListener("scroll", clear);
    };
  }
}
