import {
  footnotes,
  moveCitation,
  placementAt,
  type Placement,
} from "./manuscript";
import { Modal, Notice, setIcon, type MarkdownView } from "obsidian";
import type ZotWrite from "./main";
import { keyChanges, parse, refsSuffix, type Citation } from "./citations";
import {
  formatGroup,
  locatorKinds,
  locatorTitle,
  validLocation,
  type Entry,
  type Locator,
} from "./locator";
import { workInfo, details } from "./work";
import { t } from "./i18n";

export function atCursor(view: MarkdownView) {
  const editor = view.editor;
  const from = editor.posToOffset(editor.getCursor("from")),
    to = editor.posToOffset(editor.getCursor("to"));
  const text = editor.getValue();
  const groups = parse(text);
  const found = groups.find((c) => c.from <= from && c.to >= to);
  if (found || !text.includes("[^")) return found;
  for (const n of footnotes(text).values())
    if (n.refs.some((pos) => pos <= from && to <= pos + n.id.length + 3))
      return groups.find((c) => c.from >= n.from && c.to <= n.to);
}

function commitTarget(p: ZotWrite, view: MarkdownView) {
  const file = view.file,
    doc = view.editor.cm.state.doc,
    items = p.items;
  return () => {
    if (
      !file ||
      view.file !== file ||
      view.getMode() !== "source" ||
      !view.containerEl.isConnected ||
      view.editor.cm.state.doc !== doc ||
      p.items !== items
    ) {
      new Notice(t("changedNote"));
      return false;
    }
    return true;
  };
}

function footer(modal: Modal, label: string, apply: () => void) {
  const actions = modal.contentEl.createDiv("zs-edit-actions");
  actions.createEl("button", { text: t("cancelEdit") }).onclick = () =>
    modal.close();
  const button = actions.createEl("button", { cls: "mod-cta", text: label });
  button.onclick = apply;
  return button;
}

export function reviewKeys(p: ZotWrite, view: MarkdownView) {
  if (view.getMode() !== "source") return void new Notice(t("editNote"));
  const changes = keyChanges(view.editor.getValue(), p.items);
  if (!changes.length) return void new Notice(t("keysCurrent"));
  const current = commitTarget(p, view);
  const modal = new Modal(p.app);
  modal.setTitle(t("fixKeys"));
  const list = modal.contentEl.createEl("ul", { cls: "zs-key-review" });
  for (const [old, key] of new Map(changes.map((c) => [c.old, c.insert])))
    list.createEl("li", { text: old + " → " + key });
  modal.contentEl.createDiv({ cls: "zs-meta", text: t("keysUndo") });
  footer(modal, t("applyEdit"), () => {
    if (current())
      view.editor.cm.dispatch({
        userEvent: "zotwrite.keys",
        changes: changes.map(({ from, to, insert }) => ({ from, to, insert })),
      });
    modal.close();
    view.editor.focus();
  });
  modal.open();
}

