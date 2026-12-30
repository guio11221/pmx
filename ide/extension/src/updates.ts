import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

export interface Release {
  version: string;
  file: { name: string; url: string; sha256: string };
}

const isSafe = (url: string): boolean => URL.canParse(url) && (new URL(url).protocol === "https:" || new URL(url).hostname === "localhost");

/** Lê a notícia de uma versão. Ausente se ela não tem um instalador para este sistema. */
export function readRelease(news: unknown, system: string): Release | undefined {
  const { version, files } = (news ?? {}) as { version?: unknown; files?: Record<string, Partial<Release["file"]>> };
  const { name, url, sha256 } = files?.[system] ?? {};
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) return;
  // O nome vira um arquivo daqui, então não pode levar a outra pasta.
  if (typeof name !== "string" || !/^[\w-]+(\.[\w-]+)*$/.test(name) || typeof url !== "string" || !isSafe(url) || typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256)) return;
  return { version, file: { name, url, sha256 } };
}

export function isNewer(version: string, current: string): boolean {
  const [a, b] = [version, current].map((v) => v.split(".").map(Number)) as [number[], number[]];
  const at = a.findIndex((n, i) => n !== b[i]);
  return at >= 0 && a[at]! > (b[at] ?? 0);
}

/**
 * Quando procurar uma versão nova. No Linux, a base vem com "none", porque lá quem a atualiza é o sistema, e uma
 * extensão não pode mudar esse padrão. Então só vale o que foi escolhido pela pessoa ou por quem administra o computador.
 */
export function updateMode(value: string | undefined, { defaultValue, globalValue }: { defaultValue?: string; globalValue?: string } = {}): string {
  return (value === defaultValue ? globalValue : value) ?? "default";
}

/** Baixa o instalador e confere a soma. Um que já está inteiro na pasta serve, e então "onPercent" não é chamado. */
export async function downloadInstaller({ version, file }: Release, folder: string, onPercent: (percent: number) => void = () => {}): Promise<string> {
  const target = path.join(folder, version, file.name);
  if (fs.existsSync(target) && (await sumOf(target)) === file.sha256) return target;
  // Cada janela tem o seu, e a última a terminar vence.
  const work = `${target}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  try {
    const response = await fetch(file.url);
    if (!response.ok || !response.body) throw new Error(`O download respondeu com o erro ${response.status}.`);
    await pipeline(Readable.from(response.body), countPercent(Number(response.headers.get("content-length")), onPercent), fs.createWriteStream(work));
    if ((await sumOf(work)) !== file.sha256) throw new Error("O instalador veio diferente do esperado, então não foi usado.");
    fs.renameSync(work, target);
    return target;
  } finally {
    fs.rmSync(work, { force: true });
  }
}

/** Apaga os instaladores que já foram usados. */
export function cleanInstallers(folder: string, current: string): void {
  if (!fs.existsSync(folder)) return;
  for (const version of fs.readdirSync(folder)) if (!isNewer(version, current)) fs.rmSync(path.join(folder, version), { recursive: true, force: true });
}

/** Avisa só quando o número muda. Sem o tamanho do arquivo, não há o que dizer. */
function countPercent(total: number, onPercent: (percent: number) => void): Transform {
  let [received, shown] = [0, -1];
  return new Transform({
    transform(chunk: Buffer, _, done) {
      received += chunk.length;
      const percent = Math.floor((received / total) * 100);
      if (total && percent !== shown) onPercent((shown = percent));
      done(null, chunk);
    },
  });
}

async function sumOf(file: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}
