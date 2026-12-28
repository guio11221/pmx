import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { paths } from "../../storage/paths.ts";

/** Responde a uma pergunta. Ausente: não há resposta, e o comando deve desistir. */
export type Ask = (question: string) => Promise<string | undefined>;

export interface Prompter {
  /** O que o Git precisa no ambiente para perguntar por aqui. */
  env: Record<string, string>;
  close: () => void;
}

const MAX_QUESTION = 4000;
const SCRIPT = '#!/bin/sh\nexec "$PMX_ASK_NODE" "$PMX_ASK_MAIN" "$1"\n';

/**
 * Faz o papel do terminal enquanto um comando roda. O Git e o SSH aceitam um programa que faz a
 * pergunta por eles. O nosso a manda para cá, por um endereço que só existe neste computador,
 * durante o comando, e exige uma chave que só ele conhece.
 */
export async function openPrompter(ask: Ask): Promise<Prompter> {
  const key = randomBytes(32).toString("hex");
  const server = http.createServer((req, res) => {
    if (req.headers.authorization !== key) return void res.writeHead(403).end();
    let question = "";
    req.setEncoding("utf8").on("data", (part: string) => {
      if (question.length < MAX_QUESTION) question += part;
    }).on("end", () => {
      ask(question).catch(() => undefined).then((answer) => (answer === undefined ? res.writeHead(204).end() : res.end(answer)));
    });
  });
  server.requestTimeout = 0;
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const script = writeScript();
  const { port } = server.address() as AddressInfo;
  return {
    env: {
      GIT_ASKPASS: script,
      SSH_ASKPASS: script,
      SSH_ASKPASS_REQUIRE: "force",
      DISPLAY: process.env.DISPLAY ?? ":0", // Um SSH antigo só usa o programa se isto existir.
      PMX_ASK_NODE: process.execPath,
      // Mesma extensão deste arquivo: .js depois do build, .ts nos testes.
      PMX_ASK_MAIN: path.join(import.meta.dirname, `askpass${path.extname(fileURLToPath(import.meta.url))}`),
      PMX_ASK_URL: `http://127.0.0.1:${port}/`,
      PMX_ASK_KEY: key,
    },
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

/** Eles só aceitam o caminho de um executável, sem argumentos. */
function writeScript(): string {
  if (!fs.existsSync(paths.askpass) || fs.readFileSync(paths.askpass, "utf8") !== SCRIPT) {
    fs.mkdirSync(paths.home, { recursive: true, mode: 0o700 });
    fs.writeFileSync(paths.askpass, SCRIPT);
  }
  fs.chmodSync(paths.askpass, 0o700);
  return paths.askpass.replaceAll("\\", "/");
}
