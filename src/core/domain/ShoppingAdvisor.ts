import type { ParsedIngredient } from "../catalog/IngredientNormalizer";
import type { Kitchen } from "../catalog/Kitchen";
import { settingTime } from "../dates";
import type { ReceiptImport, ReceiptLine, ReceiptPlan, ReceiptPlanAddition, ReceiptPlanListChange, ShoppingListSnapshot } from "../formats/ReceiptFormat";
import { localizedStandardCompare, trimWhitespace, trimWhitespaceAndNewlines } from "../strings";
import type { ExpiryCalculator } from "./ExpiryCalculator";
import { FoodCategory, ItemUnit, type StorageLocation } from "./FoodTypes";
import type { InventoryItem } from "./InventoryItem";
import { QuantityScaler } from "./QuantityScaler";
import { type LeadingAmount, ShoppingRequest } from "./ShoppingRequest";

/**
 * A rule-based hint for solo shoppers: how long something keeps, and how many
 * meals that realistically covers.
 */
export class QuantityNudge {
  name: string;
  /** Typical shelf life where the food is usually kept. */
  keepsDays: number;
  location: StorageLocation;
  /** Home-cooked meals that fit in that window. */
  meals: number;
  category: FoodCategory;

  constructor(init: { name: string; keepsDays: number; location: StorageLocation; meals: number; category: FoodCategory }) {
    this.name = init.name;
    this.keepsDays = init.keepsDays;
    this.location = init.location;
    this.meals = init.meals;
    this.category = init.category;
  }

  /**
   * Meal counts only make sense for things you cook with; for milk or bread the
   * useful advice is simply to buy less.
   */
  get isCookingIngredient(): boolean {
    switch (this.category) {
      case "produce":
      case "meat":
      case "fish":
        return true;
      default:
        return false;
    }
  }
}

/** A food the user marked as used up, for restock suggestions. */
export interface UsageRecord {
  name: string;
  date: Date;
}

/** Helps the shopping list avoid duplicates and over-buying. */
export class ShoppingAdvisor {
  /**
   * People living alone cook 3 to 5 times a week and often end up eating out,
   * so plans assume the low end.
   */
  static readonly homeMealsPerWeek = 3.0;
  /** Foods that keep longer than this don't need a nudge. */
  static readonly nudgeThresholdDays = 10;
  /** Foods used up within this many days can be suggested again. */
  static readonly restockWindowDays = 21;

  kitchen: Kitchen;

  constructor(kitchen: Kitchen) {
    this.kitchen = kitchen;
  }

  /** Fridge items that already cover `name`, soonest-expiring first. */
  alreadyHave(name: string, inventory: readonly InventoryItem[]): InventoryItem[] {
    const key = this.kitchen.normalizer.keyForItemName(name);
    if (key.length === 0) return [];
    return inventory
      .filter((item) => this.kitchen.catalog.covers(item.key, key))
      .sort((lhs, rhs) => lhs.expiry.getTime() - rhs.expiry.getTime());
  }

  /**
   * Foods the user finished recently and hasn't replaced: a gentle "running low?".
   * Only food that was used counts (tossed food isn't suggested again), newest first,
   * skipping anything already at home or on the list.
   */
  restock(options: {
    used: readonly UsageRecord[];
    inventory: readonly InventoryItem[];
    list: readonly string[];
    now: Date;
    limit?: number;
  }): string[] {
    const { used: records, inventory, list, now } = options;
    const limit = options.limit ?? 4;
    const { normalizer, catalog } = this.kitchen;
    const cutoff = this.kitchen.calculator.adding(-ShoppingAdvisor.restockWindowDays, now);
    const listKeys = list.map((name) => normalizer.keyForItemName(name)).filter((key) => key.length > 0);
    const seen = new Set<string>();
    const result: string[] = [];
    const newestFirst = [...records].sort((lhs, rhs) => rhs.date.getTime() - lhs.date.getTime());
    for (const record of newestFirst) {
      if (record.date.getTime() < cutoff.getTime() || record.date.getTime() > now.getTime()) continue;
      const key = normalizer.keyForItemName(record.name);
      if (key.length === 0 || seen.has(key)) continue;
      seen.add(key);
      if (this.alreadyHave(record.name, inventory).length > 0) continue;
      if (listKeys.some((listKey) => catalog.covers(listKey, key))) continue;
      result.push(normalizer.entryForItemName(record.name)?.name ?? record.name);
      if (result.length === limit) break;
    }
    return result;
  }

  /** A nudge for perishable foods, or null for long-keeping ones and unknown foods. */
  nudge(name: string): QuantityNudge | null {
    const entry = this.kitchen.normalizer.entryForItemName(name);
    if (entry === null) return null;
    const location = entry.storage;
    if (location === "freezer") return null;
    const days = entry.days(location) ?? this.kitchen.catalog.defaults(entry.category)?.days(location) ?? null;
    if (days === null || days <= 0 || days > ShoppingAdvisor.nudgeThresholdDays) return null;
    const meals = Math.max(1, Math.floor((days * ShoppingAdvisor.homeMealsPerWeek) / 7));
    return new QuantityNudge({ name: entry.name, keepsDays: days, location, meals, category: entry.category });
  }

  // Shopping requests

  /**
   * Reads what was typed into the list: "2 lemons", "500g chicken", "2 cans chickpeas".
   * Text without a leading amount is just a name.
   */
  requestTyped(text: string): ShoppingRequest {
    const trimmed = trimWhitespaceAndNewlines(text);
    const scaler = new QuantityScaler(this.kitchen.catalog.cleaner);
    const amount = scaler.leadingAmount(trimmed);
    if (amount === null || amount.rest.length === 0) {
      return new ShoppingRequest({ name: trimmed });
    }
    return ShoppingAdvisor.requestFromAmount(amount.rest, amount);
  }

