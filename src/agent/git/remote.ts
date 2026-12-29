import type { RepoProblem } from "../../shared/link.ts";

/** O endereço para mostrar e abrir, sem usuário nem senha: "https://github.com/ana/loja". */
export function publicUrl(address: string): string {
  if (URL.canParse(address) && /^https?:/.test(address)) {
    const { origin, pathname } = new URL(address);
    return origin + trim(pathname);
  }
  const ssh = /^ssh:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+)$/.exec(address) ?? /^[^@/\\]+@([^/:\\]+):(.+)$/.exec(address);
  if (!ssh) return address; // Uma pasta, por exemplo.
  const [, host = "", path = ""] = ssh;
  // Sem ponto é um apelido do ~/.ssh/config, que não abre no navegador.
  return host.includes(".") ? `https://${host}${trim(`/${path}`)}` : `${host}:${trim(path)}`;
}

const trim = (path: string): string => path.replace(/\/+/g, "/").replace(/\/$/, "").replace(/\.git$/, "");

const AUTH = /authentication failed|could not read (username|password)|terminal prompts disabled|invalid username or|permission denied \(|repository not found|returned error: 40[13]|permission to .+ denied|write access to repository not granted/i;
const NETWORK = /could not resolve|failed to connect|couldn't connect|timed? out|connection (refused|reset|closed)|unable to access|network is unreachable|interrompido/i;

/** Diz em português o que o Git escreveu em inglês. */
export function explain(output: string, root: string): RepoProblem {
  if (/spawn git ENOENT/.test(output)) return { kind: "other", text: "O Git não está instalado neste servidor. No Ubuntu ou Debian, rode no terminal dele: apt install git" };
  if (/remote branch .+ not found/i.test(output)) return { kind: "other", text: "O repositório não tem esse ramo. Confira o nome, ou deixe em branco para usar o principal." };
  if (/dubious ownership/.test(output)) {
    return { kind: "other", text: `A pasta é de outro usuário, e o Git não a usa por segurança. Se ela é sua, rode no servidor:\ngit config --global --add safe.directory "${root}"` };
  }
  if (/host key verification failed/i.test(output)) return { kind: "other", text: "O servidor ainda não conhece este endereço por SSH. Rode nele, uma vez, um git fetch nesta pasta e confirme." };
  if (/would be overwritten|not uptodate/i.test(output)) return { kind: "other", text: "Há alterações sem commit nos mesmos arquivos que mudaram. Nada foi trocado. Tente de novo com a opção de guardar as alterações." };
  if (/not possible to fast-forward|diverging/i.test(output)) return { kind: "other", text: DIVERGED };
  if (/index\.lock|cannot lock ref/i.test(output)) return { kind: "other", text: "Outro comando do Git está usando esta pasta. Espere ele terminar e tente de novo." };
  if (/\[rejected\]|non-fast-forward/i.test(output)) return { kind: "other", text: "O repositório recebeu commits novos enquanto isso. Tente de novo." };
  if (/password authentication (was removed|is not supported)/i.test(output)) return { kind: "auth", text: "O GitHub não aceita a senha da conta no Git. No lugar dela, use um token." };
  if (AUTH.test(output)) return { kind: "auth", text: "O repositório recusou o acesso. Confira o que foi digitado, ou se a chave deste servidor vale para ele." };
  if (NETWORK.test(output)) return { kind: "network", text: "O repositório não respondeu. Confira a internet do servidor." };
  return { kind: "other", text: output.split("\n").findLast((line) => /^(fatal|error):/.test(line))?.replace(/^\w+: /, "") ?? "O comando não deu certo. Veja o que ele escreveu." };
}

export const DIVERGED = "Há commits dos dois lados, aqui e no repositório. Juntar os dois exige escolhas, então faça isso no terminal, nesta pasta, com git pull.";
