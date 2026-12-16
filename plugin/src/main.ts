import {
  journalFor,
  objects,
  objectText,
  orderedCitations,
  type Journal,
} from "./manuscript";
import { checkNote, previewWord, insertObject } from "./review";
import { CitationEditor, atCursor, reviewKeys } from "./edit-citation";
import { cslTitle, workInfo, details } from "./work";
import { LibraryView, LIBRARY } from "./sidebar";
import { initDesktop } from "./desktop";
import { asset } from "./assets";
import { t, setLanguage, language } from "./i18n";
import {
  Plugin,
  getLanguage,
  Menu,
  Modal,
  MarkdownView,
  Notice,
  FileSystemAdapter,
  TFile,
  normalizePath,
} from "obsidian";
import { compactDocx } from "./compact";
declare const ZOTWRITE_PANDOC: boolean;
import { readHtml, scan, type CatalogRows } from "./catalog";

import {
  bind,
  citedMark,
  fragmentMark,
  parse,
  renderCitations,
  refsSuffix,
  preserveKeys,
} from "./citations";
import {
  link,
  mdQuote,
  cite,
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
import { readMap, resolveMap } from "./source-map";
import { articleCard, desk, highlights, syncPortable } from "./desk";
import { type Search } from "./research";
import { type Highlight } from "./model";
import { IndexCache, inspectPdf } from "./pdf";
import { wordInput, type Profile } from "./word";
import { joinDocx } from "./join";
import { readZip } from "./vendor/system/zip";

export default class ZotWrite extends Plugin {
  settings = {
    toolbar: true,
    marks: [] as Highlight[],
    searches: [] as Search[],
    portableLibraries: [] as string[],
    noteTemplate: "",
    journal: "",
    journals: [] as Journal[],
    openOnStart: false,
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
  private copied?: { clip: Clip; token: string };
  private expiry = 0;
  rememberCopy(clip: Clip, token: string) {
    window.clearTimeout(this.expiry);
    this.copied = { clip, token };
    this.expiry = window.setTimeout(() => {
      this.copied = undefined;
    }, 180000);
  }
  last?: MarkdownView;
  worker?: Worker;
  scanning = false;
  exporting?: Worker;
  exportBusy = false;
  closed = false;
  style = "";
  styles!: Styles;
  actions!: Actions;
  draggedWork?: Item;
  custom = new Map<string, string>();
  refreshing = new Set<string>();
  locale = "";
  english = "";
  template!: Buffer;
  timer = 0;
  memo?: { key: string; value: ReturnType<typeof renderCitations> };
  warn(error: unknown) {
    new Notice(String(error), 7000);
    console.warn("ZotWrite", error);
  }
  persist() {
    return this.saveData(this.settings);
  }
  note() {
    const active = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (active) return active;
    if (this.last?.containerEl.isConnected) return this.last;
    return this.markdownViews()[0];
  }
  markdownViews() {
    // Background tabs can still be deferred when the catalog finishes loading.
    return this.app.workspace
      .getLeavesOfType("markdown")
      .map((leaf) => leaf.view)
      .filter((view): view is MarkdownView => view instanceof MarkdownView);
  }
  async resources() {
    const read = async (name: string) => {
      const file =
        name && this.app.vault.getAbstractFileByPath(normalizePath(name));
      if (file instanceof TFile && file.extension.toLowerCase() === "docx")
        return Buffer.from(await this.app.vault.readBinary(file));
      if (name) new Notice(t("missingFile") + name + t("defaultUsed"));
      return asset("reference.docx");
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
    this.template = await read(this.settings.template);
    this.english = asset("en.xml").toString("utf8");
    this.locale = asset("ru.xml").toString("utf8");
    this.memo = undefined;
  }
  journal(file?: TFile | null) {
    return journalFor(
      this.settings,
      file ? this.app.metadataCache.getFileCache(file)?.frontmatter || {} : {},
    );
  }
  styleKey(file?: TFile | null) {
    return this.journal(file).csl;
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
    const found = orderedCitations(text),
      lang = this.journal(file).lang,
      key = JSON.stringify([name, lang, ...found.map((c) => c.raw)]);
    if (this.memo?.key === key) return this.memo.value;
    let value = {
      labels: new Map<string, string>(),
      bibliography: new Map<string, string>(),
    };
    try {
      if (style)
        value = renderCitations(
          found,
          this.items,
          style,
          lang === "en-US" ? this.english : this.locale,
          lang,
        );
    } catch (e) {
      this.warn(t("cslError") + String(e));
    }
    this.memo = { key, value };
    return value;
  }
  restoreSettings(data: unknown) {
    if (!data || typeof data !== "object" || Array.isArray(data)) return;
    for (const key of Object.keys(
      this.settings,
    ) as (keyof typeof this.settings)[]) {
      const value: unknown = Object.getOwnPropertyDescriptor(data, key)?.value;
      const current = this.settings[key];
      if (
        value !== null &&
        typeof value === typeof current &&
        Array.isArray(value) === Array.isArray(current)
      )
        Object.assign(this.settings, { [key]: value });
    }
  }
  async onload() {
    setLanguage(getLanguage());
    const { workspace: w, vault } = this.app;
    if (!(vault.adapter instanceof FileSystemAdapter))
      throw Error(t("localVault"));
    await initDesktop();
    this.restoreSettings(await this.loadData());
    this.styles = new Styles(this.app);
    await this.styles.discover();
    await this.resources();
    this.statusEl = this.addStatusBarItem();
    this.statusEl.setText(t("reading"));
    this.statusEl.addClass("mod-clickable");
    this.registerView(LIBRARY, (leaf) => new LibraryView(leaf, this));
    const search = () => {
      void w
        .ensureSideLeaf(LIBRARY, "right", { active: true, reveal: true })
        .then((leaf) => {
          if (leaf.view instanceof LibraryView) leaf.view.focusSearch();
        })
        .catch((e) => this.warn(e));
    };
    this.addCommand({
      id: "research",
      name: t("desk"),
      callback: () =>
        this.desk({
          name: "",
          q: "",
          tag: "",
          year: "",
          journal: "",
          library: "",
          path: "",
          direct: false,
        }),
    });
    this.addCommand({
      id: "highlights",
      name: t("allMarks11"),
      callback: () => highlights(this),
    });
    this.addCommand({
      id: "offline-library",
      name: t("snapshot11"),
      callback: () => syncPortable(this),
    });
    const quickFind = () => {
      if (this.catalog) new Picker(this).open();
      else {
        new Notice(t("reloading"));
        void this.refresh(true);
      }
    };
    this.statusEl.onclick = search;
    this.addRibbonIcon("library", t("findInZotero"), search);
    this.actions = new Actions(this, search);
    this.actions.install();
    this.registerView(READER, (l) => new Reader(l, this));
    this.registerView(PANEL, (l) => new Sources(l, this));
    this.addSettingTab(new Options(this.app, this));
    this.addCommand({
      id: "search",
      name: t("find"),
      callback: search,
    });
    this.addCommand({
      id: "quick-find",
      name: t("quickFind"),
      callback: quickFind,
    });
    this.addCommand({
      id: "edit-citation",
      name: t("composeCitation"),
      editorCallback: (_, view) => {
        if (view instanceof MarkdownView) this.compose(view);
      },
    });
    this.addCommand({
      id: "review-keys",
      name: t("fixKeys"),
      editorCallback: (_, view) => {
        if (view instanceof MarkdownView) reviewKeys(this, view);
      },
    });
    this.registerEvent(
      w.on("editor-menu", (menu, _, view) => {
        if (!(view instanceof MarkdownView)) return;
        const cite = atCursor(view);
        menu.addItem((i) =>
          i
            .setTitle(cite ? t("editCitation") : t("composeCitation"))
            .setIcon("quote")
            .onClick(() => this.compose(view, cite?.from)),
        );
      }),
    );
    this.registerEvent(
      w.on("editor-drop", (event, editor, info) => {
        const item = this.draggedWork;
        if (
          !item ||
          event.defaultPrevented ||
          !(info instanceof MarkdownView) ||
          event.dataTransfer?.getData("application/x-zotwrite-item") !==
            item.identity
        )
          return;
        const pos = editor.cm.posAtCoords({
          x: event.clientX,
          y: event.clientY,
        });
        event.preventDefault();
        this.draggedWork = undefined;
        if (
          pos == null ||
          this.items.get(item.cite)?.identity !== item.identity
        )
          return void new Notice(t("drop"));
        this.insert(info, item, undefined, pos);
      }),
    );
    this.actions.sources = async () => {
      const pane = w.getLeavesOfType(PANEL)[0] || w.getRightLeaf(false);
      if (pane) {
        await pane.setViewState({ type: PANEL, active: true });
        await w.revealLeaf(pane);
      }
    };
    this.addCommand({
      id: "sources",
      name: t("noteSources"),
      callback: this.actions.sources,
    });
    this.addCommand({
      id: "preferences",
      name: t("settingsCommand"),
      callback: () => new Preferences(this).open(),
    });
    this.addCommand({
      id: "refresh",
      name: t("refreshCommand"),
      callback: () => void this.refresh(true),
    });
    this.actions.check = () => {
      const note = this.note();
      if (!note?.file) return void new Notice(t("openNote"));
      checkNote(this, note);
    };
    this.addCommand({
      id: "object-reference",
      name: t("numberLabel"),
      editorCallback: (_, view) => {
        if (view instanceof MarkdownView) insertObject(this, view);
      },
    });
    this.addCommand({
      id: "check",
      name: t("checkCommand"),
      callback: this.actions.check,
    });
    for (const [id, title] of [
      ["delivery", t("delivery")],
      ["local", t("local")],
      ["editing", t("editing")],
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
        const key = JSON.stringify([
          cache.frontmatter?.csl,
          cache.frontmatter?.lang,
          cache.frontmatter?.["zotwrite-journal"],
        ]);
        if (
          (changed.get(file) ?? "") !== key ||
          (!changed.has(file) &&
            this.markdownViews().some((view) => view.file === file))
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
      w.on("editor-paste", (evt, editor) => {
        const c = this.copied;
        if (!c || !evt.clipboardData || evt.defaultPrevented) return;
        if (evt.clipboardData.getData("application/x-zotwrite") !== c.token)
          return;
        const dest = this.markdownViews().find(
          (view) => view.editor === editor,
        );
        if (!dest) return;
        evt.preventDefault();
        this.insert(dest, c.clip.item, c.clip);
      }),
    );
    const follow = (params: Record<string, string>) => {
      const item = this.catalog?.items.find((i) => i.key === params.item);
      if (item && params.attachment)
        void this.open(
          item,
          { ...params, attachment: params.attachment },
          true,
        ).catch((e) => this.warn(e));
      else new Notice(t("missingSource"));
    };
    this.registerObsidianProtocolHandler("zotwrite-fragment", follow);
    this.registerObsidianProtocolHandler("science-fragment", follow);
    if (
      !(
        this.app as typeof this.app & {
          plugins?: { enabledPlugins: Set<string> };
        }
      ).plugins?.enabledPlugins?.has("zotlit")
    )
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
          const editor = this.note()?.editor;
          const pos = editor?.posAtMouse?.(e);
          href = pos && editor?.getClickableTokenAt?.(pos)?.text;
        }
        if (
          !href ||
          !/^obsidian:\/\/(?:zotwrite|science|zotlit)-fragment\?/.test(href)
        )
          return;
        const p = Object.fromEntries(new URL(href).searchParams);
        if (
          p.vault &&
          p.vault !== vault.getName() &&
          !href.startsWith("obsidian://zotlit-")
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
      const markdown = await vault.cachedRead(file);
      const { labels, bibliography } = this.format(markdown, file);
      const objectLabels = new Map(
        objects(markdown).marks.map((m) => [
          m.raw,
          objectText(m, this.journal(file).lang === "en-US"),
        ]),
      );
      for (const p of el.querySelectorAll("p"))
        if (/^:::\s*\{#refs\}\s*:::$/.test(p.textContent?.trim() || "")) {
          const div = el.ownerDocument.adoptNode(createDiv());
          for (const [key, value] of bibliography) {
            const line = div.createEl("p", { text: value });
            line.id = "zs-" + key;
            this.citationLink(line, [key], undefined, () => ({
              text: markdown,
            }));
          }
          p.replaceWith(div);
        }
      const walker = el.ownerDocument.createTreeWalker(el, 4);
      const nodes: Text[] = [];
      while (walker.nextNode())
        if (
          !walker.currentNode.parentElement?.closest(
            "code,pre,a,.math,.zs-source-link",
          ) &&
          /[@{]/.test(walker.currentNode.textContent || "")
        )
          nodes.push(walker.currentNode as Text);
      for (const node of nodes)
        for (const c of [...parse(node.data), ...objects(node.data).marks].sort(
          (a, b) => b.from - a.from,
        )) {
          const label =
            "keys" in c ? labels.get(c.raw) : objectLabels.get(c.raw);
          if (!label) continue;
          const hit = node.splitText(c.from);
          hit.splitText(c.to - c.from);
          if (!("keys" in c)) {
            hit.data = label;
            continue;
          }
          const a = el.ownerDocument.adoptNode(createEl("a", { text: label }));
          this.citationLink(a, c.keys, undefined, () => {
            const next = a.nextSibling;
            const adjacent =
              next?.nodeType === 3 && /^[\s·]*$/.test(next.textContent || "")
                ? next.nextSibling
                : next;
            const href =
              adjacent?.nodeType === 1
                ? (adjacent as Element).getAttribute("href")
                : null;
            return { text: markdown, href: href || undefined };
          });
          hit.replaceWith(a);
        }
    });
    w.onLayoutReady(() => {
      if (!this.closed) void this.refresh(true);
    });
    this.registerInterval(window.setInterval(() => void this.refresh(), 60000));
  }
  articleCard(item: Item) {
    articleCard(this, item);
  }
  desk(s: Search) {
    desk(this, s);
  }
  researchViews = new Set<() => void>();
  refreshMarks() {
    for (const l of this.app.workspace.getLeavesOfType(READER))
      if (l.view instanceof Reader) l.view.paintMarks?.();
  }
  refreshLibrary() {
    for (const leaf of this.app.workspace.getLeavesOfType(LIBRARY))
      if (leaf.view instanceof LibraryView) leaf.view.refresh();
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
    for (const view of this.markdownViews()) {
      view.editor?.cm?.dispatch({});
      if (view.getMode() === "preview") view.previewMode?.rerender(true);
    }
  }
  async refresh(force = false) {
    if (this.scanning || this.closed) return;
    this.scanning = true;
    let src = "";
    try {
      const data = await scan(
        async (db, sql) => {
          if (this.closed) throw Error(t("stopped"));
          if (!this.worker) {
            src = URL.createObjectURL(
              new Blob([asset("indexer.cjs").toString("utf8")], {
                type: "text/javascript",
              }),
            );
            this.worker = new Worker(src);
            this.worker.postMessage({
              wasm: new Uint8Array(asset("sql-wasm.wasm")).buffer,
            });
          }
          const w = this.worker;
          return new Promise<CatalogRows>((ok, fail) => {
            w.onmessage = (
              e: MessageEvent<{ error: string } | { rows: CatalogRows }>,
            ) =>
              "error" in e.data ? fail(Error(e.data.error)) : ok(e.data.rows);
            w.onerror = (e) => fail(Error(e.message));
            w.postMessage({ db, sql });
          });
        },
        force || this.catalog?.errors.length ? "" : this.catalog?.stamp,
        this.settings.primary,
      );
      if (!data || this.closed) return;
      if (data.errors.length && this.catalog) {
        new Notice(t("stale"));
        return;
      }
      const first = !this.catalog;
      this.settings.history = preserveKeys(data.items, this.settings.history);
      this.items = bind(data.items);
      this.catalog = data;
      for (const refresh of this.researchViews) refresh();
      this.refreshMarks();
      this.refreshLibrary();
      if (data.primary) this.settings.primary = data.primary;
      this.statusEl.setText(
        "Zotero · " +
          Object.keys(data.folders).length +
          t("libraries") +
          data.items.length +
          (data.errors.length ? " ⚠" : ""),
      );
      if (data.errors.length) this.warn(data.errors.join("\n"));
      await this.persist();
      this.update();
      if (first) {
        if (this.settings.openOnStart) window.open("zotero://select");
        for (const l of this.app.workspace.getLeavesOfType(READER))
          if (l.view instanceof Reader && l.view.state.item)
            void l.view.show(l.view.state);
      }
    } catch (e) {
      if (!this.closed) {
        this.statusEl.setText(t("retry"));
        if (!this.catalog) this.refreshLibrary();
        if (force) this.warn(e);
      }
    } finally {
      this.worker?.terminate();
      this.worker = undefined;
      this.scanning = false;
      if (src) URL.revokeObjectURL(src);
    }
  }
  compose(view: MarkdownView, position?: number, raw?: string) {
    if (view.getMode() !== "source" || !view.file)
      return void new Notice(t("editNote"));
    const cite =
      position === undefined
        ? atCursor(view)
        : parse(view.editor.getValue()).find(
            (c) => c.from === position && (!raw || c.raw === raw),
          );
    if (position !== undefined && !cite)
      return void new Notice(t("changedNote"));
    new CitationEditor(this, view, cite).open();
  }
  citationLink(
    el: HTMLElement,
    keys: string[],
    edit?: () => void,
    context?: () => { text: string; position?: number; href?: string },
  ) {
    const open = (item: Item) => {
      const source = context?.();
      this.openCited(
        item,
        source?.text ?? this.note()?.editor.getValue() ?? "",
        source?.position,
        source?.href,
      );
    };
    el.addClass("zs-source-link");
    el.tabIndex = 0;
    el.setAttribute("role", "link");
    el.title =
      keys
        .map((key) => {
          const item = this.items.get(key);
          if (!item) return t("missing") + key;
          const d = details(item);
          return [
            d.title,
            [d.authors, d.year, d.source].filter(Boolean).join(" · "),
          ]
            .filter(Boolean)
            .join("\n");
        })
        .join("\n\n") + (edit ? "\n\n" + t("clickHelp") : "");
    if (edit)
      el.oncontextmenu = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const menu = new Menu();
        menu.addItem((i) =>
          i.setTitle(t("editCitation")).setIcon("pencil").onClick(edit),
        );
        for (const key of keys) {
          const item = this.items.get(key);
          if (item)
            menu.addItem((i) =>
              i
                .setTitle(cslTitle(item))
                .setIcon("book-open")
                .onClick(() => open(item)),
            );
        }
        menu.showAtMouseEvent(e);
      };
    const activate = () => {
      const items = keys
        .map((k) => this.items.get(k))
        .filter((i): i is Item => !!i);
      if (!items.length) {
        new Notice(t("missingRecord"));
        return;
      }
      if (items.length === 1) return open(items[0]);
      const menu = new Menu();
      for (const item of items)
        menu.addItem((entry) =>
          entry.setTitle(cslTitle(item)).onClick(() => open(item)),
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
      if (edit && e.shiftKey) edit();
      else activate();
    };
    el.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        if (edit && e.shiftKey) edit();
        else activate();
      }
    };
  }
  openCited(item: Item, text: string, position?: number, href?: string) {
    const vault = this.app.vault.getName();
    const mark =
      (href && fragmentMark(href, item, vault)) ||
      citedMark(text, item, this.items, vault, position);
    if (mark) void this.open(item, mark, true).catch((e) => this.warn(e));
    else this.openSource(item, true);
  }
  private locate(item: Item) {
    const w = this.app.workspace;
    void w
      .ensureSideLeaf(LIBRARY, "right", { active: false, reveal: true })
      .then((leaf) => {
        if (leaf.view instanceof LibraryView) leaf.view.reveal(item);
      })
      .catch((e) => this.warn(e));
  }
  openSource(item: Item, locate = false) {
    const file =
      item.files.find((f) => f.kind === "pdf") ||
      item.files.find((f) => f.lang === "RU") ||
      item.files[0];
    if (file) {
      void this.open(item, { attachment: file.key }, locate).catch((e) =>
        this.warn(e),
      );
      return;
    }
    if (locate) this.locate(item);
    const modal = new Modal(this.app);
    modal.setTitle(t("article"));
    workInfo(modal.contentEl, item);
    modal.contentEl.createEl("p", {
      text: t("missingAttachment"),
    });
    const doi = item.csl.DOI;
    if (typeof doi === "string" && /^10\.\d{4,9}\/\S+$/i.test(doi))
      modal.contentEl.createEl("a", {
        text: t("doi"),
        href: "https://doi.org/" + doi,
        attr: { target: "_blank", rel: "noreferrer" },
      });
    modal.open();
  }
  async open(item: Item, mark: Mark, locate = false) {
    const w = this.app.workspace;
    const note = this.note();
    if (locate) this.locate(item);
    else
      for (const { view } of w.getLeavesOfType(LIBRARY))
        if (view instanceof LibraryView) view.markOpened(item.key);
    const leaf =
      w.getLeavesOfType(READER)[0] ||
      (note
        ? w.createLeafBySplit(note.leaf, "vertical", false)
        : w.getLeaf("tab"));
    await leaf.setViewState({
      type: READER,
      active: true,
      state: { ...mark, item: item.key },
    });
    await w.revealLeaf(leaf);
  }
  insert(view: MarkdownView, item: Item, clip?: Clip, pos?: number) {
    if (view.getMode() !== "source" || !view.file) {
      new Notice(t("editNote"));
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
    const before = text.slice(0, from);
    const start =
      clip && before && !before.endsWith("\n\n")
        ? before.endsWith("\n")
          ? "\n"
          : "\n\n"
        : "";
    const body = clip
      ? pdf
        ? linkNumbers(clip.plain, vault, item.key, new Map())
        : clip.body
      : "";
    const make = (quote: string, page?: string, extra = "") => {
      const tail = clip
        ? " · [" +
          (pdf
            ? t("pdfPage") + clip.mark.page
            : clip.file.lang === "RU" && item.files.some((f) => f.lang === "EN")
              ? t("translation")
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
    const following = text.slice(to) + suffix;
    const after =
      clip && !following.startsWith("\n\n")
        ? following.startsWith("\n")
          ? "\n"
          : "\n\n"
        : "";
    const changes = [{ from, to, insert: initial + after }];
    if (suffix)
      changes.push({ from: text.length, to: text.length, insert: suffix });
    const cm = editor.cm;
    cm.dispatch({
      changes,
      selection: { anchor: from + initial.length + (clip ? 1 : 0) },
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
              await readHtml(f),
              format,
              view.containerEl.ownerDocument,
            );
            if (restored) candidates.add(restored);
          }
          if (candidates.size === 1) q = [...candidates][0];
        }
        value = make(q, printed(page, item.csl.page || "", ix.pages));
      } else if (clip.mapped) {
        const selected = clip.mapped;
        const mapped = await resolveMap(
          selected,
          clip.file,
          item.files,
          async (f) =>
            readMap(view.containerEl.ownerDocument, await readHtml(f)),
          inspectPdf,
        );
        const partner = mapped.partner;
        if (!partner) return;
        const shared = {
          documentId: selected.map.id,
          blocks: selected.ids.join(","),
        };
        const lang =
          mapped.language && /^[a-z]{2,3}$/.test(mapped.language)
            ? " " + mapped.language.toUpperCase()
            : "";
        let extra =
          " · [HTML" +
          lang +
          "](" +
          url({ attachment: partner.key, html: "1", ...shared }) +
          ")";
        if ("pdf" in mapped && mapped.pdf && mapped.hit) {
          for (const page of mapped.hit.pages) {
            extra +=
              " · [PDF · " +
              t("page") +
              page.page +
              "](" +
              url({
                attachment: mapped.pdf.key,
                page: page.page,
                mapFile: clip.file.key,
                partner: partner.key,
                pdfHash: selected.map.hash,
                ...shared,
              }) +
              ")";
          }
          value = make(body, mapped.hit.locator, extra);
        } else value = make(body, undefined, extra);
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
            const orig = align(context, await readHtml(original));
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
          new Notice(t("noMatch"));
          return;
        }
        const ix = indices.find((x) => x.attachment === hit.attachment)!;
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
          (blockMatch ? t("paragraph") : "") +
          t("page") +
          hit.page +
          "](" +
          url(mark) +
          ")";
        if (hit.end !== hit.page)
          extra +=
            t("nextPage") +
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
  async exportWord(profile: Profile, keepLinks = false, preview = false) {
    if (this.exportBusy) throw Error(t("exportBusy"));
    this.exportBusy = true;
    try {
      await this.writeWord(profile, keepLinks, preview);
    } finally {
      this.exportBusy = false;
    }
  }
  private async writeWord(
    profile: Profile,
    keepLinks: boolean,
    preview: boolean,
  ) {
    const view = this.note();
    if (!view?.file) throw Error(t("openNote"));
    const file = view.file,
      v = this.app.vault;
    let text = view.editor.getValue();
    if (parse(text).length) text += refsSuffix(text);
    const meta: Record<string, unknown> =
      this.app.metadataCache.getFileCache(file)?.frontmatter || {};
    const journal = this.journal(file);
    if (journal.unknown) throw Error(t("journalUnknown") + journal.unknown);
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
              throw Error(t("missingDocx") + name);
            return {
              name: f.basename,
              bytes: new Uint8Array(await v.readBinary(f)),
            };
          }),
      );
    };
    const before = await parts("docx-before", this.settings.before);
    const after = await parts("docx-after", this.settings.after);
    let template = asset("reference.docx");
    if (journal.template) {
      const doc = await parts("reference-doc", journal.template);
      if (doc.length) template = Buffer.from(doc[0].bytes);
    }
    const styleKey = journal.csl;
    const publication =
      profile === "delivery" && (!styleKey || styleKey === baseStyle);
    const input = wordInput(
      text,
      this.items,
      profile,
      keepLinks,
      publication,
      journal.lang,
    );
    const style = publication
      ? asset("publication.csl").toString("utf8")
      : await this.styles.load(styleKey);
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
    const notice = new Notice(t("preparing"), 0);
    let src = "";
    try {
      let doc: { bytes: ArrayBuffer; warnings: string[] };
      const advanced =
        /\[\^|\{#(?:fig|tbl|eq):|\[@(?:fig|tbl|eq):/.test(input.text) ||
        parse(input.text).some((c) =>
          c.entries.some(
            (e) => e.mode || e.prefix || e.suffix || e.value.includes(","),
          ),
        );
      if (ZOTWRITE_PANDOC && !advanced) {
        src = URL.createObjectURL(
          new Blob([asset("word.js").toString("utf8")], {
            type: "text/javascript",
          }),
        );
        const worker = (this.exporting = new Worker(src));
        const wasm = asset("pandoc.wasm");
        const lua = asset("live.lua").toString("utf8");
        doc = await new Promise((ok, fail) => {
          worker.onmessage = (
            e: MessageEvent<{ error: string } | typeof doc>,
          ) => ("error" in e.data ? fail(Error(e.data.error)) : ok(e.data));
          worker.onerror = (e) => fail(Error(e.message));
          worker.postMessage({
            language,
            ...input,
            wasm,
            style,
            template,
            lua,
            images,
          });
        });
      } else {
        doc = await compactDocx({
          ...input,
          style,
          locale: journal.lang === "en-US" ? this.english : this.locale,
          template,
          base: asset("reference.docx"),
          images,
        });
      }
      if (ZOTWRITE_PANDOC && advanced) doc.warnings.push(t("engineNotice"));
      if (this.closed) return;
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
            ((!keepLinks &&
              /(?:obsidian|zotero):\/\//i.test(
                new TextDecoder().decode(value),
              )) ||
              /file:\/\/|(?:Target|href)="(?:[a-z]:[\\/]|\\\\)/i.test(
                new TextDecoder().decode(value),
              ))
          )
            throw Error(t("localWarning"));
      }
      const save = async () => {
        if (this.closed || v.getAbstractFileByPath(file.path) !== file)
          throw Error(t("changedNote"));
        const folder = "ZotWrite Exports";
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
          t("saved") +
            name +
            (doc.warnings.length
              ? "\n" + doc.warnings.slice(0, 2).join("\n")
              : "") +
            (input.live ? t("wordRefresh") : "") +
            (input.live &&
            style.includes("/styles/gost-r-7-0-5-2008-numeric-alphabetical<") &&
            !this.styles.local.has(
              "zotero:gost-r-7-0-5-2008-numeric-alphabetical",
            )
              ? t("missingGost")
              : ""),
          9000,
        );
      };
      if (preview)
        await previewWord(
          this,
          bytes,
          [
            file.basename,
            journal.name,
            journal.lang,
            styleKey || "ГОСТ",
            journal.template,
          ]
            .filter(Boolean)
            .join(" · "),
          doc.warnings,
          save,
        );
      else await save();
    } finally {
      this.exporting?.terminate();
      this.exporting = undefined;
      notice.hide();
      if (src) URL.revokeObjectURL(src);
    }
  }
  onunload() {
    this.closed = true;
    window.clearTimeout(this.expiry);
    this.copied = undefined;
    this.cache.closed = true;
    this.cache.cache.clear();
    this.exporting?.terminate();
    void this.worker?.terminate();
    window.clearTimeout(this.timer);
    for (const type of [PANEL, READER, LIBRARY])
      this.app.workspace.detachLeavesOfType(type);
  }
}
