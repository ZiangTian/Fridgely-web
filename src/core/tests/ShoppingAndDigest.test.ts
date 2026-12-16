import { describe, expect, test } from "vitest";
import { DishIcons } from "../catalog/DishIcons";
import { CategoryDefaults, FoodCatalog, FoodCatalogEntry } from "../catalog/FoodCatalog";
import { Kitchen } from "../catalog/Kitchen";
import type { ItemUnit } from "../domain/FoodTypes";
import { DigestPlanner, QuantityNudge, ShoppingAdvisor, type UsageRecord } from "../domain/ShoppingAdvisor";
import { ShoppingRequest } from "../domain/ShoppingRequest";
import { TestSupport } from "./TestSupport";

describe("Shopping advisor", () => {
  const now = TestSupport.date(2026, 12, 15);
  const advisor = new ShoppingAdvisor(TestSupport.kitchen);

  test("Warns about food already in the kitchen, soonest first", () => {
    const spinach = TestSupport.item("Spinach", 2, now);
    const breast = TestSupport.item("Chicken breast", 1, now);
    const olderSpinach = TestSupport.item("Baby spinach", 1, now);
    const inventory = [spinach, breast, olderSpinach];

    expect(advisor.alreadyHave("spinach", inventory).map((item) => item.id)).toEqual([olderSpinach.id, spinach.id]);
    expect(advisor.alreadyHave("Chicken", inventory).map((item) => item.id)).toEqual([breast.id]);
    expect(advisor.alreadyHave("Lemon", inventory)).toEqual([]);
    expect(advisor.alreadyHave("", inventory)).toEqual([]);
  });

  test("Nudges perishables with a realistic meal count", () => {
    expect(advisor.nudge("spinach")).toEqual(
      new QuantityNudge({ name: "Spinach", keepsDays: 5, location: "fridge", meals: 2, category: "produce" }),
    );
    expect(advisor.nudge("spinach")?.isCookingIngredient).toBe(true);
    expect(advisor.nudge("Milk")?.isCookingIngredient).toBe(false);
    expect(advisor.nudge("Salmon")?.meals).toBe(1);
    expect(advisor.nudge("Rice")).toBeNull();
    expect(advisor.nudge("Frozen peas")).toBeNull();
    expect(advisor.nudge("dragon fruit jam")).toBeNull();
  });

  test.each<[string, string, number, ItemUnit, string]>([
    ["2 lemons", "lemons", 2.0, "count", ""],
    ["500g chicken breast", "chicken breast", 500, "g", ""],
    ["1.5 kg potatoes", "potatoes", 1.5, "kg", ""],
    ["1 pack of tortillas", "tortillas", 1, "pack", ""],
    ["½ onion", "onion", 1, "count", ""],
  ])("Typed amounts become quantities: %j", (text, name, quantity, unit, note) => {
    const request = advisor.requestTyped(text);
    expect(request).toEqual(new ShoppingRequest({ name, quantity, unit, note }));
  });

  test("Text without a usable amount stays as typed", () => {
    expect(advisor.requestTyped(" Spinach ")).toEqual(new ShoppingRequest({ name: "Spinach" }));
    expect(advisor.requestTyped("2 cans chickpeas")).toEqual(new ShoppingRequest({ name: "chickpeas", note: "2 cans" }));
    expect(advisor.requestTyped("3")).toEqual(new ShoppingRequest({ name: "3" }));
  });

  test("Missing recipe ingredients carry their scaled amount", () => {
    const recipe = TestSupport.recipe("Test", ["200 g spaghetti", "2 eggs", "1 cup milk", "Salt", "3 cloves garlic, minced"], 2);
    const lines = recipe.ingredients;
    expect(advisor.requestFor(lines[0], 0.5)).toEqual(new ShoppingRequest({ name: "Pasta", quantity: 100, unit: "g" }));
    expect(advisor.requestFor(lines[1], 0.5)).toEqual(new ShoppingRequest({ name: "Egg", quantity: 1, unit: "count" }));
    expect(advisor.requestFor(lines[2], 2)).toEqual(new ShoppingRequest({ name: "Milk", note: "2 cups" }));
    expect(advisor.requestFor(lines[3], 0.5)).toEqual(new ShoppingRequest({ name: "Salt" }));
    expect(advisor.requestFor(lines[4], 1)).toEqual(new ShoppingRequest({ name: "Garlic", note: "3 cloves" }));
  });

  test("Suggests recently used food that isn't at home or on the list", () => {
    const day = (daysAgo: number) => TestSupport.calculator.adding(-daysAgo, now);
    const used: UsageRecord[] = [
      { name: "Garlic", date: day(2) },
      { name: "olive oil", date: day(5) },
      { name: "Garlic", date: day(9) },
      { name: "Spinach", date: day(1) },
      { name: "Lemon", date: day(3) },
      { name: "Chicken", date: day(4) },
      { name: "Rice", date: day(30) },
    ];
    const inventory = [TestSupport.item("Baby spinach", 2, now)];
    const list = ["Lemons", "Chicken thigh"];

    const suggestions = advisor.restock({ used, inventory, list, now });
    // Spinach is at home, lemon and chicken are on the list, rice was too long ago.
    expect(suggestions).toEqual(["Garlic", "Olive oil"]);
    expect(advisor.restock({ used, inventory: [], list: [], now, limit: 2 })).toEqual(["Spinach", "Garlic"]);
    expect(advisor.restock({ used: [], inventory: [], list: [], now })).toEqual([]);
  });
});

