import {
  Plugin,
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
  type Catalog,
  type Clip,
  type Item,
  type Mark,
} from "./model";
import { completeCitation, findPage, printed, pdfRefs } from "./match";
import { originalBlock, linkNumbers, restoreMath } from "./html";
import { Reader, READER } from "./reader";
import { Sources, PANEL, Picker, Options, live, Suggest } from "./ui";
import { IndexCache } from "./pdf";
import { wordInput, type Profile } from "./word";
import { joinDocx } from "./join";
import { readZip } from "./vendor/system/zip";

export default class Science extends Plugin {
  dir = "";
  settings = {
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
    this.style = (await read(this.settings.csl, "default.csl")).toString();
    this.template = await read(this.settings.template, "reference.docx");
    this.locale = await fs.readFile(join(this.dir, "ru.xml"), "utf8");
    this.memo = undefined;
  }
  format(text: string) {
    const found = parse(text),
      key = JSON.stringify(found.map((c) => c.raw));
    if (this.memo?.key === key) return this.memo.value;
    let value = {
      labels: new Map<string, string>(),
      bibliography: new Map<string, string>(),
    };
    try {
      value = renderCitations(found, this.items, this.style, this.locale);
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
    this.registerView(READER, (l) => new Reader(l, this));
    this.registerView(PANEL, (l) => new Sources(l, this));
    this.addSettingTab(new Options(this.app, this));
    this.addCommand({
      id: "search",
      name: "Найти статью",
      hotkeys: [{ modifiers: ["Mod", "Shift"], key: "J" }],
      callback: search,
    });
    this.addCommand({
      id: "sources",
      name: "Источники заметки",
      callback: async () => {
        const pane = w.getLeavesOfType(PANEL)[0] || w.getRightLeaf(false);
        if (pane) {
          await pane.setViewState({ type: PANEL, active: true });
          await w.revealLeaf(pane);
        }
      },
    });
    this.addCommand({
      id: "refresh",
      name: "Обновить каталог",
      callback: () => void this.refresh(true),
    });
    this.addCommand({
      id: "check",
      name: "Проверить источники перед отправкой",
      callback: () => {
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
            lost.length
              ? "Не найдены · " + lost.join(", ")
              : "Все ключи найдены",
            aliases.length ? "Прежние ключи · " + aliases.join(", ") : "",
          ]
            .filter(Boolean)
            .join("\n"),
          9000,
        );
      },
    });
    for (const [id, title] of [
      ["delivery", "Передача"],
      ["local", "Локальные файлы"],
      ["editing", "Поля Zotero (эксперимент)"],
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
      );
      for (const p of el.querySelectorAll("p"))
        if (/^:::\s*\{#refs\}\s*:::$/.test(p.textContent?.trim() || "")) {
          const div = document.createElement("div");
          for (const [key, value] of bibliography) {
            const line = div.createEl("p", { text: value });
            line.id = "zs-" + key;
          }
          p.replaceWith(div);
        }
      const walker = document.createTreeWalker(el, 4);
      const nodes: Text[] = [];
      while (walker.nextNode())
        if (
          !walker.currentNode.parentElement?.closest("code,pre,a,.math") &&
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
          a.href = "#zs-" + c.keys[0];
          a.onclick = (e) => {
            e.preventDefault();
            el.closest(".markdown-preview-view")
              ?.querySelector("#zs-" + CSS.escape(c.keys[0]))
              ?.scrollIntoView({ block: "center" });
          };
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
        const indices = await this.cache.all(item.files);
        if (!indices.length) return;
        let hit = findPage(clip.plain, indices, item.csl.page);
        let blockMatch = false;
        if (!hit && clip.file.lang === "RU") {
          const originals = item.files.filter(
            (f) => f.lang === "EN" && f.kind === "html",
          );
          const parent =
            clip.range.startContainer.nodeType === 1
              ? (clip.range.startContainer as Element)
              : clip.range.startContainer.parentElement;
          if (originals.length === 1 && parent) {
            const orig = originalBlock(
              parent,
              await fs.readFile(originals[0].path, "utf8"),
            );
            if (orig) {
              const translated = findPage(orig, indices, item.csl.page);
              if (translated && translated.page === translated.end) {
                hit = translated;
                blockMatch = true;
              }
            }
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
            : ix.pages[hit.page - 1].display.length;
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
              selection: "0," + hit.stop,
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
    let style = this.style;
    if (typeof styleFile === "string") {
      const csl = v.getAbstractFileByPath(normalizePath(styleFile));
      if (csl instanceof TFile && csl.extension === "csl")
        style = await v.read(csl);
      else throw Error("Стиль CSL заметки недоступен · " + styleFile);
    }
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
          (input.live ? "\nВ Word выполните Zotero → Refresh" : ""),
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
