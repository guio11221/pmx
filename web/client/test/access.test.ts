import assert from "node:assert/strict";
import { test } from "node:test";
import type { MachineInfo } from "../../shared/api.ts";
import type { Grant } from "../../shared/access.ts";
import "./aliases.ts";

const { describeGrants, highest, levelsAbove, projectsOf, toChoices, toGrants } = await import("../src/lib/access.ts");
const { menuFor } = await import("../src/app/menu.ts");

const machine = (access: MachineInfo["access"]) => ({ id: "a", name: "Produção", projects: [{ name: "loja", folder: "/" }], apps: [{ key: "blog/web" }, { key: "loja/api" }], access }) as unknown as MachineInfo;

test("o formulário vai e volta sem mudar as permissões", () => {
  const grants: Grant[] = [{ machineId: undefined, project: undefined, level: "view" }, { machineId: "a", project: undefined, level: "operate" }, { machineId: "a", project: "loja", level: "manage" }];
  assert.deepEqual(toGrants(toChoices(grants)), grants);
  assert.deepEqual(describeGrants(grants, [machine({ projects: [] })]).map((g) => g.place), ["Todos os servidores", "Produção", "loja em Produção"]);
});

test("um projeto só oferece mais do que já vem do servidor, e nunca o servidor inteiro", () => {
  assert.deepEqual(levelsAbove(undefined, true), ["view", "operate", "manage"]);
  assert.deepEqual(levelsAbove("operate", true), ["manage"]);
  assert.deepEqual(levelsAbove("full", true), []);
  assert.deepEqual(levelsAbove("manage", false), ["full"]);
  assert.equal(highest(undefined, "view", "manage"), "manage");
});

test("um projeto com permissão continua na lista depois de sair do servidor", () => {
  assert.deepEqual(projectsOf(machine({ projects: [] }), { "a antigo": "view", "ab outro": "view" }), ["antigo", "blog", "loja"]);
});

test("o menu só tem o que a pessoa usa", () => {
  const pages = (owner: boolean, access: MachineInfo["access"]) => menuFor({ user: { name: "", email: "", twoFactor: false, owner }, machines: [machine(access)] }).flatMap((g) => g.items.map((i) => i.page));
  const limited = pages(false, { projects: [{ name: "loja", level: "manage" }] });
  assert.ok(!["terminal", "files", "databases", "alerts", "team"].some((page) => limited.includes(page as never)));
  const whole = pages(false, { server: "full", projects: [] });
  assert.deepEqual([whole.includes("terminal"), whole.includes("team"), whole.includes("alerts")], [true, false, false]);
  assert.ok(pages(true, { server: "full", projects: [] }).includes("team"));
});
