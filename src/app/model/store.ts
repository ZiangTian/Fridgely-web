import type { Cuisine, FoodCategory, ItemUnit, StorageLocation } from "../../core";
import { cuisineFrom, foodCategoryFrom, itemUnitFrom, storageLocationFrom } from "./raw";

// Records follow sync-friendly rules so cross-device sync can be added later without a
// migration: every stored field has a default, nothing is unique but the id, there are
// no required relationships, and enums are stored as their raw strings.

/** Something in the fridge, freezer or pantry. */
export interface FoodItem {
  id: string;
  name: string;
  category: FoodCategory;
  location: StorageLocation;
  quantity: number;
  unit: ItemUnit;
  dateAdded: Date;
  /** Start of the last good day. */
  expiryDate: Date;
  /** True once the user picks a date, so automatic estimates stop overwriting it. */
  isExpiryUserSet: boolean;
  openedDate: Date | null;
  notes: string;
  /** The user's answer to "can this be eaten as it is?". Null follows the catalog. */
  eatsAsIsOverride: boolean | null;
  /** What was paid for it, in the user's currency, if they said. */
  pricePaid: number | null;
}

/** A line on the shopping list. */
export interface ShoppingItem {
  id: string;
  name: string;
  /** How much you want. Zero means "not said". */
  quantity: number;
  unit: ItemUnit;
  /** Anything else: an amount like "½ cup", a brand, "ripe ones". */
  note: string;
  isChecked: boolean;
  dateAdded: Date;
  checkedDate: Date | null;
  /** The recipe this came from, if any. */
  sourceRecipeTitle: string | null;
}

/**
 * A recipe in the user's collection, typed in, imported or one of the built-in starters.
 * Ingredients only: never the method, which stays at `sourceURLString`.
 */
export interface SavedRecipe {
  id: string;
  title: string;
  /** Where the steps are, if the user has a link. */
  sourceURLString: string | null;
  /** How many people it feeds, or meals it makes. Amounts scale from this. */
  servings: number;
  ingredientLines: string[];
  dateAdded: Date;
  cuisine: Cuisine;
  /** A snack, drink or light bite rather than a proper meal. */
  isSmallMeal: boolean;
  /** Set for built-in recipes, so they can be restored without duplicates. */
  starterID: string | null;
  /** Rough energy in one serving, if known. */
  caloriesPerServing: number | null;
  /** Rough protein in one serving, in grams, if known. */
  proteinPerServing: number | null;
}

export type UsageOutcome = "used" | "tossed";

/** A record of something used up or thrown away, for the quiet waste summary. */
export interface UsageEvent {
  id: string;
  itemName: string;
  category: FoodCategory;
  outcome: UsageOutcome;
  date: Date;
}

/** A food the user added to the "how long food keeps" guide. */
export interface GuideEntry {
  id: string;
  name: string;
  fridgeDays: number;
  note: string;
  dateAdded: Date;
}

export interface KitchenData {
  foodItems: FoodItem[];
  shoppingItems: ShoppingItem[];
  savedRecipes: SavedRecipe[];
  usageEvents: UsageEvent[];
  guideEntries: GuideEntry[];
  /** Bookkeeping for sync; the records themselves stay as they are on iOS. */
  stamps: SyncStamps;
}

/**
 * When each record last changed and which were deleted, so two devices can be merged
 * record by record: the newer version of a record wins, and a deletion wins over any
 * version older than it. Times are milliseconds since 1970; a record without a stamp
 * counts as never changed.
 */
export interface SyncStamps {
  changed: Record<string, number>;
  deleted: Record<string, number>;
}

export type RecordCollection = "foodItems" | "shoppingItems" | "savedRecipes" | "usageEvents" | "guideEntries";
export const recordCollections: RecordCollection[] = ["foodItems", "shoppingItems", "savedRecipes", "usageEvents", "guideEntries"];

/** Deletions are remembered this long, so a device that's been away still learns of them. */
export const DELETION_MEMORY_MS = 400 * 24 * 60 * 60 * 1000;

/**
 * Built-in recipes get the same id on every device, so copies made on two devices are
 * one record when they meet, and deleting one deletes it everywhere.
 */
