import * as vscode from "vscode";
import type { Server } from "../Server.ts";
import { duration, gigabytes, percent } from "../shared/format.ts";
import { serverPath } from "../shared/paths.ts";
import { Tree, type Row } from "./Tree.ts";

/** A partir daqui o número merece atenção, e depois preocupa. */
const [HIGH, FULL] = [80, 90];

/** O computador onde os apps rodam. */
export class ServerView extends Tree {
  private readonly server: Server;

  constructor(server: Server) {
    super("pmx.server", [server.onDidChange]);
    this.server = server;
    this.decorate();
  }

  protected rows(): Row[] {
    const { id = "", system, version } = this.server.machine ?? {};
    if (!system) return [];
    const { cpuPercent, cpuModel, cores, memoryBytes, totalMemoryBytes, disks = [], uptimeMs, os, node } = system;
    const rows: Row[] = [
      use("cpu", "CPU", "chip", cpuPercent, `${cores} núcleos`, cpuModel),
      use("memory", "Memória", "circuit-board", share(memoryBytes, totalMemoryBytes), `${gigabytes(memoryBytes)} de ${gigabytes(totalMemoryBytes)}`),
      ...disks.map((disk) => use(`disk:${disk.name}`, disks.length > 1 ? `Disco ${disk.name}` : "Disco", "database", share(disk.usedBytes, disk.totalBytes), `${gigabytes(disk.totalBytes - disk.usedBytes)} livres`)),
      { id: "uptime", label: "Ligado há", description: duration(uptimeMs), iconPath: new vscode.ThemeIcon("clock"), tooltip: [os, `Node.js ${node}`, version && `PMX ${version}`].filter(Boolean).join("\n") },
    ];
    return rows.map((row) => ({ ...row, contextValue: "server", inPanel: serverPath(id) }));
  }

  protected override decorate(): void {
    this.view.description = this.server.machine?.name ?? "";
  }
}

const share = (part: number, whole: number): number => (part / Math.max(1, whole)) * 100;

function use(id: string, label: string, icon: string, value: number, detail: string, tooltip = `${label}: ${detail}`): Row {
  const color = value >= FULL ? "testing.iconFailed" : value >= HIGH ? "charts.yellow" : undefined;
  return { id, label, description: `${percent(value)} · ${detail}`, iconPath: new vscode.ThemeIcon(icon, color && new vscode.ThemeColor(color)), tooltip };
}