describe("Icons", () => {
  const icons = new DishIcons("🍽️", [
    { icon: "🍝", keywords: ["pasta", "spaghetti"] },
    { icon: "🌮", keywords: ["taco"] },
    { icon: "🍚", keywords: ["fried rice", "rice"] },
    { icon: "🍳", keywords: ["egg"] },
    { icon: "🍗", keywords: ["chicken"] },
  ]);

  test("Recipe titles pick the first matching rule, plurals included", () => {
    expect(icons.icon("Lemon garlic shrimp pasta")).toBe("🍝");
    expect(icons.icon("Fish tacos")).toBe("🌮");
    expect(icons.icon("Egg fried rice"), "Earlier rules win over later ones").toBe("🍚");
    expect(icons.icon("Sheet-pan chicken and vegetables")).toBe("🍗");
    expect(icons.icon("Eggplant parmesan"), "Keywords match whole words only").toBe("🍽️");
    expect(icons.icon("")).toBe("🍽️");
  });

  test("Foods use their own icon, then their category's", () => {
    const catalog = new FoodCatalog({
      entries: [
        new FoodCatalogEntry({ name: "Spinach", category: "produce", storage: "fridge", icon: "🥬" }),
        new FoodCatalogEntry({ name: "Kohlrabi", category: "produce", storage: "fridge" }),
      ],
      categoryDefaults: { produce: new CategoryDefaults({ icon: "🥕" }) },
      cleaner: TestSupport.cleaner,
    });
    const kitchen = new Kitchen({ catalog, calculator: TestSupport.calculator });
    expect(kitchen.foodIcon("baby spinach", "other")).toBe("🥬");
    expect(kitchen.foodIcon("Kohlrabi", "produce")).toBe("🥕");
    expect(kitchen.foodIcon("Mystery sauce", "condiments")).toBe(FoodCatalog.fallbackIcon);
  });
});

describe("Daily digest planner", () => {
  const planner = new DigestPlanner(TestSupport.calculator);
  const now = TestSupport.date(2026, 12, 15, 10);

  test("One digest per day with something to use, nothing on quiet days", () => {
    const spinach = TestSupport.item("Spinach", 0, now);
    const yogurt = TestSupport.item("Greek yogurt", 1, now);
    const eggs = TestSupport.item("Egg", 20, now);
    const digests = planner.upcoming({ items: [eggs, yogurt, spinach], now, hour: 17, minute: 0 });

    expect(digests.length).toBe(2);
    expect(digests[0].fireDate).toEqual(TestSupport.date(2026, 12, 15, 17));
    expect(digests[0].itemNames).toEqual(["Spinach", "Greek yogurt"]);
    expect(digests[1].fireDate).toEqual(TestSupport.date(2026, 12, 16, 17));
    expect(digests[1].itemNames).toEqual(["Greek yogurt"]);
  });

  test("Skips today once the digest time has passed", () => {
    const evening = TestSupport.date(2026, 12, 15, 18);
    const spinach = TestSupport.item("Spinach", 1, evening);
    const digests = planner.upcoming({ items: [spinach], now: evening, hour: 17, minute: 0 });
    expect(digests.map((digest) => digest.fireDate)).toEqual([TestSupport.date(2026, 12, 16, 17)]);
  });

  test("Nothing expiring means no notifications at all", () => {
    const eggs = TestSupport.item("Egg", 20, now);
    expect(planner.upcoming({ items: [eggs], now, hour: 17, minute: 0 })).toEqual([]);
    expect(planner.upcoming({ items: [], now, hour: 17, minute: 0 })).toEqual([]);
  });
});
