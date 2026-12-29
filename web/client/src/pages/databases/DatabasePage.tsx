import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { DatabaseConnection, DatabaseOverview, LinkDatabase } from "@pmx/link.ts";
import type { MachineInfo } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { PageHead } from "@/components/PageHead.tsx";
import { Empty, Panel, Waiting } from "@/components/Panel.tsx";
import { Stat } from "@/components/Stat.tsx";
import { Table } from "@/components/Table.tsx";
import { describeJob, describeResult, whyNoDatabases } from "@/lib/databases.ts";
import { bytes } from "@/lib/files.ts";
import { count, duration, milliseconds, percent, plural, shortKey } from "@/lib/format.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { BackupsTab } from "./BackupsTab.tsx";

const TABS = { backups: "Backups", connections: "Conexões", slow: "Consultas lentas", tables: "Tabelas" };
type Tab = keyof typeof TABS;
const LIST = [{ label: "Bancos de dados", href: "#/databases" }];
const STATES: Record<string, string> = { active: "rodando", idle: "parada", "idle in transaction": "transação aberta", "idle in transaction (aborted)": "transação com erro" };

/** Um banco: como está agora, os backups, quem está ligado nele e o que pesa. */
export function DatabasePage({ machineId, id }: { machineId: string; id: string }): ReactNode {
  const { machines } = usePanel();
  const machine = machines.find((m) => m.id === machineId);
  const db = machine?.databases.find((d) => d.id === id);
  const reason = machine && whyNoDatabases(machine);
  if (!machine || !db || reason) {
    return (
      <>
        <PageHead trail={LIST} title={db?.name ?? "Banco"} />
        <Panel><Empty>{reason ? <><p>{reason.text}</p>{reason.command && <p><code>{reason.command}</code></p>}</> : <>Este banco não está mais na lista. <a href="#/databases">Ver os bancos</a></>}</Empty></Panel>
      </>
    );
  }
  return <Opened machine={machine} db={db} />;
}

function Opened({ machine, db }: { machine: MachineInfo; db: LinkDatabase }): ReactNode {
  const { askDatabase, confirm, fail, notify } = usePanel();
  const [overview, setOverview] = useState<DatabaseOverview>();
  const [problem, setProblem] = useState<string>();
  const [tab, setTab] = useState<Tab>("backups");
  /** Sem usuário, nenhum app usa mais este banco. */
  const used = db.user !== undefined;
  const load = useCallback(() => {
    if (!used) return;
    askDatabase<DatabaseOverview>(machine.id, { type: "overview", id: db.id }).then((read) => { setOverview(read); setProblem(undefined); }, (e: Error) => setProblem(e.message));
  }, [askDatabase, machine.id, db.id, used]);
  // Também depois de um backup ou de uma restauração.
  useEffect(load, [load, db.last?.at]);

  const attempt = (work: Promise<unknown>, done?: string) => work.then(() => { if (done) notify(done); }, (e: Error) => fail(e.message));
  const end = async ({ pid, since, state, app }: DatabaseConnection) => {
    const running = state === "active";
    const text = running ? "Só esta consulta para. O app recebe um erro nela." : "A conexão é fechada, e o que ela não confirmou é desfeito. O app costuma abrir outra sozinho.";
    if (!(await confirm({ title: running ? "Encerrar esta consulta?" : `Fechar a conexão${app ? ` de ${app}` : ""}?`, text, button: running ? "Encerrar" : "Fechar" }))) return;
    await attempt(askDatabase(machine.id, { type: "end-connection", id: db.id, pid, since }), "Encerrada");
    load();
  };
  const { job, last } = db;
  return (
    <>
      <PageHead trail={LIST} title={db.name} note={[machine.name, `${db.host}:${db.port}`, db.apps.map(shortKey).join(", ")].filter(Boolean).join(" · ")}>
        <button type="button" disabled={!used} onClick={load}><Icon name="restart" />Atualizar</button>
        <button type="button" className="primary" disabled={!used || job !== undefined} onClick={() => void attempt(askDatabase(machine.id, { type: "backup", id: db.id }))}><Icon name="download" />Fazer backup agora</button>
      </PageHead>
      {job && (
        <div className="db-job" role="status">
          <span className="status" data-kind="wait"><i aria-hidden="true" />{describeJob(job)}</span><small>há {duration(machine.now - job.startedAt)}</small>
          {job.step !== "finish" && <button type="button" onClick={() => void attempt(askDatabase(machine.id, { type: "cancel", id: db.id }))}>Interromper</button>}
        </div>
      )}
      {!job && last?.problem && <p className="problem" role="alert">{describeResult(last)}</p>}
      {!used && <p className="off-notice">Nenhum app deste servidor tem mais este banco no .env. Os backups continuam aqui, para baixar ou apagar.</p>}
      {problem && problem !== last?.problem && <p className="problem" role="alert">{problem}</p>}
      {overview && <Numbers overview={overview} />}
      <nav className="tabs" aria-label="Partes do banco">
        {(Object.keys(TABS) as Tab[]).map((name) => <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)}>{TABS[name]}</button>)}
      </nav>
      {tab === "backups" ? <BackupsTab machine={machine} db={db} used={used} /> : !overview ? <Waiting problem={problem ?? (used ? undefined : "Sem o endereço no .env, não dá para entrar neste banco.")} />
        : tab === "connections" ? <Connections overview={overview} onEnd={(c) => void end(c)} /> : tab === "slow" ? <Slow overview={overview} /> : <Tables overview={overview} />}
    </>
  );
}

