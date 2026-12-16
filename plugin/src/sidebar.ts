import { ItemView, Notice, setIcon, type WorkspaceLeaf } from "obsidian";
import type ZotWrite from "./main";
import { t } from "./i18n";
import { versionLabels } from "./model";
import { cslTitle, workInfo } from "./work";
import {
  allWorks,
  collectionTree,
  groupedWorks,
  itemFolder,
  queryLibrary,
  type Branch,
  type Choice,
} from "./library";

export const LIBRARY = "zotwrite-library";
const pageSize = 40;
export class LibraryView extends ItemView {
  private filter = allWorks();
  private expanded = new Set<string>();
  private search!: HTMLInputElement;
  private tree!: HTMLElement;
  private results!: HTMLElement;
  private direct!: HTMLInputElement;
  private count!: HTMLElement;
  private selected?: HTMLButtonElement;
  private active = 0;
  private rows: { choice: Choice; row: HTMLElement }[] = [];
  private more?: () => void;
  private hint!: HTMLElement;
  private scopeLabel!: HTMLButtonElement;
  private scopeName = "";
  private scopePath = "";
  private dirty = false;
  private timer = 0;
  private treeInitialized = false;
  private shown = pageSize;
  private currentKey?: string;
  private selectedRow?: HTMLElement;

