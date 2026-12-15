declare module "citeproc" {
  export class Engine {
    constructor(
      sys: {
        retrieveLocale: () => string;
        retrieveItem: (id: string) => object;
      },
      style: string,
      locale: string,
      forceLang: boolean,
    );
    setOutputFormat(format: "text"): void;
    updateItems(ids: string[]): void;
    rebuildProcessorState(
      clusters: {
        citationID: string;
        properties: { noteIndex: number };
        citationItems: { id: string; locator?: string; label?: string }[];
      }[],
      format: "text",
    ): [string, number, string][];
    makeBibliography(): false | [{ entry_ids: string[][] }, string[]];
  }
}
declare module "*/pandoc-wasm/src/core.js" {
  export function createPandocInstance(wasm: Uint8Array): Promise<{
    convert(
      options: object,
      text: string,
      files: Record<string, string | Blob>,
    ): Promise<{
      files: Record<string, Blob>;
      stderr: string;
      warnings: { verbosity: string; pretty?: string; type: string }[];
    }>;
  }>;
}
