import { Kitchen, type FoodCategory, type InventoryItem, type PreparedRecipe, type RecipeCandidate } from "../../core";
import type { FoodItem, SavedRecipe } from "./store";

// MARK: - Food

/** A plain snapshot for the domain logic. */
export function snapshot(item: FoodItem, kitchen: Kitchen = Kitchen.bundled): InventoryItem {
  return kitchen.inventoryItem({
    id: item.id,
    name: item.name,
    category: item.category,
    location: item.location,
    dateAdded: item.dateAdded,
    expiry: item.expiryDate,
    isOpened: item.openedDate !== null,
    eatsAsIs: item.eatsAsIsOverride,
  });
}

/** Whether this item can be eaten as it is: the user's answer, else the catalog's. */
export function eatsAsIs(item: FoodItem, kitchen: Kitchen = Kitchen.bundled): boolean {
  if (item.eatsAsIsOverride !== null) return item.eatsAsIsOverride;
  const entry = kitchen.normalizer.entryForItemName(item.name);
  return entry ? kitchen.catalog.eatsAsIs(entry) : kitchen.catalog.eatsAsIsCategory(item.category);
}

export const sortByExpiry = (items: FoodItem[]) => [...items].sort((a, b) => a.expiryDate.getTime() - b.expiryDate.getTime());

// MARK: - Recipes

export const candidateID = (id: string) => `saved:${id}`;

/** The stored recipe's id behind a candidate id, if it is one. */
export function idFromCandidateID(candidate: string): string | null {
  return candidate.startsWith("saved:") ? candidate.slice("saved:".length) : null;
}

export function recipeCandidate(recipe: SavedRecipe): RecipeCandidate {
  return {
    id: candidateID(recipe.id),
    title: recipe.title,
    servings: recipe.servings,
    ingredients: recipe.ingredientLines,
    sourceURL: recipe.sourceURLString,
    origin: recipe.starterID === null ? "saved" : "starter",
    cuisine: recipe.cuisine,
    isSmallMeal: recipe.isSmallMeal,
    caloriesPerServing: recipe.caloriesPerServing,
    proteinPerServing: recipe.proteinPerServing,
  };
}

/**
 * Parsed recipes, cached so matching stays cheap. Every recipe lives in the store, the
 * built-in ones included (see `RecipeSeeder`).
 */
export class RecipeBook {
  private cache = new Map<string, { ingredients: string; prepared: PreparedRecipe }>();

  constructor(private readonly kitchen: Kitchen = Kitchen.bundled) {}

  /** The collection, each recipe parsed once and again only when its ingredients change. */
  all(saved: SavedRecipe[]): PreparedRecipe[] {
    const live = new Set<string>();
    const result = saved.map((recipe) => {
      const prepared = this.prepared(recipe);
      live.add(prepared.id);
      return prepared;
    });
    for (const key of this.cache.keys()) if (!live.has(key)) this.cache.delete(key);
    return result;
  }

  /** One recipe, parsed. */
  prepared(recipe: SavedRecipe): PreparedRecipe {
    const candidate = recipeCandidate(recipe);
    const ingredients = candidate.ingredients.join("\n");
    const cached = this.cache.get(candidate.id);
    if (cached && cached.ingredients === ingredients) {
      const prepared = { ...cached.prepared, recipe: candidate };
      this.cache.set(candidate.id, { ingredients, prepared });
      return prepared;
    }
    const prepared = this.kitchen.prepare([candidate])[0];
    this.cache.set(candidate.id, { ingredients, prepared });
    return prepared;
  }
}

// MARK: - Food groups

/**
 * Friendlier groups than raw categories: the filter in Fridge and aisles in Shop.
 * In the order most stores are walked.
 */
export type FoodGroup = "produce" | "bakery" | "meatAndFish" | "dairy" | "leftovers" | "frozen" | "pantry" | "drinks" | "other";

export const FoodGroupCases: readonly FoodGroup[] = ["produce", "bakery", "meatAndFish", "dairy", "leftovers", "frozen", "pantry", "drinks", "other"];

export function foodGroup(category: FoodCategory): FoodGroup {
  switch (category) {
    case "produce":
      return "produce";
    case "bakery":
      return "bakery";
    case "meat":
    case "fish":
      return "meatAndFish";
    case "dairy":
      return "dairy";
    case "leftovers":
      return "leftovers";
    case "frozen":
      return "frozen";
    case "pantry":
    case "condiments":
      return "pantry";
    case "drinks":
      return "drinks";
    default:
      return "other";
  }
}

export function foodGroupTitle(group: FoodGroup): string {
  const titles: Record<FoodGroup, string> = {
    produce: "Produce",
    bakery: "Bakery",
    meatAndFish: "Meat & fish",
    dairy: "Dairy & eggs",
    leftovers: "Leftovers",
    frozen: "Frozen",
    pantry: "Pantry",
    drinks: "Drinks",
    other: "Other",
  };
  return titles[group];
}

// MARK: - Links

/** Accepts "example.com/recipe" as well as full links. Never fetches anything. */
export function linkFrom(text: string): string | null {
  let trimmed = text.trim();
  if (trimmed === "" || trimmed.includes(" ")) return null;
  if (!/^https?:\/\//i.test(trimmed)) trimmed = `https://${trimmed}`;
  try {
    const url = new URL(trimmed);
    if (!url.hostname.includes(".")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Parses a typed decimal, accepting a comma as the separator. */
export function parseDecimal(text: string): number | null {
  const value = Number.parseFloat(text.replace(",", ".").trim());
  return Number.isFinite(value) ? value : null;
}
