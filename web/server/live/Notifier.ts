import type { LinkDatabase, LinkRepo } from "../../../src/shared/link.ts";
import type { AppEvent } from "../../../src/shared/protocol.ts";
import type { AlertSettings, LimitMetric, OverLimit, ReleaseInfo } from "../../shared/api.ts";
import type { Database } from "../database.ts";
import type { Issue, Machine } from "../generated/client.ts";
import type { LimitChanges } from "./LimitWatcher.ts";

/** O mesmo aviso não se repete antes disso: um app que cai sem parar geraria uma enxurrada. */
const REPEAT_MS = 5 * 60_000;
const SEND_TIMEOUT_MS = 10_000;
/** Ao reconectar chegam eventos antigos, que já não são notícia. */
const NEWS_MS = 10 * 60_000;
const MAX_LENGTH = 1500;

const EVENTS: Partial<Record<AppEvent["type"], { setting: "crashed" | "gaveUp" | "unhealthy"; text: string }>> = {
  crashed: { setting: "crashed", text: "caiu e será reiniciado" },
  "gave-up": { setting: "gaveUp", text: "caiu demais e ficou parado" },
  failed: { setting: "gaveUp", text: "não iniciou" },
  unhealthy: { setting: "unhealthy", text: "parou de responder" },
};

const round = (value: number): string => value.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const LIMITS: Record<LimitMetric, { name: string; format: (value: number) => string }> = {
  cpu: { name: "CPU", format: (value) => `${round(value)}%` },
  memory: { name: "Memória", format: (value) => `${Math.round(value).toLocaleString("pt-BR")} MB` },
  latency: { name: "Tempo de resposta p95", format: (value) => `${Math.round(value).toLocaleString("pt-BR")} ms` },
  errors: { name: "Erros", format: round },
};

export const DEFAULT_ALERTS: AlertSettings = { crashed: true, gaveUp: true, unhealthy: true, issue: true, offline: true, outdated: true, release: true, offlineSeconds: 120 };

type OwnedMachine = Pick<Machine, "id" | "name" | "userId">;

/** Avisa sobre problemas no Slack, no Discord ou em um endereço seu. */
export class Notifier {
  private readonly db: Database;
  private readonly onError: (error: unknown) => void;
  private readonly sentAt = new Map<string, number>();
  private readonly offlineTimers = new Map<string, NodeJS.Timeout>();
  /** Máquinas cuja queda foi avisada, para avisar também a volta. */
  private readonly reportedOffline = new Set<string>();

  constructor(db: Database, onError: (error: unknown) => void) {
    this.db = db;
    this.onError = onError;
  }

  events(machine: OwnedMachine, events: AppEvent[], now: number): void {
    for (const { app, type, at, detail } of events) {
      const event = EVENTS[type];
      if (!event || at < now - NEWS_MS) continue;
      this.notify(machine, event.setting, `${app} ${type}`, `${app} ${event.text}${detail ? `: ${detail}` : ""}`);
    }
  }

  /** `app`: "projeto/app". */
  issues(machine: OwnedMachine, issues: Array<Pick<Issue, "id" | "title" | "source"> & { app: string }>): void {
    for (const { id, app, title, source } of issues) this.notify(machine, "issue", id, `Erro novo em ${app}: ${title}${source ? ` (${source})` : ""}`);
  }

  limits(machine: OwnedMachine, { passed, cleared }: LimitChanges): void {
    const describe = ({ key, metric, value, max, minutes }: OverLimit, result: string) => {
      const { name, format } = LIMITS[metric];
      return `${key} ${result}. ${name}: ${format(value)} ${metric === "errors" ? "em" : "de média em"} ${minutes} min, com limite de ${format(max)}`;
    };
    // Quem não quer este aviso apaga o limite, então não há outra chave para desligá-lo.
    for (const over of passed) this.notify(machine, undefined, `limit ${over.key} ${over.metric}`, describe(over, "passou do limite"));
    for (const over of cleared) this.notify(machine, undefined, `normal ${over.key} ${over.metric}`, describe(over, "voltou ao normal"));
  }

  /** Só os commits que chegaram agora: os que já estavam lá aparecem no painel. */
  repos(machine: OwnedMachine, old: LinkRepo[], now: LinkRepo[]): void {
    for (const { root, apps, branch, behind, incoming, release } of now) {
      if (release?.held) continue; // A pessoa acabou de tirar estes daqui.
      const before = old.find((r) => r.root === root);
      const newest = incoming[0];
      // Sem `checkedAt`, o PMX ainda não tinha perguntado ao repositório.
      if (!newest || !before?.checkedAt || before.incoming[0]?.id === newest.id || behind <= before.behind) continue;
      this.notify(machine, "outdated", `repo ${root} ${newest.id}`, `${projectsOf(apps)}: ${behind === 1 ? "1 commit novo" : `${behind} commits novos`} em ${branch} para sincronizar. Último: ${newest.title} (${newest.author})`);
    }
  }

