import type { MouseEvent, ReactNode } from "react";
import type { LogTarget } from "@web/api.ts";
import { fullPath, ownPlace, placesIn, type Place } from "@/lib/codePlaces.ts";
import { useCodePlaces, type CodePlaces } from "@/live/useCodePlaces.ts";
import { Icon } from "./Icon.tsx";
import { useOpenIde } from "./useOpenIde.tsx";

function PlaceLink({ place, places, className, children }: { place: Place; places: CodePlaces; className: string; children: ReactNode }): ReactNode {
  const onClick = (event: MouseEvent) => {
    // A linha do log em volta também reage ao clique.
    event.stopPropagation();
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    void places.open(place);
  };
  return <a className={className} href={places.hrefOf(place)} title={`Abrir no editor: ${place.path}, linha ${place.line}`} onClick={onClick}>{children}</a>;
}

/** Um log ou uma pilha em que cada arquivo com linha abre no editor. */
export function CodeText({ text, target }: { text: string; target: LogTarget }): ReactNode {
  const places = useCodePlaces(target);
  if (!places) return text;
  const parts: ReactNode[] = [];
  let done = 0;
  for (const { start, end, path, line, column } of placesIn(text)) {
    const full = fullPath(path, places.cwd);
    if (!full) continue;
    parts.push(text.slice(done, start), <PlaceLink key={start} className="code-place" places={places} place={{ path: full, line, column }}>{text.slice(start, end)}</PlaceLink>);
    done = end;
  }
  return <>{parts}{text.slice(done)}</>;
}

/** Vai direto ao ponto da falha no código do projeto. Não aparece se o texto só cita bibliotecas, ou nada. */
export function OpenCode({ text, target }: { text: string; target: LogTarget }): ReactNode {
  const places = useCodePlaces(target);
  const { openIde, view } = useOpenIde();
  const place = places && ownPlace(text, places.cwd);
  if (!place) return null;
  const { machineId, key } = target;
  const { root } = places;
  return (
    <>
      <PlaceLink className="button" places={places} place={place}><Icon name="code" />Abrir no código</PlaceLink>
      {root && <button type="button" title={`Abrir na PMX IDE, neste computador: ${place.path}, linha ${place.line}`} onClick={() => openIde({ machineId, folder: root, place: { ...place, key } })}><Icon name="open-out" />Abrir na IDE</button>}
      {view}
    </>
  );
}
