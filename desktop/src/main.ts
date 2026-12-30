import { app, Menu, session } from "electron";
import { parseAddress } from "./address.ts";
import { ConnectWindow } from "./ConnectWindow.ts";
import { ask } from "./ask.ts";
import { findPanel } from "./findPanel.ts";
import { buildMenu } from "./menu.ts";
import { openPanel, type Panel } from "./PanelWindow.ts";
import { Settings } from "./Settings.ts";

/** O que o painel pode pedir ao computador: copiar um texto e ocupar a tela toda. */
const PERMISSIONS = ["clipboard-sanitized-write", "fullscreen"];

// Duas cópias abertas disputariam o mesmo login. A segunda só chama a primeira.
if (app.requestSingleInstanceLock()) void app.whenReady().then(start);
else app.quit();

function start(): void {
  app.setAppUserModelId("dev.pmx.desktop");
  const settings = new Settings(app.getPath("userData"));
  let panel: (Panel & { address: string }) | undefined;
  /** O painel que abre quando o atual fechar. */
  let next: string | undefined;

  const open = (address: string) => {
    settings.save({ address });
    const opened = openPanel(address, settings, {
      onFail: (error) => {
        // Antes de fechar a outra: sem nenhuma janela, o aplicativo sairia.
        connect.show({ address, error });
        opened.window.destroy();
      },
      onStay: () => (next = undefined),
    });
    panel = { ...opened, address };
    opened.window.once("show", () => connect.close());
    opened.window.on("closed", () => {
      panel = undefined;
      const following = next;
      next = undefined;
      if (following) open(following);
    });
  };

  const connect = new ConnectWindow(async (typed) => {
    const address = parseAddress(typed);
    if (!address) return "Este endereço não é válido. Use algo como pmx.exemplo.com ou localhost:7690.";
    let found: string;
    try {
      found = await findPanel(address, ask);
    } catch (e) {
      return (e as Error).message;
    }
    if (!panel) open(found);
    else if (panel.address === found) connect.close();
    else {
      next = found;
      panel.window.close();
    }
  });

  const allows = (permission: string, from: string | undefined) =>
    PERMISSIONS.includes(permission) && from !== undefined && URL.canParse(from) && new URL(from).origin === panel?.address;
  session.defaultSession.setPermissionRequestHandler((_page, permission, answer, { requestingUrl }) => answer(allows(permission, requestingUrl)));
  session.defaultSession.setPermissionCheckHandler((_page, permission, origin) => allows(permission, origin));

  Menu.setApplicationMenu(buildMenu({
    switchPanel: () => connect.show({ address: panel?.address }),
    reload: () => panel?.reload(),
    quit: () => app.quit(),
  }));
  app.on("second-instance", () => {
    if (panel?.window.isMinimized()) panel.window.restore();
    if (!connect.focus()) panel?.window.focus();
  });
  app.on("window-all-closed", () => app.quit());

  if (settings.address) open(settings.address);
  else connect.show({});
}
