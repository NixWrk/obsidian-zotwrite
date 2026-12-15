import {
  Plugin,
  SuggestModal,
  Notice,
  TFile,
  getLanguage,
  type Editor,
} from "obsidian";
import { t, setLanguage, language } from "./i18n";
import { offlineFile, readPortable, offlineItems } from "./research";
import { renderCitations, parse, refsSuffix, bind } from "./citations";
import type { Item } from "./model";
import { inflateSync, strFromU8 } from "fflate/browser";

declare function scienceAssets(): Record<string, string>;
function resource(name: string) {
  return strFromU8(
    inflateSync(
      Uint8Array.from(atob(scienceAssets()[name]), (c) => c.charCodeAt(0)),
    ),
  );
}
export default class PortablePlugin extends Plugin {
  rows: Item[] = [];
  style = "";
  locale = "";
  async onload() {
    setLanguage(getLanguage());
    this.style = resource("default.csl");
    this.locale = resource(language + ".xml");
    let revision = 0;
    let memo:
      | {
          text: string;
          rows: Item[];
          result: ReturnType<typeof renderCitations>;
        }
      | undefined;
    const reload = async () => {
      const current = ++revision;
      memo = undefined;
      const file = this.app.vault.getFileByPath(offlineFile);
      if (!file) {
        this.rows = [];
        return;
      }
      try {
        const text = await this.app.vault.read(file);
        if (current !== revision) return;
        this.rows = offlineItems(readPortable(text));
      } catch {
        if (current !== revision) return;
        this.rows = [];
        new Notice(t("offlineError"));
      }
    };
    this.addCommand({
      id: "offline-reload",
      name: t("load11"),
      callback: () => void reload(),
    });
    this.addCommand({
      id: "offline-cite",
      name: t("insert"),
      editorCallback: (editor) => this.pick(editor),
    });
    this.addRibbonIcon("quote", t("insert"), () => {
      const info = this.app.workspace.activeEditor;
      if (info?.editor) this.pick(info.editor);
      else new Notice(t("openNote"));
    });
    for (const event of ["create", "modify", "delete"] as const) {
      const handle = (file: { path: string }) => {
        if (file.path === offlineFile) void reload();
      };
      const v = this.app.vault;
      this.registerEvent(
        event === "modify"
          ? v.on("modify", handle)
          : event === "create"
            ? v.on("create", handle)
            : v.on("delete", handle),
      );
    }
    this.registerEvent(
      this.app.vault.on("rename", (file, old) => {
        if (file.path === offlineFile || old === offlineFile) void reload();
      }),
    );
    this.registerMarkdownPostProcessor(async (el, ctx) => {
      const file = this.app.vault.getFileByPath(ctx.sourcePath);
      if (!(file instanceof TFile) || !this.rows.length) return;
      const text = await this.app.vault.cachedRead(file);
      if (!memo || memo.rows !== this.rows || memo.text !== text)
        memo = {
          rows: this.rows,
          text,
          result: renderCitations(
            parse(text),
            bind(this.rows),
            this.style,
            this.locale,
            language === "ru" ? "ru-RU" : "en-US",
          ),
        };
      const { result } = memo;
      const walker = el.ownerDocument.createTreeWalker(el, 4);
      const nodes: Text[] = [];
      while (walker.nextNode())
        if (!walker.currentNode.parentElement?.closest("a,code,pre,.math"))
          nodes.push(walker.currentNode as Text);
      for (const n of nodes)
        for (const c of parse(n.data).reverse()) {
          const label = result.labels.get(c.raw);
          if (label) n.replaceData(c.from, c.to - c.from, label);
        }
      for (const p of el.querySelectorAll("p"))
        if (/^:::\s*\{#refs\}\s*:::$/.test(p.textContent?.trim() || ""))
          p.setText([...result.bibliography.values()].join("\n\n"));
    });
    await reload();
  }
  pick(editor: Editor) {
    if (!this.rows.length) return void new Notice(t("noCopy11"));
    const rows = this.rows,
      active = this.app.workspace.activeEditor?.file,
      app = this.app;
    new (class extends SuggestModal<Item> {
      getSuggestions(q: string) {
        return rows
          .filter((a) =>
            q
              .toLowerCase()
              .split(/\s+/)
              .every((w) => a.search.includes(w)),
          )
          .slice(0, 40);
      }
      renderSuggestion(a: Item, el: HTMLElement) {
        el.createEl("strong", { text: a.csl.title || a.cite });
        el.createDiv({ text: a.cite, cls: "zs-meta" });
      }
      onChooseSuggestion(item: Item) {
        if (app.workspace.activeEditor?.file !== active)
          return void new Notice(t("changedNote"));
        const text = editor.getValue(),
          pos = editor.getCursor("to"),
          suffix = refsSuffix(text);
        const value = "[@" + item.cite + "]";
        const end = editor.offsetToPos(text.length);
        editor.transaction({
          changes:
            pos.line === end.line && pos.ch === end.ch
              ? [{ from: pos, text: value + suffix }]
              : [
                  { from: pos, text: value },
                  ...(suffix ? [{ from: end, text: suffix }] : []),
                ],
          selection: { from: { line: pos.line, ch: pos.ch + value.length } },
        });
      }
    })(app).open();
  }
}
