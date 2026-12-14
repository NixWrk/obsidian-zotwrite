import init from "sql.js";
let engine: ReturnType<typeof init>;
self.onmessage = async ({ data }) => {
  if (data.wasm) {
    engine = init({ wasmBinary: data.wasm });
    return;
  }
  try {
    const SQL = await engine;
    const db = new SQL.Database(data.db);
    try {
      const rows = data.sql.map((s: string) => db.exec(s)[0]?.values || []);
      self.postMessage({ rows });
    } finally {
      db.close();
    }
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
