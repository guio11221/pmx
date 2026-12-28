import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import type { LogTarget } from "@web/api.ts";
import { Icon, type IconName } from "@/components/Icon.tsx";
import { Empty, Panel } from "@/components/Panel.tsx";
import { Segmented } from "@/components/Segmented.tsx";
import { download, fileTime } from "@/lib/download.ts";
import { clock, count, plural } from "@/lib/format.ts";
import { useSaved } from "@/lib/saved.ts";
import { targetId } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import type { LogEntry } from "@/live/useLive.ts";
import { appLabels } from "./appLabels.ts";
import type { Level } from "./parseLine.ts";
import { LogFiles } from "./LogFiles.tsx";
import { LogLines } from "./LogLines.tsx";
import { LogTimeline } from "./LogTimeline.tsx";
import { LEVEL_FILTERS, matcher, routes, termsOf, timeline, type LevelFilter, type LogRecord } from "./records.ts";
import { RouteTable } from "./RouteTable.tsx";
import { useRecords } from "./useRecords.ts";

type View = "plain" | "lines" | "routes" | "files";
const VIEWS: Record<View, string> = { plain: "Corrido", lines: "Detalhado", routes: "Rotas", files: "Histórico" };
/** Letras de um nome de app antes de ele ser cortado. */
const MAX_NAME = 28;
const isView = (value: unknown): value is View => typeof value === "string" && value in VIEWS;
const isFlag = (value: unknown): value is boolean => typeof value === "boolean";
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === "string");

