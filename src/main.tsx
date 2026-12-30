import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "@tauri-apps/api/core";
import { Indicator } from "./features/dictation/Indicator";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import { App } from "./app/App";
import "@fontsource-variable/inter";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  isTauri() && getCurrentWindow().label === "indicator" ? (
    <Indicator />
  ) : (
    <HashRouter>
      <App />
    </HashRouter>
  ),
);
