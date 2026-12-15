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
import { styleInfo, localStyleId } from "./dependent";
import { baseStyle, baseLabel, styleName } from "./styles";
import { audit, defaults, type Journal } from "./manuscript";
import { insertObject } from "./review";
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
    button(
      bar,
      "hash",
      t("numberLabel"),
      () => {
        const v = this.p.note();
        if (v) insertObject(this.p, v);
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
    const journal = p.journal(view.file);
    const report = audit(view.editor.getValue(), p.items, journal);
    const meta: Record<string, unknown> =
      this.app.metadataCache.getFileCache(view.file)?.frontmatter || {};
    const info = root.createEl("details", { cls: "zs-word-help" });
    info.createEl("summary", { text: t("wordStyle") });
    const origin = (override: boolean) =>
      t(
        override ? "fromNote11" : journal.id ? "fromJournal11" : "fromGlobal11",
      );
    for (const [label, value, source] of [
      [
        t("style"),
        journal.csl || baseLabel(),
        origin(typeof meta.csl === "string" && !!meta.csl),
      ],
      [
        t("journalLang"),
        journal.lang,
        origin(["ru", "ru-RU", "en", "en-US"].includes(String(meta.lang))),
      ],
      [
        t("template"),
        journal.template || t("defaultChoice"),
        origin(typeof meta["reference-doc"] === "string"),
      ],
    ])
      info.createDiv({ text: label + " · " + value + " — " + source });
    if (
      journal.template &&
      !this.app.metadataCache.getFirstLinkpathDest(
        journal.template.replace(/^\[\[|\]\]$/g, ""),
        view.file.path,
      )
    )
      root.createDiv({
        cls: "zs-missing",
        text: t("missingDocx") + journal.template,
      });
    const warning = root.createDiv("zs-meta");
    void p.styles
      .load(journal.csl)
      .then(async (xml) => {
        const id = styleInfo(xml)?.id,
          installed = id && p.styles.local.get(localStyleId(id));
        const same =
          installed &&
          (await p.styles.load(localStyleId(id))).trim() === xml.trim();
        info.createDiv({
          text: [
            styleName(xml),
            id,
            installed ? t("installed11") : t("missingStyle11"),
          ]
            .filter(Boolean)
            .join(" · "),
        });
        if (!same)
          warning.setText(
            "Zotero · " + t(installed ? "refreshDiff" : "missingStyle11"),
          );
      })
      .catch(() => warning.setText(t("styleError") + journal.csl));
    const summary = new Setting(root)
      .setName(journal.name || t("journalMenu"))
      .setDesc(
        [journal.lang, journal.csl || baseLabel(), journal.template]
          .filter(Boolean)
          .join(" · "),
      );
    summary.addButton((b) =>
      b
        .setButtonText(t("showReport") + " · " + report.issues.length)
        .onClick(() => {
          this.close();
          p.actions.check();
        }),
    );
    if (journal.unknown)
      root.createDiv({
        cls: "zs-missing",
        text: t("journalUnknown") + journal.unknown,
      });
    for (const key of [
      "lostRecord",
      "mandatory",
      "unconfirmed",
      "crossIssue",
      "aliasIssue",
      "recommended",
    ] as const) {
      const rows = new Set(
        report.issues.filter((i) => i.group === key).map((i) => i.detail),
      );
      if (!rows.size) continue;
      const info = root.createEl("details", { cls: "zs-word-help" });
      info.createEl("summary", { text: t(key) + " (" + rows.size + ")" });
      const list = info.createEl("ul");
      for (const row of rows) list.createEl("li", { text: row });
    }
    const label = root.createEl("label", { cls: "zs-keep-links" });
    const keep = label.createEl("input", { type: "checkbox" });
    label.createSpan({ text: t("keepLinks") });
    root.createEl("p", { cls: "zs-meta", text: t("keepHint") });
    const previewLabel = root.createEl("label", { cls: "zs-keep-links" });
    const preview = previewLabel.createEl("input", {
      type: "checkbox",
      cls: "zs-preview-check",
    });
    previewLabel.createSpan({ text: t("wordPreview") });
    const exportAs = (profile: Profile) => {
      this.close();
      void p
        .exportWord(profile, keep.checked, preview.checked)
        .catch((e) => p.warn(e));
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

class JournalEditor extends Modal {
  constructor(
    private p: ZotWrite,
    private commit: (id: string) => Promise<void>,
    private profile?: Journal,
  ) {
    super(p.app);
  }
  onOpen() {
    const root = this.contentEl,
      p = this.p;
    this.setTitle(t(this.profile ? "journalEdit" : "journalNew"));
    const draft: Journal = this.profile
      ? { ...this.profile }
      : {
          ...defaults(),
          id: crypto.randomUUID(),
          csl: p.settings.csl || baseStyle,
          template: p.settings.template,
        };
    root.addClass("zs-settings");
    new Setting(root).setName(t("journalName")).addText((a) =>
      a.setValue(draft.name).onChange((v) => {
        draft.name = v.trim();
      }),
    );
    new Setting(root).setName(t("journalLang")).addDropdown((d) =>
      d
        .addOption("ru-RU", "Русский")
        .addOption("en-US", "English")
        .setValue(draft.lang)
        .onChange((v) => {
          draft.lang = v === "en-US" ? "en-US" : "ru-RU";
        }),
    );
    const fields: DropdownComponent[] = [];
    for (const key of ["csl", "template"] as const) {
      const style = key === "csl";
      new Setting(root)
        .setClass("zs-dropdown")
        .setName(t(style ? "style" : "template"))
        .addDropdown((d) => {
          fields.push(d);
          if (style) {
            for (const [id, title] of p.styles.choices())
              d.addOption(id, title);
          } else d.addOption("", t("defaultChoice"));
          fileOption(p, d, style ? "csl" : "docx", draft[key], async (v) => {
            if (style) await p.styles.load(v);
            draft[key] = v;
          });
        });
    }
    for (const [key, title] of [
      ["doi", "journalDoi"],
      ["issue", "journalIssue"],
      ["pages", "journalPages"],
      ["web", "journalWeb"],
    ] as const) {
      new Setting(root).setName(t(title)).addToggle((a) =>
        a.setValue(draft[key]).onChange((v) => {
          draft[key] = v;
        }),
      );
    }
    root.createEl("p", { cls: "zs-meta", text: t("journalHint") });
    const save = root.createEl("button", {
      text: t("journalSave"),
      cls: "mod-cta",
    });
    save.onclick = async () => {
      draft.csl = fields[0].getValue();
      draft.template = fields[1].getValue();
      if (
        !draft.name ||
        p.settings.journals.some(
          (j) =>
            j.name.toLowerCase() === draft.name.toLowerCase() &&
            j.id !== draft.id,
        )
      )
        return void new Notice(t("journalUsed"));
      save.disabled = true;
      try {
        await p.styles.load(draft.csl);
        const list = p.settings.journals;
        p.settings.journals = [...list.filter((j) => j.id !== draft.id), draft];
        try {
          await p.persist();
        } catch (e) {
          p.settings.journals = list;
          throw e;
        }
        await this.commit(draft.id);
        this.close();
      } catch (e) {
        save.disabled = false;
        p.warn(e);
      }
    };
  }
}
function journalRow(
  p: ZotWrite,
  row: Setting,
  file?: TFile,
  refresh?: (id: string) => void,
  selected?: string,
) {
  const current: unknown =
    selected ??
    (file
      ? p.app.metadataCache.getFileCache(file)?.frontmatter?.[
          "zotwrite-journal"
        ]
      : p.settings.journal);
  const profiles = p.settings.journals;
  const inherited = profiles.find((j) => j.id === p.settings.journal);
  let select: DropdownComponent;
  const change = async (id: string) => {
    if (file) {
      const view = p.note();
      if (view?.file === file) await view.save();
      await p.app.fileManager.processFrontMatter(
        file,
        (m: Record<string, unknown>) => {
          if (id) m["zotwrite-journal"] = id;
          else delete m["zotwrite-journal"];
        },
      );
    } else {
      const old = p.settings.journal;
      p.settings.journal = id;
      try {
        await p.persist();
      } catch (e) {
        p.settings.journal = old;
        throw e;
      }
    }
    p.update();
    fill(id);
    refresh?.(id);
  };
  const fill = (id: string) => {
    select.selectEl.empty();
    select.addOption(
      "",
      file
        ? t("inherit") + (inherited?.name || t("defaultChoice"))
        : t("defaultChoice"),
    );
    if (file) select.addOption("default", t("defaultChoice"));
    for (const j of p.settings.journals) select.addOption(j.id, j.name);
    if (id && id !== "default" && !p.settings.journals.some((j) => j.id === id))
      select.addOption(id, t("journalUnknown") + id);
    select.setValue(id);
  };
  row.setClass("zs-journal-setting").addDropdown((d) => {
    select = d;
    fill(typeof current === "string" ? current : "");
    d.onChange((id) => void change(id).catch((e) => p.warn(e)));
  });
  row.addButton((b) =>
    b
      .setIcon("plus")
      .setTooltip(t("journalNew"))
      .onClick(() => new JournalEditor(p, change).open()),
  );
  row.addButton((b) =>
    b
      .setIcon("copy")
      .setTooltip(t("clone11"))
      .onClick(() => {
        const current = p.settings.journals.find(
          (j) =>
            j.id === (select.getValue() || (file ? p.settings.journal : "")),
        );
        new JournalEditor(p, change, {
          ...(current || {
            ...defaults(),
            csl: p.settings.csl || baseStyle,
            template: p.settings.template,
          }),
          name: (current?.name || baseLabel()) + " (2)",
          id: crypto.randomUUID(),
        }).open();
      }),
  );
  row.addButton((b) =>
    b
      .setIcon("pencil")
      .setTooltip(t("journalEdit"))
      .onClick(() => {
        const item = p.settings.journals.find(
          (j) =>
            j.id === (select.getValue() || (file ? p.settings.journal : "")),
        );
        new JournalEditor(p, change, item).open();
      }),
  );
}
export function globalDefinitions(p: ZotWrite) {
  type Row = Omit<SettingDefinitionRender, "render"> & {
    render: (setting: Setting) => void;
  };
  const formatting: Row[] = [];
  const workflow: Row[] = [];
  formatting.push({
    id: "journal",
    name: t("journalMenu"),
    desc: t("journalHint"),
    render(row) {
      journalRow(p, row);
    },
  });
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
  draw(global: boolean, selected?: string) {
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
    journalRow(
      p,
      new Setting(root).setName(t("journalMenu")).setDesc(t("journalHint")),
      file,
      (id) => {
        this.draw(false, id);
      },
      selected,
    );
    const overridden = [
      "zotwrite-journal",
      "csl",
      "reference-doc",
      "lang",
    ].filter((k) => typeof meta[k] === "string");
    if (overridden.length)
      new Setting(root).addButton((b) =>
        b.setButtonText(t("reset11")).onClick(() => {
          const m = new Modal(p.app);
          m.setTitle(t("resetHint11"));
          m.contentEl.createEl("p", { text: overridden.join(", ") });
          m.contentEl.createEl("button", { text: t("applyEdit") }).onclick =
            async () => {
              try {
                const note = p.note();
                if (note?.file === file) await note.save();
                await this.app.fileManager.processFrontMatter(
                  file,
                  (fm: Record<string, unknown>) => {
                    for (const k of overridden)
                      if (fm[k] === meta[k]) delete fm[k];
                  },
                );
                m.close();
                this.close();
                p.update();
              } catch (e) {
                p.warn(e);
              }
            };
          m.open();
        }),
      );
    const active = p.settings.journals.find(
      (j) =>
        j.id === ((selected ?? meta["zotwrite-journal"]) || p.settings.journal),
    );
    const choices = p.styles.choices();
    for (const [key, title, base] of [
      ["csl", t("style"), active?.csl ?? p.settings.csl],
      ["reference-doc", t("template"), active?.template ?? p.settings.template],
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
