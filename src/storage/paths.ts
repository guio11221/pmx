import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { isWindows } from "../system/platform.ts";

/** Limite do Linux para o caminho de um socket. */
const MAX_SOCKET_PATH = 107;

/** Pasta de dados do PMX. PMX_HOME permite usar outra, o que os testes fazem. */
const home = path.resolve(process.env.PMX_HOME ?? path.join(os.homedir(), ".pmx"));

/** Cada pasta de dados tem o seu daemon, por isso o endereço dos canais deriva dela. */
const homeId = createHash("sha256").update(isWindows ? home.toLowerCase() : home).digest("hex").slice(0, 16);

/**
 * Endereço de um canal local: um named pipe no Windows, ou um socket na pasta de dados no Linux.
 * O listenAlone garante que só um processo o abra.
 */
function channel(name: string): string {
  if (isWindows) return `\\\\.\\pipe\\${name === "daemon" ? "pmx" : `pmx-${name}`}-${homeId}`;
  const address = path.join(home, "run", `${name}.sock`);
  if (Buffer.byteLength(address) > MAX_SOCKET_PATH) throw new Error(`O caminho da pasta de dados é longo demais para o Linux: ${home}. Use outra em PMX_HOME.`);
  return address;
}

/** Único lugar que sabe onde cada coisa do PMX fica. */
export const paths = {
  home,
  /** Projetos cadastrados. */
  config: path.join(home, "config.json"),
  /** Id numérico de cada app. */
  ids: path.join(home, "ids.json"),
  /** O que está rodando agora. */
  state: path.join(home, "state.json"),
  /** Histórico de inícios, quedas e paradas. */
  events: path.join(home, "events.jsonl"),
  /** Endereço e token do painel web. */
  link: path.join(home, "link.json"),
  /** Senhas e tokens dos repositórios, quando a pessoa pede para lembrar. */
  git: path.join(home, "git.json"),
  /** A versão de antes de cada projeto sincronizado pelo painel. */
  releases: path.join(home, "releases.json"),
  /** O que os arquivos mudados pelo painel tinham antes. */
  backups: path.join(home, "backups"),
  /** Horários e resultados dos backups de banco de dados. Sem senhas. */
  databases: path.join(home, "databases.json"),
  /** Uma pasta por banco. */
  databaseBackups: path.join(home, "databases"),
  /** O programa que o Git roda para perguntar algo. */
  askpass: path.join(home, "askpass.sh"),
  /** O servidor da PMX IDE: o programa, as extensões e as configurações. */
  editor: path.join(home, "editor"),
  /** Log do agente que fala com o painel web. */
  agentLog: path.join(home, "agent.log"),
  /** Log do próprio daemon. */
  daemonLog: path.join(home, "daemon.log"),
  /** Por onde a CLI fala com o daemon. */
  pipe: channel("daemon"),
  /** Por onde o módulo que roda dentro dos apps fala com o daemon. */
  modulePipe: channel("module"),
  /** O mesmo, para o agente. */
  agentPipe: channel("agent"),
  /** Quanto guardar dos logs de cada app, quando não é o de sempre. */
  logLimits: path.join(home, "log-limits.json"),
  /** Pasta com os logs de todos os apps. */
  logs: path.join(home, "logs"),
  /** Logs de um app; a chave "loja/api" vira logs/loja/api-out.log e api-error.log. */
  appLogs: (key: string): { out: string; error: string } => {
    const base = path.join(paths.logs, ...key.split("/"));
    return { out: `${base}-out.log`, error: `${base}-error.log` };
  },
};
