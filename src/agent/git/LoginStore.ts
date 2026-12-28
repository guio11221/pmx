import fs from "node:fs";
import { JsonFile } from "../../storage/JsonFile.ts";
import { paths } from "../../storage/paths.ts";
import type { Remote } from "./remote.ts";

export interface Login {
  user: string;
  token: string;
}

/** Os tokens dos repositórios. Só vão para o arquivo, que só o dono lê, se a pessoa pedir. */
export class LoginStore {
  private readonly file = new JsonFile(paths.git);
  private readonly memory = new Map<string, Login>();

  /** O deste repositório ou, sem um, o de outro no mesmo site: um token costuma valer para vários. */
  find({ url, origin }: Remote): Login | undefined {
    if (!origin) return undefined;
    const all = { ...this.saved(), ...Object.fromEntries(this.memory) };
    return all[url] ?? Object.entries(all).find(([other]) => other.startsWith(`${origin}/`))?.[1];
  }

  isSaved({ url }: Remote): boolean {
    return url in this.saved();
  }

  set({ url }: Remote, login: Login, save: boolean): void {
    this.memory.set(url, login);
    if (save) this.file.write({ ...this.saved(), [url]: login });
  }

  forget({ url }: Remote): void {
    this.memory.delete(url);
    const { [url]: removed, ...rest } = this.saved();
    if (!removed) return;
    if (Object.keys(rest).length) this.file.write(rest);
    else fs.rmSync(paths.git, { force: true });
  }

  private saved(): Record<string, Login> {
    try {
      return (this.file.read() as Record<string, Login> | undefined) ?? {};
    } catch {
      return {}; // Um arquivo estragado não pode parar o resto: a pessoa entra de novo.
    }
  }
}