export function starterRecordID(starterID: string): string {
  return `starter-${starterID}`;
}

export function newID(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    try {
      return crypto.randomUUID();
    } catch {
      // Not a secure context: fall through.
    }
  }
  const bytes = new Uint8Array(16);
  (typeof crypto !== "undefined" ? crypto : null)?.getRandomValues?.(bytes);
  if (!bytes.some(Boolean)) for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// MARK: - Factories with defaults

export function makeFoodItem(fields: Partial<FoodItem> & { name: string }): FoodItem {
  const now = new Date();
  return {
    id: newID(),
    category: "other",
    location: "fridge",
    quantity: 1,
    unit: "count",
    dateAdded: now,
    expiryDate: now,
    isExpiryUserSet: false,
    openedDate: null,
    notes: "",
    eatsAsIsOverride: null,
    pricePaid: null,
    ...fields,
  };
}

export function makeShoppingItem(fields: Partial<ShoppingItem> & { name: string }): ShoppingItem {
  return {
    id: newID(),
    quantity: 0,
    unit: "count",
    note: "",
    isChecked: false,
    dateAdded: new Date(),
    checkedDate: null,
    sourceRecipeTitle: null,
    ...fields,
  };
}

export function makeSavedRecipe(fields: Partial<SavedRecipe> & { title: string }): SavedRecipe {
  const recipe: SavedRecipe = {
    id: newID(),
    sourceURLString: null,
    servings: 2,
    ingredientLines: [],
    dateAdded: new Date(),
    cuisine: "other",
    isSmallMeal: false,
    starterID: null,
    caloriesPerServing: null,
    proteinPerServing: null,
    ...fields,
  };
  recipe.servings = Math.max(1, Math.round(recipe.servings));
  return recipe;
}

export function makeUsageEvent(fields: Omit<UsageEvent, "id">): UsageEvent {
  return { id: newID(), ...fields };
}

export function makeGuideEntry(fields: { name: string; fridgeDays: number; note?: string; dateAdded?: Date }): GuideEntry {
  return {
    id: newID(),
    name: fields.name,
    fridgeDays: Math.max(1, Math.round(fields.fridgeDays)),
    note: fields.note ?? "",
    dateAdded: fields.dateAdded ?? new Date(),
  };
}

// MARK: - Decoding (forgiving: anything missing gets its default)

type Raw = Record<string, unknown>;

const str = (value: unknown, fallback = ""): string => (typeof value === "string" ? value : fallback);
const num = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;
const optNum = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const bool = (value: unknown, fallback = false): boolean => (typeof value === "boolean" ? value : fallback);
const optBool = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null);
const date = (value: unknown, fallback: Date): Date => {
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return fallback;
};
const optDate = (value: unknown): Date | null => {
  if (value == null) return null;
  const parsed = date(value, new Date(Number.NaN));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};
const id = (value: unknown): string => (typeof value === "string" && value ? value : newID());

function decodeFood(raw: Raw): FoodItem {
  const now = new Date();
  return {
    id: id(raw.id),
    name: str(raw.name),
    category: foodCategoryFrom(raw.category),
    location: storageLocationFrom(raw.location),
    quantity: num(raw.quantity, 1),
    unit: itemUnitFrom(raw.unit),
    dateAdded: date(raw.dateAdded, now),
    expiryDate: date(raw.expiryDate, now),
    isExpiryUserSet: bool(raw.isExpiryUserSet),
    openedDate: optDate(raw.openedDate),
    notes: str(raw.notes),
    eatsAsIsOverride: optBool(raw.eatsAsIsOverride),
    pricePaid: optNum(raw.pricePaid),
  };
}

function decodeShopping(raw: Raw): ShoppingItem {
  return {
    id: id(raw.id),
    name: str(raw.name),
    quantity: num(raw.quantity, 0),
    unit: itemUnitFrom(raw.unit),
    note: str(raw.note),
    isChecked: bool(raw.isChecked),
    dateAdded: date(raw.dateAdded, new Date()),
    checkedDate: optDate(raw.checkedDate),
    sourceRecipeTitle: typeof raw.sourceRecipeTitle === "string" ? raw.sourceRecipeTitle : null,
  };
}

