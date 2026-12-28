import { loadConfig } from "./config.ts";
import { createServer } from "./createServer.ts";

// Ponto de entrada do painel web.

try {
  const config = loadConfig();
  const app = await createServer(config, { level: "warn" });
  await app.listen({ host: config.host, port: config.port });
  console.log(`Painel em ${config.publicUrl}`);
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => void app.close().then(() => process.exit(0)));
  }
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
