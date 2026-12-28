import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { LogPane } from "../../src/cli/monit/LogPane.ts";
import { renderMonit } from "../../src/cli/monit/MonitView.ts";
import { areaChart } from "../../src/cli/ui/areaChart.ts";
import { sparkline } from "../../src/cli/ui/sparkline.ts";
import { fit, textWidth, wrap } from "../../src/cli/ui/text.ts";
import { parseMemory } from "../../src/config/memory.ts";
import { healthUrl, parseApps } from "../../src/config/parseApps.ts";
import { HealthProbe } from "../../src/daemon/HealthProbe.ts";
import { MetricsHistory } from "../../src/daemon/MetricsHistory.ts";
import type { AppDetails } from "../../src/shared/protocol.ts";
import { EventLog } from "../../src/storage/EventLog.ts";

test("memória: aceita o formato do pm2", () => {
  assert.equal(parseMemory("300M"), 300 * 1024 ** 2);
  assert.equal(parseMemory("1.5gb"), 1.5 * 1024 ** 3);
  for (const bad of ["300", "0M", "muito"]) assert.equal(parseMemory(bad), undefined);
});

test("saúde: monta o endereço e recusa configuração incompleta", () => {
  assert.equal(healthUrl({ command: "x", port: 3000, health: "/ok" }), "http://localhost:3000/ok");
  assert.equal(healthUrl({ command: "x", health: "https://a.test/b" }), "https://a.test/b");
  assert.throws(() => parseApps({ api: { command: "x", health: "/ok" } }, "x"), /precisa de "port"/);
  assert.throws(() => parseApps({ api: { command: "x", health: "ftp://a" } }, "x"), /health/);
});

test("saúde: tolera falhas isoladas, avisa na terceira e percebe a volta", async (t) => {
  let code = 200;
  const server = http.createServer((_, res) => res.writeHead(code).end()).listen(0);
  t.after(() => server.close());
  await new Promise((r) => server.once("listening", r));
  const probe = new HealthProbe(`http://localhost:${(server.address() as AddressInfo).port}/`);
  assert.equal(await probe.check(), "healthy");
  code = 500;
  assert.deepEqual([await probe.check(), await probe.check(), await probe.check()], [undefined, undefined, "unhealthy"]);
  code = 302;
  assert.equal(await probe.check(), "healthy");
});

test("saúde: não alarma enquanto o app ainda está subindo", async () => {
  const probe = new HealthProbe("http://127.0.0.1:1/");
  for (let i = 0; i < 4; i++) assert.equal(await probe.check(), undefined);
  assert.equal(probe.status, "starting");
});

test("métricas: espaça as amostras, limita a quantidade e guarda o pico", () => {
  const metrics = new MetricsHistory();
  metrics.add({ at: 0, cpuPercent: 1, memoryBytes: 1 });
  metrics.add({ at: 1000, cpuPercent: 1, memoryBytes: 99 });
  assert.equal(metrics.samples.length, 1);
  assert.equal(metrics.peakMemoryBytes, 99);
  for (let i = 1; i <= 100; i++) metrics.add({ at: i * 5000, cpuPercent: 1, memoryBytes: 1 });
  assert.equal(metrics.samples.length, 60);
});

test("histórico: filtra por app, limita e ignora linha corrompida", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pmx-ev-"));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const file = path.join(dir, "events.jsonl");
  const log = new EventLog(file);
  assert.deepEqual(log.recent(["a/x"], 5), []);
  log.append({ at: 1, app: "a/x", type: "started" });
  fs.appendFileSync(file, '{"at": 2, "ap\n');
  log.append({ at: 3, app: "b/y", type: "started" });
  log.append({ at: 4, app: "a/x", type: "stopped" });
  assert.deepEqual(log.recent(["a/x"], 5).map((e) => e.at), [1, 4]);
  assert.deepEqual(log.recent(["a/x", "b/y"], 2).map((e) => e.at), [3, 4]);
});

test("gráfico: respeita a largura e a escala", () => {
  assert.equal(sparkline([0, 50, 100], 10), "▁▅█");
  assert.equal(sparkline([1, 1, 1], 2, 100), "▁▁");
  assert.equal(sparkline([], 10), "");
});

test("gráfico de área: cresce da direita, em várias linhas, e não perde picos", () => {
  assert.deepEqual(areaChart([0, 50, 100], 4, 4, 2, 100), ["   █", " ▁██"]);
  assert.deepEqual(areaChart([100, 0, 0, 0], 4, 2, 1, 100), ["█▁"]);
  assert.deepEqual(areaChart([], 4, 3, 1, 0), ["   "]);
});

test("texto: mede e corta pelo que aparece na tela, mantendo as cores", () => {
  assert.equal(textWidth("\x1b[31m🚀 日\x1b[39m"), 5);
  assert.equal(fit("\x1b[31mabcdef\x1b[39m", 4), "\x1b[31mabc…\x1b[39m");
  assert.equal(fit("a日本", 3), "a… ");
  assert.equal(fit("ab", 4, "right"), "  ab");
});