function Numbers({ overview }: { overview: DatabaseOverview }): ReactNode {
  const { bytes: size, usedConnections, maxConnections, cacheHit, startedAt, now, version, connections, tableCount } = overview;
  const share = usedConnections / maxConnections;
  const running = connections.filter((c) => c.state === "active").length;
  return (
    <div className="stats db-stats">
      <Stat label="Tamanho" value={bytes(size)}><p className="stat-foot">{plural(tableCount, "tabela", "tabelas")}</p></Stat>
      <Stat label="Conexões no PostgreSQL" value={count(usedConnections)} note={`de ${count(maxConnections)}`} bad={share > 0.8}><p className="stat-foot">{running ? plural(running, "consulta rodando neste banco", "consultas rodando neste banco") : "Nenhuma consulta rodando neste banco"}</p></Stat>
      <Stat label="Lido da memória" value={typeof cacheHit === "number" ? percent(cacheHit * 100) : "–"}><p className="stat-foot">Abaixo de 95%, o banco vai muito ao disco</p></Stat>
      <Stat label="No ar" value={duration(now - startedAt)}><p className="stat-foot">PostgreSQL {version}</p></Stat>
    </div>
  );
}

function Connections({ overview: { connections, now }, onEnd }: { overview: DatabaseOverview; onEnd: (connection: DatabaseConnection) => void }): ReactNode {
  return (
    <Panel flush>
      <Table titles={["PID", "Quem", "Situação", "Há", "Consulta", ""]} empty="Ninguém está conectado neste banco agora." rows={connections.map((c) => [
        c.pid, <>{c.app || c.user}{c.app && <small className="db-place">{[c.user, c.client].filter(Boolean).join(" em ")}</small>}</>,
        <span className="status" data-kind={c.waiting ? "bad" : c.state === "idle" || !c.state ? "off" : c.state === "active" ? "good" : "wait"}><i aria-hidden="true" />{c.waiting ? "esperando outra" : STATES[c.state] ?? "sem acesso"}</span>,
        duration(now - c.since), <Sql text={c.query} />,
        <button type="button" className="link-button danger" onClick={() => onEnd(c)}>{c.state === "active" ? "Encerrar" : "Fechar"}</button>,
      ])} />
    </Panel>
  );
}

function Slow({ overview: { slow } }: { overview: DatabaseOverview }): ReactNode {
  if (!slow) {
    return (
      <Panel>
        <div className="db-help">
          <p>O PostgreSQL só mede as consultas com o <b>pg_stat_statements</b>, que ainda não está ligado neste banco. Para ligar, com o administrador do banco:</p>
          <ol>
            <li>No <code>postgresql.conf</code>, ponha <code>shared_preload_libraries = 'pg_stat_statements'</code></li>
            <li>Reinicie o PostgreSQL. Os apps perdem a conexão por alguns segundos.</li>
            <li>Neste banco, rode <code>CREATE EXTENSION pg_stat_statements;</code></li>
          </ol>
        </div>
      </Panel>
    );
  }
  const total = slow.reduce((sum, q) => sum + q.totalMs, 0);
  return (
    <Panel flush>
      <Table titles={["Consulta", "Média", "Vezes", "Tempo somado", "Linhas por vez"]} empty="Nenhuma consulta medida ainda." rows={slow.map((q) => [
        <Sql text={q.query} />, <span className={q.meanMs >= 1000 ? "bad" : undefined}>{milliseconds(q.meanMs)}</span>, count(q.calls), `${q.totalMs < 60_000 ? milliseconds(q.totalMs) : duration(q.totalMs)} (${percent(total ? (q.totalMs / total) * 100 : 0)})`, count(Math.round(q.rows / Math.max(1, q.calls))),
      ])} />
    </Panel>
  );
}

function Tables({ overview: { tables, tableCount, bytes: size } }: { overview: DatabaseOverview }): ReactNode {
  return (
    <Panel flush>
      <Table titles={["Tabela", "Tamanho", "Do banco", "Linhas", "Espaço a limpar"]} empty="Este banco ainda não tem tabelas." rows={tables.map((t) => [
        t.schema === "public" ? t.name : `${t.schema}.${t.name}`, bytes(t.bytes), percent(size ? (t.bytes / size) * 100 : 0), count(t.rows), t.dead ? `${percent((t.dead / (t.rows + t.dead)) * 100)} das linhas` : "–",
      ])} />
      {tableCount > tables.length && <Empty>O banco tem {count(tableCount)} tabelas. Aparecem as {tables.length} maiores.</Empty>}
    </Panel>
  );
}

/** Em uma linha, e inteira ao clicar. */
function Sql({ text }: { text?: string }): ReactNode {
  const [open, setOpen] = useState(false);
  if (!text) return <span className="muted">–</span>;
  return <button type="button" className="db-sql" data-open={open || undefined} aria-expanded={open} title={open ? undefined : "Ver inteira"} onClick={() => setOpen(!open)}>{open ? text : text.replace(/\s+/g, " ").trim()}</button>;
}