function decodeRecipe(raw: Raw): SavedRecipe {
  return {
    id: id(raw.id),
    title: str(raw.title),
    sourceURLString: typeof raw.sourceURLString === "string" ? raw.sourceURLString : null,
    servings: Math.max(1, Math.round(num(raw.servings, 2))),
    ingredientLines: Array.isArray(raw.ingredientLines) ? raw.ingredientLines.filter((l): l is string => typeof l === "string") : [],
    dateAdded: date(raw.dateAdded, new Date()),
    cuisine: cuisineFrom(raw.cuisine),
    isSmallMeal: bool(raw.isSmallMeal),
    starterID: typeof raw.starterID === "string" ? raw.starterID : null,
    caloriesPerServing: optNum(raw.caloriesPerServing),
    proteinPerServing: optNum(raw.proteinPerServing),
  };
}

function decodeEvent(raw: Raw): UsageEvent {
  return {
    id: id(raw.id),
    itemName: str(raw.itemName),
    category: foodCategoryFrom(raw.category),
    outcome: raw.outcome === "tossed" ? "tossed" : "used",
    date: date(raw.date, new Date()),
  };
}

function decodeGuide(raw: Raw): GuideEntry {
  return {
    id: id(raw.id),
    name: str(raw.name),
    fridgeDays: Math.max(1, Math.round(num(raw.fridgeDays, 3))),
    note: str(raw.note),
    dateAdded: date(raw.dateAdded, new Date()),
  };
}

const list = <T,>(value: unknown, decode: (raw: Raw) => T): T[] =>
  Array.isArray(value) ? value.filter((v): v is Raw => typeof v === "object" && v !== null).map(decode) : [];

export function emptyData(): KitchenData {
  return { foodItems: [], shoppingItems: [], savedRecipes: [], usageEvents: [], guideEntries: [], stamps: { changed: {}, deleted: {} } };
}

const times = (value: unknown): Record<string, number> => {
  if (typeof value !== "object" || value === null) return {};
  return Object.fromEntries(
    Object.entries(value as Raw).filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1])),
  );
};

export function decodeData(raw: unknown): KitchenData {
  if (typeof raw !== "object" || raw === null) return emptyData();
  const r = raw as Raw;
  const stamps = typeof r.stamps === "object" && r.stamps !== null ? (r.stamps as Raw) : {};
  const data: KitchenData = {
    foodItems: list(r.foodItems, decodeFood),
    shoppingItems: list(r.shoppingItems, decodeShopping),
    savedRecipes: list(r.savedRecipes, decodeRecipe),
    usageEvents: list(r.usageEvents, decodeEvent),
    guideEntries: list(r.guideEntries, decodeGuide),
    stamps: { changed: times(stamps.changed), deleted: times(stamps.deleted) },
  };
  giveStartersTheirIDs(data);
  return data;
}

/** Older saves gave built-in recipes random ids; moves each to its shared id. */
function giveStartersTheirIDs(data: KitchenData): void {
  const taken = new Set(data.savedRecipes.map((recipe) => recipe.id));
  for (const recipe of data.savedRecipes) {
    if (!recipe.starterID) continue;
    const shared = starterRecordID(recipe.starterID);
    if (recipe.id === shared || taken.has(shared)) continue;
    const changed = data.stamps.changed[recipe.id];
    delete data.stamps.changed[recipe.id];
    if (changed !== undefined) data.stamps.changed[shared] = changed;
    taken.delete(recipe.id);
    taken.add(shared);
    recipe.id = shared;
  }
}

/** Each record's content without its bookkeeping, to tell whether it changed. */
function fingerprints(data: KitchenData): Map<string, string> {
  const result = new Map<string, string>();
  for (const collection of recordCollections) {
    for (const record of data[collection]) result.set(record.id, JSON.stringify(record));
  }
  return result;
}

// MARK: - The store

const STORAGE_KEY = "fridgely.kitchen";
const SCHEMA_VERSION = 1;

/**
 * The kitchen's records, kept in this browser's local storage. Records are plain objects
 * changed in place inside `change`, which saves once and tells subscribers when the
 * outermost change finishes.
 */
