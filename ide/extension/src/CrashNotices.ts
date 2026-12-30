import * as vscode from "vscode";
import type { AppControls } from "./AppControls.ts";
import { crashPlace, newProblems, type Problem } from "./apps.ts";
import type { Server } from "./Server.ts";

/** O mesmo aviso não se repete antes disso: um app que cai sem parar geraria uma enxurrada. */
const REPEAT_MS = 5 * 60_000;

/** Avisa quando um app do projeto da janela cai, para de responder ou não inicia. */
export class CrashNotices implements vscode.Disposable {
  private readonly server: Server;
  private readonly controls: AppControls;
  private readonly listening: vscode.Disposable;
  /** A hora do último evento já visto. Ausente até o servidor se conectar. */
  private seenAt: number | undefined;
  private readonly toldAt = new Map<string, number>();

  constructor(server: Server, controls: AppControls) {
    this.server = server;
    this.controls = controls;
    this.listening = server.onDidChange(() => this.check());
  }

  dispose(): void {
    this.listening.dispose();
  }

  /** O que já estava assim ao abrir a janela aparece só no número do ícone. */
  private check(): void {
    const { machine } = this.server;
    if (!machine?.online) return;
    const since = this.seenAt;
    this.seenAt = Math.max(since ?? 0, ...machine.events.map(({ at }) => at)) || machine.now;
    if (since === undefined) return;
    for (const problem of newProblems(machine, since)) {
      const { app, type } = problem.event;
      // Os apps dos outros projetos têm as janelas deles, e quem iniciou um por aqui já recebe o motivo como resposta.
      if (!this.server.isHere(app) || (type === "failed" && this.controls.busy.has(app))) continue;
      const id = `${app} ${type}`;
      if (Date.now() - (this.toldAt.get(id) ?? 0) < REPEAT_MS) continue;
      this.toldAt.set(id, Date.now());
      void this.tell(problem);
    }
  }

  private async tell({ event, text }: Problem): Promise<void> {
    const { app: key, at, type } = event;
    const place = type === "unhealthy" ? undefined : crashPlace(await this.server.live.read(key), at, this.server.cwdOf(key));
    const method = type === "crashed" ? undefined : type === "unhealthy" ? "restart" : "start";
    const answer = await vscode.window.showErrorMessage(text, ...(place ? ["Ir ao código"] : []), "Ver o log", ...(method ? [method === "start" ? "Iniciar" : "Reiniciar"] : []));
    if (answer === "Ver o log") this.controls.openLog(key);
    else if (answer === "Ir ao código") await this.controls.showCode(place!, key);
    else if (answer && method) await this.controls.run(method, [key]);
  }
}
