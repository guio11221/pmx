import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs, styleText } from "node:util";
import type { AgentStatus } from "../../shared/link.ts";
import { linkStore } from "../../storage/LinkStore.ts";
import { agentClient } from "../AgentClient.ts";
import type { Command, CommandContext } from "../Command.ts";

const POLL_MS = 200;
const CONNECT_TIMEOUT_MS = 10_000;

export class LinkCommand implements Command {
  readonly name = "link";
  readonly aliases = [];
  readonly help = [
    ["pmx link <endereço> <token>", "conecta esta máquina a um painel web"],
    ["    --insecure", "aceita um painel sem https fora desta máquina"],
    ["pmx link", "mostra a situação da conexão"],
    ["    --terminal", "libera no painel o terminal, os arquivos, os bancos de dados e criar projetos"],
    ["    --no-terminal", "deixa de permitir isso"],
    ["    --restart", "reinicia a conexão, sem mexer nos apps"],
  ] as const;

  async run({ args, cwd, client }: CommandContext): Promise<void> {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, allowNegative: true, options: { insecure: { type: "boolean" }, restart: { type: "boolean" }, terminal: { type: "boolean" } } });
    const [address, token] = positionals;
    if (values.restart || (values.terminal !== undefined && !address)) {
      if (address) throw new Error("O --restart usa o painel já configurado. Rode só: pmx link --restart");
      const current = linkStore.load();
      // Em um terminal do painel, parar o agente fecha o terminal. Este comando precisa continuar até reabri-lo.
      process.on("SIGHUP", () => {});
      await agentClient.stop();
      if (current && values.terminal !== undefined) linkStore.save({ ...current, terminal: values.terminal });
      agentClient.start();
      if (linkStore.load()) await this.waitForConnection();
    }
    if (!address) return this.showStatus();
    if (!token) throw new Error("Falta o token: pmx link <endereço> <token>. Ele aparece no painel, em Conectar.");

    const previous = linkStore.load();
    const url = parseAddress(address, values.insecure);
    // Um token novo do mesmo painel mantém a permissão. Outro painel começa sem ela.
    const link = { url, token, terminal: values.terminal ?? (previous?.url === url && previous.terminal) };
    await agentClient.stop();
    linkStore.save(link);
    // O daemon precisa estar no ar para haver o que mostrar. Se ele abrir agora, já traz o agente.
    await client.request({ method: "list", cwd, targets: [] });
    agentClient.start();

    const status = await this.waitForConnection();
    if (status?.state === "refused") {
      await agentClient.stop();
      if (previous) linkStore.save(previous);
      else linkStore.remove();
      agentClient.start();
      throw new Error(status.problem);
    }
    if (status?.state === "connected") return console.log(`Conectado a ${link.url} como ${styleText("bold", status.machine ?? "")}.`);
    console.log(styleText("yellow", `O painel em ${link.url} ainda não respondeu. O PMX continua tentando; acompanhe com: pmx link`));
  }

  private async showStatus(): Promise<void> {
    const link = linkStore.load();
    if (!link) return console.log("Esta máquina não está conectada a um painel. Conecte com: pmx link <endereço> <token>");
    const status = await agentClient.status();
    if (!status) return console.log(`Configurada para ${link.url}, mas o agente está parado. Ele volta com o próximo comando que abrir o PMX, como pmx start.`);
    if (status.state === "connected") return console.log(`Conectada a ${status.url} como ${styleText("bold", status.machine ?? "")}.${link.terminal ? " O terminal e os arquivos estão liberados no painel." : ""}`);
    console.log(`${styleText("yellow", `Sem conexão com ${status.url}.`)} ${status.problem ?? "Conectando..."}`);
  }

  private async waitForConnection(): Promise<AgentStatus | undefined> {
    const deadline = Date.now() + CONNECT_TIMEOUT_MS;
    while (true) {
      const status = await agentClient.status();
      if ((status && status.state !== "connecting") || Date.now() > deadline) return status;
      await sleep(POLL_MS);
    }
  }
}

/** O token dá controle sobre os apps, então não pode passar aberto pela rede. */
function parseAddress(address: string, insecure = false): string {
  const url = URL.canParse(address) ? new URL(address) : undefined;
  if (!url || !["http:", "https:"].includes(url.protocol)) throw new Error(`Endereço inválido: "${address}". Use algo como https://painel.exemplo.com`);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol === "http:" && !local && !insecure) {
    throw new Error("Sem https, o token passaria aberto pela rede. Use um endereço https ou, em uma rede de confiança, acrescente --insecure.");
  }
  return url.origin + url.pathname.replace(/\/+$/, "");
}
