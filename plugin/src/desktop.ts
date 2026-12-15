// Keep the desktop boundary small. Only read operations are exposed for
// Zotero files. Vault writes still go through Obsidian.
import { Platform } from "obsidian";

async function loadDesktop() {
  if (!Platform.isDesktopApp) throw Error("Desktop API required");
  if (Platform.isDesktop) {
    const [
      { existsSync, readFileSync, statSync },
      { readFile, readdir, stat },
      path,
      { homedir },
      { createHash },
      { inflateRawSync, gunzipSync },
      { pathToFileURL },
    ] = await Promise.all([
      import("node:fs"),
      import("node:fs/promises"),
      import("node:path"),
      import("node:os"),
      import("node:crypto"),
      import("node:zlib"),
      import("node:url"),
    ]);
    return {
      existsSync,
      readFileSync,
      statSync,
      readFile,
      readdir,
      stat,
      path,
      homedir,
      createHash,
      inflateRawSync,
      gunzipSync,
      pathToFileURL,
    };
  }
  throw Error("Desktop API required");
}

let api: Awaited<ReturnType<typeof loadDesktop>> | undefined;

export async function initDesktop() {
  api ??= await loadDesktop();
}

export function desktop() {
  if (!api) throw Error("Desktop API not initialized");
  return api;
}
