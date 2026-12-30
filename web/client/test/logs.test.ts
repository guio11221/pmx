import assert from "node:assert/strict";
import { test } from "node:test";
import type { MachineInfo } from "@web/api.ts";
import type { LogEntry } from "@/live/useLive.ts";
import { logsPath } from "../src/lib/route.ts";
import { appLabels } from "../src/pages/logs/appLabels.ts";
import { parseLine } from "../src/pages/logs/parseLine.ts";
import { addBatches } from "../src/live/logBuffer.ts";
import { matcher, termsOf } from "../src/pages/logs/query.ts";
import { buildRecords, joinRepeated, patterns, pulse, routeOf, routes, timeline } from "../src/pages/logs/records.ts";

let id = 0;
const line = (text: string, more: Partial<LogEntry> = {}): LogEntry => ({ id: id++, machineId: "m", key: "loja/api", source: "out", text, ...more });

test("logs: entende o NestJS, com rota, status, duração e campos", () => {
  const parsed = parseLine("[Nest] 4312  - 28/12/2026, 11:05:02     LOG [HTTP:all] GET /api/avisos/12?x=1 200 134ms porta=3001 usuario=Ana Maria", "out", Date.parse("2026-12-29"));
  assert.equal(parsed.level, "info");
  assert.equal(parsed.context, "HTTP:all");
  assert.equal(parsed.at, new Date(2026, 11, 28, 11, 5, 2).getTime());
  assert.deepEqual(parsed.http, { method: "GET", path: "/api/avisos/12?x=1", status: 200, ms: 134 });
  assert.deepEqual(parsed.fields, [["porta", "3001"], ["usuario", "Ana Maria"]]);
  const american = parseLine("[Nest] 1  - 12/28/2026, 1:05:02 PM   ERROR [App] falhou +3ms", "error", Date.parse("2026-12-29"));
  assert.deepEqual([american.at, american.level, american.message], [new Date(2026, 11, 28, 13, 5, 2).getTime(), "error", "falhou"]);
  assert.equal(parseLine("[Nest] 1  - 28/12/2026, 11:05:02   ERROR [API] [gateway] GET /x ECONNRESET duracao_ms=52", "error").http?.ms, 52);
});

test("logs: entende JSON, Python, .NET e textos soltos", () => {
  const pino = parseLine('{"level":50,"time":1700000000000,"msg":"caiu","req":{"method":"POST","url":"/a"},"res":{"statusCode":502},"responseTime":12.5}', "out");
  assert.deepEqual([pino.level, pino.at, pino.message, pino.http?.status, pino.http?.ms], ["error", 1700000000000, "caiu", 502, 12.5]);
  const python = parseLine("2025-01-02 03:04:05,678 - loja.pedidos - WARNING - estoque baixo", "error");
  assert.deepEqual([python.level, python.context, python.message], ["warn", "loja.pedidos", "estoque baixo"]);
  assert.equal(parseLine('INFO:     127.0.0.1:51 - "GET /docs HTTP/1.1" 404 Not Found', "error").level, "warn");
  assert.equal(parseLine("info: Microsoft.Hosting.Lifetime[14]", "out").level, "info");
  assert.equal(parseLine("Log de vendas gerado", "out").message, "Log de vendas gerado");
  assert.equal(parseLine('{"id":1}', "out").message, '{"id":1}');
  assert.equal(parseLine("npm notice run start:dev", "error").level, "debug");
  assert.equal(parseLine("quebrei", "error").level, "error");
  assert.equal(parseLine("Error: read ECONNRESET", "out").message, "Error: read ECONNRESET");
});

test("logs: um horário no futuro ou de outro fuso não é usado", () => {
  assert.equal(parseLine("2099-01-01T00:00:00Z oi", "out").at, undefined);
  const at = Date.now();
  assert.equal(buildRecords([line(`${new Date(at - 3 * 3600e3).toISOString()} oi`, { at })])[0]!.at, at);
});

