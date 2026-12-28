import type { ChildProcess } from "node:child_process";
import type { ProjectRepository } from "../config/ProjectRepository.ts";
import type { AppStatus, AppView } from "../shared/protocol.ts";
import type { LogFile } from "../storage/LogFile.ts";
import type { PortsByPid } from "../system/PortScanner.ts";
import type { ProcessReader } from "../system/ProcessReader.ts";
import { ProcessTree } from "../system/ProcessTree.ts";
import type { ProcessSnapshot } from "../system/types.ts";
import type { AppLauncher } from "./AppLauncher.ts";
import { RestartPolicy } from "./RestartPolicy.ts";
import type { SavedApp } from "./StateStore.ts";

/** O que um app precisa do resto do daemon. */
export interface AppServices {
  projects: ProjectRepository;
  reader: ProcessReader;
  launcher: AppLauncher;
  /** Falha se outro processo já usa a porta. */
  assertPortFree(port: number): Promise<void>;
  /** O estado mudou e precisa ir para o disco. */
  onChange(): void;
  /** Um processo novo nasceu: vale ler os filhos dele logo. */
  onLaunch(): void;
}

/**
 * Um app e o seu ciclo de vida: iniciar, parar, perceber que caiu e reiniciar.
 *
 *   stopped --start--> online --código 0--> finished
 *                      online --caiu------> restarting --espera--> online
 *                      online --caiu demais ou sem autorestart---> errored
 */
export class ManagedApp {
  readonly key: string;
  private readonly log: LogFile;
  private readonly services: AppServices;
  private readonly restartPolicy = new RestartPolicy();

  private status: AppStatus = "stopped";
  private startedAt: number | undefined;
  private restarts = 0;
  private error: string | undefined;
  private tree = new ProcessTree();
  /** Ausente se o app foi retomado de um daemon anterior: aí só as leituras mostram que caiu. */
  private child: ChildProcess | undefined;
  private env: NodeJS.ProcessEnv = process.env;
  private restartTimer: NodeJS.Timeout | undefined;
  /** Fila que garante uma operação por vez neste app. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(key: string, log: LogFile, services: AppServices) {
    this.key = key;
    this.log = log;
    this.services = services;
  }

  // ---------------------------------------------------------------- Consultas

  get isOnline(): boolean {
    return this.status === "online";
  }

  /** Tem processos conhecidos, mesmo que sejam sobras de uma parada que falhou. */
  get hasProcesses(): boolean {
    return !this.tree.isEmpty;
  }

  /** Tem algo rodando ou agendado. */
  get isActive(): boolean {
    return this.hasProcesses || this.status === "restarting";
  }

  owns(pid: number): boolean {
    return this.tree.pids.includes(pid);
  }

  toView(ports: PortsByPid): Omit<AppView, "id"> {
    const ownPorts = this.tree.pids.flatMap((pid) => ports.get(pid) ?? []);
    return {
      key: this.key,
      status: this.status,
      ports: [...new Set(ownPorts)].sort((a, b) => a - b),
      cpuPercent: this.tree.cpuPercent,
      memoryBytes: this.tree.memoryBytes,
      startedAt: this.isOnline ? this.startedAt : undefined,
      restarts: this.restarts,
      error: this.error,
    };
  }

  toSaved(): SavedApp {
    const { status, startedAt, restarts, error } = this;
    return { status, startedAt, restarts, error, processes: this.tree.toJSON() };
  }

  // ----------------------------------------------------------------- Comandos

  /** Não faz nada se já estiver rodando. */
  start(env: NodeJS.ProcessEnv): Promise<void> {
    return this.enqueue(async () => {
      if (this.isOnline) return;
      await this.halt(); // Cancela um reinício agendado e limpa sobras.
      await this.launchFresh(env);
    });
  }

  stop(): Promise<void> {
    return this.enqueue(() => this.halt());
  }

  restart(env: NodeJS.ProcessEnv): Promise<void> {
    return this.enqueue(async () => {
      this.services.projects.getApp(this.key); // Não derruba o app se a configuração estiver quebrada.
      await this.halt();
      this.restarts++;
      await this.launchFresh(env);
    });
  }

  rotateLog(): void {
    if (this.isOnline) this.log.rotateIfNeeded();
  }

  // --------------------------------------------- Avisos vindos do AppManager

  /**
   * Retoma o que um daemon anterior deixou.
   * @param bornBefore processos criados depois disso não podem ser deste app
   */
  resume(saved: SavedApp, snapshot: ProcessSnapshot | undefined, bornBefore: number): void {
    this.status = saved.status;
    this.startedAt = saved.startedAt;
    this.restarts = saved.restarts;
    this.error = saved.error;
    this.tree = new ProcessTree(saved.processes);
    if (snapshot) {
      this.tree.expireMissing(snapshot, bornBefore);
      this.tree.update(snapshot);
    }

    if (this.hasProcesses) {
      this.status = "online";
      this.log.note("daemon reiniciado; o app continuou rodando");
    } else if (this.isActive || this.isOnline) {
      this.status = "stopped";
      this.error = "encerrado enquanto o PMX estava fechado";
    }
  }

