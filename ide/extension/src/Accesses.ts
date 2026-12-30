import type * as vscode from "vscode";
import { authorityOf } from "./link.ts";
import { PanelAccess, type SavedAccess } from "./PanelAccess.ts";

/** Os servidores com um acesso guardado, para saber quais usam o mesmo. */
const KNOWN = "known-servers";

/** Os acessos guardados, um por servidor. */
export class Accesses {
  private readonly context: Pick<vscode.ExtensionContext, "secrets" | "globalState">;
  readonly agent: string;

  constructor(context: Pick<vscode.ExtensionContext, "secrets" | "globalState">, agent: string) {
    this.context = context;
    this.agent = agent;
  }

  async get(authority: string): Promise<PanelAccess | undefined> {
    const saved = await this.context.secrets.get(authority);
    return saved ? new PanelAccess(JSON.parse(saved) as SavedAccess, this.agent) : undefined;
  }

  /** O novo toma o lugar do antigo, que sai do painel. Uma janela já aberta volta com o novo. */
  async replace(authority: string, access: PanelAccess): Promise<void> {
    const previous = await this.get(authority);
    await this.context.secrets.store(authority, JSON.stringify(access.saved));
    const known = this.context.globalState.get<string[]>(KNOWN, []);
    if (!known.includes(authority)) await this.context.globalState.update(KNOWN, [...known, authority]);
    if (!previous || previous.saved.cookie === access.saved.cookie) return;
    // A janela de outro servidor pode estar com o mesmo.
    const others = await Promise.all(known.filter((other) => other !== authority).map((other) => this.get(other)));
    if (!others.some((other) => other?.saved.cookie === previous.saved.cookie)) await previous.close();
  }

  /** Usa em outro servidor do mesmo painel o acesso que já está aberto. Devolve o nome do servidor para o VS Code. */
  async share(from: PanelAccess, { id, name }: { id: string; name: string }): Promise<string> {
    const authority = authorityOf(from.saved.panel, id);
    await this.replace(authority, new PanelAccess({ ...from.saved, machineId: id, machineName: name }, this.agent));
    return authority;
  }
}
