"""Apply the local prototype to the verified ZotLit 2.2.4 release bundle."""

from hashlib import sha256
from paths import CACHE, HERE, VAULT


FILES = {
    "main.js": "a3014916c5a5e3483bcf0f16254bbd2d1d9064bc42eb9f0fc41aa3cb3a73f85b",
    "manifest.json": "0ff468e43e02e9ce58c38a9da0294967463a63ced281461b5895fb1cd0d8ff5e",
    "styles.css": "dfac7344c10e6eafc6097a05af0fed727a964744707d1fa0340543124749969c",
}


def build():
    assets = {name: (CACHE / "zotlit" / name).read_bytes() for name in FILES}
    for name, data in assets.items():
        if sha256(data).hexdigest() != FILES[name]:
            raise ValueError(f"Upstream ZotLit asset hash differs: {name}")
    code = assets["main.js"].decode()

    def replace(before, after):
        nonlocal code
        if code.count(before) != 1:
            raise ValueError(f"Unexpected ZotLit release structure: {before[:80]}")
        code = code.replace(before, after, 1)

    replace("function xKt(e){let t=e.loadLocalStorage(wKt);",
            "function xKt(e){if(trialCatalog)return {profileDir:trialCatalog.profile,dataDir:trialCatalog.dir};"
            "let t=e.loadLocalStorage(wKt);")
    # Capture the same persistent range as Obsidian's Copy link to selection.
    # Zotero's library remains read-only.
    replace(
        "this.#z=a;let o=new NRn(",
        "this.#z=a;"
        " this.#y.defer(bindTrialDrag({app:this.#e.app,container:this.#e.containerEl,"
        "   controller:()=>this.#A,attachment:()=>this.#T,"
        "   notify:message=>this.#i.runAndForget(this.#o.show(message))}));"
        " let o=new NRn(",
    )
    # Reuse the same ZotLit opener as the Library View's "Open PDF to the right".
    replace(
        "{command:`↵`,purpose:Jn()},{command:`⇧↵`,purpose:qn()},{command:`esc`,purpose:Kn()}]",
        "{command:`↵`,purpose:Jn()},{command:`⇧↵`,purpose:'Открыть PDF справа'},{command:`esc`,purpose:Kn()}]",
    )
    replace(
        "async onChooseSuggestion(e,t){let n=this.#t.getValue()",
        "async onChooseSuggestion(e,t){if(t.shiftKey){this.#e.openTrialPdf(e.item.indexedKey);return;}let n=this.#t.getValue()",
    )
    replace(
        "bridge:r.bridge,...r.citationSuggestServices}),sOr(this,",
        "bridge:r.bridge,...r.citationSuggestServices,openTrialPdf:trialOpenPdf}),sOr(this,",
    )
    replace(
        "if(n&&gLe(this.manifest.id),this.unloaded)return;Egt(this)",
        "if(n&&gLe(this.manifest.id),this.unloaded)return;"
        " const trialApp=this.app;"
        " configureTrialReader(this,{"
        "   attachments:key=>r.bridge.runPromise($3n(key)),"
        "   reference:key=>r.bridge.runPromise(oh(R(function*(){"
        "      const snapshot=yield*(yield*cB).snapshot;"
        "      const item=(yield*snapshot.ItemsByIndexedKeys({indexedKeys:[key]})).get(key);"
        "      return item?.fields.citationKey?{...frt(item,{}),id:item.fields.citationKey}:null;"
        "   }))),"
        "   openState:yst"
        " });"
        " addTrialBibliography(this,path=>r.bridge.runPromise(R(function*(){"
        "   const file=trialApp.vault.getFileByPath(path);if(!file)return null;"
        "   const index=yield*D5,bibliography=yield*hX;"
        "   yield*index.whenIndexed;"
        "   const {set}=yield*index.getParsedDocument(file);"
        "   const cache=trialApp.metadataCache.getFileCache(file);"
        "   const options=lfn(oY({getFileCache:()=>cache},file),(yield*bibliography.state).vaultPresentation,"
        "     {citations:set.citations,works:set.sources});"
        "   if(options.kind!=='read')return null;"
        "   const result=yield*bibliography.render(options.items,options.presentation);"
        "   return result.kind==='held'?result.record.value.entries:null;"
        " })),(element,content)=>Ypt(element,{nodes:content,serials:[],links:'render'}));Egt(this)",
    )

    # Expose the checked-in trial CSL as one extra installed-style candidate.
    # Use the normal ZotLit CSL resolver for every other style.
    replace(
        "let i=yield*Vjt(e,t);if(`reason`in i)",
        "let i=yield*Vjt(e,t);if(t===TRIAL_GOST_ID&&`reason`in i&&trialGostPath){"
        " const style={path:trialGostPath,title:'ГОСТ Р 7.0.5–2008',defaultLocale:'ru-RU'};"
        " i={requested:style,independent:style};}if(`reason`in i)",
    )
    replace(
        "{await super.onload();let e=r9e(this.app,this.manifest.version);wkr();",
        "{await super.onload();const root=this.app.vault.adapter.getBasePath();"
        " trialCatalog=readTrialCatalog(root);"
        " trialGostPath=(0,v.join)(root,'_Trial','Resources','gost-r-7-0-5-2008-numeric-alphabetical.csl');"
        " await installTrialPandoc(this.app).catch(error=>console.warn('ZotLit trial Pandoc cache',error));"
        " let e=r9e(this.app,this.manifest.version);wkr();",
    )
    # Keep the verified offline file available to the usual managed engine.
    # The PDF viewer and citation engine share this isolated profile.
    replace(
        "function epn(e){let t=()=>tpn(e);return{",
        "function epn(e){let t=()=>tpn(e);if(e==='pandoc-engine'&&trialPandocFile){"
        " return {list:async()=>[trialPandocFile.name],read:async name=>name===trialPandocFile.name?trialPandocFile:undefined,"
        " write:async()=>{},rename:async()=>{},remove:async()=>{trialPandocFile=undefined},clear:async()=>{trialPandocFile=undefined}};}"
        " return{",
    )

    # The upstream bundle starts its module synchronously. Initialise the trial
    # constants before it, and keep the added code readable outside the bundle.
    additions = ["selection-drop.cjs", "library-search.cjs", "article.cjs"]
    return assets, "\n".join((HERE / name).read_text(encoding="utf-8") for name in additions) + "\n" + code


def install_zotlit():
    assets, code = build()
    target = VAULT / ".obsidian/plugins/zotlit"
    target.mkdir(parents=True, exist_ok=True)
    for name in ("manifest.json", "styles.css"):
        (target / name).write_bytes(assets[name])
    (target / "main.js").write_bytes(code.encode())
    print(target)
