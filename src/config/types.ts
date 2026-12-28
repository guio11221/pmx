/** Como rodar um app, igual ao que está no config.json ou no pmx.json. */
export interface AppConfig {
  command: string;
  /** Relativo à pasta do projeto. */
  cwd?: string;
  env?: Record<string, string>;
  /** Se informada, é conferida antes de iniciar e repassada ao app como PORT. */
  port?: number;
  /** Reiniciar se cair. Padrão: true. */
  autorestart?: boolean;
}

/** Uma pasta com um ou mais apps. */
export interface Project {
  name: string;
  path: string;
  apps: Map<string, AppConfig>;
  /** Os apps vêm do pmx.json da pasta, e não do config.json. */
  fromFile: boolean;
  /** Por que os apps não puderam ser lidos. */
  error?: string;
}

/** Nome do arquivo opcional que fica no projeto e pode ir para o git. */
export const PROJECT_FILE = "pmx.json";
