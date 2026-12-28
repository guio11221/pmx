import fs from "node:fs";
import path from "node:path";

const envFile = path.join(import.meta.dirname, "..", ".env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

export interface Config {
  databaseUrl: string;
  host: string;
  port: number;
  /** Endereço público, sem barra no final. */
  publicUrl: string;
  /** Os endereços dos seus proxies. Só o que eles informam é aceito: confiar em qualquer um deixaria o visitante inventar o próprio IP. */
  trustProxy: string | false;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  if (!env.DATABASE_URL) throw new Error("Falta DATABASE_URL. Copie web/.env.example para web/.env e ajuste o endereço do Postgres.");
  const port = Number(env.PORT ?? 7690);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`PORT inválida: "${env.PORT}"`);
  const publicUrl = env.PUBLIC_URL ?? `http://localhost:${port}`;
  if (!URL.canParse(publicUrl)) throw new Error(`PUBLIC_URL inválida: "${publicUrl}"`);
  return {
    databaseUrl: env.DATABASE_URL,
    host: env.HOST ?? "127.0.0.1",
    port,
    publicUrl: publicUrl.replace(/\/+$/, ""),
    trustProxy: env.TRUST_PROXY === "true" ? "loopback" : env.TRUST_PROXY && env.TRUST_PROXY !== "false" ? env.TRUST_PROXY : false,
  };
}
