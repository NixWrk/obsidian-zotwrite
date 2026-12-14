/* Prototype additions for ZotLit 2.2.4. SPDX-License-Identifier: AGPL-3.0-or-later */
"use strict";

const TRIAL_GOST_ID = "http://www.zotero.org/styles/gost-r-7-0-5-2008-numeric-alphabetical";
let trialGostPath;
let trialOpenPdf;
let trialReference;
let trialPandocFile;

/** Use the verified offline engine file only in this test vault. */
async function installTrialPandoc(app) {
  const hash = "b47c9de52b5b45f103c2dac6fea52591aeafe3dd6cafed13331b67575233a2ff";
  const adapter = app.vault.adapter;
  const path = `${app.vault.configDir}/plugins/zotlit/pandoc.wasm`;
  if (!(await adapter.exists(path))) return;
  const bytes = await adapter.readBinary(path);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("") !== hash) {
    throw new Error("The test vault's Pandoc engine does not match ZotLit's expected SHA-256.");
  }
  trialPandocFile = new File([bytes], `${hash}.wasm`, { type: "application/wasm" });
}

function configureTrialReader(plugin, { attachments, reference, openState }) {
  const { app } = plugin;
  const { workspace, vault } = app;
  let readerLeaf;
  trialReference = reference;

  function right() {
    if (readerLeaf?.parent && !["pdf",TRIAL_HTML_VIEW,"empty"].includes(readerLeaf.view.getViewType())) readerLeaf = null;
    if (readerLeaf?.parent == null) {
      const candidates = [];
      workspace.iterateRootLeaves((leaf) => {
        if (["pdf",TRIAL_HTML_VIEW].includes(leaf.view.getViewType()) && leaf.view.containerEl.getBoundingClientRect().width) candidates.push(leaf);
      });
      readerLeaf = candidates.find(leaf => leaf.view.containerEl.getBoundingClientRect().left >
        workspace.containerEl.getBoundingClientRect().width * 0.4);
    }
    if (readerLeaf?.parent == null) {
      readerLeaf = workspace.getLeaf("split", "vertical");
    }
    return readerLeaf;
  }

  async function open(attachment, subpath = "") {
    const file = vault.getFileByPath(attachment.openPath);
    if (!file) throw new Error("Локальный PDF недоступен.");
    right();
    const same = readerLeaf.view.file?.path === file.path;
    await readerLeaf.openFile(file, { eState: { subpath: openState({ ...attachment, subpath }) } });
    if (same && subpath) {
      const child = await readerLeaf.view.viewer;
      const match = /page=(\d+)&selection=(\d+),(\d+),(\d+),(\d+)/.exec(subpath);
      if (child?.highlightText && match) {
        const [page, from, start, to, end] = match.slice(1).map(Number);
        const visible = child.getPage(page);
        if (visible?.textLayer?.textLayer && visible.div.dataset.loaded) {
          child.highlightText(page, [[from, start], [to, end]]);
        }
      }
    }
  }

  function report(error) {
    console.warn("ZotLit trial", error);
    new pS(error.message || "ZotLit не удалось открыть локальный PDF.");
  }

  trialOpenPdf = async (itemKey) => {
    try {
      const files = await attachments(itemKey);
      if (!files.length) throw new Error("У записи нет доступного локального PDF.");
      BT(files, {
        app,
        reader: { icon: "file-text", open: (file) => void open(file).catch(report) },
      });
    } catch (error) {
      report(error);
    }
  };

  installTrialHtml(plugin,right,report);
  async function openFragment({ item, attachment, page, selection, html, ref, digest }) {
    if (!item || !attachment) return;
    try {
      if (html==="1") return await trialOpenHtml({item,attachment,selection,ref,digest});
      if (!/^\d{1,6}$/.test(page) || !/^\d{1,7}(,\d{1,7}){3}$/.test(selection)) return;
      const match = (await attachments(item)).find((file) => file.indexedKey === attachment);
      if (!match) throw new Error("PDF из ссылки недоступен в локальной библиотеке Zotero.");
      await open(match, `#page=${page}&selection=${selection}`);
    } catch (error) {
      report(error);
    }
  }

  const action = "zotlit-fragment";
  installTrialSearch(plugin);
  plugin.registerEvent(workspace.on("editor-paste",(event,editor,info)=>{
    const data=trialClipboard;
    if (!data || !info.file || event.defaultPrevented || !event.clipboardData ||
        normalizeTrialText(event.clipboardData.getData("text/plain"))!==data.captured.quote ||
        !data.container.isConnected || Date.now()-data.time>180000) return;
    event.preventDefault();
    void insertTrialQuote({...data,app,info,editor}).catch(report);
  }));
  plugin.register(()=>{trialClipboard=null;});
  plugin.registerObsidianProtocolHandler(action, openFragment);
  // Follow links from this vault directly, including in an isolated launcher.
  plugin.registerDomEvent(workspace.containerEl, "click", (event) => {
    const anchor = event.target?.closest?.("a[href],a[data-href]");
    let link = anchor?.getAttribute("href") || anchor?.getAttribute("data-href");
    if (!link && event.target?.closest?.(".cm-underline,.cm-link,.cm-url,.external-link")) {
      const editor=workspace.getLeavesOfType("markdown").find(l=>l.view.editor?.cm?.dom.contains(event.target))?.view.editor;
      const pos=editor?.posAtMouse(event);
      const token=pos && editor.getClickableTokenAt(pos);
      if (token?.type==="external-link") link=token.text;
    }
    if (!link || !URL.canParse(link)) return;
    const url = new URL(link);
    if (url.protocol !== "obsidian:" || url.hostname !== action || url.searchParams.get("vault") !== vault.getName()) return;
    event.preventDefault();
    event.stopPropagation();
    void openFragment(Object.fromEntries(url.searchParams));
  }, true);
}

