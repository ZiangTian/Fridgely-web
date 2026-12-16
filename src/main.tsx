import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { AppProvider, type AppServices } from "./app/AppContext";
import { RecipeBook } from "./app/model/helpers";
import { AppClock, Preferences, Toaster } from "./app/model/services";
import { KitchenStore } from "./app/model/store";
import "./app/design/theme.css";
import "./app/design/components.css";
import "./app/design/screens.css";

// Development builds accept ?memory=1 for a throwaway store that never touches saved
// data, and ?now=2026-12-16 to pin the date.
const params = new URLSearchParams(window.location.search);
const inMemory = import.meta.env.DEV && params.get("memory") === "1";
const pinned = import.meta.env.DEV && params.get("now") ? new Date(`${params.get("now")}T09:00:00`) : null;

const services: AppServices = {
  store: new KitchenStore({ inMemory }),
  preferences: new Preferences({ inMemory }),
  clock: new AppClock(pinned && !Number.isNaN(pinned.getTime()) ? pinned : null),
  toaster: new Toaster(),
  recipeBook: new RecipeBook(),
};

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppProvider services={services}>
      <App />
    </AppProvider>
  </StrictMode>,
);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // Offline support is a bonus; the app works without it.
    });
  });
}
