-- Local-only export. Resolve only known item/attachment pairs from the trial.
local path = PANDOC_SCRIPT_FILE
if not pandoc.path.is_absolute(path) then path=pandoc.path.join({pandoc.system.get_working_directory(),path}) end
local resources = pandoc.path.directory(pandoc.path.normalize(path))
local vault = pandoc.path.directory(pandoc.path.directory(resources))
local index = pandoc.path.join({vault .. "-setup", "zotlit-catalog", "links.json"})
local lookup, quote
local function escape(s)
  local parts={}
  for i=1,#s do parts[i]=string.format("%%%02X",string.byte(s,i)) end
  return table.concat(parts)
end
local function resolve(link)
  if not link.target:match("^obsidian://zotlit%-fragment%?") then return end
  if not lookup then
    local f = assert(io.open(index, "rb"))
    lookup = pandoc.json.decode(f:read("*a"))
    f:close()
  end
  local q = {}
  for k,v in link.target:gmatch("[?&]([%w]+)=([^&]+)") do q[k] = v end
  local url = lookup[(q.item or "").."/"..(q.attachment or "")]
  if not url or not url:match("^file:///%a:/") then return end
  if q.html == "1" then
    if q.ref and q.ref:match("^[%w%.%:%-_]+$") then
      url = url .. "#" .. q.ref
    elseif q.selection and quote and #quote>0 and #quote<450 then
      url = url .. "#:~:text=" .. escape(quote)
    end
  elseif q.page and q.page:match("^%d+$") then
    url = url .. "#page=" .. q.page
  else return end
  link.target = url
  return link
end
function Pandoc(doc)
  for i,block in ipairs(doc.blocks) do
    doc.blocks[i]=block:walk({Link=resolve})
    quote=block.t=="BlockQuote" and pandoc.utils.stringify(block) or nil
  end
  return doc
end
