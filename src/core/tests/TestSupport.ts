import { CategoryDefaults, FoodCatalog, FoodCatalogEntry } from "../catalog/FoodCatalog";
import { BundledData, Kitchen } from "../catalog/Kitchen";
import { TextCleaner } from "../catalog/TextCleaner";
import { ExpiryCalculator } from "../domain/ExpiryCalculator";
import type { FoodCategory, StorageLocation } from "../domain/FoodTypes";
import { RecipeCandidate, type InventoryItem, type PreparedRecipe } from "../domain/InventoryItem";

// Shared fixtures: local-time dates, a small hand-written catalog and helpers.
// Domain tests use this catalog so they don't change when the bundled data grows.

/** A local date; `month` counts from 1 like a calendar. */
function date(year: number, month: number, day: number, hour = 12, minute = 0): Date {
  return new Date(year, month - 1, day, hour, minute);
}

const lexicon = BundledData.decode("lexicon").lexicon;
const cleaner = new TextCleaner(lexicon);

const defaults: Partial<Record<FoodCategory, CategoryDefaults>> = {
  produce: new CategoryDefaults({ fridgeDays: 5, freezerDays: 240, pantryDays: 3, mealPrep: "sturdy", prepDays: 4, freezes: true }),
  dairy: new CategoryDefaults({ fridgeDays: 7, freezerDays: 60, pantryDays: 0, openedDays: 5, mealPrep: "sturdy", prepDays: 3, freezes: true }),
  meat: new CategoryDefaults({ fridgeDays: 2, freezerDays: 120, pantryDays: 0, mealPrep: "sturdy", prepDays: 3, freezes: true }),
  fish: new CategoryDefaults({ fridgeDays: 1, freezerDays: 90, pantryDays: 0, mealPrep: "sturdy", prepDays: 3, freezes: true }),
  pantry: new CategoryDefaults({ fridgeDays: 180, freezerDays: 365, pantryDays: 365, mealPrep: "sturdy", prepDays: 5, freezes: true }),
  condiments: new CategoryDefaults({ fridgeDays: 90, freezerDays: 180, pantryDays: 180, openedDays: 60, mealPrep: "sturdy", prepDays: 5, freezes: true }),
  other: new CategoryDefaults({ fridgeDays: 5, freezerDays: 90, pantryDays: 30, mealPrep: "sturdy", prepDays: 3, freezes: true }),
};

