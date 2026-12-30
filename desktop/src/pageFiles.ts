import fs from "node:fs/promises";
import path from "node:path";

const FOLDER = path.join(import.meta.dirname, "..", "dist");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".wasm": "application/wasm",
};
const HEADERS = {
  "X-Content-Type-Options": "nosniff",
  // A página não fala com a rede: tudo passa pelo programa.
  "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

/** Entrega os arquivos da página. O endereço de cada arquivo aberto na IDE também é a mesma página, como no painel. */
export async function servePage(url: string, folder = FOLDER): Promise<Response> {
  const name = decodeURIComponent(new URL(url).pathname);
  const isAsset = /^\/(assets|pdf)\//.test(name);
  const file = path.join(folder, isAsset ? name : "ide.html");
  if (!file.startsWith(folder + path.sep)) return new Response(null, { status: 404 });
  try {
    return new Response(await fs.readFile(file), { headers: { ...HEADERS, "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" } });
  } catch {
    return new Response(null, { status: 404 });
  }
}
