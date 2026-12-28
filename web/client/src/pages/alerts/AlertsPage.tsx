import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { AlertSettings } from "@web/api.ts";
import { PageHead } from "@/components/PageHead.tsx";
import { Panel, Waiting } from "@/components/Panel.tsx";
import { api } from "@/lib/api.ts";
import { useApi } from "@/lib/useApi.ts";
import { LimitsPanel } from "./LimitsPanel.tsx";

const CHOICES: Array<{ name: "crashed" | "gaveUp" | "unhealthy" | "issue" | "outdated" | "offline"; label: string; hint: string }> = [
  { name: "crashed", label: "Reinício automático", hint: "Um app caiu e o PMX o reiniciou." },
  { name: "gaveUp", label: "App parado por erro", hint: "Um app não iniciou, ou caiu tantas vezes que o PMX desistiu." },
  { name: "unhealthy", label: "App sem resposta", hint: "A checagem de saúde do app falhou." },
  { name: "issue", label: "Erro novo", hint: "Um erro apareceu pela primeira vez, ou voltou depois de resolvido." },
  { name: "outdated", label: "Projeto desatualizado", hint: "Chegaram commits novos no GitHub de um projeto." },
  { name: "offline", label: "Servidor desconectado", hint: "O painel ficou sem notícia do servidor." },
];

export function AlertsPage(): ReactNode {
  const { data, problem } = useApi<AlertSettings>("/api/alerts");
  const [settings, setSettings] = useState<AlertSettings>();
  const [message, setMessage] = useState<{ text: string; bad?: boolean }>();
  // Só na chegada: uma atualização depois apagaria o que a pessoa está mudando.
  useEffect(() => setSettings((old) => old ?? data), [data]);
  if (!settings) return <Panel><Waiting problem={problem} /></Panel>;

  const change = (part: Partial<AlertSettings>) => {
    setSettings({ ...settings, ...part });
    setMessage(undefined);
  };
  const run = (action: () => Promise<string>) => {
    setMessage(undefined);
    action().then((text) => setMessage({ text }), (e: Error) => setMessage({ text: e.message, bad: true }));
  };
  const save = async () => setSettings(await api<AlertSettings>("PUT", "/api/alerts", { ...settings, webhookUrl: settings.webhookUrl || undefined }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    run(async () => { await save(); return "Avisos salvos."; });
  };
  const test = () => run(async () => { await save(); await api("POST", "/api/alerts/test"); return "Teste enviado. Confira se chegou."; });

  return (
    <>
    <form onSubmit={submit}>
      <PageHead icon="alerts" title="Avisos" note="Uma mensagem no Slack, no Discord ou onde você quiser quando algo der errado" />
      <div className="two">
        <Panel title="O que avisar">
          {CHOICES.map(({ name, label, hint }) => (
            <label key={name} className="switch">
              <input type="checkbox" role="switch" checked={settings[name]} onChange={(e) => change({ [name]: e.target.checked })} />
              <span><b>{label}</b><small>{hint}</small></span>
            </label>
          ))}
          <label className="field">
            <span>Segundos até avisar que o servidor caiu</span>
            <input type="number" min={30} max={86400} required disabled={!settings.offline} value={settings.offlineSeconds || ""} onChange={(e) => change({ offlineSeconds: Number(e.target.value) })} />
          </label>
        </Panel>
        <Panel title="Para onde">
          <label className="field">
            <span>Endereço do webhook</span>
            <input type="url" placeholder="https://hooks.slack.com/services/…" autoComplete="off" value={settings.webhookUrl ?? ""} onChange={(e) => change({ webhookUrl: e.target.value })} />
            <small>Funciona com Slack, Discord e qualquer endereço que receba JSON. Sem ele, nenhum aviso é enviado.</small>
          </label>
          <p className="muted">O mesmo aviso não se repete em menos de 5 minutos. A mensagem inclui o nome do servidor, o app e o texto do erro.</p>
          {message && <p role="status" className={message.bad ? "problem" : ""}>{message.text}</p>}
          <div className="buttons">
            <button type="submit" className="primary">Salvar</button>
            <button type="button" disabled={!settings.webhookUrl} onClick={test}>Salvar e testar</button>
          </div>
        </Panel>
      </div>
    </form>
    <LimitsPanel />
    </>
  );
}