/** Busca, filtros e as formas de ver o log, ao vivo ou nos arquivos. */
export function LogExplorer({ log, targets, online }: { log: LogEntry[]; targets: LogTarget[]; online: boolean }): ReactNode {
  const live = useRecords(log, targets);
  const chosen = targets.map(targetId).join();
  // Rolar para cima congela o que está na tela, até a pessoa voltar ao final. Trocar de app descongela.
  const [paused, setPaused] = useState<{ chosen: string; records: LogRecord[] }>();
  const frozen = paused?.chosen === chosen ? paused.records : undefined;
  const records = frozen ?? live;

  const { machines } = usePanel();
  const labels = useMemo(() => appLabels(machines, targets.length > 1 ? targets : []), [machines, targets]);
  // A coluna dos nomes tem a largura do maior deles, para o texto começar sempre no mesmo lugar.
  const widest = Math.min(MAX_NAME, Math.max(0, ...[...labels.values()].map((l) => l.text.length)));

  const [view, setView] = useSaved<View>("pmx-logs-view", "plain", isView);
  const [wrap, setWrap] = useSaved("pmx-logs-wrap", true, isFlag);
  const [full, setFull] = useState(false);
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<LevelFilter>("all");
  const [picked, setApp] = useState("");
  // O app escolhido pode ter saído do ar ou do cadastro.
  const app = labels.has(picked) ? picked : "";
  const inFiles = useMemo(() => targets.filter((t) => !app || targetId(t) === app), [targets, app]);
  const [only, setOnly] = useState("");
  const [range, setRange] = useState<{ from: number; to: number }>();
  const [hidden, setHidden] = useSaved<string[]>("pmx-logs-hidden", [], isTexts);
  const [focus, setFocus] = useState<string>();

  const found = useMemo(() => records.filter((r) => !app || targetId(r) === app).filter(matcher(query)), [records, query, app]);
  const terms = useMemo(() => termsOf(query), [query]);
  const kept = useMemo(() => found.filter((r) => (only ? r.signature === only : !hidden.includes(r.signature))), [found, only, hidden]);
  const inRange = (r: LogRecord) => !range || (r.at !== undefined && r.at >= range.from && r.at < range.to);
  const levels: Level[] = LEVEL_FILTERS[level];
  const byLevel = kept.filter((r) => levels.includes(r.level));
  const shown = byLevel.filter(inRange);
  const total = (filter: LevelFilter) => kept.filter((r) => inRange(r) && (LEVEL_FILTERS[filter] as Level[]).includes(r.level)).length;
  const summary = useMemo(() => routes(found.filter((r) => !range || (r.at !== undefined && r.at >= range.from && r.at < range.to))), [found, range]);
  const hiding = only ? [] : hidden.filter((s) => found.some((r) => r.signature === s));
  const filtering = Boolean(query || app || only || range || level !== "all" || hiding.length);

  const clear = () => { setQuery(""); setApp(""); setLevel("all"); setOnly(""); setRange(undefined); };
  const pause = (on: boolean) => {
    if (!on) setPaused(undefined);
    else if (!frozen) setPaused({ chosen, records: live });
  };
  const showAround = (record: LogRecord) => {
    pause(true);
    clear();
    if (hidden.includes(record.signature)) setHidden(hidden.filter((s) => s !== record.signature));
    setFocus(record.id);
  };
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector("dialog[open], .menu-list") && setFull(false);
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [full]);
  const isLines = view === "plain" || view === "lines";
  const empty = !online ? "O log aparece quando o servidor se conectar." : filtering ? "Nenhuma linha com esses filtros." : "Nada no log ainda.";

  return (
    <section className="explorer" data-lines={isLines || undefined} data-full={full || undefined} data-nowrap={!wrap || undefined} style={{ "--name": `${widest}ch` } as CSSProperties}>
      <div className="log-head">
        <div className="toolbar">
          <Segmented label="Forma de ver" value={view} onChange={setView} options={VIEWS} />
          <div className="toolbar-end">
            {isLines && <Toggle icon={frozen ? "start" : "pause"} on={frozen !== undefined} label={frozen ? "Voltar ao vivo" : "Pausar"} onClick={() => pause(!frozen)} />}
            {view === "plain" && <Toggle icon="wrap" on={wrap} label="Quebrar as linhas longas" onClick={() => setWrap(!wrap)} />}
            {view !== "files" && <button type="button" className="icon-button" title="Baixar as linhas mostradas" aria-label="Baixar as linhas mostradas" disabled={!shown.length} onClick={() => save(shown)}><Icon name="download" /></button>}
            <Toggle icon="expand" on={full} label={full ? "Sair da tela cheia (Esc)" : "Tela cheia"} onClick={() => setFull(!full)} />
          </div>
        </div>
        {(view !== "files" || labels.size > 0) && <div className="toolbar">
          {view !== "files" && <label className="log-search">
            <Icon name="search" />
            <input type="search" placeholder="Buscar no log" aria-label="Buscar no log" title={'Várias palavras valem juntas. -palavra exclui. "entre aspas" busca o trecho exato.'} autoComplete="off" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>}
          {labels.size > 0 && (
            <select className="log-filter" aria-label="App" value={app} onChange={(e) => setApp(e.target.value)}>
              <option value="">Todos os apps</option>
              {[...labels].map(([id, { name }]) => <option key={id} value={id}>{name}</option>)}
            </select>
          )}
          {view !== "files" && <Segmented label="Nível" value={level} onChange={setLevel} options={{ all: "Tudo", warn: `Avisos e erros ${count(total("warn"))}`, error: `Erros ${count(total("error"))}` }} />}
        </div>}
        {(only || range || hiding.length > 0) && (
          <div className="filters" role="group" aria-label="Filtros ativos">
            {only && <Filter label="Só" onRemove={() => setOnly("")}>{only}</Filter>}
            {range && <Filter label="Das" onRemove={() => setRange(undefined)}>{`${clock(range.from)} às ${clock(range.to)}`}</Filter>}
            {hiding.map((s) => <Filter key={s} label="Escondendo" onRemove={() => setHidden(hidden.filter((h) => h !== s))}>{s}</Filter>)}
          </div>
        )}
        {(view === "lines" || view === "routes") && <LogTimeline buckets={timeline(byLevel)} range={range} onPick={setRange} />}
      </div>
      {view === "files" ? <LogFiles targets={inFiles} labels={labels} /> : view === "routes" ? !summary.length ? <Panel><Empty>Nenhuma chamada HTTP nas linhas que estão aqui.</Empty></Panel>
        : <RouteTable routes={summary} hidden={hidden} onOpen={(signature) => { setOnly(signature); setLevel("all"); setView("lines"); }} onHide={(signature, on) => setHidden(on ? [...hidden, signature] : hidden.filter((h) => h !== signature))} />
        : (
          <LogLines key={view} plain={view === "plain"} records={shown} labels={labels} terms={terms} empty={empty} filtering={filtering} paused={frozen !== undefined} waiting={frozen ? live.length > 0 && live.at(-1)!.id !== frozen.at(-1)?.id : false}
            focus={focus} onFocused={() => setFocus(undefined)} onPause={pause} onAround={showAround}
            onOnly={(r) => setOnly(r.signature)} onHide={(r) => { setHidden([...hidden, r.signature]); setOnly(""); }} />
        )}
      {view !== "files" && <p className="log-foot">
        {isLines && <span className="status" data-kind={!online ? "off" : frozen ? "wait" : "ok"}><i aria-hidden="true" />{!online ? "Desconectado" : frozen ? "Pausado" : "Ao vivo"}</span>}
        <span>{shown.length === records.length ? plural(records.length, "linha", "linhas") : `${count(shown.length)} de ${plural(records.length, "linha", "linhas")}`}</span>
      </p>}
    </section>
  );
}

function Toggle({ icon, on, label, onClick }: { icon: IconName; on: boolean; label: string; onClick: () => void }): ReactNode {
  return <button type="button" className="icon-button" aria-pressed={on} title={label} aria-label={label} onClick={onClick}><Icon name={icon} /></button>;
}

function Filter({ label, children, onRemove }: { label: string; children: string; onRemove: () => void }): ReactNode {
  return <button type="button" title={`Tirar o filtro: ${children}`} onClick={onRemove}><span className="muted">{label}</span><span>{children}</span><Icon name="close" /></button>;
}

function save(records: LogRecord[]): void {
  const lines = records.map((r) => `${r.at ? new Date(r.at).toISOString() : "-"} ${r.key} ${r.raw}`);
  download(`pmx-${fileTime()}.log`, lines.join("\n") + "\n");
}
