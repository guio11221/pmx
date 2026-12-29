import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { IdRegistry } from "../config/IdRegistry.ts";
import { ALL, splitKey } from "../config/names.ts";
import type { ProjectRepository } from "../config/ProjectRepository.ts";
import { configuredKeys, TargetResolver, type TargetQuery } from "../config/TargetResolver.ts";
import { PROJECT_FILE } from "../config/types.ts";
import { PROTOCOL_VERSION, type AppView, type DaemonReply, type DaemonRequest, type ManageRequest } from "../shared/protocol.ts";
import type { AppManager } from "./AppManager.ts";
import type { ModuleServer } from "./ModuleServer.ts";

/** Tempo para mostrar, já na resposta, quem cai logo ao iniciar. */
const SETTLE_MS = 1200;

/** Traduz os pedidos da CLI em operações sobre os projetos e os apps. */
export class RequestHandler {
  private readonly projects: ProjectRepository;
  private readonly ids: IdRegistry;
  private readonly manager: AppManager;
  private readonly modules: ModuleServer;

  constructor(projects: ProjectRepository, ids: IdRegistry, manager: AppManager, modules: ModuleServer) {
    this.projects = projects;
    this.ids = ids;
    this.manager = manager;
    this.modules = modules;
  }

  async handle(request: DaemonRequest): Promise<DaemonReply> {
    switch (request.method) {
      case "ping":
        return reply({ protocol: PROTOCOL_VERSION, logLimits: true });
      case "add": {
        const key = this.projects.addApp(request);
        return reply({ apps: await this.view([key]), message: key });
      }
      case "start":
      case "restart":
        return this.launch(request);
      case "stop":
        return this.stop(request);
      case "list":
        return this.list(request);
      case "describe":
        return this.describe(request);
      case "flush":
        return this.flush(request);
      case "delete":
        return this.delete(request);
      case "run":
        return reply({ output: await this.modules.run(request.key, request.run) });
      case "manage":
        await this.manage(request.key, request.manage);
        return reply();
      case "kill":
        await this.manager.shutdown();
        return reply();
    }
  }

  private async launch(request: DaemonRequest & { method: "start" | "restart" }): Promise<DaemonReply> {
    if (!request.targets.includes(ALL)) this.projects.registerProjectFile(request.cwd);
    const keys = this.resolve(request);
    const message = request.targets.length ? undefined : this.describeSource(request.cwd);
    const errors = await forEachKey(keys, (key) => {
      const app = this.manager.get(key);
      return request.method === "start" ? app.start(request.env) : app.restart(request.env);
    });
    if (keys.length) {
      await sleep(SETTLE_MS);
      await this.manager.settle(keys);
    }
    return reply({ apps: await this.view(keys), errors, message });
  }

  /** Sem alvo, a pessoa precisa saber de qual arquivo saiu a configuração. */
  private describeSource(cwd: string): string | undefined {
    const project = new TargetResolver(this.projects.list(), new Map()).projectAt(cwd);
    return project?.fromFile ? `Usando ${path.join(project.path, PROJECT_FILE)}` : undefined;
  }

  private async stop(request: TargetQuery): Promise<DaemonReply> {
    const keys = this.resolve(request);
    const errors = await this.stopAll(keys);
    return reply({ apps: await this.view(keys), errors });
  }

  /** Sem alvo, lista a máquina toda, e não só o projeto da pasta atual. */
  private async list(request: TargetQuery): Promise<DaemonReply> {
    const keys = this.resolve(request.targets.length ? request : { ...request, targets: [ALL] });
    const errors = this.projects.list().flatMap((p) => (p.error ? [`${p.name}: ${p.error}`] : []));
    return reply({ apps: await this.view(keys), errors });
  }

  private async describe(request: TargetQuery): Promise<DaemonReply> {
    const keys = this.resolve(request);
    const ids = this.assignIds();
    const details = (await this.manager.describe(keys)).map((app) => ({ id: ids.get(app.key)!, ...app, inside: this.modules.read(app.key) }));
    return reply({ details: details.sort((a, b) => a.id - b.id) });
  }

