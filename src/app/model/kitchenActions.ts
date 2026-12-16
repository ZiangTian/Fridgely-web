import { Kitchen, type FoodCatalogEntry, type ItemUnit, type ShoppingRequest, type StorageLocation } from "../../core";
import {
  makeFoodItem,
  makeShoppingItem,
  makeUsageEvent,
  type FoodItem,
  type KitchenStore,
  type ShoppingItem,
  type UsageOutcome,
} from "./store";

/** What's needed to put an item back after "Used" or "Tossed". */
export interface Removal {
  snapshot: Omit<FoodItem, "id">;
  eventID: string | null;
}

/** One change adding to the shopping list made, kept so it can be taken back. */
export interface ShoppingChange {
  itemID: string;
  kind: { kind: "created" } | { kind: "updated"; quantity: number; unit: ItemUnit; note: string };
}

/** What adding to the shopping list did. */
export interface ShoppingAddResult {
  /** New lines on the list. */
  added: number;
  /** Lines already on the list whose amount went up. */
  updated: number;
  /** Every change, in order, for taking it back. */
  changes: ShoppingChange[];
}

export const changedAnything = (result: ShoppingAddResult) => result.added + result.updated > 0;

/**
 * Every change to the kitchen goes through here, so expiry estimates, usage records and
 * undo stay consistent wherever the change starts.
 */
export class KitchenActions {
  constructor(
    readonly store: KitchenStore,
    readonly now: Date,
    readonly kitchen: Kitchen = Kitchen.bundled,
  ) {}

  // MARK: Adding

  /** Adds a food with smart defaults: catalog name, category, usual location and an estimated expiry. */
  addFood(
    rawName: string,
    options: { entry?: FoodCatalogEntry | null; location?: StorageLocation | null; quantity?: number; unit?: ItemUnit; price?: number | null } = {},
  ): FoodItem | null {
    const typed = rawName.trim();
    const entry = options.entry ?? null;
    if (typed === "" && !entry) return null;
    const name = entry?.name ?? KitchenActions.displayName(typed);
    const guess = this.kitchen.guess(name, options.location ?? null, this.now);
    let expiry = guess.estimate.expiry;
    if (guess.location === "fridge") {
      const days = this.guideFridgeDays(name);
      if (days !== null) expiry = this.kitchen.calculator.adding(days, this.now);
    }
    const quantity = options.quantity ?? 1;
    const item = makeFoodItem({
      name,
      category: guess.category,
      location: guess.location,
      quantity: quantity > 0 ? quantity : 1,
      unit: options.unit ?? "count",
      dateAdded: this.now,
      expiryDate: expiry,
      pricePaid: options.price ?? null,
    });
    this.store.change((data) => data.foodItems.push(item));
    return item;
  }

  /** Capitalizes the first letter only, keeping the rest as typed ("bbq Sauce" -> "Bbq Sauce"). */
  static displayName(text: string): string {
    if (text === "") return text;
    const first = Array.from(text)[0];
    return first.toUpperCase() + text.slice(first.length);
  }

  // MARK: Editing

  /** Changes plain fields of an item (name, quantity, notes...) and saves. */
  update(item: FoodItem, fields: Partial<Omit<FoodItem, "id">>): void {
    this.store.change(() => Object.assign(item, fields));
  }

  /**
   * Re-estimates the expiry after the location or opened state changes, unless the user
   * picked a date themselves. Moving counts as a fresh start in the new place.
   */
  reestimate(item: FoodItem, fromToday: boolean): void {
    if (item.isExpiryUserSet) return;
    const kitchen = this.kitchen;
    const entry = kitchen.normalizer.entryForItemName(item.name);
    const start = fromToday ? this.now : item.dateAdded;
    const estimate = kitchen.calculator.estimate({
      entry,
      category: item.category,
      location: item.location,
      from: start,
      openedOn: item.openedDate,
      catalog: kitchen.catalog,
    });
    let expiry = estimate.expiry;
    if (item.location === "fridge") {
      const days = this.guideFridgeDays(item.name);
      if (days !== null) {
        expiry = kitchen.calculator.adding(days, start);
        // Opening still shortens it, as it would the catalog's figure.
        const openedDays = entry?.openedDays ?? kitchen.catalog.defaults(item.category)?.openedDays ?? null;
        if (item.openedDate && openedDays != null) {
          const opened = kitchen.calculator.adding(openedDays, item.openedDate);
          if (opened < expiry) expiry = opened;
        }
      }
    }
    this.store.change(() => {
      item.expiryDate = expiry;
    });
  }

