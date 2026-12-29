import type { ReactNode } from "react";
import { Icon } from "@/components/Icon.tsx";
import { canDo } from "@/lib/access.ts";
import { plural } from "@/lib/format.ts";
import { logsPath } from "@/lib/route.ts";
import { targetOf } from "@/lib/target.ts";
import { useAppControls } from "@/live/useAppControls.ts";
import type { Row } from "./processes.ts";

export function SelectionBar({ rows, onClear }: { rows: Row[]; onClear: () => void }): ReactNode {
  const { start, stop, restart, clearLogs } = useAppControls();
  const old = rows.some((r) => !r.app.settings);
  const off = rows.every((r) => r.app.off);
  const [operates, manages] = (["operate", "manage"] as const).map((level) => rows.some((r) => canDo(r.machine, level, r.app.key)));
  return (
    <div className="selection-bar" role="toolbar" aria-label="Ações sobre os selecionados">
      <strong>{plural(rows.length, "selecionado", "selecionados")}</strong>
      {operates && <><button type="button" disabled={off} onClick={() => start(rows)}><Icon name="start" />Iniciar</button>
      <button type="button" disabled={off} onClick={() => restart(rows)}><Icon name="restart" />Reiniciar</button>
      <button type="button" disabled={off} onClick={() => stop(rows)}><Icon name="stop" />Parar</button></>}
      <a className="button secondary" href={logsPath(rows.map(targetOf))}><Icon name="logs" />Ver logs</a>
      {manages && <button type="button" className="danger" disabled={old} title={old ? "Há apps em um servidor desconectado ou com o PMX antigo" : undefined} onClick={() => clearLogs(rows)}><Icon name="trash" />Limpar logs</button>}
      <button type="button" className="icon-button" aria-label="Desmarcar todos" title="Desmarcar todos" onClick={onClear}><Icon name="close" /></button>
    </div>
  );
}
