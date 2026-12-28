import type { AppConfig } from "../../config/types.ts";

/** Dá descrição e sugestões de cada campo nos editores. */
const SCHEMA_URL = "https://raw.githubusercontent.com/guio11221/pmx/master/schema/pmx.schema.json";

/**
 * Monta o conteúdo do pmx.json com todos os controles à vista, mesmo os desligados (null),
 * para a pessoa ver o que dá para configurar sem consultar a documentação.
 */
export function buildProjectFile(name: string, apps: ReadonlyMap<string, AppConfig>): Record<string, unknown> {
  return {
    $schema: SCHEMA_URL,
    name,
    apps: Object.fromEntries([...apps].map(([appName, app]) => [appName, withAllControls(app)])),
  };
}

function withAllControls(app: AppConfig): Record<keyof AppConfig, unknown> {
  return {
    command: app.command,
    cwd: app.cwd ?? ".",
    port: app.port ?? null,
    health: app.health ?? null,
    maxMemory: app.maxMemory ?? null,
    autorestart: app.autorestart ?? true,
    restartAt: app.restartAt ?? null,
    metrics: app.metrics ?? true,
    env: app.env ?? {},
  };
}
