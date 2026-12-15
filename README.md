# ZotWrite

**Cite Zotero papers as you write in Obsidian.** Read PDFs and HTML beside your draft. Select a passage to insert the quote, a citation and a link back to the source.

[Install](#install) · [English guide](plugin/README.md) · [Русский](plugin/README.ru.md) · [План развития](docs/ROADMAP.ru.md) · [Latest release](https://github.com/NixWrk/obsidian-zotwrite/releases/latest)

![A note with the inserted quotation on the left, its highlighted HTML source in the middle and a Zotero collection on the right](docs/preview-en.png)

*Fictional example · [Light theme in English](docs/preview-en.png) · [Тёмная тема на русском](docs/preview-ru.png)*

## Install

**Windows · Obsidian Desktop 1.15.1+ · Local Zotero library**

Open Zotero once and download the attachments you want to read. Numeric GOST and offline DOCX export are built in. No separate Pandoc installation is required.

In **Settings → Community plugins → Browse**, search for [ZotWrite](https://community.obsidian.md/plugins/zotwrite). Select **Install** and then **Enable**.

<details>
<summary>Can’t find ZotWrite? Install the three release files manually</summary>

1. Close Obsidian. Create `.obsidian/plugins/zotwrite/` inside your vault.
2. Save all three files in that folder — [main.js](https://github.com/NixWrk/obsidian-zotwrite/releases/latest/download/main.js) · [manifest.json](https://github.com/NixWrk/obsidian-zotwrite/releases/latest/download/manifest.json) · [styles.css](https://github.com/NixWrk/obsidian-zotwrite/releases/latest/download/styles.css).
3. Reopen Obsidian and enable **ZotWrite** under **Settings → Community plugins**.

To update manually, replace those three files. Keep `data.json` for your settings and citation key history.

</details>

[Upgrading from Zotero Science](plugin/README.md#upgrading-from-zotero-science)

## Your first citation

1. **Find a paper.** Open a note in editing mode and choose **Find article**. Browse Zotero collections or search by title, author or DOI.
2. **Quote or paraphrase.** Select text in a PDF or HTML article and click **Insert quote** in the reader header. For a paraphrase, choose **Insert citation** in the search results.
3. **Check the source.** Click the citation to reopen the paper. Follow the adjacent PDF or HTML link to return to the passage.

ZotWrite adds a bibliography at the end of the note. Markdown keeps the key `[@lane2025]` while Live Preview and Reading view show the formatted citation. Use the sliders to choose a style for one note or the whole vault.

Drag a title from the library into your note to cite a paper. In Live Preview, **Shift+click** a citation to add another source or change a page, figure or table number.

[Configure CSL styles](plugin/README.md#settings-and-sync) · [Match translated passages to PDF pages](plugin/README.md#matching-translated-passages)

## From reading to a draft

Open **Research** in the library sidebar to save a search, compare papers or find highlights across your sources. In the reader, **Read side by side** links matching translated paragraphs. Click a paragraph, then **Show in PDF**. Use **Capture region** for a figure or **Figures and tables** for an embedded HTML table.

On mobile, use a [portable bibliography](plugin/README.md#offline-bibliography) created on desktop. It supports offline search, citation insertion and reading view. Mobile support in 0.11.0 is experimental.

## Prepare a manuscript

Choose a [journal profile](plugin/README.md#journal-profiles) to switch CSL, language, Word template and checks together. Use **Check sources** to jump to a passage, **#** to number figures, tables and equations, and **Word → Preview before saving** to review the exported text.

## Export to Word

- **Edit** — keep live Zotero fields. In Word, use **Zotero → Refresh** with the Zotero add-in.
- **For publication** — link citations to the bibliography and include DOI links in the built-in publication style.
- **Personal copy** — select **Keep links to PDF and HTML in the text** to reveal this option. This document contains local paths.

The checkbox starts unchecked for each export. The original note keeps its links.

[Set up a journal template](plugin/README.md#word-export)

## Local data and privacy

ZotWrite reads local Zotero files **outside the vault**. It leaves the library unchanged, writes DOCX through Obsidian’s vault API and does not upload notes. Zotero handles cloud sync.

<details>
<summary>File access, WebAssembly and external links</summary>

The [catalog reader](plugin/src/catalog.ts) uses Node.js `fs` to read registered profiles, SQLite databases and WAL files, CSL styles, PDFs and HTML. The standard build bundles SQLite from sql.js as its only WebAssembly module. [Third-party notices and SHA-256](plugin/NOTICES.md)

Copy and paste events in the reader use a temporary token that expires after three minutes. The plugin does not poll the clipboard or execute shell commands. **Open DOI** opens doi.org. Optional Zotero startup uses the system URI handler and can bring Zotero to the foreground. It is off by default. Keep `data.json` private.

</details>

## Русский

**[Установка и первая цитата](plugin/README.ru.md) · [Настройки для журнала](plugin/README.ru.md#word) · [Переводы и страницы PDF](plugin/README.ru.md#проверка-перевода-и-страниц)**

В разделе **Настройки → Сторонние плагины → Обзор** найдите [ZotWrite](https://community.obsidian.md/plugins/zotwrite). Если плагин не появился в каталоге, воспользуйтесь [ручной установкой](plugin/README.ru.md#установка-и-обновление).

Откройте заметку и нажмите **Найти статью**. Справа выберите коллекцию Zotero и откройте PDF или HTML. Выделите текст и нажмите **Вставить цитату** в заголовке статьи. Если пересказываете своими словами, нажмите **Вставить ссылку** в списке работ. Список литературы появится в конце заметки.

Чтобы сослаться на работу, перетащите её название из библиотеки в заметку. В режиме живого просмотра нажмите **Shift** и щёлкните по ссылке, чтобы добавить вторую работу или указать страницу, рисунок или таблицу.

В панели **Исследование** можно сохранять подборки и сравнивать статьи. В читалке нажмите **Читать рядом**, выберите абзац перевода и нажмите **Показать в PDF**. Кнопка **Выделить область** переносит рисунок в заметку. Для телефона подготовьте [автономную библиографию](plugin/README.ru.md#автономная-библиография).

В [профиле журнала](plugin/README.ru.md#профили-журналов) выберите стиль, язык, шаблон Word и правила проверки. Кнопка **Проверить источники** переносит к проблемному месту. Кнопка **#** вставляет номера и перекрёстные ссылки. В меню **Word** можно включить предпросмотр перед сохранением.

Для отправки статьи нажмите **Word → Для публикации**. Номера цитирований ведут к списку литературы. Флажок **Оставить ссылки на PDF и HTML в тексте** по умолчанию снят. В заметке все переходы сохраняются.

<details>
<summary>Доступ к локальным файлам и внешние ссылки</summary>

[Модуль каталога](plugin/src/catalog.ts) через `fs` читает за пределами хранилища профили Zotero, базы SQLite и WAL, стили CSL, PDF и HTML. Плагин не изменяет библиотеку и не отправляет заметки на сервер. DOCX сохраняется через API хранилища Obsidian. Облачной синхронизацией управляет Zotero. В стандартную сборку встроен один модуль WebAssembly — SQLite из sql.js. [Зависимости и SHA-256](plugin/NOTICES.md)

Копирование и вставка в режиме чтения используют временную метку на три минуты. Плагин не опрашивает буфер обмена и не выполняет команды оболочки. Кнопка «Открыть DOI» открывает doi.org. Автозапуск Zotero по системной ссылке выключен по умолчанию и может вывести окно на передний план. Храните `data.json` в приватном месте.

</details>

---

[Build from source](plugin/README.md#development) · [License](plugin/LICENSE) · [Credits](plugin/NOTICES.md) · [Roadmap (RU)](docs/ROADMAP.ru.md) · [Legacy ZotLit prototype](PROTOTYPE.ru.md)

`Start.cmd` runs the legacy prototype. Use the [release files](https://github.com/NixWrk/obsidian-zotwrite/releases/latest) for ZotWrite.
