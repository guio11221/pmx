/** Copia um texto. Sem https, o navegador esconde a forma nova, e a antiga ainda serve. */
export async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard) return navigator.clipboard.writeText(text).then(() => true, () => false);
  const before = document.activeElement as HTMLElement | null;
  const field = document.createElement("textarea");
  field.value = text;
  field.style.position = "fixed";
  field.style.opacity = "0";
  // Fora da janela aberta, nada recebe o foco.
  (before?.closest("dialog") ?? document.body).append(field);
  field.select();
  const done = document.execCommand("copy");
  field.remove();
  before?.focus();
  return done;
}

/** O que está copiado, se o navegador deixar ler. Sem https, ou se a pessoa não permitir, só o Ctrl+V funciona. */
export async function readCopied(): Promise<string | undefined> {
  return navigator.clipboard?.readText?.().catch(() => undefined);
}
