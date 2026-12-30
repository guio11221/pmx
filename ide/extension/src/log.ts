import * as vscode from "vscode";

/** As etapas da conexão, para saber onde ela parou. Nunca leva o código do link, a senha nem o acesso. */
export const log = vscode.window.createOutputChannel("PMX: conexão", { log: true });
