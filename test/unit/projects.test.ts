import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import type { ProjectRequest } from "../../src/shared/link.ts";
import type { DaemonReply, DaemonRequest } from "../../src/shared/protocol.ts";
import { readRepoAddress } from "../../src/shared/repoAddress.ts";
import { until } from "../e2e/Sandbox.ts";

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "pmx-projects-")));
process.env.PMX_HOME = path.join(root, "home");
const real = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
process.env.HOME = process.env.USERPROFILE = path.join(root, "usuario");
// O endereço do teste leva a um repositório daqui: nada sai para a rede.
process.env.GIT_CONFIG_GLOBAL = path.join(root, "gitconfig");
process.env.GIT_CONFIG_NOSYSTEM = "1";
fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, `[user]\n\tname = Ana\n\temail = ana@teste.dev\n[init]\n\tdefaultBranch = master\n[url "${root.replaceAll("\\", "/")}/"]\n\tinsteadOf = https://git.teste/ana/\n`);

const { Projects } = await import("../../src/agent/projects/Projects.ts");
const { AnswerStore } = await import("../../src/agent/git/AnswerStore.ts");
const { ProjectRepository } = await import("../../src/config/ProjectRepository.ts");
const { paths } = await import("../../src/storage/paths.ts");

const execute = promisify(execFile);
const git = (cwd: string, ...args: string[]) => execute("git", args, { cwd });
const config = new ProjectRepository(paths.config);
const asked: DaemonRequest[] = [];
let problem: string | undefined;
/** O cadastro de verdade, sem processos. */
const client = {
  async requestIfRunning(request: DaemonRequest): Promise<DaemonReply> {
    asked.push(request);
    if (request.method === "add") config.addApp(request);
    if (request.method === "start" && !request.targets.length) config.registerProjectFile(request.cwd);
    if (request.method === "delete") config.removeProject(request.targets[0]!);
    return { apps: [], errors: request.method === "start" && problem ? [problem] : [] };
  },
};
const projects = new Projects(client as never, new AnswerStore(), () => {});
const ended = () => until("fim", () => projects.setup?.sync.finishedAt !== undefined);
const clone = async (name: string, more: Partial<ProjectRequest & { type: "clone" }> = {}) => {
  assert.deepEqual(await projects.handle({ type: "clone", url: `https://git.teste/ana/${name}.git`, folder: path.join(root, "srv", name), ...more }), []);
  await ended();
  return projects.setup!;
};
const install = async (more: Partial<ProjectRequest & { type: "install" }> = {}) => {
  const { id, plan } = projects.setup!;
  const errors = await projects.handle({ type: "install", id, name: plan!.name, apps: plan!.apps, install: false, build: true, ...more });
  if (!errors.length) await ended();
  return errors;
};
const create = async (name: string, files: Record<string, string>) => {
  const folder = path.join(root, `${name}.git`);
  await git(root, "init", "-q", folder);
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    fs.writeFileSync(path.join(folder, file), content);
  }
  await git(folder, "add", "-A");
  await git(folder, "commit", "-qm", "início");
};

