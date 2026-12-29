import { useState, type ReactNode } from "react";
import { CodeText, OpenCode } from "@/components/CodeText.tsx";
import { Facts } from "@/components/Facts.tsx";
import { copyText } from "@/lib/copy.ts";
import { clock, dateTime, milliseconds, plural } from "@/lib/format.ts";
import { appPath, issuePath } from "@/lib/route.ts";
import { issuesOf, usePanel } from "@/live/PanelContext.ts";
import type { LogRecord } from "./records.ts";

interface Props {
  record: LogRecord;
  /** O texto inteiro já está na linha. */
  textShown?: boolean;
  filtering: boolean;
  /** Ausentes onde não há esses filtros, como em um arquivo. */
  onAround?: (record: LogRecord) => void;
  onOnly?: (record: LogRecord) => void;
  onHide?: (record: LogRecord) => void;
}

/** Tudo sobre uma linha, e o que fazer a partir dela. */
export function LogDetail({ record, textShown, filtering, onAround, onOnly, onHide }: Props): ReactNode {
  const { machines, issues } = usePanel();
  const [copied, setCopied] = useState(false);
  const { machineId, key, at, context, http, fields, raw, event, group } = record;
  // Sem a lista de problemas com a pilha aqui, o título é o que liga os dois.
  const issue = issuesOf(issues, record).find((i) => raw.includes(i.title));
  const copy = () => void copyText(raw).then(setCopied);
  return (
    <div className="log-detail">
      {!textShown && <pre><CodeText text={raw} target={record} /></pre>}
      <Facts items={[
        ["App", <a href={appPath(machineId, key)}>{key}</a>],
        ["Servidor", machines.find((m) => m.id === machineId)?.name],
        ["Quando", at !== undefined && dateTime(at)],
        ["Repetiu", group && `${plural(group.ids.length, "vez", "vezes")}${group.since === undefined ? "" : `, desde ${clock(group.since)}`}`],
        ["Contexto", context],
        ["Status", http?.status],
        ["Duração", http?.ms !== undefined && milliseconds(http.ms)],
        ...fields,
      ]} />
      <div className="buttons">
        {!event && <OpenCode text={raw} target={record} />}
        {issue && <a className="button" href={issuePath(issue.id)}>Ver o problema</a>}
        <button type="button" onClick={copy}>{copied ? "Copiado" : "Copiar"}</button>
        {filtering && onAround && <button type="button" onClick={() => onAround(record)}>Ver o que veio antes e depois</button>}
        {!event && onOnly && <button type="button" onClick={() => onOnly(record)}>Só linhas como esta</button>}
        {!event && onHide && <button type="button" onClick={() => onHide(record)}>Esconder linhas como esta</button>}
      </div>
    </div>
  );
}