  /**
   * Days the user gave a food in the fridge guide, matched by name or by catalog food.
   * These take the place of the catalog's fridge estimate.
   */
  guideFridgeDays(name: string): number | null {
    const entries = this.store.data.guideEntries;
    if (entries.length === 0) return null;
    const normalizer = this.kitchen.normalizer;
    const key = normalizer.keyForItemName(name);
    const match = entries.find(
      (entry) => entry.name.toLowerCase() === name.toLowerCase() || (key !== "" && normalizer.keyForItemName(entry.name) === key),
    );
    return match ? match.fridgeDays : null;
  }

  setLocation(location: StorageLocation, item: FoodItem): void {
    if (item.location === location) return;
    this.store.change(() => {
      item.location = location;
      this.reestimate(item, true);
    });
  }

  setOpened(opened: boolean, item: FoodItem): void {
    this.store.change(() => {
      item.openedDate = opened ? this.now : null;
      this.reestimate(item, false);
    });
  }

  setExpiry(date: Date, item: FoodItem): void {
    this.store.change(() => {
      item.expiryDate = this.kitchen.calculator.startOfDay(date);
      item.isExpiryUserSet = true;
    });
  }

  resetExpiryToEstimate(item: FoodItem): void {
    this.store.change(() => {
      item.isExpiryUserSet = false;
      this.reestimate(item, false);
    });
  }

  // MARK: Using up

  /**
   * Removes an item and records the outcome. Pass null to remove without counting it
   * (for items added by mistake).
   */
  remove(item: FoodItem, outcome: UsageOutcome | null): Removal {
    const { id: _id, ...snapshot } = item;
    void _id;
    let eventID: string | null = null;
    this.store.change((data) => {
      if (outcome) {
        const event = makeUsageEvent({ itemName: item.name, category: item.category, outcome, date: this.now });
        data.usageEvents.push(event);
        eventID = event.id;
      }
      data.foodItems = data.foodItems.filter((other) => other.id !== item.id);
    });
    return { snapshot: { ...snapshot }, eventID };
  }

  /** Puts a removed item back and forgets the usage record. */
  undo(removal: Removal): void {
    this.store.change((data) => {
      data.foodItems.push(makeFoodItem({ ...removal.snapshot }));
      if (removal.eventID) data.usageEvents = data.usageEvents.filter((event) => event.id !== removal.eventID);
    });
  }

  // MARK: Shopping

  /** Adds names to the shopping list, skipping ones already on it and unchecked. */
  addNamesToShoppingList(names: string[], fromRecipe: string | null = null): number {
    return this.addToShoppingList(
      names.map((name) => ({ name, quantity: null, unit: "count" as ItemUnit, note: "" })),
      fromRecipe,
    ).added;
  }

