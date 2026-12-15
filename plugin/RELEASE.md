## ZotWrite 0.7.1

**English**

- Switched the editor toolbar, citations, bibliography and quote button to Obsidian DOM helpers. The controls use the document of their own window.
- Centralized local Zotero access in the catalog reader. Attachment readers check the path and file type before opening a file. Browsing local libraries still requires read access outside the vault.
- Added checks for the embedded SQLite module, offline catalog queries and the quote button in a separate window.

**Русский**

- Панель редактора, ссылки, библиография и кнопка цитирования создаются через функции Obsidian с привязкой к своему окну.
- Чтение файлов Zotero сосредоточено в модуле каталога. Перед открытием вложения плагин проверяет путь и тип файла. Для работы с локальными библиотеками по-прежнему нужен доступ на чтение за пределами хранилища.
- Добавлены проверки встроенного модуля SQLite, чтения каталога без сети и кнопки цитирования в отдельном окне.

**BRAT** · `NixWrk/obsidian-zotwrite`

**Manual installation / Ручная установка** · `.obsidian/plugins/zotwrite/` → `main.js`, `manifest.json`, `styles.css`

[English guide](https://github.com/NixWrk/obsidian-zotwrite/blob/0.7.1/plugin/README.md) · [Инструкция на русском](https://github.com/NixWrk/obsidian-zotwrite/blob/0.7.1/plugin/README.ru.md)
