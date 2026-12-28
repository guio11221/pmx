import os from "node:os";
import type { LinkSystem } from "../shared/link.ts";

/** Lê o consumo do computador inteiro. A CPU é a média desde a leitura anterior. */
export class SystemReader {
  private last = cpuTimes();

  read(): LinkSystem {
    const now = cpuTimes();
    const total = now.total - this.last.total;
    const cpuPercent = total > 0 ? (1 - (now.idle - this.last.idle) / total) * 100 : 0;
    this.last = now;
    const cpus = os.cpus();
    return {
      cpuPercent,
      memoryBytes: os.totalmem() - os.freemem(),
      totalMemoryBytes: os.totalmem(),
      cores: cpus.length,
      cpuModel: cpus[0]?.model.trim() ?? "",
      os: `${os.type() === "Windows_NT" ? "Windows" : os.type()} ${os.release()}`,
      node: process.version,
      uptimeMs: os.uptime() * 1000,
    };
  }
}

function cpuTimes(): { idle: number; total: number } {
  let idle = 0;
  let total = 0;
  for (const { times } of os.cpus()) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { idle, total };
}
