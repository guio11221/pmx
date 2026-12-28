import type { ProjectRepository } from "../config/ProjectRepository.ts";
import type { AppDetails, AppView } from "../shared/protocol.ts";
import type { EventLog } from "../storage/EventLog.ts";
import { AppLogs } from "../storage/AppLogs.ts";
import { UNKNOWN_PID, type PortScanner, type ProcessReader, type ProcessSnapshot } from "../system/types.ts";
import type { AppLauncher } from "./AppLauncher.ts";
import { ManagedApp, type AppServices } from "./ManagedApp.ts";
import type { StateStore } from "./StateStore.ts";

const CHECK_INTERVAL_MS = 5000;
/** Depois de iniciar um app, tempo para os primeiros filhos aparecerem. */
const FIRST_CHECK_MS = 700;

export interface ManagerDependencies {
  projects: ProjectRepository;
  state: StateStore;
  events: EventLog;
  reader: ProcessReader;
  ports: PortScanner;
  launcher: AppLauncher;
}

/**
 * Cuida do conjunto de apps: lê os processos de tempos em tempos, avisa cada app,
 * guarda o estado em disco e retoma tudo quando o daemon volta.
 * O ciclo de vida de cada app fica em ManagedApp.
 */
export class AppManager {
  private readonly deps: ManagerDependencies;
  private readonly services: AppServices;
  private readonly apps = new Map<string, ManagedApp>();
  private checkTimer: NodeJS.Timeout | undefined;
  private checkSoon = false;
  private checkedAt = Date.now();
  private closed = false;

  constructor(deps: ManagerDependencies) {
    this.deps = deps;
    this.services = {
      projects: deps.projects,
      reader: deps.reader,
      launcher: deps.launcher,
      assertPortFree: (port) => this.assertPortFree(port),
      record: (event) => deps.events.append(event),
      onChange: () => this.save(),
      onLaunch: () => {
        this.checkSoon = true;
        this.scheduleCheck();
      },
    };
  }

  /** Retoma os apps que um daemon anterior deixou rodando. */
  async load(): Promise<void> {
    const { savedAt, apps } = this.deps.state.load();
    const saved = Object.entries(apps);
    const snapshot = saved.some(([, app]) => app.processes.length) ? await this.deps.reader.read() : undefined;
    // Filhos novos vão para o disco em até um intervalo. O que nasceu bem depois disso, com o
    // daemon fora do ar, pode ser de outro programa que herdou o PID.
    const bornBefore = savedAt + 2 * CHECK_INTERVAL_MS;
    for (const [key, app] of saved) this.get(key).resume(app, snapshot, bornBefore);
    this.save();
    this.scheduleCheck();
  }

  /** O app da chave, criado na primeira vez em que é pedido. */
  get(key: string): ManagedApp {
    let app = this.apps.get(key);
    if (!app) {
      app = new ManagedApp(key, new AppLogs(key), this.services);
      this.apps.set(key, app);
    }
    return app;
  }

  /** Esquece um app que saiu do cadastro. Ele já deve estar parado. */
  forget(key: string): void {
    this.apps.delete(key);
    this.save();
  }

  activeKeys(): string[] {
    return [...this.apps.values()].filter((a) => a.isActive).map((a) => a.key);
  }

  /** Situação atual dos apps, com portas e consumo lidos na hora. */
  async view(keys: string[]): Promise<Omit<AppView, "id">[]> {
    const apps = keys.map((key) => this.get(key));
    if (!apps.some((a) => a.hasProcesses)) return apps.map((a) => a.toView(new Map()));
    const [ports] = await Promise.all([this.deps.ports.scan(), this.refresh()]);
    return apps.map((a) => a.toView(ports));
  }

  /**
   * Espera a situação dos apps se definir depois de um início. A leitura dos processos
   * demora mais quando a máquina está lenta, que é quando uma queda também demora a aparecer.
   */
  async settle(keys: string[]): Promise<void> {
    await this.refresh();
    await Promise.all(keys.map((key) => this.get(key).whenIdle()));
  }

  /** O mesmo que `view`, com tudo o que se sabe de cada app. */
  async describe(keys: string[]): Promise<Omit<AppDetails, "id">[]> {
    const views = await this.view(keys);
    return views.map((view) => ({ ...view, ...this.get(view.key).toDetails() }));
  }

  /** Para todos os apps. Se algum não puder ser parado, o daemon continua cuidando deles. */
  async shutdown(): Promise<void> {
    this.closed = true;
    clearTimeout(this.checkTimer);
    const results = await Promise.allSettled(this.activeKeys().map((key) => this.get(key).stop()));
    const failure = results.find((r) => r.status === "rejected");
    if (failure) {
      this.closed = false;
      this.scheduleCheck();
      throw failure.reason;
    }
    this.deps.reader.close();
  }

  /** Lê os processos antes, para não encerrar outro programa que herdou o PID. */
  async killProcess(key: string, pid: number): Promise<void> {
    await this.refresh();
    this.get(key).killProcess(pid);
  }

  private save(): void {
    this.deps.state.save(Object.fromEntries([...this.apps].map(([key, app]) => [key, app.toSaved()])));
  }

  /** Uma leitura dos processos serve para todos os apps. */
  private async refresh(): Promise<ProcessSnapshot> {
    const snapshot = await this.deps.reader.read();
    for (const app of this.apps.values()) app.observe(snapshot);
    this.save();
    return snapshot;
  }

  private scheduleCheck(): void {
    clearTimeout(this.checkTimer);
    if (this.closed) return;
    this.checkTimer = setTimeout(() => void this.check(), this.checkSoon ? FIRST_CHECK_MS : CHECK_INTERVAL_MS);
  }

  private async check(): Promise<void> {
    this.checkSoon = false;
    const since = this.checkedAt;
    const now = (this.checkedAt = Date.now());
    try {
      if ([...this.apps.values()].some((a) => a.hasProcesses)) await this.refresh();
      for (const app of this.apps.values()) {
        app.rotateLogs();
        // Sem esperar: um app travado não pode atrasar a leitura dos outros.
        app.checkHealth().catch(console.error);
        app.restartIfDue(since, now).catch(console.error);
      }
    } catch (e) {
      console.error(e); // Vai para o daemon.log; a próxima verificação tenta de novo.
    }
    this.scheduleCheck();
  }

  private async assertPortFree(port: number): Promise<void> {
    const owner = [...(await this.deps.ports.scan())].find(([, ports]) => ports.includes(port));
    if (!owner) return;
    const [pid] = owner;
    const snapshot = await this.refresh();
    const app = [...this.apps.values()].find((a) => a.owns(pid));
    const name = snapshot.processes.find((p) => p.pid === pid)?.name ?? "?";
    throw new Error(`A porta ${port} já está em uso ${app ? `por ${app.key}` : pid === UNKNOWN_PID ? "por um programa de outro usuário" : `pelo processo ${name} (PID ${pid})`}.`);
  }
}
