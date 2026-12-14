# ZotWrite for Obsidian

**Read, cite and write with Zotero in Obsidian.**

[Download the plugin · Скачать плагин](https://github.com/NixWrk/obsidian-zotwrite/releases/latest/download/zotwrite.zip) · [English guide](plugin/README.md) · [Инструкция на русском](plugin/README.ru.md) · [Releases](https://github.com/NixWrk/obsidian-zotwrite/releases)

## English

**Install with BRAT** — choose **Add beta plugin**, paste `NixWrk/obsidian-zotwrite` and select the latest release. For manual installation, follow the steps below. [Upgrading from Zotero Science](plugin/README.md#upgrading-from-zotero-science).

Browse Zotero collections, read a PDF or HTML article beside your note, and drag a passage into your draft. ZotWrite adds a Pandoc citation and a link back to the passage. Click a formatted citation to reopen its source. Export to Word with live Zotero fields or clickable citations.

1. Use **Windows**, **Obsidian Desktop 1.15.1+** and a local **Zotero** library.
2. Extract **zotwrite.zip** into your vault’s `.obsidian/plugins/` folder. Enable **ZotWrite** in **Settings → Community plugins**.
3. Open a note and choose **Find article → Collections** or press **Ctrl+Shift+J**. Select text and click **Insert quote**. Open **Word** to export.

The interface follows Obsidian’s language. Russian and English are available, with English as the fallback. The citation style is independent. Pandoc, SQLite, a numeric GOST style and a Word template are included.

## Русский

**Установка через BRAT** — нажмите **Add beta plugin**, вставьте `NixWrk/obsidian-zotwrite` и выберите последний релиз. Ниже описана ручная установка. [Переход с Zotero Science](plugin/README.ru.md#переход-с-zotero-science).

Открывайте коллекции Zotero и читайте PDF или HTML справа от заметки. Перетащите выделение в текст. Плагин добавит ключ Pandoc и ссылку на фрагмент. Нажмите на оформленную ссылку, чтобы вернуться к статье. Для Word можно выбрать живые поля Zotero или кликабельные ссылки.

1. Понадобятся **Windows**, **Obsidian Desktop 1.15.1+** и локальная библиотека **Zotero**.
2. Распакуйте **zotwrite.zip** в `.obsidian/plugins/` своего хранилища. Включите **ZotWrite** в разделе **Настройки → Сторонние плагины**.
3. В заметке нажмите **Найти статью → Коллекции** или **Ctrl+Shift+J**. Выделите текст и нажмите **Вставить цитату**. Для экспорта откройте меню **Word**.

При русском интерфейсе Obsidian плагин работает на русском, при остальных языках — на английском. Стиль цитирования выбирается отдельно. Pandoc, SQLite, числовой стиль ГОСТ и шаблон Word уже внутри.

---

[Source / Исходный код](plugin/) · [License / Лицензия](plugin/LICENSE) · [Credits / Авторство](plugin/NOTICES.md) · [План](ROADMAP.md)

**Legacy prototype / Старый прототип** — [ZotLit](PROTOTYPE.ru.md). `Start.cmd` runs the legacy experiment. Для установки плагина запускать `Start.cmd` не нужно.
