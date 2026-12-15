import { t } from "./i18n";
import {
  Menu,
  Modal,
  Notice,
  Setting,
  editorInfoField,
  setIcon,
  setTooltip,
  TFile,
  TFolder,
  type DropdownComponent,
  type SettingDefinitionRender,
} from "obsidian";
import { showPanel } from "@codemirror/view";
import type ZotWrite from "./main";
import { baseStyle, baseLabel } from "./styles";
import { parse } from "./citations";
import type { Profile } from "./word";

function button(
  root: HTMLElement,
  icon: string,
  label: string,
  run: (e: MouseEvent) => void,
  compact = false,
) {
  const el = root.createEl("button", {
    cls: "zs-action clickable-icon",
    attr: { "aria-label": label, type: "button" },
  });
  setIcon(el.createSpan(), icon);
  if (!compact) el.createSpan({ text: label, cls: "zs-action-label" });
  if (icon !== "sliders-horizontal") setTooltip(el, label);
  el.onclick = run;
  return el;
}
export class Actions {
  sources: () => Promise<void> = async () => {};
  check = () => {};
  constructor(
    private p: ZotWrite,
    public search: () => void,
  ) {}
  install() {
    const p = this.p;
    p.addRibbonIcon(
      "list-ordered",
      t("noteSources"),
      () => void this.sources(),
    );
    p.registerEditorExtension(
      showPanel.of((view) => {
        const root = view.dom.ownerDocument.adoptNode(
          createDiv({ cls: "zs-strip" }),
        );
        const info = () => view.state.field(editorInfoField, false);
        const file = () => info()?.file;
        root.onpointerdown = () => {
          const v = info();
          if (v && "getMode" in v) {
            const note = v as import("obsidian").MarkdownView;
            if (note !== p.note())
              p.app.workspace.setActiveLeaf(note.leaf, { focus: false });
            p.last = note;
          }
        };
        const style = this.toolbar(root);
        let previous: string | undefined;
        let styles = p.styles.local;
        const update = () => {
          root.hidden = !file() || !p.settings.toolbar;
          if (root.hidden) return;
          const key = p.styleKey(file()) || baseStyle;
          if (key === previous && styles === p.styles.local) return;
          previous = key;
          styles = p.styles.local;
          const name =
            key === baseStyle
              ? t("gostShort")
              : styles.get(key)?.name ||
                key
                  .split("/")
                  .pop()
                  ?.replace(/\.csl$/i, "") ||
                key;
          style.querySelector(".zs-action-label")?.setText(name);
          const title = t("settings") + " · " + name;
          style.setAttribute("aria-label", title);
          style.title = title;
        };
        update();
        return { dom: root, top: true, update };
      }),
    );
  }
  toolbar(root: HTMLElement) {
    const bar = root.createDiv("zs-actions");
    button(bar, "library", t("find"), this.search);
    button(
      bar,
      "quote",
      t("composeCitation"),
      () => {
        const note = this.p.note();
        if (note) this.p.compose(note);
        else new Notice(t("editNote"));
      },
      true,
    );
    button(bar, "list-ordered", t("sources"), () => void this.sources());
    button(bar, "file-output", "Word", () => new WordExport(this.p).open());
    button(bar, "list-checks", t("check"), () => this.check(), true);
    const style = button(bar, "sliders-horizontal", t("settings"), () =>
      new Preferences(this.p).open(),
    );
    style.addClass("zs-style-button");
    button(bar, "refresh-cw", t("syncMenu"), (e) => this.syncMenu(e), true);
    return style;
  }
  syncMenu(event: MouseEvent) {
    const menu = new Menu();
    menu.addItem((i) =>
      i
        .setTitle(t("reloadLocal"))
        .setIcon("refresh-cw")
        .onClick(() => this.reload()),
    );
    menu.addItem((i) =>
      i
        .setTitle(t("openZotero"))
        .setIcon("cloud")
        .onClick(() => {
          window.open("zotero://select");
          new Notice(t("syncHint"), 9000);
        }),
    );
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    menu.showAtPosition({ x: rect.left, y: rect.bottom });
  }
  async reload() {
    const p = this.p;
    if (p.scanning) {
      new Notice(t("refreshBusy"));
      return;
    }
    const notice = new Notice(t("refreshing"), 0);
    try {
      await p.styles.discover();
      await p.resources();
      p.update();
      await p.refresh(true);
      new Notice(p.statusEl.getText());
    } catch (e) {
      p.warn(e);
    } finally {
      notice.hide();
    }
  }
}

