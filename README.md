# ZotWrite for Obsidian

**Read, cite and write with Zotero in Obsidian.**

[Download · Скачать](https://github.com/NixWrk/obsidian-zotwrite/releases/latest) · [English guide](plugin/README.md) · [Инструкция на русском](plugin/README.ru.md) · [Releases](https://github.com/NixWrk/obsidian-zotwrite/releases)

## English

**Install with BRAT** — choose **Add beta plugin**, paste `NixWrk/obsidian-zotwrite` and select the latest release. For manual installation, follow the steps below. [Upgrading from Zotero Science](plugin/README.md#upgrading-from-zotero-science).

Browse Zotero collections, read a PDF or HTML article beside your note, and drag a passage into your draft. ZotWrite adds a Pandoc citation and a link back to the passage. Click a formatted citation to reopen its source. Export to Word with live Zotero fields or clickable citations.

1. Use **Windows**, **Obsidian Desktop 1.15.1+** and a local **Zotero** library.
2. From the latest release, save **main.js**, **manifest.json** and **styles.css** together in `.obsidian/plugins/zotwrite/` in your vault. Enable **ZotWrite** in **Settings → Community plugins**.
3. Open a note and click **Find article**. In the **Zotero** tab on the right, expand a library and select a collection. Click a title, **PDF** or **HTML**. Select text and click **Insert quote**. Open **Word** to export.

The interface follows Obsidian’s language. Russian and English are available, with English as the fallback. The citation style is independent. The compact build creates DOCX offline and includes SQLite, a numeric GOST style and a Word template. A [separate local build](plugin/README.md#development) supports Pandoc WASM.

**Access and privacy.** ZotWrite reads registered Zotero profiles, SQLite and WAL files, CSL styles, and attached PDF and HTML files outside the vault to browse, cite and locate passages. It does not write to Zotero or send notes to a server. Cloud sync belongs to Zotero. Opening Zotero uses its registered URI. Automatic opening is off by default. Copy and paste inside the reader use only user-triggered events. An internal citation token expires after three minutes. The plugin does not poll the system clipboard or execute shell commands.

**Local processing.** [The Zotero catalog reader](plugin/src/catalog.ts) uses Node.js filesystem APIs to read files outside the vault. DOCX exports use the Obsidian vault API. The standard release embeds SQLite from sql.js as its only WebAssembly module. [Third-party notices](plugin/NOTICES.md) include its SHA-256 checksum. The worker receives the module from the bundle at startup. Selecting **Open DOI** opens an external link to doi.org.

**Translated articles.** For matching source map v1 attachments, ZotWrite links the selected block to the original HTML and verifies the PDF hash before highlighting its regions. Only confirmed publication pages are cited.

## Русский

**Установка через BRAT** — нажмите **Add beta plugin**, вставьте `NixWrk/obsidian-zotwrite` и выберите последний релиз. Ниже описана ручная установка. [Переход с Zotero Science](plugin/README.ru.md#переход-с-zotero-science).

Открывайте коллекции Zotero и читайте PDF или HTML справа от заметки. Перетащите выделение в текст. Плагин добавит ключ Pandoc и ссылку на фрагмент. Нажмите на оформленную ссылку, чтобы вернуться к статье. Для Word можно выбрать живые поля Zotero или кликабельные ссылки.

1. Понадобятся **Windows**, **Obsidian Desktop 1.15.1+** и локальная библиотека **Zotero**.
2. Скачайте из последнего релиза **main.js**, **manifest.json** и **styles.css** в папку `.obsidian/plugins/zotwrite/` хранилища. Включите **ZotWrite** в разделе **Настройки → Сторонние плагины**.
3. В заметке нажмите **Найти статью**. На вкладке **Zotero** справа раскройте библиотеку и выберите коллекцию. Нажмите на название, **PDF** или **HTML**. Выделите текст и нажмите **Вставить цитату**. Для экспорта откройте меню **Word**.

При русском интерфейсе Obsidian плагин работает на русском, при остальных языках — на английском. Стиль цитирования выбирается отдельно. Компактная сборка создаёт DOCX локально и включает SQLite, числовой стиль ГОСТ и шаблон Word. Для Pandoc WASM доступна [отдельная локальная сборка](plugin/README.ru.md#сборка).

**Доступ к данным.** Для поиска и цитирования ZotWrite читает профили Zotero, базы SQLite и WAL, стили CSL и вложения PDF и HTML за пределами хранилища. Плагин не изменяет библиотеку и не отправляет заметки на сервер. За облачную синхронизацию отвечает Zotero. Приложение открывается по системной ссылке, автоматический запуск по умолчанию выключен. Копирование и вставка в режиме чтения обрабатываются при действиях пользователя. Временная метка цитаты действует три минуты. Плагин не опрашивает буфер обмена и не выполняет команды оболочки.

**Локальная обработка.** [Модуль каталога Zotero](plugin/src/catalog.ts) читает файлы вне хранилища через модуль fs в Node.js. Для сохранения DOCX используется API хранилища Obsidian. В стандартную сборку встроен один модуль WebAssembly — SQLite из sql.js. Его контрольная сумма SHA-256 указана в [сведениях о зависимостях](plugin/NOTICES.md). При запуске модуль загружается из сборки. Кнопка «Открыть DOI» открывает внешнюю ссылку на doi.org.

**Переводы.** Для вложений с картой источника v1 ZotWrite находит абзац исходного HTML и сверяет хеш PDF перед подсветкой. В цитату попадает только подтверждённая страница издания.

---

[Source / Исходный код](plugin/) · [License / Лицензия](plugin/LICENSE) · [Credits / Авторство](plugin/NOTICES.md) · [План](ROADMAP.md)

**Legacy prototype / Старый прототип** — [ZotLit](PROTOTYPE.ru.md). `Start.cmd` runs the legacy experiment. Для установки плагина запускать `Start.cmd` не нужно.
