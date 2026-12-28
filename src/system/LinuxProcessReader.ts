import { execFileSync } from "node:child_process";
import fs from "node:fs";
import type { ProcessInfo, ProcessReader, ProcessSnapshot } from "./types.ts";

/** O kernel conta o tempo dos processos em centésimos de segundo, em qualquer distribuição. */
const TICK_MS = 10;
/** Diferença que só um acerto do relógio explica. */
const CLOCK_JUMP_MS = 1000;

export interface ProcessStat {
  name: string;
  state: string;
  parentPid: number;
  /** Quem abriu a sessão. Cada app do PMX tem a sua. */
  session: number;
  cpuTicks: number;
  /** Desde que o computador ligou. */
  startTicks: number;
  memoryPages: number;
}

/** Lê os processos do Linux em /proc, sem abrir nenhum programa. */
export class LinuxProcessReader implements ProcessReader {
  private readonly bootId = fs.readFileSync("/proc/sys/kernel/random/boot_id", "utf8").slice(0, 8);
  private readonly pageBytes = readPageBytes();
  private bootedAt = readBootTime();
  /** A hora de criação já informada, que não pode mudar se o relógio for acertado. */
  private createdAt = new Map<string, number>();

  async read(): Promise<ProcessSnapshot> {
    const requestedAt = Date.now();
    const bootedAt = readBootTime();
    if (Math.abs(bootedAt - this.bootedAt) > CLOCK_JUMP_MS) this.bootedAt = bootedAt;

    const stats = new Map<number, ProcessStat>();
    for (const entry of fs.readdirSync("/proc")) {
      if (!/^\d+$/.test(entry)) continue;
      const stat = readStat(entry);
      // Um "zumbi" já terminou; só falta o pai dele ler o resultado.
      if (stat && !"ZX".includes(stat.state)) stats.set(Number(entry), stat);
    }

    const createdAt = new Map<string, number>();
    const processes = [...stats].map(([pid, stat]): ProcessInfo => {
      const startId = `${this.bootId}:${stat.startTicks}`;
      const id = `${pid}:${stat.startTicks}`;
      const created = this.createdAt.get(id) ?? Math.floor(this.bootedAt + stat.startTicks * TICK_MS);
      createdAt.set(id, created);
      return {
        pid,
        parentPid: parentOf(pid, stat, stats),
        createdAt: created,
        startId,
        memoryBytes: stat.memoryPages * this.pageBytes,
        cpuMs: stat.cpuTicks * TICK_MS,
        name: stat.name,
      };
    });
    this.createdAt = createdAt;
    return { requestedAt, receivedAt: Date.now(), processes };
  }

  close(): void {}
}

/**
 * Quando o pai morre, o Linux passa o filho para o init e o parentesco se perde. A sessão
 * continua a mesma, então um órfão conta como filho de quem a abriu: o processo do app.
 */
export function parentOf(pid: number, stat: ProcessStat, stats: ReadonlyMap<number, ProcessStat>): number {
  const adopted = stats.get(stat.parentPid)?.session !== stat.session;
  return adopted && pid !== stat.session ? stat.session : stat.parentPid;
}

export function parseStat(text: string): ProcessStat {
  // O nome fica entre parênteses e pode ter espaços e outros parênteses dentro.
  const end = text.lastIndexOf(")");
  const name = text.slice(text.indexOf("(") + 1, end);
  const fields = text.slice(end + 2).split(" ");
  const number = (index: number) => Number(fields[index]);
  return {
    name: name.endsWith("MainThread") ? "node" : name, // O Node dá esse nome à linha de execução principal.
    state: fields[0]!,
    parentPid: number(1),
    session: number(3),
    cpuTicks: number(11) + number(12),
    startTicks: number(19),
    memoryPages: number(21),
  };
}

function readStat(pid: string): ProcessStat | undefined {
  try {
    return parseStat(fs.readFileSync(`/proc/${pid}/stat`, "latin1"));
  } catch {
    return undefined; // Terminou no meio da leitura.
  }
}

function readBootTime(): number {
  return Date.now() - Number(fs.readFileSync("/proc/uptime", "utf8").split(" ")[0]) * 1000;
}

function readPageBytes(): number {
  try {
    return Number(execFileSync("getconf", ["PAGESIZE"], { encoding: "utf8" })) || 4096;
  } catch {
    return 4096;
  }
}
