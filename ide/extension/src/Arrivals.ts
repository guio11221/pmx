import * as vscode from "vscode";
import type { IdePlace } from "../../../web/shared/ide.ts";
import { showPlace } from "./CodeLinks.ts";
import type { Server } from "./Server.ts";

/** Na primeira vez, o servidor ainda baixa a parte dele. Depois disso, a pessoa já não espera pelo arquivo. */
const WAIT_MS = 10 * 60_000;

/** Quem recebe o link é uma janela, e quem abre o arquivo é a do projeto. O cofre é o que avisa uma da outra. */
const slotOf = (authority: string, path: string): string => `place ${authority}${path.toLowerCase()}`;

export async function leavePlace(secrets: vscode.SecretStorage, { authority, path }: vscode.Uri, place: IdePlace): Promise<void> {
  await secrets.store(slotOf(authority, path), JSON.stringify({ place, until: Date.now() + WAIT_MS }));
}

/** Abre na janela do projeto o arquivo que veio com o link. */
export function openArrivals(secrets: vscode.SecretStorage, server: Server): vscode.Disposable[] {
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
  if (!folder) return [];
  const slot = slotOf(server.authority, folder.path);
  let isReady = false;
  const open = async () => {
    const left = await secrets.get(slot);
    if (!left) return;
    await secrets.delete(slot);
    const { place, until } = JSON.parse(left) as { place: IdePlace; until: number };
    if (until > Date.now()) await showPlace(server.authority, place, server.cwdOf(place.key));
  };
  return [
    secrets.onDidChange(({ key }) => key === slot && isReady && void open()),
    server.onDidChange(() => {
      // Só com notícias do servidor se sabe em que pasta o app roda.
      if (isReady || !server.machine) return;
      isReady = true;
      void open();
    }),
  ];
}
