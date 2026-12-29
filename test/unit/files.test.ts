import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { after, before, describe, test } from "node:test";
import type { FileBackup, FileContent, FileFind, FileList, FileRequest, FileSearch, GitOriginal, GitStatus } from "../../src/shared/link.ts";

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "pmx-files-")));
const user = path.join(root, "usuario");
process.env.PMX_HOME = path.join(root, "home");
// Os testes apagam arquivos: nem a pasta do usuário é a de verdade.
process.env.HOME = process.env.USERPROFILE = user;
assert.equal(os.homedir(), user);
const { Files } = await import("../../src/agent/files/Files.ts");

describe("arquivos da máquina", () => {
  const project = path.join(root, "loja");
  const files = new Files(true, () => [path.join(project, "api")]);
  const at = (...names: string[]) => path.join(project, ...names);
  type Direct = Parameters<typeof files.handle>[0];
  const seek = async <T>(request: FileRequest): Promise<T> => {
    const { errors, output } = await files.answer(request);
    assert.deepEqual(errors, []);
    return JSON.parse(output!) as T;
  };
  const ask = <T>(request: Direct): T => {
    const { errors, output } = files.handle(request);
    assert.deepEqual(errors, []);
    return (output === undefined ? undefined : JSON.parse(output)) as T;
  };
  const problem = (request: Direct): string => files.handle(request).errors[0] ?? "";
  before(() => {
    for (const folder of [at("api"), user, process.env.PMX_HOME!]) fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(at(".env"), "\uFEFFSENHA=um\r\n");
  });
  after(() => fs.rmSync(root, { recursive: true, force: true }));

  test("move e duplica, sem passar por cima de nada", () => {
    fs.mkdirSync(at("destino"));
    fs.writeFileSync(at("a.txt"), "a");
    ask({ type: "copy", path: at("a.txt"), name: "b.txt" });
    ask({ type: "move", path: at("b.txt"), folder: at("destino") });
    assert.equal(fs.readFileSync(at("destino", "b.txt"), "utf8"), "a");
    assert.match(problem({ type: "copy", path: at("a.txt"), name: "a.txt" }), /Já existe/);
    assert.match(problem({ type: "copy", path: at("a.txt"), name: "../a.txt" }), /barras/);
    assert.match(problem({ type: "copy", path: at("destino"), name: "outra" }), /arquivos/);
    fs.writeFileSync(at("b.txt"), "outro");
    assert.match(problem({ type: "move", path: at("b.txt"), folder: at("destino") }), /Já existe/);
    assert.match(problem({ type: "move", path: at("destino"), folder: at("destino") }), /dentro dela mesma/);
    assert.match(problem({ type: "move", path: at("api"), folder: at("destino") }), /app cadastrado/);
    for (const name of ["destino", "a.txt", "b.txt"]) ask({ type: "delete", path: at(name) });
  });

  test("git: mostra o que mudou, faz o commit só do que foi escolhido e volta atrás", async () => {
    const repo = path.join(root, "repo");
    const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
    const put = (name: string, text: string) => { fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true }); fs.writeFileSync(path.join(repo, name), text); };
    const status = async (folder = repo) => { const { files: found, ...rest } = await seek<GitStatus>({ type: "git-status", path: folder }); return { ...rest, files: found.map((f) => `${f.state} ${f.path}`) }; };
    const fails = async (request: FileRequest) => (await files.answer(request)).errors[0] ?? "";
    fs.mkdirSync(repo);
    assert.deepEqual(await status(), { files: [], ahead: 0, behind: 0 }, "uma pasta sem Git");
    git("init", "-q", "-b", "principal");
    for (const [name, value] of [["core.autocrlf", "false"], ["user.name", "Ana"], ["user.email", "ana@teste.dev"]]) git("config", name!, value!);
    put("a.txt", "um\n"); put("b.txt", "um\n"); put("src/ação nova.ts", "um\n");
    git("add", "."); git("commit", "-qm", "primeiro");
    put("a.txt", "dois\n"); put("src/ação nova.ts", "dois\n"); put("novo[1].txt", "novo\n"); put("separado.txt", "x\n");
    git("add", "separado.txt");
    fs.rmSync(path.join(repo, "b.txt"));
    const all = await status(path.join(repo, "src"));
    assert.deepEqual([all.root, all.branch], [repo, "principal"]);
    assert.deepEqual(all.files.sort(), ["changed a.txt", "changed src/ação nova.ts", "deleted b.txt", "new novo[1].txt", "new separado.txt"]);
    assert.deepEqual(await seek<GitOriginal>({ type: "git-original", path: path.join(repo, "src", "ação nova.ts") }), { content: "um\n" });
    assert.deepEqual(await seek<GitOriginal>({ type: "git-original", path: path.join(repo, "novo[1].txt") }), {});

    // Um gancho que recusa não deixa nada separado.
    const hook = path.join(repo, ".git", "hooks", "pre-commit");
    fs.mkdirSync(path.dirname(hook), { recursive: true });
    fs.writeFileSync(hook, "#!/bin/sh\necho 'os testes falharam'\nexit 1\n", { mode: 0o755 });
    assert.match(await fails({ type: "git-commit", path: repo, files: ["novo[1].txt"], message: "x" }), /os testes falharam/);
    assert.equal(git("diff", "--cached", "--name-only"), "separado.txt");
    fs.rmSync(hook);

    await files.answer({ type: "git-commit", path: repo, files: ["b.txt", "novo[1].txt", "src/ação nova.ts"], message: "-segundo\n\ncom detalhes" }).then((r) => assert.deepEqual(r.errors, []));
    assert.equal(git("log", "-1", "--format=%B"), "-segundo\n\ncom detalhes");
    assert.deepEqual((await status()).files, ["changed a.txt", "new separado.txt"]);
    assert.equal(git("diff", "--cached", "--name-only"), "separado.txt", "o que já estava separado continua");

    assert.match(await fails({ type: "git-discard", path: repo, files: ["a.txt", "b.txt"] }), /ficou velha/);
    assert.equal(fs.readFileSync(path.join(repo, "a.txt"), "utf8"), "dois\n", "nada voltou pela metade");
    assert.equal(await fails({ type: "git-discard", path: repo, files: ["a.txt", "separado.txt"] }), "");
    assert.deepEqual((await status()).files, []);
    assert.equal(fs.readFileSync(path.join(repo, "a.txt"), "utf8"), "um\n");
    const [kept] = ask<FileBackup[]>({ type: "backups", path: path.join(repo, "a.txt") });
    assert.equal(ask({ type: "read-backup", path: path.join(repo, "a.txt"), at: kept!.at }), "dois\n", "o descartado fica nas versões anteriores");

    // Um conflito fica para o terminal.
    git("switch", "-qc", "outro"); put("a.txt", "outro\n"); git("commit", "-qam", "outro");
    git("switch", "-q", "principal"); put("a.txt", "daqui\n"); git("commit", "-qam", "daqui");
    assert.throws(() => execFileSync("git", ["merge", "outro"], { cwd: repo, stdio: "ignore" }));
    assert.deepEqual((await status()).files, ["conflict a.txt"]);
    assert.match(await fails({ type: "git-discard", path: repo, files: ["a.txt"] }), /conflito/);
  });

  test("sem a permissão do servidor, nada funciona", () => {
    assert.match(new Files(false, () => []).handle({ type: "list", path: "" }).errors[0]!, /pmx link --terminal/);
  });

  test("lista uma pasta, com a de cima", () => {
    const list = ask<FileList>({ type: "list", path: project });
    assert.deepEqual([list.path, list.parent, list.total], [project, root, 2]);
    assert.deepEqual(list.entries.map((e) => [e.name, e.kind]).sort(), [[".env", "file"], ["api", "folder"]]);
    assert.equal(ask<FileList>({ type: "list", path: "" }).path, user);
    assert.match(problem({ type: "list", path: "loja" }), /completo/);
    assert.match(problem({ type: "list", path: at("nada") }), /não existe mais/);
  });

  test("grava, guarda o que havia antes e não apaga a mudança de outra pessoa", () => {
    const first = ask<FileContent>({ type: "read", path: at(".env") });
    assert.equal(first.content, "\uFEFFSENHA=um\r\n", "o começo e as quebras de linha chegam como estão");
    const { version } = ask<FileContent>({ type: "write", path: at(".env"), content: "SENHA=dois\n", version: first.version });
    assert.match(problem({ type: "write", path: at(".env"), content: "SENHA=velha\n", version: first.version }), /mudou no servidor/);
    assert.equal(fs.readFileSync(at(".env"), "utf8"), "SENHA=dois\n");
    ask({ type: "write", path: at(".env"), content: "SENHA=dois\n", version });
    const backups = ask<FileBackup[]>({ type: "backups", path: at(".env") });
    assert.equal(backups.length, 1, "gravar igual não gasta uma cópia");
    assert.equal(ask({ type: "read-backup", path: at(".env"), at: backups[0]!.at }), first.content);
    let current = version;
    for (let i = 0; i < 12; i++) current = ask<FileContent>({ type: "write", path: at(".env"), content: `SENHA=${i}\n`, version: current }).version;
    assert.equal(ask<FileBackup[]>({ type: "backups", path: at(".env") }).length, 10);
  });

  test("cria sem passar por cima do que existe, e recusa o que não é texto", () => {
    ask({ type: "write", path: at("novo.txt"), content: "oi" });
    assert.match(problem({ type: "write", path: at("novo.txt"), content: "outro" }), /Já existe/);
    ask({ type: "create-folder", path: at("pasta") });
    fs.writeFileSync(at("foto.png"), Buffer.from([0x89, 0x50, 0, 1]));
    fs.writeFileSync(at("latin.txt"), Buffer.from([0xe7, 0xe3, 0x6f]));
    for (const name of ["foto.png", "latin.txt"]) assert.match(problem({ type: "read", path: at(name) }), /não é um texto/);
    assert.match(problem({ type: "read", path: at("pasta") }), /não é um arquivo/);
    if (process.platform !== "win32") {
      ask({ type: "write", path: at(".env.local"), content: "A=1" });
      assert.equal(fs.statSync(at(".env.local")).mode & 0o777, 0o600);
    }
  });

  test("renomeia e apaga, menos a pasta do usuário, o PMX e onde um app roda", () => {
    ask({ type: "rename", path: at("novo.txt"), name: "velho.txt" });
    assert.match(problem({ type: "rename", path: at("velho.txt"), name: "foto.png" }), /Já existe/);
    assert.match(problem({ type: "rename", path: at("velho.txt"), name: "../fora.txt" }), /barras/);
    ask({ type: "delete", path: at("velho.txt") });
    ask({ type: "delete", path: at("pasta") });
    assert.match(problem({ type: "delete", path: at("velho.txt") }), /não existe mais/);
    for (const folder of [project, at("api")]) assert.match(problem({ type: "delete", path: folder }), /app cadastrado/);
    assert.match(problem({ type: "rename", path: at("api"), name: "outra" }), /app cadastrado/);
    for (const folder of [root, user, process.env.PMX_HOME!]) assert.match(problem({ type: "delete", path: folder }), /do sistema ou do PMX/);
    assert.ok(fs.existsSync(at("api")));
  });

  test("apagar um link não apaga o que ele aponta", { skip: process.platform === "win32" }, () => {
    fs.mkdirSync(at("dados"));
    fs.writeFileSync(at("dados", "a.txt"), "1");
    fs.symlinkSync(at("dados"), at("atalho"));
    ask({ type: "delete", path: at("atalho") });
    assert.ok(fs.existsSync(at("dados", "a.txt")));
  });

  test("envia e baixa em partes, e só troca o arquivo quando chega inteiro", () => {
    const send = (offset: number, text: string, last: boolean, replace = false) => ({ type: "upload", path: at("dados.csv"), offset, data: Buffer.from(text).toString("base64"), last, replace }) as const;
    ask(send(0, "a;b\n", false));
    assert.ok(!fs.existsSync(at("dados.csv")));
    ask(send(4, "1;2\n", true));
    assert.equal(fs.readFileSync(at("dados.csv"), "utf8"), "a;b\n1;2\n");
    assert.match(problem(send(0, "x", true)), /Já existe/);
    ask(send(0, "novo", false, true));
    assert.match(problem(send(99, "x", true, true)), /interrompido/);
    files.close();
    assert.equal(fs.readFileSync(at("dados.csv"), "utf8"), "a;b\n1;2\n");
    assert.ok(!fs.readdirSync(project).some((name) => name.endsWith(".pmx-envio")));
    const part = ask<{ data: string; bytes: number }>({ type: "download", path: at("dados.csv"), offset: 4 });
    assert.deepEqual([Buffer.from(part.data, "base64").toString(), part.bytes], ["1;2\n", 8]);
  });

  test("acha pelo nome e pelo texto, sem entrar no que é baixado ou gerado", async () => {
    const top = path.join(root, "busca");
    const put = (file: string, text: string | Buffer) => { fs.mkdirSync(path.dirname(path.join(top, file)), { recursive: true }); fs.writeFileSync(path.join(top, file), text); };
    put("a.ts", "const porta = 1;\nPORTA();\nportaria();\n");
    put(path.join("src", "b.ts"), `${"x".repeat(500)} porta ${"y".repeat(500)}`);
    put(path.join("dist", "a.js"), "porta");
    put(path.join("node_modules", "c.js"), "porta");
    put("foto.png", Buffer.from("porta\0"));
    const { files: found, cut } = await seek<FileFind>({ type: "find", path: top });
    assert.deepEqual([found.sort(), cut], [["a.ts", path.join("dist", "a.js"), "foto.png", path.join("src", "b.ts")], false]);
    const search = async (query: string, matchCase = false, wholeWord = false) => (await seek<FileSearch>({ type: "search", path: top, query, matchCase, wholeWord })).matches;
    assert.deepEqual((await search("porta")).map((m) => [m.file, m.line, m.column]), [["a.ts", 1, 7], ["a.ts", 2, 1], ["a.ts", 3, 1], [path.join("src", "b.ts"), 1, 502]]);
    assert.deepEqual((await search("porta", true, true)).map((m) => m.line), [1, 1]);
    for (const m of await search("porta")) assert.equal(m.text.slice(m.at, m.at + 5).toLowerCase(), "porta");
    assert.ok((await search("porta")).every((m) => m.text.length <= 240));
    assert.deepEqual(await search("(a+)+$"), [], "o texto é procurado como está");
    const [old] = await Promise.all([seek<FileSearch>({ type: "search", path: top, query: "porta", matchCase: false, wholeWord: false }), search("nada")]);
    assert.equal(old.cut, true, "a busca nova encerra a anterior");
    assert.match((await files.answer({ type: "find", path: path.join(top, "sumiu") })).errors[0]!, /não existe mais/);
    assert.match((await new Files(false, () => []).answer({ type: "find", path: top })).errors[0]!, /pmx link --terminal/);
  });
});
