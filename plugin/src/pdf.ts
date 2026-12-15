import { Platform } from "obsidian";
const { createHash } = (() => {
  if (!Platform.isDesktopApp) throw Error("Desktop API required");
  const { createHash } = require("node:crypto") as typeof import("node:crypto");
  return { createHash };
})();
import { t } from "./i18n";
import { loadPdfJs } from "obsidian";
import { readPdf, pdfStat } from "./catalog";
import { pageText, type Index } from "./match";
import type { Attachment } from "./model";
export async function openPdf(f: Attachment, expectedHash?: string) {
  const data = new Uint8Array(await readPdf(f));
  const digest = createHash("sha256").update(data).digest("hex");
  if (expectedHash && digest !== expectedHash) throw Error(t("mapMismatch"));
  const js = (await loadPdfJs()) as typeof import("pdfjs-dist");
  const task = js.getDocument({
    data,
    isEvalSupported: false,
    enableXfa: false,
  });
  return { js, pdf: await task.promise, digest };
}
export async function inspectPdf(file: Attachment, hash: string) {
  const { pdf } = await openPdf(file, hash);
  try {
    return pdf.numPages;
  } finally {
    await pdf.destroy();
  }
}
export class IndexCache {
  cache = new Map<string, Promise<Index>>();
  closed = false;
  async get(file: Attachment) {
    const info = await pdfStat(file);
    const key = file.key + file.path + info.mtimeMs + ":" + info.size;
    if (!this.cache.has(key)) {
      if (this.cache.size >= 4)
        this.cache.delete(this.cache.keys().next().value!);
      const promise = this.build(file);
      this.cache.set(key, promise);
      promise.catch(() => this.cache.delete(key));
    }
    return this.cache.get(key)!;
  }
  async build(file: Attachment) {
    const { pdf } = await openPdf(file);
    try {
      const pages: Index["pages"] = [],
        labels = await pdf.getPageLabels();
      for (let i = 1; i <= pdf.numPages; i++) {
        if (this.closed) throw Error(t("readStopped"));
        const page = await pdf.getPage(i);
        const data = await page.getTextContent({ disableNormalization: true });
        pages.push({
          number: i,
          label: labels?.[i - 1],
          ...pageText(data.items),
        });
        page.cleanup();
        if (i % 4 === 0) await new Promise((r) => window.setTimeout(r, 0));
      }
      return { attachment: file.key, pages };
    } finally {
      await pdf.destroy();
    }
  }
  async all(files: Attachment[]) {
    const indices: Index[] = [];
    for (const f of files)
      if (f.kind === "pdf") indices.push(await this.get(f));
    return indices;
  }
}
