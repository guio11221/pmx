import type { ReactNode } from "react";
import { UptimeTrack } from "@/charts/UptimeBars.tsx";
import { count, duration, megabytes, percent, plural, splitKey } from "@/lib/format.ts";
import { appPath, projectPath } from "@/lib/route.ts";
import { targetId } from "@/lib/target.ts";
import { uptimeText } from "@/lib/uptime.ts";
import { usePanel } from "@/live/PanelContext.ts";
import type { AppHealth, ProjectHealth } from "./health.ts";

const TITLES = ["No ar", "Tempo fora", "Erros", "CPU média", "Memória, pico"];

/** Um projeto por linha: como ele está, como esteve no período e quanto consumiu. */
export function ProjectHealthList({ projects, startLabel }: { projects: ProjectHealth[]; startLabel: string }): ReactNode {
  const { machines } = usePanel();
  return (
    <ul className="health">
      <li className="health-titles" aria-hidden="true"><span>Projeto</span><span>De {startLabel} até agora</span><p>{TITLES.map((title) => <span key={title}>{title}</span>)}</p></li>
      {projects.map(({ project, apps, cells, share, down, errors, cpu, memory }) => (
        <li key={project}>
          <div className="health-name">
            <h3><a href={projectPath(project)}>{project}</a></h3>
            <ul>{apps.map((app) => <AppChip key={targetId(app)} app={app} server={apps.some((o) => o !== app && o.key === app.key) ? machines.find((m) => m.id === app.machineId)?.name : undefined} />)}</ul>
          </div>
          <UptimeTrack cells={cells} label={`${project}: ${uptimeText(share)} do tempo no ar, ${plural(errors, "erro", "erros")}`} />
          <dl>
            <div><dt>No ar</dt><dd>{uptimeText(share)}</dd></div>
            <div><dt>Tempo fora</dt><dd className={down ? "bad" : undefined}>{down ? duration(down * 1000) : "nenhum"}</dd></div>
            <div><dt>Erros</dt><dd className={errors ? "bad" : undefined}>{count(errors)}</dd></div>
            <div><dt>CPU média</dt><dd>{cpu === undefined ? "–" : percent(cpu)}</dd></div>
            <div><dt>Memória, pico</dt><dd>{memory === undefined ? "–" : megabytes(memory)}</dd></div>
          </dl>
        </li>
      ))}
    </ul>
  );
}

/** Com `server`, o mesmo app está em mais de um, e o nome dele sozinho não diz qual é. */
function AppChip({ app: { machineId, key, kind, label }, server }: { app: AppHealth; server?: string }): ReactNode {
  return (
    <li>
      <a href={appPath(machineId, key)} title={`${key}: ${label}`}>
        <span className="status" data-kind={kind}><i aria-hidden="true" /></span>{splitKey(key).name}{server && ` · ${server}`}<span className="sr-only"> ({label})</span>
      </a>
    </li>
  );
}
