import { describe, expect, test } from "vitest";
import { CategoryDefaults, FoodCatalog, FoodCatalogEntry } from "../catalog/FoodCatalog";
import { Kitchen } from "../catalog/Kitchen";
import { Cuisine, type FoodCategory, type MealSize } from "../domain/FoodTypes";
import { RecipeCandidate, type InventoryItem, type PreparedRecipe } from "../domain/InventoryItem";
import { RecipeMatcher } from "../domain/RecipeMatcher";
import { UseTodayPlanner } from "../domain/UseTodayPlanner";
import { AssistantRecipeFormat } from "../formats/AssistantRecipeFormat";
import { TestSupport } from "./TestSupport";

describe("Pasted recipe import", () => {
  test("A clean reply fills every field", () => {
    const reply = [
      "FRIDGELY RECIPE",
      "Title: Spinach and feta omelette",
      "Cuisine: Mediterranean",
      "Serves: 1",
      "Small meal: yes",
      "Source: https://example.com/omelette",
      "Ingredients:",
      "- 2 eggs",
      "- 1 handful baby spinach",
      "- 30 g feta, crumbled",
      "END",
    ].join("\n");
    const recipe = AssistantRecipeFormat.parse(reply);
    expect(recipe).not.toBeNull();
    expect(recipe?.title).toBe("Spinach and feta omelette");
    expect(recipe?.cuisine).toBe("mediterranean");
    expect(recipe?.servings).toBe(1);
    expect(recipe?.isSmallMeal).toBe(true);
    expect(recipe?.sourceURL).toBe("https://example.com/omelette");
    expect(recipe?.ingredients).toEqual(["2 eggs", "1 handful baby spinach", "30 g feta, crumbled"]);
  });

  test("Assistant habits are tolerated: fences, bold labels, other bullets, chatter, no END", () => {
    const reply = [
      "Sure! Here's the recipe in your format:",
      "",
      "```text",
      "**FRIDGELY RECIPE**",
      "**Title:** Pad Thai",
      "**Cuisine:** Thai",
      "**Serves:** 2-3 people",
      "**Small meal:** No",
      "**Source:**",
      "**Ingredients:**",
      "• 200 g rice noodles",
      "* 2 tbsp fish sauce",
      "1. 1 egg",
      "For the garnish:",
      "- 1 lime, in wedges",
      "```",
      "Let me know if you'd like anything else.",
    ].join("\n");
    const recipe = AssistantRecipeFormat.parse(reply);
    expect(recipe).not.toBeNull();
    expect(recipe?.title).toBe("Pad Thai");
    expect(recipe?.cuisine, "Thai is Southeast Asian").toBe("southeast_asian");
    expect(recipe?.servings, "Ranges use the smaller number").toBe(2);
    expect(recipe?.isSmallMeal).toBe(false);
    expect(recipe?.sourceURL).toBeNull();
    expect(recipe?.ingredients, "Headings are skipped").toEqual(["200 g rice noodles", "2 tbsp fish sauce", "1 egg", "1 lime, in wedges"]);
  });

  test("Without a title or ingredients there's nothing to fill in", () => {
    expect(AssistantRecipeFormat.parse("Title: Toast")).toBeNull();
    expect(AssistantRecipeFormat.parse("Ingredients:\n- 1 slice bread")).toBeNull();
    expect(AssistantRecipeFormat.parse("I couldn't open that link.")).toBeNull();
  });

  test("The prompt names the format, the cuisines and the source", () => {
    const withLink = AssistantRecipeFormat.prompt(" https://example.com/curry ");
    expect(withLink).toContain(AssistantRecipeFormat.marker);
    expect(withLink).toContain("https://example.com/curry");
    expect(withLink).toContain("Southeast Asian");
    expect(withLink).toContain("leave out the cooking steps");
    expect(AssistantRecipeFormat.prompt(null)).toContain("screenshot");
    expect(AssistantRecipeFormat.prompt("")).toContain("screenshot");
  });

  test.each<[string, Cuisine]>([
    ["Italian", "italian"], ["vietnamese", "southeast_asian"], ["Greek", "mediterranean"],
    ["Lebanese", "middle_eastern"], ["Tex-Mex", "mexican"], ["Cantonese", "chinese"],
    ["English", "british"], ["Middle Eastern", "middle_eastern"], ["fusion", "other"], ["", "other"],
  ])("Cuisine names map to the fixed list: %j", (text, expected) => {
    expect(Cuisine.fromText(text)).toBe(expected);
  });
});

