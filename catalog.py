"""Build a disposable ZotLit read model. Source connections are strictly read-only."""
from configparser import ConfigParser
from contextlib import closing, ExitStack
from dataclasses import dataclass
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import sqlite3
import tempfile
import shutil
import time

from paths import SETUP

ROOT = SETUP / "zotlit-catalog"
INDEX = ROOT / "zotero.sqlite"
FORMAT = 5

@dataclass
class Profile:
    name: str
    home: Path
    data: Path
    linked: str
    default: bool

def profiles():
    folder = Path(os.environ["APPDATA"]) / "Zotero/Zotero"
    cfg = ConfigParser(interpolation=None)
    cfg.read(folder / "profiles.ini", encoding="utf-8-sig")
    seen = set()
    for name in cfg.sections():
        if not name.startswith("Profile"):
            continue
        row = cfg[name]
        home = (folder / row["Path"]).resolve()
        prefs = {}
        if (home / "prefs.js").is_file():
            for line in (home / "prefs.js").read_text(encoding="utf-8", errors="replace").splitlines():
                match = re.fullmatch(r'user_pref\("extensions\.zotero\.(dataDir|useDataDir|baseAttachmentPath)",\s*(.+)\);', line)
                if match:
                    prefs[match[1]] = json.loads(match[2])
        data = Path(prefs["dataDir"]) if prefs.get("useDataDir") and prefs.get("dataDir") else Path.home() / "Zotero"
        if not (data / "zotero.sqlite").is_file() and (home / "zotero.sqlite").is_file():
            data = home
        data = data.resolve()
        if data not in seen and (data / "zotero.sqlite").is_file():
            seen.add(data)
            yield Profile(row["Name"], home, data, prefs.get("baseAttachmentPath"), row.get("Default") == "1")

def open_source(profile,stack):
    source = profile.data / "zotero.sqlite"
    db = sqlite3.connect(source.as_uri() + "?mode=ro", uri=True, timeout=0.25)
    try:
        db.execute("select 1 from libraries").fetchone()
    except sqlite3.OperationalError:
        db.close()
        # Zotero can hold SQLite in exclusive mode. Read a stable local copy
        # including its WAL. Never use immutable=1 against a live database.
        for _ in range(3):
            folder=Path(stack.enter_context(tempfile.TemporaryDirectory(dir=ROOT)))
            before=stamp([profile])
            shutil.copyfile(source,folder / source.name)
            wal=source.with_name("zotero.sqlite-wal")
            if wal.exists():
                shutil.copyfile(wal,folder / wal.name)
            if stamp([profile])==before and not source.with_name("zotero.sqlite-journal").exists():
                db=sqlite3.connect(folder / source.name)
                if db.execute("pragma quick_check").fetchone()[0]=="ok":
                    break
                db.close()
            time.sleep(.15)
        else:
            raise sqlite3.OperationalError("Database changing during snapshot")
    db.execute("PRAGMA query_only=ON")
    db.execute("BEGIN")
    db.row_factory = sqlite3.Row
    return db

def stamp(sources):
    def info(f):
        stat = f.stat() if f.exists() else None
        return [stat.st_mtime_ns, stat.st_size] if stat else None
    return [FORMAT, *[[p.name, str(p.data), p.linked, info(p.data / "zotero.sqlite"),
                      info(p.data / "zotero.sqlite-wal")] for p in sources]]

def publish(path, text):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False, mode="w", encoding="utf-8") as tmp:
        tmp.write(text)
    os.replace(tmp.name, path)

def gid(profile, library):
    return 1000000000 + int(sha256(f"{profile.data}|{library}".encode()).hexdigest()[:7], 16)

def attachment_path(p, row):
    raw = row["path"] or ""
    if row["linkMode"] in (0, 1) and raw.startswith("storage:"):
        name = raw[8:]
        if not name or Path(name).name != name or not re.fullmatch("[A-Z0-9]{8}", row["key"]):
            return
        path = p.data / "storage" / row["key"] / name
    elif row["linkMode"] == 2:
        if raw.startswith("attachments:"):
            if not p.linked:
                return
            path = Path(p.linked) / raw[12:]
        else:
            path = Path(raw)
    else:
        return
    if path.is_absolute() and path.suffix.lower() in (".pdf",".html",".htm",".xhtml") and path.is_file():
        return path

