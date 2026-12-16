import type { ParsedIngredient } from "../catalog/IngredientNormalizer";
import type { Cuisine, FoodCategory, MealPrepSuitability, StorageLocation } from "./FoodTypes";

/**
 * A plain snapshot of something in the fridge. The app maps its stored records
 * to these so the domain logic never touches persistence.
 */
export class InventoryItem {
  id: string;
  name: string;
  /** Canonical matching key from `IngredientNormalizer.keyForItemName`. */
  key: string;
  category: FoodCategory;
  location: StorageLocation;
  dateAdded: Date;
  expiry: Date;
  isOpened: boolean;
  mealPrep: MealPrepSuitability;
  /** Can be eaten or drunk as it is, no cooking needed (fruit, milk, yogurt, leftovers). */
  eatsAsIs: boolean;

  constructor(init: {
    id?: string;
    name: string;
    key: string;
    category: FoodCategory;
    location: StorageLocation;
    dateAdded: Date;
    expiry: Date;
    isOpened?: boolean;
    mealPrep?: MealPrepSuitability;
    eatsAsIs?: boolean;
  }) {
    this.id = init.id ?? crypto.randomUUID();
    this.name = init.name;
    this.key = init.key;
    this.category = init.category;
    this.location = init.location;
    this.dateAdded = init.dateAdded;
    this.expiry = init.expiry;
    this.isOpened = init.isOpened ?? false;
    this.mealPrep = init.mealPrep ?? "sturdy";
    this.eatsAsIs = init.eatsAsIs ?? false;
  }
}

/** Where a recipe comes from: bundled with the app, or imported or typed in by the user. */
export type RecipeCandidateOrigin =
  /** Bundled with the app. */
  | "starter"
  /** Imported or typed in by the user. */
  | "saved";

export const RecipeCandidateOriginCases: readonly RecipeCandidateOrigin[] = ["starter", "saved"];

/** A recipe as the matcher sees it: ingredient lines only, never the method. */
export class RecipeCandidate {
  id: string;
  title: string;
  servings: number;
  ingredients: string[];
  sourceURL: string | null;
  origin: RecipeCandidateOrigin;
  cuisine: Cuisine;
  /** A snack, drink or light bite rather than a proper meal. */
  isSmallMeal: boolean;
  /** Rough energy in one serving, in kcal. */
  caloriesPerServing: number | null;
  /** Rough protein in one serving, in grams. */
  proteinPerServing: number | null;

  constructor(init: {
    id: string;
    title: string;
    servings: number;
    ingredients: string[];
    sourceURL: string | null;
    origin: RecipeCandidateOrigin;
    cuisine?: Cuisine;
    isSmallMeal?: boolean;
    caloriesPerServing?: number | null;
    proteinPerServing?: number | null;
  }) {
    this.id = init.id;
    this.title = init.title;
    this.servings = Math.max(1, init.servings);
    this.ingredients = init.ingredients;
    this.sourceURL = init.sourceURL;
    this.origin = init.origin;
    this.cuisine = init.cuisine ?? "other";
    this.isSmallMeal = init.isSmallMeal ?? false;
    this.caloriesPerServing = init.caloriesPerServing ?? null;
    this.proteinPerServing = init.proteinPerServing ?? null;
  }
}

/** A recipe with its lines already parsed. */
export interface PreparedRecipe {
  /** The recipe's id. */
  id: string;
  recipe: RecipeCandidate;
  ingredients: ParsedIngredient[];
}
