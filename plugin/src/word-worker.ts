import { setLanguage } from "./i18n";
import { convert } from "./convert";
self.onmessage = async (e: MessageEvent<Parameters<typeof convert>[0]>) => {
  try {
    setLanguage(e.data.language);
    const result = await convert(e.data);
    self.postMessage(result, { transfer: [result.bytes] });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