describe("Meal size and eating as is", () => {
  const now = TestSupport.date(2026, 12, 15);
  const matcher = new RecipeMatcher(TestSupport.catalog, TestSupport.kitchen.stapleKeys(["Salt"]));

  function recipe(title: string, small: boolean, lines: string[]): PreparedRecipe {
    const candidate = new RecipeCandidate({ id: title, title, servings: 1, ingredients: lines, sourceURL: null, origin: "saved", isSmallMeal: small });
    return TestSupport.kitchen.prepare([candidate])[0];
  }

  test("Full and small meal chips split the recipes", () => {
    const yogurt = TestSupport.item("Greek yogurt", 1, now);
    const recipes = [
      recipe("Yogurt bowl", true, ["1 cup greek yogurt"]),
      recipe("Yogurt chicken", false, ["1 cup greek yogurt", "2 chicken thighs"]),
    ];
    const titles = (size: MealSize) =>
      matcher
        .rank(recipes, { inventory: [yogurt], focus: new Map([[yogurt.id, 2.5]]), mealSize: size })
        .map((match) => match.recipe.recipe.title);
    expect(new Set(titles("any"))).toEqual(new Set(["Yogurt bowl", "Yogurt chicken"]));
    expect(titles("small")).toEqual(["Yogurt bowl"]);
    expect(titles("full")).toEqual(["Yogurt chicken"]);
  });

  test("A checklist exists even for a recipe that uses nothing at home", () => {
    const tacos = recipe("Tacos", false, ["2 tortillas", "100 g chicken", "Salt"]);
    expect(matcher.evaluate(tacos, { inventory: [], focus: new Map() })).toBeNull();
    const checklist = matcher.checklist(tacos, { inventory: [], focus: new Map() });
    expect(checklist.used).toEqual([]);
    expect(checklist.missing.length).toBe(2);
    expect(checklist.staples.length).toBe(1);
  });

  test("Ready to eat: today's picks that need no cooking and aren't past their date", () => {
    const calculator = TestSupport.calculator;
    function item(name: string, days: number, eats: boolean | null): InventoryItem {
      const entry = TestSupport.kitchen.normalizer.entryForItemName(name);
      return TestSupport.kitchen.inventoryItem({
        id: crypto.randomUUID(),
        name,
        category: entry?.category ?? "other",
        location: "fridge",
        dateAdded: calculator.adding(-3, now),
        expiry: calculator.adding(days, now),
        isOpened: false,
        eatsAsIs: eats,
      });
    }
    const milk = item("Milk", 0, true);
    const chicken = item("Chicken thigh", 0, null);
    const oldYogurt = item("Greek yogurt", -1, true);
    const plan = new UseTodayPlanner(calculator).plan([milk, chicken, oldYogurt], now);
    expect(plan.readyToEat.map((pick) => pick.item.id)).toEqual([milk.id]);
  });

  test("Eating as is comes from the food, then its category, and can be overridden", () => {
    const catalog = new FoodCatalog({
      entries: [
        new FoodCatalogEntry({ name: "Apple", category: "produce", storage: "pantry", eatAsIs: true }),
        new FoodCatalogEntry({ name: "Onion", category: "produce", storage: "pantry" }),
      ],
      categoryDefaults: { leftovers: new CategoryDefaults({ eatAsIs: true }) },
      cleaner: TestSupport.cleaner,
    });
    const kitchen = new Kitchen({ catalog, calculator: TestSupport.calculator });
    const eats = (name: string, category: FoodCategory, override: boolean | null = null): boolean =>
      kitchen.inventoryItem({
        id: crypto.randomUUID(),
        name,
        category,
        location: "fridge",
        dateAdded: now,
        expiry: now,
        isOpened: false,
        eatsAsIs: override,
      }).eatsAsIs;
    expect(eats("Apple", "produce")).toBe(true);
    expect(eats("Onion", "produce")).toBe(false);
    expect(eats("Curry from Tuesday", "leftovers")).toBe(true);
    expect(eats("Apple", "produce", false)).toBe(false);
    expect(eats("Onion", "produce", true)).toBe(true);
  });
});
