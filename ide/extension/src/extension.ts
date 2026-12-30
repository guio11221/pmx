import * as vscode from "vscode";
import { authorityOf, isUnsafe, parseLink, toUriPath } from "./link.ts";
import { log } from "./log.ts";
import { openWorkbench } from "./workbench.ts";
import { PanelAccess, Refused, type SavedAccess } from "./PanelAccess.ts";
import { Server } from "./Server.ts";
import { Updater } from "./Updater.ts";
import { waitServer } from "./waitServer.ts";

const TRUSTED = "trusted-panels";
const MAX_WAITING = 4 * 1024 * 1024;
/** O código com que o painel fecha a conexão de quem saiu. */
const ACCESS_ENDED = 4401;
const ENDED = "O acesso a este servidor terminou. Clique em Abrir na IDE, no painel, para voltar.";

export function activate(context: vscode.ExtensionContext): void {
  const { version, pmxFeed } = context.extension.packageJSON as { version: string; pmxFeed?: string };
  const agent = `PMX IDE/${version} (${process.platform === "win32" ? "Windows" : "Linux"})`;
  const accesses = new Accesses(context, agent);
  // Cada janela tem um servidor só, e é o VS Code quem diz qual, ao pedir o caminho até ele.
  let server: Server | undefined;
  const showServer = (authority: string) => {
    const access = () => accesses.get(authority);
    const unlock = async () => {
      const own = await access();
      if (!own) throw new Error(ENDED);
      await askPassword(own);
    };
    if (!server) context.subscriptions.push(...openWorkbench((server = new Server({ access, unlock, authority })), context.extensionUri));
    server.connect();
    // A base sabe levar uma porta do servidor até este computador, mas só mostra a aba se a extensão pedir.
    void vscode.commands.executeCommand("setContext", "forwardedPortsViewEnabled", true);
  };
  context.subscriptions.push(
    log,
    vscode.commands.registerCommand("pmx.connectionLog", () => log.show()),
    // Um link novo trouxe outro acesso.
    context.secrets.onDidChange(() => server?.connect()),
    vscode.window.registerUriHandler({ handleUri: (uri) => openLink(uri, context, accesses).catch((e: Error) => tellFailure(e)) }),
    vscode.workspace.registerRemoteAuthorityResolver("pmx", {
      resolve: async (authority, { resolveAttempt }) => {
        const resolved = await resolve(authority, resolveAttempt, accesses);
        showServer(authority);
        return resolved;
      },
    }),
  );
  if (pmxFeed) followUpdates(context, pmxFeed);
}

async function tellFailure(e: Error): Promise<void> {
  log.error(e.message);
  const answer = await vscode.window.showErrorMessage(e.message, "Ver o registro");
  if (answer) log.show();
}

/** Só a IDE instalada se atualiza. A que vem de "npm start" usa o que está na pasta do projeto. */
function followUpdates(context: vscode.ExtensionContext, feed: string): void {
  const updater = new Updater(context, feed);
  context.subscriptions.push(updater, vscode.commands.registerCommand("pmx.update", () => updater.checkNow()));
  void vscode.commands.executeCommand("setContext", "pmx.isInstalled", true);
  updater.start();
}

/** Os acessos guardados, um por servidor. */
class Accesses {
  private readonly context: vscode.ExtensionContext;
  readonly agent: string;

  constructor(context: vscode.ExtensionContext, agent: string) {
    this.context = context;
    this.agent = agent;
  }

  async get(authority: string): Promise<PanelAccess | undefined> {
    const saved = await this.context.secrets.get(authority);
    return saved ? new PanelAccess(JSON.parse(saved) as SavedAccess, this.agent) : undefined;
  }

  /** O novo toma o lugar do antigo, que sai do painel. Uma janela já aberta volta com o novo. */
  async replace(authority: string, access: PanelAccess): Promise<void> {
    const previous = await this.get(authority);
    await this.context.secrets.store(authority, JSON.stringify(access.saved));
    await previous?.close();
  }
}

async function openLink(uri: vscode.Uri, context: vscode.ExtensionContext, accesses: Accesses): Promise<void> {
  const link = parseLink(uri.path, uri.query);
  if (!link) throw new Error("Este link não é de um painel do PMX.");
  log.info(`Chegou um link de ${link.panel}.`);
  const trusted = context.globalState.get<string[]>(TRUSTED, []);
  if (!trusted.includes(link.panel)) {
    if (!(await askTrust(link.panel))) return log.info("A conexão não foi aceita.");
    await context.globalState.update(TRUSTED, [...trusted, link.panel]);
  }
  const { access, folder } = await PanelAccess.open(link.panel, link.code, accesses.agent);
  const authority = authorityOf(link.panel, access.saved.machineId);
  log.info(`O painel deu acesso a ${access.saved.machineName}.`);
  await accesses.replace(authority, access);
  const target = vscode.Uri.from({ scheme: "vscode-remote", authority, path: toUriPath(folder) });
  // Uma janela vazia vira a do projeto. Com o projeto já aberto, o VS Code só vai até a janela dele.
  const isEmpty = !vscode.workspace.workspaceFolders?.length && !vscode.window.tabGroups.all.some(({ tabs }) => tabs.some(({ isDirty }) => isDirty));
  log.info(`Abrindo ${folder} ${isEmpty ? "nesta janela" : "em outra janela"}.`);
  await vscode.commands.executeCommand("vscode.openFolder", target, isEmpty ? { forceReuseWindow: true } : { forceNewWindow: true });
}

