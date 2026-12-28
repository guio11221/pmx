import type { LinkRepo, SyncOptions } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { plural, splitKey } from "./format.ts";

/** Um repositório e a máquina onde ele está. */
export interface PlacedRepo {
  machine: MachineInfo;
  repo: LinkRepo;
}

/** O que a pessoa precisa saber primeiro. "blocked": o Git nem consegue usar a pasta. */
export type RepoState = "syncing" | "login" | "blocked" | "diverged" | "behind" | "unfinished" | "ahead" | "checking" | "synced";

export const placedRepos = (machines: MachineInfo[]): PlacedRepo[] => machines.flatMap((machine) => machine.repos.map((repo) => ({ machine, repo })));
export const repoId = ({ machine, repo }: PlacedRepo): string => `${machine.id} ${repo.root}`;
export const projectsOf = (repo: LinkRepo): string[] => [...new Set(repo.apps.map((key) => splitKey(key).project))];
export const repoName = (repo: LinkRepo): string => projectsOf(repo).join(", ");
export const isGitHub = (repo: LinkRepo): boolean => repo.url.startsWith("https://github.com/");

/** Como chamar o outro lado: "GitHub" ou o endereço do site. */
export function siteOf(repo: LinkRepo): string {
  if (isGitHub(repo)) return "GitHub";
  return URL.canParse(repo.url) && /^https?:/.test(repo.url) ? new URL(repo.url).host : "repositório";
}

export function stateOf(repo: LinkRepo): RepoState {
  if (repo.sync && !repo.sync.finishedAt) return "syncing";
  if (repo.problem?.kind === "auth") return "login";
  if (repo.problem?.kind === "other") return "blocked";
  if (repo.behind && repo.ahead) return "diverged";
  if (repo.behind) return "behind";
  if (repo.unfinished) return "unfinished";
  if (repo.ahead) return "ahead";
  return repo.checkedAt || repo.problem ? "synced" : "checking";
}

/** Sem rede não é um aviso: a máquina tenta de novo sozinha. */
export const needsSync = (repo: LinkRepo): boolean => !["synced", "checking"].includes(stateOf(repo));

export function describeRepo(repo: LinkRepo): string {
  const site = siteOf(repo);
  switch (stateOf(repo)) {
    case "syncing": return repo.sync?.question ? "O Git está esperando uma resposta sua" : `Sincronizando com o ${site}…`;
    case "login": return `O ${site} pediu acesso. Abra para conectar`;
    case "blocked": return repo.problem!.text.split("\n")[0]!;
    case "diverged": return `${plural(repo.behind, "commit novo", "commits novos")} no ${site} e ${plural(repo.ahead, "commit", "commits")} só neste servidor`;
    case "behind": return `${plural(repo.behind, "commit novo", "commits novos")} no ${site}`;
    case "unfinished": return "O código foi baixado, mas falta terminar a atualização";
    case "ahead": return `${plural(repo.ahead, "commit", "commits")} só neste servidor, fora do ${site}`;
    case "checking": return `Conferindo com o ${site}…`;
    case "synced": return repo.problem ? `Não deu para conferir agora: ${repo.problem.text}` : `Em dia com o ${site}`;
  }
}

/** O que já vem marcado. Um app em modo de desenvolvimento compila sozinho. */
export function defaultOptions({ machine, repo }: PlacedRepo): SyncOptions {
  const commands = machine.apps.filter((app) => repo.apps.includes(app.key)).map((app) => app.command ?? "");
  const onlyDev = commands.length > 0 && commands.every((command) => /\bdev\b/.test(command));
  return { stash: false, push: repo.ahead > 0 && !repo.behind, install: true, build: !onlyDev, restart: true };
}
