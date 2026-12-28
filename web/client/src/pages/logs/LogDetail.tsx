import { useState, type ReactNode } from "react";
import { Facts } from "@/components/Facts.tsx";
import { dateTime, milliseconds } from "@/lib/format.ts";
import { appPath, issuePath } from "@/lib/route.ts";
import { issuesOf, usePanel } from "@/live/PanelContext.ts";
import type { LogRecord } from "./records.ts";

interface Props {
  record: LogRecord;
  filtering: boolean;
  onAround: (record: LogRecord) => void;
  onOnly: (record: LogRecord) => void;
  onHide: (record: LogRecord) => void;
}

/** Tudo sobre uma linha, e o que fazer a partir dela. */
export function LogDetail({ record, filtering, onAround, onOnly, onHide }: Props): ReactNode {
  const { machines, issues } = usePanel();
  const [copied, setCopied] = useState(false);
  const { machineId, key, at, context, http, fields, raw, event } = record;
  // Sem a lista de problemas com a pilha aqui, o título é o que liga os dois.
  const issue = issuesOf(issues, record).find((i) => raw.includes(i.title));
  const copy = () => navigator.clipboard.writeText(raw).then(() => setCopied(true), () => setCopied(false));
  return (
    <div className="log-detail">
      <pre>{raw}</pre>
      <Facts items={[
        ["App", <a href={appPath(machineId, key)}>{key}</a>],
        ["Servidor", machines.find((m) => m.id === machineId)?.name],
        ["Quando", at !== undefined && dateTime(at)],
        ["Contexto", context],
        ["Status", http?.status],
        ["Duração", http?.ms !== undefined && milliseconds(http.ms)],
        ...fields,
      ]} />
      <div className="buttons">
        {issue && <a className="button" href={issuePath(issue.id)}>Ver o problema</a>}
        <button type="button" onClick={copy}>{copied ? "Copiado" : "Copiar"}</button>
        {filtering && <button type="button" onClick={() => onAround(record)}>Ver o que veio antes e depois</button>}
        {!event && <button type="button" onClick={() => onOnly(record)}>Só linhas como esta</button>}
        {!event && <button type="button" onClick={() => onHide(record)}>Esconder linhas como esta</button>}
      </div>
    </div>
  );
}
