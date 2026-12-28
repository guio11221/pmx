import { spawn } from "node:child_process";
import { isWindows } from "./platform.ts";
import { system32Path } from "./system32.ts";

/** Abre um endereço no navegador padrão, sem passar por um shell. */
export function openInBrowser(url: string): Promise<void> {
  const [program, args] = isWindows ? [system32Path("rundll32.exe"), ["url.dll,FileProtocolHandler", url]] : ["xdg-open", [url]];
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { detached: true, stdio: "ignore" });
    child.once("error", (e: NodeJS.ErrnoException) => reject(e.code === "ENOENT" ? new Error(`Não há navegador aqui. Abra: ${url}`) : e));
    child.once("spawn", resolve);
    child.unref();
  });
}
