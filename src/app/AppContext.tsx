import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { Kitchen } from "../core";
import { KitchenActions } from "./model/kitchenActions";
import { RecipeBook } from "./model/helpers";
import { AppClock, Preferences, Toaster } from "./model/services";
import { KitchenStore, type KitchenData } from "./model/store";
import type { SyncService, SyncState } from "./sync/SyncService";

export interface AppServices {
  store: KitchenStore;
  preferences: Preferences;
  clock: AppClock;
  toaster: Toaster;
  recipeBook: RecipeBook;
  sync: SyncService;
}

const AppContext = createContext<AppServices | null>(null);

export function AppProvider({ services, children }: { services: AppServices; children: ReactNode }) {
  return <AppContext.Provider value={services}>{children}</AppContext.Provider>;
}

export interface AppState extends AppServices {
  data: KitchenData;
  now: Date;
  kitchen: Kitchen;
  /** Actions on the kitchen as of now. */
  actions: KitchenActions;
}

/** The app's services, re-rendering the caller whenever the kitchen, settings or day change. */
export function useApp(): AppState {
  const services = useContext(AppContext);
  if (!services) throw new Error("useApp needs an AppProvider");
  const { store, preferences, clock } = services;
  const storeVersion = useSyncExternalStore(store.subscribe, store.getVersion);
  const preferencesVersion = useSyncExternalStore(preferences.subscribe, preferences.getVersion);
  const clockVersion = useSyncExternalStore(clock.subscribe, clock.getVersion);
  return useMemo(
    () => ({
      ...services,
      data: store.data,
      now: clock.now,
      kitchen: Kitchen.bundled,
      actions: new KitchenActions(store, clock.now),
    }),
    [services, storeVersion, preferencesVersion, clockVersion],
  );
}

/** Dropbox sync and where it's at, re-rendering the caller as that changes. */
export function useSync(): { sync: SyncService; state: SyncState } {
  const services = useContext(AppContext);
  if (!services) throw new Error("useSync needs an AppProvider");
  useSyncExternalStore(services.sync.subscribe, services.sync.getVersion);
  return { sync: services.sync, state: services.sync.state };
}

export function useToast(): Toaster {
  const services = useContext(AppContext);
  if (!services) throw new Error("useToast needs an AppProvider");
  useSyncExternalStore(services.toaster.subscribe, services.toaster.getVersion);
  return services.toaster;
}
