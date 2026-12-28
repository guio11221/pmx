import type { ChildProcess } from "node:child_process";
import type { ProjectRepository } from "../config/ProjectRepository.ts";
import { healthUrl } from "../config/parseApps.ts";
import { parseMemory } from "../config/memory.ts";
import type { AppConfig } from "../config/types.ts";
import type { AppDetails, AppEvent, AppStatus, AppView, EventType } from "../shared/protocol.ts";
import type { AppLogs } from "../storage/AppLogs.ts";
import { ProcessTree } from "../system/ProcessTree.ts";
import type { PortsByPid, ProcessReader, ProcessSnapshot } from "../system/types.ts";
import type { AppLauncher } from "./AppLauncher.ts";
import { HealthProbe } from "./HealthProbe.ts";
import { MetricsHistory } from "./MetricsHistory.ts";
import { RestartPolicy } from "./RestartPolicy.ts";
import type { SavedApp } from "./StateStore.ts";

/** Depois de o computador dormir, um horário que passou faz tempo não vale mais. */
const LATE_MS = 5 * 60_000;

/** Se `time`, como "04:00", aconteceu entre os dois momentos. */
export function passed(time: string, since: number, now: number): boolean {
  const [hours, minutes] = time.split(":").map(Number);
  // Logo depois da meia-noite, o horário pode ter sido o de ontem.
  return [0, -1].some((day) => {
    const date = new Date(now);
    date.setDate(date.getDate() + day);
    const due = date.setHours(hours!, minutes, 0, 0);
    return due > since && due <= now && now - due < LATE_MS;
  });
}

/** O que um app precisa do resto do daemon. */
export interface AppServices {
  projects: ProjectRepository;
  reader: ProcessReader;
  launcher: AppLauncher;
  /** Falha se outro processo já usa a porta. */
  assertPortFree(port: number): Promise<void>;
  /** Guarda um acontecimento no histórico. */
  record(event: AppEvent): void;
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
  private readonly logs: AppLogs;
  private readonly services: AppServices;
  private readonly restartPolicy = new RestartPolicy();