  reveal(item: Choice["item"]) {
    if (!this.tree || !this.plugin.catalog) return;
    const path = itemFolder(item, this.filter);
    this.filter = { library: item.library, path, direct: !this.direct.checked };
    this.currentKey = item.key;
    this.tree.hidden = false;
    this.scopeLabel.setAttribute("aria-expanded", "true");
    let parent = "";
    for (const id of path.split(" / ")) {
      this.expanded.add(JSON.stringify([item.library, parent]));
      parent = parent ? parent + " / " + id : id;
    }
    if (
      this.search.value &&
      !queryLibrary(this.plugin.catalog, this.filter, this.search.value).some(
        (c) => c.item.key === item.key,
      )
    )
      this.search.value = "";
    this.refresh(true);
    this.selected?.scrollIntoView?.({ block: "nearest" });
    this.selectedRow?.scrollIntoView?.({ block: "nearest" });
  }
  markOpened(key: string) {
    this.currentKey = key;
    this.selectedRow?.classList.remove("is-open");
    this.selectedRow?.removeAttribute("aria-current");
    this.selectedRow = this.rows.find((r) => r.choice.item.key === key)?.row;
    this.selectedRow?.classList.add("is-open");
    this.selectedRow?.setAttribute("aria-current", "true");
  }
  constructor(
    leaf: WorkspaceLeaf,
    private plugin: ZotWrite,
  ) {
    super(leaf);
  }
  getViewType() {
    return LIBRARY;
  }
  getDisplayText() {
    return "Zotero";
  }
  getIcon() {
    return "library";
  }
  async onOpen() {
    const root = this.contentEl;
    root.empty();
    root.addClass("zs-library");
    const bar = root.createDiv("zs-library-search");
    const field = bar.createDiv("zs-search-field");
    setIcon(field.createSpan("zs-search-icon"), "search");
    this.search = field.createEl("input", {
      type: "search",
      placeholder: t("searchShort"),
      attr: { "aria-label": t("query"), title: t("query") },
    });
    const refresh = bar.createEl("button", {
      cls: "clickable-icon",
      attr: { "aria-label": t("reloadLocal"), title: t("reloadLocal") },
    });
    setIcon(refresh, "refresh-cw");
    refresh.onclick = async () => {
      refresh.disabled = true;
      try {
        await this.plugin.actions.reload();
      } finally {
        refresh.disabled = false;
      }
    };
    const sync = bar.createEl("button", {
      cls: "clickable-icon",
      attr: { title: t("openZotero"), "aria-label": t("openZotero") },
    });
    setIcon(sync, "cloud");
    sync.onclick = () => {
      window.open("zotero://select");
      new Notice(t("syncHint"), 9000);
    };
    const research = bar.createEl("button", {
      cls: "clickable-icon",
      attr: { title: t("desk"), "aria-label": t("desk") },
    });
    setIcon(research, "notebook-tabs");
    research.onclick = () =>
      this.plugin.desk({
        ...this.filter,
        q: this.search.value,
        name: "",
        year: "",
        tag: "",
        journal: "",
      });
    this.scopeLabel = root.createEl("button", {
      cls: "zs-scope",
      attr: { "aria-expanded": "true" },
    });
    this.scopeLabel.onclick = () => {
      this.tree.hidden = !this.tree.hidden;
      this.scopeLabel.setAttribute("aria-expanded", String(!this.tree.hidden));
      this.renderScope();
    };
    this.tree = root.createDiv({
      cls: "zs-library-tree",
      attr: { "aria-label": t("collections"), role: "navigation" },
    });
    const line = root.createDiv("zs-library-line");
    this.count = line.createSpan({ attr: { "aria-live": "polite" } });
    const label = line.createEl("label", { cls: "zs-direct" });
    this.direct = label.createEl("input", { type: "checkbox" });
    this.direct.checked = !this.filter.direct;
    label.createSpan({ text: t("nested") });
    this.direct.onchange = () => {
      this.filter.direct = !this.direct.checked;
      this.list();
    };
    this.results = root.createDiv("zs-results");
    this.hint = root.createDiv({
      cls: "zs-key-hint",
      attr: { "aria-live": "polite" },
    });
    this.search.onfocus = () => this.markActive(true);
    this.search.onblur = () => this.markActive(false);
    const win = root.ownerDocument.defaultView!;
    this.search.oninput = () => {
      win.clearTimeout(this.timer);
      this.dirty = true;
      this.timer = win.setTimeout(() => this.list(), 100);
    };
    this.search.onkeydown = (e) => {
      if (e.isComposing || !["Enter", "ArrowDown", "ArrowUp"].includes(e.key))
        return;
      e.preventDefault();
      if (this.dirty) this.list();
      if (!this.rows.length) return;
      if (e.key === "Enter") {
        const current = this.rows[this.active].choice;
        if (e.shiftKey) this.insert(current);
        else this.openChoice(current);
        return;
      }
      const next = this.active + (e.key === "ArrowDown" ? 1 : -1);
      if (next === this.rows.length) this.more?.();
      this.active = Math.max(0, Math.min(next, this.rows.length - 1));
      this.markActive(true);
    };
    this.refresh();
  }
  async onClose() {
    this.contentEl.ownerDocument.defaultView?.clearTimeout(this.timer);
  }
  focusSearch() {
    this.search?.focus();
    this.search?.select();
  }
  private renderScope() {
    this.scopeLabel.empty();
    setIcon(
      this.scopeLabel.createSpan(),
      this.tree.hidden ? "chevron-right" : "chevron-down",
    );
    this.scopeLabel.createSpan({
      text: this.tree.hidden ? this.scopeName || t("all") : t("collections"),
      cls: "zs-folder-name",
    });
    this.scopeLabel.title = this.scopePath || t("all");
  }
  private markActive(scroll: boolean) {
    const focused = this.search.ownerDocument.activeElement === this.search;
    for (const [i, { row }] of this.rows.entries())
      row.classList.toggle("is-current", focused && i === this.active);
    const current = this.rows[this.active];
    this.hint.hidden = !focused || !current;
    this.hint.empty();
    if (!focused || !current) return;
    this.hint.createSpan({ cls: "zs-sr", text: cslTitle(current.choice.item) });
    this.hint.createEl("kbd", { text: "↑ ↓" });
    this.hint.createEl("kbd", { text: "Enter" });
    this.hint.createSpan({ text: t("openResult") });
    this.hint.createEl("kbd", { text: "Shift ↵" });
    this.hint.createSpan({ text: t("insert") });
    if (scroll) current.row.scrollIntoView?.({ block: "nearest" });
  }
  refresh(reveal = false) {
    if (!this.tree) return;
    const catalog = this.plugin.catalog;
    const scroll = this.tree.scrollTop,
      top = this.results.scrollTop;
    const previousKey = this.rows[this.active]?.choice.item.key;
    this.tree.empty();
    this.selected = undefined;
    if (!catalog) {
      this.count.setText(this.plugin.statusEl?.getText() || t("loading"));
      this.direct.parentElement!.hidden = true;
      this.results.empty();
      this.rows = [];
      this.scopeLabel.hidden = true;
      this.markActive(false);
      if (this.plugin.statusEl?.getText() === t("retry"))
        this.results.createDiv({ cls: "zs-empty", text: t("checkZotero") });
      return;
    }
    this.scopeLabel.hidden = false;
    const dict = collectionTree(catalog);
    const add = (
      parent: HTMLElement,
      lib: string,
      node: Branch,
      parentPath = "",
    ) => {
      const trail = parentPath ? parentPath + " › " + node.name : node.name;
      const row = parent.createDiv("zs-folder-row");
      const id = JSON.stringify([lib, node.path]);
      const toggle = node.children.size
        ? row.createEl("button", {
            cls: "clickable-icon zs-twist",
            attr: { "aria-label": node.name },
          })
        : undefined;
      if (!toggle) row.createSpan("zs-spacer");
      const b = row.createEl("button", {
        cls: "zs-folder",
        attr: { title: node.name, "aria-pressed": "false" },
      });
      const icon = b.createSpan("zs-folder-icon");
      setIcon(icon, node.path ? "folder" : lib ? "library" : "layers");
      b.createSpan({ text: node.name, cls: "zs-folder-name" });
      const nested = node.count - node.own;
      const split = !!node.path && node.children.size > 0;
      const summary = split
        ? t("scoped11") +
          " · " +
          node.own +
          "  /  " +
          t("descendants") +
          " · " +
          nested +
          "  /  " +
          t("totalWorks") +
          " · " +
          node.count
        : String(node.count);
      const badge = b.createEl("small", {
        text: split ? node.own + " + " + nested : String(node.count),
        attr: { title: summary },
      });
      if (split) {
        badge.classList.add("zs-split-count");
        b.setAttribute("aria-label", node.name + " · " + summary);
      }
      const select = () => {
        this.selected?.setAttribute("aria-pressed", "false");
        this.selected = b;
        this.scopeName = node.name;
        this.scopePath = trail;
        this.renderScope();
        b.setAttribute("aria-pressed", "true");
      };
      if (lib === this.filter.library && node.path === this.filter.path)
        select();
      const group = toggle ? parent.createDiv("zs-subfolders") : undefined;
      const expand = (open: boolean) => {
        if (!group || !toggle) return;
        if (open) this.expanded.add(id);
        else this.expanded.delete(id);
        group.hidden = !open;
        setIcon(toggle, open ? "chevron-down" : "chevron-right");
        toggle.setAttribute("aria-expanded", String(open));
        if (node.path) setIcon(icon, open ? "folder-open" : "folder");
      };
      if (toggle && group) {
        toggle.onclick = () => expand(group.hidden);
        expand(
          this.expanded.has(id) ||
            (!this.treeInitialized && !node.path && dict.size === 1),
        );
        for (const child of node.children.values())
          add(group, lib, child, trail);
      }
      b.onclick = () => {
        this.filter = {
          library: lib,
          path: node.path,
          direct: !this.direct.checked,
        };
        select();
        expand(true);
        this.list();
      };
    };
    add(this.tree, "", {
      name: t("all"),
      path: "",
      children: new Map(),
      count: catalog.items.length,
      own: catalog.items.length,
    });
    for (const [lib, root] of dict) add(this.tree, lib, root);
    if (!this.selected) {
      this.filter = allWorks();
      this.direct.checked = true;
      this.selected = this.tree.querySelector<HTMLButtonElement>(".zs-folder")!;
      this.selected.setAttribute("aria-pressed", "true");
      this.scopeName = "";
      this.scopePath = "";
      this.renderScope();
    }
    this.treeInitialized = true;
    this.tree.scrollTop = scroll;
    this.list(
      reveal ? pageSize : this.shown,
      reveal ? this.currentKey : previousKey,
    );
    if (!reveal) this.results.scrollTop = top;
  }
  private insert(choice: Choice) {
    const note = this.plugin.note();
    if (note) this.plugin.insert(note, choice.item);
    else new Notice(t("firstEdit"));
  }
  private openChoice({ item, files }: Choice) {
    if (files?.length && files.length !== item.files.length)
      void this.plugin
        .open(item, { attachment: files[0].key })
        .catch((e) => this.plugin.warn(e));
    else this.plugin.openSource(item);
  }
  private list(initial = pageSize, previousKey?: string) {
    this.contentEl.ownerDocument.defaultView?.clearTimeout(this.timer);
    this.dirty = false;
    const catalog = this.plugin.catalog;
    if (!catalog) return;
    this.direct.parentElement!.hidden =
      !this.filter.path ||
      !catalog.folders[this.filter.library]?.some((f) =>
        f.path.startsWith(this.filter.path + " / "),
      );
    const groups = groupedWorks(
      catalog,
      this.filter,
      queryLibrary(catalog, this.filter, this.search.value),
    );
    if (previousKey && previousKey === this.currentKey && groups.length) {
      // The selected work belongs to this collection directly. Bring it to
      // the front of its group instead of rendering all preceding pages.
      const direct = groups[0].choices;
      const index = direct.findIndex((c) => c.item.key === previousKey);
      if (index >= initial) direct.unshift(...direct.splice(index, 1));
    }
    const choices = groups.flatMap((group) => group.choices);
    const headings = new Map<Choice, string>();
    if (
      this.filter.path &&
      !this.filter.direct &&
      (groups.length > 1 || groups[0]?.label)
    )
      for (const group of groups)
        headings.set(
          group.choices[0],
          (group.label || t("scoped11")) + " · " + group.choices.length,
        );
    this.rows = [];
    this.more = undefined;
    this.active = 0;
    this.results.empty();
    this.selectedRow = undefined;
    this.results.scrollTop = 0;
    this.count.setText(t("works") + choices.length);
    if (!choices.length) {
      const empty = this.results.createDiv("zs-empty");
      const query = this.search.value.trim();
      empty.createEl("strong", {
        text: query
          ? t("noResults")
          : this.filter.path
            ? t("emptyFolder")
            : t("empty"),
      });
      if (query)
        empty.createEl("button", { text: t("clearSearch") }).onclick = () => {
          this.search.value = "";
          this.list();
          this.search.focus();
        };
      if (this.filter.library)
        empty.createEl("button", { text: t("entireCatalog") }).onclick = () => {
          this.tree.querySelector<HTMLButtonElement>(".zs-folder")?.click();
          this.search.focus();
        };
      if (!catalog.items.length) empty.createDiv({ text: t("checkZotero") });
    }
    let index = 0;
    const more = (limit = pageSize) => {
      for (const choice of choices.slice(index, index + limit)) {
        const { item, files } = choice;
        const heading = headings.get(choice);
        if (heading)
          this.results.createDiv({
            cls: "zs-group-title",
            text: heading,
            attr: { title: heading },
          });
        const row = this.results.createDiv("zs-result");
        if (item.key === this.currentKey) {
          this.selectedRow = row;
          row.classList.add("is-open");
          row.setAttribute("aria-current", "true");
        }
        this.rows.push({ choice, row });
        const info = workInfo(row, item, () => this.openChoice(choice));
        const title = info.querySelector<HTMLButtonElement>("button.zs-title")!;
        title.draggable = true;
        title.title = cslTitle(item) + "\n" + t("dragWork");
        title.ondragstart = (event) => {
          if (!event.dataTransfer) return;
          this.plugin.draggedWork = item;
          event.dataTransfer.effectAllowed = "copy";
          event.dataTransfer.setData(
            "application/x-zotwrite-item",
            item.identity,
          );
          event.dataTransfer.setData("text/plain", "[@" + item.cite + "]");
        };
        title.ondragend = () => {
          this.plugin.draggedWork = undefined;
        };
        const controls = row.createDiv("zs-formats");
        const versions = versionLabels(item);
        if (!files?.length)
          controls.createSpan({ cls: "zs-no-file", text: t("noFiles") });
        for (const f of files ?? []) {
          const text = versions[item.files.indexOf(f)];
          const b = controls.createEl("button", {
            text,
            attr: {
              "aria-label": t("open") + text,
              title: f.path.split(/[\\/]/).pop()!,
            },
          });
          b.onclick = () =>
            void this.plugin
              .open(item, { attachment: f.key })
              .catch((e) => this.plugin.warn(e));
        }
        const card = controls.createEl("button", {
          cls: "clickable-icon",
          attr: { title: t("card11"), "aria-label": t("card11") },
        });
        setIcon(card, "info");
        card.onclick = () => this.plugin.articleCard(item);
        controls.createEl("button", {
          cls: "zs-cite-button",
          text: t("insert"),
        }).onclick = () => this.insert(choice);
      }
      index += limit;
      this.shown = index;
      this.more = undefined;
      if (index < choices.length) {
        const b = this.results.createEl("button", {
          cls: "zs-more",
          text: t("moreWorks"),
        });
        b.onclick = this.more = () => {
          b.remove();
          more();
        };
      }
    };
    more(initial);
    if (previousKey)
      this.active = Math.max(
        0,
        this.rows.findIndex((r) => r.choice.item.key === previousKey),
      );
    this.markActive(false);
  }
}