test("logs: a pilha fica com o erro, mesmo com outros apps no meio", () => {
  const records = buildRecords([
    line("Error: caiu", { source: "error" }), line("do outro app", { key: "loja/site" }), line("    at main (a.ts:1:1)", { source: "error" }), line(""),
    line("Traceback (most recent call last):", { key: "loja/py" }), line('  File "a.py", line 1', { key: "loja/py" }), line("ValueError: ruim", { key: "loja/py" }), line("segue", { key: "loja/py" }),
  ]);
  assert.deepEqual(records.map((r) => [r.message, r.more.length]), [["Error: caiu", 1], ["do outro app", 0], ["ValueError: ruim", 2], ["segue", 0]]);
});

test("logs: os dois arquivos de um app são intercalados pelo horário", () => {
  const records = buildRecords([
    line("2025-01-01T10:00:00Z a"), line("2025-01-01T10:00:09Z c"),
    line("sem horário", { source: "error" }), line("2025-01-01T10:00:05Z b", { source: "error" }), line("logo depois de b", { source: "error" }),
  ]);
  assert.deepEqual(records.map((r) => r.message), ["sem horário", "a", "b", "logo depois de b", "c"]);
});

test("logs: apps diferentes ficam juntos, na ordem em que escreveram", () => {
  const at = new Date(2025, 0, 1, 10, 0, 0).getTime();
  const records = buildRecords([
    line("[Nest] 1  - 01/01/2025, 10:00:01     LOG [HTTP] GET /a 200"), line("[Nest] 1  - 01/01/2025, 10:00:05   ERROR [HTTP] caiu"),
    line("GET /b 304", { key: "loja/site", at: at + 3000 }), line("GET /c 304", { key: "loja/site", at: at + 7000 }),
  ]);
  // O horário já aparece ao lado, então sai do texto. O nível só fica quando diz algo.
  assert.deepEqual(records.map((r) => r.raw.slice(r.cut)), ["[HTTP] GET /a 200", "GET /b 304", "ERROR [HTTP] caiu", "GET /c 304"]);
  assert.equal(buildRecords([line("2099-01-01T00:00:00Z oi")])[0]!.cut, undefined);
});

test("logs: cada app tem um nome só dele e uma cor que não muda com a escolha", () => {
  const app = (id: number, key: string) => ({ id, key }) as MachineInfo["apps"][number];
  const machines = [{ id: "a", name: "um", apps: [app(0, "loja/api"), app(1, "blog/api")] }, { id: "b", name: "dois", apps: [app(0, "loja/api")] }] as MachineInfo[];
  const [api, blog, other] = [{ machineId: "a", key: "loja/api" }, { machineId: "a", key: "blog/api" }, { machineId: "b", key: "loja/api" }];
  assert.deepEqual([...appLabels(machines, [api!, blog!, other!]).values()].map((l) => l.text), ["0|api · um", "1|api · blog", "0|api · dois"]);
  const [alone] = appLabels(machines, [blog!]).values();
  assert.deepEqual(alone, { name: "api", text: "1|api", tone: 1 });
  // O mesmo app em dois servidores: só o servidor diz algo.
  assert.deepEqual([...appLabels(machines, [api!, other!]).values()].map((l) => l.text), ["um", "dois"]);
});

test("logs: cada seleção abre o log no lugar dela", () => {
  const at = (key: string) => ({ machineId: "a", key });
  assert.equal(logsPath([at("loja/api")]), "/projects/a/loja/apps/api/logs");
  assert.equal(logsPath([at("loja/api"), at("loja/site")]), "/projects/a/loja/logs");
  // O mesmo projeto em dois servidores são dois projetos.
  assert.equal(logsPath([at("loja/api"), { machineId: "b", key: "loja/api" }]), "/logs");
  assert.equal(logsPath([at("loja/api"), at("blog/api")]), "/logs");
});

test("logs: a busca aceita várias palavras, aspas e exclusão", () => {
  const [a, b] = buildRecords([line("Pedido criado na sessão 1"), line("Pedido negado")]);
  assert.ok(matcher("sessao pedido")(a!) && !matcher("sessao pedido")(b!));
  assert.ok(!matcher("pedido -criado")(a!) && matcher("pedido -criado")(b!));
  assert.ok(matcher('"criado na"')(a!) && !matcher('"na criado"')(a!));
});

