import * as vscode from "vscode";
import type { LinkLogLine, LinkRepo } from "../../../src/shared/link.ts";
import type { IssueInfo, IssueStatus, MachineInfo, PanelApp, TERMINAL_LOCKED } from "../../../web/shared/api.ts";
import { groupApps, projectOf, type Project } from "./apps.ts";
import { Live, type Answer, type Request } from "./Live.ts";
import { log } from "./log.ts";
import { openInBrowser } from "./browser.ts";
import type { PanelAccess } from "./PanelAccess.ts";

/** Um erro que se repete avisa várias vezes por segundo, e a lista não precisa de tudo isso. */
const ISSUES_MS = 2000;
const LOCKED: typeof TERMINAL_LOCKED = "Confirme sua senha para mexer neste servidor.";

export interface ServerOptions {
  access: () => Promise<PanelAccess | undefined>;
  /** Pede a senha do painel. Falha se a pessoa desistir. */
  unlock: () => Promise<void>;
  /** O nome do servidor nos endereços do VS Code. */
  authority: string;
}

/** O servidor desta janela, como o painel o vê agora. As telas leem daqui e se redesenham a cada mudança. */
export class Server implements vscode.Disposable {
  readonly authority: string;
  readonly live: Live;
  machine: MachineInfo | undefined;
  /** Os erros em aberto deste servidor, do mais recente para o mais antigo. */
  issues: IssueInfo[] = [];
  /** A lista acima já chegou, mesmo que vazia. */
  hasIssues = false;
  /** Por que não há notícias, se não há. */
  problem: string | undefined = "Conectando ao painel…";
  private readonly access: ServerOptions["access"];
  private readonly unlock: ServerOptions["unlock"];
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  private readonly logged = new vscode.EventEmitter<{ key: string; lines: LinkLogLine[]; reset: boolean }>();
  readonly onDidLog = this.logged.event;
  private issuesTimer: ReturnType<typeof setTimeout> | undefined;

  constructor({ access, unlock, authority }: ServerOptions) {
    this.access = access;
    this.unlock = unlock;
    this.authority = authority;
    this.live = new Live(access, {
      machine: (machine) => {
        this.machine = machine;
        this.problem = problemOf(machine);
        this.changed.fire();
      },
      log: (key, lines, reset) => this.logged.fire({ key, lines, reset }),
      issues: () => (this.issuesTimer ??= setTimeout(() => void this.readIssues(), ISSUES_MS)),
      connection: (state) => {
        log.info({ on: "A aba do PMX está conectada.", retrying: "A aba do PMX está sem conexão.", ended: "O acesso da aba do PMX terminou." }[state]);
        // O painel só avisa dos erros que chegarem daqui em diante.
        if (state === "on") return void this.readIssues();
        this.problem = state === "retrying" ? "Sem conexão com o painel. Tentando de novo…" : "O acesso terminou. Clique em Abrir na IDE, no painel.";
        this.changed.fire();
      },
    });
  }

  connect(): void {
    void this.live.connect();
  }

  /** Os apps por projeto, com o desta janela primeiro. */
  get projects(): Project[] {
    return this.machine ? groupApps(this.machine, vscode.workspace.workspaceFolders?.[0]?.uri.path) : [];
  }

  /** O projeto desta janela. Ausente se a pasta aberta não é de um. */
  get project(): Project | undefined {
    return this.projects.find(({ isOpen }) => isOpen);
  }

  /** Se um app interessa a esta janela. Em uma pasta que não é de um projeto, todos interessam. */
  isHere(key: string): boolean {
    const { project } = this;
    return !project || projectOf(key) === project.name;
  }

  get ownIssues(): IssueInfo[] {
    return this.issues.filter(({ key }) => this.isHere(key));
  }

  get repos(): LinkRepo[] {
    return this.machine?.repos.filter(({ apps }) => apps.some((key) => this.isHere(key))) ?? [];
  }

  app(key: string): PanelApp | undefined {
    return this.machine?.apps.find((app) => app.key === key);
  }

  /** Onde o app roda, de onde partem os caminhos citados por ele. */
  readonly cwdOf = (key: string): string | undefined => this.app(key)?.cwd;

  /** Faz um pedido ao servidor. Se o painel quiser confirmar a senha, ela é pedida, e o pedido segue depois. */
  async ask(request: Request): Promise<Answer> {
    const answer = await this.live.ask(request);
    if (answer.errors[0] !== LOCKED) return answer;
    try {
      await this.unlock();
    } catch (e) {
      return { errors: [(e as Error).message] };
    }
    return this.live.ask(request);
  }

  /** Um pedido ao painel, e não ao servidor. */
  async panel<T>(method: "GET" | "POST", route: string, body?: object): Promise<T> {
    const access = await this.access();
    if (!access) throw new Error("O acesso terminou. Clique em Abrir na IDE, no painel.");
    return access.ask<T>(method, route, body);
  }

  /** Abre uma tela do painel no navegador. */
  async openPanel(path: string): Promise<void> {
    const access = await this.access();
    if (access) await openInBrowser(access.saved.panel + path);
  }

  async setIssue(id: string, status: IssueStatus): Promise<void> {
    await this.panel("POST", "/api/issues/status", { ids: [id], status });
    // O painel também avisa, mas quem clicou espera ver na hora.
    this.issues = this.issues.filter((issue) => issue.id !== id);
    this.changed.fire();
  }

  dispose(): void {
    clearTimeout(this.issuesTimer);
    this.live.close();
    this.changed.dispose();
    this.logged.dispose();
  }

  private async readIssues(): Promise<void> {
    clearTimeout(this.issuesTimer);
    this.issuesTimer = undefined;
    try {
      const id = (await this.access())?.saved.machineId;
      const issues = await this.panel<IssueInfo[]>("GET", "/api/issues?status=open");
      this.issues = issues.filter(({ machineId }) => machineId === id);
      this.hasIssues = true;
      this.changed.fire();
    } catch (e) {
      log.warn(`A lista de erros não chegou: ${(e as Error).message}`);
    }
  }
}

function problemOf(machine: MachineInfo | undefined): string | undefined {
  if (!machine) return "Este servidor saiu do painel.";
  if (!machine.online) return "O servidor está desconectado do painel.";
  if (!machine.daemon) return "O PMX está desligado neste servidor.";
  return undefined;
}
