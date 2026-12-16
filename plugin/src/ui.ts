import { workInfo } from "./work";
import { t } from "./i18n";
import { globalDefinitions } from "./actions";
import { StateField, type EditorState } from "@codemirror/state";
import {
  App,
  ItemView,
  WorkspaceLeaf,
  SuggestModal,
  Notice,
  PluginSettingTab,
  editorLivePreviewField,
  editorInfoField,
  EditorSuggest,
  EditorPosition,
  Editor,
} from "obsidian";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  WidgetType,
} from "@codemirror/view";
import { type Item, versionLabels, hasFragment } from "./model";
import type ZotWrite from "./main";
import { objects, objectText } from "./manuscript";
import { parse, keyChanges } from "./citations";
import { reviewKeys } from "./edit-citation";
import {
  queryLibrary,
  allWorks,
  collectionTree,
  type Choice,
  type Branch,
} from "./library";
export class Picker extends SuggestModal<Choice> {
  filterScope = allWorks();
  page = 0;
  lastQuery = "";
  tree: HTMLElement;
  trail: HTMLButtonElement;
  previous: HTMLButtonElement;
  next: HTMLButtonElement;
  total: HTMLElement;
  direct: HTMLInputElement;
  constructor(public plugin: ZotWrite) {
    super(plugin.app);
    this.limit = 40;
    this.setPlaceholder(t("query"));
    this.setInstructions([
      { command: "Enter", purpose: t("openRight") },
      { command: "Shift + Enter", purpose: t("insert") },
    ]);
    this.modalEl.addClass("zs-picker");
    const filters = this.modalEl.createDiv("zs-filters");
    this.inputEl.parentElement!.after(filters);
    this.trail = filters.createEl("button", {
      text: t("collections"),
      cls: "zs-trail",
      attr: { "aria-expanded": "false" },
    });
    this.tree = this.modalEl.createDiv("zs-tree");
    filters.after(this.tree);
    this.tree.hidden = true;
    this.trail.onclick = () => this.toggleTree();
    const direct = filters.createEl("label", { cls: "zs-direct" });
    this.direct = direct.createEl("input", { type: "checkbox" });
    direct.createSpan({ text: t("nested") });
    this.direct.checked = true;
    this.direct.onchange = () => {
      this.filterScope.direct = !this.direct.checked;
      this.redraw(0);
    };
    const pager = filters.createDiv("zs-pager");
    this.previous = pager.createEl("button", {
      text: "‹",
      attr: { "aria-label": t("previous") },
    });
    this.total = pager.createSpan({ attr: { "aria-live": "polite" } });
    this.next = pager.createEl("button", {
      text: "›",
      attr: { "aria-label": t("next") },
    });
    this.previous.onclick = () => this.redraw(this.page - 1);
    this.next.onclick = () => this.redraw(this.page + 1);
    this.scope.register(["Shift"], "Enter", (evt) => {
      this.selectActiveSuggestion(evt);
      return false;
    });
  }
  redraw(page: number) {
    this.page = Math.max(0, page);
    this.inputEl.dispatchEvent(new Event("input"));
    this.inputEl.focus();
    this.modalEl
      .querySelector(".suggestion-container,.prompt-results")
      ?.scrollTo(0, 0);
  }
  toggleTree() {
    this.tree.hidden = !this.tree.hidden;
    this.trail.setAttribute("aria-expanded", String(!this.tree.hidden));
    if (this.tree.hidden) return;
    const dict = collectionTree(this.plugin.catalog!);
    this.tree.empty();
    const row = (
      root: HTMLElement,
      library: string,
      path: string,
      label: string,
      count: number,
      trail = label,
    ) => {
      const b = root.createEl("button", {
        cls: "zs-branch",
        attr: {
          title: label,
          "aria-pressed": String(
            library === this.filterScope.library &&
              path === this.filterScope.path,
          ),
        },
      });
      b.createSpan({ text: label });
      b.createEl("small", { text: String(count) });
      b.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.filterScope = { library, path, direct: !this.direct.checked };
        this.trail.textContent = library ? trail : t("collections");
        this.trail.title = this.trail.textContent;
        this.toggleTree();
        this.redraw(0);
      };
    };
    row(this.tree, "", "", t("all"), this.plugin.catalog!.items.length);
    const add = (
      parent: HTMLElement,
      lib: string,
      node: Branch,
      trail = node.name,
    ) => {
      if (!node.children.size) {
        row(parent, lib, node.path, node.name, node.count, trail);
        return;
      }
      const details = parent.createEl("details");
      details.open =
        lib === this.filterScope.library &&
        (!node.path ||
          node.path === this.filterScope.path ||
          this.filterScope.path.startsWith(node.path + " / "));
      const summary = details.createEl("summary");
      summary.createSpan({ text: node.name });
      summary.createEl("small", { text: String(node.count) });
      const group = details.createDiv("zs-children");
      row(
        group,
        lib,
        node.path,
        node.path ? t("collection") : t("library"),
        node.count,
        trail,
      );
      for (const child of node.children.values())
        add(group, lib, child, trail + " / " + child.name);
    };
    for (const [lib, node] of dict) add(this.tree, lib, node);
    this.tree
      .querySelector<HTMLElement>('[aria-pressed="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }
  getSuggestions(q: string) {
    if (q !== this.lastQuery) {
      this.page = 0;
      this.lastQuery = q;
    }
    const list = queryLibrary(this.plugin.catalog!, this.filterScope, q);
    this.page = Math.min(
      this.page,
      Math.max(0, Math.ceil(list.length / this.limit) - 1),
    );
    const start = this.page * this.limit;
    this.previous.disabled = start === 0;
    this.next.disabled = start + this.limit >= list.length;
    this.direct.parentElement!.hidden = !this.filterScope.path;
    this.total.textContent = list.length
      ? start +
        1 +
        "–" +
        Math.min(start + this.limit, list.length) +
        t("of") +
        list.length
      : t("empty");
    return list.slice(start, start + this.limit);
  }

  renderSuggestion({ item, files }: Choice, el: HTMLElement) {
    const buttons = el.createDiv("zs-pick");
    const insert = buttons.createEl("button", { text: t("insert") });
    insert.onmousedown = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    insert.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.close();
      this.onChooseSuggestion({ item }, e);
    };
    workInfo(el, item);
    if (files?.length) {
      const versions = versionLabels(item);
      const row = el.createDiv("zs-formats");
      for (const f of files) {
        const label = versions[item.files.indexOf(f)];
        const open = row.createEl("button", {
          text: label,
          attr: {
            title: f.path.split(/[\\/]/).pop()!,
            "aria-label": t("open") + label,
          },
        });
        open.onmousedown = insert.onmousedown;
        open.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.close();
          void this.plugin.open(item, { attachment: f.key });
        };
      }
    }
  }
  onChooseSuggestion(
    { item, file }: Choice,
    event: KeyboardEvent | MouseEvent,
  ) {
    if (file && !event.shiftKey)
      return void this.plugin.open(item, { attachment: file.key });
    const note = this.plugin.note();
    if (note) this.plugin.insert(note, item);
    else new Notice(t("firstEdit"));
  }
}
export class Suggest extends EditorSuggest<Item> {
  constructor(public plugin: ZotWrite) {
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
  getSuggestions(ctx: import("obsidian").EditorSuggestContext) {
    return [...new Set(this.plugin.items.values())]
      .filter((a) => a.search.includes(ctx.query.toLowerCase()))
      .slice(0, 12);
  }
  renderSuggestion(a: Item, el: HTMLElement) {
    workInfo(el, a);
  }
  selectSuggestion(a: Item) {
    const v = this.plugin.note();
    if (v && this.context) {
      v.editor.setSelection(this.context.start, this.context.end);
      this.plugin.insert(v, a);
    }
  }
}
export const PANEL = "zotwrite-bibliography";
export class Sources extends ItemView {
  constructor(
    leaf: WorkspaceLeaf,
    public plugin: ZotWrite,
  ) {
    super(leaf);
  }
  getDisplayText() {
    return t("noteSources");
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
  private lastFile?: string;
  private rendered?: {
    note: ReturnType<ZotWrite["note"]>;
    text: string;
    bibliography: Map<string, string>;
    catalog: ZotWrite["catalog"];
  };
  private positions = new Map<string, number>();
  draw() {
    const el = this.contentEl;
    const note = this.plugin.note();
    const path = note?.file?.path;
    const text = note?.editor.getValue() ?? "";
    const catalog = this.plugin.catalog;
    const bibliography =
      note && this.plugin.format(text, note.file).bibliography;
    // Keep keyboard focus, selection and the copy panel on workspace focus changes.
    const last = this.rendered;
    if (
      last &&
      catalog &&
      last.catalog === catalog &&
      last.note === note &&
      path === this.lastFile &&
      last.text === text &&
      last.bibliography === bibliography
    )
      return;
    this.rendered = bibliography
      ? { note, text, bibliography, catalog }
      : undefined;
    const scroll = path === this.lastFile ? el.scrollTop : 0;
    if (path !== this.lastFile) this.positions.clear();
    this.lastFile = path;
    el.empty();
    el.addClass("zs-sources");
    if (!note || !bibliography) {
      el.createDiv({ cls: "zs-empty", text: t("editNote") });
      return;
    }
    const header = el.createDiv("zs-source-head");
    header.createDiv({
      text: note.file?.basename || t("noteSources"),
      cls: "zs-note-name",
    });
    const list = parse(text);
    const keys = [...new Set(list.flatMap((c) => c.keys))];
    if (!keys.length) {
      const empty = el.createDiv("zs-empty");
      empty.createEl("strong", { text: t("noCites") });
      empty.createDiv({ text: t("startCiting") });
      empty.createEl("button", { text: t("find"), cls: "mod-cta" }).onclick =
        () => this.plugin.actions.search();
      return;
    }
    header.createDiv({
      cls: "zs-meta",
      text:
        t("sourceCount") +
        keys.length +
        " · " +
        t("words") +
        (text
          .replace(/\]\([^)]+\)|\[@[^\]]+\]|^---[\s\S]*?\n---/g, "")
          .match(/[\p{L}\d-]+/gu)?.length || 0) +
        t("citations") +
        list.length,
    });
    const tools = header.createDiv("zs-source-tools");
    tools.createEl("button", { text: t("check") }).onclick = () =>
      this.plugin.actions.check();
    if (this.plugin.items && keyChanges(text, this.plugin.items).length)
      tools.createEl("button", { text: t("fixKeys") }).onclick = () =>
        reviewKeys(this.plugin, note);
    if (bibliography.size) {
      const copy = tools.createEl("button", {
        text: t("sourceSelect"),
        attr: { title: t("copy"), "aria-expanded": "false" },
      });
      const box = header.createDiv("zs-copy");
      box.hidden = true;
      const area = box.createEl("textarea", {
        attr: { "aria-label": t("copy"), rows: "4" },
      });
      area.readOnly = true;
      area.value = [...bibliography.values()].join("\n");
      box.createDiv({ cls: "zs-meta", text: t("copyHint") });
      copy.onclick = () => {
        box.hidden = !box.hidden;
        copy.setAttribute("aria-expanded", String(!box.hidden));
        if (!box.hidden) {
          area.focus();
          area.select();
        }
      };
    }
    if (!this.plugin.catalog) {
      el.createDiv({ cls: "zs-empty", text: this.plugin.statusEl.getText() });
      return;
    }
    for (const key of keys) {
      const item = this.plugin.items.get(key),
        row = el.createDiv("zs-entry");
      if (item)
        workInfo(row, item, () => {
          const index = this.positions.get(key);
          const pos =
            index === undefined
              ? undefined
              : cites[(index + cites.length - 1) % cites.length].from;
          this.plugin.openCited(item, note.editor.getValue(), pos);
        });
      else row.createDiv({ cls: "zs-missing", text: t("missing") + key });
      const cites = list.filter((c) => c.keys.includes(key));
      if (
        cites.some(
          (c) =>
            !c.pages[c.keys.indexOf(key)] &&
            hasFragment(text.slice(c.to, c.to + 80)),
        )
      )
        row.createDiv({
          cls: "zs-meta",
          text: t("fragmentWarning"),
        });
      const controls = row.createDiv("zs-formats");
      controls.createEl("button", {
        text: t("mentions") + cites.length,
        attr: { title: t("nextMention") },
      }).onclick = () => {
        const i = this.positions.get(key) ?? 0;
        const c = cites[i % cites.length];
        this.positions.set(key, (i + 1) % cites.length);
        note.editor.setSelection(
          note.editor.offsetToPos(c.from),
          note.editor.offsetToPos(c.to),
        );
        note.editor.focus();
      };
      controls.createEl("button", { text: t("editCitation") }).onclick = () => {
        const index = this.positions.get(key);
        const c =
          cites[
            index === undefined ? 0 : (index + cites.length - 1) % cites.length
          ];
        this.plugin.compose(note, c.from, c.raw);
      };
      const versions = item ? versionLabels(item) : [];
      for (const [index, file] of (item?.files || []).entries())
        controls.createEl("button", {
          text: versions[index],
          attr: { title: file.path.split(/[\\/]/).pop()! },
        }).onclick = () =>
          void this.plugin.open(item!, { attachment: file.key }, true);
    }
    el.scrollTop = scroll;
  }
}
class BibliographyWidget extends WidgetType {
  constructor(
    readonly entries: [string, string][],
    readonly plugin: ZotWrite,
  ) {
    super();
  }
  eq(other: BibliographyWidget) {
    return JSON.stringify(this.entries) === JSON.stringify(other.entries);
  }
  toDOM(view: EditorView) {
    const root = view.dom.ownerDocument.adoptNode(
      createDiv({ cls: "zs-bibliography" }),
    );
    for (const [key, text] of this.entries) {
      const line = root.createDiv({ text });
      line.dataset.cite = key;
      this.plugin.citationLink(line, [key], undefined, () => ({
        text: view.state.doc.toString(),
      }));
    }
    return root;
  }
  ignoreEvent() {
    return true;
  }
}
// Multiline replacements must be provided directly by the editor state.
function referencePreview(plugin: ZotWrite) {
  const draw = (s: EditorState) => {
    if (!s.field(editorLivePreviewField, false) || !plugin.catalog)
      return Decoration.none;
    const body = s.doc.toString();
    const m = /^::: \{#refs\}[ \t]*\n:::[ \t]*$/m.exec(body);
    if (!m) return Decoration.none;
    const end = m.index + m[0].length;
    if (s.selection.ranges.some((r) => r.from <= end && r.to >= m.index))
      return Decoration.none;
    const { bibliography } = plugin.format(
      body,
      s.field(editorInfoField, false)?.file,
    );
    if (!bibliography.size) return Decoration.none;
    const widget = new BibliographyWidget([...bibliography], plugin);
    return Decoration.set([
      Decoration.replace({ widget, block: true }).range(m.index, end),
    ]);
  };
  return StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update: (value, tr) =>
      tr.docChanged || tr.selection || !tr.effects.length
        ? draw(tr.state)
        : value,
    provide: (f) => EditorView.decorations.from(f),
  });
}
class CiteWidget extends WidgetType {
  constructor(
    readonly label: string,
    readonly missing: boolean,
    readonly position: number,
    readonly raw: string,
    readonly keys: string[],
    readonly plugin: ZotWrite,
  ) {
    super();
  }
  eq(w: CiteWidget) {
    return (
      w.label === this.label &&
      w.missing === this.missing &&
      w.position === this.position &&
      w.raw === this.raw &&
      w.keys.join(";") === this.keys.join(";")
    );
  }
  toDOM(view: EditorView) {
    const el = view.dom.ownerDocument.adoptNode(
      createSpan({
        cls: this.missing ? "zs-missing" : "zs-citation",
        text: this.label,
      }),
    );
    const edit = () => {
      const note = this.plugin
        .markdownViews()
        .find((n) => n.editor.cm === view);
      if (note) this.plugin.compose(note, this.position, this.raw);
    };
    if (!this.missing)
      this.plugin.citationLink(el, this.keys, edit, () => ({
        text: view.state.doc.toString(),
        position: this.position,
      }));
    else {
      el.title = t("editCitation");
      el.onclick = edit;
    }
    return el;
  }
  ignoreEvent() {
    return !this.missing;
  }
}
class ObjectWidget extends WidgetType {
  constructor(
    private label: string,
    private target?: number,
  ) {
    super();
  }
  eq(other: ObjectWidget) {
    return this.label === other.label && this.target === other.target;
  }
  toDOM(view: EditorView) {
    const el = view.dom.ownerDocument.adoptNode(
      createSpan({ text: this.label, cls: "zs-object-number" }),
    );
    if (this.target !== undefined) {
      const anchor = this.target;
      el.addClass("zs-source-link");
      el.tabIndex = 0;
      el.setAttribute("role", "link");
      const go = () => {
        view.dispatch({ selection: { anchor }, scrollIntoView: true });
        view.focus();
      };
      el.onclick = go;
      el.onkeydown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          go();
        }
      };
    }
    return el;
  }
}
export function live(plugin: ZotWrite) {
  function build(view: EditorView) {
    if (!view.state.field(editorLivePreviewField, false) || !plugin.catalog)
      return Decoration.none;
    const body = view.state.doc.toString(),
      { labels } = plugin.format(
        body,
        view.state.field(editorInfoField, false)?.file,
      );
    const en =
      plugin.journal(view.state.field(editorInfoField, false)?.file).lang ===
      "en-US";
    const refs = objects(body)
      .marks.filter(
        (m) =>
          m.target &&
          !view.state.selection.ranges.some(
            (s) => s.from < m.to && s.to > m.from,
          ),
      )
      .map((m) =>
        Decoration.replace({
          widget: new ObjectWidget(
            objectText(m, en),
            m.ref ? m.target?.from : undefined,
          ),
        }).range(m.from, m.to),
      );
    return Decoration.set(
      [
        ...refs,
        ...parse(body)
          .filter(
            (c) =>
              !view.state.selection.ranges.some(
                (s) => s.from < c.to && s.to > c.from,
              ),
          )
          .map((c) => {
            const value = labels.get(c.raw);
            return Decoration.replace({
              widget: new CiteWidget(
                value || c.raw,
                !value,
                c.from,
                c.raw,
                c.keys,
                plugin,
              ),
            }).range(c.from, c.to);
          }),
      ],
      true,
    );
  }
  return [
    referencePreview(plugin),
    ViewPlugin.fromClass(
      class {
        decorations: DecorationSet;
        constructor(view: EditorView) {
          this.decorations = build(view);
        }
        update(update: import("@codemirror/view").ViewUpdate) {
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
    ),
  ];
}
export class Options extends PluginSettingTab {
  constructor(
    app: App,
    public plugin: ZotWrite,
  ) {
    super(app, plugin);
  }
  getSettingDefinitions() {
    return globalDefinitions(this.plugin);
  }
}