def init(out, src):
    # Reuse schema declarations and field dictionaries only. No account data,
    # credentials, sync cache, full texts, annotations, notes or triggers.
    for sql, in src.execute("select sql from sqlite_master where type='table' and name not like 'sqlite_%'"):
        out.execute(sql)
    for table in ("fields","fieldsCombined","creatorTypes","itemTypes","itemTypesCombined",
                  "itemTypeCreatorTypes","baseFieldMappings","baseFieldMappingsCombined",
                  "itemTypeFields","itemTypeFieldsCombined","fieldFormats"):
        rows = list(src.execute(f"select * from {table}"))
        if rows:
            out.executemany(f"insert into {table} values({','.join('?'*len(rows[0]))})", rows)
    out.executemany("insert into version values(?,?)", src.execute(
        "select schema,version from version where schema in ('system','userdata','compatibility','triggers')"))
    out.execute("create index trial_field on itemData(fieldID,valueID)")
    out.execute("create index trial_parent on itemAttachments(parentItemID)")
    out.execute("create index trial_membership on collectionItems(itemID)")

def merge(out, source, p, library, label, group, state):
    lid = len(state["libraries"]) + 1
    out.execute("insert into libraries(libraryID,type,editable,filesEditable,version,clientVersion) values(?,?,0,0,1,1)",
                (lid, "user" if group is None else "group"))
    if group:
        out.execute("insert into groups values(?,?,?,'',1)", (group, lid, label))
    suffix = f"g{group}" if group else ""
    lookup = {name: num for num, name in out.execute("select fieldID,fieldName from fieldsCombined")}
    types = {name: num for num, name in out.execute("select itemTypeID,typeName from itemTypes")}
    roles = {name: num for num, name in out.execute("select creatorTypeID,creatorType from creatorTypes")}
    ids, articles, coll, paths = {}, {}, {}, {}
    folders = list(source.execute("""select collectionID,collectionName,parentCollectionID,key from collections
        where libraryID=? and collectionID not in (select collectionID from deletedCollections)""", (library,)))
    first = out.execute("select coalesce(max(collectionID),0) from collections").fetchone()[0] + 1
    for i, row in enumerate(folders):
        coll[row[0]] = first + i
    parent = {row[0]: (row[1],row[2]) for row in folders}
    for old, title, up, key in folders:
        out.execute("insert into collections(collectionID,collectionName,parentCollectionID,libraryID,key) values(?,?,?,?,?)",
                    (coll[old], title, coll.get(up), lid, key))
        path, seen, cursor = [], set(), old
        while cursor in parent and cursor not in seen:
            seen.add(cursor)
            name, cursor = parent[cursor]
            path.insert(0, name)
        paths[old] = " / ".join(path)
    def add(row):
        ids[row["itemID"]] = out.execute("""insert into items(itemTypeID,dateAdded,dateModified,libraryID,key)
            values(?,?,?,?,?)""", (types[row["typeName"]],row["dateAdded"],row["dateModified"],lid,row["key"])).lastrowid
    for row in source.execute("""select i.*,typeName from items i join itemTypes using(itemTypeID)
        where libraryID=? and typeName not in ('note','annotation','attachment')
        and itemID not in (select itemID from deletedItems) order by itemID""",(library,)):
        add(row)
        articles[row["itemID"]] = dict(key=row["key"]+suffix, library=label, folders=[], pdf=0,html=[],
                                      authors=[], modified=row["dateModified"], title="", year="", doi="")
    def field(old, name, value):
        out.execute("insert or ignore into itemDataValues(value) values(?)", (value,))
        out.execute("insert into itemData select ?,?,valueID from itemDataValues where value=?",
                    (ids[old],lookup[name],value))
    for old,name,value in source.execute("""select itemID,fieldName,value from itemData join fieldsCombined
              using(fieldID) join itemDataValues using(valueID)"""):
        if old not in articles or name not in lookup or value is None:
            continue
        a = articles[old]
        if name == "citationKey":
            a["raw"] = str(value)
            continue
        if name in ("title","DOI"):
            a[name.lower()] = str(value)
        if name == "date":
            year = re.search(r"\b(?:1[5-9]|20)\d{2}\b",str(value))
            a["year"] = year[0] if year else ""
        field(old,name,value)
    for old,a in articles.items():
        raw = a.pop("raw","")
        stable = a["key"]
        safe = raw if re.fullmatch(r"[\w][\w.:-]*",raw) and raw[-1].isalnum() else "z"+stable
        key = state["keys"].get(stable)
        if not key:
            key = safe if safe not in state["used"] else safe+"-"+stable
            while key in state["used"]:
                key += "x"
            state["keys"][stable] = key
            state["used"].add(key)
        field(old,"citationKey",key)
        a["cite"] = key
    creators = {}
    for old,cid,role,order,first,last,mode in source.execute("""select itemID,creatorID,creatorType,orderIndex,
        firstName,lastName,fieldMode from itemCreators join creators using(creatorID)
        join creatorTypes using(creatorTypeID) order by itemID,orderIndex"""):
        if old not in articles or role not in roles:
            continue
        if cid not in creators:
            out.execute("insert or ignore into creators(firstName,lastName,fieldMode) values(?,?,?)",
                        (first,last,mode))
            creators[cid] = out.execute("select creatorID from creators where lastName is ? and firstName is ? and fieldMode is ?",
                                        (last,first,mode)).fetchone()[0]
        out.execute("insert into itemCreators values(?,?,?,?)",(ids[old],creators[cid],roles[role],order))
        articles[old]["authors"].append(last or first or "")
    for old,folder,order in source.execute("select itemID,collectionID,orderIndex from collectionItems"):
        if old in articles and folder in coll:
            articles[old]["folders"].append(paths[folder])
            out.execute("insert into collectionItems values(?,?,?)",(coll[folder],ids[old],order))
    for old,name,typ in source.execute("select itemID,name,type from itemTags join tags using(tagID)"):
        if old in articles:
            out.execute("insert or ignore into tags(name) values(?)",(name,))
            out.execute("insert into itemTags select ?,tagID,? from tags where name=?",(ids[old],typ,name))
    for row in source.execute("""select i.*,typeName,parentItemID,path,linkMode from itemAttachments
        join items i using(itemID) join itemTypes using(itemTypeID) where libraryID=?
        and itemID not in (select itemID from deletedItems)""",(library,)):
        old = row["parentItemID"]
        if old not in articles:
            continue
        path = attachment_path(p,row)
        if not path:
            continue
        state["files"][articles[old]["key"]+"/"+row["key"]+suffix]=path.as_uri()
        if path.suffix.lower() != ".pdf":
            articles[old]["html"].append(dict(key=row["key"]+suffix,path=str(path)))
            continue
        add(row)
        articles[old]["pdf"] += 1
        out.execute("""insert into itemAttachments(itemID,parentItemID,linkMode,contentType,path)
                    values(?,?,2,'application/pdf',?)""",(ids[row["itemID"]],ids[old],str(path)))
    state["libraries"].append(dict(name=label, profile=p.name, collections=sorted(paths.values()),
                                   articles=len(articles), pdf=sum(a["pdf"] for a in articles.values()),
                                   html=sum(len(a["html"]) for a in articles.values())))
    state["items"].extend(articles.values())

