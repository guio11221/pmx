import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { cleanInstallers, downloadInstaller, isNewer, readRelease, type Release, updateMode } from "./updates.ts";

/** Logo ao abrir, para alcançar também quem fecha a IDE em seguida, mas sem disputar com a abertura da janela. */
const FIRST_MS = 5_000;
const EVERY_MS = 60 * 60_000;
/** Quem respondeu "Depois" só é lembrado no dia seguinte. */
const REMIND_MS = 24 * 60 * 60_000;
const ASKED = "update-asked";
const WAIT_MS = 15_000;

/** Procura uma versão nova, baixa em segundo plano e pergunta quando trocar. Segue a opção "update.mode" do VS Code. */
export class Updater implements vscode.Disposable {
  private readonly context: vscode.ExtensionContext;
  private readonly feed: string;
  private readonly current: string;
  private readonly folder: string;
  private readonly timers: Array<ReturnType<typeof setTimeout>> = [];
  private running: Promise<boolean> | undefined;
  /** A pessoa pediu a busca que está em andamento. */
  private isAsked = false;
  private tellAsked: ((message: string) => void) | undefined;

  constructor(context: vscode.ExtensionContext, feed: string) {
    this.context = context;
    this.feed = feed;
    this.current = (context.extension.packageJSON as { version: string }).version;
    this.folder = path.join(context.globalStorageUri.fsPath, "updates");
  }

  start(): void {
    try {
      cleanInstallers(this.folder, this.current);
    } catch {
      // Outra janela pode estar usando a pasta. Fica para a próxima vez.
    }
    const quiet = () => void this.check().catch(() => {}); // Sem rede, tenta na próxima.
    if (["default", "start"].includes(mode())) this.timers.push(setTimeout(quiet, FIRST_MS));
    this.timers.push(setInterval(() => mode() === "default" && quiet(), EVERY_MS));
  }

  /** A pessoa pediu, então ela fica sabendo de tudo. */
  async checkNow(): Promise<void> {
    try {
      const found = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Versão nova da PMX IDE" }, (progress) => {
        this.tellAsked = (message) => progress.report({ message });
        this.tellAsked("procurando");
        return this.check(true);
      });
      if (!found) void vscode.window.showInformationMessage(`A PMX IDE ${this.current} é a mais nova.`);
    } catch (e) {
      void vscode.window.showErrorMessage(`Não foi possível procurar uma versão nova. ${(e as Error).message}`);
    } finally {
      this.tellAsked = undefined;
    }
  }

  dispose(): void {
    this.timers.forEach(clearTimeout);
  }

  /** Devolve se há uma versão nova. Quem pede durante uma busca acompanha a que já está em andamento. */
  private check(asked = false): Promise<boolean> {
    this.isAsked ||= asked;
    return (this.running ??= this.search().finally(() => {
      this.running = undefined;
      this.isAsked = false;
    }));
  }

  private async search(): Promise<boolean> {
    const response = await fetch(this.feed, { signal: AbortSignal.timeout(WAIT_MS) });
    if (!response.ok) throw new Error(`O endereço das versões respondeu com o erro ${response.status}.`);
    const release = readRelease(await response.json(), `${process.platform}-${process.arch}`);
    if (!release || !isNewer(release.version, this.current)) return false;
    const last = this.context.globalState.get<{ version: string; at: number }>(ASKED);
    if (!this.isAsked && last?.version === release.version && Date.now() - last.at < REMIND_MS) return true;
    const installer = await this.download(release);
    await this.context.globalState.update(ASKED, { version: release.version, at: Date.now() });
    // Sem esperar a resposta: um aviso esquecido na tela não pode parar as próximas buscas.
    void this.offer(release.version, installer);
    return true;
  }

  /** Mostra o andamento na barra de baixo e, para quem pediu a busca, também no aviso dela. */
  private async download(release: Release): Promise<string> {
    return vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: `PMX IDE ${release.version}` }, (progress) =>
      downloadInstaller(release, this.folder, (percent) => {
        progress.report({ message: `baixando, ${percent}%` });
        this.tellAsked?.(`baixando a ${release.version}, ${percent}%`);
      }),
    );
  }

  private async offer(version: string, installer: string): Promise<void> {
    if (process.platform !== "win32" && !fs.existsSync("/usr/bin/pkexec")) {
      void vscode.window.showInformationMessage(`A PMX IDE ${version} foi baixada. Para instalar, rode em um terminal deste computador: sudo apt install "${installer}"`);
      return;
    }
    const answer = await vscode.window.showInformationMessage(`A PMX IDE ${version} está pronta para instalar.`, "Reiniciar e atualizar", "Depois");
    if (answer !== "Reiniciar e atualizar") return;
    // O processo que cuida das extensões é filho do principal, que é quem precisa fechar.
    spawn(process.execPath, [path.join(this.context.extensionPath, "update.ts"), String(process.ppid), installer], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    }).unref();
    await vscode.commands.executeCommand("workbench.action.quit");
  }
}

function mode(): string {
  const config = vscode.workspace.getConfiguration("update");
  return updateMode(config.get<string>("mode"), config.inspect<string>("mode"));
}
