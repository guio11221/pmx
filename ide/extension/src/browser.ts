import * as vscode from "vscode";

/**
 * Abre um endereço no navegador deste computador, sem mudá-lo. O openExternal do VS Code não serve para o painel:
 * em uma janela de servidor, ele procura um "localhost" no servidor, e refaz o que vem depois do "?".
 */
export async function openInBrowser(url: string): Promise<void> {
  await vscode.commands.executeCommand("vscode.open", url);
}
