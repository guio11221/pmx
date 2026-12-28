import type { ReactNode } from "react";
import type { LinkRepo } from "@pmx/link.ts";
import { Icon } from "@/components/Icon.tsx";
import { ago, duration, plural } from "@/lib/format.ts";
import { describeRepo, needsSync, placedRepos, repoId, repoName, stateOf, type PlacedRepo, type RepoState } from "@/lib/repos.ts";
import type { PlacedApp } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";

const BUTTONS: Record<RepoState, string> = {
  syncing: "Acompanhar", login: "Sincronizar", blocked: "Ver detalhes", diverged: "Ver detalhes", behind: "Sincronizar", unfinished: "Continuar", ahead: "Enviar", checking: "Ver detalhes", synced: "Ver detalhes",
};

/** Os projetos diferentes do GitHub, um por linha. Com `project`, só os dele, mesmo em dia. */
export function SyncNotices({ project }: { project?: string }): ReactNode {
  const { machines } = usePanel();
  const shown = placedRepos(machines).filter(({ repo }) => (project ? repo.apps.some((key) => key.startsWith(`${project}/`)) : needsSync(repo)));
  if (!shown.length) return null;
  return (
    <ul className="sync-notices" aria-label="Sincronização com o GitHub">
      {shown.map((placed) => <Notice key={repoId(placed)} placed={placed} named={!project} many={machines.length > 1} />)}
    </ul>
  );
}

function Notice({ placed, named, many }: { placed: PlacedRepo; named: boolean; many: boolean }): ReactNode {
  const { openSync } = usePanel();
  const { machine, repo } = placed;
  const state = stateOf(repo);
  const newest = (state === "ahead" ? repo.outgoing : repo.incoming)[0];
  const details = [
    many && machine.name, repo.branch,
    newest ? `${newest.title}, ${ago(newest.at)}` : repo.checkedAt && `conferido há ${duration(machine.now - repo.checkedAt)}`,
  ].filter(Boolean).join(" · ");
  return (
    <li data-needs={needsSync(repo) || undefined}>
      <span className="tile"><Icon name="sync" /></span>
      <p>{named && <b>{repoName(repo)}: </b>}{describeRepo(repo)}<small>{details}</small></p>
      <button type="button" className={state === "behind" || state === "unfinished" ? "primary" : undefined} onClick={() => openSync(placed)}>{BUTTONS[state]}</button>
    </li>
  );
}

/** O repositório destes apps que precisa de alguém, se houver. */
function findRepo(apps: PlacedApp[]): PlacedRepo | undefined {
  for (const { machine, app } of apps) {
    const repo = machine.repos.find((r) => r.apps.includes(app.key) && needsSync(r));
    if (repo) return { machine, repo };
  }
  return undefined;
}

const shortOf = (repo: LinkRepo): string => ({ behind: plural(repo.behind, "novo", "novos"), syncing: "sincronizando", login: "conectar" } as Partial<Record<RepoState, string>>)[stateOf(repo)] ?? "sincronizar";

/** Ao lado do nome, na tabela. */
export function SyncTag({ apps }: { apps: PlacedApp[] }): ReactNode {
  const { openSync } = usePanel();
  const placed = findRepo(apps);
  if (!placed) return null;
  return (
    <button type="button" className="sync-tag" title={describeRepo(placed.repo)} aria-label={describeRepo(placed.repo)} onClick={(e) => { e.stopPropagation(); openSync(placed); }}>
      <Icon name="sync" /><span>{shortOf(placed.repo)}</span>
    </button>
  );
}

/** No menu, onde só cabe o desenho. */
export function SyncMark({ apps }: { apps: PlacedApp[] }): ReactNode {
  const placed = findRepo(apps);
  return placed && <span className="sync-mark" title={describeRepo(placed.repo)}><Icon name="sync" /><span className="sr-only">{describeRepo(placed.repo)}</span></span>;
}
