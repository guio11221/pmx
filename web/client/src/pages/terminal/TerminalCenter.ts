import { MAX_TERMINAL_INPUT } from "@pmx/link.ts";
import { TERMINAL_LOCKED, type MachineInfo } from "@web/api.ts";
import type { Live } from "@/live/useLive.ts";
import { isAnswer } from "@/lib/terminal.ts";
import type { Screen, Shortcut } from "./Screen.ts";

const STORAGE_KEY = "pmx-terminals";
const FONT_KEY = "pmx-terminal-font";
const FONT_SIZES = { min: 10, usual: 13, max: 22 };
/** Avisa de quanto já desenhou de tempos em tempos, e não a cada letra. */
const READ_STEP = 20_000;
/** Arrastar a borda muda o tamanho a cada instante, e cada mudança dá trabalho ao servidor. */
const RESIZE_MS = 80;
/** Quantos cabem em uma aba. */
export const MAX_PANES = 4;

/** "waiting": sem conexão com a máquina. "locked": falta confirmar a senha. */
export type TerminalState = "opening" | "open" | "waiting" | "locked" | "ended";

export interface TerminalTab {
  id: string;
  machineId: string;
  /** O app em cuja pasta ele abriu. */
  key?: string;
  /** Ou uma pasta qualquer. */
  folder?: string;
  /** Os do mesmo grupo dividem uma aba. */
  group: string;
  /** O que a pessoa escolheu. */
  name?: string;
  /** Escreveu algo que ninguém viu ainda. */
  news?: boolean;
  state: TerminalState;
  /** O que o shell diz de si, como "root@servidor: /var/www". */
  title?: string;
  problem?: string;
  size?: string;
}

export type Place = Pick<TerminalTab, "key" | "folder"> & { command?: string };

interface Snapshot {
  tabs: TerminalTab[];
  /** O grupo em que o que se digita vai para todos. */
  together?: string;
  active?: string;
  fontSize: number;
}

interface Entry {
  tab: TerminalTab;
  /** Já existe um shell na máquina. */
  started: boolean;
  /** Roda assim que o shell abre. */
  command?: string;
  screen?: Screen;
  unread: number;
  resizing?: ReturnType<typeof setTimeout>;
}

type Connection = Pick<Live, "tell" | "ask" | "listen">;

