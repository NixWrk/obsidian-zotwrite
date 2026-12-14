import { TFile, normalizePath, type App } from "obsidian";
import { promises as fs } from "node:fs";
import { join } from "node:path";
import { profiles } from "./catalog";

export const baseStyle = "builtin:gost";
export const baseLabel = "ГОСТ Р 7.0.5–2008 · числовой";
export function styleName(xml: string) {
  const title = /<title(?:\s[^>]*)?>([^<]+)<\/title>/i.exec(xml)?.[1];
  return title?.trim().replace(/&amp;/g, "&");
}
export class Styles {
  local = new Map<string, { name: string; path: string }>();
  cache = new Map<string, Promise<string>>();
  constructor(
    private app: App,
    private dir: string,
  ) {}
  async discover() {
    // Only enumerate CSL documents inside registered Zotero style directories.
    const next = new Map<string, { name: string; path: string }>();
    let roots: ReturnType<typeof profiles> = [];
    try {
      roots = profiles();
    } catch {
      /* A vault can also supply standalone CSL. */
    }
    for (const p of roots) {
      const folder = join(p.dir, "styles");
      for (const name of await fs.readdir(folder).catch(() => [])) {
        if (!name.match(/^[a-z0-9][a-z0-9._-]*\.csl$/i)) continue;
        const key = "zotero:" + name.slice(0, -4),
          path = join(folder, name);
        if (next.has(key)) continue;
        const xml = await fs.readFile(path, "utf8").catch(() => "");
        if (!/<citation\b/i.test(xml)) continue;
        next.set(key, { name: styleName(xml) || name, path });
      }
    }
    this.local = next;
  }
  choices() {
    const out = new Map([[baseStyle, baseLabel]]);
    for (const [key, entry] of this.local)
      out.set(key, "Zotero · " + entry.name);
    for (const f of this.app.vault
      .getFiles()
      .filter((f) => f.extension === "csl"))
      out.set(f.path, f.path);
    return out;
  }
  load(key: string) {
    key = key || baseStyle;
    const existing = this.cache.get(key);
    if (existing) return existing;
    const req = this.read(key);
    this.cache.set(key, req);
    return req;
  }
  async read(key: string) {
    if (key === baseStyle)
      return fs.readFile(join(this.dir, "default.csl"), "utf8");
    const installed = this.local.get(key);
    if (installed) return fs.readFile(installed.path, "utf8");
    const f = this.app.vault.getAbstractFileByPath(normalizePath(key));
    if (f instanceof TFile && f.extension === "csl")
      return this.app.vault.read(f);
    throw Error("Стиль CSL недоступен · " + key);
  }
}
