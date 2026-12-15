import { parseFragment, type DefaultTreeAdapterMap } from "parse5";
import { clean, type Item } from "./model";
import { t } from "./i18n";

// Only display text. Leave original rich CSL fields intact for citation styles.
function plain(raw?: string) {
  if (!raw) return "";
  function extract(
    node: DefaultTreeAdapterMap["childNode"],
    depth = 0,
  ): string {
    if (depth > 128) return "";
    if ("value" in node) return node.value;
    if (
      !("tagName" in node) ||
      ["script", "style", "template"].includes(node.tagName)
    )
      return "";
    if (node.tagName === "br") return " ";
    return node.childNodes.map((child) => extract(child, depth + 1)).join("");
  }
  const value = clean(
    (/[<&]/.test(raw)
      ? parseFragment(raw)
          .childNodes.map((child) => extract(child))
          .join("")
      : raw
    ).replace(/[\u200B\uFEFF]/gu, ""),
  );
  return /^(?:n\/a|undefined|null|[-–—]+)$/i.test(value) ? "" : value;
}
export function cslTitle(item: Item) {
  return plain(item.csl.title) || t("noTitle");
}
export function details(item: Item) {
  const c = item.csl;
  const authors = (c.author?.length ? c.author : (c.editor ?? []))
    .map((a) => {
      const family = plain(a.family),
        given = plain(a.given);
      const initials = given
        .split(/[\s-]+/)
        .filter(Boolean)
        .map((s) => Array.from(s)[0] + ".")
        .join(" ");
      return (
        plain(a.literal) ||
        (family ? [family, initials].filter(Boolean).join(" ") : given)
      );
    })
    .filter(Boolean);
  const title = cslTitle(item);
  const source = plain(c["container-title"]);
  return {
    title,
    authors:
      authors.slice(0, 3).join(", ") +
      (authors.length > 3 ? t("moreAuthors") : ""),
    full: authors.join(", "),
    year: c.issued?.["date-parts"]?.[0]?.[0],
    source: source !== title ? source : "",
  };
}
export function workInfo(parent: HTMLElement, item: Item, open?: () => void) {
  const { title, authors, full, year, source } = details(item);
  const box = parent.createDiv("zs-work");
  if (open) {
    const b = box.createEl("button", {
      cls: "zs-title",
      text: title,
      attr: { title, type: "button" },
    });
    b.onclick = open;
  } else box.createDiv({ cls: "zs-title", text: title, attr: { title } });
  if (authors)
    box.createDiv({ cls: "zs-authors", text: authors, attr: { title: full } });
  if (year || source) {
    const meta = box.createDiv("zs-publication");
    if (year) meta.createSpan({ cls: "zs-year", text: String(year) });
    if (source)
      meta.createSpan({
        cls: "zs-journal",
        text: source,
        attr: { title: source },
      });
  }
  return box;
}
