import os from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import type { ProcessReader } from "./ProcessReader.ts";
import type { ProcessInfo, ProcessSnapshot } from "./types.ts";

/** Um processo que pertence ao app. É o que vai para o state.json. */
export interface TrackedProcess {
  pid: number;
  createdAt: number;
  /** `createdAt` ainda é a hora em que pedimos o início, e não a informada pelo Windows. */
  approximate?: boolean;
  /** O processo já terminou; só são dele os filhos criados até este momento. */
  goneBy?: number;
}

/** Folga entre o relógio do Node e a hora de criação informada pelo Windows. */
const CLOCK_SLACK_MS = 100;
/** Quanto o Windows pode demorar para criar um processo pedido. */
const SPAWN_WINDOW_MS = 5000;
/** Abaixo disso, a medição de CPU oscila demais para ser útil. */
const MIN_CPU_INTERVAL_MS = 500;
const KILL_ROUNDS = 15;

/**
 * Todos os processos de um app: o que iniciamos e os descendentes dele.
 *
 * "npm run dev" cria uma cadeia (cmd > npm > cmd > node), e encerrar só o primeiro deixaria
 * o servidor órfão, segurando a porta. Por isso a árvore é acompanhada a cada leitura, e os
 * filhos continuam conhecidos mesmo depois que o pai morre.
 */
export class ProcessTree {
  private tracked: TrackedProcess[];
  private alive: ProcessInfo[] = [];
  private cpu = 0;
  /** Momento e tempos de CPU da última medição, por processo. */
  private cpuMeasuredAt = 0;
  private cpuBaseline = new Map<string, number>();

  constructor(tracked: TrackedProcess[] = []) {
    this.tracked = tracked;
  }

  /** Começa a acompanhar um processo recém-iniciado. */
  static startingAt(pid: number, requestedAt: number): ProcessTree {
    return new ProcessTree([{ pid, createdAt: requestedAt, approximate: true }]);
  }

  /** Nada do app está rodando, até onde sabemos. */
  get isEmpty(): boolean {
    return this.tracked.length === 0;
  }

  get pids(): number[] {
    return this.alive.map((p) => p.pid);
  }

  get processes(): ProcessInfo[] {
    return this.alive;
  }

  get memoryBytes(): number {
    return this.alive.reduce((sum, p) => sum + p.memoryBytes, 0);
  }

  /** Uso de CPU em relação à máquina toda, como no Gerenciador de Tarefas. */
  get cpuPercent(): number {
    return this.cpu;
  }

  toJSON(): TrackedProcess[] {
    return this.tracked;
  }

  /** Registra que um processo acabou de terminar, antes que o PID dele seja reaproveitado. */
  markGone(pid: number): void {
    const process = this.tracked.find((t) => t.pid === pid);
    if (process) process.goneBy ??= Date.now();
  }

  /**
   * Para uma árvore vinda do disco: os processos que não existem mais morreram, no máximo,
   * em `limit`. Sem isso, um programa que herdou um PID antigo poderia passar por nosso.
   */
  expireMissing(snapshot: ProcessSnapshot, limit: number): void {
    for (const t of this.tracked) {
      if (!snapshot.processes.some((p) => isSame(t, p))) t.goneBy = limit;
    }
  }

  /** Atualiza a árvore e o consumo com uma nova leitura dos processos. */
  update(snapshot: ProcessSnapshot): void {
    const byPid = new Map(snapshot.processes.map((p) => [p.pid, p]));
    const byParent = Map.groupBy(snapshot.processes, (p) => p.parentPid);
    const stillTracked: TrackedProcess[] = [];
    const alive = new Map<number, ProcessInfo>();
    const toVisit: TrackedProcess[] = [];

    // 1. Separa quem continua vivo de quem morreu desde a última leitura.
    for (const t of this.tracked) {
      if (t.createdAt > snapshot.requestedAt) {
        stillTracked.push(t); // Nasceu depois desta leitura: ela não diz nada sobre ele.
        continue;
      }
      const current = byPid.get(t.pid);
      if (current && !t.goneBy && isSame(t, current)) {
        alive.set(current.pid, current);
        toVisit.push({ pid: current.pid, createdAt: current.createdAt });
        continue;
      }
      // Se o PID já tem outro dono, o nosso morreu antes de esse outro nascer.
      const reused = current && current.createdAt > t.createdAt + CLOCK_SLACK_MS;
      const reusedAt = reused ? current.createdAt - 1 : Infinity;
      toVisit.push({ ...t, goneBy: Math.min(t.goneBy ?? snapshot.receivedAt, reusedAt) });
    }

    // 2. Desce pelos filhos. Os mortos participam só desta passada, para revelar os que deixaram.
    for (let t = toVisit.pop(); t; t = toVisit.pop()) {
      if (!t.goneBy) stillTracked.push(t);
      for (const child of byParent.get(t.pid) ?? []) {
        if (alive.has(child.pid) || !isChild(t, child)) continue;
        alive.set(child.pid, child);
        toVisit.push({ pid: child.pid, createdAt: child.createdAt });
      }
    }

    this.tracked = stillTracked;
    this.alive = [...alive.values()];
    this.measureCpu(snapshot.receivedAt);
  }

  /**
   * Encerra a árvore inteira. Repete até não sobrar ninguém, porque um processo pode criar
   * filhos enquanto os outros são encerrados.
   */
  async kill(reader: ProcessReader): Promise<void> {
    for (let round = 1; !this.isEmpty; round++) {
      this.update(await reader.read());
      if (this.isEmpty) return;
      if (round > KILL_ROUNDS) throw new Error(`não foi possível encerrar os PIDs ${this.pids.join(", ")}`);
      for (const pid of this.pids) {
        try {
          process.kill(pid);
        } catch {
          // Já terminou ou o acesso foi negado; a próxima leitura mostra qual dos dois.
        }
      }
      await sleep(Math.min(50 * round, 500));
    }
  }

  private measureCpu(now: number): void {
    const elapsed = now - this.cpuMeasuredAt;
    if (this.cpuMeasuredAt && elapsed < MIN_CPU_INTERVAL_MS) return;
    if (this.cpuMeasuredAt) {
      const used = this.alive.reduce((sum, p) => sum + p.cpuMs - (this.cpuBaseline.get(idOf(p)) ?? p.cpuMs), 0);
      this.cpu = Math.min(100, (100 * used) / elapsed / os.availableParallelism());
    }
    this.cpuMeasuredAt = now;
    this.cpuBaseline = new Map(this.alive.map((p) => [idOf(p), p.cpuMs]));
  }
}

function idOf(p: ProcessInfo): string {
  return `${p.pid}:${p.createdAt}`;
}

function isSame(t: TrackedProcess, p: ProcessInfo): boolean {
  if (t.pid !== p.pid) return false;
  if (!t.approximate) return t.createdAt === p.createdAt;
  return p.createdAt >= t.createdAt - CLOCK_SLACK_MS && p.createdAt <= t.createdAt + SPAWN_WINDOW_MS;
}

/** O PID do pai não basta, pois pode ter sido reaproveitado: as datas também precisam fazer sentido. */
function isChild(parent: TrackedProcess, p: ProcessInfo): boolean {
  const earliest = parent.createdAt - (parent.approximate ? CLOCK_SLACK_MS : 0);
  return p.pid !== parent.pid && p.createdAt >= earliest && p.createdAt <= (parent.goneBy ?? Infinity);
}
