# ZotWrite for Obsidian

Read a Zotero paper beside your draft. Select a passage to insert the quote, a formatted citation and a link back to the passage. Export your note to Word when it’s ready.

[Install](#install) · [English guide](plugin/README.md) · [Инструкция на русском](plugin/README.ru.md) · [Latest release](https://github.com/NixWrk/obsidian-zotwrite/releases/latest)

![A note with the inserted quotation on the left, its highlighted HTML source in the middle and a Zotero collection on the right](docs/preview-en.png)

*Example workspace with fictional papers. [View the Russian interface in dark mode](docs/preview-ru.png).*

## Your first citation

1. **Find a paper.** Open a note in editing mode and choose **Find article**. Browse your Zotero collections or search by title, author or DOI.
2. **Quote or paraphrase.** Open a PDF or HTML attachment, select text and click **Insert quote**. To cite an idea in your own words, choose **Insert citation** directly in the results.
3. **Check the source.** Click the formatted citation to reopen the paper, or follow the PDF or HTML link to the passage. ZotWrite adds a bibliography at the end of the note. For [translated HTML](plugin/README.md#matching-translated-passages), it checks the original and PDF before adding a confirmed page.

Markdown keeps a Pandoc key such as `[@lane2025]`. Live Preview and Reading view show the selected CSL style. Click the sliders to choose a style for one note or the whole vault. Numeric GOST is included.

| When you need to… | Choose in Word export |
| --- | --- |
| Keep editing citations with the Zotero Word add-in | **Edit** · live Zotero fields, updated with **Zotero → Refresh** |
| Send a document to a colleague | **Share** · clickable citations and a formatted bibliography |
| Open files on this computer | **Personal copy** · includes private local paths |

## Install

**Windows · Obsidian Desktop 1.15.1+ · Local Zotero library**

Open Zotero once and download the attachments you want to read. The standard release creates DOCX locally without a separate Pandoc installation.

Choose **one** installation method.

- **BRAT** — select **Add beta plugin**, enter `NixWrk/obsidian-zotwrite` and choose the latest release.
- **Manual** — close Obsidian and save [main.js](https://github.com/NixWrk/obsidian-zotwrite/releases/latest/download/main.js), [manifest.json](https://github.com/NixWrk/obsidian-zotwrite/releases/latest/download/manifest.json) and [styles.css](https://github.com/NixWrk/obsidian-zotwrite/releases/latest/download/styles.css) in `.obsidian/plugins/zotwrite/` inside your vault.

Enable **ZotWrite** in **Settings → Community plugins**. The interface follows Obsidian’s language (Russian or English). [Upgrading from Zotero Science](plugin/README.md#upgrading-from-zotero-science)

## Local data and privacy

ZotWrite reads local Zotero files **outside the vault**. It leaves the library unchanged, writes DOCX through Obsidian’s vault API and does not upload notes. Zotero handles cloud sync.

<details>
<summary>File access, WebAssembly and external links</summary>

The [catalog reader](plugin/src/catalog.ts) uses Node.js `fs` to read registered profiles, SQLite databases and WAL files, CSL styles, PDFs and HTML. The standard build bundles SQLite from sql.js as its only WebAssembly module. [Third-party notices and SHA-256](plugin/NOTICES.md)

Copy and paste events in the reader use a temporary token that expires after three minutes. The plugin does not poll the clipboard or execute shell commands. **Open DOI** opens doi.org. Optional Zotero startup uses the system URI handler and can bring Zotero to the foreground. It is off by default. Keep `data.json` private.

</details>

## Русский

**[Установка и первая цитата](plugin/README.ru.md) · [Настройки для журнала](plugin/README.ru.md#word) · [Переводы и страницы PDF](plugin/README.ru.md#проверка-перевода-и-страниц)**

Откройте заметку и нажмите **Найти статью**. Справа выберите коллекцию Zotero и откройте PDF или HTML. Выделите текст и нажмите **Вставить цитату**. Если пересказываете своими словами, нажмите **Вставить ссылку** в списке работ. Список литературы появится в конце заметки.

<details>
<summary>Доступ к локальным файлам и внешние ссылки</summary>

[Модуль каталога](plugin/src/catalog.ts) через `fs` читает за пределами хранилища профили Zotero, базы SQLite и WAL, стили CSL, PDF и HTML. Плагин не изменяет библиотеку и не отправляет заметки на сервер. DOCX сохраняется через API хранилища Obsidian. Облачной синхронизацией управляет Zotero. В стандартную сборку встроен один модуль WebAssembly — SQLite из sql.js. [Зависимости и SHA-256](plugin/NOTICES.md)

Копирование и вставка в режиме чтения используют временную метку на три минуты. Плагин не опрашивает буфер обмена и не выполняет команды оболочки. Кнопка «Открыть DOI» открывает doi.org. Автозапуск Zotero по системной ссылке выключен по умолчанию и может вывести окно на передний план. Храните `data.json` в приватном месте.

</details>

---

[Build from source](plugin/README.md#development) · [License](plugin/LICENSE) · [Credits](plugin/NOTICES.md) · [Roadmap](ROADMAP.md) · [Legacy ZotLit prototype](PROTOTYPE.ru.md)

`Start.cmd` runs the legacy prototype. Use the [release files](https://github.com/NixWrk/obsidian-zotwrite/releases/latest) for ZotWrite.
