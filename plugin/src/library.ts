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
  if (scope.library)
    out.sort((a, b) =>
      String(a.item.csl.title || a.item.cite).localeCompare(
        String(b.item.csl.title || b.item.cite),
        language,
        { numeric: true },
      ),
    );
  return out;
}
export function collectionTree(catalog: Catalog) {
  const libraries = new Map<string, Branch>();
  for (const [lib, folders] of Object.entries(catalog.folders)) {
    const root = branch(lib, "");
    libraries.set(lib, root);
    for (const path of [...folders].sort((a, b) =>
      a.localeCompare(b, language, { numeric: true }),
    )) {
      let node = root;
      for (const name of path.split(" / ")) {
        if (!node.children.has(name))
          node.children.set(
            name,
            branch(name, node.path ? node.path + " / " + name : name),
          );
        node = node.children.get(name)!;
      }
    }
  }
  for (const item of catalog.items) {
    const root = libraries.get(item.library);
    if (!root) continue;
    const visited = new Set([root]);
    for (const f of item.folders) {
      let node = root;
      for (const name of f.split(" / ")) {
        const child = node.children.get(name);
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