  /**
   * Adds requests to the list. A food that's already there (and not yet checked off) isn't
   * added twice: amounts in the same unit add up, and a missing amount is filled in.
   */
  addToShoppingList(requests: ShoppingRequest[], fromRecipe: string | null = null): ShoppingAddResult {
    const normalizer = this.kitchen.normalizer;
    const result: ShoppingAddResult = { added: 0, updated: 0, changes: [] };
    this.store.change((data) => {
      const byKey = new Map<string, ShoppingItem>();
      for (const item of data.shoppingItems) {
        if (!item.isChecked) byKey.set(normalizer.keyForItemName(item.name), item);
      }
      for (const request of requests) {
        const name = request.name.trim();
        if (name === "") continue;
        const key = normalizer.keyForItemName(name);
        const existing = byKey.get(key);
        if (existing) {
          const before: ShoppingChange["kind"] = { kind: "updated", quantity: existing.quantity, unit: existing.unit, note: existing.note };
          if (merge(request, existing)) {
            result.updated += 1;
            result.changes.push({ itemID: existing.id, kind: before });
          }
          continue;
        }
        const item = makeShoppingItem({
          name: KitchenActions.displayName(name),
          quantity: request.quantity ?? 0,
          unit: request.unit,
          note: request.note,
          sourceRecipeTitle: fromRecipe,
          dateAdded: this.now,
        });
        data.shoppingItems.push(item);
        byKey.set(key, item);
        result.added += 1;
        result.changes.push({ itemID: item.id, kind: { kind: "created" } });
      }
    });
    return result;
  }

  /**
   * Takes back changes made by `addToShoppingList`: new lines go, updated ones get their
   * old amount and note back. Lines removed since then are left alone.
   */
  revert(changes: ShoppingChange[]): void {
    this.store.change((data) => {
      for (const change of [...changes].reverse()) {
        const item = data.shoppingItems.find((other) => other.id === change.itemID);
        if (!item) continue;
        if (change.kind.kind === "created") {
          data.shoppingItems = data.shoppingItems.filter((other) => other.id !== item.id);
        } else {
          item.quantity = change.kind.quantity;
          item.unit = change.kind.unit;
          item.note = change.kind.note;
        }
      }
    });
  }

  updateShoppingItem(item: ShoppingItem, fields: Partial<Omit<ShoppingItem, "id">>): void {
    this.store.change(() => Object.assign(item, fields));
  }

  toggleChecked(item: ShoppingItem): void {
    this.store.change(() => {
      item.isChecked = !item.isChecked;
      item.checkedDate = item.isChecked ? this.now : null;
    });
  }

  deleteShoppingItems(ids: string[]): ShoppingItem[] {
    const set = new Set(ids);
    let removed: ShoppingItem[] = [];
    this.store.change((data) => {
      removed = data.shoppingItems.filter((item) => set.has(item.id));
      data.shoppingItems = data.shoppingItems.filter((item) => !set.has(item.id));
    });
    return removed;
  }

  restoreShoppingItems(items: ShoppingItem[]): void {
    this.store.change((data) => {
      for (const { id: _id, ...fields } of items) {
        void _id;
        data.shoppingItems.push(makeShoppingItem(fields));
      }
    });
  }

  /** Moves bought items into the kitchen in one step, with estimated expiry dates. */
  moveToKitchen(items: ShoppingItem[]): FoodItem[] {
    const added: FoodItem[] = [];
    this.store.change((data) => {
      for (const shopping of items) {
        const amount = shopping.quantity > 0 ? shopping.quantity : null;
        const item = this.addFood(shopping.name, { quantity: amount ?? 1, unit: amount === null ? "count" : shopping.unit });
        if (item) added.push(item);
        data.shoppingItems = data.shoppingItems.filter((other) => other.id !== shopping.id);
      }
    });
    return added;
  }

  // MARK: Bulk

  removeAllFood(): void {
    this.store.change((data) => {
      data.foodItems = [];
    });
  }
}

/** Folds a second request for the same food into an existing line. Returns whether anything changed. */
function merge(request: ShoppingRequest, item: ShoppingItem): boolean {
  let changed = false;
  if (request.quantity != null) {
    if (item.quantity <= 0) {
      item.quantity = request.quantity;
      item.unit = request.unit;
      changed = true;
    } else if (item.unit === request.unit) {
      item.quantity += request.quantity;
      changed = true;
    }
  }
  const note = request.note.trim();
  if (note !== "" && !item.note.toLowerCase().includes(note.toLowerCase())) {
    item.note = item.note === "" ? note : `${item.note} + ${note}`;
    changed = true;
  }
  return changed;
}
