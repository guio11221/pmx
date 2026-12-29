import type { WebSocket } from "ws";
import { MAX_TERMINAL_COLS, MAX_TERMINAL_INPUT, MAX_TERMINAL_ROWS, type AgentMessage, type LinkTerminal, type PanelMessage } from "../../../src/shared/link.ts";
import { TERMINAL_LOCKED, type LiveMessage, type PageMessage } from "../../shared/api.ts";
import type { OpenSession } from "../auth/Sessions.ts";
import { hashSecret } from "../auth/secrets.ts";
import { text } from "./readState.ts";

/** Quanto a senha confirmada vale sem ninguém digitar. */
const UNLOCKED_MS = 30 * 60 * 1000;

export type TerminalRequest = PageMessage & { type: `terminal-${string}` };
type TerminalNews = AgentMessage & { type: `terminal-${string}` };

interface Page {
  socket: WebSocket;
  session: OpenSession;
}

interface View {
  page: Page;
  machineId: string;
}

/** O que os terminais precisam do resto do painel. */
interface Links {
  /** Envia à máquina, se ela estiver conectada e for de quem está na página. */
  tell: (page: Page, machineId: string, message: PanelMessage) => void;
  /** O mesmo, e espera a resposta. */
  ask: (page: Page, machineId: string, message: (id: string) => PanelMessage) => Promise<{ errors: string[] }>;
  infoOf: (page: Page, machineId: string) => LinkTerminal | undefined;
}

/**
 * Repassa os terminais das máquinas às páginas. O que é digitado e o que aparece só passam por aqui:
 * não vão para o banco nem para o log do painel.
 */
export class Terminals {
  private readonly links: Links;
  /** Os logins que confirmaram a senha, e até quando. */
  private readonly unlocked = new Map<string, number>();
  /** Quem está olhando cada terminal. */
  private readonly views = new Map<string, View>();

  constructor(links: Links) {
    this.links = links;
  }

  unlock(sessionId: string): void {
    this.unlocked.set(sessionId, Date.now() + UNLOCKED_MS);
  }

  /** Abrir e voltar a um terminal têm resposta. O resto, não. */
  async open(page: Page, message: TerminalRequest & { type: "terminal-open" | "terminal-attach" }, cwd?: string): Promise<{ errors: string[] }> {
    const { machineId, terminal } = message;
    if (!isId(terminal)) return failed("Pedido inválido.");
    const info = this.links.infoOf(page, machineId);
    if (!info) return failed("O PMX deste servidor é de uma versão anterior, ou está desconectado.");
    // O agente confere de novo: é ele quem manda no que pode acontecer lá.
    if (!info.enabled) return failed("O terminal não foi liberado neste servidor. Rode nele: pmx link --terminal");
    const previous = this.views.get(terminal);
    const owner = ownerOf(page);
    if (previous && ownerOf(previous.page) !== owner) return failed("Este terminal já foi encerrado.");
    if (message.type === "terminal-open") {
      if (previous) return failed("Este terminal já está aberto.");
      if (!this.isUnlocked(page)) return failed(TERMINAL_LOCKED);
    }
    this.views.set(terminal, { page, machineId });
    const size = message.type === "terminal-open" ? readSize(message) : undefined;
    const result = await this.links.ask(page, machineId, (id) => (size
      ? { type: "terminal-open", id, terminal, owner, ...size, cwd }
      : { type: "terminal-attach", id, terminal, owner }));
    if (result.errors.length) this.views.delete(terminal);
    else if (previous && previous.page !== page) send(previous.page.socket, { type: "terminal-exit", terminal, problem: "Este terminal foi aberto em outra janela." });
    return result;
  }

