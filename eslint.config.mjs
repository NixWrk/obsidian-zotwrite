import obsidian from "eslint-plugin-obsidianmd";

export default [
  ...obsidian.configs.recommended,
  {
    files: ["plugin/src/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: "./plugin/tsconfig.json",
      },
    },
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.property.name=/^(createElement|createDocumentFragment)$/]",
          message:
            "Use Obsidian’s createEl, createDiv, createSpan or createFragment helpers.",
        },
        {
          selector:
            "AssignmentExpression[left.property.name=/^(innerHTML|outerHTML)$/]",
          message: "Build article DOM from safe nodes.",
        },
      ],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "node:fs",
              allowImportNames: ["existsSync", "readFileSync", "statSync"],
            },
            {
              name: "node:fs/promises",
              allowImportNames: ["readFile", "stat", "readdir"],
            },
            { name: "fs", message: "Use the read-only imports from node:fs." },
            {
              name: "fs/promises",
              message: "Use the read-only imports from node:fs/promises.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["plugin/src/*.ts", "plugin/src/*.js"],
    ignores: ["plugin/src/catalog.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["fs", "fs/*", "node:fs", "node:fs/*"],
              message:
                "Use the read-only Zotero catalog helpers or the Obsidian vault API.",
            },
          ],
        },
      ],
    },
  },
];
