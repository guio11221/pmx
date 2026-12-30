import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { cleanInstallers, downloadInstaller, isNewer, readRelease, updateMode } from "../extension/src/updates.ts";

const sha256 = "a".repeat(64);

test("versão: compara os números, e não as letras", () => {
  assert.deepEqual([["0.10.0", "0.9.0"], ["1.0.0", "0.9.9"], ["0.1.0", "0.1.0"], ["0.1.0", "0.2.0"], ["1.0.0", "1.0.1"]].map(([a, b]) => isNewer(a!, b!)), [true, true, false, false, false]);
});

test("versão: procura sozinha, a não ser que a pessoa escolha outra coisa", () => {
  assert.equal(updateMode("default", { defaultValue: "default" }), "default");
  assert.equal(updateMode("none", { defaultValue: "none" }), "default");
  assert.equal(updateMode("none", { defaultValue: "none", globalValue: "none" }), "none");
  assert.equal(updateMode("manual", { defaultValue: "none", globalValue: "manual" }), "manual");
  assert.equal(updateMode("none", { defaultValue: "default" }), "none");
});

test("versão: só aceita uma notícia inteira, de um endereço seguro", () => {
  const news = (more: object = {}, version = "1.2.3") => ({ version, files: { "win32-x64": { name: "PMX-IDE.exe", url: "https://a.com/PMX-IDE.exe", sha256, ...more } } });
  assert.equal(readRelease(news(), "win32-x64")?.file.name, "PMX-IDE.exe");
  assert.equal(readRelease(news(), "linux-x64"), undefined);
  for (const wrong of [undefined, null, "x", news({}, "1.2"), news({ url: "http://a.com/x.exe" }), news({ name: "../x.exe" }), news({ name: ".." }), news({ sha256: "" })]) assert.equal(readRelease(wrong, "win32-x64"), undefined, JSON.stringify(wrong));
});

test("versão: baixa uma vez, recusa um arquivo trocado e apaga os que já serviram", async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "pmx-ide-"));
  let asked = 0;
  const server = createServer((_, response) => response.end(`instalador ${++asked && ""}`));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const url = `http://localhost:${(server.address() as AddressInfo).port}/x.exe`;
  const release = (sum: string) => ({ version: "0.2.0", file: { name: "x.exe", url, sha256: sum } });
  await assert.rejects(downloadInstaller(release(sha256), folder), /diferente do esperado/);
  assert.deepEqual(fs.readdirSync(path.join(folder, "0.2.0")), []);
  const good = release(createHash("sha256").update("instalador ").digest("hex"));
  const percents: number[] = [];
  const file = await downloadInstaller(good, folder, (percent) => percents.push(percent));
  assert.equal(percents.at(-1), 100);
  assert.equal(await downloadInstaller(good, folder, () => assert.fail("baixou de novo")), file);
  assert.equal(asked, 2);
  cleanInstallers(folder, "0.1.0");
  assert.ok(fs.existsSync(file));
  cleanInstallers(folder, "0.2.0");
  assert.deepEqual(fs.readdirSync(folder), []);
});
