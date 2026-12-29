import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, before, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocket } from "ws";
import { LINK_PROTOCOL } from "../../src/shared/link.ts";
import { until } from "../../test/e2e/Sandbox.ts";
import { accessIn, allows, type Grant } from "../shared/access.ts";
import { TERMINAL_LOCKED, type MachineInfo, type NewToken, type PageMessage, type TeamInfo } from "../shared/api.ts";
import { skip, TestPage, TestPanel } from "./TestPanel.ts";

const PASSWORD = "outra-senha-boa";
const app = (id: number, key: string) => ({ id, key, status: "online", ports: [], cpuPercent: 1, memoryBytes: 1, restarts: 0, peakMemoryBytes: 1, processes: [], samples: [], cwd: `/srv/${key.split("/")[0]}`, inside: { actions: ["limpar"], metrics: [] }, settings: { autorestart: true, metrics: true } });
const repo = (root: string, apps: string[]) => ({ root, apps, branch: "master", url: "https://github.com/a/b", ahead: 0, behind: 0, changed: 0, incoming: [], outgoing: [], user: "root", savedAnswers: false, unfinished: false, sync: { id: "1", kind: "sync", steps: [], output: "segredo do git" } });

/** Um servidor de mentira que aceita tudo: se um pedido chega até ele, o painel deixou passar. */
class FakeServer {
  readonly asked: Array<{ type: string }> = [];
  /** Os logs que alguém está olhando. */
  watched: string[] = [];
  private readonly socket: WebSocket;

  constructor(panel: TestPanel, token: string) {
    this.socket = new WebSocket(`${panel.url.replace("http", "ws")}/agent`);
    this.socket.on("open", () => this.socket.send(JSON.stringify({ type: "hello", protocol: LINK_PROTOCOL, token, hostname: "srv", version: "1.0.0" })));
    this.socket.on("message", (data) => {
      const message = JSON.parse(String(data));
      if (message.type === "welcome") this.state();
      if (message.type === "watch") return void (this.watched = message.logs);
      this.asked.push(message);
      if (message.id) this.socket.send(JSON.stringify({ type: "result", id: message.id, errors: [], output: '"ok"' }));
    });
  }

  state(): void {
    const apps = [app(1, "loja/api"), app(2, "loja/site"), app(3, "blog/web"), app(4, "loja-x/api")];
    this.socket.send(JSON.stringify({
      type: "state", now: Date.now(), daemon: true, apps,
      events: apps.map(({ key }, i) => ({ app: key, type: "crashed", at: Date.now() - i })),
      issues: apps.map(({ key }) => ({ app: key, count: 1, title: `Erro de ${key}`, stack: "x", before: [] })),
      repos: [repo("/srv/loja", ["loja/api", "loja/site"]), repo("/srv/junto", ["loja/api", "blog/web"]), repo("/srv/blog", ["blog/web"])],
      projects: [{ name: "loja", folder: "/srv/loja" }, { name: "blog", folder: "/srv/blog" }],
      terminal: { enabled: true, user: "root", files: true, projects: true, databases: true, logs: true, ide: true },
      databases: [{ id: "0123456789abcdef", name: "clientes", host: "localhost", port: 5432, apps: ["loja/api"], folder: "/b", backups: [] }],
    }));
  }

  close(): void {
    this.socket.terminate();
  }
}

test("equipe: junta as permissões, e um projeto não abre outro", () => {
  const grants: Grant[] = [{ machineId: "a", level: "view" }, { machineId: "a", project: "loja", level: "manage" }, { machineId: "b", project: "loja", level: "operate" }];
  const [a, b] = [accessIn(grants, "a"), accessIn(grants, "b")];
  assert.deepEqual([allows(a, "manage", "loja/api"), allows(a, "manage", "blog/web"), allows(a, "view", "blog/web"), allows(a, "manage")], [true, false, true, false]);
  assert.deepEqual([allows(b, "operate", "loja/api"), allows(b, "manage", "loja/api"), allows(b, "view", "loja2/api"), allows(b, "view")], [true, false, false, false]);
  assert.equal(accessIn(grants, "c"), undefined);
  assert.ok(allows(accessIn([{ level: "full" }], "qualquer"), "full"));
});