/** Qualquer site pode chamar a IDE. Só a pessoa sabe se o painel é o dela. */
async function askTrust(panel: string): Promise<boolean> {
  const warning = isUnsafe(panel) ? "\n\nEste painel está sem https: o que você fizer passa aberto pela rede." : "";
  const answer = await vscode.window.showWarningMessage(`Conectar a ${panel}?`, { modal: true, detail: `Um link pediu para abrir um projeto deste painel. Aceite só se você acabou de clicar em Abrir na IDE nele.${warning}` }, "Conectar");
  return answer === "Conectar";
}

/** O VS Code pergunta aqui como chegar ao servidor de uma janela. */
async function resolve(authority: string, attempt: number, accesses: Accesses): Promise<vscode.ManagedResolvedAuthority> {
  const access = await accesses.get(authority);
  log.info(`Procurando o servidor desta janela, tentativa ${attempt}.`);
  if (!access) {
    log.error("Não há um acesso guardado para ele.");
    throw vscode.RemoteAuthorityResolverError.NotAvailable(ENDED);
  }
  vscode.workspace.registerResourceLabelFormatter({
    scheme: "vscode-remote",
    authority,
    formatting: { label: "${path}", separator: "/", tildify: false, normalizeDriveLetter: true, workspaceSuffix: access.saved.machineName },
  });
  try {
    const { token } = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Conectando a ${access.saved.machineName}` }, (progress) =>
      waitServer(access, {
        report: (message) => {
          log.info(message);
          progress.report({ message });
        },
        unlock: () => askPassword(access),
      }),
    );
    log.info(`${access.saved.machineName} está pronto.`);
    return new vscode.ManagedResolvedAuthority(async () => connect((await accesses.get(authority)) ?? access), token);
  } catch (e) {
    log.error((e as Error).message);
    if (e instanceof Refused) throw vscode.RemoteAuthorityResolverError.NotAvailable(e.status === 401 ? ENDED : e.message);
    // Na volta de uma queda, o VS Code tenta de novo sozinho.
    throw attempt > 1 ? vscode.RemoteAuthorityResolverError.TemporarilyNotAvailable((e as Error).message) : vscode.RemoteAuthorityResolverError.NotAvailable((e as Error).message);
  }
}

/** Depois de 30 minutos sem a IDE aberta, o painel quer saber se ainda é a mesma pessoa. */
async function askPassword(access: PanelAccess): Promise<void> {
  const ask = (prompt: string, password: boolean) => vscode.window.showInputBox({ title: `Confirme que é você, em ${access.saved.panel}`, prompt, password, ignoreFocusOut: true });
  for (let prompt = "Sua senha do painel"; ; ) {
    const password = await ask(prompt, true);
    if (password === undefined) throw new Refused(403, "A senha não foi confirmada.");
    const code = access.needsCode ? await ask("O código de 6 dígitos do celular", false) : undefined;
    try {
      return await access.unlock({ password, ...(code && { code }) });
    } catch (e) {
      if (!(e instanceof Refused) || e.status === 401) throw e;
      prompt = `${e.message} Sua senha do painel`;
    }
  }
}

let isTelling = false;
/** O VS Code tentaria voltar sem dizer por que não consegue. */
async function tellEnded(panel: string): Promise<void> {
  if (isTelling) return;
  isTelling = true;
  const answer = await vscode.window.showErrorMessage(ENDED, "Abrir o painel");
  isTelling = false;
  if (answer) await vscode.env.openExternal(vscode.Uri.parse(panel));
}

/** Uma conexão com o servidor, como o VS Code a espera. */
async function connect(access: PanelAccess): Promise<vscode.ManagedMessagePassing> {
  const socket = await access.tunnel().catch((e: Error) => {
    log.error(`Uma conexão não abriu: ${e.message}`);
    if (e instanceof Refused && e.status === 401) void tellEnded(access.saved.panel);
    throw e;
  });
  log.info("Uma conexão abriu.");
  // Um link novo trouxe o acesso de volta: o aviso antigo não vale mais.
  if (isTelling) void vscode.commands.executeCommand("notifications.clearAll");
  const [message, closed, ended] = [new vscode.EventEmitter<Uint8Array>(), new vscode.EventEmitter<Error | undefined>(), new vscode.EventEmitter<void>()];
  socket.addEventListener("message", ({ data }) => message.fire(new Uint8Array(data as ArrayBuffer)));
  socket.addEventListener("close", ({ code, reason }) => {
    log.info(`Uma conexão se fechou (${[code, reason].filter(Boolean).join(", ")}).`);
    if (code === ACCESS_ENDED) void tellEnded(access.saved.panel);
    ended.fire();
    closed.fire(undefined);
  });
  return {
    onDidReceiveMessage: message.event,
    onDidClose: closed.event,
    onDidEnd: ended.event,
    send: (data) => socket.send(data as Uint8Array<ArrayBuffer>),
    end: () => socket.close(),
    drain: async () => {
      while (socket.readyState === WebSocket.OPEN && socket.bufferedAmount > MAX_WAITING) await new Promise((done) => setTimeout(done, 10));
    },
  };
}
