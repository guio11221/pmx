import { spawn } from "node:child_process";
import { system32Path } from "./system32.ts";

/** Abre um endereço no navegador padrão, sem passar por um shell. */
export function openInBrowser(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(system32Path("rundll32.exe"), ["url.dll,FileProtocolHandler", url], { detached: true, stdio: "ignore" });
    child.once("error", reject).once("spawn", resolve);
    child.unref();
  });
}