  private status: AppStatus = "stopped";
  private startedAt: number | undefined;
  private restarts = 0;
  private error: string | undefined;
  private tree = new ProcessTree();
  private metrics = new MetricsHistory();
  private probe: HealthProbe | undefined;
  /** Configuração com que o app foi iniciado; edições só valem no próximo início. */
  private config: AppConfig | undefined;
  /** Ausente se o app foi retomado de um daemon anterior: aí só as leituras mostram que caiu. */
  private child: ChildProcess | undefined;
  private env: NodeJS.ProcessEnv = process.env;
  private restartTimer: NodeJS.Timeout | undefined;
  /** Fila que garante uma operação por vez neste app. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(key: string, logs: AppLogs, services: AppServices) {
    this.key = key;
    this.logs = logs;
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
      health: this.isOnline ? this.probe?.status : undefined,
      error: this.error,
    };
  }

  /** O que o toView não mostra, por ser demais para uma lista. */
  toDetails(): Omit<AppDetails, keyof AppView> {
    let current: { app: AppConfig; cwd: string } | undefined;
    try {
      current = this.services.projects.getApp(this.key);
    } catch {
      // Saiu da configuração ou ela está quebrada: mostra o resto.
    }
    return {
      config: current?.app,
      cwd: current?.cwd,
      healthUrl: current && healthUrl(current.app),
      outLogPath: this.logs.out.path,
      errorLogPath: this.logs.error.path,
      processes: this.tree.processes.map(({ pid, name, memoryBytes, parentPid, createdAt }) => ({ pid, name, memoryBytes, parentPid, cpuPercent: this.tree.cpuPercentOf(pid), startedAt: createdAt })),
      peakMemoryBytes: this.metrics.peakMemoryBytes,
      samples: this.metrics.samples,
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

  /** Reinicia se o horário do reinício diário acabou de passar. */
  async restartIfDue(since: number, now: number): Promise<void> {
    const at = this.config?.restartAt;
    if (!at || !this.isOnline || !passed(at, since, now)) return;
    await this.enqueue(async () => {
      if (!this.isOnline) return;
      this.services.projects.getApp(this.key);
      await this.halt(`reinício diário das ${at}`);
      this.restarts++;
      await this.launchFresh(this.env);
    });
  }

  /** A configuração mudou com o app rodando. A porta e o módulo só mudam no próximo início. */
  applySettings(): void {
    if (!this.isOnline) return;
    const { app } = this.services.projects.getApp(this.key);
    const url = healthUrl(app);
    if (this.probe?.url !== url) this.probe = url ? new HealthProbe(url) : undefined;
    this.config = app;
  }

  resetRestarts(): void {
    this.restarts = 0;
    this.services.onChange();
  }

  /** Encerra um processo da árvore. Se era o principal, vale o mesmo que uma queda. */
  killProcess(pid: number): void {
    if (!this.owns(pid)) throw new Error(`O processo ${pid} não é mais deste app.`);
    process.kill(pid);
  }

  /**
   * Espera o que estiver em andamento. Depois de uma queda, a situação só muda quando os
   * processos que sobraram são limpos; antes disso, o app ainda pareceria estar rodando.
   */
  async whenIdle(): Promise<void> {
    await this.queue;
  }

  clearLogs(): void {
    this.logs.clear();
  }

  rotateLogs(): void {
    if (this.isOnline) this.logs.rotateIfNeeded();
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
      this.record("resumed", "daemon reiniciado; o app continuou rodando");
      try {
        this.useConfig(this.services.projects.getApp(this.key).app);
      } catch {
        // Sem a configuração, segue rodando sem checagem de saúde nem limite de memória.
      }
    } else if (this.isActive || this.isOnline) {
      this.status = "stopped";
      this.error = "encerrado enquanto o PMX estava fechado";
    }
  }

  /** Recebe uma nova leitura dos processos da máquina. */
  observe(snapshot: ProcessSnapshot): void {
    if (!this.hasProcesses) return;
    this.tree.update(snapshot);
    if (this.hasDisappeared) {
      this.enqueue(async () => {
        // Confere de novo: um comando pode ter passado na frente na fila.
        if (this.hasDisappeared) this.handleExit(null);
      }).catch(console.error);
      return;
    }
    this.metrics.add({ at: snapshot.receivedAt, cpuPercent: this.tree.cpuPercent, memoryBytes: this.tree.memoryBytes });
    if (this.exceedsMemory) this.enqueue(() => this.recycle()).catch((e) => this.fail(e));
  }

  /** Confere se o app responde, se ele tiver um endereço para isso. */
  async checkHealth(): Promise<void> {
    const probe = this.probe;
    if (!probe || !this.isOnline) return;
    const change = await probe.check();
    // Enquanto esperava a resposta, o app pode ter sido parado ou reiniciado.
    if (!change || this.probe !== probe || !this.isOnline) return;
    if (change === "unhealthy") this.record("unhealthy", `sem resposta em ${probe.url}`);
    else this.record("healthy", `respondendo em ${probe.url}`);
  }

  // ------------------------------------------------------------------ Interno

  /** Um app retomado não gera evento de saída; a queda aparece como árvore vazia. */
  private get hasDisappeared(): boolean {
    return this.isOnline && !this.child && this.tree.isEmpty;
  }

  private get exceedsMemory(): boolean {
    const limit = this.config?.maxMemory && parseMemory(this.config.maxMemory);
    return this.isOnline && !!limit && this.tree.memoryBytes > limit;
  }

  /** Encerra um app que passou do limite de memória e o trata como uma queda. */
  private async recycle(): Promise<void> {
    if (!this.exceedsMemory) return; // Já foi reiniciado por outro pedido da fila.
    const used = Math.round(this.tree.memoryBytes / 1024 ** 2);
    this.child = undefined; // Faz o watchExit ignorar esta saída.
    await this.tree.kill(this.services.reader);
    this.recover(`usou ${used} MB, acima do limite de ${this.config?.maxMemory}`);
  }

  private useConfig(app: AppConfig): void {
    const url = healthUrl(app);
    this.config = app;
    this.metrics = new MetricsHistory();
    this.probe = url ? new HealthProbe(url) : undefined;
  }

  private record(type: EventType, detail: string, at = Date.now()): void {
    this.services.record({ at, app: this.key, type, detail });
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
      const child = await this.services.launcher.launch({ key: this.key, app, cwd, logs: this.logs, env: this.env });
      this.child = child;
      this.tree = ProcessTree.startingAt(child.pid!, requestedAt);
      this.startedAt = requestedAt;
      this.status = "online";
      this.error = undefined;
      this.useConfig(app);
      this.record("started", app.command, requestedAt);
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
  private async halt(reason = "parado"): Promise<void> {
    clearTimeout(this.restartTimer);
    const wasActive = this.isActive; // Inclui quem esperava para reiniciar.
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
    if (wasActive) this.record("stopped", reason);
    this.services.onChange();
  }

  /** O app terminou por conta própria: decide se reinicia. */
  private handleExit(code: number | null): void {
    if (code !== 0) return this.recover(code === null ? "o processo caiu" : `saiu com código ${code}`);
    this.tree = new ProcessTree();
    this.status = "finished";
    this.record("finished", "terminou com código 0");
    this.services.onChange();
  }

  /** Depois de uma queda: agenda o reinício ou desiste. */
  private recover(reason: string): void {
    this.tree = new ProcessTree();
    this.error = reason;
    const uptime = Date.now() - (this.startedAt ?? 0);
    const delay = this.wantsRestart() ? this.restartPolicy.nextDelay(uptime) : undefined;
    if (delay === undefined) {
      this.status = "errored";
      this.record("gave-up", `${reason}; não será reiniciado`);
    } else {
      this.scheduleRestart(delay);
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
    this.record("crashed", `${this.error}; reiniciando em ${delay / 1000}s (${attempt})`);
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
    this.record("failed", `erro: ${this.error}`);
    this.services.onChange();
  }
}
