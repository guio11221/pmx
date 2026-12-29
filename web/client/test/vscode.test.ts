import assert from "node:assert/strict";
import { test } from "node:test";
import "./aliases.ts";

const { editorCommand, editorLink, guessSsh, LOCAL, parseSsh, seemsLocal } = await import("../src/lib/vscode.ts");
const hex = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("hex");

test("VS Code: lê o endereço SSH e recusa o que poderia virar outra coisa", () => {
  assert.deepEqual(parseSsh(" root@192.168.0.5:2222 "), { host: "192.168.0.5", user: "root", port: 2222 });
  assert.deepEqual(parseSsh("loja"), { host: "loja" });
  for (const bad of ["", "root@", "-oProxyCommand=x", "root@-x", "a b", "root@host:0", "root@host:70000", "host/pasta", "host?x=1", 'host"', "a@b@c"]) assert.equal(parseSsh(bad), undefined, bad);
});

test("VS Code: o link abre a pasta, e com a linha abre o arquivo", () => {
  assert.equal(editorLink("vscode", "loja", "/srv/minha loja"), "vscode://vscode-remote/ssh-remote+loja/srv/minha%20loja");
  assert.equal(editorLink("cursor", "root@10.0.0.1", "/srv/a#b.ts", 12), `cursor://vscode-remote/ssh-remote+${hex({ hostName: "10.0.0.1", user: "root" })}/srv/a%23b.ts:12`);
  assert.equal(editorLink("vscode", "Loja:22", "C:\\apps\\loja"), `vscode://vscode-remote/ssh-remote+${hex({ hostName: "Loja", port: 22 })}/C:/apps/loja`);
  assert.equal(editorLink("vscode", LOCAL, "C:\\apps\\loja\\a.ts", 3), "vscode://file/C:/apps/loja/a.ts:3");
  assert.equal(editorLink("vscode", "a b", "/srv"), undefined);
});

test("VS Code: o comando abre a mesma pasta, sem nada que o terminal interprete", () => {
  assert.equal(editorCommand("vscode", "loja", "/srv/loja"), 'code --folder-uri "vscode-remote://ssh-remote+loja/srv/loja"');
  assert.equal(editorCommand("vscode", LOCAL, "/srv/loja"), 'code --folder-uri "file:///srv/loja"');
  assert.doesNotMatch(editorCommand("vscode", "loja", '/srv/$(x)`"%PATH%')!.slice(19, -1), /[$`"]/);
});

test("VS Code: o endereço vem do IP com que o servidor se conectou", () => {
  assert.equal(guessSsh("root", "192.168.0.5", "localhost"), "root@192.168.0.5");
  assert.equal(guessSsh("root", "192.168.0.5", "painel.loja.com"), "root@192.168.0.5");
  // Junto do painel, vale o endereço com que a pessoa abriu o painel.
  assert.equal(guessSsh("root", "127.0.0.1", "192.168.0.9"), "root@192.168.0.9");
  for (const [ip, host] of [["::1", "localhost"], ["fe80::1", "192.168.0.9"], [undefined, "192.168.0.9"]] as const) assert.equal(guessSsh("PC\\ana", ip, host), "ana@");
  assert.equal(guessSsh(undefined, undefined, "localhost"), "");
});

test("VS Code: reconhece o projeto que está no próprio computador", () => {
  assert.equal(seemsLocal("D:\\apps\\loja", true, "192.168.0.7", "192.168.0.5"), true);
  assert.equal(seemsLocal("D:\\apps\\loja", false, "127.0.0.1", "localhost"), false);
  assert.equal(seemsLocal("/srv/loja", true, "127.0.0.1", "localhost"), false);
  assert.equal(seemsLocal("/home/ana/loja", false, "127.0.0.1", "localhost"), true);
  assert.equal(seemsLocal("/srv/loja", false, "192.168.0.7", "localhost"), false);
  assert.equal(seemsLocal("/srv/loja", false, "127.0.0.1", "192.168.0.5"), false);
});
