import { useEffect, useState, type ReactNode } from "react";
import type { FileContent, FileFind } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { Menu } from "@/components/Menu.tsx";
import { Status } from "@/components/Status.tsx";
import { isActive } from "@/lib/appStatus.ts";
import { packagesIn, scriptsIn, type ScriptFolder } from "@/lib/codeSearch.ts";
import { joinPath, splitPath, type AskFile } from "@/lib/files.ts";
import { splitKey } from "@/lib/format.ts";
import { isUnder } from "@/lib/openFiles.ts";
import { placedApps, targetId, targetOf, type PlacedApp } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { useAppControls } from "@/live/useAppControls.ts";

/** Os apps que rodam dentro desta pasta. */
export const appsUnder = (machine: MachineInfo, root: string): PlacedApp[] => placedApps([machine]).filter(({ app }) => app.cwd !== undefined && isUnder(app.cwd, root));

/** Os scripts de cada package.json do projeto. */
export async function readScripts(askFile: AskFile, machineId: string, root: string): Promise<ScriptFolder[]> {
  const { files } = await askFile<FileFind>(machineId, { type: "find", path: root });
  const found = await Promise.all(packagesIn(files).map(async ({ file, folder, manager }) => {
    const path = joinPath(root, root.includes("\\") ? file.replaceAll("/", "\\") : file);
    const { content } = await askFile<FileContent>(machineId, { type: "read", path }).catch(() => ({ content: "{}" }));
    return { folder, manager, scripts: scriptsIn(content) };
  }));
  return found.filter(({ scripts }) => scripts.length);
}
export const folderOf = (root: string, folder: string): string => (folder ? joinPath(root, root.includes("\\") ? folder.replaceAll("/", "\\") : folder) : root);

/** Os apps deste projeto e os scripts dele, para rodar sem sair do código. */
export function AppsPanel({ machine, root }: { machine: MachineInfo; root: string }): ReactNode {
  const { askFile, busy, inspect, openTerminal } = usePanel();
  const { start, stop, restart, menu } = useAppControls();
  const [packages, setPackages] = useState<ScriptFolder[]>();
  const [problem, setProblem] = useState<string>();
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let stale = false;
    setProblem(undefined);
    readScripts(askFile, machine.id, root).then((read) => !stale && setPackages(read), (e: Error) => !stale && setProblem(e.message));
    return () => { stale = true; };
  }, [askFile, machine.id, root, again]);
  const apps = appsUnder(machine, root);
  return (
    <div className="apps-panel">
      <header className="side-head"><b>Apps e scripts</b><button type="button" className="icon-button" aria-label="Atualizar" title="Atualizar" onClick={() => setAgain((n) => n + 1)}><Icon name="restart" /></button></header>
      {!apps.length && <p className="side-note">Nenhum app do PMX roda nesta pasta.</p>}
      <ul className="side-apps">
        {apps.map((placed) => {
          const { app } = placed;
          const doing = busy.get(targetId(targetOf(placed)));
          const { name } = splitKey(app.key);
          return (
            <li key={app.key}>
              <div><b>{name}</b><Status app={app} busy={doing} /></div>
              <div className="side-tools">
                {isActive(app)
                  ? <><button type="button" className="icon-button" disabled={app.off || doing !== undefined} aria-label={`Reiniciar ${name}`} title="Reiniciar" onClick={() => restart([placed])}><Icon name="restart" /></button><button type="button" className="icon-button" disabled={app.off || doing !== undefined} aria-label={`Parar ${name}`} title="Parar" onClick={() => stop([placed])}><Icon name="stop" /></button></>
                  : <button type="button" className="icon-button" disabled={app.off || doing !== undefined} aria-label={`Iniciar ${name}`} title="Iniciar" onClick={() => start([placed])}><Icon name="start" /></button>}
                <button type="button" className="icon-button" aria-label={`Logs de ${name}`} title="Ver os logs ao lado" onClick={() => inspect(targetOf(placed), "logs")}><Icon name="logs" /></button>
                <Menu label={`Mais ações para ${name}`} items={menu(placed)} />
              </div>
            </li>
          );
        })}
      </ul>
      {problem ? <p className="side-note bad">{problem}</p> : !packages ? <p className="side-note">Lendo os scripts…</p> : packages.map(({ folder, manager, scripts }) => (
        <section key={folder} className="side-scripts" aria-label={`Scripts de ${folder || splitPath(root).name}`}>
          <h3>{folder || "package.json"}<small>{manager}</small></h3>
          <ul>
            {scripts.map(({ name, command }) => (
              <li key={name}><button type="button" title={`Rodar no terminal: ${manager} run ${name}\n${command}`} onClick={() => openTerminal(machine.id, { folder: folderOf(root, folder), command: `${manager} run ${name}` })}><Icon name="start" /><b>{name}</b><small>{command}</small></button></li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
