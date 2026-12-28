import type { ReactNode } from "react";

const PATHS = {
  servers: "M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01",
  apps: "M12 3l8 4.5v9L12 21l-8-4.5v-9z",
  issues: "M8 9a4 4 0 0 1 8 0v6a4 4 0 0 1-8 0zM12 9v10M4 7l4 3M20 7l-4 3M3 13h5M16 13h5M4 20l4-3M20 20l-4-3",
  logs: "M4 6h16M4 10h10M4 14h16M4 18h8",
  events: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0a9 9 0 0 1 18 0",
  alerts: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4",
  dashboard: "M4 18a9 9 0 1 1 16 0M12 14l4-5",
  cpu: "M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4",
  memory: "M6 3h12v18H6zM9 7h6M9 11h6M9 15h6",
  restart: "M19 12a7 7 0 1 1-2-5M19 3v5h-5",
  stop: "M6 6h12v12H6z",
  start: "M7 4l12 8-12 8z",
  chevron: "M8 10l4 4 4-4",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  key: "M14 10a4 4 0 1 1-8 0a4 4 0 0 1 8 0M14 10h7v4M18 10v3",
};
export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }): ReactNode {
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}
