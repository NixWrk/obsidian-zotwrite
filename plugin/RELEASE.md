## ZotWrite 0.6.1

**English**

- Article display, translation matching, formula recovery and PDF page mapping now parse HTML offline and build the reader from an allowlist of elements.
- Find ZotWrite options in Obsidian settings search. Assign a shortcut for **Find article** under **Settings → Hotkeys** if needed.
- Updated KaTeX and fflate, revised reader and bibliography styles, and added automated Obsidian code checks.
- ZotWrite still needs read-only access to local Zotero profiles, databases, styles and attachments outside the vault.

**Русский**

- Плагин разбирает HTML локально и показывает только разрешённые элементы. Этот способ используется и при поиске оригинала, восстановлении формул и определении страниц PDF.
- Параметры ZotWrite доступны в поиске настроек Obsidian. Сочетание для команды «Найти статью» можно назначить в разделе «Настройки → Горячие клавиши».
- Обновлены KaTeX и fflate, исправлены стили читалки и библиографии. В сборку добавлена автоматическая проверка кода по правилам Obsidian.
- Для работы с локальной библиотекой ZotWrite по-прежнему читает профили, базы, стили и вложения Zotero за пределами хранилища. Плагин не изменяет эти файлы.

**BRAT** · `NixWrk/obsidian-zotwrite`

**Manual installation / Ручная установка** · `.obsidian/plugins/zotwrite/` → `main.js`, `manifest.json`, `styles.css`

[English guide](https://github.com/NixWrk/obsidian-zotwrite/blob/0.6.1/plugin/README.md) · [Инструкция на русском](https://github.com/NixWrk/obsidian-zotwrite/blob/0.6.1/plugin/README.ru.md)
