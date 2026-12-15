import { footnotes, objects, objectLabel, type NoteDef } from "./manuscript";
import MarkdownIt, { type Token } from "markdown-it";
import katex from "katex";
import { mml2omml } from "mathml2omml";
import { citeOptions } from "./locator";
import { authorText, parse, renderCitations, type Citation } from "./citations";
import type { Item } from "./model";
import type { wordInput } from "./word";
import { t } from "./i18n";
import { zoteroPrefs } from "./zotero-prefs";
import { readZip, writeZip } from "./vendor/system/zip";
import {
  parseXml,
  serializeXml,
  descendants,
  firstChild,
} from "./vendor/docx/xml";

type Input = ReturnType<typeof wordInput> & {
  template: Uint8Array;
  base: Uint8Array;
  locale: string;
  style: string;
  images: Record<string, Blob>;
};
const esc = (text: string) =>
  text
    .replace(/[^\t\n\r\u0020-\uffff]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const run = (text: string, format = "") =>
  "<w:r>" +
  (format ? "<w:rPr>" + format + "</w:rPr>" : "") +
  '<w:t xml:space="preserve">' +
  esc(text) +
  "</w:t></w:r>";
const paragraph = (body: string, style = "BodyText") =>
  '<w:p><w:pPr><w:pStyle w:val="' + style + '"/></w:pPr>' + body + "</w:p>";
function field(code: string, result: string, addin = true) {
  return (
    '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ' +
    (addin ? "ADDIN " : "") +
    esc(code) +
    '</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
    result +
    '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
  );
}

function markdown(text: string) {
  const md = new MarkdownIt({ html: false });
  md.validateLink = (url) =>
    /^(https?:|mailto:|obsidian:|zotero:|file:|#)/i.test(url) ||
    !url.includes(":");
  const cache = new Map<string, Map<number, Citation>>();
  md.inline.ruler.before("escape", "zotwrite", (state, silent) => {
    const start = state.pos;
    const ch = state.src[start];
    if (ch === "$") {
      const delimiter = state.src[start + 1] === "$" ? "$$" : "$";
      let end = start + delimiter.length;
      while (
        (end = state.src.indexOf(delimiter, end)) >= 0 &&
        state.src[end - 1] === "\\"
      )
        end++;
      if (
        end <= start + delimiter.length ||
        end + delimiter.length > state.posMax
      )
        return false;
      if (!silent) {
        const tok = state.push("equation", "", 0);
        tok.markup = delimiter;
        tok.content = state.src.slice(start + delimiter.length, end);
      }
      state.pos = end + delimiter.length;
      return true;
    }
    if (ch === "[" || ch === "{") {
      const ref =
        /^(?:\[\^([\p{L}\d_.-]+)\]|\{#((?:fig|tbl|eq):[\p{L}\d_.-]+)\}|\[@((?:fig|tbl|eq):[\p{L}\d_.-]+)\])/u.exec(
          state.src.slice(start),
        );
      if (ref && start + ref[0].length <= state.posMax) {
        if (!silent) {
          const tok = state.push(
            ref[1] ? "noteRef" : ref[2] ? "number" : "crossRef",
            "",
            0,
          );
          tok.content = ref[1] || ref[2] || ref[3];
          tok.markup = ref[0];
        }
        state.pos += ref[0].length;
        return true;
      }
    }
    if (ch !== "[" && ch !== "@") return false;
    if (!cache.has(state.src))
      cache.set(state.src, new Map(parse(state.src).map((c) => [c.from, c])));
    const cite = cache.get(state.src)!.get(start);
    if (cite && cite.to > state.posMax) return false;
    if (!cite) return false;
    if (!silent) state.push("citation", "", 0).meta = cite;
    state.pos = cite.to;
    return true;
  });
  return md.parse(text, {});
}

function equation(tex: string, block: boolean) {
  const html = katex.renderToString(tex, {
    output: "mathml",
    displayMode: block,
    trust: false,
    maxExpand: 1000,
    maxSize: 50,
  });
  const math = html
    .slice(html.indexOf("<math"), html.lastIndexOf("</math>") + 7)
    .replace(/<annotation\b[^>]*>[\s\S]*?<\/annotation>/g, "");
  const omml = mml2omml(math, { disableDecode: true });
  const doc = parseXml(omml, "OMML");
  if (
    doc.documentElement.localName !== "oMath" ||
    !doc.documentElement.textContent?.trim()
  )
    throw Error("OMML");
  return omml;
}

// Use a clean package, never include the template's manuscript, comments or macros.
export async function compactDocx(input: Input) {
  const { text, style, locale, live } = input;
  const files = await readZip(input.base),
    template = await readZip(input.template);
  const decode = (b?: Uint8Array) => new TextDecoder().decode(b);
  const read = (name: string) => decode(files.get(name));
  const put = (name: string, xml: string) =>
    files.set(name, new TextEncoder().encode(xml));
  const warnings = new Set<string>();
  const source = parseXml(
    decode(template.get("word/document.xml")),
    "template",
  );
  if (!template.has("word/styles.xml") || !descendants(source, "body").length)
    throw Error(t("badTemplate"));
  for (const part of [
    "word/styles.xml",
    "word/theme/theme1.xml",
    "word/fontTable.xml",
  ]) {
    const b = template.get(part);
    if (b) files.set(part, b);
  }
  const doc = parseXml(read("word/document.xml"), "document");
  const body = descendants(doc, "body")[0];
  const section = firstChild(body, "sectPr")!;
  const layout = descendants(source, "sectPr").at(-1);
  for (const key of ["pgSz", "pgMar", "cols", "docGrid"]) {
    const value = layout && firstChild(layout, key);
    if (value) {
      const imported = doc.importNode(value, true);
      const old = firstChild(section, key);
      if (old) old.replaceWith(imported);
      else section.append(imported);
    }
  }
  const definitions = footnotes(text),
    numbers = objects(text);
  if (numbers.bad.length)
    throw Error(
      t("crossIssue") + " · " + numbers.bad.map((x) => x.key).join(", "),
    );
  let main = text;
  for (const note of [...definitions.values()].reverse()) {
    if (note.duplicate || !note.refs.length)
      throw Error(t("notesInvalid") + " · " + note.id);
    main = main.slice(0, note.from) + main.slice(note.to);
  }
  const tokens = markdown(main);
  const cites: Citation[] = [];
  const bodyTokens = new Map<string, Token[]>();
  const noteIndex = new Map<Citation, number>();
  let seq = 0;
  for (const block of tokens)
    for (const token of block.children || []) {
      if (token.type === "citation") cites.push(token.meta as Citation);
      if (token.type !== "noteRef") continue;
      const note = definitions.get(token.content);
      if (!note) throw Error(t("notesInvalid") + " · " + token.content);
      const noteBlocks = markdown(note.body);
      if (noteBlocks.some((x) => x.type === "code_block" || x.type === "fence"))
        throw Error(t("notesInvalid") + " · " + note.id);
      const inner = noteBlocks
        .filter((x) => x.type === "inline")
        .flatMap((x, i) =>
          i
            ? [{ type: "hardbreak" } as Token, ...(x.children || [])]
            : x.children || [],
        );
      if (!inner.length || inner.some((x) => x.type === "noteRef"))
        throw Error(t("notesInvalid") + " · " + note.id);
      bodyTokens.set(token.content, inner);
      seq++;
      for (const node of inner)
        if (node.type === "citation") {
          cites.push(node.meta as Citation);
          noteIndex.set(node.meta as Citation, seq);
        }
    }
  for (const id of definitions.keys())
    if (!bodyTokens.has(id)) throw Error(t("notesInvalid") + " · " + id);
  const items = new Map(
    input.refs.map((csl) => [csl.id as string, { cite: csl.id, csl } as Item]),
  );
  const { labels, bibliography } = renderCitations(
    cites,
    items,
    style,
    locale,
    input.lang,
    noteIndex,
  );
  const anchors = new Map(
    [...bibliography.keys()].map((key, i) => [key, "zw_ref_" + (i + 1)]),
  );
  const relPath = "word/_rels/document.xml.rels";
  const rels = parseXml(read(relPath), relPath);
  for (const rel of Array.from(rels.documentElement.children))
    if (rel.getAttribute("TargetMode") === "External") rel.remove();
  const noteRelations = () =>
    parseXml(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>',
      "note links",
    );
  const parts = { footnote: noteRelations(), endnote: noteRelations() };
  let active: NoteDef["kind"] | undefined;
  let next = 0;
  function relationship(kind: string, target: string) {
    const targetRels = active ? parts[active] : rels;
    const rel = targetRels.createElementNS(
      targetRels.documentElement.namespaceURI,
      "Relationship",
    );
    const id = "zw" + ++next;
    rel.setAttribute("Id", id);
    rel.setAttribute(
      "Type",
      "http://schemas.openxmlformats.org/officeDocument/2006/relationships/" +
        kind,
    );
    rel.setAttribute("Target", target);
    if (kind === "hyperlink") rel.setAttribute("TargetMode", "External");
    targetRels.documentElement.append(rel);
    return id;
  }
  if (live) {
    const prefs = Object.entries(zoteroPrefs(style, input.lang)).map(
      ([k, v], i) =>
        '<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="' +
        (i + 2) +
        '" name="' +
        k +
        '"><vt:lpwstr>' +
        esc(v) +
        "</vt:lpwstr></property>",
    );
    put(
      "docProps/custom.xml",
      read("docProps/custom.xml").replace(
        "</Properties>",
        prefs.join("") + "</Properties>",
      ),
    );
  }
  function citation(c: Citation) {
    const author = authorText(c, items, input.lang || "ru-RU");
    const formatted = (labels.get(c.raw) || c.raw).slice(
      live ? author.length : 0,
    );
    const label = run(formatted);
    if (!live) {
      const linked = (text: string, anchor?: string) =>
        anchor
          ? '<w:hyperlink w:anchor="' +
            anchor +
            '">' +
            run(text) +
            "</w:hyperlink>"
          : run(text);
      // Resolve bibliography numbers after CSL has sorted the group.
      if (
        c.keys.length > 1 &&
        formatted.startsWith("[") &&
        formatted.endsWith("]")
      ) {
        const parts = formatted.slice(1, -1).split(/;\s*/);
        const targets = parts.map((part) => {
          const number = /^(?:[^\d]*?\s)?(\d+)(?:,|$)/.exec(part)?.[1];
          return c.keys
            .map((key) => anchors.get(key))
            .find((a) => a === "zw_ref_" + number);
        });
        if (
          parts.length === c.keys.length &&
          targets.every(Boolean) &&
          new Set(targets).size === parts.length
        )
          return (
            run("[") +
            parts.map((part, i) => linked(part, targets[i])).join(run("; ")) +
            run("]")
          );
      }
      if (
        c.keys.length > 1 &&
        formatted.startsWith("(") &&
        formatted.endsWith(")")
      ) {
        const parts = formatted.slice(1, -1).split(/;\s*/);
        const targets = parts.map((part) =>
          c.keys.filter((key) => {
            const rec = items.get(key)?.csl;
            const family =
              rec?.author?.[0]?.family || rec?.author?.[0]?.literal;
            const year = rec?.issued?.["date-parts"]?.[0]?.[0];
            return (
              family &&
              year &&
              part.includes(family) &&
              part.includes(String(year))
            );
          }),
        );
        if (
          parts.length === c.keys.length &&
          targets.every((keys) => keys.length === 1) &&
          new Set(targets.flat()).size === parts.length
        )
          return (
            run("(") +
            parts
              .map((part, i) => linked(part, anchors.get(targets[i][0])))
              .join(run("; ")) +
            run(")")
          );
      }
      return linked(formatted, anchors.get(c.keys[0]));
    }
    const citationItems = c.keys.map((key, i) => {
      const { id, uri, data } = live[key];
      return {
        id,
        uris: [uri],
        itemData: { ...data, id },
        ...citeOptions(c.entries[i]),
      };
    });
    return (
      (author ? run(author) : "") +
      field(
        "ZOTERO_ITEM CSL_CITATION " +
          JSON.stringify({
            citationID: crypto.randomUUID().slice(0, 8),
            properties: { noteIndex: noteIndex.get(c) || 0 },
            citationItems,
            schema:
              "https://github.com/citation-style-language/schema/raw/master/csl-citation.json",
          }),
        label,
      )
    );
  }
  function referenceText(key: string, title: string) {
    const doi = items.get(key)?.csl.DOI;
    if (live || !doi || !/^10\.\d{4,9}\/[^\s<>"\\]+$/i.test(doi))
      return run(title);
    const start = title.lastIndexOf(doi);
    if (start < 0) return run(title);
    const id = relationship(
      "hyperlink",
      "https://doi.org/" + doi.replaceAll("#", "%23").replaceAll("?", "%3F"),
    );
    return (
      run(title.slice(0, start)) +
      '<w:hyperlink r:id="' +
      id +
      '">' +
      run(doi) +
      "</w:hyperlink>" +
      run(title.slice(start + doi.length))
    );
  }
  function refs() {
    const entries = [...bibliography].map(
      ([key, title], i) =>
        '<w:bookmarkStart w:id="' +
        (1 + i) +
        '" w:name="' +
        anchors.get(key) +
        '"/>' +
        referenceText(key, title) +
        '<w:bookmarkEnd w:id="' +
        (1 + i) +
        '"/>',
    );
    return live
      ? paragraph(
          field(
            'ZOTERO_BIBL {"uncited":[],"omitted":[],"custom":[]} CSL_BIBLIOGRAPHY',
            entries.join("<w:r><w:br/></w:r>") || run("Zotero → Refresh"),
          ),
          "Bibliography",
        )
      : entries.map((s) => paragraph(s, "Bibliography")).join("");
  }

  const types = parseXml(read("[Content_Types].xml"), "content types");
  async function image(tok: Token) {
    const src = String(tok.attrGet("src") || "");
    const blob = input.images[src];
    if (!/^image\d+\.(png|jpe?g|gif|webp)$/i.test(src) || !blob) {
      warnings.add(t("missingPicture") + src);
      return run(tok.content || src);
    }
    const ext = src.split(".").pop()!.toLowerCase();
    let w = 480,
      h = 320;
    if (typeof createImageBitmap === "function") {
      const picture = await createImageBitmap(blob);
      const scale = Math.min(1, 535 / picture.width, 790 / picture.height);
      w = picture.width * scale;
      h = picture.height * scale;
      picture.close();
    }
    const size =
      ' cx="' + Math.round(w * 9525) + '" cy="' + Math.round(h * 9525) + '"';
    if (
      !Array.from(types.documentElement.children).some(
        (n) => n.getAttribute("Extension") === ext,
      )
    ) {
      const type = types.createElementNS(
        types.documentElement.namespaceURI,
        "Default",
      );
      type.setAttribute("Extension", ext);
      type.setAttribute(
        "ContentType",
        "image/" + (ext === "jpg" ? "jpeg" : ext),
      );
      types.documentElement.prepend(type);
    }
    files.set("word/media/" + src, new Uint8Array(await blob.arrayBuffer()));
    const id = relationship("image", "media/" + src);
    return (
      "<w:r><w:drawing><wp:inline><wp:extent" +
      size +
      '/><wp:docPr id="' +
      next +
      '" name="' +
      src +
      '"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="' +
      src +
      '"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="' +
      id +
      '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext' +
      size +
      ' /></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'
    );
  }
  const notes = { footnote: [] as string[], endnote: [] as string[] };
  const bookmarkIds = new Map(
    [...numbers.map.keys()].map((k, i) => [k, bibliography.size + i + 1]),
  );
  function objectXml(tok: Token) {
    const target = numbers.map.get(tok.content);
    if (!target) throw Error(t("crossIssue") + " · " + tok.content);
    const { kind, number, bookmark } = target;
    const id = bookmarkIds.get(tok.content)!;
    const ref = tok.type === "crossRef";
    const title = objectLabel(kind, input.lang === "en-US");
    const code = ref
      ? "REF " + bookmark + " \\h"
      : "SEQ ZW" + kind + " \\* ARABIC";
    const value = field(code, run(String(number)), false);
    const xml = ref
      ? value
      : '<w:bookmarkStart w:id="' +
        id +
        '" w:name="' +
        bookmark +
        '"/>' +
        value +
        '<w:bookmarkEnd w:id="' +
        id +
        '"/>';
    return kind === "eq"
      ? (ref ? run(title + " (") : run("(")) + xml + run(")")
      : run(title + " ") + xml;
  }
  async function noteXml(tok: Token) {
    const note = definitions.get(tok.content)!;
    const kind = note.kind;
    const n = notes[kind].length + 1;
    active = kind;
    const content = await inline(bodyTokens.get(tok.content)!);
    active = undefined;
    const mark = (suffix: string) =>
      '<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:' +
      kind +
      suffix +
      "/></w:r>";
    notes[kind].push(
      "<w:" +
        kind +
        ' w:id="' +
        n +
        '">' +
        paragraph(
          mark("Ref") + run(" ") + content,
          kind === "footnote" ? "FootnoteText" : "EndnoteText",
        ) +
        "</w:" +
        kind +
        ">",
    );
    return mark('Reference w:id="' + n + '"');
  }
  async function inline(tokens: Token[]) {
    let xml = "";
    const formats: string[] = [];
    for (const [index, tok] of tokens.entries()) {
      switch (tok.type) {
        case "text":
          xml += run(
            tokens[index + 1]?.type === "noteRef"
              ? tok.content.trimEnd()
              : tok.content,
            formats.join(""),
          );
          break;
        case "em_open":
          formats.push("<w:i/>");
          break;
        case "strong_open":
          formats.push("<w:b/>");
          break;
        case "s_open":
          formats.push("<w:strike/>");
          break;
        case "s_close":
        case "em_close":
        case "strong_close":
          formats.pop();
          break;
        case "link_open": {
          const href = String(tok.attrGet("href") || "");
          const attr = href.startsWith("#")
            ? 'w:anchor="' + esc(href.slice(1)) + '"'
            : 'r:id="' + relationship("hyperlink", href) + '"';
          xml += "<w:hyperlink " + attr + ">";
          formats.push('<w:rStyle w:val="Hyperlink"/>');
          break;
        }
        case "link_close":
          formats.pop();
          xml += "</w:hyperlink>";
          break;
        case "code_inline":
          xml += run(tok.content, '<w:rStyle w:val="VerbatimChar"/>');
          break;
        case "softbreak":
          xml += run(" ");
          break;
        case "hardbreak":
          xml += "<w:r><w:br/></w:r>";
          break;
        case "image":
          xml += await image(tok);
          break;
        case "number":
        case "crossRef":
          xml += objectXml(tok);
          break;
        case "noteRef":
          xml += await noteXml(tok);
          break;
        case "citation":
          xml += citation(tok.meta as Citation);
          break;
        case "equation":
          try {
            xml += equation(tok.content, tok.markup === "$$");
          } catch {
            warnings.add(t("equationFallback"));
            xml += run(tok.markup + tok.content + tok.markup);
          }
          break;
        default:
          xml += run(tok.content);
      }
    }
    return xml;
  }
  let output = "",
    quote = 0,
    prefix = "",
    inTable = false,
    heading = "",
    seenRefs = false;
  const lists: (number | null)[] = [];
  for (const tok of tokens) {
    switch (tok.type) {
      case "heading_open":
        heading = "Heading" + tok.tag.slice(1);
        break;
      case "heading_close":
        heading = "";
        break;
      case "blockquote_open":
        quote++;
        break;
      case "blockquote_close":
        quote--;
        break;
      case "ordered_list_open":
        lists.push(Number(tok.attrGet("start") || 1));
        break;
      case "bullet_list_open":
        lists.push(null);
        break;
      case "ordered_list_close":
      case "bullet_list_close":
        lists.pop();
        break;
      case "list_item_open":
        prefix =
          lists.at(-1) === null
            ? "• "
            : String(lists[lists.length - 1]!++) + ". ";
        break;
      case "table_open":
        inTable = true;
        output +=
          '<w:tbl><w:tblPr><w:tblStyle w:val="Table"/></w:tblPr><w:tblGrid/>';
        break;
      case "table_close":
        output += "</w:tbl>";
        inTable = false;
        break;
      case "tr_open":
        output += "<w:tr>";
        break;
      case "tr_close":
        output += "</w:tr>";
        break;
      case "td_open":
      case "th_open":
        output += "<w:tc>";
        break;
      case "td_close":
      case "th_close":
        output += "</w:tc>";
        break;
      case "code_block":
      case "fence":
        for (const line of tok.content.trimEnd().split("\n"))
          output += paragraph(run(line, '<w:rStyle w:val="VerbatimChar"/>'));
        break;
      case "hr":
        output += paragraph(run("———"));
        break;
      case "inline": {
        if (/^:::\s*\{#refs\}\s*:::$/.test(tok.content.trim())) {
          if (!seenRefs) output += refs();
          seenRefs = true;
          break;
        }
        const content = await inline(tok.children || []);
        output += paragraph(
          (prefix ? run(prefix) : "") + content,
          heading || (inTable ? "TableText" : quote ? "BlockText" : "BodyText"),
        );
        prefix = "";
        break;
      }
    }
  }
  if (!seenRefs && cites.length) output += refs();
  const xml = read("word/document.xml").replace(
    /<w:body>[\s\S]*?<\/w:body>/,
    () =>
      "<w:body>" +
      output +
      new XMLSerializer().serializeToString(section) +
      "</w:body>",
  );
  for (const kind of ["footnote", "endnote"] as const) {
    const plural = kind + "s",
      path = "word/" + plural + ".xml";
    if (!notes[kind].length && !files.has(path)) continue;
    if (
      !Array.from(rels.documentElement.children).some((r) =>
        r.getAttribute("Type")?.endsWith("/" + plural),
      )
    )
      relationship(plural, plural + ".xml");
    if (
      !Array.from(types.documentElement.children).some(
        (r) => r.getAttribute("PartName") === "/" + path,
      )
    ) {
      const node = types.createElementNS(
        types.documentElement.namespaceURI,
        "Override",
      );
      node.setAttribute("PartName", "/" + path);
      node.setAttribute(
        "ContentType",
        "application/vnd.openxmlformats-officedocument.wordprocessingml." +
          plural +
          "+xml",
      );
      types.documentElement.append(node);
    }
    const separator = (id: number, type: string) =>
      "<w:" +
      kind +
      ' w:id="' +
      id +
      '" w:type="' +
      type +
      '"><w:p><w:r><w:' +
      type +
      "/></w:r></w:p></w:" +
      kind +
      ">";
    const head = read("word/document.xml")
      .match(/<w:document\b[^>]*>/)?.[0]
      .replace("<w:document", "<w:" + plural);
    const part =
      head +
      separator(-1, "separator") +
      separator(0, "continuationSeparator") +
      notes[kind].join("") +
      "</w:" +
      plural +
      ">";
    parseXml(part, path);
    put(path, part);
    put("word/_rels/" + plural + ".xml.rels", serializeXml(parts[kind]));
  }
  parseXml(xml, "word/document.xml");
  put("word/document.xml", xml);
  put(relPath, serializeXml(rels));
  put("[Content_Types].xml", serializeXml(types));
  const bytes = await writeZip([...files]);
  return {
    bytes: bytes.slice().buffer,
    warnings: [...warnings],
  };
}
