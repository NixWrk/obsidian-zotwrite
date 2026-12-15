import { language } from "./i18n";
import type { Item, Catalog, Attachment } from "./model";

export type Choice = { item: Item; file?: Attachment; files?: Attachment[] };
export type Scope = { library: string; path: string; direct: boolean };
export const allWorks = (): Scope => ({ library: "", path: "", direct: false });
export function queryLibrary(catalog: Catalog, scope: Scope, q: string) {
  const words = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const kinds = words.filter((w) => w === "pdf" || w === "html");
  const terms = words.filter((w) => w !== "pdf" && w !== "html");
  const out: Choice[] = [];
  for (const item of catalog.items) {
    if (scope.library && scope.library !== item.library) continue;
    if (
      scope.path &&
      !item.folders.some(
        (f) =>
          f === scope.path ||
          (!scope.direct && f.startsWith(scope.path + " / ")),
      )
    )
      continue;
    if (!terms.every((w) => item.search.includes(w))) continue;
    const files = item.files.filter(
      (f) => !kinds.length || kinds.includes(f.kind),
    );
    if (files.length || !kinds.length)
      out.push({ item, file: files[0], files });
  }
  if (scope.library) {
    const collator = new Intl.Collator(language, { numeric: true });
    out.sort((a, b) =>
      collator.compare(a.item.csl.title || "", b.item.csl.title || ""),
    );
  }
  return out;
}
export function collectionTree(catalog: Catalog) {
  const libraries = new Map<string, Branch>();
  for (const [lib, folders] of Object.entries(catalog.folders)) {
    const root = branch(lib, "");
    libraries.set(lib, root);
    const nodes = new Map<string, Branch>([["", root]]);
    const order = new Intl.Collator(language, { numeric: true });
    for (const { path, name } of folders) nodes.set(path, branch(name, path));
    for (const { path } of [...folders].sort((a, b) =>
      order.compare(a.name, b.name),
    )) {
      const parts = path.split(" / ");
      const id = parts.pop()!;
      const parent = nodes.get(parts.join(" / "));
      parent?.children.set(id, nodes.get(path)!);
    }
  }
  for (const item of catalog.items) {
    const root = libraries.get(item.library);
    if (!root) continue;
    const visited = new Set([root]);
    for (const f of item.folders) {
      let node = root;
      for (const id of f.split(" / ")) {
        const child = node.children.get(id);
        if (!child) break;
        node = child;
        visited.add(node);
      }
    }
    for (const node of visited) node.count++;
  }
  return libraries;
}
export type Branch = {
  name: string;
  path: string;
  children: Map<string, Branch>;
  count: number;
};
function branch(name: string, path: string): Branch {
  return { name, path, children: new Map(), count: 0 };
}
