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
import type Science from "./main";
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
    private p: Science,
    public search: () => void,
  ) {}
  install() {
    const p = this.p;
    p.addRibbonIcon(
      "list-ordered",
      "Источники заметки",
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
    button(bar, "library", "Найти статью", this.search);
    button(bar, "list-ordered", "Источники", () => void this.sources());
    button(bar, "file-output", "Word", (e) => this.word(e));
    button(bar, "list-checks", "Проверить источники", () => this.check(), true);
    button(
      bar,
      "sliders-horizontal",
      "Оформление и настройки",
      () => new Preferences(this.p).open(),
      true,
    );
    button(
      bar,
      "refresh-cw",
      "Обновление и синхронизация",
      (e) => this.syncMenu(e),
      true,
    );
  }
  syncMenu(event: MouseEvent) {
    const menu = new Menu();
    menu.addItem((i) =>
      i
        .setTitle("Перечитать локальные библиотеки и стили")
        .setIcon("refresh-cw")
        .onClick(() => this.reload()),
    );
    menu.addItem((i) =>
      i
        .setTitle("Открыть Zotero для синхронизации")
        .setIcon("cloud")
        .onClick(() => {
          window.open("zotero://select");
          new Notice(
            "В Zotero проверьте профиль и нажмите кнопку синхронизации. Плагин проверяет локальные изменения каждую минуту.",
            9000,
          );
        }),
    );
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    menu.showAtPosition({ x: rect.left, y: rect.bottom });
  }
  async reload() {
    const p = this.p;
    if (p.scanning) {
      new Notice("Обновление уже выполняется");
      return;
    }
    const notice = new Notice("Обновляю стили и каталог Zotero…", 0);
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
      ["editing", "Редактировать · живые ссылки Zotero", "file-pen-line"],
      ["delivery", "Передать · кликабельные ссылки", "send"],
      ["local", "Для себя · пути к файлам на ПК", "folder-open"],
    ] as const)
      menu.addItem((i) =>
        i
          .setTitle(title)
          .setIcon(icon)
          .onClick(() => this.export(id)),
      );
    menu.addSeparator().addItem((i) =>
      i
        .setTitle("Оформление и шаблон Word")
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

export function globalOptions(root: HTMLElement, p: Science) {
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
  toggle(
    "Панель в редакторе",
    "toolbar",
    "Поиск, источники, Word и настройки над текстом.",
  );
  toggle(
    "Запускать Zotero свёрнутым",
    "start",
    "Уже открытое окно остаётся без изменений.",
  );
  for (const [key, name] of [
    ["csl", "Стиль цитирования"],
    ["template", "Шаблон Word"],
    ["before", "Титульный лист"],
    ["after", "Приложение"],
  ] as const) {
    new Setting(root).setName(name).addDropdown((d) => {
      d.addOption(
        "",
        key === "csl"
          ? baseLabel
          : key === "template"
            ? "Базовый"
            : "Без файла",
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
    .setName("Локальный каталог Zotero")
    .setDesc(
      p.statusEl.getText() +
        " · проверка каждую минуту. Облачная синхронизация выполняется в самом Zotero для открытого профиля.",
    )
    .addButton((b) =>
      b.setButtonText("Обновить").onClick(() => p.actions.reload()),
    );
}
export class Preferences extends Modal {
  file?: TFile;
  constructor(private p: Science) {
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
    this.setTitle("Оформление и настройки");
    const tabs = root.createDiv("zs-tabs");
    for (const [value, title] of [
      [false, "Эта заметка"],
      [true, "Общие"],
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
          .setButtonText("Готово")
          .setCta()
          .onClick(() => this.close()),
      );
      return;
    }
    root.createEl("h3", { text: file.basename });
    const meta = this.app.metadataCache.getFileCache(file)?.frontmatter || {};
    const choices = p.styles.choices();
    for (const [key, title, base] of [
      ["csl", "Стиль цитирования", p.settings.csl],
      ["reference-doc", "Шаблон Word", p.settings.template],
    ] as const) {
      const style = key === "csl";
      const inherited = style
        ? choices.get(base || baseStyle) || base
        : base || "Базовый";
      const field = new Setting(root).setName(title);
      if (meta[key] !== undefined && typeof meta[key] !== "string") {
        field.setDesc("Сложное значение задано в свойствах заметки.");
        continue;
      }
      field.addDropdown((d) => {
        d.addOption("", "Общие · " + inherited);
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
          d.addOption(meta[key], "Недоступно · " + meta[key]);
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
      text: "Изменения сохраняются в свойствах заметки. Выберите «Общие», чтобы снова использовать настройки хранилища.",
    });
    root.createEl("p", {
      cls: "zs-meta",
      text: "Для живых ссылок в Word нужен тот же стиль в Zotero. В Word нажмите Zotero → Refresh.",
    });
    new Setting(root).addButton((b) =>
      b
        .setButtonText("Готово")
        .setCta()
        .onClick(() => this.close()),
    );
  }
}
