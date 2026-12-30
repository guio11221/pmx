import assert from "node:assert/strict";
import { test } from "node:test";
import type { AppEvent } from "../../src/shared/protocol.ts";
import type { MachineInfo, PanelApp } from "../../web/shared/api.ts";
import { crashPlace, describeApp, formatLog, groupApps, newProblems, statusOf } from "../extension/src/apps.ts";
import { Live } from "../extension/src/Live.ts";
import { Refused, type PanelAccess } from "../extension/src/PanelAccess.ts";

const app = (key: string, more: Partial<PanelApp> = {}): PanelApp => ({ id: 1, key, status: "online", ports: [], cpuPercent: 0, memoryBytes: 0, restarts: 0, peakMemoryBytes: 0, processes: [], samples: [], ...more });

test("situação: a mesma que o painel mostra", async () => {
  // O caminho em uma variável deixa a página fora da checagem de tipos daqui.
  const page = "../../web/client/src/lib/appStatus.ts";
  const { statusOf: ofPanel } = (await import(page)) as { statusOf: typeof statusOf };
  for (const off of [false, true])
    for (const status of ["online", "restarting", "stopped", "finished", "errored"] as const)
      for (const health of [undefined, "starting", "healthy", "unhealthy"] as const) {
        const one = app("a/b", { off, status, ...(health && { health }) });
        assert.deepEqual(statusOf(one), ofPanel(one), JSON.stringify({ off, status, health }));
      }
});

test("apps: ficam por projeto, com o da janela primeiro", () => {
  const machine = { apps: [app("a/web"), app("loja/api"), app("a/api")], projects: [{ name: "a", folder: "C:\\srv\\a" }, { name: "loja", folder: "C:\\srv\\loja" }] };
  assert.deepEqual(groupApps(machine, "/c:/srv/loja").map(({ name, apps, isOpen }) => [name, apps.length, isOpen]), [["loja", 1, true], ["a", 2, false]]);
  assert.deepEqual(groupApps(machine, undefined).map(({ name }) => name), ["a", "loja"]);
});

test("apps: ao lado do nome vai o que importa em cada situação", () => {
  assert.equal(describeApp(app("a/b", { cpuPercent: 2.4, memoryBytes: 57 * 1024 * 1024, ports: [3000] })), "rodando · 2% · 57 MB · :3000");
  assert.equal(describeApp(app("a/b", { status: "errored", error: "saiu com código 3" })), "erro · saiu com código 3");
  assert.equal(describeApp(app("a/b", { status: "restarting" })), "reiniciando");
  assert.equal(describeApp(app("a/b", { off: true })), "desligado");
});

test("log: sai sem as cores do terminal, com a hora se ela é conhecida", () => {
  assert.equal(formatLog([{ source: "out", text: "\x1b[32mpronto\x1b[0m" }, { source: "error", text: "caiu" }]), "pronto\n[erro] caiu\n");
  const lines = formatLog([{ source: "error", text: "b", at: 2000 }, { source: "out", text: "velha" }, { source: "out", text: "a", at: 1000 }, { source: "out", text: "c", at: 3000 }]);
  assert.deepEqual(lines.trim().split("\n").map((line) => line.split(" ").at(-1)), ["velha", "a", "b", "c"], "os erros ficam no meio do resto");
  assert.match(formatLog([{ source: "out", text: "oi" }], Date.now()), /^\d\d:\d\d:\d\d oi\n$/);
});

test("quedas: avisa só do que é novo, uma vez por app, e nunca de quem parou de propósito", () => {
  const now = 100 * 60_000;
  const event = (app: string, type: AppEvent["type"], at: number, detail?: string): AppEvent => ({ app, type, at, ...(detail && { detail }) });
  const events = [event("loja/api", "crashed", now - 60_000), event("loja/web", "crashed", now - 20), event("loja/web", "gave-up", now - 10, "saiu com código 1"), event("loja/fila", "stopped", now - 5), event("loja/api", "crashed", now - 1)];
  assert.deepEqual(newProblems({ events, now }, now - 100).map(({ text }) => text), ["loja/web caiu demais e ficou parado: saiu com código 1", "loja/api caiu e será reiniciado"]);
  assert.deepEqual(newProblems({ events, now }, now), []);
  assert.deepEqual(newProblems({ events, now: now + 60 * 60_000 }, 0), [], "depois de muito tempo sem conexão, não é mais notícia");
});

