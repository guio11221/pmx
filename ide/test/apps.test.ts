import assert from "node:assert/strict";
import { test } from "node:test";
import type { MachineInfo, PanelApp } from "../../web/shared/api.ts";
import { describeApp, formatLog, groupApps, statusOf } from "../extension/src/apps.ts";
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
  assert.match(formatLog([{ source: "out", text: "oi" }], Date.now()), /^\d\d:\d\d:\d\d oi\n$/);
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