class WordExport extends Modal {
  constructor(private p: ZotWrite) {
    super(p.app);
  }
  onOpen() {
    const p = this.p,
      root = this.contentEl,
      view = p.note();
    this.setTitle("Word");
    if (!view?.file) {
      root.createEl("p", { text: t("openNote") });
      return;
    }
    root.addClass("zs-settings");
    root.createDiv({ cls: "zs-note-name", text: view.file.basename });
    const keys = new Set(parse(view.editor.getValue()).flatMap((c) => c.keys));
    const records = new Set(Array.from(keys, (k) => p.items.get(k)));
    const web: string[] = [],
      incomplete: string[] = [],
      missing: string[] = [];
    for (const key of keys) if (!p.items.has(key)) missing.push(key);
    for (const item of records) {
      if (!item) continue;
      const c = item.csl;
      if (c.type === "webpage" || c.type === "post-weblog")
        web.push(c.title || item.cite);
      if (c.type === "article-journal") {
        const fields: string[] = [];
        if (!c["container-title"]) fields.push(t("journalField"));
        if (!c.issued) fields.push(t("yearField"));
        if (!(c.page || c["article-number"] || c.number))
          fields.push(t("pagesField"));
        if (fields.length)
          incomplete.push((c.title || item.cite) + " — " + fields.join(", "));
      }
    }
    for (const [label, rows] of [
      [t("notFound").replace(/ · $/, ""), missing],
      [t("webRecords"), web],
      [t("incompleteRecords"), incomplete],
    ] as const) {
      if (!rows.length) continue;
      const info = root.createEl("details", { cls: "zs-word-help" });
      info.createEl("summary", { text: label + " (" + rows.length + ")" });
      const list = info.createEl("ul");
      for (const row of rows) list.createEl("li", { text: row });
    }
    const label = root.createEl("label", { cls: "zs-keep-links" });
    const keep = label.createEl("input", { type: "checkbox" });
    label.createSpan({ text: t("keepLinks") });
    root.createEl("p", { cls: "zs-meta", text: t("keepHint") });
    const exportAs = (profile: Profile) => {
      this.close();
      void p.exportWord(profile, keep.checked).catch((e) => p.warn(e));
    };
    new Setting(root).setDesc(t("publicationHint")).addButton((b) =>
      b
        .setButtonText(t("shareProfile"))
        .setCta()
        .onClick(() => exportAs("delivery")),
    );
    new Setting(root)
      .setDesc(t("liveHint"))
      .addButton((b) =>
        b.setButtonText(t("editProfile")).onClick(() => exportAs("editing")),
      );
    const local = new Setting(root).addButton((b) =>
      b.setButtonText(t("localProfile")).onClick(() => exportAs("local")),
    );
    local.settingEl.hidden = true;
    keep.onchange = () => {
      local.settingEl.hidden = !keep.checked;
    };
    new Setting(root).addButton((b) =>
      b.setButtonText(t("wordStyle")).onClick(() => {
        this.close();
        new Preferences(p).open();
      }),
    );
  }
}

