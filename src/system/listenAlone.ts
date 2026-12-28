import { createHash } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { isWindows } from "./platform.ts";

/**
 * Abre um canal local que só um processo pode ter. Devolve `false` se outro já o tem.
 *
 * No Windows, o named pipe já é a trava. No Linux, o arquivo do socket sobra depois de uma
 * queda, então a trava é um socket sem arquivo, que o kernel solta sozinho. Ele não atende
 * ninguém: não teria como barrar outros usuários, e quem fala com o daemon executa comandos.
 */
export async function listenAlone(server: net.Server, address: string): Promise<boolean> {
  if (isWindows) return tryListen(server, address);

  const id = createHash("sha256").update(address).digest("hex").slice(0, 32);
  const lock = net.createServer((socket) => socket.destroy());
  if (!(await tryListen(lock, `\0pmx-${process.getuid!()}-${id}`))) return false;
  lock.unref();

  const folder = path.dirname(address);
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  fs.chmodSync(folder, 0o700); // A pasta barra outros usuários antes mesmo de o socket existir.
  fs.rmSync(address, { force: true });
  return tryListen(server, address);
}

/** Quem responde a um canal que não existe, ou que sobrou de um processo que caiu. */
export function isAbsent(error: NodeJS.ErrnoException): boolean {
  return error.code === "ENOENT" || error.code === "ECONNREFUSED";
}

function tryListen(server: net.Server, address: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const onError = (e: NodeJS.ErrnoException) => (e.code === "EADDRINUSE" ? resolve(false) : reject(e));
    server.once("error", onError);
    server.listen(address, () => {
      server.off("error", onError);
      resolve(true);
    });
  });
}
