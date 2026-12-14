import {
  Plugin,
  Menu,
  Modal,
  MarkdownView,
  Notice,
  FileSystemAdapter,
  TFile,
  normalizePath,
} from "obsidian";
import { existsSync, promises as fs } from "node:fs";
import { join, resolve } from "node:path";
import { scan } from "./catalog";
import { execFile, spawn } from "node:child_process";
import {
  bind,
  parse,
  renderCitations,
  refsSuffix,
  preserveKeys,
} from "./citations";
import {
  link,
  mdQuote,
  cite,
  cslTitle,
  type Catalog,
  type Clip,
  type Item,
  type Mark,
  type Hit,
} from "./model";
import { completeCitation, findPage, printed, pdfRefs } from "./match";
import { linkNumbers, restoreMath } from "./html";
import { align, translationContext, findParagraph } from "./alignment";
import { Reader, READER } from "./reader";
import { Sources, PANEL, Picker, Options, live, Suggest } from "./ui";
import { Styles, baseStyle } from "./styles";
import { Actions, Preferences } from "./actions";
import { IndexCache } from "./pdf";
import { wordInput, type Profile } from "./word";
import { joinDocx } from "./join";
import { readZip } from "./vendor/system/zip";

export default class Science extends Plugin {
  dir = "";
  settings = {
    toolbar: true,
    start: true,
    csl: "",
    template: "",
    before: "",
    after: "",
    history: {} as Record<string, string[]>,
    primary: "",
  };
  catalog?: Catalog;
  items = new Map<string, Item>();
  cache = new IndexCache();
  statusEl!: HTMLElement;
  clipboard?: { clip: Clip; time: number; token: string };
  last?: MarkdownView;
  worker?: Worker;
  scanning = false;
  exporting?: Worker;
  closed = false;
  style = "";
  styles!: Styles;
  actions!: Actions;
  custom = new Map<string, string>();
  refreshing = new Set<string>();
  locale = "";
  template!: Buffer;
  timer = 0;
  memo?: { key: string; value: ReturnType<typeof renderCitations> };
  warn(error: unknown) {
    new Notice(String(error), 7000);
    console.warn("Zotero Science", error);
  }
  persist() {
    return this.saveData(this.settings);
  }
  note() {
    const active = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (active) return active;
    if (this.last?.containerEl.isConnected) return this.last;
    return this.app.workspace.getLeavesOfType("markdown")[0]?.view as
      | MarkdownView
      | undefined;
  }
  async resources() {
    const read = async (name: string, fallback: string) => {
      const file =
        name && this.app.vault.getAbstractFileByPath(normalizePath(name));
      if (file instanceof TFile)
        return Buffer.from(await this.app.vault.readBinary(file));
      if (name)
        new Notice(
          "Не найден файл " + name + ". Используется базовый вариант.",
        );
      return fs.readFile(join(this.dir, fallback));
    };
    this.styles.cache.clear();
    this.custom.clear();
    this.refreshing.clear();
    try {
      this.style = await this.styles.load(this.settings.csl);
    } catch (e) {
      this.warn(e);
      this.style = await this.styles.load(baseStyle);
    }
    this.template = await read(this.settings.template, "reference.docx");
    this.locale = await fs.readFile(join(this.dir, "ru.xml"), "utf8");
    this.memo = undefined;
  }
  styleKey(file?: TFile | null) {
    const key =
      file && this.app.metadataCache.getFileCache(file)?.frontmatter?.csl;
    return typeof key === "string" && key ? key : this.settings.csl;
  }
  format(text: string, file?: TFile | null) {
    const name = this.styleKey(file);
    let style = this.style;
    if (name && name !== this.settings.csl) {
      style = this.custom.get(name) || "";
      if (!this.custom.has(name) && !this.refreshing.has(name)) {
        this.refreshing.add(name);
        const req = this.styles.load(name);
        void req
          .catch((e) => {
            this.warn(e);
            return "";
          })
          .then((xml) => {
            if (!this.closed && this.styles.cache.get(name) === req) {
              this.custom.set(name, xml);
              this.refreshing.delete(name);
              this.update();
            }
          });
      }
    }
    const found = parse(text),
      key = JSON.stringify([name, ...found.map((c) => c.raw)]);
    if (this.memo?.key === key) return this.memo.value;
    let value = {
      labels: new Map<string, string>(),
      bibliography: new Map<string, string>(),
    };
    try {
      if (style) value = renderCitations(found, this.items, style, this.locale);
    } catch (e) {
      this.warn("Ошибка CSL · " + e);
    }
    this.memo = { key, value };
    return value;
  }
  async onload() {
    const { workspace: w, vault } = this.app;
    if (!(vault.adapter instanceof FileSystemAdapter))
      throw Error("Требуется локальное хранилище");
    this.dir = join(vault.adapter.getBasePath(), this.manifest.dir!);
    Object.assign(this.settings, (await this.loadData()) || {});
    this.styles = new Styles(this.app, this.dir);
    await this.styles.discover();
    await this.resources();
    this.statusEl = this.addStatusBarItem();
    this.statusEl.setText("Zotero · Чтение…");
    this.statusEl.addClass("mod-clickable");
    const search = () => {
      if (this.catalog) new Picker(this).open();
      else {
        new Notice("Обновление каталога Zotero…");
        void this.refresh(true);
      }
    };
    this.statusEl.onclick = search;
    this.addRibbonIcon("library", "Найти статью в Zotero", search);
    this.actions = new Actions(this, search);
    this.actions.install();
    this.registerView(READER, (l) => new Reader(l, this));
    this.registerView(PANEL, (l) => new Sources(l, this));
    this.addSettingTab(new Options(this.app, this));
    this.addCommand({
      id: "search",
      name: "Найти статью",
      hotkeys: [{ modifiers: ["Mod", "Shift"], key: "J" }],
      callback: search,
    });
    this.actions.sources = async () => {
      const pane = w.getLeavesOfType(PANEL)[0] || w.getRightLeaf(false);
      if (pane) {
        await pane.setViewState({ type: PANEL, active: true });
        await w.revealLeaf(pane);
      }
    };
    this.addCommand({
      id: "sources",
      name: "Источники заметки",
      callback: this.actions.sources,
    });
    this.addCommand({
      id: "preferences",
      name: "Оформление заметки и общие настройки",
      callback: () => new Preferences(this).open(),
    });
    this.addCommand({
      id: "refresh",
      name: "Обновить каталог",
      callback: () => void this.refresh(true),
    });
    this.actions.check = () => {
      const text = this.note()?.editor.getValue();
      if (!text) return;
      const groups = parse(text);
      const keys = new Set(groups.flatMap((g) => g.keys));
      const lost = [...keys].filter((k) => !this.items.has(k));
      const aliases = [...keys].filter(
        (k) => this.items.has(k) && this.items.get(k)?.cite !== k,
      );
      const noPage = text
        .split("\n")
        .filter(
          (l) =>
            l.includes("obsidian://science-fragment?") &&
            parse(l).some((g) => g.pages.some((x) => !x)),
        ).length;
      new Notice(
        [
          "Работ в тексте · " + keys.size,
          "Без печатной страницы · " + noPage,
          lost.length ? "Не найдены · " + lost.join(", ") : "Все ключи найдены",
          aliases.length ? "Прежние ключи · " + aliases.join(", ") : "",
        ]
          .filter(Boolean)
          .join("\n"),
        9000,
      );
    };
    this.addCommand({
      id: "check",
      name: "Проверить источники перед отправкой",
      callback: this.actions.check,
    });
    for (const [id, title] of [
      ["delivery", "Передача"],
      ["local", "Локальные файлы"],
      ["editing", "Живые ссылки Zotero"],
    ] as const) {
      this.addCommand({
        id: "word-" + id,
        name: "Word · " + title,
        callback: () => void this.exportWord(id).catch((e) => this.warn(e)),
      });
    }
    this.registerEditorSuggest(new Suggest(this));
    this.registerEditorExtension(live(this));
    this.registerEvent(
      w.on("active-leaf-change", (leaf) => {
        if (leaf?.view instanceof MarkdownView) this.last = leaf.view;
        this.schedule();
      }),
    );
    this.registerEvent(w.on("editor-change", () => this.schedule()));
    const changed = new WeakMap<TFile, string>();
    this.registerEvent(
      this.app.metadataCache.on("changed", (file, _data, cache) => {
        const key = String(cache.frontmatter?.csl || "");
        if (
          (changed.get(file) ?? "") !== key ||
          (!changed.has(file) &&
            w
              .getLeavesOfType("markdown")
              .some((l) => (l.view as MarkdownView).file === file))
        ) {
          changed.set(file, key);
          this.update();
        }
      }),
    );
    this.registerEvent(
      vault.on("modify", (f) => {
        if (
          f instanceof TFile &&
          f.extension === "csl" &&
          this.styles.cache.has(f.path)
        )
          void this.resources()
            .then(() => this.update())
            .catch((e) => this.warn(e));
      }),
    );
    this.registerEvent(
      w.on("editor-paste", (evt, editor, info) => {
        const c = this.clipboard;
        if (
          !c ||
          Date.now() - c.time > 180000 ||
          !evt.clipboardData ||
          evt.defaultPrevented
        )
          return;
        if (
          evt.clipboardData.getData("application/x-zotero-science") !== c.token
        )
          return;
        const dest = w
          .getLeavesOfType("markdown")
          .find((l) => (l.view as MarkdownView).editor === editor)
          ?.view as MarkdownView;
        if (!dest) return;
        evt.preventDefault();
        this.insert(dest, c.clip.item, c.clip);
      }),
    );
    const follow = (params: any) => {
      const item = this.catalog?.items.find((i) => i.key === params.item);
      if (item && params.attachment) void this.open(item, params);
      else new Notice("Источник не найден в каталоге Zotero");
    };
    this.registerObsidianProtocolHandler("science-fragment", follow);
    if (!(this.app as any).plugins?.enabledPlugins?.has("zotlit"))
      this.registerObsidianProtocolHandler("zotlit-fragment", follow);
    this.registerDomEvent(
      w.containerEl,
      "click",
      (e) => {
        const el = (e.target as Element).closest("a[href],a[data-href]");
        let href = el?.getAttribute("href") || el?.getAttribute("data-href");
        if (
          !href &&
          (e.target as Element).closest(
            ".cm-underline,.cm-link,.cm-url,.external-link",
          )
        ) {
          const editor = this.note()?.editor as any;
          const pos = editor?.posAtMouse?.(e);
          href = pos && editor.getClickableTokenAt(pos)?.text;
        }
        if (!href || !/^obsidian:\/\/(?:science|zotlit)-fragment\?/.test(href))
          return;
        const p = Object.fromEntries(new URL(href).searchParams);
        if (
          p.vault &&
          p.vault !== vault.getName() &&
          href.startsWith("obsidian://science-")
        )
          return;
        if (!this.catalog?.items.some((i) => i.key === p.item)) return;
        e.preventDefault();
        e.stopPropagation();
        follow(p);
      },
      true,
    );
    this.registerMarkdownPostProcessor(async (el, ctx) => {
      const file = vault.getAbstractFileByPath(ctx.sourcePath);
      if (!(file instanceof TFile) || !this.catalog) return;
      const { labels, bibliography } = this.format(
        await vault.cachedRead(file),
        file,
      );
      for (const p of el.querySelectorAll("p"))
        if (/^:::\s*\{#refs\}\s*:::$/.test(p.textContent?.trim() || "")) {
          const div = document.createElement("div");
          for (const [key, value] of bibliography) {
            const line = div.createEl("p", { text: value });
            line.id = "zs-" + key;
            this.citationLink(line, [key]);
          }
          p.replaceWith(div);
        }
      const walker = document.createTreeWalker(el, 4);
      const nodes: Text[] = [];
      while (walker.nextNode())
        if (
          !walker.currentNode.parentElement?.closest(
            "code,pre,a,.math,.zs-source-link",
          ) &&
          walker.currentNode.textContent?.includes("[@")
        )
          nodes.push(walker.currentNode as Text);
      for (const node of nodes)
        for (const c of parse(node.data).reverse()) {
          const label = labels.get(c.raw);
          if (!label) continue;
          const hit = node.splitText(c.from);
          hit.splitText(c.to - c.from);
          const a = el.ownerDocument.createElement("a");
          a.textContent = label;
          this.citationLink(a, c.keys);
          hit.replaceWith(a);
        }
    });
    w.onLayoutReady(() => {
      if (!this.closed) void this.refresh(true);
    });
    this.registerInterval(window.setInterval(() => void this.refresh(), 60000));
  }
  schedule() {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      for (const l of this.app.workspace.getLeavesOfType(PANEL))
        if (l.view instanceof Sources) l.view.draw();
    }, 250);
  }
  update() {
    this.memo = undefined;
    this.schedule();
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view as MarkdownView;
      (view.editor as any)?.cm?.dispatch({});
      if (view.getMode() === "preview") view.previewMode?.rerender(true);
    }
  }
  startZotero(profile: string) {
    if (process.platform !== "win32" || !this.settings.start) return;
    const exe = [
      process.env.ZOTERO_EXE,
      join(process.env.ProgramFiles || "C:/Program Files", "Zotero/Zotero.exe"),
      "C:/PC/Zotero/Zotero.exe",
      join(process.env.LOCALAPPDATA || "", "Programs/Zotero/zotero.exe"),
    ].find((p) => p && /^[a-z]:[\\/]/i.test(p) && existsSync(p));
    if (!exe) return;
    execFile(
      join(process.env.SystemRoot || "C:/Windows", "System32/tasklist.exe"),
      ["/FI", "IMAGENAME eq zotero.exe", "/NH"],
      { windowsHide: true },
      (error, list) => {
        if (error || this.closed || /zotero\.exe/i.test(list)) return;
        const child = spawn(
          join(
            process.env.SystemRoot || "C:/Windows",
            "System32/WindowsPowerShell/v1.0/powershell.exe",
          ),
          [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Start-Process -FilePath $env:ZS_EXE -ArgumentList @('-profile',('\"'+$env:ZS_PROFILE+'\"')) -WindowStyle Minimized",
          ],
          {
            windowsHide: true,
            env: { ...process.env, ZS_EXE: exe, ZS_PROFILE: profile },
            stdio: "ignore",
          },
        );
        child.on("error", (e) => this.warn(e));
      },
    );
  }
  async refresh(force = false) {
    if (this.scanning || this.closed) return;
    this.scanning = true;
    let src = "";
    try {
      const legacy =
        resolve(this.dir, "../../..") + "-setup/zotlit-catalog/catalog.json";
      const old = existsSync(legacy)
        ? JSON.parse(await fs.readFile(legacy, "utf8"))
        : null;
      const data = await scan(
        async (db, sql) => {
          if (this.closed) throw Error("Остановлено");
          if (!this.worker) {
            src = URL.createObjectURL(
              new Blob(
                [await fs.readFile(join(this.dir, "indexer.cjs"), "utf8")],
                { type: "text/javascript" },
              ),
            );
            this.worker = new Worker(src);
            this.worker.postMessage({
              wasm: await fs.readFile(join(this.dir, "sql-wasm.wasm")),
            });
          }
          const w = this.worker;
          return new Promise<any[][][]>((ok, fail) => {
            w.onmessage = (e) =>
              e.data.error ? fail(Error(e.data.error)) : ok(e.data.rows);
            w.onerror = (e) => fail(Error(e.message));
            w.postMessage({ db, sql });
          });
        },
        force || this.catalog?.errors.length ? "" : this.catalog?.stamp,
        old?.primary || this.settings.primary,
      );
      if (!data || this.closed) return;
      if (data.errors.length && this.catalog) {
        new Notice("Одна из библиотек занята. Сохранён предыдущий каталог.");
        return;
      }
      const first = !this.catalog;
      if (old?.keys)
        for (const a of data.items)
          if (old.keys[a.key])
            this.settings.history[a.identity] = [
              ...new Set([
                old.keys[a.key],
                ...(this.settings.history[a.identity] || []),
              ]),
            ];
      this.settings.history = preserveKeys(data.items, this.settings.history);
      this.items = bind(data.items);
      this.catalog = data;
      if (data.primary) this.settings.primary = data.primary;
      this.statusEl.setText(
        "Zotero · " +
          Object.keys(data.folders).length +
          " библ. · " +
          data.items.length +
          (data.errors.length ? " ⚠" : ""),
      );
      if (data.errors.length) this.warn(data.errors.join("\n"));
      await this.persist();
      this.update();
      if (first) {
        this.startZotero(data.profile);
        for (const l of this.app.workspace.getLeavesOfType(READER))
          if (l.view instanceof Reader && l.view.state.item)
            void l.view.show(l.view.state);
      }
    } catch (e) {
      if (!this.closed) {
        this.statusEl.setText("Zotero · Повторить");
        if (force) this.warn(e);
      }
    } finally {
      this.worker?.terminate();
      this.worker = undefined;
      this.scanning = false;
      if (src) URL.revokeObjectURL(src);
    }
  }
  citationLink(el: HTMLElement, keys: string[]) {
    el.addClass("zs-source-link");
    el.tabIndex = 0;
    el.setAttribute("role", "link");
    el.title =
      keys.length > 1
        ? "Выбрать источник"
        : this.items.get(keys[0])?.csl.title || "Открыть источник";
    const activate = () => {
      const items = keys
        .map((k) => this.items.get(k))
        .filter((i): i is Item => !!i);
      if (!items.length) {
        new Notice("Источник не найден в каталоге");
        return;
      }
      if (items.length === 1) return this.openSource(items[0]);
      const menu = new Menu();
      for (const item of items)
        menu.addItem((entry) =>
          entry.setTitle(cslTitle(item)).onClick(() => this.openSource(item)),
        );
      const rect = el.getBoundingClientRect();
      menu.showAtPosition({ x: rect.left, y: rect.bottom });
    };
    el.onmousedown = (e) => {
      if (e.button === 0) e.preventDefault();
    };
    el.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      activate();
    };
    el.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        activate();
      }
    };
  }
  openSource(item: Item) {
    const file =
      item.files.find((f) => f.kind === "pdf") ||
      item.files.find((f) => f.lang === "RU") ||
      item.files[0];
    if (file) {
      void this.open(item, { attachment: file.key }).catch((e) => this.warn(e));
      return;
    }
    const modal = new Modal(this.app);
    modal.setTitle(cslTitle(item));
    modal.contentEl.createEl("p", { text: item.library + " · " + item.cite });
    modal.contentEl.createEl("p", {
      text: "В этой библиотеке нет локального PDF или HTML. Проверьте загрузку вложений в Zotero.",
    });
    const doi = item.csl.DOI;
    if (typeof doi === "string" && /^10\.\d{4,9}\/\S+$/i.test(doi))
      modal.contentEl.createEl("a", {
        text: "Открыть DOI",
        href: "https://doi.org/" + doi,
        attr: { target: "_blank", rel: "noreferrer" },
      });
    modal.open();
  }
  async open(item: Item, mark: Mark) {
    const w = this.app.workspace;
    const leaf = w.getLeavesOfType(READER)[0] || w.getLeaf("split", "vertical");
    await leaf.setViewState({
      type: READER,
      active: true,
      state: { ...mark, item: item.key },
    });
    await w.revealLeaf(leaf);
  }
  insert(view: MarkdownView, item: Item, clip?: Clip, pos?: number) {
    if (view.getMode() !== "source" || !view.file) {
      new Notice("Откройте заметку для редактирования");
      return;
    }
    const editor = view.editor,
      text = editor.getValue(),
      file = view.file;
    const from = pos ?? editor.posToOffset(editor.getCursor("from")),
      to = pos ?? editor.posToOffset(editor.getCursor("to"));
    const suffix = refsSuffix(text);
    const vault = this.app.vault.getName(),
      url = (mark: Mark) => link(vault, item.key, mark);
    const pdf = clip?.file.kind === "pdf";
    const start =
      clip && from && !text.slice(0, from).endsWith("\n\n") ? "\n\n" : "";
    const body = clip
      ? pdf
        ? linkNumbers(clip.plain, vault, item.key, new Map())
        : clip.body
      : "";
    const make = (quote: string, page?: string, extra = "") => {
      const tail = clip
        ? " · [" +
          (pdf
            ? "PDF · лист " + clip.mark.page
            : clip.file.lang === "RU" && item.files.some((f) => f.lang === "EN")
              ? "HTML · перевод"
              : "HTML") +
          "](" +
          url(clip.mark) +
          ")"
        : "";
      return (
        start +
        (clip ? mdQuote(quote) + "\n\n" : "") +
        cite(item.cite, page) +
        tail +
        extra
      );
    };
    const initial = make(body);
    const after =
      clip && to < text.length && !text.slice(to).startsWith("\n\n")
        ? "\n\n"
        : "";
    const changes = [{ from, to, insert: initial + after }];
    if (suffix)
      changes.push({ from: text.length, to: text.length, insert: suffix });
    const cm = (editor as any).cm;
    cm.dispatch({
      changes,
      selection: { anchor: from + initial.length },
      scrollIntoView: true,
    });
    editor.focus();
    if (!clip) return;
    const enrich = async () => {
      let value: string;
      if (pdf) {
        const ix = await this.cache.get(clip.file);
        const page = ix.pages[clip.mark.page! - 1];
        const refs = pdfRefs(ix);
        const format = (s: string) => linkNumbers(s, vault, item.key, refs);
        let q = format(clip.plain);
        if (clip.plain.length > 70) {
          const candidates = new Set<string>();
          for (const f of item.files.filter((f) => f.kind === "html")) {
            const restored = restoreMath(
              clip.plain,
              await fs.readFile(f.path, "utf8"),
              format,
            );
            if (restored) candidates.add(restored);
          }
          if (candidates.size === 1) q = [...candidates][0];
        }
        value = make(q, printed(page, item.csl.page || "", ix.pages));
      } else {
        const node = clip.range.commonAncestorContainer;
        const parent =
          node.nodeType === 1 ? (node as Element) : node.parentElement;
        const context =
          (clip.file.lang === "RU" || /[а-яё]{3}/i.test(clip.plain)) && parent
            ? translationContext(parent)
            : undefined;
        const indices = await this.cache.all(item.files);
        if (!indices.length) return;
        let hit = findPage(clip.plain, indices, item.csl.page);
        let blockMatch = false;
        if (!hit && context) {
          const originals = item.files.filter(
            (f) =>
              f.lang !== "RU" && f.kind === "html" && f.key !== clip.file.key,
          );
          const matches = new Map<string, Hit>();
          for (const original of originals) {
            const orig = align(
              context,
              await fs.readFile(original.path, "utf8"),
            );
            if (!orig || !/[a-z]{3}/i.test(orig) || /[а-яё]{3}/i.test(orig))
              continue;
            const translated = findParagraph(orig, indices, item.csl.page);
            if (translated) matches.set(JSON.stringify(translated), translated);
          }
          if (matches.size === 1) {
            hit = [...matches.values()][0];
            blockMatch = true;
          }
        }
        if (!hit) {
          new Notice("Цитата сохранена. Однозначного совпадения в PDF нет.");
          return;
        }
        const ix = indices.find((x) => x.attachment === hit!.attachment)!;
        const end =
          hit.end === hit.page
            ? hit.stop
            : (hit.firstStop ?? ix.pages[hit.page - 1].display.length);
        const mark = {
          attachment: hit.attachment,
          page: hit.page,
          selection: hit.start + "," + end,
        };
        let extra =
          " · [PDF · " +
          (blockMatch ? "абзац · " : "") +
          "лист " +
          hit.page +
          "](" +
          url(mark) +
          ")";
        if (hit.end !== hit.page)
          extra +=
            " [лист " +
            hit.end +
            "](" +
            url({
              attachment: hit.attachment,
              page: hit.end,
              selection: (hit.endStart ?? 0) + "," + hit.stop,
            }) +
            ")";
        value = make(body, hit.locator, extra);
      }
      if (
        this.closed ||
        view.file !== file ||
        value === initial ||
        !view.containerEl.isConnected
      )
        return;
      const change = completeCitation(initial, editor.getValue(), value, from);
      if (change) cm.dispatch({ changes: change });
    };
    void enrich().catch((e) => this.warn(e));
  }
  async exportWord(profile: Profile) {
    if (this.exporting) throw Error("Экспорт уже выполняется");
    const view = this.note();
    if (!view?.file) throw Error("Откройте заметку");
    const file = view.file,
      v = this.app.vault;
    let text = view.editor.getValue();
    if (parse(text).length) text += refsSuffix(text);
    const input = wordInput(text, this.items, profile);
    const meta = this.app.metadataCache.getFileCache(file)?.frontmatter || {};
    const styleFile = meta.csl;
    const parts = async (key: string, fallback: string) => {
      const sources = Object.hasOwn(meta, key) ? meta[key] : fallback;
      return Promise.all(
        [sources]
          .flat()
          .filter(Boolean)
          .map(async (raw) => {
            const name = String(raw).replace(/^\[\[|\]\]$/g, "");
            const f = this.app.metadataCache.getFirstLinkpathDest(
              name,
              file.path,
            );
            if (!f || f.extension.toLowerCase() !== "docx")
              throw Error("Не найден DOCX в хранилище · " + name);
            return {
              name: f.basename,
              bytes: new Uint8Array(await v.readBinary(f)),
            };
          }),
      );
    };
    const before = await parts("docx-before", this.settings.before);
    const after = await parts("docx-after", this.settings.after);
    let template = this.template;
    if (typeof meta["reference-doc"] === "string") {
      const doc = await parts("reference-doc", "");
      if (doc.length) template = Buffer.from(doc[0].bytes);
    }
    const style = await this.styles.load(
      typeof styleFile === "string" && styleFile
        ? styleFile
        : this.settings.csl,
    );
    const images: Record<string, Blob> = {};
    for (const match of Array.from(
      input.text.matchAll(
        /!\[\[([^\]|]+)(?:\|[^\]]+)?\]\]|!\[[^\]]*\]\(([^)]+)\)/g,
      ),
    )) {
      const image = this.app.metadataCache.getFirstLinkpathDest(
        match[1] || match[2],
        file.path,
      );
      if (
        !image ||
        !["png", "jpeg", "jpg", "gif", "webp"].includes(
          image.extension.toLowerCase(),
        )
      )
        continue;
      const alias =
        "image" + Object.keys(images).length + "." + image.extension;
      images[alias] = new Blob([await v.readBinary(image)]);
      input.text = input.text.replace(match[0], "![](" + alias + ")");
    }
    const notice = new Notice("Подготовка Word…", 0);
    let src = "";
    try {
      src = URL.createObjectURL(
        new Blob([await fs.readFile(join(this.dir, "word.js"), "utf8")], {
          type: "text/javascript",
        }),
      );
      const worker = (this.exporting = new Worker(src));
      const wasm = await fs.readFile(join(this.dir, "pandoc.wasm"));
      const lua = await fs.readFile(join(this.dir, "live.lua"), "utf8");
      const doc: any = await new Promise((ok, fail) => {
        worker.onmessage = (e) =>
          e.data.error ? fail(Error(e.data.error)) : ok(e.data);
        worker.onerror = (e) => fail(Error(e.message));
        worker.postMessage({ ...input, wasm, style, template, lua, images });
      });
      let bytes = new Uint8Array(doc.bytes);
      if (before.length || after.length)
        bytes = new Uint8Array(
          await joinDocx(bytes, { before, after, styles: "own" }),
        );
      if (profile !== "local") {
        const parts = await readZip(bytes);
        for (const [name, value] of parts)
          if (
            /\.(?:rels|xml)$/i.test(name) &&
            /file:\/\/|(?:Target|href)="(?:[a-z]:[\\/]|\\\\)/i.test(
              new TextDecoder().decode(value),
            )
          )
            throw Error(
              "В документе есть ссылка на файл с компьютера. Проверьте вложения.",
            );
      }
      const folder = "Science Exports";
      if (!(await v.adapter.exists(folder))) await v.createFolder(folder);
      const name =
        folder +
        "/" +
        file.basename +
        "." +
        profile +
        "." +
        Date.now() +
        ".docx";
      await v.createBinary(name, bytes.buffer);
      new Notice(
        "Сохранено · " +
          name +
          (doc.warnings.length
            ? "\n" + doc.warnings.slice(0, 2).join("\n")
            : "") +
          (input.live ? "\nВ Word выполните Zotero → Refresh" : "") +
          (input.live &&
          style.includes("/styles/gost-r-7-0-5-2008-numeric-alphabetical<") &&
          !this.styles.local.has(
            "zotero:gost-r-7-0-5-2008-numeric-alphabetical",
          )
            ? "\nГОСТ не найден в Zotero. При обновлении может потребоваться установка стиля."
            : ""),
        9000,
      );
    } finally {
      this.exporting?.terminate();
      this.exporting = undefined;
      notice.hide();
      if (src) URL.revokeObjectURL(src);
    }
  }
  onunload() {
    this.closed = true;
    this.cache.closed = true;
    this.cache.cache.clear();
    this.exporting?.terminate();
    void this.worker?.terminate();
    window.clearTimeout(this.timer);
    for (const type of [PANEL, READER])
      this.app.workspace.detachLeavesOfType(type);
  }
}
