import { useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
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
import { AppChips } from "./AppChips.tsx";
import { appLabels } from "./appLabels.ts";
import type { Level } from "./parseLine.ts";
import { LogFiles } from "./LogFiles.tsx";
import { LogLines } from "./LogLines.tsx";
import { LogTimeline } from "./LogTimeline.tsx";
import { LogPulse } from "./LogPulse.tsx";
import { PatternTable } from "./PatternTable.tsx";
import { matcher, termsOf } from "./query.ts";
import { joinRepeated, LEVEL_FILTERS, newsSince, patterns, routes, timeline, type LevelFilter, type LogRecord } from "./records.ts";
import { RouteTable } from "./RouteTable.tsx";
import { SavedFilters } from "./SavedFilters.tsx";
import { useRecords } from "./useRecords.ts";

type View = "plain" | "lines" | "patterns" | "routes" | "files";
const VIEWS: Record<View, string> = { plain: "Corrido", lines: "Detalhado", patterns: "Resumo", routes: "Rotas", files: "Histórico" };
/** Letras de um nome de app antes de ele ser cortado. */
const MAX_NAME = 28;
const SEARCH_HELP = `Várias palavras valem juntas. -palavra exclui. "entre aspas" busca o trecho exato.

status:500, status:5xx, status:>=400
tempo:>500 (em ms) ou tempo:>2s
nivel:erro, nivel:aviso
app:nome
re:expressão regular`;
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
  const [join, setJoin] = useSaved("pmx-logs-join", false, isFlag);
  const [picked, setPicked] = useState<string[]>([]);
  // Um app escolhido pode ter saído do ar ou do cadastro.
  const apps = useMemo(() => picked.filter((id) => labels.has(id)), [picked, labels]);
  const inFiles = useMemo(() => targets.filter((t) => !apps.length || apps.includes(targetId(t))), [targets, apps]);
  const [only, setOnly] = useState("");
  const [range, setRange] = useState<{ from: number; to: number }>();
  const [hidden, setHidden] = useSaved<string[]>("pmx-logs-hidden", [], isTexts);
  const [focus, setFocus] = useState<string>();
  const [jumped, setJumped] = useState<string>();
  const search = useRef<HTMLInputElement>(null);

  const matching = useMemo(() => records.filter(matcher(query)), [records, query]);
  const found = useMemo(() => (apps.length ? matching.filter((r) => apps.includes(targetId(r))) : matching), [matching, apps]);
  const terms = useMemo(() => termsOf(query), [query]);
  const kept = useMemo(() => found.filter((r) => (only ? r.signature === only : !hidden.includes(r.signature))), [found, only, hidden]);
  const inRange = (r: LogRecord) => !range || (r.at !== undefined && r.at >= range.from && r.at < range.to);
  const byLevel = useMemo(() => kept.filter((r) => (LEVEL_FILTERS[level] as Level[]).includes(r.level)), [kept, level]);
  const shown = useMemo(() => (range ? byLevel.filter(inRange) : byLevel), [byLevel, range]);
  const lines = useMemo(() => (join ? joinRepeated(shown) : shown), [shown, join]);
  const total = (filter: LevelFilter) => kept.filter((r) => inRange(r) && (LEVEL_FILTERS[filter] as Level[]).includes(r.level)).length;
  const summary = useMemo(() => routes(found.filter((r) => !range || (r.at !== undefined && r.at >= range.from && r.at < range.to))), [found, range]);
  const sums = useMemo(() => (view === "patterns" ? patterns(found.filter((r) => inRange(r) && (LEVEL_FILTERS[level] as Level[]).includes(r.level))) : []), [view, found, range, level]);
  const hiding = only ? [] : hidden.filter((s) => found.some((r) => r.signature === s));
  const filtering = Boolean(query || apps.length || only || range || level !== "all" || hiding.length);

  const clear = () => { setQuery(""); setPicked([]); setLevel("all"); setOnly(""); setRange(undefined); };
  const pause = (on: boolean) => {
    if (!on) {
      setPaused(undefined);
      setJumped(undefined);
    } else if (!frozen) setPaused({ chosen, records: live });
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
  const errors = useMemo(() => lines.filter((r) => r.level === "error"), [lines]);
  const jumpedAt = errors.findIndex((r) => r.id === jumped);
  /** Vai ao erro anterior ou ao seguinte. O primeiro salto é para o mais recente. */
  const jump = (step: -1 | 1) => {
    const next = errors[jumpedAt < 0 ? errors.length - 1 : Math.min(errors.length - 1, Math.max(0, jumpedAt + step))];
    if (!next) return;
    pause(true);
    setJumped(next.id);
    setFocus(next.id);
  };
  const onShortcut = useEffectEvent((e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || view === "files" || document.querySelector("dialog[open]")) return;
    // Letras soltas são texto em um campo ou no terminal embaixo.
    if ((e.target as Element).closest?.("input:not([type=checkbox]), textarea, select, [contenteditable]")) return;
    if (e.key === "/") search.current?.focus();
    else if (isLines && e.key === "e") jump(-1);
    else if (isLines && e.key === "E") jump(1);
    else if (isLines && e.key === "p") pause(!frozen);
    else return;
    e.preventDefault();
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onShortcut(e);
    addEventListener("keydown", listener);
    return () => removeEventListener("keydown", listener);
  }, []);
  const saveButton = <button type="button" className="icon-button" title="Baixar as linhas mostradas" aria-label="Baixar as linhas mostradas" disabled={!shown.length} onClick={() => save(shown)}><Icon name="download" /></button>;
  const fullButton = <Toggle icon="expand" on={full} label={full ? "Sair da tela cheia (Esc)" : "Tela cheia"} onClick={() => setFull(!full)} />;
  const empty = !online ? "O log aparece quando o servidor se conectar." : filtering ? "Nenhuma linha com esses filtros." : "Nada no log ainda.";

  return (
    <section className="explorer" data-lines={isLines || undefined} data-full={full || undefined} data-nowrap={!wrap || undefined} style={{ "--name": `${widest}ch` } as CSSProperties}>
      <div className="log-head">
        <div className="toolbar">
          <Segmented label="Forma de ver" value={view} onChange={setView} options={VIEWS} />
          {view !== "files" && <label className="log-search">
            <Icon name="search" />
            <input ref={search} type="search" placeholder="Buscar, ou status:5xx, tempo:>500" aria-label="Buscar no log" title={SEARCH_HELP} autoComplete="off" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>}
          {view !== "files" && <div className="log-levels"><Segmented label="Nível" value={level} onChange={setLevel} options={{ all: "Tudo", warn: `Avisos e erros ${count(total("warn"))}`, error: `Erros ${count(total("error"))}` }} /></div>}
          {view !== "files" && <SavedFilters query={query} level={level} onPick={(filter) => { setQuery(filter.query); setLevel(filter.level); }} />}
          {!isLines && <div className="toolbar-end">{view !== "files" && saveButton}{fullButton}</div>}
        </div>
        {labels.size > 0 && <AppChips labels={labels} picked={apps} records={matching} onPick={setPicked} />}
        {(only || range || hiding.length > 0) && (
          <div className="filters" role="group" aria-label="Filtros ativos">
            {only && <Filter label="Só" onRemove={() => setOnly("")}>{only}</Filter>}
            {range && <Filter label="Das" onRemove={() => setRange(undefined)}>{`${clock(range.from)} às ${clock(range.to)}`}</Filter>}
            {hiding.map((s) => <Filter key={s} label="Escondendo" onRemove={() => setHidden(hidden.filter((h) => h !== s))}>{s}</Filter>)}
          </div>
        )}
        {(view === "patterns" || view === "routes") && <LogTimeline buckets={timeline(byLevel)} range={range} onPick={setRange} />}
      </div>
      {view === "files" ? <LogFiles targets={inFiles} labels={labels} /> : view === "patterns" ? !sums.length ? <Panel><Empty>{empty}</Empty></Panel>
        : <PatternTable patterns={sums} labels={labels} hidden={hidden} onOpen={(p) => { setOnly(p.signature); if (labels.size) setPicked([targetId(p)]); setLevel("all"); setView("lines"); }} onHide={(signature, on) => setHidden(on ? [...hidden, signature] : hidden.filter((h) => h !== signature))} />
        : view === "routes" ? !summary.length ? <Panel><Empty>Nenhuma chamada HTTP nas linhas que estão aqui.</Empty></Panel>
        : <RouteTable routes={summary} hidden={hidden} onOpen={(signature) => { setOnly(signature); setLevel("all"); setView("lines"); }} onHide={(signature, on) => setHidden(on ? [...hidden, signature] : hidden.filter((h) => h !== signature))} />
        : (
          <div className="log-window">
            <header className="log-bar">
              <span className="log-state" data-kind={!online ? "off" : frozen ? "wait" : "ok"}><i aria-hidden="true" />{!online ? "Desconectado" : frozen ? "Pausado" : "Ao vivo"}</span>
              {online && <LogPulse records={live} />}
              <span className="log-total">{shown.length === records.length ? plural(records.length, "linha", "linhas") : `${count(shown.length)} de ${plural(records.length, "linha", "linhas")}`}</span>
              <div className="toolbar-end">
                <span className="log-jump" role="group" aria-label="Erros">
                  <button type="button" className="icon-button" disabled={!errors.length || jumpedAt === 0} aria-label="Erro anterior" title="Erro anterior (E)" onClick={() => jump(-1)}><Icon name="up" /></button>
                  <span>{jumpedAt < 0 ? "Erros" : `${count(jumpedAt + 1)} de ${count(errors.length)}`}</span>
                  <button type="button" className="icon-button" disabled={jumpedAt < 0 || jumpedAt === errors.length - 1} aria-label="Próximo erro" title="Próximo erro (Shift E)" onClick={() => jump(1)}><Icon name="down" /></button>
                </span>
                <Toggle icon={frozen ? "start" : "pause"} on={frozen !== undefined} label={frozen ? "Voltar ao vivo (P)" : "Pausar (P)"} onClick={() => pause(!frozen)} />
                <Toggle icon="copy" on={join} label="Juntar as linhas repetidas" onClick={() => setJoin(!join)} />
                {view === "plain" && <Toggle icon="wrap" on={wrap} label="Quebrar as linhas longas" onClick={() => setWrap(!wrap)} />}
                {saveButton}
                {fullButton}
              </div>
            </header>
            <LogTimeline buckets={timeline(byLevel)} range={range} onPick={setRange} />
            <LogLines key={view} plain={view === "plain"} records={lines} labels={labels} terms={terms} empty={empty} filtering={filtering} paused={frozen !== undefined} news={frozen && newsSince(frozen, live)}
              focus={focus} onFocused={() => setFocus(undefined)} onPause={pause} onAround={showAround}
              onOnly={(r) => setOnly(r.signature)} onHide={(r) => { setHidden([...hidden, r.signature]); setOnly(""); }} />
          </div>
        )}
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
