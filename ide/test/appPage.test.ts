import assert from "node:assert/strict";
import { test } from "node:test";
import type { IssueDetail, IssueInfo, MachineInfo, PanelApp } from "../../web/shared/api.ts";
import { appSections, type AppScene } from "../extension/src/appPage.ts";
import { describeIssue, issueText } from "../extension/src/issues.ts";

const now = Date.now();
const app = (more: Partial<PanelApp> = {}): PanelApp => ({ id: 1, key: "loja/api", status: "online", ports: [3000], cpuPercent: 2, memoryBytes: 57 * 1024 * 1024, startedAt: now - 60_000, restarts: 1, peakMemoryBytes: 0, processes: [], cwd: "/srv/loja", samples: [1, 40, 5].map((cpuPercent, i) => ({ at: now - 10_000 + i * 5000, cpuPercent, memoryBytes: 50 * 1024 * 1024 })), ...more });
const issue = (more: Partial<IssueInfo> = {}): IssueInfo => ({ id: "i1", machineId: "m1", key: "loja/api", kind: "error", title: "TypeError: x", source: "/srv/loja/src/pedido.js:5", status: "open", count: 14, firstSeenAt: now, lastSeenAt: now, hours: [], ...more });
const machine = (apps: PanelApp[], more: Partial<MachineInfo> = {}) => ({ id: "m1", name: "vps", now, apps, events: [], ...more }) as unknown as MachineInfo;
const draw = (scene: Partial<AppScene>) => Object.fromEntries(appSections({ key: "loja/api", machine: machine([app()]), issues: [], ...scene }).map(({ id, html }) => [id, html]));

test("página do app: nada do que vem do servidor vira código", () => {
  const evil = `<img src=x onerror="alert(1)">'&`;
  const inside = { pid: 1, node: "24", heapUsedBytes: 1, heapTotalBytes: 2, loopDelayMs: 0, loopDelayP95Ms: 0, samples: [], actions: [evil], metrics: [{ name: evil, value: evil, unit: evil }] };
  const process = { pid: 7, name: evil, memoryBytes: 1 };
  const events = [{ app: "loja/api", at: now, type: evil, detail: evil }, { app: "loja/api", at: now, type: "crashed", detail: evil }] as MachineInfo["events"];
  const bad = app({ error: evil, command: evil, cwd: evil, inside, processes: [process] });
  const parts = draw({ machine: machine([bad], { name: evil, events }), issues: [issue({ title: evil, source: `/srv/${evil}/a.js:1`, id: evil })], problem: evil, busy: evil });
  for (const [id, html] of Object.entries(parts)) assert.ok(!html.includes("<img") && !html.includes(`"alert`), id);
  assert.equal(Object.values(parts).join("").includes("&#60;img"), true);
});

test("página do app: os botões seguem a situação, e um pedido em andamento não se repete", () => {
  assert.match(draw({}).head!, /restart.*stop.*site.*log/s);
  assert.match(draw({ busy: "reiniciando" }).head!, /data-act="restart" data-value="" disabled/);
  const stopped = draw({ machine: machine([app({ status: "stopped" })]) });
  assert.match(stopped.head!, /data-act="start"/);
  assert.ok(!/data-act="(stop|site)"/.test(stopped.head!));
  assert.equal(stopped.charts, "", "sem rodar não há o que medir");
  assert.ok(!/data-act="(start|restart)"/.test(draw({ machine: machine([app({ off: true })]) }).head!), "com o PMX desligado, não há quem inicie");
});

test("página do app: o gráfico começa no zero e diz a hora e o valor de cada ponto", () => {
  const { charts } = draw({});
  const tips = JSON.parse(/data-tips="([^"]+)"/.exec(charts!)![1]!.replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))) as Array<[number, number, string]>;
  assert.deepEqual(tips.map(([x]) => x), [0, 50, 100]);
  assert.ok(tips.every(([, y]) => y >= 0 && y <= 100) && tips[1]![1] < tips[0]![1], "o pico fica mais alto na tela");
  assert.match(tips[1]![2], /^\d\d:\d\d:\d\d: 40,0%$/);
  assert.match(draw({ machine: machine([app({ samples: [] })]) }).charts!, /alguns segundos/);
});

test("página do app: sem o app ou sem o servidor, diz por quê e guarda o caminho de volta", () => {
  assert.match(draw({ machine: machine([]) }).notes!, /não existe mais/);
  const lost = draw({ machine: undefined, problem: "Conectando ao painel…" });
  assert.deepEqual(Object.keys(lost), ["head", "notes"]);
  assert.match(lost.notes!, /Conectando/);
});

test("erros: a lista mostra o arquivo a partir da pasta do app, e os detalhes trazem a pilha", () => {
  assert.equal(describeIssue(issue(), "/srv/loja"), "api · src/pedido.js:5 · 14 vezes");
  assert.equal(describeIssue(issue({ source: "C:\\srv\\loja\\a.js:2", count: 1 }), "C:\\srv\\loja"), "api · a.js:2 · 1 vez");
  assert.equal(describeIssue(issue({ source: "node:net:1" }), "/srv/loja"), "api · 14 vezes");
  const text = issueText({ ...issue(), stack: "    at a (/srv/loja/a.js:1:1)", before: "" } satisfies IssueDetail);
  assert.match(text, /TypeError: x[\s\S]*App: loja\/api[\s\S]*Pilha de chamadas\n\n    at a/);
  assert.ok(!text.includes("Log antes"));
});
