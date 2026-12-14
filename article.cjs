const TRIAL_HTML_VIEW = "zotlit-trial-html";
let trialOpenHtml, trialClipboard;
const trialPdfRefs = new WeakMap();
function normalizeTrialText(s) {
  return s.normalize("NFC").replace(/[\u0000\u00ad]/g,"").replace(/\s+/gu," ").trim();
}
function trialUrl(origin,params) {
  return "obsidian://zotlit-fragment?"+new URLSearchParams({...origin,...params});
}
function trialEscape(s) {
  return s.replace(/[\\\x60*_[\]<>@~$|]/g,"\\$&");
}

async function trialPdfReferences(pdf) {
  if (!pdf) return new Map();
  if (trialPdfRefs.has(pdf)) return trialPdfRefs.get(pdf);
  const pages = [];
  let found = false;
  for (let n=pdf.numPages;n>=Math.max(1,pdf.numPages-29);n--) {
    const page=await pdf.getPage(n);
    const items=(await page.getTextContent({includeMarkedContent:true,disableNormalization:true})).items.filter(t=>typeof t.str==="string");
    let line="",start=0;
    const lines=[];
    for (let i=0;i<items.length;i++) {
      if (!line) start=i;
      line+=items[i].str;
      if (!items[i].hasEOL && i<items.length-1) continue;
      let end=i;
      while(end>start && !items[end].str.trim()) end--;
      if (line.trim()) lines.push({text:line.trim(),page:n,selection:[start,0,end,items[end].str.length].join(",")});
      line="";
    }
    const heading=lines.findLastIndex(r=>/^(?:\d+[.)]?\s*)?(references(?: cited)?|bibliography|литература|список литературы|список источников|список использованной литературы)\s*[:.]?$/iu.test(r.text));
    pages.unshift(...lines.slice(heading+1));
    if (heading!==-1) {found=true;break;}
  }
  const refs=new Map();
  if (found) for (const row of pages) {
    const match=/^(?:\[(\d{1,4})\]|(\d{1,4})[.)])\s*(.*)/u.exec(row.text);
    if (!match || !match[3] || /^\s*[,.;]\s*$/.test(match[3])) continue;
    const key=match[1]||match[2];
    refs.set(key,refs.has(key)?null:{page:row.page,selection:row.selection});
  }
  trialPdfRefs.set(pdf,refs);
  return refs;
}

async function formatTrialQuote(origin,captured,key,locator,pdf) {
  const {quote,page,selection,html,refs,digest}=captured;
  const url=trialUrl(origin,html?{html:1,selection,digest}:{page,selection});
  const markers=[...quote.matchAll(/\[(\d{1,4}(?:\s*[,;–—-]\s*\d{1,4})*)\]/gu)];
  const targets=html ? refs : markers.length ? await trialPdfReferences(pdf).catch(()=>new Map()) : new Map();
  let escaped="", offset=0;
  for (const m of markers) {
    escaped+=trialEscape(quote.slice(offset,m.index));
    const label=m[1].replace(/\d+/g,n=>{
      const target=targets?.get(n);
      return target ? "["+n+"]("+trialUrl(origin,target)+")" : n;
    });
    escaped+="\\["+label+"\\]";
    offset=m.index+m[0].length;
  }
  escaped+=trialEscape(quote.slice(offset));
  return "> "+escaped+"\n\n[@"+key+(html?"":", "+locator)+"] · [Фрагмент "+(html?"HTML":"PDF")+"]("+url+")";
}

