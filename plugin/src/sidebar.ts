import { ItemView, Notice, setIcon, type WorkspaceLeaf } from "obsidian";
import type ZotWrite from "./main";
import { t } from "./i18n";
import { versionLabels } from "./model";
import { workInfo } from "./work";
import {
  allWorks,
  collectionTree,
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
  private first?: Choice;
  private timer = 0;
  private loaded = false;
  private shown = pageSize;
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
    this.search = bar.createEl("input", {
      type: "search",
      placeholder: t("query"),
      attr: { "aria-label": t("query") },
    });
    const refresh = bar.createEl("button", {
      cls: "clickable-icon",
      attr: { "aria-label": t("reloadLocal"), title: t("reloadLocal") },
    });
    setIcon(refresh, "refresh-cw");
    refresh.onclick = () => void this.plugin.actions.reload();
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
    const win = root.ownerDocument.defaultView!;
    this.search.oninput = () => {
      win.clearTimeout(this.timer);
      this.timer = win.setTimeout(() => this.list(), 100);
    };
    this.search.onkeydown = (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      win.clearTimeout(this.timer);
      this.list();
      if (!this.first) return;
      if (e.shiftKey) this.insert(this.first);
      else this.open(this.first);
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
  refresh() {
    if (!this.tree) return;
    const catalog = this.plugin.catalog;
    const scroll = this.tree.scrollTop,
      top = this.results.scrollTop;
    this.tree.empty();
    this.selected = undefined;
    if (!catalog) {
      this.count.setText(this.plugin.statusEl?.getText() || t("loading"));
      this.direct.parentElement!.hidden = true;
      this.results.empty();
      return;
    }
    const dict = collectionTree(catalog);
    const add = (parent: HTMLElement, lib: string, node: Branch) => {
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
      b.createEl("small", { text: String(node.count) });
      const select = () => {
        this.selected?.setAttribute("aria-pressed", "false");
        this.selected = b;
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
            (!this.loaded && !node.path && dict.size === 1),
        );
        for (const child of node.children.values()) add(group, lib, child);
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
    });
    for (const [lib, root] of dict) add(this.tree, lib, root);
    if (!this.selected) {
      this.filter = allWorks();
      this.direct.checked = true;
      this.selected = this.tree.querySelector<HTMLButtonElement>(".zs-folder")!;
      this.selected.setAttribute("aria-pressed", "true");
    }
    this.loaded = true;
    this.tree.scrollTop = scroll;
    this.list(this.shown);
    this.results.scrollTop = top;
  }
  private insert(choice: Choice) {
    const note = this.plugin.note();
    if (note) this.plugin.insert(note, choice.item);
    else new Notice(t("firstEdit"));
  }
  private open({ item, files }: Choice) {
    if (files?.length && files.length !== item.files.length)
      void this.plugin
        .open(item, { attachment: files[0].key })
        .catch((e) => this.plugin.warn(e));
    else this.plugin.openSource(item);
  }
  private list(initial = pageSize) {
    const catalog = this.plugin.catalog;
    if (!catalog) return;
    this.direct.parentElement!.hidden = !this.filter.path;
    const choices = queryLibrary(catalog, this.filter, this.search.value);
    this.first = choices[0];
    this.results.empty();
    this.results.scrollTop = 0;
    this.count.setText(
      choices.length ? t("works") + choices.length : t("empty"),
    );
    let index = 0;
    const more = (limit = pageSize) => {
      for (const choice of choices.slice(index, index + limit)) {
        const { item, files } = choice;
        const row = this.results.createDiv("zs-result");
        workInfo(row, item, () => this.open(choice));
        const controls = row.createDiv("zs-formats");
        const versions = versionLabels(item);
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
        controls.createEl("button", {
          cls: "zs-cite-button",
          text: t("insert"),
        }).onclick = () => this.insert(choice);
      }
      index += limit;
      this.shown = index;
      if (index < choices.length) {
        const b = this.results.createEl("button", {
          cls: "zs-more",
          text: t("moreWorks"),
        });
        b.onclick = () => {
          b.remove();
          more();
        };
      }
    };
    more(initial);
  }
}