describe("equipe", { skip }, () => {
  const panel = new TestPanel();
  const sockets: Array<{ close: () => void }> = [];
  let owner = "";
  let machine: NewToken;
  let other: NewToken;
  let server: FakeServer;
  let last = 0;
  before(async () => {
    await panel.open();
    owner = await panel.signUp();
    machine = (await panel.request("POST", "/api/machines", { cookie: owner, body: { name: "Produção" } })).body;
    other = (await panel.request("POST", "/api/machines", { cookie: owner, body: { name: "Outro" } })).body;
    server = new FakeServer(panel, machine.token);
    sockets.push(server);
    await until("problemas gravados", async () => (await panel.db.issue.count({ where: { kind: "error" } })) === 4);
  });
  after(async () => {
    for (const socket of sockets) socket.close();
    await panel.close();
  });

  const unlock = (cookie: string, password: string) => panel.request("POST", "/api/terminal/unlock", { cookie, body: { password } });
  const invite = (email: string, grants: Grant[], cookie = owner) => panel.request("POST", "/api/team/invites", { cookie, body: { email, grants } });
  const accept = (url: string, body: object = {}) => panel.request("POST", "/api/invite/accept", { body: { token: url.split("/").at(-1), name: "Beto", password: PASSWORD, ...body } });
  /** Convida e já entra. */
  const join = async (grants: Grant[]) => {
    const email = `${randomUUID()}@teste.dev`;
    await unlock(owner, "senha-de-teste");
    const reply = await accept((await invite(email, grants)).body.url);
    assert.equal(reply.status, 200);
    const { cookie } = reply;
    const page = await open(cookie);
    return { cookie, page, id: (await panel.db.user.findUniqueOrThrow({ where: { email } })).id };
  };
  const open = async (cookie: string) => {
    if (!panel.keys.has(cookie)) await panel.enter(cookie);
    const page = new TestPage(panel, cookie);
    sockets.push({ close: () => page.socket.terminate() });
    await until("máquinas", () => page.messages.some((m) => m.type === "machines"));
    return page;
  };
  const ask = async (page: TestPage, message: object): Promise<string[]> => {
    const id = String(++last);
    page.send({ ...message, id, machineId: machine.id } as PageMessage);
    while (page.result(id) === undefined) await Promise.race([once(page.socket, "message"), sleep(5000, undefined, { ref: false }).then(() => assert.fail(`sem resposta: ${JSON.stringify(message)}`))]);
    return page.result(id)!;
  };
  const REQUESTS: Record<string, object> = {
    start: { type: "action", method: "restart", keys: ["loja/api"] },
    run: { type: "run", key: "loja/api", run: { type: "action", name: "limpar" } },
    profile: { type: "run", key: "loja/api", run: { type: "profile", kind: "memory" } },
    readLogs: { type: "manage", key: "loja/api", manage: { type: "log-files" } },
    clearLogs: { type: "manage", key: "loja/api", manage: { type: "clear-logs" } },
    sync: { type: "repo", root: "/srv/loja", request: { type: "check" } },
    files: { type: "files", request: { type: "list", path: "/srv/loja" } },
    database: { type: "database", request: { type: "overview", id: "0123456789abcdef" } },
    project: { type: "project", request: { type: "remove", project: "loja" } },
    terminal: { type: "terminal-open", terminal: randomUUID(), cols: 80, rows: 24, key: "loja/api" },
  };
  /** O que passou pelo painel e chegou ao servidor. */
  const reached = async (page: TestPage): Promise<string[]> => {
    const names: string[] = [];
    for (const [name, message] of Object.entries(REQUESTS)) {
      const before = server.asked.length;
      const errors = await ask(page, name === "terminal" ? { ...message, terminal: randomUUID() } : message);
      assert.equal(server.asked.length > before, !errors.length, name);
      if (errors.length) assert.match(errors[0]!, /permissão/, name);
      else names.push(name);
    }
    return names;
  };

  test("convidar pede a senha confirmada e recusa permissões sem sentido", async () => {
    const all: Grant[] = [{ level: "view" }];
    const locked = await invite("beto@teste.dev", all);
    assert.deepEqual([locked.status, locked.body.message], [403, TERMINAL_LOCKED]);
    await unlock(owner, "senha-de-teste");
    assert.equal((await invite("ana@teste.dev", all)).status, 409);
    for (const grants of [[], [{ level: "dono" }], [{ project: "loja", level: "view" }], [{ machineId: machine.id, project: "loja", level: "full" }], [{ machineId: machine.id, project: "loja/api", level: "view" }], [...all, ...all]]) {
      assert.equal((await invite("beto@teste.dev", grants as Grant[])).status, 400, JSON.stringify(grants));
    }
    assert.equal((await invite("beto@teste.dev", [{ machineId: randomUUID(), level: "view" }])).status, 404);
  });

  test("o convite vale uma vez, para aquele email, e o novo cancela o antigo", async () => {
    const [first, second] = [(await invite("Beto@teste.dev", [{ level: "view" }])).body.url, (await invite("beto@teste.dev", [{ machineId: other.id, level: "view" }])).body.url];
    assert.equal((await accept(first)).status, 404, "o antigo não vale");
    assert.deepEqual((await panel.request("POST", "/api/invite", { body: { token: second.split("/").at(-1) } })).body, { email: "beto@teste.dev", by: "Ana" });
    assert.equal((await accept(second, { password: "1234567890" })).status, 400, "senha fraca");
    const replies = await Promise.all([accept(second), accept(second)]);
    assert.deepEqual(replies.map((r) => r.status).sort(), [200, 404], "dois ao mesmo tempo");
    const reply = replies.find((r) => r.status === 200)!;
    assert.deepEqual(reply.body.user, { name: "Beto", email: "beto@teste.dev", twoFactor: false, owner: false });
    assert.ok(!JSON.stringify(await panel.db.invite.findMany()).includes(first.split("/").at(-1)!), "o link não fica no banco");

    const expired = (await invite("tarde@teste.dev", [{ level: "view" }])).body.url;
    await panel.db.invite.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    assert.equal((await accept(expired)).status, 404);
  });

  test("um servidor removido some do convite e da permissão, sem virar acesso a todos", async () => {
    const gone = (await panel.request("POST", "/api/machines", { cookie: owner, body: { name: "Vai sair" } })).body as NewToken;
    const { cookie, id } = await join([{ machineId: gone.id, level: "full" }]);
    const url = (await invite("depois@teste.dev", [{ machineId: gone.id, level: "full" }])).body.url;
    await panel.request("DELETE", `/api/machines/${gone.id}`, { cookie: owner });
    assert.equal(await panel.db.grant.count({ where: { userId: id } }), 0);
    const late = (await accept(url)).cookie;
    for (const who of [cookie, late]) {
      const page = await open(who);
      assert.deepEqual(page.messages.filter((m) => m.type === "machines").at(-1), { type: "machines", machines: [] });
      assert.deepEqual((await panel.request("GET", "/api/issues?status=open", { cookie: who })).body, []);
    }
  });

  test("cada nível faz o seu, e mais nada", async () => {
    const LEVELS: Array<[Grant, string[]]> = [
      [{ machineId: machine.id, project: "loja", level: "view" }, ["readLogs"]],
      [{ machineId: machine.id, project: "loja", level: "operate" }, ["start", "run", "readLogs"]],
      [{ machineId: machine.id, project: "loja", level: "manage" }, ["start", "run", "profile", "readLogs", "clearLogs", "sync"]],
      [{ machineId: machine.id, level: "manage" }, ["start", "run", "profile", "readLogs", "clearLogs", "sync"]],
      [{ machineId: machine.id, project: "blog", level: "manage" }, []],
      [{ level: "full" }, Object.keys(REQUESTS)],
    ];
    for (const [grant, expected] of LEVELS) {
      const { cookie, page } = await join([grant]);
      await unlock(cookie, PASSWORD);
      assert.deepEqual(await reached(page), expected, JSON.stringify(grant));
    }
    const { page } = await join([{ machineId: other.id, level: "full" }]);
    for (const message of Object.values(REQUESTS)) assert.deepEqual(await ask(page, message), [((message as { type: string }).type === "terminal-open" ? "O PMX deste servidor é de uma versão anterior, ou está desconectado." : "A máquina está desconectada.")]);
  });

  test("uma ação em vários apps só passa se todos puderem, e a pasta de dois projetos pede os dois", async () => {
    const { page } = await join([{ machineId: machine.id, project: "loja", level: "manage" }]);
    const before = server.asked.length;
    assert.match((await ask(page, { type: "action", method: "stop", keys: ["loja/api", "blog/web"] }))[0]!, /permissão/);
    assert.match((await ask(page, { type: "action", method: "stop", keys: ["loja-x/api"] }))[0]!, /permissão/);
    assert.match((await ask(page, { type: "repo", root: "/srv/junto", request: { type: "check" } }))[0]!, /permissão/);
    assert.equal(server.asked.length, before);
  });

  test("a pessoa só recebe o que pode ver, também nas novidades ao vivo", async () => {
    const { page } = await join([{ machineId: machine.id, project: "loja", level: "view" }]);
    server.state();
    await until("ao vivo", () => page.messages.some((m) => m.type === "machine"));
    const seen = page.machine(machine.id) as MachineInfo;
    assert.deepEqual(seen.apps.map((a) => a.key), ["loja/api", "loja/site"]);
    assert.ok(seen.events.length > 0 && seen.events.every((e) => e.app.startsWith("loja/")));
    assert.deepEqual(seen.repos, []);
    const manager = (await join([{ machineId: machine.id, project: "loja", level: "manage" }])).page.machine(machine.id)!;
    assert.deepEqual(manager.repos.map((r) => r.root), ["/srv/loja"], "a pasta que também é do blog não aparece");
    assert.deepEqual([seen.projects.map((p) => p.name), seen.databases, seen.ip, seen.terminal?.enabled], [["loja"], [], undefined, false]);
    const everything = JSON.stringify(page.messages);
    for (const hidden of ["blog", "loja-x", "clientes", "segredo do git", other.id]) assert.ok(!everything.includes(hidden), hidden);

    page.send({ type: "logs", targets: [{ machineId: machine.id, key: "blog/web" }, { machineId: machine.id, key: "loja/api" }] });
    await until("log pedido", () => server.watched.includes("loja/api"));
    assert.ok(!server.watched.includes("blog/web"));
  });

  test("as consultas também respeitam as permissões", async () => {
    const { cookie } = await join([{ machineId: machine.id, project: "loja", level: "view" }]);
    const get = async (route: string) => (await panel.request("GET", route, { cookie })).body;
    const keysIn = (rows: Array<{ key: string }>) => [...new Set(rows.map((r) => r.key))].sort();
    const own = ["loja/api", "loja/site"];
    assert.deepEqual(keysIn(await get("/api/issues?status=open")), own);
    assert.deepEqual(keysIn(await get("/api/hours?days=1")), own);
    assert.deepEqual(keysIn(await get("/api/uptime?days=1")), own);
    assert.ok(((await get("/api/activity")) as Array<{ key: string }>).every((r) => own.includes(r.key)));
    const query = `machineId=${machine.id}&key=blog/web`;
    assert.deepEqual(await get(`/api/outages?${query}`), []);
    assert.deepEqual((await get(`/api/machines/${machine.id}/history?key=blog/web&range=1h`)).events, []);
    assert.ok((await get(`/api/machines/${machine.id}/history?key=loja/api&range=1h`)).events.length > 0);
    assert.deepEqual((await get(`/api/machines/${other.id}/usage?range=1h`)).points, []);

    const issues = await panel.db.issue.findMany({ include: { app: true } });
    const [mine, theirs] = ["loja/api", "blog/web"].map((key) => issues.find((i) => i.app.key === key)!.id);
    assert.equal((await panel.request("GET", `/api/issues/${theirs}`, { cookie })).status, 404);
    await panel.request("POST", "/api/issues/status", { cookie, body: { ids: [mine, theirs], status: "ignored" } });
    assert.equal(await panel.db.issue.count({ where: { status: "ignored" } }), 0, "ver não basta para resolver");
  });

  test("servidores, avisos e equipe são só de quem criou a conta, mesmo com acesso a tudo", async () => {
    const { cookie, id } = await join([{ level: "full" }]);
    await unlock(cookie, PASSWORD);
    const grants = [{ level: "full" }];
    const alerts = { crashed: true, gaveUp: true, unhealthy: true, issue: true, offline: true, outdated: true, release: true, offlineSeconds: 60 };
    const ROUTES: Array<[string, string, object?]> = [
      ["POST", "/api/machines", { name: "x" }], ["POST", `/api/machines/${machine.id}/token`], ["DELETE", `/api/machines/${machine.id}`],
      ["GET", "/api/alerts"], ["PUT", "/api/alerts", alerts], ["POST", "/api/alerts/test"], ["GET", "/api/limits"], ["PUT", "/api/limits", []],
      ["GET", "/api/team"], ["POST", "/api/team/invites", { email: "c@teste.dev", grants }], ["PUT", `/api/team/members/${id}`, { grants }], ["DELETE", `/api/team/members/${id}`], ["DELETE", `/api/team/invites/${id}`],
    ];
    for (const [method, route, body] of ROUTES) assert.equal((await panel.request(method, route, { cookie, body })).status, 403, `${method} ${route}`);
    assert.equal((await panel.request("GET", "/api/account", { cookie })).body.owner, false);
  });

  test("mudar a permissão vale na hora na tela aberta e fecha o terminal", async () => {
    const { cookie, page, id } = await join([{ level: "full" }]);
    await unlock(cookie, PASSWORD);
    const terminal = randomUUID();
    assert.deepEqual(await ask(page, { ...REQUESTS.terminal, terminal }), []);
    const before = page.messages.length;
    assert.equal((await panel.request("PUT", `/api/team/members/${id}`, { cookie: owner, body: { grants: [{ machineId: machine.id, project: "blog", level: "operate" }] } })).status, 200);
    await until("lista nova", () => page.messages.slice(before).some((m) => m.type === "machines"));
    assert.deepEqual(page.machine(machine.id)!.apps.map((a) => a.key), ["blog/web"]);
    assert.ok(page.messages.some((m) => m.type === "terminal-exit" && m.terminal === terminal));
    assert.ok(server.asked.some((m) => m.type === "terminal-close" && (m as unknown as { terminal: string }).terminal === terminal));
    const asked = server.asked.length;
    page.send({ type: "terminal-input", terminal, data: "ls\r" });
    assert.deepEqual(await reached(page), []);
    assert.deepEqual(await ask(page, { type: "action", method: "restart", keys: ["blog/web"] }), []);
    assert.equal(server.asked.length, asked + 1);
  });

  test("remover a pessoa a tira de todas as telas, e o que ela fez continua no histórico", async () => {
    const { cookie, page, id } = await join([{ machineId: machine.id, level: "operate" }]);
    await ask(page, REQUESTS.start!);
    const team = (await panel.request("GET", "/api/team", { cookie: owner })).body as TeamInfo;
    assert.deepEqual(team.members.find((m) => m.id === id)!.grants, [{ machineId: machine.id, level: "operate" }]);
    assert.equal((await panel.request("DELETE", `/api/team/members/${id}`, { cookie: owner })).status, 200);
    await until("tela fechada", () => page.closeCode === 4401);
    assert.equal((await panel.request("GET", "/api/account", { cookie, key: "x" })).status, 401);
    const rows = (await panel.request("GET", "/api/activity", { cookie: owner })).body as Array<{ user: string; action: string }>;
    assert.ok(rows.some((r) => r.user === "Beto" && r.action === "restart"));
    assert.equal((await panel.request("DELETE", `/api/team/members/${(await panel.db.user.findFirstOrThrow({ where: { ownerId: null } })).id}`, { cookie: owner })).status, 404, "a conta dona não sai por aqui");
  });
});
