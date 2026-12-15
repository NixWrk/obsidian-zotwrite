import { Modal, Notice, type MarkdownView } from "obsidian";
import type ZotWrite from "./main";
import { audit, objectLabel, objects, type Issue } from "./manuscript";
import { zoteroLink } from "./research";
import { t } from "./i18n";
import { readZip } from "./vendor/system/zip";
import { parseXml, wAttr, firstChild, R } from "./vendor/docx/xml";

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
    const groups = new Map<string, Issue[]>();
    for (const entry of subset) {
      const id = JSON.stringify([entry.record, entry.detail]);
      const list = groups.get(id) || [];
      list.push(entry);
      groups.set(id, list);
    }
    section.createEl("summary", { text: t(key) + " (" + groups.size + ")" });
    for (const group of groups.values()) {
      const problem = group[0],
        row = section.createDiv("zs-issue");
      const b = row.createEl("button", { cls: "zs-review-row" });
      b.createSpan({ text: problem.detail });
      b.createSpan({ text: "×" + group.length, cls: "zs-meta" });
      b.onclick = () => jump(problem);
      const links = row.createDiv("zs-tools11");
      for (const x of group)
        links.createEl("button", {
          text: t("lineNumber") + (1 + editor.offsetToPos(x.from).line),
        }).onclick = () => jump(x);
      const record = problem.record && p.items.get(problem.record);
      const url = record && zoteroLink(record);
      if (url)
        links.createEl("button", { text: t("go11") }).onclick = () =>
          window.open(url);
    }
  }
  const recheck = root.createEl("button", { text: t("checkAgain") });
  recheck.onclick = async () => {
    recheck.disabled = true;
    await p.actions.reload();
    modal.close();
    if (view.file === file) checkNote(p, view, original);
  };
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
// Rebuild a small, inert MathML tree. Never append XML supplied by a document.
function mathPreview(doc: Document, el: Element): Element {
  const tags: Record<string, string> = {
    oMath: "math",
    f: "mfrac",
    sSub: "msub",
    sSup: "msup",
    sSubSup: "msubsup",
    m: "mtable",
    mr: "mtr",
    t: "mtext",
  };
  const k = el.localName;
  const tag =
    k === "rad"
      ? el.getElementsByTagNameNS("*", "deg")[0]?.textContent
        ? "mroot"
        : "msqrt"
      : k === "e" && el.parentElement?.localName === "mr"
        ? "mtd"
        : Object.hasOwn(tags, k)
          ? tags[k]
          : "mrow";
  const result = doc.createElementNS("http://www.w3.org/1998/Math/MathML", tag);
  if (k === "t") {
    result.textContent = el.textContent;
    return result;
  }
  const children = Array.from(el.children).filter(
    (n) => !n.localName.endsWith("Pr"),
  );
  if (k === "rad") children.reverse();
  if (k === "d") result.append("(");
  for (const child of children)
    if (child.localName !== "deg" || child.textContent)
      result.append(mathPreview(doc, child));
  if (k === "d") result.append(")");
  return result;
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
  const urls: string[] = [];
  modal.onClose = () => {
    for (const u of urls) URL.revokeObjectURL(u);
  };
  for (const part of ["document", "footnotes", "endnotes"]) {
    const xmlBytes = files.get("word/" + part + ".xml");
    if (!xmlBytes) continue;
    const xml = parseXml(new TextDecoder().decode(xmlBytes), part);
    const relBytes = files.get("word/_rels/" + part + ".xml.rels");
    const rels = new Map<string, string>();
    if (relBytes)
      for (const r of Array.from(
        parseXml(new TextDecoder().decode(relBytes), part).documentElement
          .children,
      )) {
        const target = r.getAttribute("Target") || "";
        if (
          /^media\/[\w.-]+\.(png|jpe?g|gif|webp)$/i.test(target) &&
          r.getAttribute("TargetMode") !== "External"
        )
          rels.set(r.getAttribute("Id") || "", target);
      }
    function draw(parent: HTMLElement, n: Element) {
      const k = n.localName;
      if (k === "oMath") {
        parent.append(mathPreview(parent.ownerDocument, n));
        return;
      }
      if (k === "drawing") {
        const embed = n
          .getElementsByTagNameNS("*", "blip")[0]
          ?.getAttributeNS(R, "embed");
        const path = embed && rels.get(embed),
          img = path && files.get("word/" + path);
        if (img && path) {
          const url = URL.createObjectURL(
            new Blob([img.slice()], {
              type: "image/" + path.split(".").pop()!.replace("jpg", "jpeg"),
            }),
          );
          urls.push(url);
          parent.createEl("img", { attr: { src: url, alt: path } });
        } else parent.append(" ▧ ");
        return;
      }
      if (k === "t") {
        parent.append(n.textContent || "");
        return;
      }
      if (k === "br") {
        parent.createEl("br");
        return;
      }
      if (k === "footnoteReference" || k === "endnoteReference") {
        parent.createEl("sup", {
          text: (k === "endnoteReference" ? "E" : "F") + (wAttr(n, "id") || ""),
        });
        return;
      }
      if (k === "p") {
        const style =
          firstChild(n, "pPr")
            ?.getElementsByTagNameNS("*", "pStyle")[0]
            ?.getAttributeNS(n.namespaceURI, "val") || "";
        parent = parent.createEl(style.startsWith("Heading") ? "h3" : "p", {
          cls: style === "Bibliography" ? "zs-bib-line" : "",
        });
      }
      if (k === "tbl") parent = parent.createEl("table");
      if (k === "tr") parent = parent.createEl("tr");
      if (k === "tc") {
        const cell = parent.createEl("td");
        parent = cell;
        const span = firstChild(n, "tcPr")?.getElementsByTagNameNS(
          "*",
          "gridSpan",
        )[0];
        if (span) cell.colSpan = Math.min(100, Number(wAttr(span, "val")) || 1);
      }
      for (const child of Array.from(n.children)) draw(parent, child);
    }
    if (part === "document") draw(paper, xml.documentElement);
    else {
      const entries = Array.from(xml.documentElement.children).filter(
        (el) => !wAttr(el, "type") || wAttr(el, "type") === "normal",
      );
      if (entries.length)
        paper.createEl("h4", {
          text: t(part === "footnotes" ? "footnote" : "endnote"),
        });
      for (const entry of entries) {
        const row = paper.createDiv("zs-note-preview");
        row.createEl("sup", {
          text: (part === "footnotes" ? "F" : "E") + wAttr(entry, "id"),
        });
        draw(row, entry);
      }
    }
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
