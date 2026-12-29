import type { ReactNode } from "react";

const PATHS = {
  overview: "M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z",
  servers: "M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01",
  cpu: "M7 7h10v10H7zM10 10h4v4h-4zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4",
  memory: "M6 3h12v18H6zM9 7h6M9 11h6M9 15h6",
  apps: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5l8-4.5M12 12v9",
  issues: "M12 4l9 16H3zM12 10v4M12 17h.01",
  logs: "M4 6h16M4 10h10M4 14h16M4 18h8",
  terminal: "M4 5h16v14H4zM7.5 9.5L10 12l-2.5 2.5M12 15h4",
  folder: "M3.5 6h6l2 2.5h9V19h-17z",
  file: "M6 3.5h8l4 4v13H6zM14 3.5v4h4",
  database: "M20 6c0 1.7-3.6 3-8 3S4 7.7 4 6s3.6-3 8-3s8 1.3 8 3M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  events: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0a9 9 0 0 1 18 0",
  alerts: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4",
  user: "M16 8a4 4 0 1 1-8 0a4 4 0 0 1 8 0M4 21a8 8 0 0 1 16 0",
  search: "M17 11a6 6 0 1 1-12 0a6 6 0 0 1 12 0M15.5 15.5L20 20",
  sidebar: "M4 5h16v14H4zM9.5 5v14",
  menu: "M4 7h16M4 12h16M4 17h16",
  check: "M5 12.5l4.5 4.5L19 7.5",
  restart: "M19 12a7 7 0 1 1-2-5M19 3v5h-5",
  sync: "M20 11a8 8 0 0 0-14.5-3.5L4 9M4 4v5h5M4 13a8 8 0 0 0 14.5 3.5L20 15M20 20v-5h-5",
  stop: "M7 7h10v10H7z",
  start: "M8 5l11 7-11 7z",
  chevron: "M8 10l4 4 4-4",
  plus: "M12 5v14M5 12h14",
  download: "M12 4v11M7 11l5 5 5-5M5 20h14",
  more: "M5 11v2M12 11v2M19 11v2M4 12h2M11 12h2M18 12h2",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M17 7a2 2 0 1 1-4 0a2 2 0 0 1 4 0M11 17a2 2 0 1 1-4 0a2 2 0 0 1 4 0",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  key: "M13 9a4 4 0 1 1-8 0a4 4 0 0 1 8 0M12 12l7 7M16 16l2-2",
  eye: "M2.5 12S6 5.5 12 5.5S21.5 12 21.5 12S18 18.5 12 18.5S2.5 12 2.5 12M15 12a3 3 0 1 1-6 0a3 3 0 0 1 6 0",
  "eye-off": "M2.5 12S6 5.5 12 5.5S21.5 12 21.5 12S18 18.5 12 18.5S2.5 12 2.5 12M4 20L20 4",
  expand: "M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7",
  pause: "M8 6v12M16 6v12",
  wrap: "M4 6h16M4 12h13a3 3 0 0 1 0 6h-4M15 15.5L12.5 18l2.5 2.5M4 18h4",
  up: "M8 14l4-4 4 4",
  down: "M8 10l4 4 4-4",
  rise: "M7 17L17 7M9 7h8v8",
  fall: "M7 7l10 10M17 9v8H9",
  exit: "M10 4H5v16h5M14 8l4 4-4 4M18 12H9",
  close: "M6 6l12 12M18 6L6 18",
};
export type IconName = keyof typeof PATHS;

export function Icon({ name }: { name: IconName }): ReactNode {
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}