before(async () => {
  fs.mkdirSync(process.env.HOME!);
  await create("loja", {
    "package.json": JSON.stringify({ scripts: { dev: "x", start: "node server.js", build: "node build.js" } }),
    "build.js": `if (!process.env.OK && !require("fs").existsSync(".env")) { console.error("falta o .env"); process.exit(1); }`,
    ".env.example": "PORT=3000\n", ".gitignore": ".env\n",
  });
  await create("site", { "pmx.json": JSON.stringify({ name: "site-novo", apps: { web: { command: "node web.js", port: 4000 } } }) });
});
after(() => {
  Object.assign(process.env, real);
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test("projetos: aceita o endereço como a pessoa o cola", () => {
  const url = (text: string) => readRepoAddress(text).url;
  for (const text of ["ana/loja", "https://github.com/ana/loja", "https://github.com/ana/loja.git", "https://github.com/ana/loja/tree/master/src", " git clone https://github.com/ana/loja/ "]) assert.equal(url(text), "https://github.com/ana/loja.git", text);
  for (const text of ["git@github.com:ana/loja.git", "ssh://git@git.exemplo.com:2222/ana/loja.git"]) assert.deepEqual(readRepoAddress(text), { url: text, name: "loja" });
  assert.equal(url("https://gitlab.com/time/grupo/loja"), "https://gitlab.com/time/grupo/loja.git");
  // O Git tem formas de endereço que executam comandos.
  for (const text of ["", "loja", "ext::sh -c id", "file:///etc", "--upload-pack=id", "-oProxyCommand=id@x:y", "/srv/loja", "https://github.com/ana", "ssh://-oProxyCommand=id/x", "a@b:-x y"]) assert.throws(() => url(text), Error, text);
  assert.throws(() => url("https://ana:senha@github.com/ana/loja"), /Tire o usuário/);
});

test("projetos: baixa, mostra o que achou e só cadastra depois de confirmar", async () => {
  const setup = await clone("loja");
  assert.equal(setup.sync.problem, undefined);
  assert.equal(setup.stage, "review");
  const folder = path.join(root, "srv", "loja");
  assert.deepEqual(setup.plan, { name: "loja", fromFile: false, apps: [{ name: "loja", command: "npm run start", cwd: undefined, port: undefined }], install: true, build: true, envs: [{ folder, exists: false, example: ".env.example" }] });
  assert.deepEqual([config.list(), asked], [[], []]);

  for (const [wrong, reason] of [[{ apps: [] }, /pelo menos um/], [{ apps: [{ name: "a", command: "x", cwd: ".." }] }, /não existe no projeto/], [{ apps: [{ name: "a", command: " " }] }, /command/], [{ name: "../x" }, /inválido/], [{ name: "12" }, /só um número/]] as const) {
    await assert.rejects(async () => { const [error] = await install(wrong as never); if (error) throw new Error(error); }, reason as RegExp);
  }
  assert.deepEqual(config.list(), []);
});

test("projetos: se o build falha, nada é cadastrado, e a tentativa seguinte aproveita tudo", async () => {
  assert.deepEqual(await install(), []);
  assert.match(projects.setup!.sync.problem!.text, /npm run build/);
  assert.match(projects.setup!.sync.steps[0]!.output, /falta o \.env/);
  assert.deepEqual([projects.setup!.stage, projects.setup!.sync.steps.at(-1)!.status, config.list()], ["install", "skipped", []]);

  const folder = path.join(root, "srv", "loja");
  fs.writeFileSync(path.join(folder, ".env"), "PORT=1");
  problem = "loja/loja: a porta 3000 está em uso";
  assert.deepEqual(await install({ apps: [{ name: "api", command: "npm run start", port: 3000 }] }), []);
  assert.match(projects.setup!.sync.steps.at(-1)!.output, /porta 3000/);
  problem = undefined;
  assert.deepEqual(await install({ apps: [{ name: "api", command: "npm run start", port: 3001 }] }), []);
  assert.equal(projects.setup!.stage, "done");
  const [loja] = config.list();
  assert.deepEqual([loja!.path, [...loja!.apps]], [folder, [["api", { command: "npm run start", port: 3001 }]]]);

  await assert.rejects(projects.handle({ type: "clone", url: "https://git.teste/ana/loja", folder }), /já é do projeto loja/);
});

test("projetos: usa o pmx.json do repositório como está", async () => {
  const setup = await clone("site");
  assert.deepEqual([setup.plan!.name, setup.plan!.fromFile, setup.plan!.apps[0]!.command], ["site-novo", true, "node web.js"]);
  assert.deepEqual(await install({ name: "outro", apps: [{ name: "x", command: "rm" }] }), []);
  assert.equal(projects.setup!.stage, "done");
  assert.deepEqual(config.list().map((p) => p.name).sort(), ["loja", "site-novo"]);
});

test("projetos: não mistura com o que já está na pasta", async () => {
  const folder = path.join(root, "srv", "ocupada");
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "importante.txt"), "x");
  assert.match((await clone("loja", { folder })).sync.problem!.text, /Já existe algo/);
  assert.ok(fs.existsSync(path.join(folder, "importante.txt")));
  await git(root, "clone", "-q", "https://git.teste/ana/loja.git", path.join(root, "srv", "pronta"));
  const ready = await clone("loja", { folder: path.join(root, "srv", "pronta") });
  assert.deepEqual([ready.stage, ready.sync.steps[0]!.status], ["review", "skipped"], "o mesmo repositório é aproveitado");
  assert.match((await clone("naoexiste")).sync.problem!.text, /./);
  for (const wrong of ["srv/loja", "", path.parse(root).root, "~"]) await assert.rejects(projects.handle({ type: "clone", url: "ana/loja", folder: wrong }), Error, wrong);
});

test("projetos: remove do PMX, e a pasta só com a confirmação certa", async () => {
  const folder = path.join(root, "srv", "loja");
  assert.match((await projects.handle({ type: "remove", project: "loja", folder: path.join(root, "srv") }))[0]!, /pasta deste projeto mudou/);
  assert.match((await projects.handle({ type: "remove", project: "nada" }))[0]!, /não está mais/);
  assert.deepEqual(await projects.handle({ type: "remove", project: "site-novo" }), []);
  assert.ok(fs.existsSync(path.join(root, "srv", "site")), "sem pedir, a pasta fica");
  // Outro projeto dentro desta pasta não pode ir junto.
  config.addApp({ cwd: path.join(folder), project: undefined, name: "extra", app: { command: "x" } });
  fs.mkdirSync(path.join(folder, "dentro"));
  config.addApp({ cwd: path.join(folder, "dentro"), project: "dentro", name: "app", app: { command: "x" } });
  await assert.rejects(projects.handle({ type: "remove", project: "loja", folder }), /app cadastrado roda nesta pasta/);
  assert.ok(config.list().some((p) => p.name === "loja"), "recusado antes de mexer em qualquer coisa");
  config.removeProject("dentro");
  assert.deepEqual(await projects.handle({ type: "remove", project: "loja", folder }), []);
  assert.deepEqual([fs.existsSync(folder), config.list()], [false, []]);
});
