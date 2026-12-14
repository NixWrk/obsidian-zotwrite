/* Integrated library picker and Pandoc hand-off for this isolated trial. */
let trialCatalog;
const trialBibliography = "_Trial/Resources/zotlit-cited.json";
let trialWrites = Promise.resolve();

function readTrialCatalog(root) {
  const path = require("node:path"), fs = require("node:fs");
  const dir = path.join(root + "-setup", "zotlit-catalog");
  if (!fs.existsSync(path.join(dir, "zotero.sqlite"))) return null;
  const data = JSON.parse(fs.readFileSync(path.join(dir, "catalog.json"), "utf8"));
  for (const a of data.items) {
    a.search = [a.title, a.library, a.cite, a.doi, a.year, ...a.authors, ...a.folders].join(" ").toLowerCase();
  }
  data.items.sort((a,b) => Number(!!(b.pdf||b.html.length))-Number(!!(a.pdf||a.html.length)) || b.modified.localeCompare(a.modified));
  return { ...data, dir };
}

async function saveTrialReference(app, item) {
  const ref = await trialReference(item);
  if (!ref?.id || /[\s\[\]@;,]/u.test(ref.id)) throw new Error("У источника отсутствует подходящий ключ цитирования.");
  const write = async () => {
    const {adapter} = app.vault;
    const refs = (await adapter.exists(trialBibliography)) ? JSON.parse(await adapter.read(trialBibliography)) : [];
    const i = refs.findIndex(row => row.id === ref.id);
    if (i >= 0) refs[i] = ref;
    else refs.push(ref);
    await adapter.write(trialBibliography, JSON.stringify(refs, null, 2));
  };
  trialWrites = trialWrites.then(write,write);
  await trialWrites;
  return ref.id;
}

