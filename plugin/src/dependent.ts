// Resolve CSL links against installed metadata only. Never fetch a URL or build a file path from it.
export function styleInfo(xml: string) {
  const root = new DOMParser().parseFromString(
    xml,
    "application/xml",
  ).documentElement;
  if (root.localName !== "style") return;
  const info = Array.from(root.children).find((e) => e.localName === "info");
  const id = info?.querySelector("id")?.textContent?.trim();
  const parent = info
    ?.querySelector('link[rel="independent-parent"]')
    ?.getAttribute("href")
    ?.trim();
  return {
    root,
    id,
    parent,
    independent: Array.from(root.children).some(
      (e) => e.localName === "citation",
    ),
  };
}
export function localStyleId(uri: string) {
  return uri.replace(/^https?:\/\/www\.zotero\.org\/styles\//i, "zotero:");
}
export function inheritStyle(child: string, parent: string) {
  const c = styleInfo(child),
    p = styleInfo(parent);
  if (
    !c?.id ||
    !c.parent ||
    !p?.independent ||
    !p.id ||
    localStyleId(p.id) !== localStyleId(c.parent)
  )
    return;
  const info = p.root.querySelector("info"),
    childInfo = c.root.querySelector("info");
  if (!info || !childInfo) return;
  // Retain the parent's formatting and independent structure, but use the journal's identity.
  for (const name of ["title", "id"]) {
    const value = childInfo.querySelector(name)?.textContent;
    const dest = info.querySelector(name);
    if (value && dest) dest.textContent = value;
  }
  info.querySelector('link[rel="self"]')?.setAttribute("href", c.id);
  const locale = c.root.getAttribute("default-locale");
  if (locale) p.root.setAttribute("default-locale", locale);
  return new XMLSerializer().serializeToString(p.root);
}