const entries: FoodCatalogEntry[] = [
  new FoodCatalogEntry({ name: "Spinach", aliases: ["spinach leaves"], category: "produce", storage: "fridge", fridgeDays: 5, freezerDays: 240, mealPrep: "delicate", prepDays: 3 }),
  new FoodCatalogEntry({ name: "Carrot", category: "produce", storage: "fridge", fridgeDays: 21 }),
  new FoodCatalogEntry({ name: "Tomato", category: "produce", storage: "pantry", fridgeDays: 7, pantryDays: 5 }),
  new FoodCatalogEntry({ name: "Cherry tomato", category: "produce", storage: "pantry", fridgeDays: 7, pantryDays: 5, satisfies: ["Tomato"] }),
  new FoodCatalogEntry({ name: "Green onion", aliases: ["spring onion", "scallion"], category: "produce", storage: "fridge", fridgeDays: 7, mealPrep: "delicate" }),
  new FoodCatalogEntry({ name: "Onion", category: "produce", storage: "pantry", fridgeDays: 30, pantryDays: 30 }),
  new FoodCatalogEntry({ name: "Garlic", category: "produce", storage: "pantry", pantryDays: 60 }),
  new FoodCatalogEntry({ name: "Basil", category: "produce", storage: "fridge", fridgeDays: 5, mealPrep: "delicate", prepDays: 1, freezes: false }),
  new FoodCatalogEntry({ name: "Lettuce", category: "produce", storage: "fridge", fridgeDays: 5, mealPrep: "delicate", prepDays: 1, freezes: false }),
  new FoodCatalogEntry({ name: "Lemon", category: "produce", storage: "fridge", fridgeDays: 21 }),
  new FoodCatalogEntry({ name: "Bell pepper", category: "produce", storage: "fridge", fridgeDays: 7 }),
  new FoodCatalogEntry({ name: "Egg", category: "dairy", storage: "fridge", fridgeDays: 21, freezerDays: 0, freezes: false }),
  new FoodCatalogEntry({ name: "Milk", category: "dairy", storage: "fridge", fridgeDays: 7, openedDays: 5 }),
  new FoodCatalogEntry({ name: "Greek yogurt", aliases: ["yogurt"], category: "dairy", storage: "fridge", fridgeDays: 14, openedDays: 5 }),
  new FoodCatalogEntry({ name: "Feta", category: "dairy", storage: "fridge", fridgeDays: 14 }),
  new FoodCatalogEntry({ name: "Butter", category: "dairy", storage: "fridge", fridgeDays: 60 }),
  new FoodCatalogEntry({ name: "Cream cheese", category: "dairy", storage: "fridge", fridgeDays: 14 }),
  new FoodCatalogEntry({ name: "Chicken breast", category: "meat", storage: "fridge", fridgeDays: 2, satisfies: ["Chicken"] }),
  new FoodCatalogEntry({ name: "Chicken thigh", category: "meat", storage: "fridge", fridgeDays: 2, satisfies: ["Chicken"] }),
  new FoodCatalogEntry({ name: "Chicken", category: "meat", storage: "fridge", fridgeDays: 2 }),
  new FoodCatalogEntry({ name: "Salmon", category: "fish", storage: "fridge", fridgeDays: 2, prepDays: 3 }),
  new FoodCatalogEntry({ name: "Rice", category: "pantry", storage: "pantry", pantryDays: 730 }),
  new FoodCatalogEntry({ name: "Pasta", aliases: ["spaghetti"], category: "pantry", storage: "pantry", pantryDays: 730 }),
  new FoodCatalogEntry({ name: "Noodle", category: "pantry", storage: "pantry", pantryDays: 730 }),
  new FoodCatalogEntry({ name: "Frozen peas", aliases: ["peas"], category: "frozen", storage: "freezer", freezerDays: 240 }),
  new FoodCatalogEntry({ name: "Olive oil", aliases: ["extra virgin olive oil"], category: "condiments", storage: "pantry", pantryDays: 540, satisfies: ["Oil"] }),
  new FoodCatalogEntry({ name: "Oil", category: "condiments", storage: "pantry", pantryDays: 365 }),
  new FoodCatalogEntry({ name: "Salt", category: "pantry", storage: "pantry", pantryDays: 3650 }),
  new FoodCatalogEntry({ name: "Black pepper", aliases: ["ground black pepper"], category: "pantry", storage: "pantry", pantryDays: 1095 }),
];

const synonyms: Record<string, string> = { pepper: "black pepper", capsicum: "bell pepper" };

const catalog = new FoodCatalog({ entries, categoryDefaults: defaults, synonyms, cleaner });

const kitchen = new Kitchen({
  catalog,
  calculator: new ExpiryCalculator(),
  starterRecipes: [],
  defaultStaples: ["Salt", "Black pepper", "Oil", "Water"],
});

const calculator = kitchen.calculator;

/** A fridge item expiring `days` days after `now` (negative for past dates). */
function item(
  name: string,
  days: number,
  now: Date,
  options: { addedDaysAgo?: number; location?: StorageLocation; category?: FoodCategory } = {},
): InventoryItem {
  const entry = kitchen.normalizer.entryForItemName(name);
  return kitchen.inventoryItem({
    id: crypto.randomUUID(),
    name,
    category: options.category ?? entry?.category ?? "other",
    location: options.location ?? "fridge",
    dateAdded: calculator.adding(-(options.addedDaysAgo ?? 1), now),
    expiry: calculator.adding(days, now),
    isOpened: false,
  });
}

function recipe(title: string, lines: string[], servings = 1): PreparedRecipe {
  const candidate = new RecipeCandidate({ id: title, title, servings, ingredients: lines, sourceURL: null, origin: "starter" });
  return kitchen.prepare([candidate])[0];
}

export const TestSupport = {
  date,
  lexicon,
  cleaner,
  defaults,
  entries,
  synonyms,
  catalog,
  kitchen,
  calculator,
  item,
  recipe,
} as const;
