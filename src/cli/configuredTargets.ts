import { IdRegistry } from "../config/IdRegistry.ts";
import { ProjectRepository } from "../config/ProjectRepository.ts";
import { TargetResolver, type TargetQuery } from "../config/TargetResolver.ts";
import { paths } from "../storage/paths.ts";

/**
 * Resolve alvos lendo os arquivos direto, para os comandos que funcionam com o daemon
 * fora do ar. Falha se não houver nenhum app.
 */
export function resolveFromFiles(query: TargetQuery): { keys: string[]; ids: ReadonlyMap<string, number> } {
  const ids = new IdRegistry(paths.ids).all();
  const keys = new TargetResolver(new ProjectRepository(paths.config).list(), ids).resolve(query);
  if (!keys.length) throw new Error("Nenhum app cadastrado.");
  return { keys, ids };
}