// Only list the folder opened by the user. Do not index the whole vault to build a dropdown.
class PickFile extends Modal {
  constructor(
    p: ZotWrite,
    private ext: string,
    private choose: (path: string) => void,
  ) {
    super(p.app);
  }
  onOpen() {
    this.folder(this.app.vault.getRoot());
  }
  folder(dir: TFolder) {
    this.setTitle(this.ext.toUpperCase() + " · " + dir.path);
    this.contentEl.empty();
    const parent = dir.parent;
    if (parent)
      this.contentEl.createEl("button", { text: "↑ .." }).onclick = () =>
        this.folder(parent);
    for (const entry of dir.children
      .filter(
        (f) =>
          f instanceof TFolder ||
          (f instanceof TFile && f.extension.toLowerCase() === this.ext),
      )
      .sort((a, b) => a.name.localeCompare(b.name))) {
      const row = new Setting(this.contentEl).setName(entry.name);
      row.addButton((b) =>
        b
          .setIcon(entry instanceof TFolder ? "folder-open" : "check")
          .setTooltip(entry.name)
          .onClick(() => {
            if (entry instanceof TFolder) this.folder(entry);
            else {
              this.close();
              this.choose(entry.path);
            }
          }),
      );
    }
  }
}

function fileOption(
  p: ZotWrite,
  d: DropdownComponent,
  ext: string,
  value: string,
  change: (path: string) => Promise<void>,
) {
  const add = (path: string) => {
    if (path && !Array.from(d.selectEl.options).some((o) => o.value === path))
      d.addOption(path, path);
  };
  add(value);
  let current = value;
  const select = (path: string) => {
    d.setValue(path);
    d.selectEl.title = d.selectEl.selectedOptions[0]?.text ?? "";
  };
  const apply = async (path: string) => {
    add(path);
    select(path);
    d.setDisabled(true);
    try {
      await change(path);
      current = path;
    } catch (e) {
      select(current);
      p.warn(e);
    } finally {
      d.setDisabled(false);
    }
  };
  d.addOption(":pick", t("chooseFile"));
  select(value);
  d.onChange((path) => {
    if (path !== ":pick") return void apply(path);
    select(current);
    new PickFile(p, ext, (choice) => void apply(choice)).open();
  });
}

