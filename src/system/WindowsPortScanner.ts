import { execFile } from "node:child_process";
import { system32Path } from "./system32.ts";
import type { PortScanner, PortsByPid } from "./types.ts";

/** Pergunta ao netstat quais processos estão escutando em quais portas. */
export class WindowsPortScanner implements PortScanner {
  scan(): Promise<PortsByPid> {
    return new Promise((resolve, reject) => {
      execFile(
        system32Path("netstat.exe"),
        ["-ano"],
        { windowsHide: true, maxBuffer: 32 * 1024 * 1024 },
        (error, stdout) => (error ? reject(error) : resolve(WindowsPortScanner.parse(stdout))),
      );
    });
  }

  /**
   * Interpreta a saída do netstat. O nome do estado muda com o idioma do Windows
   * ("LISTENING", "OUVINDO"), então reconhece a escuta pelo endereço remoto com porta 0.
   */
  static parse(output: string): PortsByPid {
    const found = new Map<number, Set<number>>();
    for (const line of output.split("\n")) {
      const columns = line.trim().split(/\s+/);
      const [protocol, local, remote] = columns;
      if (protocol !== "TCP" || columns.length < 5 || !remote!.endsWith(":0")) continue;

      const pid = Number(columns.at(-1));
      const port = Number(local!.slice(local!.lastIndexOf(":") + 1));
      // Set: a mesma porta aparece duas vezes, em IPv4 e IPv6.
      if (!found.has(pid)) found.set(pid, new Set());
      found.get(pid)!.add(port);
    }
    return new Map([...found].map(([pid, ports]) => [pid, [...ports].sort((a, b) => a - b)]));
  }
}
