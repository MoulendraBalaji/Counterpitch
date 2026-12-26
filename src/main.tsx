import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouteApp } from "./RouteApp";
import "./styles/tokens.css";
import "./styles/app.css";
import "./styles/ui.css";
import "./styles/features.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element.");

createRoot(root).render(
  <StrictMode>
    <RouteApp />
  </StrictMode>,
);
