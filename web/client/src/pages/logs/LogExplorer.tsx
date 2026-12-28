import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { LogTarget } from "@web/api.ts";
import { Icon, type IconName } from "@/components/Icon.tsx";
import { Empty, Panel } from "@/components/Panel.tsx";
import { Segmented } from "@/components/Segmented.tsx";
import { download, fileTime } from "@/lib/download.ts";
import { clock, count, plural, splitKey } from "@/lib/format.ts";
import { useSaved } from "@/lib/saved.ts";
import { targetId } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import type { LogEntry } from "@/live/useLive.ts";
import type { Level } from "./parseLine.ts";
import { LogFiles } from "./LogFiles.tsx";
import { LogLines } from "./LogLines.tsx";
import { LogSplit } from "./LogSplit.tsx";
import { LogTimeline } from "./LogTimeline.tsx";
import { LEVEL_FILTERS, matcher, routes, termsOf, timeline, type LevelFilter, type LogRecord } from "./records.ts";
import { RouteTable } from "./RouteTable.tsx";
import { useRecords } from "./useRecords.ts";

type View = "plain" | "split" | "lines" | "routes" | "files";
const VIEWS: Record<View, string> = { plain: "Corrido", split: "Lado a lado", lines: "Detalhado", routes: "Rotas", files: "Histórico" };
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
  // O mesmo app pode estar em dois servidores, e aí só o nome dele não basta.
  const names = new Map(targets.length < 2 ? [] : targets.map((t) => {
    const { name } = splitKey(t.key);
    const repeated = targets.some((o) => o !== t && splitKey(o.key).name === name);
    const place = targets.some((o) => o.key === t.key && o.machineId !== t.machineId) ? machines.find((m) => m.id === t.machineId)?.name : splitKey(t.key).project;
    return [targetId(t), repeated ? `${name} · ${place}` : name];
  }));

  const [view, setView] = useSaved<View>("pmx-logs-view", "plain", isView);
  const [wrap, setWrap] = useSaved("pmx-logs-wrap", true, isFlag);
  const [full, setFull] = useState(false);
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<LevelFilter>("all");
  const [only, setOnly] = useState("");
  const [range, setRange] = useState<{ from: number; to: number }>();
  const [hidden, setHidden] = useSaved<string[]>("pmx-logs-hidden", [], isTexts);
  const [focus, setFocus] = useState<string>();

  const found = useMemo(() => records.filter(matcher(query)), [records, query]);
  const terms = useMemo(() => termsOf(query), [query]);
  const kept = useMemo(() => found.filter((r) => (only ? r.signature === only : !hidden.includes(r.signature))), [found, only, hidden]);
  const inRange = (r: LogRecord) => !range || (r.at !== undefined && r.at >= range.from && r.at < range.to);
  const levels: Level[] = LEVEL_FILTERS[level];
  const byLevel = kept.filter((r) => levels.includes(r.level));
  const shown = byLevel.filter(inRange);
  const total = (filter: LevelFilter) => kept.filter((r) => inRange(r) && (LEVEL_FILTERS[filter] as Level[]).includes(r.level)).length;
  const summary = useMemo(() => routes(found.filter((r) => !range || (r.at !== undefined && r.at >= range.from && r.at < range.to))), [found, range]);
  const hiding = only ? [] : hidden.filter((s) => found.some((r) => r.signature === s));
  const filtering = Boolean(query || only || range || level !== "all" || hiding.length);

  const clear = () => { setQuery(""); setLevel("all"); setOnly(""); setRange(undefined); };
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
    <section className="explorer" data-full={full || undefined} data-nowrap={!wrap || undefined}>
      <div className="toolbar">
        {view !== "files" && <label className="log-search">
          <Icon name="search" />
          <input type="search" placeholder="Buscar no log" aria-label="Buscar no log" title={'Várias palavras valem juntas. -palavra exclui. "entre aspas" busca o trecho exato.'} autoComplete="off" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>}
        {view !== "files" && <Segmented label="Nível" value={level} onChange={setLevel} options={{ all: "Tudo", warn: `Avisos e erros ${count(total("warn"))}`, error: `Erros ${count(total("error"))}` }} />}
        <div className="toolbar-end">
          <Segmented label="Forma de ver" value={view} onChange={setView} options={VIEWS} />
          {isLines && <Toggle icon={frozen ? "start" : "pause"} on={frozen !== undefined} label={frozen ? "Voltar ao vivo" : "Pausar"} onClick={() => pause(!frozen)} />}
          {(view === "plain" || view === "split") && <Toggle icon="wrap" on={wrap} label="Quebrar as linhas longas" onClick={() => setWrap(!wrap)} />}
          {view !== "files" && <button type="button" className="icon-button" title="Baixar as linhas mostradas" aria-label="Baixar as linhas mostradas" disabled={!shown.length} onClick={() => save(shown)}><Icon name="download" /></button>}
          <Toggle icon="expand" on={full} label={full ? "Sair da tela cheia (Esc)" : "Tela cheia"} onClick={() => setFull(!full)} />
        </div>
      </div>
      {(only || range || hiding.length > 0) && (
        <div className="filters" role="group" aria-label="Filtros ativos">
          {only && <Filter label="Só" onRemove={() => setOnly("")}>{only}</Filter>}
          {range && <Filter label="Das" onRemove={() => setRange(undefined)}>{`${clock(range.from)} às ${clock(range.to)}`}</Filter>}
          {hiding.map((s) => <Filter key={s} label="Escondendo" onRemove={() => setHidden(hidden.filter((h) => h !== s))}>{s}</Filter>)}
        </div>
      )}
      {(view === "lines" || view === "routes") && <LogTimeline buckets={timeline(byLevel)} range={range} onPick={setRange} />}
      {view === "files" ? <LogFiles targets={targets} names={names} /> : view === "split" ? <LogSplit log={log} targets={targets} names={names} query={query} level={level} /> : view === "routes" ? !summary.length ? <Panel><Empty>Nenhuma chamada HTTP nas linhas que estão aqui.</Empty></Panel>
        : <RouteTable routes={summary} hidden={hidden} onOpen={(signature) => { setOnly(signature); setLevel("all"); setView("lines"); }} onHide={(signature, on) => setHidden(on ? [...hidden, signature] : hidden.filter((h) => h !== signature))} />
        : (
          <LogLines key={view} plain={view === "plain"} records={shown} names={names} terms={terms} empty={empty} filtering={filtering} paused={frozen !== undefined} waiting={frozen ? live.length > 0 && live.at(-1)!.id !== frozen.at(-1)?.id : false}
            focus={focus} onFocused={() => setFocus(undefined)} onPause={pause} onAround={showAround}
            onOnly={(r) => setOnly(r.signature)} onHide={(r) => { setHidden([...hidden, r.signature]); setOnly(""); }} />
        )}
      {view !== "files" && view !== "split" && <p className="log-count muted">{shown.length === records.length ? plural(records.length, "linha", "linhas") : `${count(shown.length)} de ${plural(records.length, "linha", "linhas")}`}</p>}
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
