import assert from "node:assert/strict";
import { test } from "node:test";
import "./aliases.ts";

const { appPath, databasePath, filesPath, fromOldLink, GLOBAL_PAGES, issuePath, pagePath, parseRoute, projectPath, serverPath } = await import("../src/lib/route.ts");
const { menuFor } = await import("../src/app/menu.ts");

test("endereços: cada tela volta a ser ela mesma, sem # em nenhum", () => {
  const cases: Array<[string, object]> = [
    ...GLOBAL_PAGES.map((page): [string, object] => [pagePath(page), page === "files" ? { page, machineId: undefined, folder: undefined, file: undefined, at: undefined } : page === "databases" ? { page, machineId: undefined, id: undefined } : { page }]),
    [projectPath("m", "loja"), { page: "project", machineId: "m", project: "loja", tab: "dashboard" }],
    [projectPath("m", "loja", "logs"), { page: "project", machineId: "m", project: "loja", tab: "logs" }],
    [appPath("m", "loja/api"), { page: "app", machineId: "m", key: "loja/api", tab: "dashboard" }],
    [appPath("m", "minha loja/api.v2", "events"), { page: "app", machineId: "m", key: "minha loja/api.v2", tab: "events" }],
    [serverPath("m"), { page: "server", id: "m" }],
    [issuePath("9"), { page: "issue", id: "9" }],
    [databasePath("m", "d"), { page: "databases", machineId: "m", id: "d" }],
    [filesPath("m"), { page: "files", machineId: "m", folder: undefined, file: undefined, at: undefined }],
    [filesPath("m", ""), { page: "files", machineId: "m", folder: "", file: undefined, at: undefined }],
    [filesPath("m", "D:\\sites\\a&b #1", "é?.ts", { line: 12, column: 5 }), { page: "files", machineId: "m", folder: "D:\\sites\\a&b #1", file: "é?.ts", at: "12:5" }],
  ];
  for (const [url, route] of cases) {
    assert.ok(!url.includes("#"), url);
    assert.deepEqual(parseRoute(url), route, url);
  }
});

test("endereços: o que não existe é dito, e não vira outra tela", () => {
  for (const url of ["/nada", "/apps", "/overview", "/projects/m", "/projects/m/loja/nada", "/projects/m/loja/apps", "/projects/m/loja/apps/api/nada", "/logs/x", "/databases/m", "/%E0%A4%A"]) assert.equal(parseRoute(url).page, "missing", url);
});

test("endereços: um link antigo leva à tela de agora", () => {
  assert.equal(fromOldLink("#/app/m/loja/api/logs"), "/projects/m/loja/apps/api/logs");
  assert.equal(fromOldLink("#/project/m/loja"), "/projects/m/loja");
  assert.equal(fromOldLink("#/files/m/%2Fvar%2Fwww/a.ts/12:5"), filesPath("m", "/var/www", "a.ts", { line: 12, column: 5 }));
  assert.equal(fromOldLink("#/servers"), "/projects");
  assert.equal(fromOldLink("#/apps"), "/projects");
  assert.equal(fromOldLink("#/overview"), "/");
  assert.equal(fromOldLink("#titulo"), undefined);
});

test("menu: tem todas as telas, uma vez cada", () => {
  const pages = menuFor({ user: { owner: true } as never, machines: [] }).flatMap(({ items }) => items.map(({ page }) => page));
  assert.deepEqual(pages.toSorted(), [...GLOBAL_PAGES].toSorted());
});