export class KitchenStore {
  data: KitchenData;
  version = 0;
  private depth = 0;
  private dirty = false;
  private listeners = new Set<() => void>();
  private readonly storage: Storage | null;
  /** Set when saved data couldn't be read; it's left untouched rather than overwritten. */
  readonly loadFailed: boolean = false;

  constructor(options: { inMemory?: boolean } = {}) {
    this.storage = options.inMemory ? null : safeLocalStorage();
    this.data = emptyData();
    const text = this.storage?.getItem(STORAGE_KEY);
    if (text) {
      try {
        const parsed = JSON.parse(text) as Raw;
        this.data = decodeData(parsed.data ?? parsed);
      } catch {
        // A broken store shouldn't stop the app from opening. Work in memory so the user
        // can still look things up; nothing is deleted.
        this.loadFailed = true;
        this.storage = null;
      }
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getVersion = (): number => this.version;

  /**
   * Runs `body`, then stamps what changed, saves and notifies once. Changes may nest.
   * With `pristine`, records added here count as never changed (used for built-in
   * recipes seeded on a new device, so they never override edits made elsewhere).
   */
  change<T>(body: (data: KitchenData) => T, options: { pristine?: boolean } = {}): T {
    if (this.depth === 0) {
      this.before = fingerprints(this.data);
      this.pristine = options.pristine === true;
    }
    this.depth += 1;
    try {
      const result = body(this.data);
      this.dirty = true;
      return result;
    } finally {
      this.depth -= 1;
      if (this.depth === 0 && this.dirty) {
        this.dirty = false;
        this.stamp(Date.now());
        this.version += 1;
        this.save();
        this.listeners.forEach((listener) => listener());
      }
    }
  }

  private before = new Map<string, string>();
  private pristine = false;

  private stamp(now: number): void {
    const { changed, deleted } = this.data.stamps;
    const after = fingerprints(this.data);
    for (const [id, content] of after) {
      const previous = this.before.get(id);
      if (previous === content) continue;
      if (previous === undefined && this.pristine) delete changed[id];
      else changed[id] = now;
      delete deleted[id];
    }
    for (const id of this.before.keys()) {
      if (after.has(id)) continue;
      deleted[id] = now;
      delete changed[id];
    }
    for (const [id, when] of Object.entries(deleted)) {
      if (now - when > DELETION_MEMORY_MS) delete deleted[id];
    }
    this.before = new Map();
  }

  /**
   * Takes the kitchen as merged with another device. Records keep their identity where
   * they already existed, so anything holding one sees the new values. Nothing is
   * stamped: the merged data carries its own stamps.
   */
  applyMerged(next: KitchenData): void {
    for (const collection of recordCollections) reconcile(this.data[collection] as { id: string }[], next[collection] as { id: string }[]);
    this.data.stamps = { changed: { ...next.stamps.changed }, deleted: { ...next.stamps.deleted } };
    this.version += 1;
    this.save();
    this.listeners.forEach((listener) => listener());
  }

  /** Picks up changes saved by another tab. */
  reloadFromStorage(): void {
    const text = this.storage?.getItem(STORAGE_KEY);
    if (!text) return;
    try {
      const parsed = JSON.parse(text) as Raw;
      this.data = decodeData(parsed.data ?? parsed);
      this.version += 1;
      this.listeners.forEach((listener) => listener());
    } catch {
      // Keep what we have.
    }
  }

  get storageKey(): string {
    return STORAGE_KEY;
  }

  private save(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: SCHEMA_VERSION, data: this.data }));
    } catch {
      // Storage full or blocked: keep working in memory.
    }
  }
}

function reconcile<T extends { id: string }>(current: T[], next: T[]): void {
  const existing = new Map(current.map((record) => [record.id, record]));
  const result = next.map((record) => {
    const mine = existing.get(record.id);
    if (!mine) return record;
    Object.assign(mine, record);
    return mine;
  });
  current.splice(0, current.length, ...result);
}

export function safeLocalStorage(): Storage | null {
  try {
    const storage = window.localStorage;
    const probe = "fridgely.probe";
    storage.setItem(probe, "1");
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}
