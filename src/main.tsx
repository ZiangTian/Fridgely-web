import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { AppProvider, type AppServices } from "./app/AppContext";
import { RecipeBook } from "./app/model/helpers";
import { AppClock, Preferences, Toaster } from "./app/model/services";
import { KitchenStore, safeLocalStorage } from "./app/model/store";
import { DropboxClient } from "./app/sync/dropbox";
import { SyncService } from "./app/sync/SyncService";
import "./app/design/theme.css";
import "./app/design/components.css";
import "./app/design/screens.css";

// Development builds accept ?memory=1 for a throwaway store that never touches saved
// data, and ?now=2026-12-16 to pin the date.
const params = new URLSearchParams(window.location.search);
const inMemory = import.meta.env.DEV && params.get("memory") === "1";
const pinned = import.meta.env.DEV && params.get("now") ? new Date(`${params.get("now")}T09:00:00`) : null;

const store = new KitchenStore({ inMemory });
const preferences = new Preferences({ inMemory });
const storage = inMemory ? null : safeLocalStorage();
const sync = new SyncService(store, preferences, new DropboxClient(storage), storage);

const services: AppServices = {
  store,
  preferences,
  clock: new AppClock(pinned && !Number.isNaN(pinned.getTime()) ? pinned : null),
  toaster: new Toaster(),
  recipeBook: new RecipeBook(),
  sync,
};
sync.start();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppProvider services={services}>
      <App />
    </AppProvider>
  </StrictMode>,
);

// Ask the browser to keep the kitchen even when the device is short on space.
if (import.meta.env.PROD) void navigator.storage?.persist?.().catch(() => false);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // Offline support is a bonus; the app works without it.
    });
  });
}
