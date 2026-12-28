import fs from "node:fs";
import { JsonFile } from "./JsonFile.ts";
import { paths } from "./paths.ts";

/** A qual painel esta máquina está conectada. */
export interface Link {
  url: string;
  token: string;
}

export const linkStore = {
  load(): Link | undefined {
    const link = new JsonFile(paths.link).read() as Partial<Link> | undefined;
    return link?.url && link.token ? { url: link.url, token: link.token } : undefined;
  },
  save(link: Link): void {
    new JsonFile(paths.link).write(link);
  },
  remove(): void {
    fs.rmSync(paths.link, { force: true });
  },
};
