import * as vscode from "vscode";
import type { Kind } from "../shared/appStatus.ts";

const ICONS: Record<Kind, [icon: string, color: string]> = {
  ok: ["circle-filled", "testing.iconPassed"],
  wait: ["sync", "charts.yellow"],
  bad: ["error", "testing.iconFailed"],
  off: ["circle-outline", "disabledForeground"],
};
export const iconOf = (kind: Kind): vscode.ThemeIcon => new vscode.ThemeIcon(ICONS[kind][0], new vscode.ThemeColor(ICONS[kind][1]));
export const SPIN = new vscode.ThemeIcon("loading~spin");

export interface Row extends Omit<vscode.TreeItem, "label" | "id" | "command"> {
  /** Não muda enquanto for a mesma coisa, para a lista não perder o que estava aberto e escolhido. */
  id: string;
  label: string;
  /** Um comando com esta linha como argumento, ao clicar nela. */
  click?: string;
  /** A tela do painel que mostra a mesma coisa. */
  inPanel?: string;
  rows?: Row[];
  isOpen?: boolean;
}

/** Uma lista da aba do PMX, refeita a cada notícia do servidor. */
export abstract class Tree<R extends Row = Row> implements vscode.TreeDataProvider<R>, vscode.Disposable {
  protected readonly view: vscode.TreeView<R>;
  protected readonly owned: vscode.Disposable[] = [];
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;

  constructor(id: string, sources: Array<vscode.Event<void>>) {
    this.view = vscode.window.createTreeView(id, { treeDataProvider: this });
    for (const source of sources) this.owned.push(source(() => this.refresh()));
  }

  /** As linhas de cima. */
  protected abstract rows(): R[];

  /** O que muda em volta da lista. */
  protected decorate(): void {}

  protected refresh(): void {
    this.decorate();
    this.changed.fire();
  }

  getChildren(row?: R): R[] {
    return row ? ((row.rows ?? []) as R[]) : this.rows();
  }

  getTreeItem(row: R): vscode.TreeItem {
    const { label, click, inPanel: _, rows, isOpen, ...rest } = row;
    const state = !rows?.length ? vscode.TreeItemCollapsibleState.None : isOpen ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed;
    const item = Object.assign(new vscode.TreeItem(label, state), rest);
    if (typeof rest.description === "string") item.accessibilityInformation ??= { label: `${label}, ${rest.description}` };
    if (click) item.command = { command: click, title: label, arguments: [row] };
    return item;
  }

  protected command(id: string, run: (row: R | undefined) => unknown): void {
    this.owned.push(vscode.commands.registerCommand(id, run));
  }

  dispose(): void {
    for (const each of [this.view, this.changed, ...this.owned]) each.dispose();
  }
}

/** Faz algo que pode falhar, e conta o motivo. */
export const orTell = (work: Promise<unknown>): void => void work.catch((e: Error) => vscode.window.showErrorMessage(e.message));