  private async flush(request: TargetQuery): Promise<DaemonReply> {
    const keys = this.resolve(request);
    for (const key of keys) this.manager.get(key).clearLogs();
    return reply({ message: keys.join(", ") });
  }

  private async manage(key: string, request: ManageRequest): Promise<void> {
    this.projects.getApp(key);
    if (request.type === "kill-process") return this.manager.killProcess(key, request.pid);
    const app = this.manager.get(key);
    if (request.type === "reset") return app.resetRestarts();
    this.projects.changeSettings(key, request.settings);
    app.applySettings();
  }

  private async delete(request: TargetQuery): Promise<DaemonReply> {
    const projects = this.projects.list();
    const names = new Set(request.targets.map((t) => t.toLowerCase()));
    const everything = names.has(ALL);

    // Citar um projeto pelo nome remove o cadastro dele; os outros alvos removem só os apps.
    const byId = new Set([...this.assignIds()].map(([, id]) => String(id)));
    const wholeProjects = projects.filter((p) => everything || (names.has(p.name) && !byId.has(p.name)));
    const wholeNames = new Set(wholeProjects.map((p) => p.name));
    const targets = everything ? [] : request.targets.filter((t) => !wholeNames.has(t.toLowerCase()));
    const single = targets.length ? this.resolve({ ...request, targets }) : [];

    // Pelos ids, e não pela configuração, para incluir os apps de um projeto com arquivo quebrado.
    const ofProjects = [...this.assignIds().keys()].filter((k) => wholeNames.has(splitKey(k).project));
    const keys = [...new Set([...ofProjects, ...single])];
    const errors = await this.stopAll(keys);
    if (errors.length) return reply({ errors });

    for (const name of wholeNames) this.projects.removeProject(name);
    const files = single.length ? this.projects.removeApps(single) : [];
    for (const key of keys) this.manager.forget(key);
    this.ids.release(keys);
    // Quem cita um projeto precisa ver tudo o que saiu com ele.
    const removed = [...wholeNames].map((name) => {
      const apps = ofProjects.map(splitKey).filter((k) => k.project === name).map((k) => k.app);
      return `projeto ${name}${apps.length ? ` (${apps.join(", ")})` : ""}`;
    });
    return reply({ message: [[...removed, ...single].join(", "), ...files.map((file) => `Apagado também de ${file}`)].join("\n") });
  }

  /** Situação dos apps, em ordem de id. */
  private async view(keys: string[]): Promise<AppView[]> {
    const ids = this.assignIds();
    const apps = await this.manager.view(keys);
    return apps.map((app) => ({ id: ids.get(app.key)!, ...app })).sort((a, b) => a.id - b.id);
  }

  /** Um app pode surgir a qualquer momento, com uma edição do pmx.json: recebe o id aqui. */
  private assignIds(): Map<string, number> {
    return this.ids.assign([...configuredKeys(this.projects.list()), ...this.manager.activeKeys()]);
  }

  private stopAll(keys: string[]): Promise<string[]> {
    return forEachKey(keys, (key) => this.manager.get(key).stop());
  }

  private resolve(query: TargetQuery): string[] {
    return new TargetResolver(this.projects.list(), this.assignIds(), this.manager.activeKeys()).resolve(query);
  }
}

function reply(parts: Partial<DaemonReply> = {}): DaemonReply {
  return { apps: [], errors: [], ...parts };
}

/** Age em todos ao mesmo tempo e devolve as falhas: um app com problema não impede os outros. */
async function forEachKey(keys: string[], action: (key: string) => Promise<void>): Promise<string[]> {
  const results = await Promise.allSettled(keys.map(action));
  return results.flatMap((r, i) => (r.status === "rejected" ? [`${keys[i]}: ${(r.reason as Error).message}`] : []));
}
