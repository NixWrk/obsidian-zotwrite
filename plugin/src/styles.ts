import { styleInfo, localStyleId, inheritStyle } from "./dependent";
import { asset } from "./assets";
import { t } from "./i18n";
import { TFile, normalizePath, type App } from "obsidian";
import { installedStyles } from "./catalog";

type LocalStyle = { name: string; read: () => Promise<string> };
export const baseStyle = "builtin:gost";
export const baseLabel = () => t("gost");
export function styleName(xml: string) {
  const title = /<title(?:\s[^>]*)?>([^<]+)<\/title>/i.exec(xml)?.[1];
  return title?.trim().replace(/&amp;/g, "&");
}
export class Styles {
  local = new Map<string, LocalStyle>();
  cache = new Map<string, Promise<string>>();
  constructor(private app: App) {}
  private parents = new Map<string, () => Promise<string>>();
  async discover() {
    const next = new Map<string, LocalStyle>();
    const parents = new Map<string, () => Promise<string>>();
    for await (const { key, read, hidden } of installedStyles()) {
      const xml = await read().catch(() => "");
      if (!xml) continue;
      const info = styleInfo(xml);
      if (!info) continue;
      if (info.independent && info.id && !parents.has(localStyleId(info.id)))
        parents.set(localStyleId(info.id), read);
      if (hidden || next.has(key) || (!info.independent && !info.parent))
        continue;
      next.set(key, {
        name: styleName(xml) || key.slice("zotero:".length),
        read,
      });
    }
    this.parents = parents;
    this.local = next;
    this.cache.clear();
  }
  private async resolve(xml: string) {
    const info = styleInfo(xml);
    if (!info?.parent || info.independent) return xml;
    const read = this.parents.get(localStyleId(info.parent));
    const result = read && inheritStyle(xml, await read());
    if (!result) throw Error(t("styleError") + info.parent);
    return result;
  }
  choices() {
    const out = new Map([[baseStyle, baseLabel()]]);
    for (const [key, entry] of this.local)
      out.set(key, "Zotero · " + entry.name);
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
    if (key === baseStyle) return asset("default.csl").toString("utf8");
    const installed = this.local.get(key);
    if (installed) return this.resolve(await installed.read());
    const f = this.app.vault.getAbstractFileByPath(normalizePath(key));
    if (f instanceof TFile && f.extension === "csl")
      return this.resolve(await this.app.vault.read(f));
    throw Error(t("styleError") + key);
  }
}
