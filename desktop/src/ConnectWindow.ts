import path from "node:path";
import { BrowserWindow, ipcMain, type WebContents } from "electron";
import { ICON, pageColor } from "./PanelWindow.ts";

const FOLDER = path.join(import.meta.dirname, "..", "connect");

export interface ConnectState {
  address?: string;
  error?: string;
}

/** A janela que pergunta o endereço do painel. É a única com uma ponte para o aplicativo, e só abre a página que vem com ele. */
export class ConnectWindow {
  private window: BrowserWindow | undefined;
  private state: ConnectState = {};

  /** `connect`: recebe o que foi digitado e devolve o que deu errado, se deu. */
  constructor(connect: (typed: string) => Promise<string | undefined>) {
    ipcMain.handle("state", ({ sender }) => (this.owns(sender) ? this.state : undefined));
    ipcMain.handle("connect", ({ sender }, typed: unknown) => (this.owns(sender) && typeof typed === "string" ? connect(typed) : undefined));
  }

  show(state: ConnectState): void {
    this.state = state;
    if (this.window) {
      this.window.webContents.reload();
      this.window.focus();
      return;
    }
    const window = new BrowserWindow({
      width: 460,
      height: 400,
      useContentSize: true,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      show: false,
      title: "PMX",
      icon: ICON,
      backgroundColor: pageColor(),
      webPreferences: { preload: path.join(FOLDER, "preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
    });
    this.window = window;
    window.removeMenu();
    window.once("ready-to-show", () => window.show());
    window.on("closed", () => (this.window = undefined));
    window.webContents.on("will-navigate", (event) => event.preventDefault());
    window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    void window.loadFile(path.join(FOLDER, "index.html"));
  }

  close(): void {
    this.window?.destroy();
  }

  /** Devolve se havia uma janela para trazer à frente. */
  focus(): boolean {
    this.window?.focus();
    return this.window !== undefined;
  }

  private owns(sender: WebContents): boolean {
    return sender === this.window?.webContents;
  }
}