/** Os terminais abertos nesta janela. Não dependem da tela: continuam vivos enquanto a pessoa olha outra. */
export class TerminalCenter {
  private readonly connection: Connection;
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<() => void>();
  private reachable = new Set<string>();
  private active: string | undefined;
  private together: string | undefined;
  /** O último usado de cada grupo. */
  private readonly lastIn = new Map<string, string>();
  /** Uma tecla de atalho apertada dentro do terminal. Quem mostra os terminais responde. */
  onShortcut: (shortcut: Shortcut) => void = () => undefined;
  askPaste: (lines: string[]) => Promise<boolean> = async () => true;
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
      if (message.type === "terminal-data") {
        entry.screen?.write(message.data, message.reset);
        if (!message.reset && !entry.tab.news && entry.tab.group !== this.groupOf(this.active)) this.change(entry, { news: true });
      }
      else if (message.type === "terminal-locked") this.change(entry, { state: "locked" });
      // Quem digita "exit" quer a aba fechada, como em qualquer terminal.
      else if (message.problem) this.end(entry, message.problem);
      else this.forget(message.terminal);
    });
  }

  /** Abre uma aba. O shell só começa quando ela aparece, já com o tamanho certo. */
  open(machineId: string, { command, ...place }: Place = {}, group: string = newId(), name?: string): void {
    const id = newId();
    this.entries.set(id, { tab: { ...place, id, machineId, group, name, state: this.reachable.has(machineId) ? "opening" : "waiting" }, started: false, command, unread: 0 });
    this.select(id);
  }

  /** Outro ao lado deste, no mesmo lugar. */
  split(id: string): void {
    const tab = this.entries.get(id)?.tab;
    if (tab && this.inGroup(tab.group).length < MAX_PANES) this.open(tab.machineId, { key: tab.key, folder: tab.folder }, tab.group);
  }

  /** No lugar de um que terminou. */
  again(id: string): void {
    const tab = this.entries.get(id)?.tab;
    if (!tab) return;
    this.open(tab.machineId, { key: tab.key, folder: tab.folder }, tab.group, tab.name);
    this.forget(id);
  }

  select(id: string): void {
    this.active = id;
    const group = this.groupOf(id);
    if (group) this.lastIn.set(group, id);
    for (const { tab } of this.inGroup(group)) tab.news = undefined;
    this.changed();
  }

  selectGroup(group: string): void {
    const last = this.lastIn.get(group);
    const id = last && this.entries.has(last) ? last : this.inGroup(group)[0]?.tab.id;
    if (!id) return;
    this.select(id);
    this.focus(id);
  }

  /** Vai ao vizinho da mesma aba. */
  move(step: -1 | 1): void {
    const ids = this.inGroup(this.groupOf(this.active)).map(({ tab }) => tab.id);
    const id = ids[(ids.indexOf(this.active!) + step + ids.length) % ids.length];
    if (id) this.focus(id);
  }

  rename(id: string, name: string): void {
    const entry = this.entries.get(id);
    if (entry) this.change(entry, { name: name || undefined });
  }

  /** Liga ou desliga digitar em todos os do grupo de uma vez. */
  typeTogether(group: string | undefined): void {
    this.together = group;
    this.changed();
  }

  screen(id: string): Screen | undefined {
    return this.entries.get(id)?.screen;
  }

  private groupOf(id: string | undefined): string | undefined {
    return id === undefined ? undefined : this.entries.get(id)?.tab.group;
  }

  private inGroup(group: string | undefined): Entry[] {
    return [...this.entries.values()].filter(({ tab }) => tab.group === group);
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
      if (this.active === id) screen.terminal.focus();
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
    const { screen, tab: { id, machineId, key, folder, state } } = entry;
    // Sem a tela ainda não se sabe o tamanho: quem a mostrar volta aqui.
    if (state !== "opening" || !screen?.terminal.element) return;
    const { cols, rows } = screen.terminal;
    entry.started = true;
    void this.connection.ask((ask) => ({ type: "terminal-open", id: ask, machineId, terminal: id, cols, rows, key, folder })).then(({ errors }) => {
      if (!this.entries.has(id)) return;
      if (!errors.length) {
        this.change(entry, { state: "open" });
        if (entry.command) this.connection.tell({ type: "terminal-input", terminal: id, data: `${entry.command}\r` });
        entry.command = undefined;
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
        const { group } = entry.tab;
        const targets = this.together === group && !isAnswer(data) ? this.inGroup(group) : [entry];
        for (const { tab } of targets) {
          if (tab.state !== "open") continue;
          for (let at = 0; at < data.length; at += MAX_TERMINAL_INPUT) this.connection.tell({ type: "terminal-input", terminal: tab.id, data: data.slice(at, at + MAX_TERMINAL_INPUT) });
        }
      },
      onFocus: () => { if (this.active !== id) this.select(id); },
      onShortcut: (shortcut) => this.onShortcut(shortcut),
      onRiskyPaste: (lines) => this.askPaste(lines),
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
    clearTimeout(entry.resizing);
    entry.resizing = setTimeout(() => { if (entry.started && this.entries.has(entry.tab.id)) this.connection.tell({ type: "terminal-size", terminal: entry.tab.id, cols, rows }); }, RESIZE_MS);
  }

  private end(entry: Entry, problem: string): void {
    this.change(entry, { state: "ended", problem });
  }

  private forget(id: string): void {
    const group = this.groupOf(id);
    const besides = this.inGroup(group).map(({ tab }) => tab.id);
    const all = [...this.entries.keys()];
    this.entries.get(id)?.screen?.dispose();
    this.entries.delete(id);
    if (besides.length <= 2 && this.together === group) this.together = undefined;
    if (this.active !== id) return this.changed();
    // O vizinho da mesma aba ou, sem nenhum, o da aba seguinte.
    const ids = besides.length > 1 ? besides : all;
    const next = ids[ids.indexOf(id) + 1] ?? ids[ids.indexOf(id) - 1];
    this.active = undefined;
    if (!next) return this.changed();
    this.select(next);
    this.focus(next);
  }

  private change(entry: Entry, news: Partial<TerminalTab>): void {
    entry.tab = { ...entry.tab, ...news };
    this.changed();
  }

  private changed(): void {
    this.snapshot = this.read();
    const saved = [...this.entries.values()].filter(({ started, tab }) => started && tab.state !== "ended").map(({ tab: { id, machineId, key, folder, group, name } }) => ({ id, machineId, key, folder, group, name }));
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    for (const listener of this.listeners) listener();
  }

  private read(): Snapshot {
    return { tabs: [...this.entries.values()].map(({ tab }) => tab), active: this.active, together: this.together, fontSize: this.fontSize };
  }
}

/** Só desta aba do navegador, para recarregar a página não perder o que está rodando. */
function readSaved(): Array<Pick<TerminalTab, "id" | "machineId" | "key" | "folder" | "group" | "name">> {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((tab) => typeof tab?.id === "string" && typeof tab.machineId === "string").map((tab) => ({ ...tab, group: tab.group ?? tab.id })) : [];
  } catch {
    return [];
  }
}

/** O `randomUUID` só existe com https. */
function newId(): string {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}
