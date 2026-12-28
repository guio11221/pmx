import type { AppStatus } from "../shared/protocol.ts";
import { JsonFile } from "../storage/JsonFile.ts";
import type { TrackedProcess } from "../system/ProcessTree.ts";

/** O que precisamos lembrar de um app para retomá-lo se o daemon cair. */
export interface SavedApp {
  status: AppStatus;
  startedAt?: number;
  restarts: number;
  error?: string;
  processes: TrackedProcess[];
}

export interface SavedState {
  savedAt: number;
  apps: Record<string, SavedApp>;
}

/** Guarda em disco o que está rodando. */
export class StateStore {
  private readonly file: JsonFile;
  private lastSaved = "";

  constructor(statePath: string) {
    this.file = new JsonFile(statePath);
  }

  load(): SavedState {
    return (this.file.read() as SavedState | undefined) ?? { savedAt: 0, apps: {} };
  }

  /** Chamado a cada leitura dos processos; só toca no disco se algo mudou. */
  save(apps: Record<string, SavedApp>): void {
    const text = JSON.stringify(apps);
    if (text === this.lastSaved) return;
    this.file.write({ savedAt: Date.now(), apps } satisfies SavedState);
    this.lastSaved = text;
  }
}
