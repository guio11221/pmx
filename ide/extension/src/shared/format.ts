export function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days) return `${days}d ${hours % 24}h`;
  if (hours) return `${hours}h ${minutes % 60}m`;
  return minutes ? `${minutes}m` : `${seconds}s`;
}

export const megabytes = (bytes: number): string => `${Math.round(bytes / 1024 / 1024).toLocaleString("pt-BR")} MB`;
export const percent = (value: number): string => `${value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
export const clock = (at: number): string => new Date(at).toLocaleTimeString("pt-BR");
export const dateTime = (at: number): string => new Date(at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "medium" });

export function splitKey(key: string): { project: string; name: string } {
  const [project = "", name = ""] = key.split("/");
  return { project, name };
}

/** O nome para mostrar: um projeto com o nome do app não o repete. */
export function shortKey(key: string): string {
  const { project, name } = splitKey(key);
  return project === name ? name : key;
}

/** "Hoje", "Ontem" ou a data. */
export function dayName(at: number, now = Date.now()): string {
  const day = new Date(at);
  const today = new Date(now);
  if (day.toDateString() === today.toDateString()) return "Hoje";
  today.setDate(today.getDate() - 1);
  if (day.toDateString() === today.toDateString()) return "Ontem";
  return day.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
}

export const gigabytes = (bytes: number): string => `${(bytes / 1024 ** 3).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} GB`;
export const count = (value: number): string => value.toLocaleString("pt-BR", { notation: value >= 10_000 ? "compact" : "standard" });
export const ago = (at: number): string => `há ${duration(Date.now() - at)}`;
export const plural = (n: number, one: string, many: string): string => `${count(n)} ${n === 1 ? one : many}`;
export const milliseconds = (ms: number): string => (ms >= 1000 ? `${(ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s` : `${Math.round(ms)} ms`);

/** As letras no lugar de uma foto. */
export const initials = (name: string): string => name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase();

export function bytes(value: number): string {
  if (value < 1024) return `${value} B`;
  const units = ["KB", "MB", "GB", "TB"];
  const step = Math.min(units.length, Math.floor(Math.log2(value) / 10));
  return `${(value / 1024 ** step).toLocaleString("pt-BR", { maximumFractionDigits: value / 1024 ** step < 10 ? 1 : 0 })} ${units[step - 1]}`;
}
