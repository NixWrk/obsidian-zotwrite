import { t } from "./i18n";
import {
  Menu,
  Modal,
  Notice,
  Setting,
  editorInfoField,
  setIcon,
  setTooltip,
  type TFile,
} from "obsidian";
import { showPanel } from "@codemirror/view";
import type ZotWrite from "./main";
import { baseStyle, baseLabel } from "./styles";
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
  setTooltip(el, label);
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
        const root = view.dom.ownerDocument.createElement("div");
        root.className = "zs-strip";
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
        this.toolbar(root);
        const update = () => {
          root.hidden = !file() || !p.settings.toolbar;
        };
        update();
        return { dom: root, top: true, update };
      }),
    );
  }
  toolbar(root: HTMLElement) {
    const bar = root.createDiv("zs-actions");
    button(bar, "library", t("find"), this.search);
    button(bar, "list-ordered", t("sources"), () => void this.sources());
    button(bar, "file-output", "Word", (e) => this.word(e));
    button(bar, "list-checks", t("check"), () => this.check(), true);
    button(
      bar,
      "sliders-horizontal",
      t("settings"),
      () => new Preferences(this.p).open(),
      true,
    );
    button(bar, "refresh-cw", t("syncMenu"), (e) => this.syncMenu(e), true);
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
  word(event: MouseEvent) {
    const menu = new Menu();
    for (const [id, title, icon] of [
      ["editing", t("editProfile"), "file-pen-line"],
      ["delivery", t("shareProfile"), "send"],
      ["local", t("localProfile"), "folder-open"],
    ] as const)
      menu.addItem((i) =>
        i
          .setTitle(title)
          .setIcon(icon)
          .onClick(() => this.export(id)),
      );
    menu.addSeparator().addItem((i) =>
      i
        .setTitle(t("wordStyle"))
        .setIcon("sliders-horizontal")
        .onClick(() => new Preferences(this.p).open()),
    );
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    menu.showAtPosition({ x: rect.left, y: rect.bottom });
  }
  export(id: Profile) {
    void this.p.exportWord(id).catch((e) => this.p.warn(e));
  }
}

export function globalOptions(root: HTMLElement, p: ZotWrite) {
  const toggle = (name: string, key: "start" | "toolbar", desc: string) => {
    new Setting(root)
      .setName(name)
      .setDesc(desc)
      .addToggle((t) =>
        t.setValue(p.settings[key]).onChange(async (v) => {
          p.settings[key] = v;
          await p.persist();
          p.update();
        }),
      );
  };
  toggle(t("toolbar"), "toolbar", t("toolbarHint"));
  toggle(t("autoStart"), "start", t("autoStartHint"));
  for (const [key, name] of [
    ["csl", t("style")],
    ["template", t("template")],
    ["before", t("cover")],
    ["after", t("appendix")],
  ] as const) {
    new Setting(root).setName(name).addDropdown((d) => {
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
      } else
        for (const f of p.app.vault
          .getFiles()
          .filter((f) => f.extension === "docx"))
          d.addOption(f.path, f.path);
      d.setValue(p.settings[key]);
      d.onChange(async (v) => {
        p.settings[key] = v;
        try {
          await p.resources();
          await p.persist();
          p.update();
        } catch (e) {
          p.warn(e);
        }
      });
    });
  }
  new Setting(root)
    .setName(t("catalog"))
    .setDesc(p.statusEl.getText() + t("catalogHint"))
    .addButton((b) =>
      b.setButtonText(t("refresh")).onClick(() => p.actions.reload()),
    );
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
      tab.onclick = () => this.draw(value);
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
    root.createEl("h3", { text: file.basename });
    const meta = this.app.metadataCache.getFileCache(file)?.frontmatter || {};
    const choices = p.styles.choices();
    for (const [key, title, base] of [
      ["csl", t("style"), p.settings.csl],
      ["reference-doc", t("template"), p.settings.template],
    ] as const) {
      const style = key === "csl";
      const inherited = style
        ? choices.get(base || baseStyle) || base
        : base || t("defaultChoice");
      const field = new Setting(root).setName(title);
      if (meta[key] !== undefined && typeof meta[key] !== "string") {
        field.setDesc(t("complex"));
        continue;
      }
      field.addDropdown((d) => {
        d.addOption("", t("inherit") + inherited);
        if (style) {
          for (const [val, label] of choices) d.addOption(val, label);
        } else
          for (const f of this.app.vault
            .getFiles()
            .filter((f) => f.extension === "docx"))
            d.addOption(f.path, f.path);
        if (
          meta[key] &&
          !Array.from(d.selectEl.options).some((o) => o.value === meta[key])
        )
          d.addOption(meta[key], t("unavailable") + meta[key]);
        d.setValue(meta[key] || "");
        d.onChange(async (val) => {
          d.setDisabled(true);
          try {
            if (style && val) await p.styles.load(val);
            const note = p.note();
            if (note?.file === file) await note.save();
            await this.app.fileManager.processFrontMatter(file, (fm) => {
              if (val) fm[key] = val;
              else delete fm[key];
            });
            p.update();
          } catch (e) {
            p.warn(e);
            d.setValue(meta[key] || "");
          } finally {
            d.setDisabled(false);
          }
        });
      });
    }
    root.createEl("p", {
      cls: "zs-meta",
      text: t("propertiesHint"),
    });
    root.createEl("p", {
      cls: "zs-meta",
      text: t("liveHint"),
    });
    new Setting(root).addButton((b) =>
      b
        .setButtonText(t("done"))
        .setCta()
        .onClick(() => this.close()),
    );
  }
}