  /** A missing recipe ingredient, with its amount scaled to what's being cooked. */
  requestFor(ingredient: ParsedIngredient, scaledBy: number): ShoppingRequest {
    const scaler = new QuantityScaler(this.kitchen.catalog.cleaner);
    const line = scaler.scale(trimWhitespace(ingredient.line), scaledBy).text;
    const amount = scaler.leadingAmount(line);
    if (amount === null) {
      return new ShoppingRequest({ name: ingredient.name });
    }
    return ShoppingAdvisor.requestFromAmount(ingredient.name, amount);
  }

  private static requestFromAmount(name: string, amount: LeadingAmount): ShoppingRequest {
    const unit = ItemUnit.fromUnitWord(amount.unit);
    if (unit === null) {
      return new ShoppingRequest({ name, note: amount.text });
    }
    return new ShoppingRequest({ name, quantity: ShoppingAdvisor.purchasable(amount.value, unit), unit });
  }

  /** Whole items for counts and packs (nobody buys half an onion); weights and volumes stay exact. */
  static purchasable(value: number, unit: ItemUnit): number {
    switch (unit) {
      case "count":
      case "pack":
        return Math.max(1, Math.ceil(value));
      default:
        return value;
    }
  }

  // Receipts

  /**
   * Matches receipt lines to the list (the assistant's match first, then the same food
   * by name), works out what's still wanted, and puts every line in the kitchen.
   */
  reconcile(receipt: ReceiptImport, list: readonly ShoppingListSnapshot[]): ReceiptPlan {
    const listKeys = list.map((item) => this.kitchen.normalizer.keyForItemName(item.name));
    const additions: ReceiptPlanAddition[] = [];
    const bought = new Map<number, ReceiptLine[]>();

    for (const line of receipt.lines) {
      const index = this.matchIndex(line, list, listKeys);
      additions.push({ line, listIndex: index });
      if (index !== null) {
        const lines = bought.get(index) ?? [];
        lines.push(line);
        bought.set(index, lines);
      }
    }

    const listChanges: ReceiptPlanListChange[] = [];
    for (const index of [...bought.keys()].sort((lhs, rhs) => lhs - rhs)) {
      const lines = bought.get(index) ?? [];
      const wanted = list[index];
      let remaining: number | null = null;
      if (wanted.quantity !== null && wanted.quantity > 0 && lines.every((line) => line.unit === wanted.unit)) {
        const left = wanted.quantity - lines.reduce((sum, line) => sum + line.quantity, 0);
        remaining = left > 0.0001 ? left : null;
      }
      listChanges.push({ listIndex: index, remaining });
    }
    const notBought = list.map((_, index) => index).filter((index) => !bought.has(index));
    return { additions, listChanges, notBought };
  }

  private matchIndex(line: ReceiptLine, list: readonly ShoppingListSnapshot[], keys: readonly string[]): number | null {
    const { normalizer, catalog } = this.kitchen;
    if (line.listName !== null) {
      const wanted = line.listName.toLowerCase();
      const exact = list.findIndex((item) => item.name.toLowerCase() === wanted);
      if (exact >= 0) return exact;
      const key = normalizer.keyForItemName(line.listName);
      if (key.length > 0) {
        const byKey = keys.indexOf(key);
        if (byKey >= 0) return byKey;
      }
    }
    const key = normalizer.keyForItemName(line.name);
    if (key.length === 0) return null;
    const index = keys.findIndex((listKey) => listKey.length > 0 && catalog.covers(key, listKey));
    return index >= 0 ? index : null;
  }
}

/** One planned daily digest notification. */
export interface Digest {
  fireDate: Date;
  /** Names of the items to mention, most urgent first. */
  itemNames: string[];
}

/**
 * Plans the once-a-day digest. Only days with something to use get a notification,
 * and the content is worked out ahead of time from the current inventory.
 */
export class DigestPlanner {
  calculator: ExpiryCalculator;
  /** Items expiring within this many days of the digest are mentioned (0 = that day). */
  horizonDays: number;

  constructor(calculator: ExpiryCalculator, horizonDays = 1) {
    this.calculator = calculator;
    this.horizonDays = horizonDays;
  }

  /**
   * Digests for the next `days` days at `hour:minute`, skipping days with nothing to use
   * and any time that has already passed today.
   */
  upcoming(options: { items: readonly InventoryItem[]; now: Date; hour: number; minute: number; days?: number }): Digest[] {
    const { items, now, hour, minute } = options;
    const days = options.days ?? 7;
    const result: Digest[] = [];
    for (let offset = 0; offset < Math.max(0, days); offset += 1) {
      const day = this.calculator.adding(offset, now);
      const fireDate = settingTime(day, hour, minute, 0);
      if (Number.isNaN(fireDate.getTime()) || fireDate.getTime() <= now.getTime()) continue;
      const due = items
        .map((item) => ({ item, days: this.calculator.daysUntil(item.expiry, fireDate) }))
        .filter((entry) => entry.days >= 0 && entry.days <= this.horizonDays)
        .sort((lhs, rhs) => {
          if (lhs.days !== rhs.days) return lhs.days - rhs.days;
          const lhsRisk = FoodCategory.riskRank(lhs.item.category);
          const rhsRisk = FoodCategory.riskRank(rhs.item.category);
          if (lhsRisk !== rhsRisk) return lhsRisk - rhsRisk;
          return localizedStandardCompare(lhs.item.name, rhs.item.name);
        });
      if (due.length === 0) continue;
      result.push({ fireDate, itemNames: due.map((entry) => entry.item.name) });
    }
    return result;
  }
}
