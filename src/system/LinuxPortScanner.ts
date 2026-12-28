import fs from "node:fs";
import { UNKNOWN_PID, type PortScanner, type PortsByPid } from "./types.ts";

const LISTENING = "0A";

/** Descobre em /proc quais processos estão escutando em quais portas. */
export class LinuxPortScanner implements PortScanner {
  async scan(): Promise<PortsByPid> {
    const portBySocket = new Map(["/proc/net/tcp", "/proc/net/tcp6"].flatMap((file) => [...parseSockets(read(file))]));
    const found = new Map<number, Set<number>>();
    const add = (pid: number, port: number) => found.set(pid, (found.get(pid) ?? new Set()).add(port));

    const unowned = new Set(portBySocket.keys());
    for (const pid of fs.readdirSync("/proc")) {
      if (!/^\d+$/.test(pid)) continue;
      for (const socket of socketsOf(pid)) {
        const port = portBySocket.get(socket);
        if (port === undefined) continue;
        add(Number(pid), port);
        unowned.delete(socket);
      }
    }
    // De outro usuário: dá para saber que a porta está ocupada, mas não por quem.
    for (const socket of unowned) add(UNKNOWN_PID, portBySocket.get(socket)!);
    return new Map([...found].map(([pid, ports]) => [pid, [...ports].sort((a, b) => a - b)]));
  }
}

/** As portas em escuta de /proc/net/tcp, pelo número do socket. */
export function parseSockets(text: string): Map<string, number> {
  const lines = text.split("\n").slice(1).map((line) => line.trim().split(/\s+/));
  return new Map(lines.filter((c) => c[3] === LISTENING).map((c) => [c[9]!, parseInt(c[1]!.slice(c[1]!.lastIndexOf(":") + 1), 16)]));
}

function socketsOf(pid: string): string[] {
  const folder = `/proc/${pid}/fd`;
  try {
    return fs.readdirSync(folder).flatMap((fd) => {
      try {
        return /^socket:\[(\d+)\]$/.exec(fs.readlinkSync(`${folder}/${fd}`))?.[1] ?? [];
      } catch {
        return []; // Fechado no meio da leitura.
      }
    });
  } catch {
    return []; // Terminou, ou é de outro usuário.
  }
}

function read(file: string): string {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return ""; // Sem IPv6, não há tcp6.
  }
}
