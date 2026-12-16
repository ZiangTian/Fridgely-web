import type { FoodCatalog } from "../catalog/FoodCatalog";
import type { ParsedIngredient } from "../catalog/IngredientNormalizer";
import { localizedStandardCompare } from "../strings";
import type { MealSize } from "./FoodTypes";
import type { InventoryItem, PreparedRecipe } from "./InventoryItem";
import { MealPrepFilter } from "./MealPrep";
import { CookingMode } from "./UseTodayPlanner";

/** Sort or filter chosen with the chips above the recipe list. */
export type RecipeFilter =
  /** Default ranking by score. */
  | "bestMatch"
  /** Recipes that need the fewest extra ingredients first. */
  | "fewestMissing"
  /** Only recipes that use something close to its date. */
  | "usesExpiring";

export const RecipeFilterCases: readonly RecipeFilter[] = ["bestMatch", "fewestMissing", "usesExpiring"];

/** An ingredient the user already has, and which fridge item covers it. */
export interface UsedIngredient {
  ingredient: ParsedIngredient;
  item: InventoryItem;
  /** True when the item is one of today's picks. */
  isFocus: boolean;
}

/** A scored recipe with everything needed to explain the score. */
export class RecipeMatch {
  recipe: PreparedRecipe;
  score: number;
  /** Ingredients covered by fridge items. Today's picks come first. */
  used: UsedIngredient[];
  /** Ingredients the user would need to buy. */
  missing: ParsedIngredient[];
  /** Pantry staples assumed to be on hand. */
  staples: ParsedIngredient[];
  /** Optional ingredients the user doesn't have. */
  optionalMissing: ParsedIngredient[];

  constructor(init: {
    recipe: PreparedRecipe;
    score: number;
    used: UsedIngredient[];
    missing: ParsedIngredient[];
    staples: ParsedIngredient[];
    optionalMissing: ParsedIngredient[];
  }) {
    this.recipe = init.recipe;
    this.score = init.score;
    this.used = init.used;
    this.missing = init.missing;
    this.staples = init.staples;
    this.optionalMissing = init.optionalMissing;
  }

  get id(): string {
    return this.recipe.id;
  }

  get missingCount(): number {
    return this.missing.length;
  }

  /** Distinct fridge items this recipe uses, in display order. */
  get usedItems(): InventoryItem[] {
    return distinctItems(this.used);
  }

  /** Today's picks this recipe uses. */
  get usedFocusItems(): InventoryItem[] {
    return distinctItems(this.used.filter((used) => used.isFocus));
  }
}

