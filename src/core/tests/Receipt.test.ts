import { describe, expect, test } from "vitest";
import { ShoppingAdvisor } from "../domain/ShoppingAdvisor";
import { AssistantRecipeFormat } from "../formats/AssistantRecipeFormat";
import { ReceiptFormat, ReceiptLine, ShoppingListSnapshot, type ReceiptImport } from "../formats/ReceiptFormat";
import { TestSupport } from "./TestSupport";

describe("Receipt import", () => {
  const advisor = new ShoppingAdvisor(TestSupport.kitchen);
  const list = [
    new ShoppingListSnapshot({ name: "Lemons", quantity: 4, unit: "count" }),
    new ShoppingListSnapshot({ name: "Spinach" }),
    new ShoppingListSnapshot({ name: "Milk", quantity: 1, unit: "l", note: "semi-skimmed" }),
    new ShoppingListSnapshot({ name: "Rice" }),
  ];

  test("The prompt carries the shopping list and the format", () => {
    const prompt = ReceiptFormat.prompt(list);
    expect(prompt).toContain("- Lemons (want 4)");
    expect(prompt).toContain("- Milk (want 1 l; semi-skimmed)");
    expect(prompt).toContain("- Spinach\n");
    expect(prompt).toContain(ReceiptFormat.marker);
    expect(prompt).toContain("count, g, kg, ml, l, oz, lb, pack");
    expect(ReceiptFormat.prompt([])).toContain("shopping list is empty");
  });

  test("A reply is read line by line, tolerating fences, bullets and blanks", () => {
    const reply = [
      "Here you go:",
      "```",
      "**FRIDGELY RECEIPT**",
      "Currency: usd",
      "Items:",
      "- Lemons | 3 | count | 1.47 | Lemons",
      "• Baby spinach | 1 | pack | 2,99 | Spinach",
      "- Greek yogurt | 2 | pack |  | -",
      "- Food | Quantity | Unit | Price | List",
      "- Chicken thighs | 1.2 | kg | 8.40 | none",
      "END",
      "```",
    ].join("\n");
    const receipt = ReceiptFormat.parse(reply);
    expect(receipt).not.toBeNull();
    expect(receipt?.currency).toBe("USD");
    expect(receipt?.lines).toEqual([
      new ReceiptLine({ name: "Lemons", quantity: 3, unit: "count", price: 1.47, listName: "Lemons" }),
      new ReceiptLine({ name: "Baby spinach", quantity: 1, unit: "pack", price: 2.99, listName: "Spinach" }),
      new ReceiptLine({ name: "Greek yogurt", quantity: 2, unit: "pack", price: null, listName: null }),
      new ReceiptLine({ name: "Chicken thighs", quantity: 1.2, unit: "kg", price: 8.4, listName: null }),
    ]);
    expect(ReceiptFormat.parse("I can't read this receipt, sorry.")).toBeNull();
  });

  test("Bought items come off the list, partly bought ones stay with what's left", () => {
    const receipt: ReceiptImport = {
      lines: [
        new ReceiptLine({ name: "Lemons", quantity: 3, unit: "count", price: 1.47, listName: "Lemons" }),
        new ReceiptLine({ name: "Baby spinach", quantity: 1, unit: "pack", price: 2.99, listName: null }),
        new ReceiptLine({ name: "Milk", quantity: 2, unit: "l", price: 2.1, listName: "milk" }),
        new ReceiptLine({ name: "Greek yogurt", quantity: 2, unit: "pack", price: 4.98, listName: null }),
      ],
      currency: "USD",
    };
    const plan = advisor.reconcile(receipt, list);

    // Spinach is matched by name; yogurt is new.
    expect(plan.additions.map((addition) => addition.listIndex)).toEqual([0, 1, 2, null]);
    // One lemon is still wanted; a bundle of milk covers the list.
    expect(plan.listChanges).toEqual([
      { listIndex: 0, remaining: 1 },
      { listIndex: 1, remaining: null },
      { listIndex: 2, remaining: null },
    ]);
    expect(plan.notBought).toEqual([3]);
  });
});

describe("Recipe nutrition", () => {
  test("Calories and protein per serving are read from the reply", () => {
    const reply = [
      "FRIDGELY RECIPE",
      "Title: Chicken curry",
      "Serves: 4",
      "Calories per serving: about 1,050 kcal",
      "Protein per serving: 38.5 g",
      "Ingredients:",
      "- 600 g chicken thighs",
      "END",
    ].join("\n");
    const recipe = AssistantRecipeFormat.parse(reply);
    expect(recipe).not.toBeNull();
    expect(recipe?.caloriesPerServing).toBe(1050);
    expect(recipe?.proteinPerServing).toBe(38.5);
    expect(AssistantRecipeFormat.prompt(null)).toContain("Calories per serving:");
    expect(AssistantRecipeFormat.prompt(null)).toContain("Protein per serving:");
  });
});