test("monit: cabe em qualquer terminal e mantém o app escolhido visível", () => {
  const app = (id: number): AppDetails => ({
    id, key: `loja/app${id}`, status: "online", ports: [], cpuPercent: 1, memoryBytes: 1e8, restarts: 0, startedAt: 1,
    outLogPath: "", errorLogPath: "", processes: [], peakMemoryBytes: 1e8, samples: Array.from({ length: 60 }, (_, at) => ({ at, cpuPercent: 1, memoryBytes: 1e8 })),
  });
  const apps = Array.from({ length: 30 }, (_, i) => app(i));
  const log = ["\x1b[31mvermelho\x1b[0m\x1b[2J", "x".repeat(500), "🚀 日本 ✓ ".repeat(40), "fim\r"].map((text) => ({ source: "out" as const, text }));
  const events = [{ at: 1, app: "loja/app25", type: "crashed" as const, detail: "código 1" }];
  for (const [columns, rows] of [[120, 40], [80, 24], [30, 10], [10, 3]] as const) {
    const lines = renderMonit({ apps, selected: "loja/app25", log: new LogPane(log), events }, columns, rows).map(stripVTControlCharacters);
    assert.equal(lines.length, rows);
    assert.ok(lines.every((l) => textWidth(l) === columns), `${columns}x${rows}`);
    if (rows >= 10) assert.ok(lines.some((l) => /● app25 /.test(l)), "escolhido visível");
  }
  assert.ok(renderMonit({ apps, selected: "loja/app0", log: new LogPane(log), events }, 80, 24).map(stripVTControlCharacters).some((l) => /^│ vermelho +│$/.test(l)));
  assert.equal(renderMonit({ apps: [], log: new LogPane(), events: [] }, 80, 24).length, 24);
});

const numbered = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ source: (from + i) % 5 ? ("out" as const) : ("error" as const), text: `linha ${from + i}` }));
const visible = (pane: LogPane, width = 20, height = 4) => pane.render(width, height).map(stripVTControlCharacters);

test("log do monit: pausar mantém a posição enquanto chegam linhas", () => {
  const pane = new LogPane(numbered(1, 20));
  assert.deepEqual(visible(pane), ["linha 17", "linha 18", "linha 19", "linha 20"]);
  pane.scrollPage(-1);
  const paused = ["linha 14", "linha 15", "linha 16", "linha 17"];
  assert.deepEqual(visible(pane), paused);
  pane.push(numbered(21, 25));
  assert.deepEqual(visible(pane), paused);
  assert.match(stripVTControlCharacters(pane.note()), /pausado, 8 abaixo/);
  pane.toStart();
  assert.equal(visible(pane)[0], "linha 1");
  pane.scrollLines(-1);
  assert.equal(visible(pane)[0], "linha 1");
  for (let i = 0; i < 10; i++) pane.scrollPage(1);
  assert.equal(pane.paused, false);
  assert.equal(visible(pane).at(-1), "linha 25");
});

test("log do monit: busca, só erros e linhas longas", () => {
  const pane = new LogPane(numbered(1, 20));
  pane.expanded = true;
  visible(pane);
  pane.find("LINHA 1");
  assert.match(stripVTControlCharacters(pane.note()), /^11 de 11/);
  pane.findNext(-1);
  assert.equal(visible(pane).at(-1), "linha 18");
  pane.find("(");
  assert.match(stripVTControlCharacters(pane.note()), /não encontrado/);
  pane.collapse();
  pane.toggleErrors();
  assert.deepEqual(visible(pane), ["linha 5", "linha 10", "linha 15", "linha 20"]);

  const long = new LogPane([{ source: "out", text: "abcdefgh" }]);
  long.expanded = true;
  long.find("def");
  assert.deepEqual(visible(long, 4), ["abcd", "efgh"]);
  assert.deepEqual(wrap("a日本b", 3), ["a日", "本b"]);
  assert.deepEqual(visible(new LogPane()), ["Nada no log ainda."]);
});

test("reinício diário: vale quando o horário acabou de passar, e não depois de o computador dormir", async () => {
  const { passed } = await import("../../src/daemon/ManagedApp.ts");
  const at = (day: number, hours: number, minutes: number, seconds = 0) => new Date(2026, 5, day, hours, minutes, seconds).getTime();
  assert.equal(passed("04:00", at(10, 3, 59, 58), at(10, 4, 0, 3)), true);
  assert.equal(passed("04:00", at(10, 4, 0, 3), at(10, 4, 0, 8)), false);
  assert.equal(passed("23:59", at(10, 23, 58, 59), at(11, 0, 0, 1)), true);
  assert.equal(passed("04:00", at(9, 22, 0), at(10, 9, 0)), false);
});
