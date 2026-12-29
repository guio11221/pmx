import { useState, type ReactNode } from "react";
import { AppCommands } from "@/components/AppCommands.tsx";
import { shortMs } from "@/components/MetricGrid.tsx";
import { Panel } from "@/components/Panel.tsx";
import { Table } from "@/components/Table.tsx";
import { canDo } from "@/lib/access.ts";
import { download, fileTime } from "@/lib/download.ts";
import { percent, splitKey } from "@/lib/format.ts";
import { summarizeCpu, summarizeMemory, type ProfileSummary } from "@/lib/profile.ts";
import type { PlacedApp } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";

const EXAMPLE = `globalThis.pmx?.action("limpar cache", async () => {
  await cache.clear();
  return "Cache limpo";
});

globalThis.pmx?.metric("fila de emails", () => fila.length);`;

/** Ações do próprio app e a coleta de perfis. */
export function ActionsTab(placed: PlacedApp): ReactNode {
  const { inside } = placed.app;
  if (!inside) return <NoModule {...placed} />;
  return (
    <>
      <Panel title="Ações do app">
        {inside.actions.length > 0 ? <AppCommands {...placed} /> : <p className="muted">Este app ainda não registrou nenhuma ação. Ponha no código dele:</p>}
        {!inside.actions.length && <pre className="output">{EXAMPLE}</pre>}
      </Panel>
      {canDo(placed.machine, "manage", placed.app.key) && <Profiles {...placed} />}
    </>
  );
}

export function NoModule({ app }: PlacedApp): ReactNode {
  return (
    <Panel title="Métricas de dentro do app">
      <p className="muted">{app.status === "online"
        ? "Este app não envia métricas. Isso só funciona com Node.js, iniciado por um PMX atualizado e sem metrics: false no pmx.json. Se acabou de iniciar, espere alguns segundos."
        : "O app não está rodando."}</p>
    </Panel>
  );
}

/** O arquivo e as duas pastas dele bastam para reconhecer. O resto aparece ao passar o mouse. */
const shortPlace = (place: string) => place.split("/").slice(-3).join("/");

type Kind = "cpu" | "memory";
const KINDS = {
  cpu: { button: "Coletar CPU", file: "cpuprofile", title: "Onde a CPU foi usada", unit: "Tempo", note: "Tempo gasto dentro de cada função." },
  memory: { button: "Coletar memória", file: "heapprofile", title: "Quem ocupou memória", unit: "Memória", note: "Memória reservada durante a coleta e ainda em uso no fim dela." },
};

function Profiles({ machine, app }: PlacedApp): ReactNode {
  const { run } = usePanel();
  const [running, setRunning] = useState<Kind>();
  const [problem, setProblem] = useState("");
  const [result, setResult] = useState<{ kind: Kind; json: string; name: string; summary: ProfileSummary }>();
  const collect = async (kind: Kind) => {
    setRunning(kind);
    setProblem("");
    const { errors, output } = await run(machine.id, app.key, { type: "profile", kind });
    setRunning(undefined);
    if (errors.length || !output) return setProblem(errors.join("\n") || "O app não devolveu o perfil.");
    try {
      const profile = JSON.parse(output);
      setResult({ kind, json: output, name: `${splitKey(app.key).name}-${fileTime()}.${KINDS[kind].file}`, summary: kind === "cpu" ? summarizeCpu(profile) : summarizeMemory(profile) });
    } catch {
      setProblem("O perfil chegou incompleto. Tente de novo.");
    }
  };
  const total = result ? Math.max(1, result.summary.total) : 1;
  return (
    <Panel title="Perfil" tools={
      <div className="buttons">
        {(["cpu", "memory"] as const).map((kind) => <button key={kind} type="button" className="run-button" disabled={running !== undefined} onClick={() => void collect(kind)}>{running === kind ? "Coletando por 10 s…" : KINDS[kind].button}</button>)}
      </div>
    }>
      <p className="muted">Observa o app por 10 segundos e mostra as funções que mais pesam. Colete enquanto ele estiver sendo usado. O app continua respondendo, um pouco mais devagar.</p>
      {problem && <p className="problem">{problem}</p>}
      {result && (
        <>
          <header className="panel-head">
            <h3>{KINDS[result.kind].title}</h3>
            <button type="button" onClick={() => download(result.name, result.json)}>Baixar para o Chrome DevTools</button>
          </header>
          <p className="muted">{KINDS[result.kind].note}{result.kind === "cpu" && ` O app ficou parado ${percent((result.summary.idle / Math.max(1, result.summary.idle + result.summary.total)) * 100)} do tempo.`}</p>
          <Table titles={["Função", "Onde", KINDS[result.kind].unit, "Parte"]} empty="Nada relevante nesses 10 segundos." rows={result.summary.rows.map((r) => [
            <code>{r.name}</code>, <code className="muted" title={r.place}>{shortPlace(r.place)}</code>,
            result.kind === "cpu" ? shortMs(r.value / 1000) : `${(r.value / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} KB`,
            <span className="route-time">{percent((r.value / total) * 100)}<i style={{ width: `${(r.value / total) * 100}%` }} /></span>,
          ])} />
        </>
      )}
    </Panel>
  );
}
