import type { LinkCommit, SyncOptions } from "../../shared/link.ts";
import { JsonFile } from "../../storage/JsonFile.ts";
import { paths } from "../../storage/paths.ts";

/** A última atualização de uma pasta. */
export interface Release {
  /** Os commits inteiros, para o Git. Os outros são para mostrar. */
  fromHash: string;
  toHash: string;
  from: LinkCommit;
  to: LinkCommit;
  /** Na troca de ramo, o de antes. */
  fromBranch?: string;
  /** Quando os apps passaram a rodar a versão nova. */
  at: number;
  /** Voltou para a versão de antes. */
  undoneAt?: number;
  /** Todas as etapas deram certo, na ida ou na volta. */
  done: boolean;
  /** O que rodou na ida, para a volta fazer o mesmo. */
  options: Pick<SyncOptions, "install" | "build" | "restart">;
}

/** A versão de antes de cada pasta. Fica em um arquivo: o agente pode reiniciar no meio. */
export class ReleaseStore {
  private readonly file = new JsonFile(paths.releases);

  get(root: string): Release | undefined {
    return this.all()[root];
  }

  set(root: string, release: Release | undefined): void {
    const { [root]: old, ...others } = this.all();
    if (!old && !release) return;
    this.file.write(release ? { ...others, [root]: release } : others);
  }

  private all(): Record<string, Release> {
    try {
      return (this.file.read() as Record<string, Release> | undefined) ?? {};
    } catch {
      return {}; // Sem ele, só não dá para voltar a última atualização.
    }
  }
}
