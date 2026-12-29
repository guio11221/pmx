import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { AlertSettings } from "@web/api.ts";
import { PageHead } from "@/components/PageHead.tsx";
import { Section, Waiting } from "@/components/Panel.tsx";
import { api } from "@/lib/api.ts";
import { useApi } from "@/lib/useApi.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { LimitsPanel } from "./LimitsPanel.tsx";

const CHOICES: Array<{ name: "crashed" | "gaveUp" | "unhealthy" | "issue" | "outdated" | "release" | "offline"; label: string; hint: string }> = [
  { name: "crashed", label: "Reinício automático", hint: "Um app caiu e o PMX o reiniciou." },
  { name: "gaveUp", label: "App parado por erro", hint: "Um app não iniciou, ou caiu tantas vezes que o PMX desistiu." },
  { name: "unhealthy", label: "App sem resposta", hint: "A checagem de saúde do app falhou." },
  { name: "issue", label: "Erro novo", hint: "Um erro apareceu pela primeira vez, ou voltou depois de resolvido." },
  { name: "outdated", label: "Projeto desatualizado", hint: "Chegaram commits novos no GitHub de um projeto." },
  { name: "release", label: "Atualização com problema", hint: "Os apps pioraram nos 10 minutos depois de sincronizar." },
  { name: "offline", label: "Servidor desconectado", hint: "O painel ficou sem notícia do servidor." },
];

export function AlertsPage(): ReactNode {
  const { notify, fail } = usePanel();
  const { data, problem } = useApi<AlertSettings>("/api/alerts");
  const [settings, setSettings] = useState<AlertSettings>();
  const [saving, setSaving] = useState(false);
  // Só na chegada: uma atualização depois apagaria o que a pessoa está mudando.
  useEffect(() => setSettings((old) => old ?? data), [data]);
  if (!settings) return <Waiting problem={problem} />;

  const change = (part: Partial<AlertSettings>) => setSettings({ ...settings, ...part });
  const run = (action: () => Promise<string>) => {
    setSaving(true);
    action().then(notify, (e: Error) => fail(e.message)).finally(() => setSaving(false));
  };
  const save = async () => setSettings(await api<AlertSettings>("PUT", "/api/alerts", { ...settings, webhookUrl: settings.webhookUrl || undefined }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    run(async () => { await save(); return "Avisos salvos"; });
  };
  const test = () => run(async () => { await save(); await api("POST", "/api/alerts/test"); return "Teste enviado. Confira se chegou."; });

  return (
    <>
      <form onSubmit={submit}>
        <PageHead title="Avisos" note="Uma mensagem no Slack, no Discord ou onde você quiser quando algo der errado">
          <button type="button" disabled={!settings.webhookUrl || saving} onClick={test}>Salvar e testar</button>
          <button type="submit" className="primary" disabled={saving}>Salvar</button>
        </PageHead>
        <Section title="Para onde" note="Funciona com Slack, Discord e qualquer endereço que receba JSON. Sem ele, nenhum aviso é enviado.">
          <label className="field">
            <span>Endereço do webhook</span>
            <input type="url" placeholder="https://hooks.slack.com/services/…" autoComplete="off" value={settings.webhookUrl ?? ""} onChange={(e) => change({ webhookUrl: e.target.value })} />
          </label>
        </Section>
        <Section title="O que avisar" note="O mesmo aviso não se repete em menos de 5 minutos. A mensagem inclui o nome do servidor, o app e o texto do erro. Limites de consumo e backups que falham sempre avisam.">
          <div className="settings">
            {CHOICES.map(({ name, label, hint }) => (
              <label key={name} className="setting switch">
                <span><b>{label}</b><small>{hint}</small></span>
                <input type="checkbox" role="switch" checked={settings[name]} onChange={(e) => change({ [name]: e.target.checked })} />
              </label>
            ))}
            <label className="setting">
              <span><b>Espera pelo servidor</b><small>Quanto tempo sem notícia até avisar que ele caiu</small></span>
              <span className="with-unit"><input type="number" min={30} max={86400} required disabled={!settings.offline} value={settings.offlineSeconds || ""} onChange={(e) => change({ offlineSeconds: Number(e.target.value) })} />segundos</span>
            </label>
          </div>
        </Section>
      </form>
      <LimitsPanel />
    </>
  );
}
