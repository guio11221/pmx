import { MAX_TERMINAL_INPUT } from "@pmx/link.ts";
import { TERMINAL_LOCKED, type MachineInfo } from "@web/api.ts";
import type { Live } from "@/live/useLive.ts";
import type { Screen } from "./Screen.ts";

const STORAGE_KEY = "pmx-terminals";
const FONT_KEY = "pmx-terminal-font";
const FONT_SIZES = { min: 10, usual: 13, max: 22 };
/** Avisa de quanto já desenhou de tempos em tempos, e não a cada letra. */
const READ_STEP = 20_000;

/** "waiting": sem conexão com a máquina. "locked": falta confirmar a senha. */
export type TerminalState = "opening" | "open" | "waiting" | "locked" | "ended";

export interface TerminalTab {
  id: string;
  machineId: string;
  /** O app em cuja pasta ele abriu. */
  key?: string;
  state: TerminalState;
  /** O que o shell diz de si, como "root@servidor: /var/www". */
  title?: string;
  problem?: string;
  size?: string;
}

interface Snapshot {
  tabs: TerminalTab[];
  active?: string;
  fontSize: number;
}

interface Entry {
  tab: TerminalTab;
  /** Já existe um shell na máquina. */
  started: boolean;
  screen?: Screen;
  unread: number;
}

type Connection = Pick<Live, "tell" | "ask" | "listen">;

/** Os terminais abertos nesta janela. Não dependem da tela: continuam vivos enquanto a pessoa olha outra. */
export class TerminalCenter {
  private readonly connection: Connection;
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<() => void>();
  private reachable = new Set<string>();
  private active: string | undefined;
  private fontSize = Number(localStorage.getItem(FONT_KEY)) || FONT_SIZES.usual;
  private snapshot: Snapshot;