// Keep note-specific style choices. Insert missing metadata only on first use.
async function prepareTrialNote(app, file) {
  const view = app.workspace.getLeavesOfType("markdown").find(l => l.view.file === file)?.view;
  if (!view || view.getMode() !== "source") return;
  const editor = view.editor, text = editor.getValue();
  const header = /^---\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(text);
  if (text.startsWith("---\n") && (!header || header.index !== 0)) return;
  const yaml = header?.index === 0 ? header[1] : "";
  const lines = [];
  if (!/^lang:/m.test(yaml)) lines.push("lang: ru-RU");
  if (!/^zotlit-csl:/m.test(yaml)) lines.push("zotlit-csl: " + TRIAL_GOST_ID);
  if (!/^csl:/m.test(yaml)) lines.push("csl: _Trial/Resources/gost-r-7-0-5-2008-numeric-alphabetical.csl");
  if (!/^bibliography:/m.test(yaml)) lines.push("bibliography: " + trialBibliography);
  else if (!yaml.includes(trialBibliography)) {
    await view.save();
    await app.fileManager.processFrontMatter(file, fm => {
      const current = [fm.bibliography].flat().filter(Boolean);
      fm.bibliography = [...new Set([...current,trialBibliography])];
    });
    if (view.file !== file) return;
    if (!editor.getValue().includes(trialBibliography)) return;
    return prepareTrialNote(app,file);
  }
  const changes = [];
  if (lines.length) {
    const existing = header?.index === 0;
    changes.push({from:{line:existing ? 1 : 0,ch:0},insert:
      (existing ? "" : "---\n") + lines.join("\n") + (existing ? "\n" : "\n---\n\n")});
  }
  if (!/\{#refs\}|^<div[^>]*\bid=["']refs["']/m.test(text)) {
    const heading = /^#{1,6}\s+(Список литературы|Литература|References)\s*$/im.test(text) ? "" : "## Список литературы\n\n";
    changes.push({from:editor.offsetToPos(text.length),insert:"\n\n"+heading+"::: {#refs}\n:::\n"});
  }
  if (changes.length) editor.cm.dispatch({changes:changes.map(c=>({from:editor.posToOffset(c.from),insert:c.insert}))});
}

function installTrialSearch(plugin) {
  const {app} = plugin;
  if (!trialCatalog) return;
  class Picker extends d.SuggestModal {
    constructor() {
      super(app);
      this.setPlaceholder("Статья, автор, DOI, библиотека или коллекция");
      this.setInstructions([{command:"Enter",purpose:"Открыть справа"},{command:"Shift + Enter",purpose:"Вставить ссылку"}]);
      const filters = this.modalEl.createDiv();
      this.inputEl.parentElement.after(filters);
      Object.assign(filters.style,{display:"flex",gap:"8px",padding:"8px 14px"});
      const libraries = filters.createEl("select",{attr:{"aria-label":"Библиотека"}});
      const folders = filters.createEl("select",{attr:{"aria-label":"Коллекция"}});
      for (const el of [libraries,folders]) Object.assign(el.style,{flex:"1",minWidth:"0"});
      const option = (el,label,value) => el.createEl("option",{text:label,value});
      option(libraries,"Все библиотеки · "+trialCatalog.items.length,"");
      for (const lib of trialCatalog.libraries) option(libraries,lib.name+" · "+lib.articles,lib.name);
      const update = () => {
        this.library = libraries.value;
        this.folder = folders.value;
        this.inputEl.dispatchEvent(new Event("input",{bubbles:true}));
        this.inputEl.focus();
      };
      const populate = () => {
        folders.empty();
        option(folders,"Все коллекции","");
        for (const lib of trialCatalog.libraries) {
          if (libraries.value && libraries.value !== lib.name) continue;
          for (const path of lib.collections) option(folders,(libraries.value?"":lib.name+" › ")+path, JSON.stringify([lib.name,path]));
        }
      };
      populate();
      libraries.onchange = () => {populate();update();};
      folders.onchange = update;
      this.scope.register(["Shift"],"Enter",evt => {this.selectActiveSuggestion(evt);return false;});
    }
    getSuggestions(query) {
      const terms = query.toLowerCase().trim().split(/\s+/);
      const [lib,path] = this.folder ? JSON.parse(this.folder) : [];
      return trialCatalog.items.filter(a =>
        (!this.library || a.library === this.library) &&
        (!path || (a.library === lib && a.folders.some(folder=>folder===path || folder.startsWith(path+" / ")))) &&
        terms.filter(term=>!["html","pdf"].includes(term)).every(term=>a.search.includes(term)))
        .flatMap(a=>{
          const formats=[];
          if (a.pdf && !terms.includes("html")) formats.push({...a,format:"PDF"});
          if (!terms.includes("pdf")) for (const html of a.html) {
            const lang=/\[(RU|EN) HTML\]/i.exec(html.path)?.[1]?.toUpperCase();
            formats.push({...a,format:lang?"HTML · "+lang:"HTML · "+require("node:path").basename(html.path),snapshot:html.key});
          }
          if (!a.pdf && !a.html.length && !terms.includes("html") && !terms.includes("pdf"))
            formats.push({...a,format:"Только ссылка"});
          return formats;
        }).slice(0,80);
    }
    renderSuggestion(a, el) {
      const meta = [a.format, a.library, a.authors.slice(0,2).join(", "), a.year];
      el.createDiv({text:a.title || a.cite});
      el.createDiv({cls:"suggestion-note",text:meta.filter(Boolean).join("  ·  ")});
      if (a.folders.length) el.createDiv({cls:"suggestion-note",text:a.folders.slice(0,2).join("  ·  ")});
    }
    async onChooseSuggestion(a,event) {
      try {
        if (a.snapshot && !event.shiftKey) return await trialOpenHtml({item:a.key,attachment:a.snapshot});
        if (a.pdf && !event.shiftKey) return await trialOpenPdf(a.key);
        const view = app.workspace.getActiveViewOfType(d.MarkdownView);
        if (!view?.file || view.getMode()!=="source") throw new Error("Открой заметку в режиме редактирования.");
        const file = view.file, editor = view.editor;
        const key = await saveTrialReference(app,a.key);
        if (view.file!==file || view.getMode()!=="source") return;
        editor.replaceSelection("[@"+key+"]");
        await prepareTrialNote(app,file);
      } catch(error) {
        new pS(error.message);
      }
    }
  }
  const show = () => new Picker().open();
  plugin.addCommand({id:"trial-find",name:"Найти статью в Zotero",callback:show,
                     hotkeys:[{modifiers:["Mod","Shift"],key:"J"}]});
  plugin.addRibbonIcon("library","Найти статью в Zotero",show);
  const status = plugin.addStatusBarItem();
  status.addClass("mod-clickable");
  status.setText("Zotero · "+trialCatalog.libraries.length+" библ. · "+trialCatalog.items.length);
  status.title = "Поиск по библиотекам и коллекциям Zotero  ·  Ctrl+Shift+J";
  status.onclick = show;
}
