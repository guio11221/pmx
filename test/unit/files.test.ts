import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import type { FileBackup, FileContent, FileList, FileRequest } from "../../src/shared/link.ts";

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
  const ask = <T>(request: FileRequest): T => {
    const { errors, output } = files.handle(request);
    assert.deepEqual(errors, []);
    return (output === undefined ? undefined : JSON.parse(output)) as T;
  };
  const problem = (request: FileRequest): string => files.handle(request).errors[0] ?? "";
  before(() => {
    for (const folder of [at("api"), user, process.env.PMX_HOME!]) fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(at(".env"), "\uFEFFSENHA=um\r\n");
  });
  after(() => fs.rmSync(root, { recursive: true, force: true }));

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
});
