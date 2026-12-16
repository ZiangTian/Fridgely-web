import { Kitchen, type CookingMode, type FoodCategory, type MealPrepPlan, type MealPrepStorage, MealPrepStorageCases } from "../../core";
import type { IconName } from "../design/Icon";
import { safeLocalStorage } from "./store";

/** Something components can subscribe to with `useSyncExternalStore`. */
export abstract class Observable {
  version = 0;
  private listeners = new Set<() => void>();
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getVersion = (): number => this.version;
  protected notify(): void {
    this.version += 1;
    this.listeners.forEach((listener) => listener());
  }
}

// MARK: - Clock

/**
 * The app's notion of "now". Views read it instead of calling `new Date()`, so the day
 * rolls over cleanly while the app is open and tests can pin a date.
 */
export class AppClock extends Observable {
  now: Date;
  private readonly pinned: boolean;
  private timer: number | null = null;

  constructor(pinnedTo: Date | null = null) {
    super();
    this.now = pinnedTo ?? new Date();
    this.pinned = pinnedTo !== null;
    if (!this.pinned && typeof window !== "undefined") {
      const refresh = () => this.refresh();
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") refresh();
      });
      window.addEventListener("focus", refresh);
      window.addEventListener("pageshow", refresh);
      this.scheduleMidnight();
    }
  }

  /** Call when the app comes back to the foreground. */
  refresh(): void {
    if (this.pinned) return;
    const next = new Date();
    const dayChanged = next.toDateString() !== this.now.toDateString();
    this.now = next;
    if (dayChanged) this.scheduleMidnight();
    this.notify();
  }

  private scheduleMidnight(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    const next = new Date(this.now);
    next.setHours(24, 0, 5, 0);
    this.timer = window.setTimeout(() => this.refresh(), Math.max(1000, next.getTime() - Date.now()));
  }
}

// MARK: - Toaster

export interface Toast {
  id: number;
  message: string;
  icon: IconName;
  undo?: () => void;
}

/** A small, transient confirmation at the bottom of the screen with an optional Undo. */
export class Toaster extends Observable {
  current: Toast | null = null;
  private counter = 0;
  private timer: number | null = null;

  show(message: string, icon: IconName, undo?: () => void): void {
    this.counter += 1;
    this.current = { id: this.counter, message, icon, undo };
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.dismiss(), 4000);
    this.notify();
  }

  performUndo(): void {
    const undo = this.current?.undo;
    this.dismiss();
    undo?.();
  }

  dismiss(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
    if (this.current) {
      this.current = null;
      this.notify();
    }
  }
}

// MARK: - Preferences

export type PreferencesMode = "single" | "mealPrep";
export type FridgeGrouping = "urgency" | "location";

interface PreferenceValues {
  mode: PreferencesMode;
  mealPrepMeals: number;
  mealPrepStorage: MealPrepStorage;
  /**
   * True once the user has swiped (or long-pressed) a food to mark it used or tossed,
   * which retires the hint on Today.
   */
  learnedSwipe: boolean;
  /** Built-in foods the user removed from the fridge guide, by catalog name. */
  hiddenGuideFoods: string[];
  /** True once the built-in recipes have been copied into the collection. */
  seededStarterRecipes: boolean;
  /** Icons the user picked, keyed by food (its catalog key). A missing key means automatic. */
  customIcons: Record<string, string>;
  /** Staples assumed to be on hand. Null means "use the bundled defaults". */
  customStaples: string[] | null;
  fridgeGrouping: FridgeGrouping;
  /** When a synced setting last changed here (milliseconds since 1970; 0 for never). */
  syncedChangedAt: number;
}

/** Settings that follow the user to their other devices; the rest stay with this one. */
const syncedKeys = ["mode", "mealPrepMeals", "mealPrepStorage", "hiddenGuideFoods", "customIcons", "customStaples"] as const;
type SyncedKey = (typeof syncedKeys)[number];
export type SyncedSettings = Pick<PreferenceValues, SyncedKey | "syncedChangedAt">;

const PREFERENCES_KEY = "fridgely.preferences";

const defaults = (): PreferenceValues => ({
  mode: "single",
  mealPrepMeals: 4,
  mealPrepStorage: "fridge3",
  learnedSwipe: false,
  hiddenGuideFoods: [],
  seededStarterRecipes: false,
  customIcons: {},
  customStaples: null,
  fridgeGrouping: "urgency",
  syncedChangedAt: 0,
});

/**
 * User settings, kept in local storage. Kept small on purpose: every setting is a
 * decision the user might have to make.
 */
export class Preferences extends Observable {
  private values: PreferenceValues;
  private readonly storage: Storage | null;

  constructor(options: { inMemory?: boolean } = {}) {
    super();
    this.storage = options.inMemory ? null : safeLocalStorage();
    this.values = defaults();
    const text = this.storage?.getItem(PREFERENCES_KEY);
    if (text) {
      try {
        this.values = Preferences.decode(JSON.parse(text));
      } catch {
        // Keep the defaults.
      }
    }
  }