export function globalDefinitions(p: ZotWrite) {
  type Row = Omit<SettingDefinitionRender, "render"> & {
    render: (setting: Setting) => void;
  };
  const formatting: Row[] = [];
  const workflow: Row[] = [];
  const toggle = (
    name: string,
    key: "openOnStart" | "toolbar",
    desc: string,
  ) => {
    workflow.push({
      name,
      desc,
      id: key,
      render(setting) {
        setting.addToggle((t) =>
          t.setValue(p.settings[key]).onChange(async (v) => {
            p.settings[key] = v;
            await p.persist();
            p.update();
          }),
        );
      },
    });
  };
  toggle(t("toolbar"), "toolbar", t("toolbarHint"));
  toggle(t("autoStart"), "openOnStart", t("autoStartHint"));
  for (const [key, name] of [
    ["csl", t("style")],
    ["template", t("template")],
    ["before", t("cover")],
    ["after", t("appendix")],
  ] as const) {
    formatting.push({
      name,
      id: key,
      render(setting) {
        setting.setClass("zs-dropdown").addDropdown((d) => {
          d.addOption(
            "",
            key === "csl"
              ? baseLabel()
              : key === "template"
                ? t("defaultChoice")
                : t("none"),
          );
          if (key === "csl") {
            for (const [val, label] of p.styles.choices())
              if (val !== baseStyle) d.addOption(val, label);
          }
          fileOption(
            p,
            d,
            key === "csl" ? "csl" : "docx",
            p.settings[key],
            async (v) => {
              if (key === "csl" && v) await p.styles.load(v);
              const previous = p.settings[key];
              p.settings[key] = v;
              try {
                await p.resources();
                await p.persist();
                p.update();
              } catch (e) {
                p.settings[key] = previous;
                await p.resources();
                throw e;
              }
            },
          );
        });
      },
    });
  }
  workflow.push({
    name: t("catalog"),
    id: "catalog",
    desc: t("catalogHint"),
    render(setting) {
      const status = () =>
        setting.setDesc(p.statusEl.getText() + " · " + t("catalogHint"));
      status();
      setting.addButton((b) =>
        b.setButtonText(t("refresh")).onClick(async () => {
          b.setDisabled(true);
          try {
            await p.actions.reload();
            status();
          } finally {
            b.setDisabled(false);
          }
        }),
      );
    },
  });
  return [
    {
      type: "group" as const,
      id: "formatting",
      heading: t("formatGroup"),
      items: formatting,
    },
    {
      type: "group" as const,
      id: "workflow",
      heading: t("workflowGroup"),
      items: workflow,
    },
  ];
}
function globalOptions(root: HTMLElement, p: ZotWrite) {
  for (const group of globalDefinitions(p)) {
    new Setting(root).setName(group.heading).setHeading();
    for (const row of group.items) {
      const setting = new Setting(root).setName(row.name);
      if (row.desc) setting.setDesc(row.desc);
      row.render(setting);
    }
  }
}
export class Preferences extends Modal {
  file?: TFile;
  constructor(private p: ZotWrite) {
    super(p.app);
    this.file = p.note()?.file || undefined;
  }
  onOpen() {
    this.draw(!this.file);
  }
  draw(global: boolean) {
    const root = this.contentEl,
      p = this.p,
      file = this.file;
    root.empty();
    root.addClass("zs-settings");
    this.setTitle(t("settings"));
    const tabs = root.createDiv("zs-tabs");
    for (const [value, title] of [
      [false, t("thisNote")],
      [true, t("vault")],
    ] as const) {
      const tab = tabs.createEl("button", {
        text: title,
        attr: { "aria-pressed": String(global === value) },
      });
      tab.disabled = !file && !value;
      tab.onclick = () => {
        if (global === value) return;
        this.draw(value);
        root
          .querySelector<HTMLButtonElement>('.zs-tabs [aria-pressed="true"]')
          ?.focus();
      };
    }
    if (global || !file) {
      globalOptions(root, p);
      new Setting(root).addButton((b) =>
        b
          .setButtonText(t("done"))
          .setCta()
          .onClick(() => this.close()),
      );
      return;
    }
    root.createDiv({
      cls: "zs-note-name",
      text: file.basename,
      attr: { title: file.path },
    });
    root.createEl("p", { cls: "zs-meta", text: t("propertiesHint") });
    const meta: Record<string, unknown> =
      this.app.metadataCache.getFileCache(file)?.frontmatter || {};
    const choices = p.styles.choices();
    for (const [key, title, base] of [
      ["csl", t("style"), p.settings.csl],
      ["reference-doc", t("template"), p.settings.template],
    ] as const) {
      const style = key === "csl";
      const inherited = style
        ? choices.get(base || baseStyle) || base
        : base || t("defaultChoice");
      const field = new Setting(root).setName(title).setClass("zs-dropdown");
      const current = meta[key];
      if (current !== undefined && typeof current !== "string") {
        field.setDesc(t("complex"));
        continue;
      }
      field.addDropdown((d) => {
        d.addOption("", t("inherit") + inherited);
        if (style) {
          for (const [val, label] of choices) d.addOption(val, label);
        }
        fileOption(p, d, style ? "csl" : "docx", current || "", async (val) => {
          if (style && val) await p.styles.load(val);
          const note = p.note();
          if (note?.file === file) await note.save();
          await this.app.fileManager.processFrontMatter(
            file,
            (fm: Record<string, unknown>) => {
              if (val) fm[key] = val;
              else delete fm[key];
            },
          );
          p.update();
        });
      });
    }
    const help = root.createEl("details", { cls: "zs-word-help" });
    help.createEl("summary", { text: t("wordHelp") });
    help.createEl("p", { cls: "zs-meta", text: t("liveHint") });
    new Setting(root).addButton((b) =>
      b
        .setButtonText(t("done"))
        .setCta()
        .onClick(() => this.close()),
    );
  }
}
