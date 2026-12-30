import fs from "node:fs";
import path from "node:path";
import type { Rectangle } from "electron";
import type { IdeRecent } from "../../web/shared/ide.ts";

const MAX_RECENT = 8;

interface Saved {
  /** Os painéis a que a pessoa já disse que pode se conectar. */
  trusted: string[];
  recent: IdeRecent[];
  bounds?: Rectangle;
  maximized: boolean;
}

/** O que a IDE lembra. O acesso ao painel não passa por aqui: ele termina com a janela. */
export class Settings {
  private readonly file: string;
  private saved: Saved;

  constructor(folder: string) {
    this.file = path.join(folder, "settings.json");
    this.saved = read(this.file);
  }

  get recent(): IdeRecent[] {
    return this.saved.recent;
  }

  get bounds(): Rectangle | undefined {
    return this.saved.bounds;
  }

  get maximized(): boolean {
    return this.saved.maximized;
  }

  trusts(panel: string): boolean {
    return this.saved.trusted.includes(panel);
  }

  trust(panel: string): void {
    this.save({ trusted: [...this.saved.trusted, panel] });
  }

  /** O último projeto aberto fica em cima. */
  remember(place: IdeRecent): void {
    this.save({ recent: [place, ...this.saved.recent.filter((old) => !isSame(old, place))].slice(0, MAX_RECENT) });
  }

  saveWindow(bounds: Rectangle, maximized: boolean): void {
    this.save({ bounds, maximized });
  }

  private save(changes: Partial<Saved>): void {
    this.saved = { ...this.saved, ...changes };
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      // Se o computador desligar no meio, o arquivo anterior continua inteiro.
      fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.saved, null, 2));
      fs.renameSync(`${this.file}.tmp`, this.file);
    } catch (e) {
      // Esquecer o tamanho da janela não é motivo para fechar a IDE.
      console.error("Não foi possível gravar as configurações:", e);
    }
  }
}

export const isSame = (a: Omit<IdeRecent, "machineName">, b: Omit<IdeRecent, "machineName">): boolean => a.panel === b.panel && a.machineId === b.machineId && a.folder === b.folder;

/** Um arquivo que não existe, estragado ou editado à mão vale como vazio no que não der para usar. */
function read(file: string): Saved {
  let found: Record<string, unknown> = {};
  try {
    found = (JSON.parse(fs.readFileSync(file, "utf8")) ?? {}) as Record<string, unknown>;
  } catch {
    // Vazio.
  }
  const { trusted, recent, bounds, maximized } = found;
  return {
    trusted: Array.isArray(trusted) ? trusted.filter((panel) => typeof panel === "string") : [],
    recent: Array.isArray(recent) ? recent.filter(isRecent).slice(0, MAX_RECENT) : [],
    ...(isRectangle(bounds) && { bounds }),
    maximized: maximized === true,
  };
}

function isRecent(value: unknown): value is IdeRecent {
  const { panel, machineId, machineName, folder } = (value ?? {}) as Record<string, unknown>;
  return [machineId, machineName, folder].every((text) => typeof text === "string") && typeof panel === "string" && /^https?:\/\//.test(panel) && URL.canParse(panel);
}

function isRectangle(value: unknown): value is Rectangle {
  const { x, y, width, height } = (value ?? {}) as Record<string, unknown>;
  return [x, y, width, height].every(Number.isInteger);
}
