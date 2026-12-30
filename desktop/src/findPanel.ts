export interface Answer {
  status: number;
  /** De onde a resposta veio, depois dos redirecionamentos. */
  url: string;
  body: string;
}

/** Confere se há um painel do PMX no endereço. Devolve o endereço final, que muda se o servidor manda para outro. */
export async function findPanel(address: string, ask: (url: string) => Promise<Answer>): Promise<string> {
  let answer: Answer;
  try {
    answer = await ask(`${address}/api/session`);
  } catch (e) {
    throw new Error(explain(address, String((e as Error).message)));
  }
  if (answer.status === 200 && isSession(answer.body)) return new URL(answer.url).origin;
  if (answer.status >= 500) throw new Error(`O servidor respondeu, mas o painel parece desligado (erro ${answer.status}).`);
  throw new Error("Há um site neste endereço, mas não é um painel do PMX.");
}

/** O que "/api/session" devolve a quem ainda não entrou. */
function isSession(body: string): boolean {
  try {
    return typeof (JSON.parse(body) as { setup?: unknown } | null)?.setup === "boolean";
  } catch {
    return false;
  }
}

/** Traduz o erro do Chromium, como "net::ERR_NAME_NOT_RESOLVED". */
export function explain(address: string, error: string): string {
  if (error.includes("NAME_NOT_RESOLVED")) return `O endereço ${address} não existe. Confira se digitou certo.`;
  if (error.includes("INTERNET_DISCONNECTED")) return "Este computador está sem internet.";
  if (error.includes("ERR_CERT_")) return `O certificado de segurança de ${address} não é válido, então o PMX não abriu o painel.`;
  if (error.includes("ERR_SSL_")) return `${address} não aceita https. Se o painel está na sua rede e não usa https, digite http:// antes do endereço.`;
  return `Sem resposta de ${address}. Confira o endereço e se o painel está ligado.`;
}
