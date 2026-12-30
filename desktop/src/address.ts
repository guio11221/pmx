const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

/** Lê o endereço do painel como a pessoa o digita. Devolve só a origem, como "https://pmx.exemplo.com". */
export function parseAddress(text: string): string | undefined {
  const typed = text.trim();
  if (!typed) return;
  const full = /^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `${isLocal(typed) ? "http" : "https"}://${typed}`;
  if (!URL.canParse(full)) return;
  const { protocol, username, password, origin } = new URL(full);
  // Uma senha no endereço ficaria gravada junto com ele.
  if ((protocol !== "https:" && protocol !== "http:") || username || password) return;
  return origin;
}

/** Sem "https://" na frente, só o próprio computador é aberto sem criptografia. */
function isLocal(typed: string): boolean {
  const url = `http://${typed}`;
  return URL.canParse(url) && LOCAL_HOSTS.includes(new URL(url).hostname);
}
