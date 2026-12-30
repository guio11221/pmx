import fs from "node:fs";
import os from "node:os";
import type { AgentMessage, LinkTerminal, PanelMessage } from "../../shared/link.ts";
import { openShell, type Shell } from "./Shell.ts";

const MAX_OPEN = 12;
/** O que ainda aparece quando a página volta. */
const MAX_HISTORY = 200_000;
/** Quanto a página pode ter por desenhar antes de o programa esperar por ela. */
const PAUSE_AT = 400_000;
const RESUME_AT = 100_000;
/** Recarregar a página ou reiniciar o painel não encerra o que está rodando, mas fechar o navegador, sim. */
const ALONE_MS = 5 * 60 * 1000;

interface Open {
  shell: Shell;
  /** Quem abriu. Só ele volta a ver este terminal. */
  owner: string;
  history: string;
  /** Alguém está olhando. */
  watched: boolean;
  unread: number;
  timer?: NodeJS.Timeout;
}

type Request<T extends PanelMessage["type"]> = PanelMessage & { type: T };

/** Os terminais que o painel abriu nesta máquina. Só existem se alguém daqui permitiu, com "pmx link --terminal". */
export class Terminals {
  readonly info: LinkTerminal;
  private readonly send: (message: AgentMessage) => void;
  private readonly open = new Map<string, Open | undefined>();

  constructor(enabled: boolean, send: (message: AgentMessage) => void) {
    this.info = { enabled, user: os.userInfo().username, files: true, projects: true, databases: true, logs: true, ide: true, editor: true };
    this.send = send;
  }

  async start({ terminal, owner, cols, rows, cwd }: Request<"terminal-open">): Promise<void> {
    if (!this.info.enabled) throw new Error("O terminal não foi liberado neste servidor. Rode nele: pmx link --terminal");
    if (this.open.has(terminal)) throw new Error("Este terminal já está aberto.");
    if (this.open.size >= MAX_OPEN) throw new Error(`Este servidor já tem ${MAX_OPEN} terminais abertos. Feche algum.`);
    const folder = cwd && fs.statSync(cwd, { throwIfNoEntry: false })?.isDirectory() ? cwd : os.homedir();
    this.open.set(terminal, undefined); // Guarda o lugar enquanto abre.
    try {
      const shell = await openShell(folder, { cols, rows }, { onData: (data) => this.onData(terminal, data), onExit: (problem) => this.onExit(terminal, problem) });
      this.open.set(terminal, { shell, owner, history: "", watched: true, unread: 0 });
    } catch (e) {
      this.open.delete(terminal);
      throw e;
    }
  }

  /** A página voltou: manda o que já estava na tela e continua dali. */
  attach({ terminal, owner }: Request<"terminal-attach">): void {
    const entry = this.open.get(terminal);
    if (!entry || entry.owner !== owner) throw new Error("Este terminal já foi encerrado.");
    clearTimeout(entry.timer);
    entry.watched = true;
    entry.unread = entry.history.length;
    this.send({ type: "terminal-data", terminal, data: entry.history, reset: true });
    entry.shell.resume();
  }

  detach(terminal: string): void {
    const entry = this.open.get(terminal);
    if (!entry) return;
    entry.watched = false;
    entry.shell.resume(); // Sem ninguém olhando, o programa segue, e só o final fica guardado.
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => this.close(terminal), ALONE_MS);
  }

  detachAll(): void {
    for (const terminal of this.open.keys()) this.detach(terminal);
  }

  write({ terminal, data }: Request<"terminal-input">): void {
    this.open.get(terminal)?.shell.write(data);
  }

  resize({ terminal, cols, rows }: Request<"terminal-size">): void {
    this.open.get(terminal)?.shell.resize({ cols, rows });
  }

  /** A página desenhou esta quantidade. */
  read({ terminal, count }: Request<"terminal-read">): void {
    const entry = this.open.get(terminal);
    if (!entry) return;
    entry.unread = Math.max(0, entry.unread - count);
    if (entry.unread < RESUME_AT) entry.shell.resume();
  }

  close(terminal: string): void {
    this.open.get(terminal)?.shell.kill();
  }

  closeAll(): void {
    for (const terminal of this.open.keys()) this.close(terminal);
  }

  private onData(terminal: string, data: string): void {
    const entry = this.open.get(terminal);
    if (!entry || !data) return;
    entry.history = (entry.history + data).slice(-MAX_HISTORY);
    if (!entry.watched) return;
    entry.unread += data.length;
    if (entry.unread > PAUSE_AT) entry.shell.pause();
    this.send({ type: "terminal-data", terminal, data, reset: false });
  }

  private onExit(terminal: string, problem: string | undefined): void {
    clearTimeout(this.open.get(terminal)?.timer);
    this.open.delete(terminal);
    this.send({ type: "terminal-exit", terminal, problem });
  }
}
