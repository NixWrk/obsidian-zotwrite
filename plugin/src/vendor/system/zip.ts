import { unzipSync, zipSync } from "fflate";
export async function readZip(bytes: Uint8Array) {
  let total = 0;
  const entries = unzipSync(bytes, {
    filter: (entry) => {
      total += entry.originalSize;
      if (total > 160 * 1024 * 1024) throw Error("Слишком большой документ");
      return true;
    },
  });
  return new Map(Object.entries(entries));
}
export async function writeZip(parts: [string, Uint8Array][]) {
  return zipSync(Object.fromEntries(parts));
}
