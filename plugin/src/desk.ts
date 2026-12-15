import { Modal, Notice, type MarkdownView } from "obsidian";
import type ZotWrite from "./main";
import { t } from "./i18n";
import { details, workInfo } from "./work";
import {
  type Item,
  type Highlight,
  versionLabels,
  link,
  mdQuote,
  esc,
  cite,
  type Clip,
} from "./model";
import {
  mergeMarks,
  graph,
  comparison,
  collection,
  zoteroLink,
  offlineFile,
  readPortable,
  reconcile,
  portableRows,
  type Search,
} from "./research";
import { refsSuffix } from "./citations";
import { validLocation } from "./locator";
import { readMap, resolveMap } from "./source-map";
import { readHtml } from "./catalog";
import { inspectPdf } from "./pdf";
import { printed } from "./match";

function panel(p: ZotWrite, title: string) {
  const m = new Modal(p.app);
  m.setTitle(title);
  m.contentEl.addClass("zs-desk");
  return m;
}
function action(
  root: HTMLElement,
  label: string,
  work: () => unknown,
  p: ZotWrite,
) {
  const b = root.createEl("button", { text: label });
  b.onclick = async () => {
    b.disabled = true;
    try {
      await work();
    } catch (e) {
      p.warn(e);
    } finally {
      b.disabled = false;
    }
  };
  return b;
}
export function insertText(view: MarkdownView | undefined, text: string) {
  if (!view?.file || view.getMode() !== "source") throw Error(t("editNote"));
  const editor = view.editor;
  const doc = editor.getValue(),
    pos = editor.posToOffset(editor.getCursor("to")),
    suffix = refsSuffix(doc);
  const before = pos && doc[pos - 1] !== "\n" ? "\n\n" : "";
  const insert = before + text + "\n\n";
  const changes = [{ from: pos, insert }];
  if (suffix) changes.push({ from: doc.length, insert: suffix });
  editor.cm.dispatch({
    changes,
    selection: { anchor: pos + insert.length },
    scrollIntoView: true,
    userEvent: "zotwrite.material",
  });
  editor.focus();
}
export function articleCard(p: ZotWrite, item: Item) {
  const m = panel(p, t("card11")),
    root = m.contentEl;
  workInfo(root, item);
  root.createDiv({
    cls: "zs-meta",
    text: [item.library, ...(item.tags || [])].join(" · "),
  });
  if (item.abstract) root.createEl("p", { text: item.abstract });
  const tools = root.createDiv("zs-tools11");
  const url = zoteroLink(item);
  if (url) action(tools, t("go11"), () => window.open(url), p);
  const labels = versionLabels(item);
  item.files.forEach((f, i) =>
    action(
      tools,
      labels[i],
      () => {
        m.close();
        return p.open(item, { attachment: f.key });
      },
      p,
    ),
  );
  action(
    tools,
    t("insert"),
    () => {
      const v = p.note();
      if (!v) throw Error(t("openNote"));
      m.close();
      p.insert(v, item);
    },
    p,
  );
  action(tools, t("marks11"), () => highlights(p, item), p);
  action(tools, t("literature11"), () => literature(p, item), p);
  m.open();
}
function literature(p: ZotWrite, item: Item) {
  const modal = panel(p, t("literature11")),
    root = modal.contentEl,
    d = details(item);
  const source = cite(item.cite);
  const template = root.createEl("textarea", { attr: { rows: "6" } });
  template.value =
    p.settings.noteTemplate ||
    "# {{title}}\n\n{{authors}} · {{year}} · {{journal}}\n\n{{source}}\n\n{{abstract}}\n\n## " +
      t("notesTemplate") +
      "\n";
  root.createDiv({
    cls: "zs-meta",
    text: "{{title}} · {{authors}} · {{year}} · {{journal}} · {{source}} · {{abstract}}",
  });
  action(
    root,
    t("addMaterial"),
    async () => {
      const values: Record<string, string> = {
        title: esc(d.title),
        authors: esc(d.full),
        year: String(d.year || ""),
        journal: esc(d.source),
        source,
        abstract: esc(item.abstract || ""),
      };
      const text = template.value.replace(/\{\{(\w+)\}\}/g, (s, key: string) =>
        Object.hasOwn(values, key) ? values[key] : s,
      );
      insertText(
        p.note(),
        text + (text.includes(source) ? "" : "\n\n" + source),
      );
      p.settings.noteTemplate = template.value;
      await p.persist();
      modal.close();
    },
    p,
  );
  modal.open();
}
const colors = ["#ffd400", "#5fb236", "#2ea8e5", "#e56eee"];
const colorNames = ["yellow11", "green11", "blue11", "pink11"] as const;
function palette(
  root: HTMLElement,
  selected: string,
  choices: string[],
  all = false,
) {
  const select = root.createEl("select", {
    attr: { "aria-label": t("color11") },
  });
  if (all) select.createEl("option", { value: "", text: t("all11") });
  for (const c of new Set(choices)) {
    const index = colors.indexOf(c);
    select.createEl("option", {
      value: c,
      text: index >= 0 ? t(colorNames[index]) : c,
    });
  }
  select.value = selected;
  return select;
}
export function editHighlight(
  p: ZotWrite,
  mark: Highlight,
  after?: () => void,
) {
  const m = panel(p, t("annotate11")),
    root = m.contentEl;
  root.createEl("blockquote", { text: mark.body });
  const select = palette(root, mark.color, [...colors, mark.color]);
  const comment = root.createEl("textarea", {
    attr: { rows: "4" },
    placeholder: t("comment11"),
  });
  comment.value = mark.comment;
  if (mark.original && mark.original !== mark.comment)
    root.createDiv({
      text: t("external11") + " · " + mark.original,
      cls: "zs-meta",
    });
  root.createDiv({ cls: "zs-meta", text: t("annotationsHint") });
  action(
    root,
    t("save11"),
    async () => {
      const previous = p.settings.marks;
      const chosen = { ...mark, color: select.value, comment: comment.value };
      p.settings.marks = [...previous.filter((x) => x.id !== mark.id), chosen];
      try {
        await p.persist();
      } catch (e) {
        p.settings.marks = previous;
        throw e;
      }
      m.close();
      after?.();
      p.refreshMarks();
    },
    p,
  ).addClass("mod-cta");
  m.open();
}
export async function saveClip(p: ZotWrite, c: Clip) {
  const id =
    c.item.identity +
    "." +
    c.file.key +
    "." +
    [c.mark.digest || c.mark.pdfHash, c.mark.page, c.mark.selection].join("-");
  const existing = p.settings.marks.find((m) => m.id === id);
  if (existing) return editHighlight(p, existing);
  let locator = c.locator;
  if (c.mapped && c.range) {
    const doc = c.range.startContainer.ownerDocument!;
    const resolved = await resolveMap(
      c.mapped,
      c.file,
      c.item.files,
      async (f) => readMap(doc, await readHtml(f)),
      inspectPdf,
    );
    if ("hit" in resolved && resolved.hit) locator = resolved.hit.locator;
  }
  if (c.file.kind === "pdf" && c.mark.page) {
    const ix = await p.cache.get(c.file);
    const page = ix.pages[c.mark.page - 1];
    if (page) locator = printed(page, c.item.csl.page || "", ix.pages);
  }
  editHighlight(p, {
    id,
    identity: c.item.identity,
    color: colors[0],
    comment: "",
    body: c.file.kind === "html" ? c.body : esc(c.plain),
    mark: c.mark,
    locator,
  });
}
export function highlights(p: ZotWrite, item?: Item) {
  const m = panel(p, t("marks11")),
    root = m.contentEl;
  const items = p.catalog?.items || [],
    byId = new Map(items.map((a) => [a.identity, a]));
  const tools = root.createDiv("zs-tools11");
  const scope = tools.createEl("select");
  if (item)
    scope.createEl("option", { text: t("article"), value: item.identity });
  scope.createEl("option", { text: t("allMarks11"), value: "" });
  const marked = new Set(
    mergeMarks(items, p.settings.marks).map((m) => m.identity),
  );
  for (const a of items)
    if (marked.has(a.identity) && a.identity !== item?.identity)
      scope.createEl("option", {
        value: a.identity,
        text: details(a).title + " · " + a.library,
      });
  const color = palette(
    tools,
    "",
    [...colors, ...mergeMarks(items, p.settings.marks).map((x) => x.color)],
    true,
  );
  const search = root.createEl("input", {
    type: "search",
    placeholder: t("searchShort"),
  });
  const list = root.createDiv("zs-mark-list");
  const draw = () => {
    list.empty();
    const marks = mergeMarks(items, p.settings.marks).filter(
      (x) =>
        byId.has(x.identity) &&
        (!scope.value || x.identity === scope.value) &&
        (!color.value || x.color === color.value) &&
        [x.body, x.comment, byId.get(x.identity)?.search]
          .join(" ")
          .toLowerCase()
          .includes(search.value.toLowerCase()),
    );
    if (!marks.length) list.createDiv({ text: t("noAnnotations") });
    for (const a of marks) {
      const work = byId.get(a.identity)!;
      const block = list.createDiv("zs-mark11");
      block.style.borderInlineStartColor = a.color;
      block.createDiv({
        cls: "zs-meta",
        text: [
          a.imported ? t("external11") : t("local11"),
          details(work).title,
          a.locator,
        ]
          .filter(Boolean)
          .join(" · "),
      });
      if (a.body) block.createEl("p", { text: a.body });
      if (a.comment) block.createEl("strong", { text: a.comment });
      const buttons = block.createDiv("zs-tools11");
      action(
        buttons,
        t("source11"),
        () => {
          m.close();
          return p.open(work, a.mark);
        },
        p,
      );
      action(buttons, t("comment11"), () => editHighlight(p, a, draw), p);
      action(
        buttons,
        t("quote"),
        () => {
          const body = a.imported ? esc(a.body) : a.body;
          insertText(
            p.note(),
            (body ? mdQuote(body) + "\n\n" : "") +
              cite(
                work.cite,
                a.locator && validLocation(a.locator) ? a.locator : undefined,
              ) +
              " · [" +
              (work.files.find((f) => f.key === a.mark.attachment)?.kind ===
              "pdf"
                ? "PDF"
                : "HTML") +
              "](" +
              link(p.app.vault.getName(), work.key, a.mark) +
              ")" +
              (a.comment ? "\n\n" + esc(a.comment) : ""),
          );
          m.close();
        },
        p,
      );
      if (!a.imported || p.settings.marks.some((m) => m.id === a.id))
        action(
          buttons,
          a.imported ? t("resetMark") : t("remove11"),
          async () => {
            p.settings.marks = p.settings.marks.filter((x) => x.id !== a.id);
            await p.persist();
            draw();
            p.refreshMarks();
          },
          p,
        );
    }
  };
  scope.onchange = color.onchange = search.oninput = draw;
  draw();
  m.open();
}
export function syncPortable(p: ZotWrite) {
  const m = panel(p, t("snapshot11")),
    root = m.contentEl,
    v = p.app.vault;
  root.createEl("p", { text: t("syncHint11") });
  root.createDiv({ cls: "zs-meta", text: t("offlineHint") });
  const libs = Object.keys(p.catalog?.folders || {});
  const selected = new Set(
    p.settings.portableLibraries.filter((k) => libs.includes(k)),
  );
  for (const lib of libs) {
    const l = root.createEl("label", { cls: "zs-keep-links" });
    const check = l.createEl("input", { type: "checkbox" });
    check.checked = selected.has(lib);
    check.onchange = () => {
      if (check.checked) selected.add(lib);
      else selected.delete(lib);
    };
    l.createSpan({ text: lib });
  }
  const review = root.createDiv();
  action(
    root,
    t("saveCopy11"),
    async () => {
      if (!selected.size) throw Error(t("chooseLib"));
      review.empty();
      const saved = [...selected],
        file = v.getFileByPath(offlineFile),
        before = file ? await v.read(file) : "";
      const old = file ? readPortable(before) : [];
      const fresh = portableRows(
        (p.catalog?.items || []).filter((i) => selected.has(i.library)),
      );
      const choices = new Map<string, boolean>();
      const { conflicts } = reconcile(old, fresh);
      const commit = async () => {
        if (
          [...selected].length !== saved.length ||
          saved.some((k) => !selected.has(k))
        )
          throw Error(t("snapshotChanged"));
        const { rows } = reconcile(old, fresh, choices);
        const content =
          JSON.stringify({ version: 1, records: rows }, null, 2) + "\n";
        if (file)
          await v.process(file, (current) => {
            if (current !== before) throw Error(t("snapshotChanged"));
            return content;
          });
        else await v.create(offlineFile, content);
        p.settings.portableLibraries = saved;
        await p.persist();
        new Notice(offlineFile + " · " + rows.length);
        m.close();
      };
      if (!conflicts.length) return commit();
      review.createEl("h4", {
        text: t("conflicts11") + " · " + conflicts.length,
      });
      action(review, t("cancelEdit"), () => m.close(), p);
      for (const { old: previous, fresh: next } of conflicts) {
        const box = review.createEl("details");
        box.createEl("summary", {
          text: next.key + " · " + (next.data.title || ""),
        });
        box.createEl("pre", {
          text:
            JSON.stringify(previous.data, null, 2) +
            "\n→\n" +
            JSON.stringify(next.data, null, 2),
        });
        const d = box.createEl("select", { attr: { "aria-label": next.key } });
        d.createEl("option", { text: t("keep11"), value: "" });
        d.createEl("option", { text: t("use11"), value: "use" });
        d.onchange = () => {
          choices.set(next.key, !!d.value);
        };
      }
      action(review, t("applyEdit"), commit, p);
    },
    p,
  );
  m.open();
}
function showGraph(p: ZotWrite, items: Item[]) {
  const m = panel(p, t("graph11")),
    root = m.contentEl;
  const edges = graph(items, p.note()?.editor.getValue() || "");
  if (!edges.length) root.createEl("p", { text: t("noResults") });
  const ids = new Map<Item, number>();
  if (edges.length) {
    root.createDiv({ cls: "zs-meta", text: t("graphHint") });
    const nodes = [...new Set(edges.flatMap((edge) => [edge.a, edge.b]))];
    if (nodes.length <= 32) {
      const plot = root.createDiv("zs-network");
      const canvas = plot.createEl("canvas");
      canvas.width = canvas.height = 720;
      const c = canvas.getContext("2d")!;
      const coords = new Map(
        nodes.map((a, i) => {
          ids.set(a, i + 1);
          const angle = (i * 2 * Math.PI) / nodes.length - Math.PI / 2;
          const x = 360 + Math.cos(angle) * 320,
            y = 360 + Math.sin(angle) * 320;
          const button = action(
            plot,
            String(i + 1),
            () => articleCard(p, a),
            p,
          );
          button.title = details(a).title;
          button.setAttribute("aria-label", button.title);
          button.style.left = x / 7.2 + "%";
          button.style.top = y / 7.2 + "%";
          return [a, { x, y }];
        }),
      );
      const theme = root.ownerDocument.defaultView!.getComputedStyle(
        root.ownerDocument.body,
      );
      for (const { a, b, directed, explicit } of edges) {
        const x = coords.get(a)!,
          y = coords.get(b)!;
        const angle = Math.atan2(y.y - x.y, y.x - x.x);
        c.beginPath();
        c.setLineDash(explicit ? [] : [10, 8]);
        c.lineWidth = directed ? 5 : 3;
        c.strokeStyle =
          theme
            .getPropertyValue(
              directed ? "--interactive-accent" : "--text-muted",
            )
            .trim() || "#888";
        c.moveTo(x.x, x.y);
        c.lineTo(y.x, y.y);
        c.stroke();
        if (directed) {
          const tx = (x.x + y.x) / 2,
            ty = (x.y + y.y) / 2;
          c.beginPath();
          for (const delta of [-0.54, 0.54]) {
            c.moveTo(tx, ty);
            c.lineTo(
              tx - 19 * Math.cos(angle + delta),
              ty - 19 * Math.sin(angle + delta),
            );
          }
          c.stroke();
        }
      }
    }
  }
  for (const { a, b, explicit, directed } of edges) {
    const row = root.createDiv("zs-graph-line");
    action(
      row,
      (ids.has(a) ? ids.get(a) + " · " : "") + a.cite,
      () => articleCard(p, a),
      p,
    );
    row.createSpan({
      text: directed
        ? "→ " + t("cites11")
        : explicit
          ? "— " + t("related11")
          : "↔ " + t("together11"),
      cls: "zs-meta",
    });
    action(
      row,
      (ids.has(b) ? ids.get(b) + " · " : "") + b.cite,
      () => articleCard(p, b),
      p,
    );
  }
  m.open();
}
export function desk(p: ZotWrite, initial: Search) {
  const m = panel(p, t("desk")),
    root = m.contentEl;
  const bar = root.createDiv("zs-tools11");
  action(bar, t("allMarks11"), () => highlights(p), p);
  action(bar, t("snapshot11"), () => syncPortable(p), p);
  const search = { ...initial };
  const saved = root.createDiv("zs-tools11");
  const fields = root.createDiv("zs-fields11");
  const inputs = new Map<keyof Search, HTMLInputElement>();
  for (const [key, label] of [
    ["q", "searchShort"],
    ["tag", "tag11"],
    ["year", "year11"],
    ["journal", "journal11"],
  ] as const) {
    const el = fields.createEl("input", {
      type: "search",
      placeholder: t(label),
      attr: { "aria-label": t(label) },
    });
    inputs.set(key, el);
    el.value = search[key];
    el.oninput = () => {
      search[key] = el.value;
      draw();
    };
  }
  const scope = root.createDiv("zs-tools11");
  const name = scope.createEl("input", {
    type: "text",
    placeholder: t("filter11"),
  });
  const area = root.createDiv("zs-meta");
  const tools = root.createDiv("zs-tools11");
  const selected = new Set<Item>();
  const count = tools.createSpan();
  const list = root.createDiv("zs-mark-list");
  const choose = () => {
    count.setText(t("selectionLabel") + " · " + selected.size);
  };
  const draw = () => {
    list.empty();
    const catalog = p.catalog;
    if (!catalog) return;
    const items = collection(catalog, search);
    area.setText(
      [
        search.library || t("all"),
        catalog.folders[search.library]?.find((f) => f.path === search.path)
          ?.name,
        items.length,
      ]
        .filter((x) => x !== undefined)
        .join(" · "),
    );
    const more = (i: number) => {
      for (const item of items.slice(i, i + 40)) {
        const row = list.createDiv("zs-tools11");
        const check = row.createEl("input", {
          type: "checkbox",
          attr: { "aria-label": t("pick11") },
        });
        check.checked = selected.has(item);
        check.onchange = () => {
          if (check.checked) selected.add(item);
          else selected.delete(item);
          choose();
        };
        workInfo(row, item, () => articleCard(p, item));
      }
      if (items.length > i + 40) {
        const b = action(
          list,
          t("moreWorks"),
          () => {
            b.remove();
            more(i + 40);
          },
          p,
        );
      }
    };
    more(0);
    choose();
  };
  const redraw = () => {
    saved.empty();
    for (const entry of p.settings.searches) {
      action(
        saved,
        entry.name,
        () => {
          Object.assign(search, entry);
          name.value = entry.name;
          for (const [k, input] of inputs) input.value = String(search[k]);
          draw();
        },
        p,
      );
      action(
        saved,
        "×",
        async () => {
          p.settings.searches = p.settings.searches.filter((s) => s !== entry);
          await p.persist();
          redraw();
        },
        p,
      ).title = t("remove11") + " · " + entry.name;
    }
  };
  action(
    scope,
    t("saveSearch11"),
    async () => {
      const key = name.value.trim();
      if (!key || p.settings.searches.some((s) => s.name === key))
        throw Error(t("journalUsed"));
      p.settings.searches.push({ ...search, name: key });
      await p.persist();
      redraw();
    },
    p,
  );
  action(
    scope,
    t("all"),
    () => {
      search.library = "";
      search.path = "";
      draw();
    },
    p,
  );
  action(
    tools,
    t("compareWorks"),
    () => {
      if (selected.size < 2) throw Error(t("noSelection11"));
      insertText(p.note(), comparison([...selected]));
      m.close();
    },
    p,
  );
  action(
    tools,
    t("graph11"),
    () =>
      showGraph(
        p,
        selected.size ? [...selected] : collection(p.catalog!, search),
      ),
    p,
  );
  action(
    tools,
    t("clear11"),
    () => {
      selected.clear();
      draw();
    },
    p,
  );
  redraw();
  draw();
  const refresh = () => {
    for (const old of [...selected]) {
      selected.delete(old);
      const updated = p.catalog?.items.find((i) => i.identity === old.identity);
      if (updated) selected.add(updated);
    }
    draw();
  };
  p.researchViews.add(refresh);
  m.onClose = () => {
    p.researchViews.delete(refresh);
  };
  m.open();
}
