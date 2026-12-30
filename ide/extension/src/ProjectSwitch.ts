import * as vscode from "vscode";
import type { Accesses } from "./Accesses.ts";
import { toUriPath } from "./link.ts";
import { projectChoices, type ProjectChoice } from "./projects.ts";
import type { Server } from "./Server.ts";

type Item = vscode.QuickPickItem & { choice?: ProjectChoice };
const NEW_WINDOW: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon("empty-window"), tooltip: "Abrir em outra janela" };

/** Troca o projeto da janela por outro do mesmo painel, sem voltar ao navegador. */
export async function switchProject(server: Server, accesses: Accesses): Promise<void> {
  const access = await accesses.get(server.authority);
  if (!access || !server.machine) return void vscode.window.showErrorMessage(server.problem ?? "Ainda não há notícias do painel.");
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri.path;
  const choices = projectChoices(server.live.machines, { machineId: access.saved.machineId, ...(folder && { folder }) });
  if (!choices.length) return void vscode.window.showInformationMessage("Não há outro projeto que dê para abrir neste painel. O servidor precisa estar conectado e com pmx link --terminal.");
  const chosen = await pick(choices);
  if (!chosen) return;
  const { choice, isNew } = chosen;
  const authority = choice.machine.id === access.saved.machineId ? server.authority : await accesses.share(access, choice.machine);
  const uri = vscode.Uri.from({ scheme: "vscode-remote", authority, path: toUriPath(choice.folder) });
  await vscode.commands.executeCommand("vscode.openFolder", uri, isNew ? { forceNewWindow: true } : { forceReuseWindow: true });
}

function pick(choices: ProjectChoice[]): Promise<{ choice: ProjectChoice; isNew: boolean } | undefined> {
  const list = vscode.window.createQuickPick<Item>();
  list.title = "Trocar de projeto";
  list.placeholder = "Escolha o projeto que vai ocupar esta janela";
  list.matchOnDetail = true;
  list.items = [...Map.groupBy(choices, ({ machine }) => machine.id).values()].flatMap((own): Item[] => [
    { label: own[0]!.machine.name, kind: vscode.QuickPickItemKind.Separator },
    ...own.map((choice): Item => ({ choice, label: choice.name, description: choice.total ? `${choice.running} de ${choice.total} rodando` : "sem apps", detail: choice.folder, iconPath: new vscode.ThemeIcon("folder"), buttons: [NEW_WINDOW] })),
  ]);
  return new Promise((resolve) => {
    const end = (item: Item | undefined, isNew: boolean) => {
      resolve(item?.choice && { choice: item.choice, isNew });
      list.dispose();
    };
    list.onDidAccept(() => end(list.selectedItems[0], false));
    list.onDidTriggerItemButton(({ item }) => end(item, true));
    list.onDidHide(() => end(undefined, false));
    list.show();
  });
}
