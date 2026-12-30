import path from "node:path";
import { BrowserWindow, dialog, Menu, nativeTheme, screen, shell, type Rectangle } from "electron";
import { explain } from "./findPanel.ts";
import { placeOf } from "./links.ts";
import type { Settings } from "./Settings.ts";

export const ICON = path.join(import.meta.dirname, "..", "icon.png");
const ABORTED = -3;

interface Events {
  /** O painel não abriu, ou parou de responder ao recarregar. */
  onFail: (reason: string) => void;
  /** A pessoa preferiu não perder o que falta salvar. */
  onStay: () => void;
}

export interface Panel {
  window: BrowserWindow;
  reload: () => void;
}

/** As cores de --page no painel, para a janela não piscar em branco. */
export const pageColor = (): string => (nativeTheme.shouldUseDarkColors ? "#141c25" : "#ffffff");

/**
 * A janela com o painel. A página vem de um servidor, então ela não recebe nada além do que um
 * navegador daria: sem preload, sem Node e sem sair do próprio endereço.
 */
export function openPanel(address: string, settings: Settings, { onFail, onStay }: Events): Panel {
  const window = new BrowserWindow({
    width: 1360,
    height: 860,
    ...(isVisible(settings.bounds) && settings.bounds),
    minWidth: 480,
    minHeight: 400,
    show: false,
    title: "PMX",
    icon: ICON,
    autoHideMenuBar: true,
    backgroundColor: pageColor(),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  const page = window.webContents;

  window.once("ready-to-show", () => {
    if (settings.maximized) window.maximize();
    window.show();
  });
  /** Fechar e recarregar partem daqui, e não da página. */
  let leaving = false;
  /** A página quis sair com algo por salvar, e ainda não se sabe para onde. */
  let unsaved = false;
  window.on("close", () => {
    leaving = true;
    settings.save({ bounds: window.getNormalBounds(), maximized: window.isMaximized() });
  });
  const confirmLoss = () => dialog.showMessageBoxSync(window, {
    type: "warning",
    title: "PMX",
    message: "Sair sem salvar?",
    detail: "Há mudanças em arquivos que ainda não foram salvas. Se você sair, elas serão perdidas.",
    buttons: ["Sair sem salvar", "Continuar aqui"],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  }) === 0;

  // Quem trata a falha destrói a janela, e isso não pode acontecer no meio de um evento dela.
  const fail = (reason: string) => void setImmediate(() => !window.isDestroyed() && onFail(reason));
  const leave = (event: { preventDefault: () => void }, url: string) => {
    const asks = unsaved;
    unsaved = false;
    if (placeOf(url, address) === "inside") {
      if (asks && !confirmLoss()) event.preventDefault();
      return;
    }
    event.preventDefault();
    openOutside(window, url, address);
  };
  page.on("will-navigate", (event) => leave(event, event.url));
  page.on("will-redirect", (event) => {
    if (!event.isMainFrame) return;
    if (window.isVisible() || placeOf(event.url, address) === "inside") return leave(event, event.url);
    // Ainda abrindo: o painel mudou de lugar, e a janela ficaria vazia.
    event.preventDefault();
    fail(`${address} agora leva a ${new URL(event.url).origin}. Se é o seu painel, conecte por esse endereço.`);
  });
  page.setWindowOpenHandler(({ url }) => {
    openOutside(window, url, address);
    return { action: "deny" };
  });

  page.on("did-fail-load", (_event, code, description, _url, isMainFrame) => {
    if (isMainFrame && code !== ABORTED) fail(explain(address, description));
  });
  // Sem isto, a janela se recusaria a fechar com um arquivo por salvar, e sem dizer por quê.
  page.on("will-prevent-unload", (event) => {
    // Para o Chromium, abrir um arquivo no VS Code também é sair da página. O will-navigate, logo depois, diz para onde é.
    if (!leaving) {
      unsaved = true;
      return event.preventDefault();
    }
    leaving = false;
    if (confirmLoss()) event.preventDefault();
    else onStay();
  });
  page.on("context-menu", (_event, { isEditable, selectionText, editFlags }) => {
    if (!isEditable && !selectionText) return;
    Menu.buildFromTemplate([
      ...(isEditable ? [{ role: "cut" as const, label: "Recortar", enabled: editFlags.canCut }] : []),
      { role: "copy", label: "Copiar", enabled: editFlags.canCopy },
      ...(isEditable ? [{ role: "paste" as const, label: "Colar", enabled: editFlags.canPaste }] : []),
    ]).popup({ window });
  });

  // Uma falha já chega por did-fail-load.
  window.loadURL(address).catch(() => {});
  const reload = () => {
    leaving = true;
    page.reload();
  };
  page.on("did-finish-load", () => (leaving = false));
  return { window, reload };
}

/** Uma aba nova do próprio painel também vai para o navegador. */
function openOutside(window: BrowserWindow, url: string, address: string): void {
  if (placeOf(url, address) === "blocked") return;
  shell.openExternal(url).catch(() => {
    if (window.isDestroyed()) return;
    void dialog.showMessageBox(window, { type: "info", title: "PMX", message: "Nenhum programa abriu este link.", detail: url.slice(0, 300) });
  });
}

/** O monitor em que a janela estava pode não estar mais ligado. */
function isVisible(bounds: Rectangle | undefined): bounds is Rectangle {
  return bounds !== undefined && screen.getAllDisplays().some(({ workArea: area }) =>
    bounds.x < area.x + area.width - 80 && bounds.x + bounds.width > area.x + 80 && bounds.y >= area.y - 10 && bounds.y < area.y + area.height - 80);
}
