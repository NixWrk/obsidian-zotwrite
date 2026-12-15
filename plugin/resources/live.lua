-- Resolve only records supplied to the converter by the local plugin.
local file=assert(io.open("items.json","rb"))
local items=pandoc.json.decode(file:read("*a"))
file:close()
local function xml(s)
 return s:gsub("&","&amp;"):gsub("<","&lt;"):gsub(">","&gt;")
end
local function field(code,label)
 return '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ADDIN '..xml(code)..' </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>'..xml(label)..'</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'
end
local n=0
function Cite(node)
 local rows={}
 for _,c in ipairs(node.citations) do
  local rec=assert(items[c.id],"Missing Zotero item: "..c.id)
  rec.data.id=rec.id
  local row={id=rec.id,uris={rec.uri},itemData=rec.data}
  local suffix=pandoc.utils.stringify(c.suffix)
  if #suffix>0 then
    local labels={p="page",pp="page",chap="chapter",sec="section",para="paragraph",fig="figure",tbl="table",vol="volume",app="appendix"}
    local cleaned=suffix:gsub(" "," "):gsub("^,%s*","")
    local unit,value=cleaned:match("^(%a+)%.%s*(.+)$")
    row.label=labels[unit] or "page"
    row.locator=value or cleaned
  end
  table.insert(rows,row)
 end
 n=n+1
 local payload={citationID="science"..n,properties={noteIndex=0},citationItems=rows,schema="https://github.com/citation-style-language/schema/raw/master/csl-citation.json"}
 return pandoc.RawInline("openxml",field("ZOTERO_ITEM CSL_CITATION "..pandoc.json.encode(payload),pandoc.utils.stringify(node.content)))
end
function Div(block)
 if block.identifier=="refs" then
  return pandoc.RawBlock("openxml","<w:p>"..field('ZOTERO_BIBL {"uncited":[],"omitted":[],"custom":[]} CSL_BIBLIOGRAPHY',"Zotero → Refresh").."</w:p>")
 end
end
