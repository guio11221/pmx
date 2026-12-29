import type { ReactNode } from "react";
import { RELEASE_WATCH_MS } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { useDismissed } from "@/lib/dismissed.ts";
import { ago, duration, plural } from "@/lib/format.ts";
import { describeRepo, needsSync, noticeId, placedRepos, releaseOf, repoId, repoName, stateOf, type PlacedRepo, type RepoState } from "@/lib/repos.ts";
import { isInProject, type PlacedApp } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";

const BUTTONS: Record<RepoState, string> = {
  syncing: "Acompanhar", login: "Conectar", blocked: "Ver detalhes", diverged: "Ver detalhes", behind: "Sincronizar", unfinished: "Continuar", worse: "Resolver", held: "Ver detalhes", watching: "Ver detalhes", ahead: "Enviar", checking: "Ver detalhes", synced: "Ver detalhes",
};

/** Os projetos que precisam de alguém, um por linha. Com `place` ou `app`, só os do projeto ou do app, e também uma atualização recente. Em dia, não há aviso. */
export function SyncNotices({ place, app }: { place?: { machineId: string; project: string }; app?: PlacedApp }): ReactNode {
  const { machines } = usePanel();
  const [dismissed, dismiss] = useDismissed();
  const shown = placedRepos(machines).filter((placed) => {
    const { machine, repo } = placed;
    if (dismissed.has(noticeId(placed))) return false;
    if (place && (machine.id !== place.machineId || !repo.apps.some((key) => isInProject(key, place.project)))) return false;
    if (app && (machine.id !== app.machine.id || !repo.apps.includes(app.app.key))) return false;
    return needsSync(placed) || ((place !== undefined || app !== undefined) && ["held", "watching", "login"].includes(placedState(placed)));
  });
  if (!shown.length) return null;
  return (
    <ul className="sync-notices" aria-label="Sincronização com o GitHub">
      {shown.map((placed) => <Notice key={repoId(placed)} placed={placed} onDismiss={() => dismiss(noticeId(placed))} named={!place && !app} many={machines.length > 1 && !place && !app} />)}
    </ul>
  );
}

const placedState = (placed: PlacedRepo): RepoState => stateOf(placed.repo, releaseOf(placed));

function Notice({ placed, named, many, onDismiss }: { placed: PlacedRepo; named: boolean; many: boolean; onDismiss: () => void }): ReactNode {
  const { openSync } = usePanel();
  const { machine, repo } = placed;
  const state = placedState(placed);
  const release = releaseOf(placed);
  const updated = state === "worse" || state === "watching" ? release : undefined;
  const newest = (state === "ahead" ? repo.outgoing : repo.incoming)[0];
  const details = [
    many && machine.name, repo.branch,
    updated ? [updated.to.title, `atualizado há ${duration(machine.now - updated.at)}`, state === "watching" && `faltam ${duration(Math.max(0, updated.at + RELEASE_WATCH_MS - machine.now))}`].filter(Boolean).join(", ")
      : newest ? `${newest.title}, ${ago(newest.at)}` : repo.checkedAt && `conferido há ${duration(machine.now - repo.checkedAt)}`,
  ].filter(Boolean).join(" · ");
  return (
    <li data-needs={needsSync(placed) || undefined} data-state={state}>
      <Icon name={state === "worse" ? "issues" : "sync"} />
      <p>{named && <b>{repoName(repo)}</b>}<span>{describeRepo(repo, release)}</span><small>{details}</small></p>
      <button type="button" className={state === "behind" || state === "unfinished" || state === "worse" ? "primary" : undefined} onClick={() => openSync(placed)}>{BUTTONS[state]}</button>
      {state !== "syncing" && <button type="button" className="icon-button" aria-label="Fechar aviso" title="Fechar. Volta se algo mudar" onClick={onDismiss}><Icon name="close" /></button>}
    </li>
  );
}

/** O repositório destes apps que precisa de alguém, se houver. */
function findRepo(apps: PlacedApp[], needs = needsSync): PlacedRepo | undefined {
  for (const { machine, app } of apps) {
    const repo = machine.repos.find((r) => r.apps.includes(app.key) && needs({ machine, repo: r }));
    if (repo) return { machine, repo };
  }
  return undefined;
}

const shortOf = (placed: PlacedRepo): string => ({ worse: "piorou", behind: plural(placed.repo.behind, "novo", "novos"), syncing: "sincronizando", login: "sem acesso" } as Partial<Record<RepoState, string>>)[placedState(placed)] ?? "sincronizar";

/** Ao lado do nome, na tabela. */
export function SyncTag({ apps }: { apps: PlacedApp[] }): ReactNode {
  const { openSync } = usePanel();
  const placed = findRepo(apps, (p) => needsSync(p) || placedState(p) === "login");
  if (!placed) return null;
  const text = describeRepo(placed.repo, releaseOf(placed));
  return (
    <button type="button" className="sync-tag" data-state={placedState(placed)} title={text} aria-label={text} onClick={(e) => { e.stopPropagation(); openSync(placed); }}>
      <Icon name="sync" /><span>{shortOf(placed)}</span>
    </button>
  );
}

/** No menu, onde só cabe o desenho. */
export function SyncMark({ apps }: { apps: PlacedApp[] }): ReactNode {
  const placed = findRepo(apps);
  if (!placed) return null;
  const text = describeRepo(placed.repo, releaseOf(placed));
  return <span className="sync-mark" data-state={placedState(placed)} title={text}><Icon name="sync" /><span className="sr-only">{text}</span></span>;
}
