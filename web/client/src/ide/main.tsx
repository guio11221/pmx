import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { followLinks } from "@/lib/route.ts";
import { applyTheme } from "@/lib/theme.ts";
import { Ide } from "./Ide.tsx";
import "../styles/index.css";
import "./ide.css";

applyTheme();
const root = document.getElementById("root")!;
const page = createRoot(root);
followLinks(root);
page.render(
  <StrictMode>
    <Ide />
  </StrictMode>,
);
