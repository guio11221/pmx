import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/app/App.tsx";
import { applyTheme } from "@/lib/theme.ts";
import "./styles/index.css";

/** Depois de uma atualização do painel, uma página que ficou aberta pede partes que não existem mais. Recarregar traz as novas. */
addEventListener("vite:preloadError", () => {
  const last = Number(sessionStorage.getItem("pmx-reloaded"));
  if (Date.now() - last < 30_000) return; // Não era isso: recarregar de novo não ajudaria.
  sessionStorage.setItem("pmx-reloaded", String(Date.now()));
  location.reload();
});

applyTheme();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
