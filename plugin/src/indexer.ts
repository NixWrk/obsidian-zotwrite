import init from "sql.js";
let engine: ReturnType<typeof init>;
self.onmessage = async ({
  data,
}: MessageEvent<{ wasm: ArrayBuffer } | { db: Uint8Array; sql: string[] }>) => {
  if ("wasm" in data) {
    engine = init({ wasmBinary: data.wasm });
    return;
  }
  try {
    const SQL = await engine;
    const db = new SQL.Database(data.db);
    try {
      const rows = data.sql.map((s: string) => {
        try {
          return db.exec(s)[0]?.values || [];
        } catch (e) {
          if (
            /no such (?:table|column)/i.test(String(e)) &&
            /from (?:itemAnnotations|itemRelations|itemTags) /i.test(s)
          )
            return [];
          throw e;
        }
      });
      self.postMessage({ rows });
    } finally {
      db.close();
    }
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
