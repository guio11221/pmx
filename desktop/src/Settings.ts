import fs from "node:fs";
import path from "node:path";
import type { Rectangle } from "electron";
import { parseAddress } from "./address.ts";

interface Saved {
  /** O último painel aberto. */
  address?: string;
  bounds?: Rectangle;
  maximized?: boolean;
}

/** O que o aplicativo lembra. O login não passa por aqui: fica no cookie, como em um navegador. */
export class Settings {
  private readonly file: string;
  private saved: Saved;

  constructor(folder: string) {
    this.file = path.join(folder, "settings.json");
    this.saved = read(this.file);
  }

  get address(): string | undefined {
    return this.saved.address;
  }

  get bounds(): Rectangle | undefined {
    return this.saved.bounds;
  }

  get maximized(): boolean {
    return this.saved.maximized ?? false;
  }

  save(changes: Saved): void {
    this.saved = { ...this.saved, ...changes };
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      // Se o computador desligar no meio, o arquivo anterior continua inteiro.
      fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.saved, null, 2));
      fs.renameSync(`${this.file}.tmp`, this.file);
    } catch (e) {
      // Esquecer o tamanho da janela não é motivo para fechar o aplicativo.
      console.error("Não foi possível gravar as configurações:", e);
    }
  }
}

/** Um arquivo que não existe, estragado ou editado à mão vale como vazio no que não der para usar. */
function read(file: string): Saved {
  try {
    const { address, bounds, maximized } = (JSON.parse(fs.readFileSync(file, "utf8")) ?? {}) as Record<string, unknown>;
    return {
      ...(typeof address === "string" && { address: parseAddress(address) }),
      ...(isRectangle(bounds) && { bounds }),
      maximized: maximized === true,
    };
  } catch {
    return {};
  }
}

function isRectangle(value: unknown): value is Rectangle {
  const { x, y, width, height } = (value ?? {}) as Record<string, unknown>;
  return [x, y, width, height].every(Number.isInteger);
}
