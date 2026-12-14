import { convert } from "./convert";
self.onmessage = async (e) => {
  try {
    const result = await convert(e.data);
    self.postMessage(result, { transfer: [result.bytes] });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
