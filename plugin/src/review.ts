import { Modal, Notice, type MarkdownView } from "obsidian";
import type ZotWrite from "./main";
import { audit, objectLabel, objects, type Issue } from "./manuscript";
import { t } from "./i18n";
import { readZip } from "./vendor/system/zip";
import { descendants, parseXml, wAttr } from "./vendor/docx/xml";

export function checkNote(p: ZotWrite, view: MarkdownView, returnTo?: number) {
  const editor = view.editor;
  const text = editor.getValue();
  const original = returnTo ?? editor.posToOffset(editor.getCursor());
  const journal = p.journal(view.file);
  const { count, issues } = audit(text, p.items, journal);
  const modal = new Modal(p.app);
  modal.setTitle(t("check"));
  const root = modal.contentEl;
  root.addClass("zs-report");
  root.createDiv({
    cls: "zs-note-name",
    text: [view.file?.basename, journal.name].filter(Boolean).join(" · "),
  });
  root.createEl("p", {
    text:
      t("cited") +
      count +
      " · " +
      (issues.length ? t("problemCount") + issues.length : t("cleanReport")),
  });
  const file = view.file;
  function visit(from: number, to: number) {
    modal.close();
    if (
      view.file !== file ||
      !view.containerEl.isConnected ||
      editor.getValue() !== text
    )
      return void new Notice(t("changedNote"));
    const range = {
      from: editor.offsetToPos(from),
      to: editor.offsetToPos(to),
    };
    editor.setSelection(range.from, range.to);
    editor.scrollIntoView(range, true);
    editor.focus();
  }
  for (const key of [
    "lostRecord",
    "mandatory",
    "unconfirmed",
    "crossIssue",
    "aliasIssue",
    "recommended",
  ] as const) {
    const subset = issues.filter((x) => x.group === key);
    if (!subset.length) continue;
    const section = root.createEl("details", { cls: "zs-word-help" });
    section.open = key !== "recommended";
    section.createEl("summary", { text: t(key) + " (" + subset.length + ")" });
    for (const problem of subset) {
      const b = section.createEl("button", { cls: "zs-review-row" });
      b.createSpan({
        text: t("lineNumber") + (1 + editor.offsetToPos(problem.from).line),
        cls: "zs-meta",
      });
      b.createSpan({ text: problem.detail });
      b.onclick = () => jump(problem);
    }
  }
  const jump = (problem: Issue) => {
    visit(problem.from, problem.to);
    if (view.file !== file || editor.getValue() !== text) return;
    const panel = view.containerEl.createDiv("zs-return");
    view.containerEl.querySelectorAll(".zs-return").forEach((el) => {
      if (el !== panel) el.remove();
    });
    panel.createEl("button", { text: t("showReport") }).onclick = () => {
      panel.remove();
      if (view.file === file) checkNote(p, view, original);
    };
    panel.createEl("button", { text: t("backText") }).onclick = () => {
      panel.remove();
      if (view.file !== file) return;
      const pos = editor.offsetToPos(
        Math.min(original, editor.getValue().length),
      );
      editor.setCursor(pos);
      editor.scrollIntoView({ from: pos, to: pos }, true);
      editor.focus();
    };
    panel.createEl("button", {
      text: "×",
      attr: { "aria-label": t("cancelEdit") },
    }).onclick = () => panel.remove();
    p.register(() => panel.remove());
  };
  root.createEl("button", { text: t("backText") }).onclick = () =>
    visit(original, original);
  modal.open();
}
export function insertObject(p: ZotWrite, view: MarkdownView) {
  const editor = view.editor,
    source = editor.getValue(),
    file = view.file;
  const modal = new Modal(p.app),
    root = modal.contentEl;
  modal.setTitle(t("numberLabel"));
  const en = p.journal(file).lang === "en-US";
  const line = root.createDiv("zs-place");
  const kind = line.createEl("select");
  for (const key of ["fig", "tbl", "eq"])
    kind.createEl("option", { value: key, text: objectLabel(key, en) });
  const name = line.createEl("input", {
    type: "text",
    placeholder: t("objectId"),
  });
  const { map } = objects(source);
  const add = (value: string) => {
    if (!file || view.file !== file || editor.getValue() !== source)
      return void new Notice(t("changedNote"));
    modal.close();
    editor.replaceRange(value, editor.getCursor("to"));
    editor.focus();
  };
  line.createEl("button", { text: t("insertLabel"), cls: "mod-cta" }).onclick =
    () => {
      const key = kind.value + ":" + name.value.trim();
      if (!/^[\p{L}\d_.-]+$/u.test(name.value.trim()) || map.has(key))
        return void new Notice(t("wrongId"));
      add("{#" + key + "}");
    };
  if (map.size) root.createEl("h4", { text: t("insertRef") });
  for (const mark of map.values()) {
    const b = root.createEl("button", {
      cls: "zs-review-row",
      text: objectLabel(mark.kind, en) + " " + mark.number + " · " + mark.key,
    });
    b.onclick = () => add("[@" + mark.key + "]");
  }
  modal.open();
}
export async function previewWord(
  p: ZotWrite,
  bytes: Uint8Array,
  title: string,
  warnings: string[],
  save: () => Promise<void>,
) {
  const files = await readZip(bytes);
  const modal = new Modal(p.app),
    root = modal.contentEl;
  modal.setTitle(t("wordPreview"));
  root.createDiv({ text: title, cls: "zs-note-name" });
  root.createEl("p", { text: t("previewHint"), cls: "zs-meta" });
  for (const warning of warnings)
    root.createDiv({ text: warning, cls: "zs-missing" });
  const paper = root.createDiv("zs-doc-preview");
  for (const part of ["document", "footnotes", "endnotes"]) {
    const file = files.get("word/" + part + ".xml");
    if (!file) continue;
    const xml = parseXml(new TextDecoder().decode(file), part);
    let count = 0;
    for (const para of descendants(xml, "p")) {
      const style = wAttrSafe(para);
      let text = "";
      for (const node of Array.from(para.getElementsByTagName("*"))) {
        if (node.localName === "t") text += node.textContent || "";
        if (node.localName === "br") text += "\n";
        if (node.localName === "drawing") text += " ▧ ";
        if (["endnoteReference", "footnoteReference"].includes(node.localName))
          text += "[" + wAttr(node, "id") + "]";
      }
      if (!text.trim()) continue;
      if (part !== "document") {
        if (!count)
          paper.createEl("h4", {
            text: t(part === "footnotes" ? "footnote" : "endnote"),
          });
        text = ++count + ". " + text;
      }
      paper.createEl(style.startsWith("Heading") ? "h3" : "p", {
        text,
        cls: style === "Bibliography" ? "zs-bib-line" : "",
      });
    }
  }
  function wAttrSafe(para: Element) {
    const el = descendants(para, "pStyle")[0];
    return el ? wAttr(el, "val") || "" : "";
  }
  const actions = root.createDiv("zs-edit-actions");
  actions.createEl("button", { text: t("cancelEdit") }).onclick = () =>
    modal.close();
  const b = actions.createEl("button", { text: t("saveWord"), cls: "mod-cta" });
  b.onclick = () => {
    b.disabled = true;
    void save()
      .then(() => modal.close())
      .catch((e) => {
        p.warn(e);
        b.disabled = false;
      });
  };
  modal.open();
}
