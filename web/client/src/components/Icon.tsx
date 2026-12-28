import type { ReactNode } from "react";

const PATHS = {
  overview: "M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z",
  servers: "M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01",
  cpu: "M7 7h10v10H7zM10 10h4v4h-4zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4",
  memory: "M6 3h12v18H6zM9 7h6M9 11h6M9 15h6",
  apps: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5l8-4.5M12 12v9",
  issues: "M12 4l9 16H3zM12 10v4M12 17h.01",
  logs: "M4 6h16M4 10h10M4 14h16M4 18h8",
  events: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0a9 9 0 0 1 18 0",
  alerts: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4",
  user: "M16 8a4 4 0 1 1-8 0a4 4 0 0 1 8 0M4 21a8 8 0 0 1 16 0",
  search: "M17 11a6 6 0 1 1-12 0a6 6 0 0 1 12 0M15.5 15.5L20 20",
  menu: "M4 7h16M4 12h16M4 17h16",
  check: "M5 12.5l4.5 4.5L19 7.5",
  restart: "M19 12a7 7 0 1 1-2-5M19 3v5h-5",
  stop: "M7 7h10v10H7z",
  start: "M8 5l11 7-11 7z",
  chevron: "M8 10l4 4 4-4",
  plus: "M12 5v14M5 12h14",
  download: "M12 4v11M7 11l5 5 5-5M5 20h14",
  close: "M6 6l12 12M18 6L6 18",
};
export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }): ReactNode {
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}