  /** Um backup do horário que não deu certo. Ninguém está olhando a essa hora, então não há como desligar só este aviso. */
  databases(machine: OwnedMachine, old: LinkDatabase[] | undefined, now: LinkDatabase[], at: number): void {
    for (const { id, name, last } of now) {
      if (!last?.auto || !last.problem || last.retrying || last.at < at - NEWS_MS || old?.find((db) => db.id === id)?.last?.at === last.at) continue;
      this.notify(machine, undefined, `backup ${id} ${last.at}`, `O backup do banco ${name} não deu certo: ${last.problem}`);
    }
  }

  release(machine: OwnedMachine, { id, apps, from, to, reasons }: ReleaseInfo): void {
    this.notify(machine, "release", `release ${id}`, `${projectsOf(apps)} piorou depois da atualização para ${to.id} (${to.title}): ${reasons.join("; ")}. Pelo painel, dá para voltar à versão ${from.id}`);
  }

  online(machine: OwnedMachine): void {
    clearTimeout(this.offlineTimers.get(machine.id));
    this.offlineTimers.delete(machine.id);
    if (this.reportedOffline.delete(machine.id)) this.notify(machine, "offline", "online", "O servidor voltou a se conectar");
  }

  /** Só avisa se a máquina não voltar no tempo escolhido. */
  async offline(machine: OwnedMachine): Promise<void> {
    const { offline, offlineSeconds } = await this.settings(machine.userId);
    if (!offline) return;
    clearTimeout(this.offlineTimers.get(machine.id));
    const timer = setTimeout(async () => {
      this.offlineTimers.delete(machine.id);
      const exists = await this.db.machine.count({ where: { id: machine.id } }).catch(() => 0);
      if (!exists) return; // Foi removida do painel, e não é um problema.
      this.reportedOffline.add(machine.id);
      this.notify(machine, "offline", "offline", `O servidor está desconectado há mais de ${offlineSeconds} segundos`);
    }, offlineSeconds * 1000);
    this.offlineTimers.set(machine.id, timer);
  }

  /** A máquina saiu do painel. */
  forget(machineId: string): void {
    clearTimeout(this.offlineTimers.get(machineId));
    this.offlineTimers.delete(machineId);
    this.reportedOffline.delete(machineId);
  }

  close(): void {
    this.offlineTimers.forEach(clearTimeout);
  }

  async settings(userId: string): Promise<AlertSettings> {
    const saved = await this.db.alerts.findUnique({ where: { userId }, omit: { userId: true } });
    return saved ? { ...saved, webhookUrl: saved.webhookUrl ?? undefined } : DEFAULT_ALERTS;
  }

  private notify(machine: OwnedMachine, setting: keyof typeof DEFAULT_ALERTS | undefined, id: string, text: string): void {
    const key = `${machine.id} ${id}`;
    const now = Date.now();
    if (now - (this.sentAt.get(key) ?? 0) < REPEAT_MS) return;
    for (const [old, at] of this.sentAt) if (now - at > REPEAT_MS) this.sentAt.delete(old);
    this.sentAt.set(key, now);
    void this.settings(machine.userId)
      .then((settings) => ((!setting || settings[setting]) && settings.webhookUrl ? sendWebhook(settings.webhookUrl, `[${machine.name}] ${text}`) : undefined))
      .catch(this.onError);
  }
}

const projectsOf = (apps: string[]): string => [...new Set(apps.map((key) => key.split("/")[0]))].join(", ");

/** Slack e Discord esperam campos diferentes. Os outros recebem os dois e usam o que quiserem. */
export async function sendWebhook(url: string, message: string): Promise<void> {
  const text = message.slice(0, MAX_LENGTH);
  const { hostname } = new URL(url);
  const forSlack = text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  // O texto vem do log dos apps: sem isto, um "@everyone" nele chamaria todo mundo.
  const discord = { content: text, allowed_mentions: { parse: [] } };
  const body = hostname === "hooks.slack.com" ? { text: forSlack } : /(^|\.)discord(app)?\.com$/.test(hostname) ? discord : { text, ...discord };
  let status: number;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    await response.body?.cancel();
    status = response.status;
  } catch {
    throw new Error(`Aviso não entregue: sem resposta de ${hostname}.`); // Sem o endereço inteiro, que é um segredo.
  }
  if (status < 200 || status > 299) throw new Error(`Aviso não entregue: ${hostname} respondeu ${status}.`);
}
