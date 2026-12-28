/** Nomes viram pastas e arquivos de log, então só aceitam caracteres seguros. */
const VALID_NAME = /^[a-z0-9][a-z0-9_-]*$/;

/** Alvo que significa todos os apps; por isso não pode ser nome de nada. */
export const ALL = "all";

/** Valida um nome digitado e o devolve em minúsculas. */
export function parseName(name: string): string {
  const lower = name.toLowerCase();
  if (!VALID_NAME.test(lower)) throw new Error(`Nome inválido: "${name}". Use letras, números, - e _.`);
  if (lower === ALL) throw new Error(`"${ALL}" é reservado: significa todos os apps. Escolha outro nome.`);
  return lower;
}

/** Transforma o nome de uma pasta em um nome válido: "Minha Loja" vira "minha-loja". */
export function nameFromFolder(folder: string): string {
  const name = folder
    .normalize("NFD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "") // Acentos, já separados das letras pelo NFD.
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[-_]+|-+$/g, "");
  return name && name !== ALL ? name : "projeto";
}

/** Identifica um app em toda a máquina: "projeto/app". */
export function appKey(project: string, app: string): string {
  return `${project}/${app}`;
}

export function splitKey(key: string): { project: string; app: string } {
  const [project = "", app = ""] = key.split("/");
  return { project, app };
}
