import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { MAX_LIMIT_MINUTES, type LimitMetric, type LimitRule } from "@web/api.ts";
import { Icon } from "@/components/Icon.tsx";
import { Section, Waiting } from "@/components/Panel.tsx";
import { api } from "@/lib/api.ts";
import { shortKey } from "@/lib/format.ts";
import { LIMITS } from "@/lib/limits.ts";
import { placedApps, targetId, targetOf } from "@/lib/target.ts";
import { useApi } from "@/lib/useApi.ts";
import { usePanel } from "@/live/PanelContext.ts";

const METRICS = Object.keys(LIMITS) as LimitMetric[];
const SUGGESTED: LimitRule[] = [
  { metric: "cpu", max: 80, minutes: 5 },
  { metric: "latency", max: 2000, minutes: 5 },
  { metric: "errors", max: 20, minutes: 10 },
];
const idOf = ({ metric, machineId, key }: LimitRule) => `${metric} ${machineId ?? ""} ${key ?? ""}`;

/** Os limites de consumo. Cada mudança é salva na hora. */
export function LimitsPanel(): ReactNode {
  const { machines, notify, fail } = usePanel();
  const { data, problem } = useApi<LimitRule[]>("/api/limits");
  const [rules, setRules] = useState<LimitRule[]>();
  const [metric, setMetric] = useState<LimitMetric>("cpu");
  const [max, setMax] = useState("80");
  const [minutes, setMinutes] = useState("5");
  const [app, setApp] = useState("");
  const [saving, setSaving] = useState(false);
  // Só na chegada: uma busca feita antes de salvar traria a lista antiga de volta.
  useEffect(() => setRules((old) => old ?? data), [data]);
  if (!rules) return <Section title="Limites de consumo"><Waiting problem={problem} /></Section>;

  const apps = placedApps(machines);
  const save = async (next: LimitRule[], done: string) => {
    setSaving(true);
    try {
      setRules(await api<LimitRule[]>("PUT", "/api/limits", next));
      notify(done);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const add = (event: FormEvent) => {
    event.preventDefault();
    const target = apps.map(targetOf).find((t) => targetId(t) === app);
    const rule: LimitRule = { metric, max: Number(max), minutes: Number(minutes), ...target };
    const replaced = rules.some((r) => idOf(r) === idOf(rule));
    void save([...rules.filter((r) => idOf(r) !== idOf(rule)), rule], replaced ? "Limite alterado" : "Limite criado");
  };
  const nameOf = (rule: LimitRule) => (rule.key ? `${shortKey(rule.key)}${machines.length > 1 ? ` em ${machines.find((m) => m.id === rule.machineId)?.name ?? "?"}` : ""}` : "Todos os apps");
  return (
    <Section title="Limites de consumo" note="Avisa quando um app passa do limite, e quando volta ao normal. CPU, memória e resposta valem pela média do período, e os erros são somados. O limite de um app vale no lugar do geral. Cada mudança é salva na hora.">
      {rules.length > 0 ? (
        <ul className="limits">
          {rules.map((rule) => (
            <li key={idOf(rule)}>
              <span><b>{nameOf(rule)}</b><small>{LIMITS[rule.metric].label} acima de {LIMITS[rule.metric].format(rule.max)} em {rule.minutes} min</small></span>
              <button type="button" className="icon-button" disabled={saving} title="Apagar limite" aria-label={`Apagar o limite de ${LIMITS[rule.metric].label} de ${nameOf(rule)}`}
                onClick={() => void save(rules.filter((r) => r !== rule), "Limite apagado")}><Icon name="trash" /></button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="buttons"><button type="button" disabled={saving} onClick={() => void save(SUGGESTED, "Limites criados")}>Usar os sugeridos</button><span className="muted suggestion">CPU acima de 80%, resposta acima de 2 s e mais de 20 erros em 10 min</span></div>
      )}
      <form className="limit-form" onSubmit={add}>
        <label className="field"><span>App</span>
          <select value={app} onChange={(e) => setApp(e.target.value)}>
            <option value="">Todos os apps</option>
            {apps.map((placed) => { const id = targetId(targetOf(placed)); return <option key={id} value={id}>{shortKey(placed.app.key)}{machines.length > 1 ? ` em ${placed.machine.name}` : ""}</option>; })}
          </select>
        </label>
        <label className="field"><span>Medida</span>
          <select value={metric} onChange={(e) => { setMetric(e.target.value as LimitMetric); setMax(""); }}>{METRICS.map((id) => <option key={id} value={id}>{LIMITS[id].label}</option>)}</select>
        </label>
        <label className="field"><span>Acima de ({LIMITS[metric].unit})</span><input type="number" required min={0} max={LIMITS[metric].highest} step="any" value={max} onChange={(e) => setMax(e.target.value)} /></label>
        <label className="field"><span>Período (min)</span><input type="number" required min={1} max={MAX_LIMIT_MINUTES} value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>
        <button type="submit" disabled={saving}><Icon name="plus" />Salvar limite</button>
      </form>
    </Section>
  );
}
