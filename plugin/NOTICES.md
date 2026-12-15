ZotWrite — AGPL-3.0-or-later. See LICENSE. The distribution includes third-party notices at the end of main.js. Local builds also produce ThirdParty.txt.
CSL default.csl and publication.csl adapted from Dmitriy Rybakov’s numeric GOST style (group delimiters, locator labels and publication formatting), ru.xml by Alexei Kouprianov and CSL contributors, en.xml by Andrew Dunning, Sebastian Karcher and CSL contributors (https://github.com/citation-style-language/locales/blob/master/locales-en-US.xml) (CC BY-SA 3.0, credits in each file).
Word reference derived from Pandoc default. Optional local build only — Pandoc WASM 3.10 via pandoc-wasm 1.1.0, GPL, source https://github.com/jgm/pandoc/tree/3.10
The standard release embeds sql.js 1.13.0 (MIT, https://github.com/sql-js/sql.js), dist/sql-wasm.wasm, for offline SQLite queries. SHA-256 of the uncompressed binary is 0734155c83e493983d1f2ff5b09a4fab6e35a32e9449c7e4e545756439f62d73.
HTML article parsing uses parse5 (MIT), https://github.com/inikulin/parse5.
KaTeX and fonts https://github.com/KaTeX/KaTeX. citeproc-js under AGPL 3 or later.
Design references: pan4ratte's Citation Suite, Classy PDF Extractor and Pandoc GUI. No upstream plugin bundle required.
src/vendor/docx contains the DOCX merger from Pandoc GUI 3.2.0, commit b017236de, MIT. Copyright (c) 2026 Mark Ingrem and (c) 2022 YISH. See src/vendor/LICENSE and ThirdParty.txt.
The compact Word exporter uses markdown-it (MIT), KaTeX (MIT) and mathml2omml 0.5.0 by Johannes Wilm (LGPL-3.0-or-later, https://github.com/fiduswriter/mathml2omml). To replace a library, install the desired version and rebuild from the repository root with npm run build.
Build source: https://github.com/NixWrk/obsidian-zotwrite
