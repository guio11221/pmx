import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import net from "node:net";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { WebSocket } from "ws";
import type { LiveMessage, PageMessage } from "../shared/api.ts";
import { createServer } from "../server/createServer.ts";
import { openDatabase, type Database } from "../server/database.ts";

/** Um Postgres onde os testes podem criar e apagar bancos. Sem ele, os testes são pulados. */
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
export const skip = TEST_DATABASE_URL ? false : "defina TEST_DATABASE_URL";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
/** A chave do navegador dos testes, como o servidor a guarda. */
export const deviceKey = publicKey.export({ type: "spki", format: "der" }).toString("base64");
export const signChallenge = (challenge: string, key = privateKey) => sign("sha256", Buffer.from(`pmx-enter:${challenge}`), { key, dsaEncoding: "ieee-p1363" }).toString("base64");
/** Como na página: estas não pedem a chave da tela. */
const OPEN_ROUTES = ["/api/session", "/api/enter", "/api/login", "/api/logout", "/api/setup", "/api/invite", "/api/invite/accept", "/api/ide/enter"];

/** Um painel de verdade com um banco só dele, criado pelas migrações e apagado no fim. */
export class TestPanel {
  url = "";
  db!: Database;
  /** A chave da tela de cada cookie. */
  readonly keys = new Map<string, string>();
  private server!: FastifyInstance;
  private readonly name = `pmx_test_${randomUUID().replaceAll("-", "")}`;

  async open(): Promise<void> {
    await this.admin(`CREATE DATABASE ${this.name}`);
    const database = new URL(TEST_DATABASE_URL!);
    database.pathname = this.name;
    const web = path.join(import.meta.dirname, "..");
    const prisma = path.join(web, "node_modules", "prisma", "build", "index.js");
    execFileSync(process.execPath, [prisma, "migrate", "deploy"], { cwd: web, env: { ...process.env, DATABASE_URL: database.href } });
    const port = await freePort();
    this.url = `http://localhost:${port}`;
    this.db = openDatabase(database.href);
    this.server = await createServer({ databaseUrl: database.href, host: "127.0.0.1", port, publicUrl: this.url, trustProxy: "loopback" });
    await this.server.listen({ host: "127.0.0.1", port });
  }

  async close(): Promise<void> {
    await this.server?.close();
    await this.db?.$disconnect();
    await this.admin(`DROP DATABASE IF EXISTS ${this.name} WITH (FORCE)`);
  }

  /** Abre uma tela: assina o desafio e guarda a chave dela. */
  async enter(cookie: string): Promise<string | undefined> {
    const { challenge } = (await this.request("GET", "/api/session", { cookie })).body;
    const { key } = challenge ? (await this.request("POST", "/api/enter", { cookie, body: { challenge, signature: signChallenge(challenge) } })).body : {};
    if (key) this.keys.set(cookie, key);
    return key;
  }

  /** Um pedido como os da página. `key: ""` faz o pedido sem a chave da tela. */
  async request(method: string, route: string, options: { body?: object; cookie?: string; origin?: string; ip?: string; key?: string } = {}) {
    const { cookie, origin = this.url } = options;
    const isEntry = route === "/api/login" || route === "/api/setup" || route === "/api/invite/accept";
    const body = isEntry ? { deviceKey, ...options.body } : options.body;
    const headers: Record<string, string> = { origin };
    const key = options.key ?? (cookie && !OPEN_ROUTES.includes(route) ? this.keys.get(cookie) ?? (await this.enter(cookie)) : undefined);
    if (key) headers["x-pmx-key"] = key;
    if (options.ip) headers["x-forwarded-for"] = options.ip;
    if (cookie) headers.cookie = cookie;
    if (body) headers["content-type"] = "application/json";
    const response = await fetch(this.url + route, { method, headers, body: body && JSON.stringify(body) });
    const setCookie = response.headers.get("set-cookie") ?? "";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const reply = { status: response.status, body: (await response.json().catch(() => undefined)) as any, cookie: setCookie.split(";")[0]!, setCookie };
    if (isEntry && reply.body?.key) this.keys.set(reply.cookie, reply.body.key);
    return reply;
  }

  async signUp(): Promise<string> {
    const reply = await this.request("POST", "/api/setup", { body: { name: "Ana", email: "Ana@Teste.dev", password: "senha-de-teste" } });
    assert.equal(reply.status, 200);
    return reply.cookie;
  }

  private async admin(sql: string): Promise<void> {
    const db = openDatabase(TEST_DATABASE_URL!);
    try {
      await db.$executeRawUnsafe(sql);
    } finally {
      await db.$disconnect();
    }
  }
}

/** A página, do ponto de vista do servidor. */
export class TestPage {
  readonly messages: LiveMessage[] = [];
  readonly socket: WebSocket;
  closeCode: number | undefined;

  constructor(panel: TestPanel, cookie: string, origin = panel.url, key = panel.keys.get(cookie)) {
    this.socket = new WebSocket(`${panel.url.replace("http", "ws")}/live`, key ? ["pmx", key] : [], { headers: { cookie, origin } });
    this.socket.on("message", (data) => this.messages.push(JSON.parse(String(data)) as LiveMessage));
    this.socket.on("error", () => {});
    this.socket.on("close", (code) => (this.closeCode = code));
  }

  opened(): Promise<boolean> {
    return new Promise((resolve) => this.socket.once("open", () => resolve(true)).once("close", () => resolve(false)));
  }

  send(message: PageMessage): void {
    this.socket.send(JSON.stringify(message));
  }

  /** A última situação da máquina. */
  machine(id: string) {
    return this.messages.flatMap((m) => (m.type === "machine" ? [m.machine] : m.type === "machines" ? m.machines : [])).findLast((m) => m.id === id);
  }

  logLines(): string[] {
    return this.messages.flatMap((m) => (m.type === "log" ? m.lines.map((l) => l.text) : []));
  }

  result(id: string): string[] | undefined {
    return this.messages.flatMap((m) => (m.type === "result" && m.id === id ? [m.errors] : []))[0];
  }
}

async function freePort(): Promise<number> {
  const probe = net.createServer().listen(0, "127.0.0.1");
  await new Promise((r) => probe.once("listening", r));
  const { port } = probe.address() as net.AddressInfo;
  await new Promise((r) => probe.close(r));
  return port;
}
