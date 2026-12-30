import * as vscode from "vscode";
import type { LinkAction } from "../../../src/shared/link.ts";
import { formatLog } from "./apps.ts";
import { CodeLinks, LOG_NAME, showPlace } from "./CodeLinks.ts";
import type { Place } from "./codePlaces.ts";
import type { Server } from "./Server.ts";

/** Cada log aberto pesa no servidor. Passando disso, o mais antigo se fecha. */
const MAX_OPEN_LOGS = 10;
export const BUSY: Record<LinkAction, string> = { start: "iniciando", stop: "parando", restart: "reiniciando" };

/** O que dá para fazer com um app, igual em todas as telas da IDE. */
export class AppControls implements vscode.Disposable {
  /** O que foi pedido a um app e ainda não terminou. */
  readonly busy = new Map<string, LinkAction>();
  private readonly server: Server;
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  private readonly logs = new Map<string, vscode.OutputChannel>();
  private readonly listening: vscode.Disposable;
  private links: CodeLinks | undefined;

  constructor(server: Server) {
    this.server = server;
    this.listening = server.onDidLog(({ key, lines, reset }) => {
      const channel = this.logs.get(key);
      if (reset) channel?.replace(formatLog(lines));
      else channel?.append(formatLog(lines, Date.now()));
    });
  }

  async run(method: LinkAction, all: string[]): Promise<void> {
    const keys = all.filter((key) => !this.busy.has(key));
    if (!keys.length) return;
    for (const key of keys) this.busy.set(key, method);
    this.changed.fire();
    const { errors } = await this.server.ask({ type: "action", method, keys });
    for (const key of keys) this.busy.delete(key);
    this.changed.fire();
    if (!errors.length) return;
    const answer = await vscode.window.showErrorMessage(errors.join("\n"), "Ver o log");
    if (answer) this.openLog(keys.find((key) => errors.some((e) => e.startsWith(`${key}: `))) ?? keys[0]!);
  }

  openLog(key: string): void {
    const open = this.logs.get(key);
    if (open) return open.show(true);
    // O tipo "log" dá as cores de data, erro e aviso.
    const channel = vscode.window.createOutputChannel(`${LOG_NAME}${key}`, "log");
    this.logs.set(key, channel);
    const [oldest] = this.logs;
    if (this.logs.size > MAX_OPEN_LOGS && oldest) {
      oldest[1].dispose();
      this.logs.delete(oldest[0]);
    }
    channel.show(true);
    this.refreshLinks();
    this.server.live.follow([...this.logs.keys()]);
  }

  /** O VS Code também faz links nos textos, sem conhecer os mapas do código. Entre dois, vale o registrado por último. */
  refreshLinks(): void {
    this.links?.dispose();
    this.links = new CodeLinks(this.server.authority, this.server.cwdOf);
  }

  showCode(place: Place, key: string): Promise<void> {
    return showPlace(this.server.authority, place, this.server.cwdOf(key));
  }

  /** Abre o app no navegador deste computador. O VS Code leva a porta do servidor até aqui, e ela não fica aberta para mais ninguém. */
  async openSite(key: string): Promise<void> {
    const ports = this.server.app(key)?.ports ?? [];
    const port = ports.length > 1 ? await vscode.window.showQuickPick(ports.map(String), { title: `Qual porta de ${key}?` }) : ports[0];
    if (port) await vscode.env.openExternal(vscode.Uri.parse(`http://localhost:${port}`));
  }

  dispose(): void {
    this.links?.dispose();
    for (const each of [this.listening, this.changed, ...this.logs.values()]) each.dispose();
  }
}