  onPageMessage(page: Page, message: TerminalRequest): void {
    const { terminal } = message;
    const view = this.views.get(terminal);
    if (!view || view.page !== page) return;
    const tell = (request: PanelMessage) => this.links.tell(page, view.machineId, request);
    switch (message.type) {
      case "terminal-input": {
        const { data } = message;
        if (typeof data !== "string" || !data || data.length > MAX_TERMINAL_INPUT) return;
        if (!this.isUnlocked(page)) return send(page.socket, { type: "terminal-locked", terminal });
        this.unlock(page.session.id);
        return tell({ type: "terminal-input", terminal, data });
      }
      case "terminal-size": return tell({ type: "terminal-size", terminal, ...readSize(message) });
      case "terminal-read": return Number.isSafeInteger(message.count) && message.count > 0 ? tell({ type: "terminal-read", terminal, count: message.count }) : undefined;
      case "terminal-close": return tell({ type: "terminal-close", terminal });
    }
  }

  onAgentMessage(machineId: string, message: TerminalNews): void {
    const { terminal } = message;
    const view = this.views.get(terminal);
    // Uma máquina só fala dos terminais dela.
    if (!view || view.machineId !== machineId) return;
    if (message.type === "terminal-data") {
      if (typeof message.data === "string") send(view.page.socket, { type: "terminal-data", terminal, data: message.data, reset: message.reset === true });
    } else if (message.type === "terminal-exit") {
      this.views.delete(terminal);
      send(view.page.socket, { type: "terminal-exit", terminal, problem: message.problem === undefined ? undefined : text(message.problem) });
    }
  }

  /** A página fechou ou recarregou. O terminal espera um pouco por ela, na máquina. */
  pageClosed(page: Page): void {
    for (const [terminal, view] of this.ofPage(page)) {
      this.views.delete(terminal);
      this.links.tell(page, view.machineId, { type: "terminal-detach", terminal });
    }
  }

  /** Quem saiu da conta não deixa nada aberto. */
  signedOut(page: Page): void {
    this.unlocked.delete(page.session.id);
    for (const [terminal, view] of this.ofPage(page)) this.links.tell(page, view.machineId, { type: "terminal-close", terminal });
  }

  /** As permissões mudaram: fecha os terminais das máquinas em que a pessoa não pode mais. */
  revoke(page: Page, allowed: (machineId: string) => boolean): void {
    for (const [terminal, { machineId }] of this.ofPage(page)) {
      if (allowed(machineId)) continue;
      this.links.tell(page, machineId, { type: "terminal-close", terminal });
      this.views.delete(terminal);
      send(page.socket, { type: "terminal-exit", terminal, problem: "Seu acesso a este servidor mudou." });
    }
  }

  /** A página volta aos terminais quando a máquina se reconectar. */
  machineGone(machineId: string): void {
    for (const [terminal, view] of [...this.views]) if (view.machineId === machineId) this.views.delete(terminal);
  }

  private ofPage(page: Page): Array<[string, View]> {
    return [...this.views].filter(([, view]) => view.page === page);
  }

  /** Confere a senha para algo tão sensível quanto o terminal, e conta como uso. */
  use(page: Page): boolean {
    return this.useSession(page.session.id);
  }

  /** O mesmo, para um pedido que não vem de uma página ao vivo. */
  useSession(id: string): boolean {
    const isUnlocked = (this.unlocked.get(id) ?? 0) > Date.now();
    if (isUnlocked) this.unlock(id);
    return isUnlocked;
  }

  private isUnlocked(page: Page): boolean {
    return (this.unlocked.get(page.session.id) ?? 0) > Date.now();
  }
}

const isId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f-]{36}$/.test(value);
const failed = (error: string) => ({ errors: [error] });
/** A máquina não precisa conhecer o identificador do login. */
const ownerOf = (page: Page): string => hashSecret(`terminal ${page.session.id}`);

function readSize({ cols, rows }: { cols: number; rows: number }): { cols: number; rows: number } {
  const within = (value: unknown, min: number, max: number, usual: number) => (Number.isInteger(value) ? Math.min(max, Math.max(min, value as number)) : usual);
  return { cols: within(cols, 10, MAX_TERMINAL_COLS, 80), rows: within(rows, 3, MAX_TERMINAL_ROWS, 24) };
}

function send(socket: WebSocket, message: LiveMessage): void {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}