  /** Recebe uma nova leitura dos processos da máquina. */
  observe(snapshot: ProcessSnapshot): void {
    if (!this.hasProcesses) return;
    this.tree.update(snapshot);
    if (!this.hasDisappeared) return;
    this.enqueue(async () => {
      // Confere de novo: um comando pode ter passado na frente na fila.
      if (this.hasDisappeared) this.handleExit(null);
    }).catch(console.error);
  }

  // ------------------------------------------------------------------ Interno

  /** Um app retomado não gera evento de saída; a queda aparece como árvore vazia. */
  private get hasDisappeared(): boolean {
    return this.isOnline && !this.child && this.tree.isEmpty;
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation);
    this.queue = result.catch(() => {}); // Uma falha não pode travar a fila.
    return result;
  }

  private launchFresh(env: NodeJS.ProcessEnv): Promise<void> {
    this.env = env;
    this.restartPolicy.reset();
    return this.launch();
  }

  private async launch(): Promise<void> {
    try {
      const { app, cwd } = this.services.projects.getApp(this.key);
      if (app.port) await this.services.assertPortFree(app.port);

      const requestedAt = Date.now();
      const child = await this.services.launcher.launch({ app, cwd, log: this.log, env: this.env });
      this.child = child;
      this.tree = ProcessTree.startingAt(child.pid!, requestedAt);
      this.startedAt = requestedAt;
      this.status = "online";
      this.error = undefined;
      this.watchExit(child);
    } catch (e) {
      this.fail(e);
      throw e;
    }
    this.services.onChange();
    this.services.onLaunch();
  }

  private watchExit(child: ChildProcess): void {
    const onExit = (code: number | null) => {
      if (this.child === child) this.tree.markGone(child.pid!);
      this.enqueue(async () => {
        if (this.child !== child) return; // Foi parado ou reiniciado por comando.
        this.child = undefined;
        await this.tree.kill(this.services.reader); // Filhos que o processo principal deixou.
        this.handleExit(code);
      }).catch((e) => this.fail(e));
    };
    if (child.exitCode !== null) onExit(child.exitCode);
    else child.once("exit", onExit);
  }

  /** Para tudo. Precisa rodar dentro da fila. */
  private async halt(): Promise<void> {
    clearTimeout(this.restartTimer);
    const wasRunning = this.hasProcesses;
    this.child = undefined; // Faz o watchExit ignorar esta saída.
    try {
      await this.tree.kill(this.services.reader);
    } catch (e) {
      this.fail(e);
      throw e;
    }
    this.tree = new ProcessTree();
    this.status = "stopped";
    this.error = undefined;
    if (wasRunning) this.log.note("parado");
    this.services.onChange();
  }

  /** O app terminou por conta própria: decide se reinicia. */
  private handleExit(code: number | null): void {
    this.tree = new ProcessTree();
    if (code === 0) {
      this.status = "finished";
      this.log.note("terminou com código 0");
    } else {
      this.error = code === null ? "o processo caiu" : `saiu com código ${code}`;
      const uptime = Date.now() - (this.startedAt ?? 0);
      const delay = this.wantsRestart() ? this.restartPolicy.nextDelay(uptime) : undefined;
      if (delay === undefined) {
        this.status = "errored";
        this.log.note(`${this.error}; não será reiniciado`);
      } else {
        this.scheduleRestart(delay);
      }
    }
    this.services.onChange();
  }

  private wantsRestart(): boolean {
    try {
      return this.services.projects.getApp(this.key).app.autorestart ?? true;
    } catch {
      return false; // Removido da configuração: não há o que reiniciar.
    }
  }

  private scheduleRestart(delay: number): void {
    const attempt = `tentativa ${this.restartPolicy.attempt} de ${RestartPolicy.MAX_ATTEMPTS}`;
    this.status = "restarting";
    this.log.note(`${this.error}; reiniciando em ${delay / 1000}s (${attempt})`);
    this.restartTimer = setTimeout(() => {
      this.enqueue(async () => {
        if (this.status !== "restarting") return;
        this.restarts++;
        await this.launch();
      }).catch(() => {}); // O launch já registrou o erro.
    }, delay);
  }

  private fail(e: unknown): void {
    this.status = "errored";
    this.error = (e as Error).message;
    this.log.note(`erro: ${this.error}`);
    this.services.onChange();
  }
}
