import "@/lib/leaveGuard"; // before the router: see the file
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { QueryProvider } from "@/context/QueryContext";
import App from "./App";
import { handlePreloadError } from "@/lib/chunkReload";
import { ReportRenderError } from "@/export/useReportReady";
// Fonts are imported here, not via `@import` in index.css: Tailwind 4 inlines CSS imports
// without letting Vite rewrite their `url(./files/*.woff2)`, so the font files were never
// emitted and every font 404ed in production.
import "@fontsource-variable/plus-jakarta-sans";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/700.css";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")!, {
  onCaughtError(error, info) {
    if (!(error instanceof ReportRenderError)) console.error(error, info.componentStack);
  },
}).render(
  <React.StrictMode>
    <BrowserRouter>
      <QueryProvider>
        <App />
      </QueryProvider>
    </BrowserRouter>
  </React.StrictMode>
);

window.addEventListener("vite:preloadError", (event) => handlePreloadError(event));

// Register service worker for PWA + offline support (production only to avoid
// stale offline caching during local development). In dev, actively unregister
// any pre-existing worker so the latest source is served.
if ("serviceWorker" in navigator) {
  if (import.meta.env.DEV) {
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => registrations.forEach((r) => r.unregister()))
      .catch((err) => console.warn("Service worker unregister failed:", err));
  } else if (import.meta.env.PROD) {
    window.addEventListener("load", () => {
      navigator.serviceWorker
        .register("/sw.js")
        .then((registration) => {
          const announceWaitingWorker = () => {
            if (registration.waiting) {
              window.dispatchEvent(
                new CustomEvent("service-worker-update", { detail: registration })
              );
            }
          };

          announceWaitingWorker();
          registration.addEventListener("updatefound", () => {
            const installing = registration.installing;
            installing?.addEventListener("statechange", () => {
              if (installing.state === "installed" && navigator.serviceWorker.controller) {
                announceWaitingWorker();
              }
            });
          });
        })
        .catch((err) => {
          console.warn("Service worker registration failed:", err);
        });
    });
  }
}
