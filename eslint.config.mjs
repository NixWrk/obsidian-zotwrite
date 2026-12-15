import obsidian from "eslint-plugin-obsidianmd";

const sharedSyntax = [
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
];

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
      "@typescript-eslint/no-require-imports": "error",
      "obsidianmd/no-nodejs-modules": "error",
      "no-restricted-syntax": sharedSyntax,
    },
  },
  {
    files: ["plugin/src/*.ts", "plugin/src/*.js"],
    ignores: ["plugin/src/desktop.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["node:*", "fs", "fs/*"],
              message: "Use the guarded desktop helpers.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        ...sharedSyntax,
        {
          selector: "ImportExpression[source.value=/^(node:|fs$|fs\\/)/]",
          message: "Load Node modules only in desktop.ts.",
        },
      ],
    },
  },
];