test("logs: resume as rotas e a linha do tempo", () => {
  assert.equal(routeOf("https://x.dev/pedidos/8841/itens?a=1"), "/pedidos/:id/itens");
  const records = buildRecords(["200 10ms", "200 30ms", "500 20ms", "404 20ms"].map((end, i) => line(`2025-01-01T10:00:0${i}Z GET /pedidos/${i} ${end}`)));
  assert.deepEqual(routes(records), [{ signature: "GET /pedidos/:id", calls: 4, failures: 1, refused: 1, average: 20, p95: 30 }]);
  assert.deepEqual(timeline(records).map((b) => [b.error, b.warn, b.other]), [[0, 0, 1], [0, 0, 1], [1, 0, 0], [0, 1, 0]]);
});

test("logs: a busca filtra por status, tempo, nível, app e expressão", () => {
  const [ok, slow, broken, plainText] = buildRecords([line("GET /a 200 35ms"), line("GET /b 503 1200ms"), line("Error: caiu", { source: "error" }), line("veja http://loja id:42")]);
  const finds = (query: string) => [ok!, slow!, broken!, plainText!].map((r) => (matcher(query)(r) ? "x" : "-")).join("");
  assert.equal(finds("status:5xx"), "-x--");
  assert.equal(finds("status:200"), "x---");
  assert.equal(finds("-status:200"), "-xxx");
  assert.equal(finds("status:>=400"), "-x--");
  assert.equal(finds("tempo:>1s"), "-x--");
  assert.equal(finds("tempo:<100"), "x---");
  assert.equal(finds("nível:erro"), slow!.level === "error" ? "-xx-" : "--x-");
  assert.equal(finds("app:api"), "xxxx");
  assert.equal(finds("re:^get.*ms$"), "xx--");
  assert.equal(finds('re:"GET /[ab] 2"'), "x---");
  // O que não é um filtro continua sendo texto.
  assert.equal(finds("http://loja"), "---x");
  assert.equal(finds("id:42"), "---x");
  assert.equal(finds("status:abc"), "----");
  assert.equal(finds("re:("), "----");
  assert.deepEqual(termsOf('caiu -b status:500 "a b"'), ["caiu", "a b"]);
});

test("logs: junta as repetidas seguidas, sem misturar respostas diferentes", () => {
  const records = buildRecords([line("GET /a/1 200", { at: 1000 }), line("GET /a/2 200", { at: 2000 }), line("GET /a/3 200", { at: 3000 }), line("GET /a/4 500", { at: 4000 }), line("outra", { at: 5000 })]);
  const joined = joinRepeated(records);
  assert.deepEqual(joined.map((r) => [r.http?.path ?? r.message, r.group?.ids.length]), [["/a/3", 3], ["/a/4", undefined], ["outra", undefined]]);
  assert.equal(joined[0]!.id, records[0]!.id);
  assert.equal(joined[0]!.group!.since, 1000);
});

test("logs: soma as mensagens iguais e o ritmo de cada segundo", () => {
  const now = 1_700_000_000_000;
  const records = buildRecords([line("pedido 1 pago", { at: now - 90_000 }), line("pedido 2 pago", { at: now - 2000 }), line("caiu", { at: now, source: "error" })]);
  assert.deepEqual(patterns(records).map((p) => [p.sample, p.count, p.last]), [["pedido 2 pago", 2, now - 2000], ["caiu", 1, now]]);
  assert.deepEqual(pulse(records, 3, now), [{ total: 1, error: 0 }, { total: 0, error: 0 }, { total: 1, error: 1 }]);
});

test("logs: um app que escreve muito não tira as linhas dos outros", () => {
  const [a, b] = [{ machineId: "m", key: "loja/api" }, { machineId: "m", key: "loja/site" }];
  const lines = (n: number, target: { key: string }) => Array.from({ length: n }, (_, i) => line(`${target.key} ${i}`, target));
  const first = addBatches([], [{ ...a, reset: true, lines: lines(3, a) }, { ...b, reset: true, lines: lines(1, b) }], 4);
  const next = addBatches(first, [{ ...a, reset: false, lines: lines(3, a) }], 4);
  assert.deepEqual(next.map((l) => l.text), ["loja/api 2", "loja/site 0", "loja/api 0", "loja/api 1", "loja/api 2"]);
  assert.deepEqual(addBatches(next, [{ ...a, reset: true, lines: lines(1, a) }], 4).map((l) => l.text), ["loja/site 0", "loja/api 0"]);
});
