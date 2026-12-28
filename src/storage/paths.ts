import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";

/** Pasta de dados do PMX. PMX_HOME permite usar outra, o que os testes fazem. */
const home = path.resolve(process.env.PMX_HOME ?? path.join(os.homedir(), ".pmx"));

/** Cada pasta de dados tem o seu daemon, por isso o nome do pipe deriva dela. */
const homeId = createHash("sha256").update(home.toLowerCase()).digest("hex").slice(0, 16);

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
  /** Log do próprio daemon. */
  daemonLog: path.join(home, "daemon.log"),
  /**
   * Named pipe por onde a CLI fala com o daemon. Também serve de trava: o Windows só deixa
   * um processo abri-lo e o libera sozinho se esse processo cair.
   */
  pipe: `\\\\.\\pipe\\pmx-${homeId}`,
  /** Log de um app; a chave "loja/api" vira logs/loja/api.log. */
  appLog: (key: string): string => path.join(home, "logs", ...key.split("/")) + ".log",
};
