import { describe, expect, test } from "vitest";
import type { InventoryItem } from "../domain/InventoryItem";
import { MealPrepFilter, MealPrepPlan } from "../domain/MealPrep";
import { RecipeMatcher } from "../domain/RecipeMatcher";
import { CookingMode } from "../domain/UseTodayPlanner";
import { TestSupport } from "./TestSupport";

describe("Recipe matcher", () => {
  const now = TestSupport.date(2026, 12, 15);
  const kitchen = TestSupport.kitchen;

  const matcher = () => new RecipeMatcher(kitchen.catalog, kitchen.stapleKeys(kitchen.defaultStaples));
  const spinach = (): InventoryItem => TestSupport.item("Spinach", 0, now);

  const omelette = TestSupport.recipe("Spinach omelette", ["2 eggs", "1 handful spinach", "30 g feta", "1 tsp butter", "Salt and pepper"]);
  const tomatoSalad = TestSupport.recipe("Tomato salad", ["3 tomatoes", "Fresh basil", "2 tbsp extra virgin olive oil", "Salt"]);
  const tomatoFeta = TestSupport.recipe("Tomato and feta", ["2 tomatoes", "50 g feta", "1 tbsp olive oil"]);
  const salmon = TestSupport.recipe("Salmon", ["1 salmon fillet", "1 lemon"]);

  test("Expiring items weigh most, then owned items, minus missing ones", () => {
    const fresh = spinach();
    const inventory = [fresh, TestSupport.item("Egg", 14, now), TestSupport.item("Feta", 10, now), TestSupport.item("Tomato", 5, now)];
    const matches = matcher().rank([tomatoSalad, salmon, omelette, tomatoFeta], { inventory, focus: new Map([[fresh.id, 3]]) });

    expect(matches.map((match) => match.recipe.recipe.title)).toEqual(["Spinach omelette", "Tomato and feta", "Tomato salad"]);
    const best = matches[0];
    expect(best).toBeDefined();
    expect(best.score).toBe(3 + 3 * 3 - 1.5);
    expect(best.missing.map((ingredient) => ingredient.name)).toEqual(["Butter"]);
    expect(best.staples.map((ingredient) => ingredient.name)).toEqual(["Salt", "Black pepper"]);
    expect(best.usedFocusItems.map((item) => item.name)).toEqual(["Spinach"]);
    expect(best.used[0]?.item.name).toBe("Spinach");
  });

  test("Chips change the order or filter, never the scores", () => {
    const fresh = spinach();
    const inventory = [fresh, TestSupport.item("Egg", 14, now), TestSupport.item("Feta", 10, now), TestSupport.item("Tomato", 5, now)];
    const recipes = [tomatoSalad, omelette, tomatoFeta];

    const fewest = matcher().rank(recipes, { inventory, focus: new Map([[fresh.id, 3]]), filter: "fewestMissing" });
    expect(fewest.map((match) => match.recipe.recipe.title)).toEqual(["Tomato and feta", "Spinach omelette", "Tomato salad"]);

    const expiring = matcher().rank(recipes, { inventory, focus: new Map([[fresh.id, 3]]), filter: "usesExpiring" });
    expect(expiring.map((match) => match.recipe.recipe.title)).toEqual(["Spinach omelette"]);

    // The gentle "oldest item" suggestion (weight 1) is not "expiring".
    const relaxed = matcher().rank(recipes, { inventory, focus: new Map([[fresh.id, 1]]), filter: "usesExpiring" });
    expect(relaxed).toEqual([]);
  });

  test("Staples never count as missing, even when owned", () => {
    const tomato = TestSupport.item("Tomato", 1, now);
    const oil = TestSupport.item("Olive oil", 300, now, { location: "pantry" });
    const match = matcher().evaluate(tomatoFeta, { inventory: [tomato, oil], focus: new Map() });
    expect(match).not.toBeNull();
    expect(match?.usedItems.map((item) => item.name)).toEqual(["Tomato"]);
    expect(match?.staples.map((ingredient) => ingredient.name)).toEqual(["Olive oil"]);
    expect(match?.missing.map((ingredient) => ingredient.name)).toEqual(["Feta"]);
  });

  test("Recipes using nothing from the fridge, or needing too much, are left out", () => {
    const inventory = [TestSupport.item("Tomato", 1, now)];
    expect(matcher().evaluate(salmon, { inventory, focus: new Map() })).toBeNull();

    const shopping = TestSupport.recipe("Big shop", ["1 tomato", "1 carrot", "1 onion", "1 lemon", "1 bell pepper", "1 salmon fillet", "1 cup rice"]);
    expect(matcher().evaluate(shopping, { inventory, focus: new Map() })).toBeNull();
  });

  test("Excluded items are not offered as ingredients", () => {
    const yogurt = TestSupport.item("Greek yogurt", -3, now);
    const recipe = TestSupport.recipe("Yogurt bowl", ["1 cup greek yogurt", "1 lemon"]);
    const matches = matcher().rank([recipe], { inventory: [yogurt], focus: new Map(), excluded: new Set([yogurt.id]) });
    expect(matches).toEqual([]);
  });

  test("General and specific foods match each other", () => {
    const breast = TestSupport.item("Chicken breast", 1, now);
    const generic = TestSupport.recipe("Chicken rice", ["300 g chicken", "1 cup rice"]);
    expect(matcher().evaluate(generic, { inventory: [breast], focus: new Map() })?.usedItems.map((item) => item.name)).toEqual(["Chicken breast"]);

    const plainChicken = TestSupport.item("Chicken", 1, now);
    const specific = TestSupport.recipe("Thighs", ["4 chicken thighs", "1 lemon"]);
    expect(matcher().evaluate(specific, { inventory: [plainChicken], focus: new Map() })?.usedItems.map((item) => item.name)).toEqual(["Chicken"]);
  });

  test("The same food listed twice counts once", () => {
    const butter = TestSupport.item("Butter", 30, now);
    const recipe = TestSupport.recipe("Butter twice", ["1 tbsp butter", "2 tbsp butter, melted", "1 lemon"]);
    const match = matcher().evaluate(recipe, { inventory: [butter], focus: new Map() });
    expect(match).not.toBeNull();
    expect(match?.used.length).toBe(1);
    expect(match?.missing.map((ingredient) => ingredient.name)).toEqual(["Lemon"]);
  });

  test("Optional ingredients are never missing", () => {
    const tomato = TestSupport.item("Tomato", 1, now);
    const recipe = TestSupport.recipe("Tomato toast", ["2 tomatoes", "Basil, to serve"]);
    const match = matcher().evaluate(recipe, { inventory: [tomato], focus: new Map() });
    expect(match).not.toBeNull();
    expect(match?.missing).toEqual([]);
    expect(match?.optionalMissing.map((ingredient) => ingredient.name)).toEqual(["Basil"]);
  });

  test("Meal prep drops recipes that won't keep and favours sturdy food", () => {
    const tomato = TestSupport.item("Tomato", 1, now);
    const lettuce = TestSupport.item("Lettuce", 1, now);
    const salad = TestSupport.recipe("Salad", ["1 head lettuce", "2 tomatoes"]);
    const stew = TestSupport.recipe("Tomato stew", ["4 tomatoes", "1 onion"]);

    const fridge = matcher().rank([salad, stew], {
      inventory: [tomato, lettuce],
      focus: new Map(),
      mode: CookingMode.mealPrep(MealPrepPlan.make(4, "fridge3")),
    });
    expect(fridge.map((match) => match.recipe.recipe.title)).toEqual(["Tomato stew"]);

    const single = matcher().rank([salad, stew], { inventory: [tomato, lettuce], focus: new Map(), mode: CookingMode.single });
    expect(single.map((match) => match.recipe.recipe.title)).toEqual(["Salad", "Tomato stew"]);
  });

  test("Meal-prep conflicts name the ingredient that doesn't keep", () => {
    const filter = new MealPrepFilter(kitchen.catalog);
    const pesto = TestSupport.recipe("Pesto", ["1 bunch basil", "200 g pasta"]);
    expect(filter.conflict(pesto, "fridge2")).toEqual({ ingredient: "Basil", keepsDays: 1 });
    expect(filter.conflict(pesto, "freezer")).toEqual({ ingredient: "Basil", keepsDays: null });

    const fish = TestSupport.recipe("Fish", ["1 salmon fillet", "1 lemon"]);
    expect(filter.keeps(fish, "fridge3")).toBe(true);
    expect(filter.keeps(fish, "fridge4")).toBe(false);
    expect(filter.keeps(fish, "freezer")).toBe(true);
  });
});
