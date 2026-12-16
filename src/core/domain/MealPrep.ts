import type { FoodCatalog } from "../catalog/FoodCatalog";
import type { PreparedRecipe } from "./InventoryItem";

/** How long batch-cooked meals need to keep. */
export type MealPrepStorage = "fridge2" | "fridge3" | "fridge4" | "freezer";

export const MealPrepStorageCases: readonly MealPrepStorage[] = ["fridge2", "fridge3", "fridge4", "freezer"];

export const MealPrepStorage = {
  fromRawValue(rawValue: string): MealPrepStorage | null {
    return (MealPrepStorageCases as readonly string[]).includes(rawValue) ? (rawValue as MealPrepStorage) : null;
  },

  /** Days in the fridge, or null for the freezer. */
  fridgeDays(storage: MealPrepStorage): number | null {
    switch (storage) {
      case "fridge2":
        return 2;
      case "fridge3":
        return 3;
      case "fridge4":
        return 4;
      case "freezer":
        return null;
    }
  },

  isFreezer(storage: MealPrepStorage): boolean {
    return storage === "freezer";
  },
} as const;

/** The user's meal-prep settings. */
export interface MealPrepPlan {
  meals: number;
  storage: MealPrepStorage;
}

export const MealPrepPlan = {
  mealRange: { min: 2, max: 10 },

  /** A plan with `meals` kept inside `mealRange`. */
  make(meals = 4, storage: MealPrepStorage = "fridge3"): MealPrepPlan {
    return {
      meals: Math.min(Math.max(meals, MealPrepPlan.mealRange.min), MealPrepPlan.mealRange.max),
      storage,
    };
  },
} as const;

/** Why a recipe doesn't suit the chosen storage. */
export interface MealPrepConflict {
  /** Display name of the ingredient that doesn't keep. */
  ingredient: string;
  /** Days it keeps once cooked, when the conflict is about fridge time. */
  keepsDays: number | null;
}

/**
 * Filters recipes by how well their ingredients keep once cooked.
 * Uses the meal-prep data from the bundled shelf-life table; nothing is inferred.
 */
export class MealPrepFilter {
  catalog: FoodCatalog;

  constructor(catalog: FoodCatalog) {
    this.catalog = catalog;
  }

  /**
   * The first ingredient that wouldn't last for `storage`, or null if the recipe works.
   * Unknown ingredients are ignored rather than guessed at.
   */
  conflict(recipe: PreparedRecipe, storage: MealPrepStorage): MealPrepConflict | null {
    for (const ingredient of recipe.ingredients) {
      if (ingredient.isOptional) continue;
      const entry = this.catalog.entryForKey(ingredient.key);
      if (entry === null) continue;
      const days = MealPrepStorage.fridgeDays(storage);
      if (days !== null) {
        const keeps = this.catalog.prepDays(entry);
        if (keeps < days) {
          return { ingredient: entry.name, keepsDays: keeps };
        }
      } else if (!this.catalog.freezes(entry)) {
        return { ingredient: entry.name, keepsDays: null };
      }
    }
    return null;
  }

  keeps(recipe: PreparedRecipe, storage: MealPrepStorage): boolean {
    return this.conflict(recipe, storage) === null;
  }
}
