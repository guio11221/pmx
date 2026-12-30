const BROWSERS: Array<[RegExp, string]> = [[/^PMX IDE/, "PMX IDE"], [/Edg/, "Edge"], [/OPR\//, "Opera"], [/Firefox\//, "Firefox"], [/Chrome\//, "Chrome"], [/Safari\//, "Safari"]];
const SYSTEMS: Array<[RegExp, string]> = [[/Windows/, "Windows"], [/Android/, "Android"], [/iPhone|iPad/, "iOS"], [/Mac OS/, "macOS"], [/Linux/, "Linux"]];

/** Sem https fora deste computador, o que se digita passa aberto pela rede. */
export const isUnsafe = location.protocol === "http:" && !["localhost", "127.0.0.1"].includes(location.hostname);

/** "Chrome no Windows", a partir do que o navegador diz de si. */
export function browserName(userAgent = ""): string {
  const find = (list: Array<[RegExp, string]>) => list.find(([pattern]) => pattern.test(userAgent))?.[1];
  const [browser, system] = [find(BROWSERS), find(SYSTEMS)];
  return browser && system ? `${browser} no ${system}` : browser ?? system ?? "Navegador desconhecido";
}
