import path from "node:path";
import { BrowserWindow, dialog, Menu, nativeTheme, screen, shell, type Rectangle } from "electron";
import type { IdeState } from "../../web/shared/ide.ts";
import { isPage, opensOutside, PAGE } from "./links.ts";
import type { PanelConnection } from "./PanelConnection.ts";
import type { Settings } from "./Settings.ts";

const ICON = path.join(import.meta.dirname, "..", "icon.png");

/** Uma janela: um projeto de um servidor ou, sem conexão, a tela que diz como abrir um. */
export class IdeWindow {
  readonly window: BrowserWindow;
  connection: PanelConnection | undefined;
  private readonly settings: Settings;
  private problem: string | undefined;
  /** Fechar e recarregar partem daqui, e não da página. */
  private leaving = false;
  /** A página quis sair com algo por salvar, e ainda não se sabe para onde. */
  private unsaved = false;

  constructor(settings: Settings, connection?: PanelConnection, problem?: string) {
    this.settings = settings;
    this.problem = problem;
    const isProject = connection !== undefined;
    this.window = new BrowserWindow({
      ...(isProject ? { width: 1360, height: 860, ...(isVisible(settings.bounds) && settings.bounds) } : { width: 640, height: 560 }),
      minWidth: 480,
      minHeight: 400,
      show: false,
      title: "PMX IDE",
      icon: ICON,
      autoHideMenuBar: true,
      // As cores de --page no painel, para a janela não piscar em branco.
      backgroundColor: nativeTheme.shouldUseDarkColors ? "#141c25" : "#ffffff",
      webPreferences: { preload: path.join(import.meta.dirname, "preload.cjs"), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
    });
    this.window.once("ready-to-show", () => {
      if (isProject && settings.maximized) this.window.maximize();
      this.window.show();
    });
    this.window.on("close", () => {
      this.leaving = true;
      if (isProject) settings.saveWindow(this.window.getNormalBounds(), this.window.isMaximized());
    });
    this.window.on("closed", () => void this.connection?.close());
    this.guard();
    if (connection) this.adopt(connection);
    void this.window.loadURL(`${PAGE}/`);
  }

  get state(): IdeState {
    if (!this.connection) return { kind: "start", recent: this.settings.recent, problem: this.problem };
    const { panel, user, machine, folder, status } = this.connection;
    return { kind: "project", panel, user, machine, folder, connection: status };
  }

  /** Passa a usar esta conexão. Com o projeto já aberto, o que falta salvar continua na tela. */
  adopt(connection: PanelConnection): void {
    void this.connection?.close();
    this.connection = connection;
    connection.onChange = () => this.send();
    const { panel, machine, folder } = connection;
    this.settings.remember({ panel, machineId: machine.id, machineName: machine.name, folder });
    this.send();
  }

  /** Só na tela de início. */
  tell(problem: string): void {
    this.problem = problem;
    this.send();
  }

  reload(): void {
    this.leaving = true;
    this.window.webContents.reload();
  }

  focus(): void {
    if (this.window.isMinimized()) this.window.restore();
    this.window.focus();
  }

  private send(): void {
    if (!this.window.isDestroyed()) this.window.webContents.send("state", this.state);
  }

  /** A janela mostra arquivos que podem ter vindo de qualquer lugar: ela não sai da própria página nem abre outra. */
  private guard(): void {
    const page = this.window.webContents;
    const openOutside = (url: string) => {
      if (opensOutside(url)) shell.openExternal(url).catch((e) => console.error("O link não abriu:", e));
    };
    page.setWindowOpenHandler(({ url }) => {
      openOutside(url);
      return { action: "deny" };
    });
    page.on("will-navigate", (event) => {
      const asks = this.unsaved;
      this.unsaved = false;
      if (isPage(event.url) && (!asks || this.confirmLoss())) return;
      event.preventDefault();
      if (!isPage(event.url)) openOutside(event.url);
    });
    // Sem isto, a janela se recusaria a fechar com um arquivo por salvar, e sem dizer por quê.
    page.on("will-prevent-unload", (event) => {
      // Para o Chromium, abrir um link de fora também é sair da página. O will-navigate, logo depois, diz para onde é.
      if (!this.leaving) {
        this.unsaved = true;
        return event.preventDefault();
      }
      this.leaving = false;
      if (this.confirmLoss()) event.preventDefault();
    });
    page.on("did-finish-load", () => (this.leaving = false));
    page.on("context-menu", (_event, { isEditable, selectionText, editFlags }) => {
      if (!isEditable && !selectionText) return;
      Menu.buildFromTemplate([
        ...(isEditable ? [{ role: "cut" as const, label: "Recortar", enabled: editFlags.canCut }] : []),
        { role: "copy", label: "Copiar", enabled: editFlags.canCopy },
        ...(isEditable ? [{ role: "paste" as const, label: "Colar", enabled: editFlags.canPaste }] : []),
      ]).popup({ window: this.window });
    });
  }

  private confirmLoss(): boolean {
    return dialog.showMessageBoxSync(this.window, {
      type: "warning",
      title: "PMX IDE",
      message: "Sair sem salvar?",
      detail: "Há mudanças em arquivos que ainda não foram salvas. Se você sair, elas serão perdidas.",
      buttons: ["Sair sem salvar", "Continuar aqui"],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    }) === 0;
  }
}

/** O monitor em que a janela estava pode não estar mais ligado. */
function isVisible(bounds: Rectangle | undefined): bounds is Rectangle {
  return bounds !== undefined && screen.getAllDisplays().some(({ workArea: area }) =>
    bounds.x < area.x + area.width - 80 && bounds.x + bounds.width > area.x + 80 && bounds.y >= area.y - 10 && bounds.y < area.y + area.height - 80);
}
