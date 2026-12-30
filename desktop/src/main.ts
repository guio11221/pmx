import path from "node:path";
import tls from "node:tls";
import { app, dialog, ipcMain, Menu, protocol, session, shell, type WebContents } from "electron";
import type { FileRequest } from "../../src/shared/link.ts";
import type { IdeRecent } from "../../web/shared/ide.ts";
import { IdeWindow } from "./IdeWindow.ts";
import { isPage, isUnsafe, linkIn, PAGE, parseLink, SCHEME } from "./links.ts";
import { buildMenu } from "./menu.ts";
import { servePage } from "./pageFiles.ts";
import { PanelConnection } from "./PanelConnection.ts";
import { isSame, Settings } from "./Settings.ts";

/** O que a página pode pedir ao computador: copiar um texto e ocupar a tela toda. */
const PERMISSIONS = ["clipboard-sanitized-write", "fullscreen"];
/** Quanto esperar o painel encerrar os acessos ao sair. */
const GOODBYE_MS = 2000;
const AGENT = `PMX IDE/${app.getVersion()} (${process.platform === "win32" ? "Windows" : "Linux"})`;

protocol.registerSchemesAsPrivileged([{ scheme: new URL(PAGE).protocol.slice(0, -1), privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

// O sistema abre um processo novo a cada link. Ele entrega o link ao que já está aberto e sai.
if (app.requestSingleInstanceLock()) void app.whenReady().then(start);
else app.quit();

function start(): void {
  app.setAppUserModelId("dev.pmx.ide");
  registerScheme();
  // Um painel da empresa pode usar um certificado que só este computador conhece.
  tls.setDefaultCACertificates([...tls.getCACertificates("default"), ...tls.getCACertificates("system")]);
  const settings = new Settings(app.getPath("userData"));
  const windows = new Set<IdeWindow>();
  const closing = new Set<Promise<void>>();

  const show = (connection?: PanelConnection, problem?: string): IdeWindow => {
    const opened = new IdeWindow(settings, connection, problem);
    windows.add(opened);
    opened.window.on("closed", () => {
      windows.delete(opened);
      // Já foi pedido pela janela. Aqui só se espera, para o programa não sair antes.
      if (opened.connection) track(opened.connection.close());
    });
    return opened;
  };
  const track = (work: Promise<void>) => {
    closing.add(work);
    void work.finally(() => closing.delete(work));
  };
  const startWindow = () => [...windows].find(({ connection }) => !connection);
  const showStart = (problem?: string) => {
    const known = startWindow();
    if (!known) return void show(undefined, problem);
    if (problem) known.tell(problem);
    known.focus();
  };

  const openLink = async (text: string) => {
    const link = parseLink(text);
    if (!link) return showStart("Este link não é de um painel do PMX.");
    if (!settings.trusts(link.panel)) {
      if (!(await askTrust(link.panel))) return showStart();
      settings.trust(link.panel);
    }
    let connection: PanelConnection;
    try {
      connection = await PanelConnection.open(link.panel, link.code, AGENT);
    } catch (e) {
      return showStart((e as Error).message);
    }
    const place = { panel: link.panel, machineId: connection.machine.id, folder: connection.folder };
    const known = [...windows].find(({ connection: c }) => c && isSame({ panel: c.panel, machineId: c.machine.id, folder: c.folder }, place));
    if (known) {
      known.adopt(connection);
      return known.focus();
    }
    const before = startWindow();
    // Depois da janela nova: sem nenhuma, o programa sairia.
    show(connection).window.once("show", () => before?.window.close());
  };

  protocol.handle(new URL(PAGE).protocol.slice(0, -1), ({ url }) => servePage(url));
  const allows = (permission: string, from: string | undefined) => PERMISSIONS.includes(permission) && from !== undefined && isPage(from);
  session.defaultSession.setPermissionRequestHandler((_page, permission, answer, { requestingUrl }) => answer(allows(permission, requestingUrl)));
  session.defaultSession.setPermissionCheckHandler((_page, permission, origin) => allows(permission, origin));

  const from = (sender: WebContents) => [...windows].find(({ window }) => !window.isDestroyed() && window.webContents === sender);
  ipcMain.handle("state", ({ sender }) => from(sender)?.state);
  // O painel confere o pedido inteiro e o que a pessoa pode.
  ipcMain.handle("files", ({ sender }, request: FileRequest) => from(sender)?.connection?.files(request) ?? { errors: ["Nenhum projeto aberto."] });
  ipcMain.handle("unlock", async ({ sender }, fields: { password: string; code?: string }) => {
    try {
      await from(sender)?.connection?.unlock(fields);
      return undefined;
    } catch (e) {
      return (e as Error).message;
    }
  });
  ipcMain.on("open-in-panel", (_event, asked: IdeRecent) => {
    // Só o que está na lista: a página não escolhe um endereço qualquer.
    const place = settings.recent.find((known) => isSame(known, asked));
    if (place) void shell.openExternal(`${place.panel}/files/${encodeURIComponent(place.machineId)}?${new URLSearchParams({ folder: place.folder })}`);
  });

  Menu.setApplicationMenu(buildMenu({ reload: () => [...windows].find(({ window }) => window.isFocused())?.reload(), quit: () => app.quit() }));
  app.on("second-instance", (_event, args) => {
    const link = linkIn(args);
    if (link) return void openLink(link);
    const [any] = windows;
    if (any) any.focus();
    else showStart();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("will-quit", (event) => {
    if (!closing.size) return;
    event.preventDefault();
    const late = new Promise((resolve) => setTimeout(resolve, GOODBYE_MS));
    void Promise.race([Promise.all(closing), late]).then(() => app.exit());
  });

  const link = linkIn(process.argv);
  if (link) void openLink(link);
  else showStart();
}

/** Diz ao sistema que os links pmx:// são desta IDE. Rodando pelo código, o programa é o Electron, e a pasta vai junto. */
function registerScheme(): void {
  if (app.isPackaged) app.setAsDefaultProtocolClient(SCHEME);
  else app.setAsDefaultProtocolClient(SCHEME, process.execPath, [path.join(import.meta.dirname, "..")]);
}

/** Qualquer site pode chamar a IDE. Só a pessoa sabe se o painel é o dela. */
async function askTrust(panel: string): Promise<boolean> {
  const { response } = await dialog.showMessageBox({
    type: "question",
    title: "PMX IDE",
    message: `Conectar a ${panel}?`,
    detail: `Um link pediu para abrir um projeto deste painel. Aceite só se você acabou de clicar em Abrir na IDE nele.${isUnsafe(panel) ? "\n\nEste painel está sem https: o que você editar passa aberto pela rede." : ""}`,
    buttons: ["Conectar", "Cancelar"],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  return response === 0;
}
