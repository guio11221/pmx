import type { RepoProblem } from "../../shared/link.ts";

/** O endereço de um repositório remoto, separado no que interessa. */
export interface Remote {
  /** Para mostrar e abrir, sem usuário nem senha: "https://github.com/ana/loja". */
  url: string;
  /** Onde um token vale: "https://github.com". Ausente se não dá para entrar com um. */
  origin?: string;
  /** Como o Git conhece este servidor por SSH, para trocar por https ao usar um token. */
  sshPrefix?: string;
}

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function parseRemote(address: string): Remote {
  if (URL.canParse(address) && /^https?:/.test(address)) {
    const { protocol, host, hostname, pathname } = new URL(address);
    const origin = `${protocol}//${host}`;
    // Sem https, o token passaria aberto pela rede.
    return { url: origin + trim(pathname), origin: protocol === "https:" || LOCAL.has(hostname) ? origin : undefined };
  }
  const ssh = /^(ssh:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/)(.+)$/.exec(address) ?? /^((?:[^@/\\]+@)([^/:\\]+):)(.+)$/.exec(address);
  if (!ssh) return { url: address }; // Uma pasta, por exemplo.
  const [, sshPrefix, host = "", path = ""] = ssh;
  // Sem ponto é um apelido do ~/.ssh/config, que não existe em https.
  return { url: `https://${host}${trim(`/${path}`)}`, ...(host.includes(".") && { origin: `https://${host}`, sshPrefix }) };
}

const trim = (path: string): string => path.replace(/\/+/g, "/").replace(/\/$/, "").replace(/\.git$/, "");

const AUTH = /authentication failed|could not read (username|password)|terminal prompts disabled|invalid username or|permission denied \(|repository not found|returned error: 40[13]|permission to .+ denied|write access to repository not granted/i;
const NETWORK = /could not resolve|failed to connect|couldn't connect|timed? out|connection (refused|reset|closed)|unable to access|network is unreachable|interrompido/i;

/** Diz em português o que o Git escreveu em inglês. */
export function explain(output: string, root: string): RepoProblem {
  if (/dubious ownership/.test(output)) {
    return { kind: "other", text: `A pasta é de outro usuário, e o Git não a usa por segurança. Se ela é sua, rode no servidor:\ngit config --global --add safe.directory "${root}"` };
  }
  if (/host key verification failed/i.test(output)) return { kind: "other", text: "O servidor ainda não conhece este endereço por SSH. Rode nele, uma vez, um git fetch nesta pasta e confirme." };
  if (/would be overwritten/i.test(output)) return { kind: "other", text: "Há alterações sem commit nos mesmos arquivos que mudaram. Nada foi trocado. Tente de novo com a opção de guardar as alterações." };
  if (/not possible to fast-forward|diverging/i.test(output)) return { kind: "other", text: DIVERGED };
  if (/index\.lock|cannot lock ref/i.test(output)) return { kind: "other", text: "Outro comando do Git está usando esta pasta. Espere ele terminar e tente de novo." };
  if (/\[rejected\]|non-fast-forward/i.test(output)) return { kind: "other", text: "O repositório recebeu commits novos enquanto isso. Tente de novo." };
  if (AUTH.test(output)) return { kind: "auth", text: "O repositório é privado, ou o acesso deste servidor não vale para ele." };
  if (NETWORK.test(output)) return { kind: "network", text: "O repositório não respondeu. Confira a internet do servidor." };
  return { kind: "other", text: output.split("\n").findLast((line) => /^(fatal|error):/.test(line))?.replace(/^\w+: /, "") ?? "O comando não deu certo. Veja o que ele escreveu." };
}

export const DIVERGED = "Há commits dos dois lados, aqui e no repositório. Juntar os dois exige escolhas, então faça isso no terminal, nesta pasta, com git pull.";