  private static decode(raw: unknown): PreferenceValues {
    const base = defaults();
    if (typeof raw !== "object" || raw === null) return base;
    const r = raw as Record<string, unknown>;
    const strings = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : null);
    const values: PreferenceValues = {
      mode: r.mode === "mealPrep" ? "mealPrep" : "single",
      mealPrepMeals: typeof r.mealPrepMeals === "number" && r.mealPrepMeals > 0 ? Math.round(r.mealPrepMeals) : base.mealPrepMeals,
      mealPrepStorage: MealPrepStorageCases.includes(r.mealPrepStorage as MealPrepStorage) ? (r.mealPrepStorage as MealPrepStorage) : base.mealPrepStorage,
      learnedSwipe: r.learnedSwipe === true,
      hiddenGuideFoods: strings(r.hiddenGuideFoods) ?? [],
      seededStarterRecipes: r.seededStarterRecipes === true,
      customIcons:
        typeof r.customIcons === "object" && r.customIcons !== null
          ? Object.fromEntries(Object.entries(r.customIcons as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string"))
          : {},
      customStaples: strings(r.customStaples),
      fridgeGrouping: r.fridgeGrouping === "location" ? "location" : "urgency",
      syncedChangedAt: typeof r.syncedChangedAt === "number" && Number.isFinite(r.syncedChangedAt) ? r.syncedChangedAt : 0,
    };
    // Settings chosen before sync existed carry no time. Count them as changed, so they
    // win over another device's untouched defaults.
    if (values.syncedChangedAt === 0 && JSON.stringify(Preferences.pickSynced(values)) !== JSON.stringify(Preferences.pickSynced(base))) {
      values.syncedChangedAt = 1;
    }
    return values;
  }

  /** Reads synced settings from another device, with defaults for anything missing. */
  static decodeSynced(raw: unknown): SyncedSettings {
    return Preferences.pickSynced(Preferences.decode(raw));
  }

  private static pickSynced(values: PreferenceValues): SyncedSettings {
    const picked = { syncedChangedAt: values.syncedChangedAt } as SyncedSettings;
    for (const key of syncedKeys) (picked as Record<string, unknown>)[key] = values[key];
    return picked;
  }

  /** The settings to share with other devices, and when they last changed here. */
  get syncedSettings(): SyncedSettings {
    return Preferences.pickSynced(this.values);
  }

  /** Takes settings synced from another device, without counting it as a change here. */
  applySyncedSettings(settings: SyncedSettings): void {
    this.values = { ...this.values, ...settings };
    this.save();
    this.notify();
  }

  /** Picks up changes saved by another tab. */
  reloadFromStorage(): void {
    const text = this.storage?.getItem(PREFERENCES_KEY);
    if (!text) return;
    try {
      this.values = Preferences.decode(JSON.parse(text));
      this.notify();
    } catch {
      // Keep what we have.
    }
  }

  get storageKey(): string {
    return PREFERENCES_KEY;
  }

  private set<K extends keyof PreferenceValues>(key: K, value: PreferenceValues[K]): void {
    this.values = { ...this.values, [key]: value };
    if ((syncedKeys as readonly string[]).includes(key)) this.values.syncedChangedAt = Date.now();
    this.save();
    this.notify();
  }

  private save(): void {
    try {
      this.storage?.setItem(PREFERENCES_KEY, JSON.stringify(this.values));
    } catch {
      // Storage full or blocked: keep working in memory.
    }
  }

  get mode() { return this.values.mode; }
  set mode(value: PreferencesMode) { this.set("mode", value); }
  get mealPrepMeals() { return this.values.mealPrepMeals; }
  set mealPrepMeals(value: number) { this.set("mealPrepMeals", value); }
  get mealPrepStorage() { return this.values.mealPrepStorage; }
  set mealPrepStorage(value: MealPrepStorage) { this.set("mealPrepStorage", value); }
  get learnedSwipe() { return this.values.learnedSwipe; }
  set learnedSwipe(value: boolean) { if (this.values.learnedSwipe !== value) this.set("learnedSwipe", value); }
  get hiddenGuideFoods() { return this.values.hiddenGuideFoods; }
  set hiddenGuideFoods(value: string[]) { this.set("hiddenGuideFoods", value); }
  get seededStarterRecipes() { return this.values.seededStarterRecipes; }
  set seededStarterRecipes(value: boolean) { this.set("seededStarterRecipes", value); }
  get customIcons() { return this.values.customIcons; }
  set customIcons(value: Record<string, string>) { this.set("customIcons", value); }
  get customStaples() { return this.values.customStaples; }
  set customStaples(value: string[] | null) { this.set("customStaples", value); }
  get fridgeGrouping() { return this.values.fridgeGrouping; }
  set fridgeGrouping(value: FridgeGrouping) { this.set("fridgeGrouping", value); }

  get mealPrepPlan(): MealPrepPlan {
    return { meals: this.mealPrepMeals, storage: this.mealPrepStorage };
  }

  get cookingMode(): CookingMode {
    return this.mode === "single" ? { kind: "single" } : { kind: "mealPrep", plan: this.mealPrepPlan };
  }

  get staples(): string[] {
    return this.customStaples ?? Kitchen.bundled.defaultStaples;
  }

  // MARK: Icons

  /** One choice covers the same food however it's written ("Baby spinach" and "Spinach"). */
  iconKey(name: string, kitchen: Kitchen = Kitchen.bundled): string {
    const key = kitchen.normalizer.keyForItemName(name);
    return key === "" ? name.trim().toLowerCase() : key;
  }

  /** The icon to show for a food: the user's pick, else Fridgely's. */
  icon(name: string, category: FoodCategory, kitchen: Kitchen = Kitchen.bundled): string {
    return this.customIcons[this.iconKey(name, kitchen)] ?? kitchen.foodIcon(name, category);
  }

  hasCustomIcon(name: string, kitchen: Kitchen = Kitchen.bundled): boolean {
    return this.customIcons[this.iconKey(name, kitchen)] !== undefined;
  }

  /** Remembers an icon for a food from now on. Null goes back to automatic. */
  setIcon(icon: string | null, name: string, kitchen: Kitchen = Kitchen.bundled): void {
    const key = this.iconKey(name, kitchen);
    if (key === "") return;
    const next = { ...this.customIcons };
    if (icon) next[key] = icon;
    else delete next[key];
    this.customIcons = next;
  }
}