// Parse in an inert template. Only re-create text and allowed semantic elements.
// No source scripts, CSS, event handlers, embeds, remote resources or URLs run.
function renderTrialHtml(container,markup) {
  const doc=container.ownerDocument, template=doc.createElement("template");
  template.innerHTML=markup;
  const targets=new Map(),refs=new Map();
  const allowed=new Set("article main header section div p span h1 h2 h3 h4 h5 h6 strong em b i blockquote small br sub sup table thead tbody tr th td ul ol li pre code figure figcaption dl dt dd hr".split(" "));
  const skip=new Set("script style noscript iframe object embed form button nav footer head title template svg audio video canvas link meta select textarea".split(" "));
  function append(src,dst) {
    if (src.nodeType===3) {dst.append(doc.createTextNode(src.data));return;}
    if (src.nodeType!==1 || skip.has(src.localName) || src.hidden || src.getAttribute("aria-hidden")==="true") return;
    const el=doc.createElement(allowed.has(src.localName)?src.localName:"span");
    if (src.id) targets.set(src.id,el);
    if (src.localName==="a") {
      const href=src.getAttribute("href")||"";
      const anchor=href.split("#")[1];
      if (anchor) {
        const no=/^\[?(\d{1,4})\]?$/.exec(src.textContent.trim());
        if (no && /ref|bib|^b\d|^r\d/i.test(anchor)) refs.set(no[1],{html:1,ref:anchor});
        el.style.color="var(--link-color)";
        el.style.cursor="pointer";
        el.onclick=()=>targets.get(anchor)?.scrollIntoView({block:"center"});
      }
    }
    for (const child of src.childNodes) append(child,el);
    dst.append(el);
  }
  const root=template.content.querySelector("article,main") || template.content;
  for (const child of root.childNodes) append(child,container);
  for (const [id] of targets) {
    const m=/^(?:ref|bib|b|r)[-_.:]?0*(\d{1,4})$/i.exec(id);
    if (m && !refs.has(m[1])) refs.set(m[1],{html:1,ref:id});
  }
  for (const [n,t] of refs) if (!targets.has(t.ref)) refs.delete(n);
  return {targets,refs};
}
function htmlOffsets(root,range) {
  const before=range.cloneRange();
  before.selectNodeContents(root);
  before.setEnd(range.startContainer,range.startOffset);
  const start=before.toString().length;
  return start+","+(start+range.toString().length);
}
function highlightTrialHtml(root,selection) {
  if (!/^\d{1,9},\d{1,9}$/.test(selection)) return false;
  const [a,b]=selection.split(",").map(Number);
  if (a>=b) return false;
  const doc=root.ownerDocument, walk=doc.createTreeWalker(root,4);
  const hits=[];
  let pos=0,node;
  while ((node=walk.nextNode()) && pos<b) {
    const end=pos+node.length;
    if (end>a && node.length) hits.push([node,Math.max(0,a-pos),Math.min(node.length,b-pos)]);
    pos=end;
  }
  if (pos<b || !hits.length) return false;
  for (const [node,from,to] of hits) {
    const r=doc.createRange();
    r.setStart(node,from);r.setEnd(node,to);
    const mark=doc.createElement("mark");
    mark.className="zotlit-highlight";
    r.surroundContents(mark);
  }
  root.querySelector(".zotlit-highlight").scrollIntoView({block:"center"});
  return true;
}
function installTrialHtml(plugin,right,report) {
  function resolve(state) {
    const item=trialCatalog?.items.find(i=>i.key===state.item);
    const html=item?.html.find(a=>a.key===state.attachment);
    if (!html || !/\.x?html?$/i.test(html.path)) throw new Error("Сохранённая HTML-версия недоступна.");
    return {item,html};
  }
  class Article extends d.ItemView {
    getViewType(){return TRIAL_HTML_VIEW;}
    getDisplayText(){return this.articleTitle || "Статья HTML";}
    getIcon(){return "file-text";}
    getState(){return this.articleState || {};}
    async onClose(){this.disposeDrag?.();}
    async setState(state,result) {
      this.disposeDrag?.();
      this.contentEl.empty();
      this.articleState=state;
      const {html,item}=resolve(state);
      this.articleTitle=item.title;
      const bytes=await require("node:fs/promises").readFile(html.path);
      if (this.articleState!==state) return;
      const digest=require("node:crypto").createHash("sha256").update(bytes).digest("hex").slice(0,20);
      const root=this.contentEl.createDiv({cls:"zotlit-trial-article"});
      Object.assign(this.contentEl.style,{overflow:"auto",userSelect:"text"});
      Object.assign(root.style,{maxWidth:"78ch",margin:"0 auto",padding:"18px 26px 90px",
        fontSize:"var(--font-text-size)",lineHeight:"1.55",userSelect:"text",overflowWrap:"anywhere"});
      const {targets,refs}=renderTrialHtml(root,bytes.toString("utf8"));
      const readSelection=()=>{
        const s=root.win.getSelection();
        if (!s?.rangeCount || s.isCollapsed) return null;
        const range=s.getRangeAt(0);
        if (!root.contains(range.commonAncestorContainer)) return null;
        const quote=normalizeTrialText(s.toString());
        return quote?{quote,selection:htmlOffsets(root,range),range,html:true,digest,refs}:null;
      };
      this.disposeDrag=bindTrialDrag({app:plugin.app,container:root,controller:()=>null,
        attachment:()=>({kind:"resolved",itemKey:item.key,attachmentKey:html.key}),
        notify:m=>new pS(m),readSelection});
      await super.setState(state,result);
      if (state.ref) {
        const target=targets.get(state.ref);
        if (target) {target.style.background="rgba(235,185,20,.32)";target.scrollIntoView({block:"center"});}
        else new pS("Пункт литературы не найден в этой версии статьи.");
      } else if (state.selection) {
        if (state.digest!==digest || !highlightTrialHtml(root,state.selection))
          new pS("Файл изменился или выделение недоступно.");
      } else this.contentEl.scrollTop=0;
    }
  }
  plugin.registerView(TRIAL_HTML_VIEW,leaf=>new Article(leaf));
  trialOpenHtml=async state=>{
    try {
      resolve(state);
      const leaf=right();
      await leaf.setViewState({type:TRIAL_HTML_VIEW,active:true,state});
      await plugin.app.workspace.revealLeaf(leaf);
    } catch(e) {report(e);}
  };
}
