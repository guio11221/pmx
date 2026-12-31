import { MAX_TERMINAL_INPUT } from "@pmx/link.ts";
import { TERMINAL_LOCKED, type MachineInfo } from "@web/api.ts";
import type { Live } from "@/live/useLive.ts";
import { isAnswer, withCtrl } from "@/lib/terminal.ts";
import { even, idsIn, layoutFrom, neighbor, replace, without, withShare, type Direction, type Layout, type Way } from "@/lib/panes.ts";
import { FONT_SIZES, lookFrom, savedLook, saveLook, shellPlace, USUAL_LOOK, type TerminalLook } from "@/lib/terminalLook.ts";
import type { Point, Screen, Shortcut } from "./Screen.ts";

const STORAGE_KEY = "pmx-terminals";
/** Avisa de quanto já desenhou de tempos em tempos, e não a cada letra. */
const READ_STEP = 20_000;
/** Arrastar a borda muda o tamanho a cada instante, e cada mudança dá trabalho ao servidor. */
const RESIZE_MS = 80;
/** Depois de mudar de tamanho, o Windows escreve a tela de novo, e isso não é novidade. */
const REDRAW_MS = 1000;
/** Quantos cabem em uma aba. */
export const MAX_PANES = 6;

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
  /** Tocou o sinal, como fazem os programas que precisam de alguém. */
  bell?: boolean;
  /** A pessoa subiu, e o fim não está à vista. "news": e apareceu mais lá embaixo. */
  away?: "quiet" | "news";
  state: TerminalState;
  /** O que o shell diz de si, como "root@servidor: /var/www". */
  title?: string;
  problem?: string;
  size?: string;
}

export type Place = Pick<TerminalTab, "key" | "folder"> & { command?: string };

/** Uma aba, com um ou mais terminais. */
export interface TerminalGroup {
  id: string;
  layout: Layout;
  /** Na ordem em que aparecem. */
  tabs: TerminalTab[];
}

interface Snapshot {
  tabs: TerminalTab[];
  /** Na ordem das abas. */
  groups: TerminalGroup[];
  /** O que ocupa a aba toda, por cima dos outros dela. */
  zoomed?: string;
  /** A próxima letra vai com Ctrl. */
  ctrl: boolean;
  /** O grupo em que o que se digita vai para todos. */
  together?: string;
  active?: string;
  look: TerminalLook;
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
  resizedAt?: number;
}

type Connection = Pick<Live, "tell" | "ask" | "listen">;

/** Os terminais abertos nesta janela. Não dependem da tela: continuam vivos enquanto a pessoa olha outra. */
export class TerminalCenter {
  private readonly connection: Connection;
  private readonly entries = new Map<string, Entry>();
  /** As abas, na ordem, e como cada uma se divide. */
  private layouts = new Map<string, Layout>();
  private zoomed: string | undefined;
  private ctrl = false;
  private readonly listeners = new Set<() => void>();
  private reachable = new Set<string>();
  private hosts = new Map<string, string>();
  private active: string | undefined;
  private together: string | undefined;
  /** O último usado de cada grupo. */
  private readonly lastIn = new Map<string, string>();
  /** Uma tecla de atalho apertada dentro do terminal. Quem mostra os terminais responde. */
  onShortcut: (shortcut: Shortcut) => void = () => undefined;
  onMenu: (id: string, at: Point) => void = () => undefined;
  askPaste: (lines: string[]) => Promise<boolean> = async () => true;
  private look = savedLook();
  private snapshot: Snapshot;

