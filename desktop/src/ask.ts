import { net } from "electron";
import type { Answer } from "./findPanel.ts";

const WAIT_MS = 10_000;
const MAX_CHARS = 10_000;

/** Um GET sem cookies, com a rede e os certificados do Chromium. O net.fetch não serve: ele não diz em que endereço terminou. */
export function ask(url: string): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const request = net.request({ url, cache: "no-store" });
    const timer = setTimeout(() => {
      reject(new Error("ERR_TIMED_OUT"));
      request.abort();
    }, WAIT_MS);
    let final = url;
    request.on("redirect", (_status, _method, next) => (final = next));
    request.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    request.on("response", (response) => {
      let body = "";
      const finish = () => {
        clearTimeout(timer);
        resolve({ status: response.statusCode, url: final, body });
      };
      response.on("error", reject);
      response.on("data", (chunk) => {
        body += chunk.toString();
        // A resposta do painel é curta. O resto de um site qualquer não interessa.
        if (body.length <= MAX_CHARS) return;
        finish();
        request.abort();
      });
      response.on("end", finish);
    });
    request.end();
  });
}