  constructor(connection: Connection) {
    this.connection = connection;
    for (const tab of readSaved()) this.entries.set(tab.id, { tab: { ...tab, state: "waiting" }, started: true, unread: 0 });
    this.active = this.entries.keys().next().value;
    this.snapshot = this.read();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly getSnapshot = (): Snapshot => this.snapshot;

  /** Escuta o que chega dos terminais. */
  connect(): () => void {
    return this.connection.listen((message) => {
      const entry = this.entries.get(message.terminal);
      if (!entry) return;
      if (message.type === "terminal-data") entry.screen?.write(message.data, message.reset);
      else if (message.type === "terminal-locked") this.change(entry, { state: "locked" });
      // Quem digita "exit" quer a aba fechada, como em qualquer terminal.
      else if (message.problem) this.end(entry, message.problem);
      else this.forget(message.terminal);
    });
  }

  /** Abre uma aba. O shell só começa quando ela aparece, já com o tamanho certo. */
  open(machineId: string, key?: string): void {
    const id = newId();
    this.entries.set(id, { tab: { id, machineId, key, state: this.reachable.has(machineId) ? "opening" : "waiting" }, started: false, unread: 0 });
    this.active = id;
    this.changed();
  }

  select(id: string): void {
    this.active = id;
    this.changed();
  }

  close(id: string): void {
    this.connection.tell({ type: "terminal-close", terminal: id });
    this.forget(id);
  }

  /** Desenha a aba neste lugar da página. Devolve como tirá-la. */
  show(id: string, container: HTMLElement): () => void {
    let shown = true;
    let screen: Screen | undefined;
    const observer = new ResizeObserver(() => screen?.fit());
    void this.screenOf(id).then((made) => {
      if (!shown || !made) return;
      screen = made;
      screen.show(container);
      observer.observe(container);
      screen.terminal.focus();
      const entry = this.entries.get(id)!;
      if (entry.started) this.sendSize(entry);
      else this.start(entry);
    });
    return () => {
      shown = false;
      observer.disconnect();
      screen?.hide();
    };
  }

  focus(id: string): void {
    this.entries.get(id)?.screen?.terminal.focus();
  }

  /** A senha foi confirmada: o que esperava por ela continua. */
  unlocked(): void {
    for (const entry of this.entries.values()) {
      if (entry.tab.state !== "locked") continue;
      if (entry.started) this.change(entry, { state: "open" });
      else {
        this.change(entry, { state: "opening" });
        this.start(entry);
      }
    }
  }

  zoom(step: -1 | 1): void {
    this.fontSize = Math.min(FONT_SIZES.max, Math.max(FONT_SIZES.min, this.fontSize + step));
    localStorage.setItem(FONT_KEY, String(this.fontSize));
    for (const { screen } of this.entries.values()) screen?.setFontSize(this.fontSize);
    this.changed();
  }

  /** Quais máquinas estão ao alcance agora. Volta aos terminais das que reapareceram. */
  sync(machines: MachineInfo[], connected: boolean): void {
    const before = this.reachable;
    this.reachable = new Set(connected ? machines.filter((m) => m.online && m.terminal).map((m) => m.id) : []);
    for (const entry of this.entries.values()) {
      const { machineId, state } = entry.tab;
      if (state === "ended") continue;
      if (!this.reachable.has(machineId)) {
        if (state !== "waiting") this.change(entry, { state: "waiting" });
      } else if (!before.has(machineId)) void this.resume(entry);
    }
  }

  /** Sair da conta não deixa nada para a próxima pessoa. */
  clear(): void {
    for (const id of [...this.entries.keys()]) this.forget(id);
  }

  private async resume(entry: Entry): Promise<void> {
    const { id, machineId } = entry.tab;
    if (!entry.started) {
      this.change(entry, { state: "opening" });
      return this.start(entry);
    }
    await this.screenOf(id);
    const { errors } = await this.connection.ask((ask) => ({ type: "terminal-attach", id: ask, machineId, terminal: id }));
    if (!this.entries.has(id)) return;
    if (!errors.length) {
      entry.unread = 0;
      this.change(entry, { state: "open" });
      this.sendSize(entry);
    } else if (this.reachable.has(machineId)) this.end(entry, errors[0]!);
  }

  private start(entry: Entry): void {
    const { screen, tab: { id, machineId, key, state } } = entry;
    // Sem a tela ainda não se sabe o tamanho: quem a mostrar volta aqui.
    if (state !== "opening" || !screen?.terminal.element) return;
    const { cols, rows } = screen.terminal;
    entry.started = true;
    void this.connection.ask((ask) => ({ type: "terminal-open", id: ask, machineId, terminal: id, cols, rows, key })).then(({ errors }) => {
      if (!this.entries.has(id)) return;
      if (!errors.length) {
        this.change(entry, { state: "open" });
        return this.sendSize(entry); // A janela pode ter mudado enquanto abria.
      }
      entry.started = false;
      if (errors[0] === TERMINAL_LOCKED) this.change(entry, { state: "locked" });
      else if (this.reachable.has(machineId)) this.end(entry, errors[0]!);
    });
  }

  private async screenOf(id: string): Promise<Screen | undefined> {
    // O emulador é grande, então só é baixado por quem abre um terminal.
    const { Screen } = await import("./Screen.ts");
    const entry = this.entries.get(id);
    if (!entry) return undefined;
    return (entry.screen ??= new Screen(this.fontSize, {
      onInput: (data) => {
        if (entry.tab.state !== "open") return;
        for (let at = 0; at < data.length; at += MAX_TERMINAL_INPUT) this.connection.tell({ type: "terminal-input", terminal: id, data: data.slice(at, at + MAX_TERMINAL_INPUT) });
      },
      onResize: () => this.sendSize(entry),
      onTitle: (title) => this.change(entry, { title }),
      onRead: (count) => {
        entry.unread += count;
        if (entry.unread < READ_STEP) return;
        this.connection.tell({ type: "terminal-read", terminal: id, count: entry.unread });
        entry.unread = 0;
      },
    }));
  }

  private sendSize(entry: Entry): void {
    if (!entry.screen?.terminal.element) return;
    const { cols, rows } = entry.screen.terminal;
    this.change(entry, { size: `${cols} × ${rows}` });
    if (entry.started) this.connection.tell({ type: "terminal-size", terminal: entry.tab.id, cols, rows });
  }

  private end(entry: Entry, problem: string): void {
    this.change(entry, { state: "ended", problem });
  }

  private forget(id: string): void {
    const ids = [...this.entries.keys()];
    const position = ids.indexOf(id);
    this.entries.get(id)?.screen?.dispose();
    this.entries.delete(id);
    if (this.active === id) this.active = ids[position + 1] ?? ids[position - 1];
    this.changed();
  }

  private change(entry: Entry, news: Partial<TerminalTab>): void {
    entry.tab = { ...entry.tab, ...news };
    this.changed();
  }

  private changed(): void {
    this.snapshot = this.read();
    const saved = [...this.entries.values()].filter(({ started, tab }) => started && tab.state !== "ended").map(({ tab: { id, machineId, key } }) => ({ id, machineId, key }));
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    for (const listener of this.listeners) listener();
  }

  private read(): Snapshot {
    return { tabs: [...this.entries.values()].map(({ tab }) => tab), active: this.active, fontSize: this.fontSize };
  }
}

/** Só desta aba do navegador, para recarregar a página não perder o que está rodando. */
function readSaved(): Array<Pick<TerminalTab, "id" | "machineId" | "key">> {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((tab) => typeof tab?.id === "string" && typeof tab.machineId === "string") : [];
  } catch {
    return [];
  }
}

/** O `randomUUID` só existe com https. */
function newId(): string {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}