  constructor(connection: Connection) {
    this.connection = connection;
    const { tabs, layouts, active } = readSaved();
    for (const tab of tabs) this.entries.set(tab.id, { tab: { ...tab, state: "waiting" }, started: true, unread: 0 });
    const groups = new Set([...Object.keys(layouts), ...tabs.map(({ group }) => group)]);
    for (const group of groups) {
      const layout = layoutFrom(layouts[group], this.inGroup(group).map(({ tab }) => tab.id));
      if (layout !== undefined) this.layouts.set(group, layout);
    }
    this.active = active !== undefined && this.entries.has(active) ? active : this.entries.keys().next().value;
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
        if (message.reset) return;
        if (!entry.tab.news && entry.tab.group !== this.groupOf(this.active)) this.change(entry, { news: true });
        if (entry.tab.away === "quiet" && Date.now() - (entry.resizedAt ?? 0) > REDRAW_MS) this.change(entry, { away: "news" });
      }
      else if (message.type === "terminal-locked") this.change(entry, { state: "locked" });
      // Quem digita "exit" quer a aba fechada, como em qualquer terminal.
      else if (message.problem) this.end(entry, message.problem);
      else this.forget(message.terminal);
    });
  }

  /** Abre uma aba. O shell só começa quando ela aparece, já com o tamanho certo. */
  open(machineId: string, place: Place = {}): void {
    const group = newId();
    const id = this.add(machineId, place, group);
    this.layouts.set(group, id);
    this.select(id);
  }

  /** Outro ao lado deste, ou embaixo, na pasta em que ele está. */
  split(id: string, way: Way = "row"): void {
    const tab = this.entries.get(id)?.tab;
    if (!tab || this.inGroup(tab.group).length >= MAX_PANES) return;
    const added = this.add(tab.machineId, this.placeOf(tab), tab.group);
    this.layouts.set(tab.group, replace(this.layouts.get(tab.group)!, id, { way, share: 0.5, first: id, second: added }));
    this.select(added);
  }

  private add(machineId: string, { command, ...place }: Place, group: string, name?: string): string {
    const id = newId();
    this.entries.set(id, { tab: { ...place, id, machineId, group, name, state: this.reachable.has(machineId) ? "opening" : "waiting" }, started: false, command, unread: 0 });
    return id;
  }

  /** A pasta em que o shell diz estar. Sem isso, ou se ele estiver em outra máquina, por SSH, vale a de quando abriu. */
  private placeOf({ machineId, key, folder, title }: TerminalTab): Place {
    const place = shellPlace(title);
    const host = this.hosts.get(machineId)?.split(".")[0]?.toLowerCase();
    const isHere = host !== undefined && place?.who.split("@")[1]?.split(".")[0]?.toLowerCase() === host;
    return isHere && place?.folder.startsWith("/") ? { folder: place.folder } : { key, folder };
  }

  /** No lugar de um que terminou. */
  again(id: string): void {
    const tab = this.entries.get(id)?.tab;
    if (!tab) return;
    const added = this.add(tab.machineId, { key: tab.key, folder: tab.folder }, tab.group, tab.name);
    this.layouts.set(tab.group, replace(this.layouts.get(tab.group)!, id, added));
    if (this.zoomed === id) this.zoomed = added;
    this.drop(id);
    this.select(added);
  }

  select(id: string): void {
    this.active = id;
    const group = this.groupOf(id);
    if (group) this.lastIn.set(group, id);
    // Ir a um vizinho escondido mostra todos de novo.
    if (this.zoomed !== id && this.groupOf(this.zoomed) === group) this.zoomed = undefined;
    for (const entry of this.inGroup(group)) entry.tab = { ...entry.tab, news: undefined, bell: undefined };
    this.changed();
  }

  selectGroup(group: string): void {
    const last = this.lastIn.get(group);
    const id = last && this.entries.has(last) ? last : this.inGroup(group)[0]?.tab.id;
    if (!id) return;
    this.select(id);
    this.focus(id);
  }

  /** Pela posição, contando de 1. O 9 é sempre a última, como no navegador. */
  selectNumber(number: number): void {
    const groups = [...this.layouts.keys()];
    const group = number === 9 ? groups.at(-1) : groups[number - 1];
    if (group) this.selectGroup(group);
  }

  /** Vai ao vizinho da mesma aba. */
  move(direction: Direction): void {
    const layout = this.layouts.get(this.groupOf(this.active) ?? "");
    const id = layout !== undefined && neighbor(layout, this.active!, direction);
    if (!id) return;
    this.select(id);
    this.focus(id);
  }

  /** Muda uma aba de lugar. `to` é a posição, contando de 0. */
  moveGroup(group: string, to: number): void {
    const all = [...this.layouts];
    const from = all.findIndex(([id]) => id === group);
    if (from < 0 || to < 0 || to >= all.length || to === from) return;
    all.splice(to, 0, ...all.splice(from, 1));
    this.layouts = new Map(all);
    this.changed();
  }

  /** A borda de uma divisão foi arrastada. */
  resize(group: string, path: string, share: number): void {
    const layout = this.layouts.get(group);
    if (layout === undefined) return;
    this.layouts.set(group, withShare(layout, path, share));
    this.changed();
  }

  /** O mesmo espaço para todos da aba. */
  even(group: string): void {
    const layout = this.layouts.get(group);
    if (layout === undefined) return;
    this.layouts.set(group, even(layout));
    this.changed();
  }

  /** Um terminal ocupa a aba toda, ou volta ao lugar dele. Os outros continuam rodando. */
  zoom(id: string): void {
    const isOnly = this.inGroup(this.groupOf(id)).length < 2;
    this.zoomed = isOnly || this.zoomed === id ? undefined : id;
    this.changed();
    this.focus(id);
  }

  /** A próxima letra vai com Ctrl, para o teclado do celular. */
  holdCtrl(on: boolean): void {
    this.ctrl = on;
    this.changed();
  }

  /** Aumenta ou diminui a letra. Sem `step`, volta ao normal. */
  resizeFont(step?: number): void {
    const fontSize = step === undefined ? USUAL_LOOK.fontSize : Math.min(FONT_SIZES.max, Math.max(FONT_SIZES.min, this.look.fontSize + step));
    if (fontSize !== this.look.fontSize) this.setLook({ fontSize });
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
    return group === undefined ? [] : [...this.entries.values()].filter(({ tab }) => tab.group === group);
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

  /** Muda a aparência de todos os abertos, e dos próximos. */
  setLook(changes: Partial<TerminalLook>): void {
    this.look = lookFrom({ ...this.look, ...changes });
    saveLook(this.look);
    for (const { screen } of this.entries.values()) screen?.setLook(this.look);
    this.changed();
  }

  /** Quais máquinas estão ao alcance agora. Volta aos terminais das que reapareceram. */
  sync(machines: MachineInfo[], connected: boolean): void {
    const before = this.reachable;
    this.hosts = new Map(machines.flatMap(({ id, hostname }) => (hostname ? [[id, hostname]] : [])));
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
    return (entry.screen ??= new Screen(this.look, {
      onInput: (typed) => {
        const { group } = entry.tab;
        const data = this.ctrl ? withCtrl(typed) : typed;
        if (this.ctrl && !isAnswer(typed)) this.holdCtrl(false);
        const targets = this.together === group && !isAnswer(data) ? this.inGroup(group) : [entry];
        for (const { tab } of targets) {
          if (tab.state !== "open") continue;
          for (let at = 0; at < data.length; at += MAX_TERMINAL_INPUT) this.connection.tell({ type: "terminal-input", terminal: tab.id, data: data.slice(at, at + MAX_TERMINAL_INPUT) });
        }
      },
      onFocus: () => { if (this.active !== id) this.select(id); },
      onShortcut: (shortcut) => this.onShortcut(shortcut),
      onMenu: (at) => { this.select(id); this.onMenu(id, at); },
      onAway: (away) => { if (away !== (entry.tab.away !== undefined)) this.change(entry, { away: away ? "quiet" : undefined }); },
      onBell: () => { if (entry.tab.group !== this.groupOf(this.active)) this.change(entry, { bell: true }); },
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
    entry.resizedAt = Date.now();
    entry.resizing = setTimeout(() => { if (entry.started && this.entries.has(entry.tab.id)) this.connection.tell({ type: "terminal-size", terminal: entry.tab.id, cols, rows }); }, RESIZE_MS);
  }

  private end(entry: Entry, problem: string): void {
    this.change(entry, { state: "ended", problem });
  }

  private forget(id: string): void {
    const group = this.groupOf(id);
    if (group === undefined) return;
    const layout = this.layouts.get(group)!;
    const besides = idsIn(layout);
    const groups = [...this.layouts.keys()];
    const rest = without(layout, id);
    if (rest === undefined) this.layouts.delete(group);
    else this.layouts.set(group, rest);
    if (this.zoomed === id) this.zoomed = undefined;
    if (besides.length <= 2 && this.together === group) this.together = undefined;
    this.drop(id);
    if (this.active !== id) return this.changed();
    this.active = undefined;
    // O vizinho da mesma aba ou, sem nenhum, a aba seguinte.
    const next = besides[besides.indexOf(id) + 1] ?? besides[besides.indexOf(id) - 1];
    if (next) {
      this.select(next);
      return this.focus(next);
    }
    const nextGroup = groups[groups.indexOf(group) + 1] ?? groups[groups.indexOf(group) - 1];
    if (nextGroup) this.selectGroup(nextGroup);
    else this.changed();
  }

  private drop(id: string): void {
    const entry = this.entries.get(id);
    clearTimeout(entry?.resizing);
    entry?.screen?.dispose();
    this.entries.delete(id);
  }

  private change(entry: Entry, news: Partial<TerminalTab>): void {
    entry.tab = { ...entry.tab, ...news };
    this.changed();
  }

  private changed(): void {
    this.snapshot = this.read();
    const saved = [...this.entries.values()].filter(({ started, tab }) => started && tab.state !== "ended").map(({ tab: { id, machineId, key, folder, group, name } }) => ({ id, machineId, key, folder, group, name }));
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ tabs: saved, layouts: Object.fromEntries(this.layouts), active: this.active }));
    for (const listener of this.listeners) listener();
  }

  private read(): Snapshot {
    const groups = [...this.layouts].map(([id, layout]) => ({ id, layout, tabs: idsIn(layout).map((tab) => this.entries.get(tab)!.tab) }));
    return { groups, tabs: groups.flatMap(({ tabs }) => tabs), active: this.active, zoomed: this.zoomed, ctrl: this.ctrl, together: this.together, look: this.look };
  }
}

/** Só desta aba do navegador, para recarregar a página não perder o que está rodando. */
function readSaved(): { tabs: Array<Pick<TerminalTab, "id" | "machineId" | "key" | "folder" | "group" | "name">>; layouts: Record<string, unknown>; active?: string } {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "[]");
    // Antes de haver divisões de tamanhos diferentes, era só a lista.
    const { tabs, layouts, active } = Array.isArray(saved) ? { tabs: saved, layouts: {}, active: undefined } : saved;
    return { tabs: tabs.filter((tab: TerminalTab) => typeof tab?.id === "string" && typeof tab.machineId === "string").map((tab: TerminalTab) => ({ ...tab, group: tab.group ?? tab.id })), layouts: layouts ?? {}, active };
  } catch {
    return { tabs: [], layouts: {} };
  }
}

/** O `randomUUID` só existe com https. */
function newId(): string {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}