function distinctItems(used: readonly UsedIngredient[]): InventoryItem[] {
  const seen = new Set<string>();
  const result: InventoryItem[] = [];
  for (const { item } of used) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

/** The weights of the recipe score. */
export class RecipeMatcherWeights {
  expiring = 3;
  owned = 1;
  missing = 1.5;
  sturdyBonus = 0.5;
  delicatePenalty = 1;
  /** Recipes needing more than this many extra ingredients are left out. */
  maxMissing = 5;

  constructor(init: Partial<RecipeMatcherWeights> = {}) {
    Object.assign(this, init);
  }
}

/** What the matcher needs to know about the kitchen for one recipe. */
export interface RecipeMatcherContext {
  /** Everything in the kitchen. */
  inventory: readonly InventoryItem[];
  /** Urgency weight by item id for each of today's picks (see `UseTodayPlan.focusWeights`). */
  focus: ReadonlyMap<string, number>;
  /** Single meal or meal prep. */
  mode?: CookingMode;
}

/**
 * Ranks recipes against the fridge. A single, pure type so the scoring stays easy to read:
 *
 *     score = expiring × (sum of urgency weights of today's picks it uses)
 *           + owned    × (number of fridge items it uses)
 *           − missing  × (number of ingredients to buy)
 *
 * In meal-prep mode, sturdy ingredients add a little and delicate ones take a little away.
 */
export class RecipeMatcher {
  catalog: FoodCatalog;
  stapleKeys: ReadonlySet<string>;
  weights: RecipeMatcherWeights;

  /**
   * Focus weights at or above this mean "close to its date" (see `Pick.urgencyWeight`);
   * the gentle oldest-item suggestion sits below it.
   */
  static readonly expiringUrgency = 2.0;

  constructor(catalog: FoodCatalog, stapleKeys: ReadonlySet<string>, weights: RecipeMatcherWeights = new RecipeMatcherWeights()) {
    this.catalog = catalog;
    this.stapleKeys = stapleKeys;
    this.weights = weights;
  }

  /**
   * Scores and orders `recipes`.
   *
   * - `inventory`: Everything in the kitchen.
   * - `focus`: Urgency weight for each of today's picks (see `UseTodayPlan.focusWeights`).
   * - `excluded`: Items that must not be used (risky and past their date).
   * - `mode`: Single meal or meal prep; meal prep drops recipes that won't keep.
   * - `filter`: The chip the user picked.
   * - `mealSize`: Every recipe, proper meals only, or small ones only.
   */
  rank(
    recipes: readonly PreparedRecipe[],
    options: RecipeMatcherContext & {
      excluded?: ReadonlySet<string>;
      filter?: RecipeFilter;
      mealSize?: MealSize;
    },
  ): RecipeMatch[] {
    const { inventory, focus } = options;
    const excluded = options.excluded ?? new Set<string>();
    const mode = options.mode ?? CookingMode.single;
    const filter = options.filter ?? "bestMatch";
    const mealSize = options.mealSize ?? "any";
    const usable = inventory.filter((item) => !excluded.has(item.id));
    const mealPrepFilter = new MealPrepFilter(this.catalog);

    const matches: RecipeMatch[] = [];
    for (const recipe of recipes) {
      if (mealSize === "full" && recipe.recipe.isSmallMeal) continue;
      if (mealSize === "small" && !recipe.recipe.isSmallMeal) continue;
      if (mode.kind === "mealPrep" && !mealPrepFilter.keeps(recipe, mode.plan.storage)) continue;
      const match = this.evaluate(recipe, { inventory: usable, focus, mode });
      if (match === null) continue;
      if (
        filter === "usesExpiring" &&
        !match.used.some((used) => (focus.get(used.item.id) ?? 0) >= RecipeMatcher.expiringUrgency)
      ) {
        continue;
      }
      matches.push(match);
    }

    matches.sort((lhs, rhs) => {
      if (filter === "fewestMissing" && lhs.missingCount !== rhs.missingCount) {
        return lhs.missingCount - rhs.missingCount;
      }
      if (lhs.score !== rhs.score) return rhs.score - lhs.score;
      if (lhs.missingCount !== rhs.missingCount) return lhs.missingCount - rhs.missingCount;
      const lhsUsed = lhs.usedItems.length;
      const rhsUsed = rhs.usedItems.length;
      if (lhsUsed !== rhsUsed) return rhsUsed - lhsUsed;
      return localizedStandardCompare(lhs.recipe.recipe.title, rhs.recipe.recipe.title);
    });
    return matches;
  }

  /** Scores one recipe. Returns null when it uses nothing from the fridge or needs too much shopping. */
  evaluate(recipe: PreparedRecipe, options: RecipeMatcherContext): RecipeMatch | null {
    const match = this.checklist(recipe, options);
    if (match.usedItems.length === 0 || match.missing.length > this.weights.maxMissing) return null;
    return match;
  }

  /**
   * The have/need/staple breakdown and score for any recipe, even one that uses
   * nothing in the kitchen yet. Used for the recipe sheet.
   */
  checklist(recipe: PreparedRecipe, options: RecipeMatcherContext): RecipeMatch {
    const { inventory, focus } = options;
    const mode = options.mode ?? CookingMode.single;
    const used: UsedIngredient[] = [];
    const missing: ParsedIngredient[] = [];
    const staples: ParsedIngredient[] = [];
    const optionalMissing: ParsedIngredient[] = [];
    const seenKeys = new Set<string>();

    for (const ingredient of recipe.ingredients) {
      // The same food listed twice ("butter" for the pan and the sauce) counts once.
      if (seenKeys.has(ingredient.key)) continue;
      seenKeys.add(ingredient.key);

      // Staples come first so owning olive oil doesn't inflate every score.
      if (this.isStaple(ingredient)) {
        staples.push(ingredient);
        continue;
      }
      const item = this.bestItem(ingredient, inventory, focus);
      if (item !== null) {
        used.push({ ingredient, item, isFocus: focus.has(item.id) });
      } else if (ingredient.isOptional) {
        optionalMissing.push(ingredient);
      } else {
        missing.push(ingredient);
      }
    }

    let score = 0;
    for (const item of distinctItems(used)) {
      score += this.weights.owned;
      const urgency = focus.get(item.id);
      if (urgency !== undefined) {
        score += this.weights.expiring * urgency;
      }
      if (CookingMode.isMealPrep(mode)) {
        score += item.mealPrep === "sturdy" ? this.weights.sturdyBonus : -this.weights.delicatePenalty;
      }
    }
    score -= this.weights.missing * missing.length;

    used.sort((lhs, rhs) => {
      const lhsUrgency = focus.get(lhs.item.id) ?? 0;
      const rhsUrgency = focus.get(rhs.item.id) ?? 0;
      if (lhsUrgency !== rhsUrgency) return rhsUrgency - lhsUrgency;
      return lhs.item.expiry.getTime() - rhs.item.expiry.getTime();
    });

    return new RecipeMatch({ recipe, score, used, missing, staples, optionalMissing });
  }

  /** True for salt, oil and other staples the user is assumed to have. */
  isStaple(ingredient: ParsedIngredient): boolean {
    for (const key of ingredient.allKeys) {
      if (this.stapleKeys.has(key)) return true;
      for (const general of this.catalog.generalKeys(key)) {
        if (this.stapleKeys.has(general)) return true;
      }
    }
    return false;
  }

  /**
   * The fridge item that should cover an ingredient: today's most urgent pick first,
   * then whichever expires soonest.
   */
  private bestItem(
    ingredient: ParsedIngredient,
    inventory: readonly InventoryItem[],
    focus: ReadonlyMap<string, number>,
  ): InventoryItem | null {
    const keys = ingredient.allKeys;
    const comesFirst = (lhs: InventoryItem, rhs: InventoryItem): boolean => {
      const lhsUrgency = focus.get(lhs.id) ?? 0;
      const rhsUrgency = focus.get(rhs.id) ?? 0;
      if (lhsUrgency !== rhsUrgency) return lhsUrgency > rhsUrgency;
      return lhs.expiry.getTime() < rhs.expiry.getTime();
    };
    let best: InventoryItem | null = null;
    for (const item of inventory) {
      if (!keys.some((key) => this.catalog.covers(item.key, key))) continue;
      if (best === null || comesFirst(item, best)) best = item;
    }
    return best;
  }
}
