import { parse, type DefaultTreeAdapterMap } from "parse5";

// Parse as data. Browser HTML parsers can initiate subresource requests even
// before an article is displayed. Only reconstruct inert, known elements.
const tags = new Set(
  "article main header section div p span h1 h2 h3 h4 h5 h6 strong em b i blockquote small br sub sup table caption thead tbody tr th td ul ol li pre code figure figcaption dl dt dd hr".split(
    " ",
  ),
);
const extra = new Set(["html", "body", "img", "a", "math", "annotation"]);
const skip = new Set(
  "script style noscript iframe object embed form button nav footer head title template svg audio video canvas link meta select textarea".split(
    " ",
  ),
);
const attrs = new Set(
  "id lang class hidden aria-hidden alt encoding rowspan colspan data-tex data-latex data-z2m-tex data-z2m-block-id data-z2m-pdf-status data-z2m-pdf-spans data-z2m-map-version data-z2m-document-id data-z2m-source-pdf-sha256".split(
    " ",
  ),
);
export function articleNode<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
): HTMLElementTagNameMap[K] {
  return doc.createElementNS(
    "http://www.w3.org/1999/xhtml",
    tag,
  ) as HTMLElementTagNameMap[K];
}
export function displayTag(name: string) {
  return tags.has(name) ? (name as keyof HTMLElementTagNameMap) : "span";
}
export function parseArticle(doc: Document, source: string) {
  const inert = doc.implementation.createHTMLDocument("");
  const root = inert.documentElement;
  function copy(
    node: DefaultTreeAdapterMap["childNode"],
    parent: HTMLElement,
    depth: number,
  ) {
    if ("value" in node) {
      parent.append(node.value);
      return;
    }
    if (!("tagName" in node) || skip.has(node.tagName) || depth > 256) return;
    const tag = node.tagName;
    const el =
      tag === "html"
        ? root
        : tag === "body"
          ? inert.body
          : articleNode(
              inert,
              (extra.has(tag)
                ? tag
                : displayTag(tag)) as keyof HTMLElementTagNameMap,
            );
    for (const { name, value } of node.attrs) {
      if (attrs.has(name)) el.setAttribute(name, value);
      if (name === "style" && /(?:^|;)\s*display\s*:\s*none/i.test(value))
        el.hidden = true;
      if (name === "name" && tag === "a") el.dataset.anchor = value;
      if (name === "href" && tag === "a" && value.includes("#"))
        el.setAttribute("href", value.slice(value.indexOf("#")));
      if (name === "src" && tag === "img" && /^data:image\//i.test(value))
        el.dataset.image = value;
    }
    if (tag !== "html" && tag !== "body") parent.append(el);
    for (const child of node.childNodes) copy(child, el, depth + 1);
  }
  for (const node of parse(source).childNodes) copy(node, root, 0);
  return inert;
}
