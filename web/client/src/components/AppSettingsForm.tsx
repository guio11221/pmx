import { useState, type ReactNode } from "react";
import type { AppSettings } from "@pmx/protocol.ts";
import { canDo } from "@/lib/access.ts";
import type { PlacedApp } from "@/lib/target.ts";
import { usePanel } from "@/live/PanelContext.ts";
import { useAppControls } from "@/live/useAppControls.ts";

const MB = 1024 ** 2;

/** Os controles do app. O comando e as variáveis só mudam na própria máquina. */
export function AppSettingsForm(placed: PlacedApp): ReactNode {
  const { settings } = placed.app;
  if (!canDo(placed.machine, "manage", placed.app.key)) return <p className="muted">Seu acesso a este projeto não inclui mudar as configurações.</p>;
  if (!settings) return <p className="muted">{!placed.app.off ? "O PMX desta máquina é antigo, ou o app saiu da configuração. Atualize o PMX para mudar estas opções por aqui." : "O PMX está desligado neste servidor. As configurações voltam a aparecer quando ele abrir."}</p>;
  // Uma mudança feita na máquina aparece aqui, e depois de salvar o formulário parte do que ficou valendo.
  return <Form key={JSON.stringify(settings)} {...placed} settings={settings} />;
}

function Form({ settings, ...placed }: PlacedApp & { settings: AppSettings }): ReactNode {
  const { machine, app } = placed;
  const { manage, fail, notify } = usePanel();
  const { restart } = useAppControls();
  const oldMemory = app.maxMemoryBytes ? String(Math.round(app.maxMemoryBytes / MB)) : "";
  const [draft, setDraft] = useState({ ...settings, port: String(settings.port ?? ""), health: settings.health ?? "", restartAt: settings.restartAt ?? "", memory: oldMemory });
  const [saving, setSaving] = useState(false);
  const set = (change: Partial<typeof draft>) => setDraft({ ...draft, ...change });

  const next: AppSettings = {
    autorestart: draft.autorestart,
    metrics: draft.metrics,
    port: draft.port ? Number(draft.port) : undefined,
    health: draft.health.trim() || undefined,
    // Sem mudança, fica como a pessoa escreveu no arquivo, como "1G".
    maxMemory: draft.memory === oldMemory ? settings.maxMemory : draft.memory ? `${draft.memory}M` : undefined,
    restartAt: draft.restartAt || undefined,
  };
  const changed = (Object.keys({ ...settings, ...next }) as Array<keyof AppSettings>).some((name) => settings[name] !== next[name]);
  const needsRestart = app.status === "online" && (settings.port !== next.port || settings.metrics !== next.metrics);
  const save = async (andRestart: boolean) => {
    setSaving(true);
    const { errors } = await manage(machine.id, app.key, { type: "settings", settings: next });
    setSaving(false);
    if (errors.length) return fail(errors.join("\n"));
    notify("Configurações salvas");
    if (andRestart) restart([placed]);
  };
  return (
    <form className="settings" onSubmit={(e) => { e.preventDefault(); void save(false); }}>
      <Switch label="Reiniciar se cair" note="Até 5 vezes seguidas, com uma espera maior a cada vez" checked={draft.autorestart} onChange={(autorestart) => set({ autorestart })} />
      <label className="setting"><span><b>Limite de memória</b><small>Reinicia o app se ele passar disto. Vazio desliga</small></span>
        <span className="with-unit"><input type="number" min={1} step={1} value={draft.memory} placeholder="sem limite" onChange={(e) => set({ memory: e.target.value })} />MB</span></label>
      <label className="setting"><span><b>Reinício diário</b><small>No horário do servidor, se o app estiver rodando</small></span>
        <input type="time" value={draft.restartAt} onChange={(e) => set({ restartAt: e.target.value })} /></label>
      <label className="setting"><span><b>Porta</b><small>Conferida antes de iniciar e enviada ao app como PORT</small></span>
        <input type="number" min={1} max={65535} value={draft.port} placeholder="nenhuma" onChange={(e) => set({ port: e.target.value })} /></label>
      <label className="setting"><span><b>Checagem de saúde</b><small>Caminho que deve responder, como /health. Precisa da porta</small></span>
        <input value={draft.health} placeholder="desligada" spellCheck={false} onChange={(e) => set({ health: e.target.value })} /></label>
      <Switch label="Métricas e ações" note="Mede o app por dentro, se ele for Node.js" checked={draft.metrics} onChange={(metrics) => set({ metrics })} />
      <p className="muted">Fica gravado na configuração do projeto, no servidor.{needsRestart && " A porta e as métricas só mudam quando o app reiniciar."}</p>
      <div className="buttons">
        <button type="submit" className="primary" disabled={!changed || saving}>{saving ? "Salvando…" : "Salvar"}</button>
        {needsRestart && <button type="button" disabled={saving} onClick={() => void save(true)}>Salvar e reiniciar</button>}
        {changed && !saving && <button type="reset" onClick={() => setDraft({ ...settings, port: String(settings.port ?? ""), health: settings.health ?? "", restartAt: settings.restartAt ?? "", memory: oldMemory })}>Desfazer</button>}
      </div>
    </form>
  );
}

function Switch({ label, note, checked, onChange }: { label: string; note: string; checked: boolean; onChange: (on: boolean) => void }): ReactNode {
  return <label className="setting switch"><span><b>{label}</b><small>{note}</small></span><input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} /></label>;
}
