/** O que o próprio emulador responde aos programas: a posição do cursor, as cores, se tem o foco. Não é a pessoa digitando. */
export const isAnswer = (data: string): boolean => /^\x1b(\[[?>]?[\d;]*[Rcn]|\[\??[\d;]*\$y|\[[IO]|[\]P])/.test(data);

/** Uma letra digitada com o Ctrl da fileira de teclas do celular. O que não tem um par com Ctrl passa como veio. */
export const withCtrl = (data: string): string => (/^[a-z@[\\\]^_ ]$/i.test(data) ? String.fromCharCode(data === " " ? 0 : data.toUpperCase().charCodeAt(0) & 0x1f) : data);

/** As linhas de um texto colado que rodariam sozinhas, uma atrás da outra. Uma só não é surpresa. */
export function pastedLines(text: string): string[] {
  const lines = text.split(/\r\n|\r|\n/).filter((line) => line.trim());
  return lines.length > 1 ? lines : [];
}

const KEY = "pmx-commands";
const MAX_COMMANDS = 200;

/** Os comandos que a pessoa guardou, só neste navegador. O usado por último vem antes. */
export function savedCommands(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((c) => typeof c === "string") : [];
  } catch {
    return [];
  }
}

export function keepCommand(command: string): void {
  localStorage.setItem(KEY, JSON.stringify([command, ...savedCommands().filter((c) => c !== command)].slice(0, MAX_COMMANDS)));
}

export function dropCommand(command: string): void {
  localStorage.setItem(KEY, JSON.stringify(savedCommands().filter((c) => c !== command)));
}
