# ZotWrite for Obsidian

**English** · [Русский](README.ru.md) · [Download ZotWrite](https://github.com/NixWrk/obsidian-zotwrite/releases/latest)

Read PDFs and HTML articles next to your notes, quote a passage with its source and export the draft to Word. Version 0.7.1 targets Windows with Obsidian Desktop 1.15.1 or later and a local Zotero library. The standalone plugin includes SQLite and an offline DOCX exporter. No Python, system Pandoc or additional Obsidian plugins are required.

## Installation and updates

**With BRAT** — choose **Add beta plugin**, enter `NixWrk/obsidian-zotwrite`, select the latest release and enable **ZotWrite**. Use the repository root. The [manifest](../manifest.json) matches the standalone release files.

**Manual installation**

1. Open Zotero once and make sure the library and attachments you need are available locally.
2. Close Obsidian. Create the folder below and download all three files from [the latest release](https://github.com/NixWrk/obsidian-zotwrite/releases/latest) into it.

```text
.obsidian/plugins/zotwrite/
  manifest.json
  main.js
  styles.css
```

3. Open Obsidian and enable **ZotWrite** under **Settings → Community plugins**. The status bar shows the library and item counts when indexing finishes. To open Zotero when you start the plugin, enable **Open Zotero at startup**. The system’s Zotero URI handler may bring the active window to the front. This option is off by default.

For a manual update, replace the three files with Obsidian closed. Keep `data.json` for settings and citation key history. Older standalone builds may have extra files. Version 0.7.1 reads its own bundled resources. The repository’s `Start.cmd` is only for the [legacy ZotLit prototype](../PROTOTYPE.ru.md).

## Upgrading from Zotero Science

The plugin ID changed from `zotero-science` to `zotwrite`. Disable the previous plugin before installing ZotWrite. To keep your settings and citation key history, close Obsidian and copy the old `.obsidian/plugins/zotero-science/data.json` into the new `.obsidian/plugins/zotwrite/` folder before first use. If you have already configured ZotWrite, back up the new settings before replacing them. Reassign custom command hotkeys if necessary.

Existing `obsidian://science-fragment` links still open. New links use `obsidian://zotwrite-fragment`. Previous Word files stay in `Science Exports`. New files go to `ZotWrite Exports`.

## Language

The plugin reads the Obsidian language when it loads. Russian locales use Russian. English and other locales use English. To change it, select a language in **Settings → General → Language** and restart Obsidian. Commands, buttons, dialogs, tooltips and notices follow this setting. New bibliography headings use **References** or **Список литературы**. Existing notes are left intact. The UI language does not switch your CSL style or change the Russian document locale used for GOST and Word.

## Write and cite

- Click **Find article** to open the **Zotero** tab on the right. Expand libraries and collections with the arrows. Clicking a folder name selects it and shows its works below. **Include subcollections** is on by default. Search within the selection by author, title, journal, year, DOI or collection. **Show more** loads another 40 works. Use the refresh icon to reread the local catalog.
- Click a title to open its PDF or an available HTML attachment. Author names, year and journal have separate colors. Hover over the authors for the full list. The note bibliography and Word export still follow the selected CSL style. The command palette also offers **Quick search in a dialog**. Assign shortcuts under **Settings → Hotkeys**.
- Click **PDF**, **HTML RU** or **HTML EN** to open an attachment on the right. **Enter** opens the default attachment. Use **Insert citation** or **Shift+Enter** to cite a work without quoting. Typing `@` followed by two characters also starts a search.
- Select a passage and click **Insert quote** or drag the handle into your note. The plugin inserts the quotation, a Pandoc key such as `[@smith2025, p. 102]` and a link to the passage. When available, formulas retain their TeX source. Copy and paste also work in the same window.
- In Live Preview or Reading view, click a formatted citation or bibliography entry to reopen its PDF or HTML. Grouped citations let you pick a source. If no local file is available, the item card can open its DOI. Editing the citation reveals its Markdown.
- Use **Sources** to inspect mentions or select the bibliography for copying with Ctrl+C. **Check sources** reports missing keys and page numbers. You can hide the editor toolbar and use the ribbon or command palette instead.

## Settings and sync

Click the sliders for **This note** and **Vault defaults**. Choose a CSL style from Zotero, your vault or the bundled numeric GOST R 7.0.5–2008 style. A note can override the style and Word template. Choose **Vault defaults** to inherit them again. Style changes update the preview, bibliography and source panel. Export a new copy to update a previously generated DOCX.

**Refresh and sync → Reload local libraries and styles** rescans local data. The plugin also checks for changes every minute. **Open Zotero to sync** brings up Zotero so you can check the active profile and run sync. Zotero manages [cloud sync](https://www.zotero.org/support/sync) and attachment downloads. The plugin reads local databases and never writes to them.

## Word export

Each export creates a new file under `ZotWrite Exports`.

| Word menu | Use |
| --- | --- |
| Edit · live Zotero citations | Produces Zotero citation and bibliography fields. In Word, run **Zotero → Refresh**. Use **Add/Edit Citation** to change a locator. Requires the Zotero Word add-in, library access and a matching style. |
| Share · clickable links | Produces a formatted bibliography and internal hyperlinks. Links back into Obsidian require access to the same vault and library. |
| Personal copy · local file paths | Includes absolute paths on your computer. Keep this copy private. The viewer controls jumps to PDF pages and HTML anchors. |

For a journal, add the files to your vault and set note properties like these.

```yaml
---
csl: "Journal/style.csl"
reference-doc: "Journal/template.docx"
docx-before: "Journal/cover.docx"
docx-after:
  - "Journal/appendix.docx"
---
```

You can also use `builtin:gost` or an installed Zotero style such as `zotero:ieee`. Check the formatting before submission, especially with multilingual CSL layouts.

### What the compact exporter supports

The standard release writes Markdown paragraphs, headings, quotes, lists, tables, local images, CSL citations and editable Word equations. Unsupported TeX is preserved with a warning. A reference DOCX supplies styles, fonts, theme, margins and page size. Its body and custom headers and footers are not imported. Use the cover and appendix options for extra pages. For complex Pandoc syntax, use the optional local build below.

## Matching translated passages

With a v1 source map, ZotWrite matches selected block IDs across the original HTML and translation on the same Zotero item. It checks both maps and the full PDF SHA-256, then highlights the corresponding regions using the page crop and rotation. If the PDF is missing or differs, the HTML counterpart remains available. A partial selection in a block spanning two pages links to both pages without guessing a citation page. A whole block can give a confirmed range. Without a source map, text search remains available.

For older Russian HTML, the plugin looks for the original HTML on the same Zotero item. It compares nearby paragraphs, numbers, references and formulas, then searches the PDF text layer. A paragraph link may span two PDF pages. A physical page in the viewer can differ from a journal page. If the publication number cannot be confirmed, only the PDF link is kept. Ambiguous matches can leave only the HTML link.

| Local sample | Version | Original paragraph | PDF link | Citation page |
| --- | --- | ---: | ---: | ---: |
| 40 articles, 120 passages | 0.2.0 | 88 | 70 | 36 |
| Same sample | 0.3.0 | 106 | 99 | 69 |
| 20 additional articles, 60 passages | 0.2.0 | 51 | 32 | 7 |
| Same additional sample | 0.3.0 | 54 | 40 | 19 |

These historical counts measure coverage. Individual matches were not manually verified. The samples used three long Russian paragraphs per paper, short PDFs up to 30 pages and attachments up to 5 MB. Check the highlighted passage before citing it.

## Limitations and privacy

- See [access and privacy](../README.md#english) for the read-only access to Zotero files outside the vault and the user-triggered clipboard events.
- Desktop Windows only. Registered Zotero profiles are detected locally. Keep `data.json` private. It contains key history and the primary profile path.
- The HTML reader disables scripts, external images and site styles. It supports embedded images, tables and TeX formulas. There is no OCR. PDF search requires a text layer and direct selections are limited to one page.
- Basic Pandoc keys and page locators are supported. Mobile, external bibliography-only workflows and Zotero annotation import are outside this release. Avoid enabling multiple handlers for legacy ZotLit links in the same vault.

## Development

From the repository root with Node.js 22.18+ and npm, run

```sh
npm ci --ignore-scripts --legacy-peer-deps
npm run check
npm test
```

The standard build produces `plugin/dist/zotwrite/` and a local `plugin/dist/zotwrite.zip`. The optional `npm run build:pandoc` builds the previous offline Pandoc engine under `plugin/dist/pandoc/`. Its main.js exceeds the 5 MB Sync Standard limit. Use one build per vault. To include the separate Zotero Automation test, set `ZOTWRITE_FIXTURE` to the directory containing source.pdf, original.html, ru.html and expected.json.

Update the root manifest, versions.json, package files and plugin/RELEASE.md before pushing a numeric version tag. The [release workflow](../.github/workflows/release.yml) runs tests and generates GitHub attestations for the three published files.

[Third-party notices](NOTICES.md) · [DOCX merger license](src/vendor/LICENSE) · [Roadmap](../ROADMAP.md)