test("quedas: aponta a linha do projeto que derrubou o app, e não a de um erro antigo", () => {
  const error = (text: string, at?: number) => ({ source: "error" as const, text, ...(at && { at }) });
  const trace = [error("\x1b[31mError: x\x1b[0m", 50_000), error("    at a (/srv/loja/node_modules/pg/a.js:9:1)", 50_000), error("    at b (/srv/loja/src/b.js:3:5)", 50_001)];
  const old = [error("    at c (/srv/loja/src/antigo.js:1:1)", 1000)];
  assert.deepEqual(crashPlace([...old, ...trace, { source: "out", text: "at /srv/loja/src/fora.js:1:1", at: 50_002 }], 50_200, "/srv/loja"), { path: "/srv/loja/src/b.js", line: 3, column: 5 });
  assert.equal(crashPlace(old, 50_200, "/srv/loja"), undefined);
  const other = [error("falhou em /srv/loja/src/outro.js:9:9", 49_900), error("Error: y", 49_900), error("    at d (/srv/loja/src/outro.js:9:9)", 49_900), error("", 49_950)];
  assert.equal(crashPlace([...other, ...trace], 50_200, "/srv/loja")?.path, "/srv/loja/src/b.js", "o app registrou outro erro logo antes de cair");
  const syntax = [error("/srv/loja/src/s.js:4", 50_000), error("SyntaxError: x", 50_000), error("    at compile (node:internal/vm:73:18)", 50_000)];
  assert.equal(crashPlace([...other, ...syntax], 50_200, "/srv/loja")?.path, "/srv/loja/src/s.js", "a pilha não cita o projeto, mas a linha antes dela cita");
  const python = ["Traceback (most recent call last):", '  File "/srv/loja/main.py", line 9, in <module>', '  File "/srv/loja/pedido.py", line 2, in cobrar', "KeyError: 1"].map((text) => error(text, 50_000));
  assert.deepEqual(crashPlace([...other, ...python], 50_200, "/srv/loja"), { path: "/srv/loja/pedido.py", line: 2, column: undefined });
  assert.equal(crashPlace([error("    at c (/srv/loja/src/c.js:7:1)")], 50_200, "/srv/loja")?.line, 7, "um PMX antigo não diz a hora");
});

class FakeSocket extends EventTarget {
  readyState: number = WebSocket.OPEN;
  readonly sent: Array<Record<string, unknown>> = [];
  send(text: string): void {
    this.sent.push(JSON.parse(text) as Record<string, unknown>);
  }
  close(): void {}
  say(message: object): void {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }));
  }
}

test("ao vivo: pede o log de novo quando o servidor volta, e só mostra o dele", async (t) => {
  const socket = new FakeSocket();
  const seen: string[] = [];
  const live = new Live(async () => ({ saved: { machineId: "m1" }, live: async () => socket }) as unknown as PanelAccess, { machine: () => {}, connection: () => {}, log: (key, [line]) => seen.push(`${key} ${line!.text}`) });
  t.after(() => live.close());
  await live.connect();
  const machine = (online: boolean) => ({ id: "m1", online }) as MachineInfo;
  live.follow(["loja/api"]);
  assert.equal(socket.sent.length, 0, "ainda não se sabe se o servidor está no ar");
  for (const online of [true, true, false, true]) socket.say({ type: "machine", machine: machine(online) });
  assert.equal(socket.sent.length, 2);
  for (const [machineId, key] of [["m1", "loja/api"], ["m2", "loja/api"], ["m1", "loja/web"]]) socket.say({ type: "log", machineId, key, reset: false, lines: [{ source: "out", text: machineId }] });
  assert.deepEqual(seen, ["loja/api m1"]);
});

test("ao vivo: lê um log uma vez, sem mostrar, e desiste se a conexão não responde", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const socket = new FakeSocket();
  const live = new Live(async () => ({ saved: { machineId: "m1" }, live: async () => socket }) as unknown as PanelAccess, { machine: () => {}, connection: () => {}, log: () => assert.fail("ninguém abriu este log") });
  t.after(() => live.close());
  await live.connect();
  socket.say({ type: "machine", machine: { id: "m1", online: true } });
  const read = live.read("loja/api");
  assert.deepEqual(socket.sent.at(-1)?.targets, [{ machineId: "m1", key: "loja/api" }]);
  const lines = [{ source: "error", text: "caiu" }];
  socket.say({ type: "log", machineId: "m1", key: "loja/api", reset: true, lines });
  assert.deepEqual(await read, lines);
  assert.deepEqual(socket.sent.at(-1)?.targets, [], "para de acompanhar");
  const late = live.read("loja/api");
  t.mock.timers.tick(5000);
  assert.deepEqual(await late, []);
});

test("ao vivo: uma ação sem resposta não fica esperando, e o acesso encerrado para de tentar", async (t) => {
  const socket = new FakeSocket();
  let tries = 0;
  let ended!: () => void;
  const end = new Promise<void>((resolve) => (ended = resolve));
  const access = async () => {
    if (++tries > 1) throw new Refused(401, "terminou");
    return { saved: { machineId: "m1" }, live: async () => socket } as unknown as PanelAccess;
  };
  const live = new Live(access, { machine: () => {}, log: () => {}, connection: (state) => state === "ended" && ended() });
  t.after(() => live.close());
  assert.deepEqual(await live.act("stop", ["a/b"]), ["Sem conexão com o painel."]);
  await live.connect();
  const answer = live.act("stop", ["a/b"]);
  socket.dispatchEvent(Object.assign(new Event("close"), { code: 4401 }));
  assert.match((await answer)[0]!, /caiu antes da resposta/);
  await end;
  assert.equal(tries, 2);
});
