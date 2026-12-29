import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { MAX_EDIT_BYTES, type FileContent, type FileList, type FileRequest } from "../../src/shared/link.ts";
import { Sandbox, until } from "../../test/e2e/Sandbox.ts";
import { readFileRequest } from "../server/live/readState.ts";
import { TERMINAL_LOCKED, type NewToken } from "../shared/api.ts";
import { skip, TestPage, TestPanel } from "./TestPanel.ts";

test("arquivos: só passam pedidos conhecidos, e nada é cortado", () => {
  assert.deepEqual(readFileRequest({ type: "write", path: "/a", content: "x", version: "v", mode: 777 }), { type: "write", path: "/a", content: "x", version: "v" });
  assert.deepEqual(readFileRequest({ type: "list", path: "" }), { type: "list", path: "" });
  assert.deepEqual(readFileRequest({ type: "find", path: "", extra: 1 }), { type: "find", path: "" });
  assert.deepEqual(readFileRequest({ type: "search", path: "/a", query: " x ", matchCase: true, wholeWord: false }), { type: "search", path: "/a", query: " x ", matchCase: true, wholeWord: false });
  assert.deepEqual(readFileRequest({ type: "git-commit", path: "/a", files: ["b", "c d"], message: " oi \n", extra: 1 }), { type: "git-commit", path: "/a", files: ["b", "c d"], message: "oi" });
  assert.deepEqual(readFileRequest({ type: "move", path: "/a", folder: "/b" }), { type: "move", path: "/a", folder: "/b" });
  for (const wrong of [
    { type: "git-commit", path: "/a", files: [], message: "x" }, { type: "git-commit", path: "/a", files: ["b"], message: "  " }, { type: "git-discard", path: "/a", files: ["b\0"] }, { type: "git-discard", path: "/a", files: [5] },
    { type: "git-discard", path: "/a", files: Array(301).fill("b") }, { type: "git-push", path: "/a" }, { type: "copy", path: "/a", name: "b/c" }, { type: "move", path: "/a" },
    { type: "search", path: "/a", query: "", matchCase: true, wholeWord: false }, { type: "search", path: "/a", query: "a\nb", matchCase: true, wholeWord: false }, { type: "search", path: "/a", query: "a".repeat(301), matchCase: true, wholeWord: false },
    null, { type: "exec", path: "/a" }, { type: "delete", path: "" }, { type: "delete" }, { type: "read", path: "/a\0" }, { type: "read", path: "a".repeat(5000) },
    { type: "write", path: "/a", content: "a".repeat(MAX_EDIT_BYTES + 1), version: "v" }, { type: "write", path: "/a", content: "x", version: 5 },
    { type: "rename", path: "/a", name: "../b" }, { type: "rename", path: "/a", name: "" }, { type: "upload", path: "/a", offset: 0, data: "a".repeat(2 ** 21) },
  ]) assert.equal(readFileRequest(wrong), undefined);
});

describe("arquivos pelo painel", { skip }, () => {
  const panel = new TestPanel();
  const box = new Sandbox();
  const env = path.join(box.project, ".env");
  let cookie = "";
  let machine: NewToken;
  let page: TestPage;
  let last = 0;
  const ask = async (request: FileRequest, from = page) => {
    const id = `f${++last}`;
    from.send({ type: "files", id, machineId: machine.id, request });
    await until("resposta", () => from.result(id) !== undefined);
    const reply = from.messages.find((m) => m.type === "result" && m.id === id) as { errors: string[]; output?: string };
    return { problem: reply.errors[0], data: reply.output === undefined ? undefined : JSON.parse(reply.output) };
  };
  before(async () => {
    await Promise.all([panel.open(), box.open()]);
    fs.writeFileSync(env, "SENHA=segredo-antigo\n");
    cookie = await panel.signUp();
    machine = (await panel.request("POST", "/api/machines", { cookie, body: { name: "Servidor" } })).body;
    const [, , url, token] = machine.command.split(" ");
    assert.equal((await box.pmx("link", url!, token!)).code, 0);
    page = new TestPage(panel, cookie);
    await until("terminal informado", () => page.machine(machine.id)?.terminal?.files === true);
  });
  after(async () => {
    page?.socket.terminate();
    await Promise.all([panel.close(), box.close()]);
  });

  test("exige a permissão do servidor e a senha confirmada", async () => {
    assert.match((await ask({ type: "read", path: env })).problem!, /pmx link --terminal/);
    assert.equal((await box.pmx("link", "--terminal")).code, 0);
    await until("liberado", () => page.machine(machine.id)?.terminal?.enabled === true);
    assert.equal((await ask({ type: "read", path: env })).problem, TERMINAL_LOCKED);
    assert.equal((await panel.request("POST", "/api/terminal/unlock", { cookie, body: { password: "senha-de-teste" } })).status, 200);
    assert.ok(((await ask({ type: "list", path: box.project })).data as FileList).entries.some((e) => e.name === ".env"));

    const other = (await panel.request("POST", "/api/login", { body: { email: "ana@teste.dev", password: "senha-de-teste" } })).cookie;
    const stranger = new TestPage(panel, other);
    assert.ok(await stranger.opened());
    assert.equal((await ask({ type: "read", path: env }, stranger)).problem, TERMINAL_LOCKED, "a senha confirmada vale só para um login");
    stranger.socket.terminate();
  });

  test("grava e registra quem mudou, sem guardar o que há no arquivo", async () => {
    const { content, version } = (await ask({ type: "read", path: env })).data as FileContent;
    assert.equal(content, "SENHA=segredo-antigo\n");
    assert.equal((await ask({ type: "write", path: env, content: "SENHA=segredo-novo\n", version })).problem, undefined);
    assert.equal(fs.readFileSync(env, "utf8"), "SENHA=segredo-novo\n");
    assert.match((await ask({ type: "write", path: env, content: "x", version })).problem!, /mudou no servidor/);
    const rows = (await panel.request("GET", `/api/activity?machineId=${machine.id}`, { cookie })).body as Array<{ action: string; detail: string; problem?: string }>;
    assert.deepEqual(rows.map((r) => [r.action, r.detail, r.problem !== undefined]), [["file-write", env, true], ["file-write", env, false]]);
    assert.ok(!JSON.stringify(await panel.db.activity.findMany()).includes("segredo"));
  });

  test("acha arquivos e textos no projeto, sem registrar como mudança", async () => {
    assert.ok((await ask({ type: "find", path: box.project })).data.files.includes(".env"));
    const { matches } = (await ask({ type: "search", path: box.project, query: "segredo-NOVO", matchCase: false, wholeWord: false })).data;
    assert.deepEqual(matches.map((m: { file: string; line: number }) => [m.file, m.line]), [[".env", 1]]);
    const actions = (await panel.request("GET", `/api/activity?machineId=${machine.id}`, { cookie })).body as Array<{ action: string }>;
    assert.ok(actions.every(({ action }) => action === "file-write"));
  });

  test("baixa um arquivo com qualquer conteúdo", async () => {
    fs.writeFileSync(path.join(box.project, "foto.bin"), Buffer.from([0, 255, 10]));
    const { data } = await ask({ type: "download", path: path.join(box.project, "foto.bin"), offset: 0 });
    assert.deepEqual([[...Buffer.from(data.data, "base64")], data.bytes], [[0, 255, 10], 3]);
  });
});
