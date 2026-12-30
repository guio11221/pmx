import { randomBytes } from "node:crypto";
import * as vscode from "vscode";

export const mediaOf = (extension: vscode.Uri): vscode.Uri => vscode.Uri.joinPath(extension, "media");
/** O ícone da aba. A versão branca some em um tema claro. */
export const iconOf = (media: vscode.Uri) => ({ dark: vscode.Uri.joinPath(media, "pmx.svg"), light: vscode.Uri.joinPath(media, "pmx-light.svg") });
export const webviewOptions = (media: vscode.Uri): vscode.WebviewOptions => ({ enableScripts: true, localResourceRoots: [media] });

/** A página vazia. A extensão manda o conteúdo depois, em partes. `state` é o que volta quando a janela reabre. */
export function webviewHtml(webview: vscode.Webview, media: vscode.Uri, state: object): string {
  const nonce = randomBytes(16).toString("base64");
  const file = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(media, name)).toString();
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}'">
<link rel="stylesheet" href="${file("page.css")}">
</head>
<body>
<main></main>
<script nonce="${nonce}">const state = ${JSON.stringify(state).replaceAll("<", "\\u003c")};</script>
<script nonce="${nonce}" src="${file("page.js")}"></script>
</body>
</html>`;
}