def refresh(force=False):
    ROOT.mkdir(parents=True, exist_ok=True)
    file = ROOT/"catalog.json"
    previous = json.loads(file.read_text(encoding="utf-8")) if file.exists() else {}
    sources = list(profiles())
    fingerprint = stamp(sources)
    if not force and INDEX.exists() and (ROOT/"links.json").exists() and not previous.get("skipped") and previous.get("stamp") == fingerprint:
        return previous
    keys = previous.get("keys",{})
    state = dict(keys=keys, used=set(keys.values()), libraries=[], items=[], files={}, stamp=fingerprint, skipped=[])
    with ExitStack() as stack:
        inputs = []
        for p in sources:
            try:
                src = stack.enter_context(closing(open_source(p,stack)))
                libs = list(src.execute("""select libraryID,type,name from libraries left join groups using(libraryID)
                              where type in ('user','group') order by libraryID"""))
                inputs.append((p,src,libs))
            except (sqlite3.Error,OSError):
                state["skipped"].append(p.name)
        if not inputs:
            raise RuntimeError("Нет читаемых профилей Zotero")
        inputs.sort(key=lambda i:(str(i[0].data)!=previous.get("primary"),not i[0].default))
        main,src,*_ = inputs[0]
        if previous.get("primary") and str(main.data) != previous["primary"]:
            raise RuntimeError("Недоступен основной профиль, сохранён предыдущий индекс")
        state.update(primary=str(main.data), profile=str(main.home), active=main.name)
        with tempfile.NamedTemporaryFile(dir=ROOT,suffix=".sqlite",delete=False) as t:
            tmp=Path(t.name)
        stack.callback(tmp.unlink, missing_ok=True)
        with closing(sqlite3.connect(tmp)) as out:
            init(out,src)
            for p,source,libs in inputs:
                for library,kind,label in libs:
                    group = None if p==main and kind=="user" else gid(p,library)
                    name = p.name if kind=="user" else f"{p.name} / {label}"
                    merge(out,source,p,library,name,group,state)
            out.commit()
            if out.execute("pragma integrity_check").fetchone()[0] != "ok":
                raise ValueError("Повреждён индекс ZotLit")
        os.replace(tmp, INDEX)
    del state["used"]
    publish(ROOT/"links.json",json.dumps(state.pop("files"),ensure_ascii=False))
    publish(file,json.dumps(state,ensure_ascii=False))
    return state

if __name__ == "__main__":
    data = refresh()
    print([(x["name"],x["articles"],len(x["collections"]),x["pdf"]) for x in data["libraries"]])
