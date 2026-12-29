import { useEffect, useState, type ReactNode } from "react";
import type { LogLimits, LogLimitsInfo } from "@pmx/link.ts";
import type { LogTarget } from "@web/api.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { Form } from "@/components/Form.tsx";
import { Waiting } from "@/components/Panel.tsx";
import { bytes } from "@/lib/files.ts";
import { plural, splitKey } from "@/lib/format.ts";
import { usePanel } from "@/live/PanelContext.ts";

const FIELDS: Record<keyof LogLimits, { label: string; max: number; hint: string }> = {
  megabytes: { label: "Tamanho de cada arquivo, em MB", max: 500, hint: "Ao passar disso, ele vira uma cópia e recomeça vazio." },
  copies: { label: "Cópias antigas", max: 20, hint: "Quantas ficam, da saída normal e dos erros." },
  days: { label: "Dias que uma cópia fica guardada", max: 365, hint: "As linhas podem durar um pouco mais, porque só um arquivo inteiro é apagado." },
};
const NAMES = Object.keys(FIELDS) as Array<keyof LogLimits>;

/** Quanto guardar dos logs destes apps. */
export function LimitsDialog({ targets, onClose }: { targets: LogTarget[]; onClose: () => void }): ReactNode {
  const { manage, notify } = usePanel();
  const [limits, setLimits] = useState<LogLimits>();
  const [mixed, setMixed] = useState(false);
  const [old, setOld] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [wanted] = useState(targets);
  useEffect(() => {
    void Promise.all(wanted.map(async ({ machineId, key }) => {
      const { errors, output } = await manage(machineId, key, { type: "log-limits" });
      if (errors.length || output === undefined) throw new Error(errors[0] ?? "O servidor não respondeu.");
      return JSON.parse(output) as LogLimitsInfo;
    })).then((all) => {
      const [first] = all;
      setLimits({ megabytes: first!.megabytes, copies: first!.copies, days: first!.days });
      setMixed(all.some((one) => NAMES.some((name) => one[name] !== first![name])));
      setOld(all.some((one) => !one.applied));
    }).catch((e: Error) => setProblem(e.message));
  }, [wanted]);
  const save = async () => {
    const results = await Promise.all(wanted.map(async ({ machineId, key }) => (await manage(machineId, key, { type: "set-log-limits", limits: limits! })).errors.map((e) => `${key}: ${e}`)));
    if (results.flat().length) throw new Error(results.flat().join("\n"));
    notify("Limites dos logs guardados");
    onClose();
  };
  const most = limits && limits.megabytes * (limits.copies + 1) * 2 * 1024 ** 2;
  return (
    <Dialog title={`Quanto guardar de ${wanted.length === 1 ? splitKey(wanted[0]!.key).name : plural(wanted.length, "app", "apps")}`} onClose={onClose}>
      {!limits ? <Waiting problem={problem} /> : (
        <Form submit="Guardar" onSubmit={save}>
          {mixed && <p className="muted">Estes apps têm limites diferentes. Guardar deixa todos iguais.</p>}
          {NAMES.map((name) => (
            <label key={name} className="field">
              <span>{FIELDS[name].label}</span>
              <input type="number" required min={1} max={FIELDS[name].max} step={1} value={limits[name] || ""} onChange={(e) => setLimits({ ...limits, [name]: Math.floor(e.target.valueAsNumber) || 0 })} />
              <small>{FIELDS[name].hint}</small>
            </label>
          ))}
          <p>Cada app ocupa até <b>{bytes(most!)}</b>. Diminuir apaga, em até uma hora, as cópias que passarem do limite.</p>
          {old && <p className="problem">O PMX destes apps foi atualizado, mas o daemon antigo continua no ar e ainda não segue estes limites. Eles passam a valer depois de <code>pmx kill</code> e <code>pmx start all</code>, que param os apps por alguns segundos.</p>}
        </Form>
      )}
    </Dialog>
  );
}