export class CitationEditor extends Modal {
  private entries: Entry[];
  private current: () => boolean;
  private start: number;
  private placement: Placement;
  constructor(
    private p: ZotWrite,
    private view: MarkdownView,
    private cite?: Citation,
  ) {
    super(p.app);
    this.entries = cite?.entries.map((e) => ({ ...e })) ?? [];
    this.start =
      cite?.from ?? view.editor.posToOffset(view.editor.getCursor("to"));
    this.current = commitTarget(p, view);
    this.placement =
      placementAt(view.editor.getValue(), this.start)?.kind || "inline";
  }
  onOpen() {
    this.setTitle(this.cite ? t("editCitation") : t("composeCitation"));
    this.contentEl.addClass("zs-cite-editor");
    this.draw();
  }
  private draw(focusIndex?: number) {
    const root = this.contentEl;
    root.empty();
    const where = root.createEl("label", {
      cls: "zs-place",
      text: t("placement"),
    });
    const pick = where.createEl("select");
    for (const place of ["inline", "footnote", "endnote"] as const)
      pick.createEl("option", { text: t(place), value: place });
    pick.value = this.placement;
    pick.onchange = () => {
      this.placement = pick.value as Placement;
    };
    const group = root.createDiv("zs-edit-group");
    const inputs: HTMLInputElement[] = [];
    const move = (i: number, j: number) => {
      const [entry] = this.entries.splice(i, 1);
      this.entries.splice(j, 0, entry);
      this.draw(j);
    };
    for (const [i, e] of this.entries.entries()) {
      const row = group.createDiv("zs-edit-row");
      const item = this.p.items.get(e.key);
      if (item)
        workInfo(row, item, () => {
          this.close();
          this.p.openSource(item);
        });
      else row.createDiv({ cls: "zs-missing", text: t("missing") + e.key });
      const tools = row.createDiv("zs-edit-tools");
      const select = tools.createEl("select", {
        attr: { "aria-label": t("locatorKind") },
      });
      for (const kind of locatorKinds)
        select.createEl("option", { value: kind, text: locatorTitle(kind) });
      select.value = e.kind;
      select.onchange = () => {
        e.kind = select.value as Locator;
        input.focus();
      };
      const input = tools.createEl("input", {
        type: "text",
        placeholder: t("optionalRange"),
        attr: { "aria-label": t("locatorValue"), maxlength: "160" },
      });
      inputs.push(input);
      input.value = e.value;
      input.oninput = () => {
        e.value = input.value.trim();
        input.removeAttribute("aria-invalid");
      };
      input.onkeydown = (event) => {
        if (event.key === "Enter" && !event.isComposing) {
          event.preventDefault();
          this.apply();
        }
      };
      const extra = row.createEl("details", { cls: "zs-cite-extra" });
      extra.open = !!(e.prefix || e.mode || e.suffix);
      extra.createEl("summary", { text: t("citeExtras") });
      const mode = extra.createEl("select", {
        attr: { "aria-label": t("authorMode") },
      });
      for (const [value, title] of [
        ["", t("normalAuthor")],
        ["suppress", t("hideAuthor")],
        ["author", t("inlineAuthor")],
      ]) {
        const opt = mode.createEl("option", { value, text: title });
        opt.disabled = value === "author" && this.entries.length !== 1;
      }
      mode.value = e.mode || "";
      const before = extra.createEl("input", {
        type: "text",
        placeholder: t("prefixText"),
        value: e.prefix || "",
        attr: { "aria-label": t("prefixText") },
      });
      const after = extra.createEl("input", {
        type: "text",
        placeholder: t("suffixText"),
        value: e.suffix || "",
        attr: { "aria-label": t("suffixText") },
      });
      before.disabled = e.mode === "author";
      mode.onchange = () => {
        e.mode = (mode.value || undefined) as Entry["mode"];
        before.disabled = e.mode === "author";
      };
      before.oninput = () => {
        e.prefix = before.value.trim();
      };
      after.oninput = () => {
        e.suffix = after.value.trim();
      };
      const action = (
        icon: string,
        title: string,
        run: () => void,
        disabled = false,
      ) => {
        const b = tools.createEl("button", {
          cls: "clickable-icon",
          attr: { title, "aria-label": title },
        });
        setIcon(b, icon);
        b.disabled = disabled;
        b.onclick = run;
      };
      if (this.entries.length > 1) {
        action("chevron-up", t("earlierWork"), () => move(i, i - 1), !i);
        action(
          "chevron-down",
          t("laterWork"),
          () => move(i, i + 1),
          i === this.entries.length - 1,
        );
      }
      if (!this.cite || this.entries.length > 1)
        action("x", t("removeWork"), () => {
          this.entries.splice(i, 1);
          this.draw();
        });
    }
    const label = root.createEl("label", { cls: "zs-edit-add" });
    label.createSpan({ text: t("addWork") });
    const search = label.createEl("input", {
      type: "search",
      placeholder: t("searchWork"),
    });
    const results = root.createDiv("zs-edit-results");
    const update = () => {
      results.empty();
      const terms = search.value
        .toLowerCase()
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      if (!terms.length) return;
      const used = new Set(this.entries.map((e) => this.p.items.get(e.key)));
      for (const item of this.p.catalog?.items ?? []) {
        if (used.has(item) || !terms.every((s) => item.search.includes(s)))
          continue;
        const { title, authors, year } = details(item);
        const b = results.createEl("button", { cls: "zs-edit-result" });
        b.createSpan({ text: title });
        b.createEl("small", {
          text: [authors, year, item.library].filter(Boolean).join(" · "),
        });
        b.onclick = () => {
          this.entries.push({ key: item.cite, kind: "page", value: "" });
          this.draw(this.entries.length - 1);
        };
        if (results.childElementCount === 10) break;
      }
      if (!results.childElementCount)
        results.createDiv({ cls: "zs-meta", text: t("noWorksFound") });
    };
    search.oninput = update;
    search.onkeydown = (event) => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        results.querySelector("button")?.click();
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        results.querySelector("button")?.focus();
      }
    };
    footer(this, this.cite ? t("applyEdit") : t("insert"), () =>
      this.apply(),
    ).disabled = !this.entries.length;
    const target = inputs[focusIndex ?? 0] ?? search;
    target.focus();
    target.select();
  }
  private apply() {
    if (!this.entries.length) return;
    if (
      this.entries.some(
        (e) => e.mode === "author" && (this.entries.length !== 1 || e.prefix),
      )
    ) {
      new Notice(t("singleAuthor"));
      return;
    }
    for (const entry of this.entries) {
      if (/[;@[\]\r\n]/.test((entry.prefix || "") + (entry.suffix || ""))) {
        new Notice(t("affixError"));
        return;
      }
    }
    const invalid = this.entries.findIndex(
      (e) => e.value && !validLocation(e.value),
    );
    if (invalid >= 0) {
      const input = this.contentEl.querySelectorAll<HTMLInputElement>(
        ".zs-edit-tools input",
      )[invalid];
      input.setAttribute("aria-invalid", "true");
      input.focus();
      new Notice(t("badRange"));
      return;
    }
    if (!this.current()) {
      this.close();
      return;
    }
    const editor = this.view.editor,
      text = editor.getValue();
    const insert = formatGroup(this.entries),
      from = this.start,
      to = this.cite?.to ?? from;
    const suffix = refsSuffix(text);
    const parsed = parse(insert)[0];
    if (
      !parsed ||
      parsed.raw !== insert ||
      parsed.entries.some(
        (e, i) =>
          e.value !== this.entries[i].value ||
          e.suffix !== (this.entries[i].suffix || undefined),
      )
    ) {
      new Notice(t("invalidAffix"));
      return;
    }
    try {
      const changes = moveCitation(text, from, to, insert, this.placement);
      if (suffix)
        changes.push({ from: text.length, to: text.length, insert: suffix });
      changes.sort((a, b) => a.from - b.from);
      editor.cm.dispatch({
        userEvent: "zotwrite.citation",
        changes,
        selection: { anchor: changes[0].from + changes[0].insert.length },
        scrollIntoView: true,
      });
    } catch (error) {
      this.p.warn(error);
      return;
    }
    this.close();
    editor.focus();
  }
}
