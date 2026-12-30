import { useEffect, type ReactNode } from "react";
import type { IdeRecent } from "@web/ide.ts";
import { Icon } from "@/components/Icon.tsx";
import { LogoMark } from "@/components/Logo.tsx";
import { splitPath } from "@/lib/files.ts";
import { bridge } from "./bridge.ts";

/** A IDE aberta sem um link: diz de onde ele vem. */
export function Start({ recent, problem }: { recent: IdeRecent[]; problem?: string }): ReactNode {
  useEffect(() => { document.title = "PMX IDE"; }, []);
  return (
    <main className="ide-start">
      <LogoMark />
      <h1>Abra um projeto pelo painel</h1>
      {problem ? <p className="problem" role="alert">{problem}</p> : <p className="muted">No projeto, clique em <b>Abrir na IDE</b>. Ele aparece aqui, já conectado ao servidor.</p>}
      {recent.length > 0 && (
        <section aria-label="Recentes">
          <h2>Recentes</h2>
          <ul>
            {recent.map((place) => (
              <li key={`${place.panel} ${place.machineId} ${place.folder}`}>
                <button type="button" title={place.folder} onClick={() => bridge.openInPanel(place)}>
                  <Icon name="folder" /><span><b>{splitPath(place.folder).name || place.folder}</b><small>{place.machineName} · {new URL(place.panel).host}</small></span><Icon name="open-out" />
                </button>
              </li>
            ))}
          </ul>
          <p className="muted">Abrem no painel, em seu navegador.</p>
        </section>
      )}
    </main>
  );
}
