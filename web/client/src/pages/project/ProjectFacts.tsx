import type { ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { Facts } from "@/components/Facts.tsx";
import { ago } from "@/lib/format.ts";
import { describeRepo, releaseOf, type PlacedRepo } from "@/lib/repos.ts";
import { databasePath, filesPath, serverPath } from "@/lib/route.ts";
import { isInProject } from "@/lib/target.ts";
import { stateOfRows } from "@/pages/projects/groupProjects.ts";
import type { Row } from "@/pages/servers/processes.ts";

/** De onde o projeto vem, em que versão está e do que depende. */
export function ProjectFacts({ machine, project, rows, placed }: { machine: MachineInfo; project: string; rows: Row[]; placed?: PlacedRepo }): ReactNode {
  const folder = machine.projects.find((p) => p.name === project)?.folder ?? placed?.repo.root;
  const databases = machine.databases.filter((db) => db.apps.some((key) => isInProject(key, project)));
  const repo = placed?.repo;
  const release = repo?.release && repo.release.undoneAt === undefined ? repo.release : undefined;
  return (
    <Facts items={[
      ["Servidor", <a href={serverPath(machine.id)}>{machine.name}</a>],
      ["Pasta", folder && (machine.terminal?.enabled && machine.terminal.files ? <a href={filesPath(machine.id, folder)}><code>{folder}</code></a> : <code>{folder}</code>)],
      ["Portas", stateOfRows(rows).ports.join(", ")],
      ["Repositório", repo && (/^https?:/.test(repo.url) ? <a href={repo.url} target="_blank" rel="noopener noreferrer">{repo.url.replace(/^https?:\/\/|\.git$/g, "")}</a> : repo.url)],
      ["Ramo", repo && <code>{repo.branch}</code>],
      ["Código", placed && describeRepo(placed.repo, releaseOf(placed))],
      ["Última atualização", release && <>{release.to.title} <small>{release.to.id}, {ago(release.at)}</small></>],
      ["Bancos de dados", databases.length > 0 && databases.map((db, i) => <span key={db.id}>{i > 0 && ", "}<a href={databasePath(machine.id, db.id)}>{db.name}</a></span>)],
    ]} />
  );
}
