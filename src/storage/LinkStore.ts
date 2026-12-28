import fs from "node:fs";
import { JsonFile } from "./JsonFile.ts";
import { paths } from "./paths.ts";

/** A qual painel esta máquina está conectada. */
export interface Link {
  url: string;
  token: string;
  /** Quem usa o painel pode abrir um terminal aqui. Só se liga nesta máquina. */
  terminal?: boolean;
}

export const linkStore = {
  load(): Link | undefined {
    const link = new JsonFile(paths.link).read() as Partial<Link> | undefined;
    return link?.url && link.token ? { url: link.url, token: link.token, terminal: link.terminal === true } : undefined;
  },
  save(link: Link): void {
    new JsonFile(paths.link).write(link);
  },
  remove(): void {
    fs.rmSync(paths.link, { force: true });
  },
};
