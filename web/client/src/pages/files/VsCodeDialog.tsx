import { useState, type ReactNode } from "react";
import type { MachineInfo } from "@web/api.ts";
import { Dialog } from "@/components/Dialog.tsx";
import { Field, Form } from "@/components/Form.tsx";
import { EDITORS, guessSsh, LOCAL, parseSsh, seemsLocal, type EditorId } from "@/lib/vscode.ts";
import { usePanel } from "@/live/PanelContext.ts";

/** Como o computador de quem usa o painel chega ao servidor. Cada pessoa tem o seu jeito, então fica só neste navegador. */
export function VsCodeDialog({ machine, folder, editor, address, onSave, onClose }: { machine: MachineInfo; folder: string; editor: EditorId; address?: string; onSave: (editor: EditorId, address: string) => void; onClose: () => void }): ReactNode {
  const { machines } = usePanel();
  const here = seemsLocal(folder, /Windows/.test(navigator.userAgent), location.hostname, machines.length);
  // Um endereço que é o nome desta mesma máquina veio de um palpite errado.
  const [local, setLocal] = useState(address === LOCAL || (here && (!address || parseSsh(address)?.host === machine.hostname)));
  const guess = guessSsh(machine.terminal?.user, machine.hostname, location.hostname, machines.length);
  return (
    <Dialog title="Abrir no VS Code" onClose={onClose}>
      <p className="muted vscode-note">O projeto abre no editor do seu computador, com as suas extensões e o terminal dele, e o que você salva vai direto para {machine.name}.</p>
      <Form submit="Salvar e abrir" onSubmit={async (fields) => {
        const typed = local ? LOCAL : fields.address!.trim();
        if (!local && !parseSsh(typed)) throw new Error("Escreva como usuario@servidor ou usuario@servidor:porta.");
        onSave(fields.editor as EditorId, typed);
      }}>
        <label className="field">
          <span>Editor</span>
          <select name="editor" defaultValue={editor}>{Object.entries(EDITORS).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}</select>
        </label>
        <label className="setting switch"><span><b>O projeto está neste computador</b><small>Abre a pasta direto, sem SSH</small></span><input type="checkbox" role="switch" checked={local} onChange={(e) => setLocal(e.target.checked)} /></label>
        {!local && <Field label="Endereço SSH" name="address" maxLength={300} autoComplete="off" autoFocus defaultValue={address && address !== LOCAL ? address : guess} hint="O mesmo que você usa no comando ssh. Se a porta não for a 22, ponha no fim: usuario@servidor:2222" />}
        {!local && <p className="muted vscode-note">Precisa da extensão <b>Remote - SSH</b> no editor e do SSH liberado no servidor. O painel não vê a sua senha nem a sua chave.</p>}
      </Form>
    </Dialog>
  );
}
