import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { EDITOR_VERSION, type EditorFile } from "../shared/editorBase.ts";

const RELEASES = "https://github.com/VSCodium/vscodium/releases/download";

/** Baixa um arquivo do VSCodium, confere a soma e o extrai em `target`, que só existe quando tudo deu certo. */
export async function installArchive(file: EditorFile, target: string, onProgress: (percent: number) => void = () => {}): Promise<void> {
  if (fs.existsSync(target)) return;
  // Ao lado do destino, para a troca de nome do final ser no mesmo disco.
  const work = `${target}.${process.pid}.tmp`;
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(path.join(work, "files"), { recursive: true });
  try {
    const archive = path.join(work, file.name);
    await downloadFile(file, archive, onProgress);
    // O do Windows também abre zip. O caminho inteiro evita outro "tar" que esteja no PATH.
    const tar = process.platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
    await promisify(execFile)(tar, ["-xf", archive, "-C", path.join(work, "files")], { windowsHide: true });
    await rename(path.join(work, "files"), target);
  } finally {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
}

/** Baixa um arquivo e confere a soma. */
export async function downloadFile({ name, url, sha256 }: EditorFile, target: string, onProgress: (percent: number) => void = () => {}): Promise<void> {
  if ((await download(url ?? `${RELEASES}/${EDITOR_VERSION}/${name}`, target, onProgress)) !== sha256) throw new Error(`O arquivo ${name} veio diferente do esperado, então não foi instalado.`);
}

/** Devolve a soma do que foi baixado. */
async function download(url: string, target: string, onProgress: (percent: number) => void): Promise<string> {
  const response = await fetch(url).catch(() => undefined);
  if (!response?.ok || !response.body) throw new Error(`Não foi possível baixar ${url}. Confira se esta máquina chega a esse endereço.`);
  const total = Number(response.headers.get("content-length"));
  const hash = createHash("sha256");
  let received = 0;
  await pipeline(
    Readable.from(response.body),
    async function* (chunks: AsyncIterable<Uint8Array>) {
      for await (const chunk of chunks) {
        hash.update(chunk);
        received += chunk.length;
        if (total) onProgress(Math.floor((received / total) * 100));
        yield chunk;
      }
    },
    fs.createWriteStream(target),
  );
  return hash.digest("hex");
}

/** No Windows, o antivírus pode segurar por um instante uma pasta recém-extraída. */
async function rename(from: string, to: string): Promise<void> {
  for (let left = 20; ; left--) {
    try {
      return fs.renameSync(from, to);
    } catch (e) {
      if (!left) throw e;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}
