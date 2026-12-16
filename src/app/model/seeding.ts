import { Kitchen, type RecipeCandidate } from "../../core";
import type { Preferences } from "./services";
import { makeFoodItem, makeSavedRecipe, makeShoppingItem, makeUsageEvent, starterRecordID, type KitchenStore } from "./store";

// MARK: - Built-in recipes

/**
 * Puts the built-in recipes into the user's collection, so they can be edited, re-tagged
 * or deleted like any other recipe. Each copy carries its starter id and a record id
 * derived from it: a recipe already present is never added twice, and copies made on
 * different devices are the same record when they sync.
 */
export const RecipeSeeder = {
  /** Runs once, on the first visit. */
  seedIfNeeded(store: KitchenStore, preferences: Preferences, kitchen: Kitchen = Kitchen.bundled): void {
    if (preferences.seededStarterRecipes) return;
    // Seeded copies count as never changed, so edits and deletions synced from another
    // device always win over them.
    RecipeSeeder.addMissingStarters(store, kitchen, { pristine: true });
    preferences.seededStarterRecipes = true;
  },

  /** Built-in recipes that aren't in the collection (deleted, or never added). */
  missingStarters(store: KitchenStore, kitchen: Kitchen = Kitchen.bundled): RecipeCandidate[] {
    const present = new Set(store.data.savedRecipes.map((recipe) => recipe.starterID).filter(Boolean));
    return kitchen.starterRecipes.filter((recipe) => !present.has(recipe.id));
  },

  /** Adds back any built-in recipe that's missing. Returns how many were added. */
  addMissingStarters(store: KitchenStore, kitchen: Kitchen = Kitchen.bundled, options: { pristine?: boolean } = {}): number {
    const missing = RecipeSeeder.missingStarters(store, kitchen);
    if (missing.length === 0) return 0;
    store.change((data) => {
      for (const recipe of missing) {
        data.savedRecipes.push(
          makeSavedRecipe({
            id: starterRecordID(recipe.id),
            title: recipe.title,
            sourceURLString: recipe.sourceURL,
            servings: recipe.servings,
            ingredientLines: [...recipe.ingredients],
            cuisine: recipe.cuisine,
            isSmallMeal: recipe.isSmallMeal,
            starterID: recipe.id,
            caloriesPerServing: recipe.caloriesPerServing,
            proteinPerServing: recipe.proteinPerServing,
          }),
        );
      }
    }, options);
    return missing.length;
  },
};

// MARK: - Sample food

interface Sample {
  name: string;
  daysLeft: number;
  addedDaysAgo: number;
  location?: "fridge" | "freezer" | "pantry";
  opened?: boolean;
}

const samples: Sample[] = [
  { name: "Spinach", daysLeft: 0, addedDaysAgo: 4 },
  { name: "Greek yogurt", daysLeft: 1, addedDaysAgo: 9, opened: true },
  { name: "Chicken thigh", daysLeft: 1, addedDaysAgo: 1 },
  { name: "Mushroom", daysLeft: 2, addedDaysAgo: 3 },
  { name: "Cherry tomato", daysLeft: 3, addedDaysAgo: 2 },
  { name: "Bell pepper", daysLeft: 5, addedDaysAgo: 2 },
  { name: "Milk", daysLeft: 3, addedDaysAgo: 4, opened: true },
  { name: "Feta", daysLeft: 8, addedDaysAgo: 6 },
  { name: "Egg", daysLeft: 14, addedDaysAgo: 5 },
  { name: "Lemon", daysLeft: 12, addedDaysAgo: 6 },
  { name: "Rice", daysLeft: 400, addedDaysAgo: 30, location: "pantry" },
  { name: "Frozen peas", daysLeft: 200, addedDaysAgo: 20, location: "freezer" },
];

/** A believable fridge for first-time exploration. */
export function insertSampleData(store: KitchenStore, now: Date, kitchen: Kitchen = Kitchen.bundled): void {
  const calculator = kitchen.calculator;
  store.change((data) => {
    for (const sample of samples) {
      const entry = kitchen.normalizer.entryForItemName(sample.name);
      const guess = kitchen.guess(sample.name, sample.location ?? null, now);
      data.foodItems.push(
        makeFoodItem({
          name: entry?.name ?? sample.name,
          category: guess.category,
          location: guess.location,
          dateAdded: calculator.adding(-sample.addedDaysAgo, now),
          expiryDate: calculator.adding(sample.daysLeft, now),
          openedDate: sample.opened ? calculator.adding(-1, now) : null,
        }),
      );
    }
    // A little history, so "Running low?" and the used/tossed summary have something to show.
    const history: [string, "produce" | "bakery" | "condiments", "used" | "tossed", number][] = [
      ["Garlic", "produce", "used", 2],
      ["Bread", "bakery", "used", 3],
      ["Cilantro", "produce", "tossed", 5],
      ["Olive oil", "condiments", "used", 6],
      ["Avocado", "produce", "used", 8],
    ];
    for (const [itemName, category, outcome, daysAgo] of history) {
      data.usageEvents.push(makeUsageEvent({ itemName, category, outcome, date: calculator.adding(-daysAgo, now) }));
    }
    data.shoppingItems.push(
      makeShoppingItem({ name: "Oat milk", quantity: 1, unit: "l", note: "Barista one", dateAdded: now }),
      makeShoppingItem({ name: "Spinach", dateAdded: now }),
      makeShoppingItem({ name: "Tortillas", quantity: 1, unit: "pack", dateAdded: now }),
      makeShoppingItem({ name: "Lemons", quantity: 2, dateAdded: now }),
    );
  });
}
