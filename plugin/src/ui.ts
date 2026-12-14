import {
  App,
  ItemView,
  WorkspaceLeaf,
  SuggestModal,
  Notice,
  PluginSettingTab,
  Setting,
  editorLivePreviewField,
  EditorSuggest,
  EditorPosition,
  Editor,
} from "obsidian";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
} from "@codemirror/view";
import { type Item, type Attachment, cslTitle } from "./model";
import type Science from "./main";
import { parse } from "./citations";
type Choice = { item: Item; file?: Attachment };
export class Picker extends SuggestModal<Choice> {
  lib = "";
  folder = "";
  constructor(public plugin: Science) {
    super(plugin.app);
    this.setPlaceholder("Автор, название, DOI, коллекция, PDF или HTML");
    this.setInstructions([
      { command: "Enter", purpose: "Открыть справа" },
      { command: "Shift + Enter", purpose: "Вставить ссылку" },
    ]);
    const filters = this.modalEl.createDiv("zs-filters");
    this.inputEl.parentElement!.after(filters);
    const libs = filters.createEl("select"),
      folders = filters.createEl("select");
    libs.createEl("option", { value: "", text: "Все библиотеки" });
    const dict = plugin.catalog!.folders;
    for (const name of Object.keys(dict))
      libs.createEl("option", { value: name, text: name });
    const fill = () => {
      folders.empty();
      folders.createEl("option", { text: "Все коллекции", value: "" });
      for (const name of this.lib ? [this.lib] : Object.keys(dict))
        for (const f of [...dict[name]].sort())
          folders.createEl("option", {
            text: (this.lib ? "" : name + " · ") + f,
            value: JSON.stringify([name, f]),
          });
    };
    fill();
    const update = () => this.inputEl.dispatchEvent(new Event("input"));
    libs.onchange = () => {
      this.lib = libs.value;
      this.folder = "";
      fill();
      update();
    };
    folders.onchange = () => {
      this.folder = folders.value;
      update();
    };
    this.scope.register(["Shift"], "Enter", (evt) => {
      this.selectActiveSuggestion(evt);
      return false;
    });
  }
  getSuggestions(q: string) {
    const words = q.toLowerCase().split(/\s+/),
      [lib, dir] = this.folder ? JSON.parse(this.folder) : [];
    const out: Choice[] = [];
    for (const item of this.plugin.catalog?.items || []) {
      if (
        (this.lib && item.library !== this.lib) ||
        (dir &&
          (item.library !== lib ||
            !item.folders.some((f) => f === dir || f.startsWith(dir + " / "))))
      )
        continue;
      if (
        !words.every(
          (w) => ["html", "pdf"].includes(w) || item.search.includes(w),
        )
      )
        continue;
      if (!item.files.length && !words.some((w) => ["html", "pdf"].includes(w)))
        out.push({ item });
      for (const file of item.files)
        if (!words.includes(file.kind === "pdf" ? "html" : "pdf"))
          out.push({ item, file });
      if (out.length >= 80) break;
    }
    return out;
  }
  renderSuggestion({ item, file }: Choice, el: HTMLElement) {
    el.createDiv({ text: cslTitle(item) });
    el.createDiv({
      cls: "suggestion-note",
      text: [
        file?.kind.toUpperCase() || "Только ссылка",
        file?.lang,
        item.library,
        item.csl.author?.[0]?.family,
        item.csl.issued?.["date-parts"][0][0],
      ]
        .filter(Boolean)
        .join(" · "),
    });
    if (file && item.files.filter((f) => f.kind === file.kind).length > 1)
      el.createDiv({
        cls: "suggestion-note",
        text: file.path.split(/[\\/]/).pop(),
      });
  }
  onChooseSuggestion(
    { item, file }: Choice,
    event: KeyboardEvent | MouseEvent,
  ) {
    if (file && !event.shiftKey)
      return void this.plugin.open(item, { attachment: file.key });
    const note = this.plugin.note();
    if (note) this.plugin.insert(note, item);
    else new Notice("Сначала откройте заметку для редактирования");
  }
}
export class Suggest extends EditorSuggest<Item> {
  constructor(public plugin: Science) {
    super(plugin.app);
  }
  onTrigger(cursor: EditorPosition, editor: Editor) {
    const q = /(?:^|\s)@([\p{L}\d_:.-]{2,})$/u.exec(
      editor.getLine(cursor.line).slice(0, cursor.ch),
    );
    if (!q) return null;
    return {
      start: { line: cursor.line, ch: cursor.ch - q[1].length - 1 },
      end: cursor,
      query: q[1],
    };
  }
  getSuggestions(ctx) {
    return [...new Set(this.plugin.items.values())]
      .filter((a) => a.search.includes(ctx.query.toLowerCase()))
      .slice(0, 12);
  }
  renderSuggestion(a: Item, el: HTMLElement) {
    el.createDiv({ text: cslTitle(a) });
    el.createDiv({ cls: "suggestion-note", text: a.cite });
  }
  selectSuggestion(a: Item) {
    const v = this.plugin.note();
    if (v && this.context) {
      v.editor.setSelection(this.context.start, this.context.end);
      this.plugin.insert(v, a);
    }
  }
}
export const PANEL = "science-bibliography";
export class Sources extends ItemView {
  constructor(
    leaf: WorkspaceLeaf,
    public plugin: Science,
  ) {
    super(leaf);
  }
  getDisplayText() {
    return "Источники заметки";
  }
  getViewType() {
    return PANEL;
  }
  getIcon() {
    return "list-ordered";
  }
  async onOpen() {
    this.draw();
  }
  draw() {
    const el = this.contentEl;
    el.empty();
    el.addClass("zs-sources");
    const note = this.plugin.note();
    if (!note) {
      el.setText("Откройте заметку");
      return;
    }
    const text = note.editor.getValue(),
      list = parse(text);
    const { bibliography } = this.plugin.format(text);
    const keys = [...new Set(list.flatMap((c) => c.keys))];
    el.createEl("h4", { text: "Источники · " + keys.length });
    el.createDiv({
      cls: "zs-meta",
      text:
        "Слов в тексте: " +
        (text
          .replace(/\]\([^)]+\)|\[@[^\]]+\]|^---[\s\S]*?\n---/g, "")
          .match(/[\p{L}\d-]+/gu)?.length || 0) +
        " · Ссылок: " +
        list.length,
    });
    const copy = el.createEl("button", { text: "Скопировать список" });
    copy.onclick = () =>
      void navigator.clipboard.writeText([...bibliography.values()].join("\n"));
    for (const key of keys) {
      const item = this.plugin.items.get(key),
        row = el.createDiv("zs-entry");
      row.createDiv({
        text: item
          ? bibliography.get(item.cite) || cslTitle(item)
          : "Не найдено · " + key,
        cls: item ? "" : "zs-missing",
      });
      if (item && item.cite !== key)
        row.createEl("small", { text: key + " → " + item.cite });
      const cites = list.filter((c) => c.keys.includes(key));
      if (
        cites.some(
          (c) =>
            !c.pages[c.keys.indexOf(key)] &&
            text
              .slice(c.to, c.to + 80)
              .includes("obsidian://science-fragment?"),
        )
      )
        row.createDiv({
          cls: "zs-meta",
          text: "Есть фрагмент без печатной страницы",
        });
      let i = 0;
      row.createEl("button", { text: "Упоминания · " + cites.length }).onclick =
        () => {
          const c = cites[i++ % cites.length];
          note.editor.setSelection(
            note.editor.offsetToPos(c.from),
            note.editor.offsetToPos(c.to),
          );
          note.editor.focus();
        };
      for (const file of item?.files || [])
        row.createEl("button", {
          text: file.kind.toUpperCase() + " " + file.lang,
          attr: { title: file.path.split(/[\\/]/).pop()! },
        }).onclick = () =>
          void this.plugin.open(item!, { attachment: file.key });
    }
  }
}
class CiteWidget extends WidgetType {
  constructor(
    readonly label: string,
    readonly missing: boolean,
  ) {
    super();
  }
  eq(w: CiteWidget) {
    return w.label === this.label && w.missing === this.missing;
  }
  toDOM(view: EditorView) {
    const el = view.dom.ownerDocument.createElement("span");
    el.className = this.missing ? "zs-missing" : "zs-citation";
    el.textContent = this.label;
    return el;
  }
  ignoreEvent() {
    return false;
  }
}
export function live(plugin: Science) {
  function build(view: EditorView) {
    if (!view.state.field(editorLivePreviewField, false) || !plugin.catalog)
      return Decoration.none;
    const body = view.state.doc.toString(),
      { labels } = plugin.format(body);
    return Decoration.set(
      parse(body)
        .filter(
          (c) =>
            !view.state.selection.ranges.some(
              (s) => s.from <= c.to && s.to >= c.from,
            ),
        )
        .map((c) => {
          const value = labels.get(c.raw);
          return Decoration.replace({
            widget: new CiteWidget(value || c.raw, !value),
          }).range(c.from, c.to);
        }),
    );
  }
  return ViewPlugin.fromClass(
    class {
      decorations;
      constructor(view: EditorView) {
        this.decorations = build(view);
      }
      update(update) {
        if (
          update.docChanged ||
          update.selectionSet ||
          update.viewportChanged ||
          update.transactions.length
        )
          this.decorations = build(update.view);
      }
    },
    { decorations: (v) => v.decorations },
  );
}
export class Options extends PluginSettingTab {
  constructor(
    app: App,
    public science: Science,
  ) {
    super(app, science);
  }
  display() {
    const root = this.containerEl,
      p = this.science;
    root.empty();
    new Setting(root)
      .setName("Запускать Zotero свёрнутым")
      .setDesc("Уже открытое окно остаётся без изменений.")
      .addToggle((t) =>
        t.setValue(p.settings.start).onChange(async (v) => {
          p.settings.start = v;
          await p.persist();
        }),
      );
    for (const [key, name] of [
      ["csl", "Стиль CSL"],
      ["template", "Шаблон Word (.docx)"],
      ["before", "Титульный лист"],
      ["after", "Приложение"],
    ] as const) {
      new Setting(root)
        .setName(name)
        .setDesc(
          "Файл в хранилище. Пустое поле возвращает стандартное оформление.",
        )
        .addDropdown((d) => {
          d.addOption("", "По умолчанию");
          for (const f of this.app.vault
            .getFiles()
            .filter((f) => f.extension === (key === "csl" ? "csl" : "docx")))
            d.addOption(f.path, f.path);
          d.setValue(p.settings[key]);
          d.onChange(async (v) => {
            p.settings[key] = v;
            await p.resources();
            await p.persist();
            p.update();
          });
        });
    }
    new Setting(root)
      .setName("Каталог Zotero")
      .setDesc(p.statusEl.getText())
      .addButton((b) =>
        b.setButtonText("Обновить").onClick(() => void p.refresh(true)),
      );
  }
}
