/** O arquivo para onde um link relativo aponta. Nada, se ele não é um caminho do servidor. */
export function resolvePath(folder: string, href: string): string | undefined {
  const target = href.replace(/[?#].*$/, "");
  if (!target || /^[a-z][a-z\d+.-]*:|^[/\\]/i.test(target)) return undefined;
  let names: string[];
  try {
    names = decodeURIComponent(target).split("/");
  } catch {
    return undefined;
  }
  const separator = /^([A-Za-z]:|\\\\)/.test(folder) ? "\\" : "/";
  const parts = folder.split(separator);
  if (parts.at(-1) === "") parts.pop();
  for (const name of names) {
    if (name === "..") { if (parts.length > 1) parts.pop(); }
    else if (name && name !== ".") parts.push(name);
  }
  // Só a raiz sobrou: não é um arquivo.
  return parts.length > 1 ? parts.join(separator) : undefined;
}
