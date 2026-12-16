# ZotWrite for Obsidian

[Русский](README.ru.md) · [Download](https://github.com/NixWrk/obsidian-zotwrite/releases/latest) · [First citation](#write-and-cite) · [Word export](#word-export) · [Settings](#settings-and-sync)

Read Zotero papers beside your draft. Select a passage to insert a quote with its citation and a link back to the source. Export your note and bibliography to Word.

![Note with a quotation, selected text in the HTML reader and the Zotero collection tree](../docs/preview-en.png)

*Fictional papers · [Full size](../docs/preview-en.png) · [Russian interface in dark mode](../docs/preview-ru.png)*

## Installation and updates

Use Windows, Obsidian Desktop 1.15.1 or later and a local Zotero library. Open Zotero once and download the attachments you need. The standard release exports DOCX without a separate Pandoc installation.

In **Settings → Community plugins → Browse**, search for [ZotWrite](https://community.obsidian.md/plugins/zotwrite). Select **Install** and then **Enable**.

<details>
<summary>Can’t find ZotWrite? Install the three release files manually</summary>

1. Close Obsidian. Create `.obsidian/plugins/zotwrite/` inside your vault.
2. Save all three files in that folder — [main.js](https://github.com/NixWrk/obsidian-zotwrite/releases/latest/download/main.js) · [manifest.json](https://github.com/NixWrk/obsidian-zotwrite/releases/latest/download/manifest.json) · [styles.css](https://github.com/NixWrk/obsidian-zotwrite/releases/latest/download/styles.css).
3. Reopen Obsidian and enable **ZotWrite** under **Settings → Community plugins**.

To update manually, replace those three files. Keep `data.json` for your settings and citation key history.

</details>

The status bar shows library and item counts when indexing finishes. The interface follows Obsidian’s language (Russian or English, with English as the fallback). The citation style is independent.

## Write and cite

1. Open a note in editing mode, put the cursor where you want the citation and click **Find article**.
2. Expand a library and pick a collection. Search within it by author, title, journal, year or DOI. A count of **3 + 12** means three papers here and twelve more in subcollections. Direct results appear first, followed by groups for each subcollection. Turn off **Include subcollections** to see only the first group.
3. Open **PDF** or **HTML**, select a passage and drag the highlighted text inside the frame to the **Insert here** caret in your note. Press **Esc** to cancel. **Insert quote** uses the editor cursor or replaces the selection. The reader shows the destination note, line and column. For a paraphrase, click **Insert citation** directly in the results.

   Follow an internal HTML link to briefly highlight the linked figure, table, equation or reference.

   In a narrow PDF pane, click the expand icon to enlarge the page. Click the percentage to fit it again. **HTML RU · PDF** means the file name identifies an attached PDF as its source. It does not confirm the page of a quote.
4. In Live Preview or Reading view, click a formatted citation to return to its passage. A bibliography entry opens the first linked passage and reveals the paper in its Zotero collection. If no passage is linked, ZotWrite opens an available PDF or HTML. Click the reader title for article details.

Markdown keeps a Pandoc key such as `[@lane2025]`. ZotWrite adds a page locator when it can confirm the printed page number. [How translated passages are matched](#matching-translated-passages)

### Search and review

| Task | Action |
| --- | --- |
| Browse without a title | Expand the collection tree. Click **Collections** to collapse it while keeping the selected collection visible. |
| Widen a search | If there are no results, choose **Search all libraries** to keep your query and remove the folder filter. |
| Choose a result with the keyboard | In the search field use ↑ and ↓. **Enter** opens the selected work and **Shift+Enter** inserts a citation. In your draft type `@` followed by two characters. |
| Check sources | Open **Sources** and click the mention count repeatedly to cycle through citations. **Check sources** flags missing keys and page numbers. |
| Copy references | In **Sources** click **Select references**, then press **Ctrl+C**. |
| Reset zoom | Use − and + in the reader, or click the percentage to return to 100%. |

Hover over an icon to see its label or over the authors for the full list. A title without a local attachment opens an item card with a DOI link when available. Copy and paste also work in the same window.

Use **Quick search in a dialog** from the command palette or assign shortcuts in **Settings → Hotkeys**. You can hide the editor toolbar and use the ribbon or command palette instead.

## Research and reading

Choose a collection and open **Research** in the sidebar. Filter by tag, year or journal, give the search a name and save it. Results follow catalog updates.

- Select two or more papers and choose **Compare selected** to insert a Markdown table with a citation in each row. Open **Article details → Literature note** to insert a reusable template into the active note.
- The **Citation graph** distinguishes related Zotero items, citations recorded as `Cites: @first, @second` in Extra and papers cited together in a group. For more than 32 connected papers, use the list of links.
- Select text and choose **Highlight** to save a color and comment. Find passages by source, color or text in **Research**. Zotero annotations are read locally. Your changes stay in `data.json`.
- Choose **Read side by side**. Click a mapped paragraph in either language, then **Show in PDF**. ZotWrite verifies the PDF checksum and distinguishes the PDF sheet from a confirmed printed page. Turn off **Sync by block** to scroll independently. Without a shared map the panes scroll independently.
- Use **Capture region** in a PDF or **Figures and tables** in HTML. Check the caption and preview before inserting. Simple tables remain editable. Check the image preview for merged cells and math, or capture the corresponding PDF region. PNGs go into the vault attachment folder.

## Offline bibliography

On desktop open **Research → Offline bibliography**, select libraries and click **Update offline copy**. Sync `ZotWrite-library.json` in the vault root and your note to your phone. The file includes citation keys, record identifiers and publication metadata. It excludes attachment paths and personal comments. Keep it private if your reading list is sensitive.

Expand a conflicting record to compare versions. The vault version wins by default. Cancel before applying to leave the file unchanged. Deselecting a library skips future updates and keeps its existing records. Rename the file to start a new copy.

On mobile open a note and choose **Insert citation**. Reading view formats citations and the reference list using the built-in GOST style. Mobile support is experimental and tested with a simulated host. The attachment reader, automatic Zotero discovery and Word export require the desktop version.

## Settings and sync

Click the sliders on the note toolbar. The button shows the current style when space permits.

**This note** changes the citation style and Word template for the named note. Select **Vault defaults** in either list to restore that setting. Changes are saved in the note properties.

<img src="../docs/settings-en.png" alt="Example note using the vault’s numeric GOST style and default Word template" width="500">

**Vault defaults** has two sections.

- **Citations and Word** — choose a CSL style from Zotero, your vault or the bundled numeric GOST R 7.0.5–2008 style. Set a Word template, cover page and appendix here.
- **Editor and Zotero** — show or hide the toolbar, configure startup and refresh the local catalog.

Hover over a dropdown to see the full style name or file path. Style changes update the preview, bibliography and source panel. Export a new copy to update a previously generated DOCX.

The refresh button next to search rereads the local catalog. To open Zotero on startup, enable **Open Zotero at startup** in vault defaults. The system URI handler may bring Zotero to the foreground. This option is off by default.

Click the refresh icon next to library search to rescan local data. The plugin also checks for changes every minute. The cloud icon beside search opens Zotero so you can check the active profile and run sync. Zotero manages [cloud sync](https://www.zotero.org/support/sync) and attachment downloads. The plugin reads local databases and never writes to them.

## Cite several works together

1. Drag a paper title from the library into the note or choose **Insert a citation or group**.
2. In Live Preview, right-click or **Shift+click** the citation to edit it. A regular click opens the paper. From the keyboard, put the cursor in the citation and run **Insert a citation or group** from the command palette.
3. Search by author, title or DOI. Choose a locator type and number or range for each work. Use the arrows to reorder sources. A journal style may apply its own sort order.

For example, `[@lane2025, fig. 2; @park2024, pp. 12–15]` points to a figure in one paper and pages in another. Cite the same paper again with a different locator. In a publication DOCX, separate numbers in a semicolon-separated numeric group link to their respective entries. Distinct author–year entries separated by semicolons also get individual links when they can be matched unambiguously. Collapsed ranges and ambiguous groups link to the first work.

If Zotero keys change, run **Update keys in this note** and review the replacements before applying them. The command skips code and ambiguous aliases. Undo all replacements with one **Ctrl+Z**.

For a dependent journal style, install both the journal style and its parent in Zotero. ZotWrite reads the local parent rules and preserves the journal style identifier in Word fields.

### Authors, locators and notes

Open **Author and surrounding text** in the citation editor. **Author in text** works with a single source, for example `@lane2025 [pp. 12–15, 20]`. The name becomes ordinary prose in Word and the year or number remains in the live field. Choose **Omit author** if the sentence already names the author. A citation with both a prefix and suffix can look like `[see -@lane2025, p. 12, 16–18, for comparison]`.

Choose **Place citation** to move a citation between the text, a footnote and an endnote. Place the cursor on the note marker and click the quote button to edit it. Moving a note back carries its comment along. A note with multiple markers cannot be moved. ZotWrite uses Markdown footnotes and reserves `[^zw-e-1]` and similar IDs for Word endnotes. Other named notes become footnotes. Nested notes and code blocks inside notes are unsupported.

## Journal profiles

1. Open the sliders for the current note or vault and select **+** beside **Journal profile**. Choose a name, language, CSL, DOCX template and rules for DOIs, issue numbers, pages and web records. Editing a shared profile changes it for all notes that use it.
2. Note properties `csl`, `lang` (en-US or ru-RU) and `reference-doc` override profile values. The note stores its selection in `zotwrite-journal`. Profiles live in the vault’s plugin data. Changing the language formats citations and numbered labels. The manuscript and headings stay as written.
3. Choose **Check sources**. The report separates missing records, required metadata, optional fields, missing page locators and broken labels. Click a row to highlight the passage. Return to the report or the original position using the buttons below the text. Manually entered page numbers still need verification against the source.

### Figures, tables and equations

Use **#** to create a named number or insert a reference. Place `{#fig:method}` before a caption, `{#tbl:data}` before a table title or `{#eq:model}` after a display equation. Choose the caption from **#** to insert `[@fig:method]`. Live Preview numbers the labels and links to the caption. After reordering objects in Word, select the text and press F9 to update the SEQ and REF fields.

In **Word**, check **Preview before saving** and choose a document type. Review the text, references and notes before writing the DOCX. The preview shows formula text and image placeholders. Check pagination and template layout in Word. Both builds use the built-in DOCX writer for advanced citation syntax, notes and numbering.

## Word export

Expand the style details before exporting to check the source of each setting and the CSL identifier. Zotero Refresh can change abbreviations and punctuation if the installed style differs. Duplicate a profile for another journal or clear note overrides. Preview includes figures, tables, equations, footnotes (F) and endnotes (E). Word determines page breaks.


Each export creates a new file under `ZotWrite Exports`.

| Word menu | Use |
| --- | --- |
| Edit · live Zotero citations | Produces Zotero citation and bibliography fields. In Word, run **Zotero → Refresh**. Use **Add/Edit Citation** to change a locator. Requires the Zotero Word add-in, library access and a matching style. |
| For publication | Links citations to bibliography entries inside the DOCX. The built-in publication style separates volume, issue, pages or article number, and DOI. |
| Personal copy · local file paths | Includes absolute paths on your computer. Keep this copy private. The viewer controls jumps to PDF pages and HTML anchors. |

**Keep links to PDF and HTML in the text** applies to this export only. Leave it unchecked for submission. Checking it keeps ZotWrite links to the original passages for editing and sharing. The personal copy option is always visible. The source note is unchanged.

Before export, expand the warnings to see records classified as web pages, missing citation keys or journal articles with incomplete details. Check those records in Zotero and refresh the catalog. ZotWrite uses the parent record type, even if you read an HTML attachment. Bibliographic fields have priority over recognized lines in Extra. Free-form notes are excluded. The selected CSL determines which fields appear. The built-in publication style adapts [Dmitriy Rybakov’s numeric GOST style](resources/default.csl) under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). The bundled style for live fields keeps the Zotero GOST identifier. Refreshing fields applies the style installed in Zotero.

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

<details>
<summary>Historical text matching results for versions 0.2 and 0.3</summary>

| Local sample | Version | Original paragraph | PDF link | Citation page |
| --- | --- | ---: | ---: | ---: |
| 40 articles, 120 passages | 0.2.0 | 88 | 70 | 36 |
| Same sample | 0.3.0 | 106 | 99 | 69 |
| 20 additional articles, 60 passages | 0.2.0 | 51 | 32 | 7 |
| Same additional sample | 0.3.0 | 54 | 40 | 19 |

These historical counts measure coverage. Individual matches were not manually verified. The samples used three long Russian paragraphs per paper, short PDFs up to 30 pages and attachments up to 5 MB. Check the highlighted passage before citing it.

</details>

## Upgrading from Zotero Science

The plugin ID changed from `zotero-science` to `zotwrite`. Disable the previous plugin before installing ZotWrite. To keep your settings and citation key history, close Obsidian and copy the old `.obsidian/plugins/zotero-science/data.json` into the new `.obsidian/plugins/zotwrite/` folder before first use. If you have already configured ZotWrite, back up the new settings before replacing them. Reassign custom command hotkeys if necessary.

Existing `obsidian://science-fragment` links still open. New links use `obsidian://zotwrite-fragment`. Previous Word files stay in `Science Exports`. New files go to `ZotWrite Exports`.

## Limitations and privacy

- See [access and privacy](../README.md#local-data-and-privacy) for the read-only access to Zotero files outside the vault and the user-triggered clipboard events.
- Desktop library discovery supports registered Windows profiles. Keep `data.json` private. It contains key history and the primary profile path.
- The HTML reader disables scripts, external images and site styles. It supports embedded images, tables and TeX formulas. There is no OCR. PDF search requires a text layer and direct selections are limited to one page.
- The offline mode accepts ZotWrite’s own library format. Avoid enabling multiple handlers for legacy ZotLit links in the same vault.

## Development

`Start.cmd` runs the [legacy ZotLit prototype](../PROTOTYPE.ru.md). The standalone plugin does not require ZotLit, Python, Pandoc GUI or Better BibTeX.

From the repository root with Node.js 22.18+ and npm, run

```sh
npm ci --ignore-scripts --legacy-peer-deps
npm run check
npm run lint
npm test
```

The standard build produces `plugin/dist/zotwrite/` and a local `plugin/dist/zotwrite.zip`. The optional `npm run build:pandoc` builds the previous offline Pandoc engine under `plugin/dist/pandoc/`. Its main.js exceeds the 5 MB Sync Standard limit. Use one build per vault. To include the separate Zotero Automation test, set `ZOTWRITE_FIXTURE` to the directory containing source.pdf, original.html, ru.html and expected.json.

Update the root manifest, versions.json, package files and plugin/RELEASE.md before pushing a numeric version tag. The [release workflow](../.github/workflows/release.yml) runs tests and generates GitHub attestations for the three published files.

[Third-party notices](NOTICES.md) · [DOCX merger license](src/vendor/LICENSE) · [Roadmap (RU)](../docs/ROADMAP.ru.md)
