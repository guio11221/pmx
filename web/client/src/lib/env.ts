/** Uma variável de um .env. O que não é uma variável, como os comentários, fica guardado como está. */
export interface EnvVar {
  id: number;
  name: string;
  value: string;
  /** Como estava no arquivo. Ausente em uma variável nova. */
  old?: { name: string; value: string; raw: string; /** Antes do nome. */ head: string; quote: string; /** Depois do valor, como um comentário. */ tail: string };
}
export type EnvPart = string | EnvVar;

const START = /^([ \t]*(?:export[ \t]+)?)([\w.-]+)[ \t]*=[ \t]*/;
export const isEnvName = (name: string): boolean => /^[A-Za-z_][\w.-]*$/.test(name);
export const isVar = (part: EnvPart): part is EnvVar => typeof part !== "string";

/** Separa as variáveis do resto, do mesmo jeito que o dotenv e o Node as leem. */
export function parseEnv(text: string): EnvPart[] {
  const parts: EnvPart[] = [];
  let rest = text;
  while (rest) {
    const start = START.exec(rest);
    const after = start && rest.slice(start[0].length);
    const body = after ? readValue(after) : after === "" ? { value: "", quote: "", tail: "", length: 0 } : undefined;
    if (!start || !body) {
      const end = rest.indexOf("\n") + 1 || rest.length;
      parts.push(rest.slice(0, end));
      rest = rest.slice(end);
      continue;
    }
    const raw = rest.slice(0, start[0].length + body.length);
    parts.push({ id: parts.length, name: start[2]!, value: body.value, old: { name: start[2]!, value: body.value, raw, head: start[1]!, quote: body.quote, tail: body.tail } });
    rest = rest.slice(raw.length);
  }
  return parts;
}

/** O valor até o fim da linha. Entre aspas, pode ter várias. `tail` inclui a quebra de linha. */
function readValue(text: string): { value: string; quote: string; tail: string; length: number } {
  const quoted = /^(?:"((?:\\[^]|[^"\\])*)"|'([^']*)'|`([^`]*)`)([ \t]*(?:#[^\n]*)?(?:\r?\n|$))/.exec(text);
  if (quoted) return { value: quoted[1] ?? quoted[2] ?? quoted[3] ?? "", quote: text[0]!, tail: quoted[4]!, length: quoted[0].length };
  const [line] = /^[^\n]*(?:\n|$)/.exec(text)!;
  const tail = /[ \t]*(?:#[^\n]*)?\r?\n?$/.exec(line)![0];
  return { value: line.slice(0, line.length - tail.length), quote: "", tail, length: line.length };
}

/** Só o que mudou é escrito de novo. */
export function writeEnv(parts: EnvPart[]): string {
  const breakLine = parts.some((p) => (isVar(p) ? p.old?.raw ?? "" : p).includes("\r\n")) ? "\r\n" : "\n";
  let text = "";
  for (const part of parts) {
    if (!isVar(part)) text += part;
    else if (part.old && part.old.name === part.name && part.old.value === part.value) text += part.old.raw;
    else {
      if (!part.old && text && !text.endsWith("\n")) text += breakLine;
      text += `${part.old?.head ?? ""}${part.name}=${quoteValue(part.value, part.old?.quote ?? "")}${part.old?.tail ?? breakLine}`;
    }
  }
  return text;
}

/** Com as aspas que já tinha, se servirem. Não troca nada dentro do valor: a pessoa vê o que vai para o arquivo. */
function quoteValue(value: string, quote: string): string {
  const fits = (q: string) => (q === "" ? /^[^\s#'"`]*$/.test(value) : q === '"' ? /^(?:\\[^]|[^"\\])*$/.test(value) : !value.includes(q));
  const chosen = [quote, "", "'", '"', "`"].find(fits);
  if (chosen === undefined) throw new Error("Um valor não pode misturar os três tipos de aspas.");
  return chosen + value + chosen;
}

/** Chaves e senhas não devem aparecer para quem passa atrás da tela. */
export const isSecret = (name: string): boolean => /pass|pwd|senha|secret|segredo|token|key|chave|credential|auth|salt|dsn|(?:database|db|redis|mongo\w*)_?ur[il]|connection/i.test(name);
