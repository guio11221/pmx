/** O endereço de um repositório, como a pessoa o cola, e o nome da pasta que o Git daria a ele. */
export interface RepoAddress {
  url: string;
  name: string;
}

const NAME = /^[\w.-]+$/;

/**
 * Aceita o endereço da página do GitHub, o de "Clone" em https ou ssh, e "ana/loja". Outras formas
 * ficam de fora: o Git tem algumas que executam comandos. O texto do erro é para a pessoa.
 */
export function readRepoAddress(text: string): RepoAddress {
  const typed = text.trim().replace(/^git clone\s+/, "");
  if (/^[\w.-]+\/[\w.-]+$/.test(typed)) return named(`https://github.com/${typed.replace(/\.git$/, "")}.git`);
  if (/^https?:\/\//i.test(typed) && URL.canParse(typed)) {
    const { protocol, host, username, password, pathname } = new URL(typed);
    // Ficaria gravada na pasta do projeto, à vista de quem a abrisse.
    if (username || password) throw new Error("Tire o usuário e a senha do endereço. Se o repositório pedir, você responde na próxima tela.");
    // O que vem depois do nome é uma tela do site, como /tree/master.
    const parts = pathname.split("/").filter(Boolean);
    const path = (host === "github.com" ? parts.slice(0, 2) : parts).join("/").replace(/\.git$/, "");
    if (parts.length >= (host === "github.com" ? 2 : 1)) return named(`${protocol}//${host}/${path}.git`);
  }
  if (/^ssh:\/\/[\w.@:[\]-]+\/[^\s]+$/.test(typed) || /^[\w.][\w.-]*@[\w.][\w.-]*:[^\s:]+$/.test(typed)) return named(typed);
  throw new Error("Cole o endereço do repositório, como https://github.com/ana/loja ou git@github.com:ana/loja.git.");
}

function named(url: string): RepoAddress {
  const name = url.replace(/\/+$/, "").replace(/\.git$/, "").split(/[/:]/).at(-1) ?? "";
  if (!NAME.test(name) || /^\.+$/.test(name)) throw new Error("O endereço não termina com o nome de um repositório.");
  return { url, name };
}
