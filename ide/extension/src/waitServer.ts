import type { LinkEditor } from "../../../src/shared/link.ts";
import type { SERVER_OFFLINE, TERMINAL_LOCKED } from "../../../web/shared/api.ts";
import { Refused, type PanelAccess } from "./PanelAccess.ts";

// A extensão vai para dentro da IDE sem o resto do projeto, então repete os textos, e o tipo confere se eles mudaram.
const LOCKED: typeof TERMINAL_LOCKED = "Confirme sua senha para mexer neste servidor.";
const OFFLINE: typeof SERVER_OFFLINE = "O servidor está desconectado do painel.";
const ASK_AGAIN_MS = 1000;
/** O PMX de um servidor leva até 30 segundos para tentar de novo. */
const GIVE_UP_MS = 60_000;

interface Steps {
  /** O que está acontecendo, só quando muda. */
  report: (message: string) => void;
  /** O painel quer a senha. */
  unlock: () => Promise<void>;
}

/** Espera o servidor ficar pronto. Desistir na primeira falha deixaria a janela sem o projeto, e o VS Code não tentaria de novo. */
export async function waitServer(access: Pick<PanelAccess, "server">, { report, unlock }: Steps): Promise<LinkEditor & { state: "ready" }> {
  let told = "";
  const tell = (message: string) => {
    if (message !== told) report((told = message));
  };
  let failingSince: number | undefined;
  while (true) {
    try {
      const server = await access.server();
      if (server.state === "ready") return server;
      failingSince = undefined;
      tell(`preparando o servidor, só na primeira vez (${server.percent}%)`);
    } catch (e) {
      const { message } = e as Error;
      if (e instanceof Refused && message === LOCKED) {
        await unlock();
        continue;
      }
      // O resto que o painel recusa não muda com o tempo.
      if (e instanceof Refused && message !== OFFLINE) throw e;
      failingSince ??= Date.now();
      if (Date.now() - failingSince >= GIVE_UP_MS) throw e;
      tell(`${message} Tentando de novo…`);
    }
    await new Promise((done) => setTimeout(done, ASK_AGAIN_MS));
  }
}
