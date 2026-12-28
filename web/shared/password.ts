/** As regras de uma senha nova. A página avisa enquanto a pessoa digita, e o servidor confere de novo. */

export const MIN_PASSWORD = 10;

/** O que as listas de senhas vazadas tentam primeiro. */
const COMMON = ["1234567890", "0123456789", "123456789", "12345678", "1234567", "123456", "12345", "1234", "123", "qwertyuiop", "password", "qwerty", "asdfgh", "admin", "senha", "mudar", "brasil", "painel", "abc", "pmx"];

/** O que há de errado com a senha, ou nada. `known` é o que se sabe da pessoa: o nome e o email. */
export function passwordProblem(password: string, known: string[]): string | undefined {
  if (password.length < MIN_PASSWORD) return `Use pelo menos ${MIN_PASSWORD} caracteres.`;
  const personal = known.flatMap((text) => text.split("@")[0]!.split(/[\s._-]+/)).map(plain).filter((word) => word.length > 2);
  const rest = [...COMMON, ...personal].sort((a, b) => b.length - a.length).reduce((text, word) => text.replaceAll(word, ""), plain(password));
  // Sem as partes óbvias, precisa sobrar alguma coisa.
  return new Set(rest).size < 4 ? "Esta senha é fácil de adivinhar. Evite sequências, repetições e o seu nome." : undefined;
}

function plain(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}