function addTrialBibliography(plugin, render, renderInline) {
  plugin.registerMarkdownPostProcessor((element, context) => {
    const marker = [...element.querySelectorAll("p")].find((paragraph) =>
      /^:::\s*\{#refs\}\s*:::$/.test(paragraph.textContent.trim()));
    if (!marker) return;
    void render(context.sourcePath).then((entries) => {
      if (!entries || !marker.isConnected) return;
      const bibliography = marker.ownerDocument.createElement("div");
      bibliography.className = "zotlit-trial-references";
      for (const entry of entries) {
        const paragraph = bibliography.createEl("p");
        if (typeof entry.marker === "string") paragraph.append(`${entry.marker} `);
        const content = paragraph.createSpan();
        renderInline(content, entry.content);
      }
      marker.replaceWith(bibliography);
    }).catch((error) => console.warn("ZotLit trial references", error));
  });
}

function readTrialSelection(container, controller) {
  const marked = container.win.getSelection();
  if (!marked?.rangeCount || marked.isCollapsed) return null;
  const range = marked.getRangeAt(0);
  const first = range.startContainer.parentElement?.closest(".page");
  const last = range.endContainer.parentElement?.closest(".page");
  if (!first || !last || !container.contains(first) || !container.contains(last)) return null;
  if (first !== last) return null;
  const page = Number(first.dataset.pageNumber);
  const selection = controller?.getTextSelectionRangeStr?.(first) ?? trialTextRange(range);
  const quote = normalizeTrialText(marked.toString());
  if (!Number.isSafeInteger(page) || page < 1 || !selection || !quote) return null;
  return { page, selection, quote, range };
}

function trialTextRange(range) {
  const endpoint = (node, offset) => {
    const span = node.parentElement?.closest(".textLayerNode[data-idx]");
    if (!span) return null;
    const preceding = range.cloneRange();
    preceding.setStart(span, 0);
    preceding.setEnd(node, offset);
    return `${span.dataset.idx},${preceding.toString().length}`;
  };
  const start = endpoint(range.startContainer, range.startOffset);
  const end = endpoint(range.endContainer, range.endOffset);
  return start && end ? `${start},${end}` : null;
}

function bindTrialDrag({ app, container, controller, attachment, notify, readSelection }) {
  const capture = readSelection || (()=>readTrialSelection(container,controller()));
  const win = container.win;
  const doc = container.ownerDocument;
  const handle = doc.createElement("span");
  handle.textContent = "⠿ Перетащить цитату";
  handle.title = "Перетащить цитату и ссылку на выделение в заметку";
  Object.assign(handle.style, {
    position: "fixed", zIndex: "9999", cursor: "grab", userSelect: "none",
    padding: "4px 8px", borderRadius: "5px", color: "var(--text-on-accent)",
    background: "var(--interactive-accent)", fontSize: "var(--font-ui-small)",
  });
  let selected = null;
  let dragging = null;
  let refreshFrame;

  function clear(event) {
    if (event?.target === handle) return;
    selected = null;
    handle.remove();
  }

  function onPointerDown(event) {
    if (event.button === 0 && selected && container.contains(event.target) &&
      (readSelection || event.target.closest?.(".textLayer")) && [...selected.range.getClientRects()].some((box) =>
      event.clientX >= box.left && event.clientX <= box.right &&
      event.clientY >= box.top && event.clientY <= box.bottom)) {
        drag(event);
        return;
    }
    clear(event);
  }

  function refresh() {
    win.cancelAnimationFrame(refreshFrame);
    refreshFrame = win.requestAnimationFrame(() => {
      selected = capture();
      if (!selected) return clear();
      const region = selected.range.getBoundingClientRect();
      handle.style.left = `${Math.min(region.left, win.innerWidth - 180)}px`;
      handle.style.top = `${Math.max(4, region.top - 30)}px`;
      if (!handle.isConnected) doc.body.append(handle);
    });
  }

  function drag(event) {
    const source = attachment();
    if (source.kind !== "resolved" || !source.itemKey || !selected || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    dragging = { source, captured: selected, pointer: event.pointerId, x:event.clientX, y:event.clientY };
    handle.setPointerCapture(event.pointerId);
    handle.style.cursor = "grabbing";
  }

  function finish(event) {
    if (dragging?.pointer !== event.pointerId) return;
    const { source, captured, x, y } = dragging;
    win.cancelAnimationFrame(refreshFrame);
    dragging = null;
    handle.style.cursor = "grab";
    if (event.type === "pointercancel") return clear();
    if (Math.hypot(event.clientX-x,event.clientY-y)<4) {
      win.getSelection()?.removeAllRanges();
      return clear();
    }
    const underPointer = doc.elementFromPoint(event.clientX, event.clientY);
    const workspace = app.workspace;
    const info = workspace.getLeavesOfType("markdown").map(({ view }) => view).find((view) =>
      view.getMode?.() === "source" && view.editor?.cm?.dom.contains(underPointer));
    clear();
    if (!info?.file) {
      notify("Перетащи выделение в текст открытой заметки.");
      return;
    }
    void insertTrialQuote({ event, app, container, controller: controller(), source, captured, info })
      .catch((error) => {
        console.warn("ZotLit trial drop", error);
        notify(error.message || "Не удалось вставить выделение как цитату Zotero.");
      });
  }

  function copy() {
    const captured=capture(),source=attachment();
    if (!captured || source.kind!=="resolved" || !source.itemKey) return;
    trialClipboard={captured,source,container,controller:controller(),time:Date.now()};
  }
  container.addEventListener("copy",copy,true);
  win.addEventListener("pointerdown", onPointerDown, true);
  win.addEventListener("pointerup", refresh, true);
  handle.addEventListener("pointerdown", drag);
  handle.addEventListener("pointerup", finish);
  handle.addEventListener("pointercancel", finish);
  return () => {
    win.cancelAnimationFrame(refreshFrame);
    container.removeEventListener("copy",copy,true);
    if (trialClipboard?.container===container) trialClipboard=null;
    win.removeEventListener("pointerdown", onPointerDown, true);
    win.removeEventListener("pointerup", refresh, true);
    clear();
  };
}

async function insertTrialQuote({ event, app, container, controller, source, captured, info, editor=info.editor }) {
  const { attachmentKey, itemKey } = source;
  const { page, selection, quote } = captured;
  const { file } = info;
  const { workspace } = app;
  const position = event ? editor.cm.posAtCoords({ x: event.clientX, y: event.clientY }) : editor.cm.state.selection.main.from;
  if (position == null) return;
  const target = Ujn({
    editor, info, workspace,
    range: { from: position, to: event ? position : editor.cm.state.selection.main.to },
    isCurrent: () => container.isConnected && info.file === file && info.editor === editor,
  });
  try {
    const key = await saveTrialReference(app,itemKey);
    if (!key || /[\s\[\]@;,]/u.test(key)) throw new Error("У источника отсутствует подходящий ключ цитирования Zotero.");
    const pdf=controller?.pdfViewer?.pdfDocument ?? controller?.pdfViewer?.pdfViewer?.pdfDocument;
    const labels = await pdf?.getPageLabels();
    const label = labels?.[page - 1] ?? String(page);
    const locator = /^\d+$/.test(label) ? `с. ${label}` : `{с. ${label.replace(/[{}\[\]]/g, "")}}`;
    const origin={vault:app.vault.getName(),item:itemKey,attachment:attachmentKey};
    const text=await formatTrialQuote(origin,captured,key,locator,pdf);
    if (target.commit(text)) {
      await prepareTrialNote(app, file);
      editor.focus();
    }
  } finally {
    target[Symbol.dispose]();
  }
}
