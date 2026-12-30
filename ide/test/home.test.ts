import assert from "node:assert/strict";
import { test } from "node:test";
import type { MachineInfo } from "../../web/shared/api.ts";
import { Accesses } from "../extension/src/Accesses.ts";
import { homeSections, isWelcome } from "../extension/src/homeSections.ts";
import { authorityOf } from "../extension/src/link.ts";
import { PanelAccess } from "../extension/src/PanelAccess.ts";
import { fromUriPath, projectChoices } from "../extension/src/projects.ts";
import { readRecent } from "../extension/src/recent.ts";

const PANEL = "https://pmx.exemplo.com";
const machine = (id: string, more: object = {}) =>
  ({ id, name: id, online: true, terminal: { enabled: true, editor: true }, access: { server: "full" }, projects: [{ name: "loja", folder: "/srv/loja" }, { name: "blog", folder: "/srv/blog" }], apps: [{ key: "loja/api", status: "online" }, { key: "loja/fila", status: "stopped" }], ...more }) as unknown as MachineInfo;

test("projetos: primeiro os deste servidor, sem o que já está aberto", () => {
  const found = projectChoices([machine("a"), machine("b")], { machineId: "b", folder: "/srv/loja" });
  assert.deepEqual(found.map(({ machine: { id }, name }) => `${id}:${name}`), ["b:blog", "a:blog", "a:loja"]);
  assert.deepEqual([found[2]!.running, found[2]!.total], [1, 2]);
});

test("projetos: só os que a IDE consegue abrir", () => {
  const wrong = [{ online: false }, { terminal: undefined }, { terminal: { enabled: false, editor: true } }, { terminal: { enabled: true } }, { access: { server: "view" } }];
  assert.deepEqual(projectChoices(wrong.map((more, i) => machine(String(i), more)), { machineId: "0" }), []);
});

test("recentes: dizem de qual servidor são, e levam ao painel se o acesso terminou", () => {
  const saved = new Map([["pmx+1", { panel: PANEL, machineId: "m1", machineName: "vps" }]]);
  const entries = [{ uri: "u1", authority: "pmx+1", path: "/c:/srv/loja" }, { uri: "u2", authority: "", path: "/home/ana/site.code-workspace" }, { uri: "u3", authority: "pmx+9", path: "/srv/x" }];
  const [first, local, lost] = readRecent(entries, saved, new Set(["pmx+1", "pmx+9"]));
  assert.deepEqual([first!.name, first!.server, first!.folder], ["loja", "vps", "C:\\srv\\loja"]);
  assert.equal(new URL(first!.panel!).searchParams.get("folder"), "C:\\srv\\loja");
  assert.deepEqual(local, { uri: "u2", name: "site", folder: "/home/ana/site.code-workspace" });
  assert.deepEqual([lost!.server, lost!.panel], ["servidor desconhecido", undefined]);
  assert.equal(readRecent(entries, saved, new Set())[0]!.panel, undefined);
  assert.equal(fromUriPath("/srv/loja"), "/srv/loja");
});

test("página inicial: o nome de uma pasta não vira parte da página", () => {
  const evil = `"><img src=x onerror="a">`;
  const html = homeSections({ version: "1", panels: [PANEL], look: "dark", recent: [{ uri: evil, name: evil, folder: evil, server: evil }] }).map((section) => section.html).join("");
  assert.ok(!html.includes("<img"));
  assert.match(html, /data-value="dark" aria-pressed="true"/);
  assert.match(homeSections({ version: "1", panels: [], look: "other", recent: [] })[2]!.html, /Nenhum ainda/);
});

test("página inicial: toma o lugar do Bem-vindo da base, e de mais nada", () => {
  const welcome = { input: undefined, isPreview: true };
  assert.equal(isWelcome([welcome]), true);
  assert.equal(isWelcome([]), false);
  assert.equal(isWelcome([{ input: { uri: "arquivo" }, isPreview: true }]), false);
  assert.equal(isWelcome([{ ...welcome, isPreview: false }]), false);
  assert.equal(isWelcome([welcome, welcome]), false);
});

test("acessos: o antigo continua se ainda abre o servidor, e é da mesma pessoa", async (t) => {
  const access = new PanelAccess({ panel: PANEL, machineId: "a", machineName: "a", cookie: "c", privateKey: "k" }, "teste");
  const server = t.mock.method(PanelAccess.prototype, "server", async function (this: PanelAccess) { this.userEmail = "ana"; });
  assert.deepEqual([await access.serves("ana"), await access.serves("bia")], [true, false]);
  server.mock.mockImplementation(async () => { throw new Error("Confirme sua senha"); });
  assert.equal(await access.serves("ana"), false);
});

test("acessos: dois servidores podem usar o mesmo, e ele só é encerrado quando nenhum usa", async (t) => {
  const closed: string[] = [];
  t.mock.method(PanelAccess.prototype, "close", async function (this: PanelAccess) { closed.push(this.saved.cookie); });
  const [vault, state] = [new Map<string, string>(), new Map<string, unknown>()];
  const context = { secrets: { get: async (key: string) => vault.get(key), store: async (key: string, value: string) => void vault.set(key, value) }, globalState: { get: (key: string, or: unknown) => state.get(key) ?? or, update: async (key: string, value: unknown) => void state.set(key, value) } };
  const accesses = new Accesses(context as unknown as ConstructorParameters<typeof Accesses>[0], "teste");
  const access = (cookie: string, machineId: string) => new PanelAccess({ panel: PANEL, machineId, machineName: machineId, cookie, privateKey: "k" }, "teste");
  const [a, b] = [authorityOf(PANEL, "a"), authorityOf(PANEL, "b")];
  await accesses.replace(a, access("c1", "a"));
  assert.equal(await accesses.share((await accesses.get(a))!, { id: "b", name: "Outro" }), b);
  assert.deepEqual([(await accesses.get(b))!.saved.cookie, (await accesses.get(b))!.saved.machineName], ["c1", "Outro"]);
  await accesses.replace(a, access("c2", "a"));
  assert.deepEqual(closed, [], "o outro servidor ainda usa o c1");
  await accesses.replace(b, access("c3", "b"));
  assert.deepEqual(closed, ["c1"]);
});
