import type { LinkRepo, SyncOptions } from "../../../../src/shared/link.ts";
import type { MachineInfo, ReleaseInfo } from "../../../../web/shared/api.ts";
import { plural, splitKey } from "./format.ts";

/** Um repositório e a máquina onde ele está. */
export interface PlacedRepo {
  machine: MachineInfo;
  repo: LinkRepo;
}

/** O que a pessoa precisa saber primeiro. "blocked": o Git nem consegue usar a pasta. */
export type RepoState = "syncing" | "login" | "blocked" | "diverged" | "behind" | "unfinished" | "worse" | "held" | "watching" | "ahead" | "checking" | "synced";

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

/** A atualização que está no ar agora. Ausente se já foi desfeita, ou se a pasta mudou por fora do painel. */
export const releaseOf = ({ machine, repo }: PlacedRepo): ReleaseInfo | undefined =>
  machine.releases.find((r) => r.root === repo.root && r.at === repo.release?.at && repo.release.undoneAt === undefined);
/** Dá para voltar, ou para terminar uma volta que parou no meio. */
export const canUndo = ({ release }: LinkRepo): boolean => release !== undefined && (release.undoneAt === undefined || !release.done);

/** Sem `release`, não diz se os apps pioraram depois da atualização. */
export function stateOf(repo: LinkRepo, release?: ReleaseInfo): RepoState {
  if (repo.sync && !repo.sync.finishedAt) return "syncing";
  if (repo.problem?.kind === "other") return "blocked";
  if (repo.unfinished && repo.release?.undoneAt) return "unfinished";
  if (release?.status === "bad") return "worse";
  if (repo.behind && repo.ahead) return "diverged";
  if (repo.behind && repo.release?.held) return "held";
  if (repo.behind) return "behind";
  if (repo.unfinished) return "unfinished";
  if (repo.ahead) return "ahead";
  if (release?.status === "watching") return "watching";
  // Só depois do que já se sabe: um git pull no terminal também conta o que há de novo.
  if (repo.problem?.kind === "auth") return "login";
  return repo.checkedAt || repo.problem ? "synced" : "checking";
}

/** Sem rede não é um aviso: a máquina tenta de novo sozinha. Sem acesso também não: o código pode estar em dia, e um selo ao lado do app já diz. */
export const needsSync = (placed: PlacedRepo): boolean => !["synced", "checking", "login", "held", "watching"].includes(stateOf(placed.repo, releaseOf(placed)));

export function describeRepo(repo: LinkRepo, release?: ReleaseInfo): string {
  const site = siteOf(repo);
  switch (stateOf(repo, release)) {
    case "syncing": return repo.sync?.question ? "O Git está esperando uma resposta sua" : repo.sync?.undo ? "Voltando para a versão anterior…" : `Sincronizando com o ${site}…`;
    case "login": return `O PMX está sem acesso ao ${site} e não vê se há commits novos. Abra para conectar`;
    case "blocked": return repo.problem!.text.split("\n")[0]!;
    case "diverged": return `${plural(repo.behind, "commit novo", "commits novos")} no ${site} e ${plural(repo.ahead, "commit", "commits")} só neste servidor`;
    case "behind": return `${plural(repo.behind, "commit novo", "commits novos")} no ${site}`;
    case "unfinished": return repo.release?.undoneAt ? "A volta para a versão anterior parou no meio" : "O código foi baixado, mas falta terminar a atualização";
    case "worse": return `Piorou depois da atualização: ${release!.reasons.join("; ")}`;
    case "watching": return `Atualizado para ${release!.to.id}. Acompanhando os apps por 10 minutos`;
    case "held": return `Na versão anterior, ${repo.release!.from.id}. A ${repo.release!.to.id} ficou de fora`;
    case "ahead": return `${plural(repo.ahead, "commit", "commits")} só neste servidor, fora do ${site}`;
    case "checking": return `Conferindo com o ${site}…`;
    case "synced": return repo.problem ? `Não deu para conferir agora: ${repo.problem.text}` : `Em dia com o ${site}`;
  }
}

/** O aviso de um repositório. Muda quando chega outro commit, outra falha ou outra atualização. */
export function noticeId(placed: PlacedRepo): string {
  const { repo } = placed;
  return [repoId(placed), stateOf(repo, releaseOf(placed)), repo.incoming[0]?.id, repo.outgoing[0]?.id, repo.problem?.text, repo.release?.at].join(" ");
}

/** O que já vem marcado. Um app em modo de desenvolvimento compila sozinho. */
export function defaultOptions({ machine, repo }: PlacedRepo): SyncOptions {
  const commands = machine.apps.filter((app) => repo.apps.includes(app.key)).map((app) => app.command ?? "");
  const onlyDev = commands.length > 0 && commands.every((command) => /\bdev\b/.test(command));
  return { stash: false, push: repo.ahead > 0 && !repo.behind, install: true, build: !onlyDev, restart: true };
}
