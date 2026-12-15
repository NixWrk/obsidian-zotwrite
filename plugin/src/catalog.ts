import { t } from "./i18n";
import { existsSync, readFileSync, statSync } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { homedir } from "node:os";
import { createHash } from "node:crypto";
import { parse } from "ini";

import type { Attachment, Item, Catalog } from "./model";
export const hash = (s: string | Buffer) =>
  createHash("sha256").update(s).digest("hex");
type Profile = {
  name: string;
  home: string;
  dir: string;
  linked: string;
  primary: boolean;
};
export function profiles(
  folder = path.join(process.env.APPDATA || homedir(), "Zotero", "Zotero"),
) {
  const sections: Record<string, unknown> = parse(
    readFileSync(path.join(folder, "profiles.ini"), "utf8").replace(
      /^\uFEFF/,
      "",
    ),
  );
  const result: Profile[] = [];
  for (const [k, p] of Object.entries(sections)) {
    if (
      !k.startsWith("Profile") ||
      !p ||
      typeof p !== "object" ||
      !("Path" in p) ||
      typeof p.Path !== "string" ||
      !p.Path
    )
      continue;
    const home = path.resolve(folder, p.Path),
      prefs = path.join(home, "prefs.js");
    const data: Record<string, unknown> = {};
    if (existsSync(prefs))
      for (const m of readFileSync(prefs, "utf8").matchAll(
        /^user_pref\("extensions\.zotero\.(dataDir|useDataDir|baseAttachmentPath)",\s*(.+)\);/gm,
      ))
        data[m[1]] = JSON.parse(m[2]);
    let dir = path.resolve(
      data.useDataDir === true &&
        typeof data.dataDir === "string" &&
        data.dataDir
        ? data.dataDir
        : path.join(homedir(), "Zotero"),
    );
    if (
      !existsSync(path.join(dir, "zotero.sqlite")) &&
      existsSync(path.join(home, "zotero.sqlite"))
    )
      dir = home;
    if (!result.some((p) => p.dir === dir))
      result.push({
        name: "Name" in p && typeof p.Name === "string" ? p.Name : k,
        dir,
        home,
        linked:
          typeof data.baseAttachmentPath === "string"
            ? data.baseAttachmentPath
            : "",
        primary: "Default" in p && p.Default === "1",
      });
  }
  return result.sort((a, b) => Number(b.primary) - Number(a.primary));
}
// External paths come from the local Zotero profile and catalog. Views and
// protocol handlers select attachments by key, never by a supplied file path.
function attachmentKind(file: string) {
  if (!path.isAbsolute(file) || /^[/\\]{2}/.test(file) || file.includes("\0"))
    return;
  if (
    process.platform === "win32" &&
    (!/^[a-z]:[/\\]/i.test(file) || file.slice(2).includes(":"))
  )
    return;
  if (/\.pdf$/i.test(file)) return "pdf";
  if (/\.x?html?$/i.test(file)) return "html";
}
function attachmentPath(file: Attachment, kind: Attachment["kind"]) {
  if (file.kind !== kind || attachmentKind(file.path) !== kind)
    throw Error(t("unavailableAttachment"));
  return file.path;
}
export async function readHtml(file: Attachment) {
  return readFile(attachmentPath(file, "html"), "utf8");
}
export async function readPdf(file: Attachment) {
  return readFile(attachmentPath(file, "pdf"));
}
export async function pdfStat(file: Attachment) {
  return stat(attachmentPath(file, "pdf"));
}
export async function* installedStyles() {
  let roots: Profile[];
  try {
    roots = profiles();
  } catch {
    return;
  }
  for (const p of roots) {
    const folder = path.join(p.dir, "styles");
    for (const name of await readdir(folder).catch(() => [])) {
      if (!/^[a-z0-9][a-z0-9._-]*\.csl$/i.test(name)) continue;
      const file = path.join(folder, name);
      yield {
        key: "zotero:" + name.slice(0, -4),
        read: () => readFile(file, "utf8"),
      };
    }
  }
}
function fingerprint(db: string) {
  return ["", "-wal", "-journal"]
    .map((ext) => {
      const s = statSync(db + ext, { throwIfNoEntry: false });
      return s ? [s.size, s.mtimeMs].join(":") : "";
    })
    .join("|");
}
// Apply only committed, checksum-valid SQLite WAL frames to an in-memory copy.
export function snapshot(db: Buffer, wal: Buffer) {
  if (db.toString("ascii", 0, 15) !== "SQLite format 3") throw Error("SQLite");
  if (wal.length >= 32) {
    const magic = wal.readUInt32BE(),
      size = wal.readUInt32BE(8);
    if (
      ![0x377f0682, 0x377f0683].includes(magic) ||
      size < 512 ||
      size > 65536 ||
      size !== (db.readUInt16BE(16) === 1 ? 65536 : db.readUInt16BE(16))
    )
      throw Error("WAL format");
    const word =
      magic === 0x377f0682
        ? wal.readUInt32LE.bind(wal)
        : wal.readUInt32BE.bind(wal);
    let a = 0,
      b = 0;
    function sum(pos: number, length: number) {
      for (let i = pos; i < pos + length; i += 8) {
        a = (a + word(i) + b) >>> 0;
        b = (b + word(i + 4) + a) >>> 0;
      }
    }
    sum(0, 24);
    if (a !== wal.readUInt32BE(24) || b !== wal.readUInt32BE(28))
      throw Error("WAL header");
    let end = 0,
      pages = 0;
    for (let i = 32; i + 24 + size <= wal.length; i += size + 24) {
      if (!wal.subarray(16, 24).equals(wal.subarray(i + 8, i + 16))) break;
      sum(i, 8);
      sum(i + 24, size);
      if (a !== wal.readUInt32BE(i + 16) || b !== wal.readUInt32BE(i + 20))
        break;
      if (wal.readUInt32BE(i + 4)) {
        end = i;
        pages = wal.readUInt32BE(i + 4);
      }
    }
    if (end) {
      if (pages * size > db.length + wal.length) throw Error("WAL size");
      const buf = Buffer.alloc(pages * size);
      db.copy(buf);
      for (let i = 32; i <= end; i += 24 + size) {
        const n = wal.readUInt32BE(i);
        if (n && n <= pages)
          wal.copy(buf, (n - 1) * size, i + 24, i + 24 + size);
      }
      db = buf;
    }
  }
  db[18] = db[19] = 1;
  return db;
}
function readDb(file: string) {
  const before = fingerprint(file);
  if (existsSync(file + "-journal")) throw Error(t("busy"));
  const db = readFileSync(file),
    wal = existsSync(file + "-wal")
      ? readFileSync(file + "-wal")
      : Buffer.alloc(0);
  if (before !== fingerprint(file)) throw Error(t("dbChanged"));
  return snapshot(db, wal);
}
const fields: Record<string, string> = {
  publicationTitle: "container-title",
  bookTitle: "container-title",
  proceedingsTitle: "container-title",
  websiteTitle: "container-title",
  publisher: "publisher",
  place: "publisher-place",
  volume: "volume",
  issue: "issue",
  edition: "edition",
  pages: "page",
  numPages: "number-of-pages",
  DOI: "DOI",
  ISBN: "ISBN",
  ISSN: "ISSN",
  url: "URL",
  language: "language",
  title: "title",
  university: "publisher",
  institution: "publisher",
  series: "collection-title",
};
const types: Record<string, string> = {
  journalArticle: "article-journal",
  conferencePaper: "paper-conference",
  bookSection: "chapter",
  webpage: "webpage",
  book: "book",
  report: "report",
  thesis: "thesis",
  preprint: "article",
  magazineArticle: "article-magazine",
  newspaperArticle: "article-newspaper",
  patent: "patent",
  dataset: "dataset",
};
// Result tuples follow the fixed SELECT list in scan, in worker request order.
export type CatalogRows = [
  [string][],
  [string, string | number][],
  [number, string, string | null, number | null][],
  [number, string, number | null, number][],
  [number, string, number, string][],
  [number, string, string | number | null][],
  [number, string, string, string, number][],
  [number, number][],
  [number | null, string, number, number, string | null][],
];
export async function scan(
  query: (db: Buffer, sql: string[]) => Promise<CatalogRows>,
  previous = "",
  preferred = "",
  folder?: string,
): Promise<Catalog | null> {
  const ps = profiles(folder);
  const stamp = hash(
    JSON.stringify(
      ps.map((p) => [p, fingerprint(path.join(p.dir, "zotero.sqlite"))]),
    ),
  );
  if (stamp === previous) return null;

  const result: Catalog = {
    stamp,
    items: [],
    folders: Object.create(null) as Catalog["folders"],
    profile: "",
    errors: [],
  };
  if (preferred)
    ps.sort(
      (a, b) => Number(b.dir === preferred) - Number(a.dir === preferred),
    );
  const used = new Set<string>();
  for (const p of ps) {
    try {
      const rows = await query(readDb(path.join(p.dir, "zotero.sqlite")), [
        "pragma quick_check",
        "select key,value from settings where setting='account' and key in ('userID','localUserKey')",
        "select libraryID,type,groups.name,groupID from libraries left join groups using(libraryID) where type in ('user','group')",
        "select collectionID,collectionName,parentCollectionID,libraryID from collections where collectionID not in (select collectionID from deletedCollections)",
        "select itemID,key,libraryID,typeName from items join itemTypes using(itemTypeID) where typeName not in ('note','annotation','attachment') and itemID not in (select itemID from deletedItems) order by itemID",
        "select itemID,fieldName,value from itemData join fieldsCombined using(fieldID) join itemDataValues using(valueID) where fieldName not in ('abstractNote','extra')",
        "select itemID,creatorType,firstName,lastName,fieldMode from itemCreators join creators using(creatorID) join creatorTypes using(creatorTypeID) order by itemID,orderIndex",
        "select itemID,collectionID from collectionItems",
        "select parentItemID,key,libraryID,linkMode,path from itemAttachments join items using(itemID) where itemID not in (select itemID from deletedItems)",
      ]);
      if (rows[0][0]?.[0] !== "ok") throw Error("SQLite integrity");
      const account = Object.fromEntries(rows[1].map(([k, v]) => [k, v]));
      const libs = rows[2];
      const prefix = new Map<number, string>(),
        labels = new Map<number, string>(),
        uris = new Map<number, string>();
      for (const [id, type, name, group] of libs) {
        const isPrimary =
          type === "user" &&
          (preferred ? p.dir === preferred : !result.profile);
        if (isPrimary) result.primary = p.dir;
        const suffix = isPrimary
          ? ""
          : "g" +
            (1000000000 + parseInt(hash(p.dir + "|" + id).slice(0, 7), 16));
        const personal = /^(?:default(?:-release)?|default profile)$/i.test(
          p.name,
        )
          ? t("myLibrary")
          : p.name;
        const base = name
          ? ps.length > 1
            ? personal + " · " + name
            : name
          : personal;
        let label = base;
        for (let i = 2; Object.hasOwn(result.folders, label); i++)
          label = base + " (" + i + ")";
        prefix.set(id, suffix);
        labels.set(id, label);
        result.folders[label] = [];
        const user =
          account.userID ||
          (account.localUserKey ? "local/" + account.localUserKey : "");
        uris.set(id, group ? "groups/" + group : user ? "users/" + user : "");
      }
      const folders = new Map(rows[3].map(([id, ...v]) => [id, v]));
      const paths = new Map<number, string>();
      const folderNames = new Map<string, string>();
      for (const [id, [, , lid]] of folders) {
        const parts: string[] = [],
          names: string[] = [],
          seen = new Set();
        let cur: number | null = id;
        while (cur && folders.has(cur) && !seen.has(cur)) {
          seen.add(cur);
          const [name, parent, library]: [string, number | null, number] =
            folders.get(cur)!;
          if (library !== lid) break;
          parts.unshift(String(cur));
          names.unshift(name);
          cur = parent;
        }
        const label = parts.join(" / ");
        paths.set(id, label);
        folderNames.set(label, names.join(" / "));
        result.folders[labels.get(lid)!]?.push({
          path: label,
          name: names.at(-1)!,
        });
      }
      const items = new Map<number, Item>();
      for (const [id, k, lid, type] of rows[4]) {
        if (!prefix.has(lid)) continue;
        const key = k + prefix.get(lid),
          identity = hash(p.dir + "|" + lid + "|" + k).slice(0, 24);
        const uri = uris.get(lid)
          ? "http://zotero.org/" + uris.get(lid) + "/items/" + k
          : "";
        items.set(id, {
          key,
          id,
          uri,
          identity,
          library: labels.get(lid)!,
          folders: [],
          files: [],
          csl: { type: types[type] || "article" },
          aliases: [],
          cite: "",
          raw: "",
          search: "",
        });
      }
      for (const [id, f, v] of rows[5]) {
        const a = items.get(id);
        if (!a || !v) continue;
        if (Object.hasOwn(fields, f)) a.csl[fields[f]] = String(v);
        if (f === "citationKey") a.raw = String(v);
        if (f === "date") {
          const y = String(v).match(/\b[12]\d{3}\b/);
          if (y) a.csl.issued = { "date-parts": [[Number(y[0])]] };
        }
      }
      for (const [id, role, first, last, mode] of rows[6]) {
        const a = items.get(id);
        if (!a) continue;
        if (
          role !== "inventor" &&
          role !== "bookAuthor" &&
          role !== "editor" &&
          role !== "translator" &&
          role !== "author"
        )
          continue;
        const field =
          role === "inventor"
            ? "author"
            : role === "bookAuthor"
              ? "container-author"
              : role;
        (a.csl[field] ??= []).push(
          mode ? { literal: last } : { family: last, given: first },
        );
      }
      for (const [id, folder] of rows[7])
        if (paths.has(folder)) items.get(id)?.folders.push(paths.get(folder)!);
      for (const [id, k, lid, mode, raw] of rows[8]) {
        const a = id === null ? undefined : items.get(id);
        if (!a || !raw || !/\.(pdf|x?html?)$/i.test(raw)) continue;
        let dest = "";
        if (
          (mode === 0 || mode === 1) &&
          raw.startsWith("storage:") &&
          path.basename(raw.slice(8)) === raw.slice(8) &&
          /^[A-Z\d]{8}$/.test(k)
        )
          dest = path.join(p.dir, "storage", k, raw.slice(8));
        if (mode === 2) {
          if (!raw.startsWith("attachments:")) dest = raw;
          else if (p.linked) {
            const resolved = path.resolve(p.linked, raw.slice(12));
            const relative = path.relative(p.linked, resolved);
            if (
              !relative.startsWith(".." + path.sep) &&
              !path.isAbsolute(relative)
            )
              dest = resolved;
          }
        }
        const kind = attachmentKind(dest);
        if (!kind || !existsSync(dest)) continue;
        a.files.push({
          key: k + prefix.get(lid),
          path: dest,
          kind,
          lang: dest.match(/\[(RU|EN) HTML\]/i)?.[1]?.toUpperCase() || "",
        });
      }
      for (const a of items.values()) {
        const raw = /^[\p{L}\d_][\p{L}\d_.:-]*[\p{L}\d]$/u.test(a.raw)
          ? a.raw
          : "z" + a.key;
        let key = used.has(raw) ? raw + "-" + a.key : raw;
        while (used.has(key)) key += "x";
        used.add(key);
        a.csl.id = a.cite = key;
        a.search = [
          a.library,
          ...a.folders.map((f) => folderNames.get(f)),
          a.csl["container-title"],
          key,
          a.csl.title,
          a.csl.DOI,
          ...(a.csl.author ?? a.csl.editor ?? []).flatMap((c) => [
            c.literal,
            c.given,
            c.family,
          ]),
          a.csl.issued?.["date-parts"][0][0],
        ]
          .join(" ")
          .toLowerCase();
        result.items.push(a);
      }
      result.profile ||= p.home;
    } catch (e) {
      result.errors.push(p.name + " · " + String(e));
    }
  }
  if (!result.profile)
    throw Error(result.errors.join("\n") || t("noLibraries"));
  return result;
}
