// Run with Node 22+ from the repository root. No Zotero data required.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { test } = require("node:test");
const ctx = { URLSearchParams };
vm.runInNewContext(fs.readFileSync("article.cjs", "utf8"), ctx);
const origin = {vault:"Science", item:"demo", attachment:"sample"};
const fragment = {quote:"Пример [10] и [90]", page:3, selection:"2,0,2,18"};

function documentWith(...lines) {
  const items = lines.map(str => ({str,hasEOL:true}));
  return {numPages:1,getPage:async()=>({getTextContent:async()=>({items})})};
}

test("PDF links a unique reference inside the source, preserving the quote locator", async () => {
  const pdf = documentWith("REFERENCES","[10] Example");
  const text = await ctx.formatTrialQuote(origin,fragment,"demo","с. 3",pdf);
  assert.ok(text.includes("\\[[10](obsidian://zotlit-fragment?"));
  assert.ok(text.includes("page=1&selection=1%2C0%2C1%2C12"));
  assert.ok(text.includes("\\[90\\]"));
  assert.ok(text.includes("[@demo, с. 3]"));
  assert.ok(text.endsWith("page=3&selection=2%2C0%2C2%2C18)"));
});

test("PDF ambiguous, missing or unreadable references stay literal", async () => {
  for (const pdf of [documentWith("Литература","10. One","10. Two"),
                     documentWith("[10] No heading"),null]) {
    const text = await ctx.formatTrialQuote(origin,fragment,"demo","с. 3",pdf);
    assert.ok(text.includes("\\[10\\] и \\[90\\]"));
  }
});

test("HTML keeps its anchor, text range and digest without a page number", async () => {
  const refs = new Map([["10",{html:1,ref:"ref-10"}]]);
  const html = {...fragment,html:true,refs,selection:"0,18",digest:"abc"};
  const text = await ctx.formatTrialQuote(origin,html,"demo");
  assert.ok(text.includes("html=1&ref=ref-10"));
  assert.ok(text.includes("\\[90\\]"));
  assert.ok(text.includes("[@demo]"));
  assert.ok(text.includes("html=1&selection=0%2C18&digest=abc"));
  assert.ok(!text.includes("page="));
});
