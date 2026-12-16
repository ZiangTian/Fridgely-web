import { describe, expect, test } from "vitest";
import { MealPrepPlan } from "../domain/MealPrep";
import { CookingMode, PickReason, UseTodayPlanner } from "../domain/UseTodayPlanner";
import { TestSupport } from "./TestSupport";

describe("Use today planner", () => {
  const now = TestSupport.date(2026, 12, 15);
  const planner = new UseTodayPlanner(TestSupport.calculator);

  test("No items means the empty state", () => {
    expect(planner.plan([], now).kind).toBe("empty");
  });

  test("Expired beats today beats soon; risky categories break ties", () => {
    const yogurt = TestSupport.item("Greek yogurt", -1, now);
    const spinach = TestSupport.item("Spinach", 0, now, { addedDaysAgo: 5 });
    const chicken = TestSupport.item("Chicken breast", 0, now, { addedDaysAgo: 1 });
    const salmon = TestSupport.item("Salmon", 2, now);
    const eggs = TestSupport.item("Egg", 14, now);

    const plan = planner.plan([eggs, salmon, spinach, yogurt, chicken], now);
    expect(plan.kind).toBe("urgent");
    expect(plan.picks.map((pick) => pick.item.name)).toEqual(["Greek yogurt", "Chicken breast", "Spinach", "Salmon"]);
    expect(plan.picks[0].reason).toEqual(PickReason.pastDate(1, true));
    expect(plan.picks[1].reason).toEqual(PickReason.expiresToday);
    expect(plan.picks[3].reason).toEqual(PickReason.expiresIn(2));
  });

  test("Risky items past their date are listed but kept out of cooking", () => {
    const yogurt = TestSupport.item("Greek yogurt", -2, now);
    const carrot = TestSupport.item("Carrot", -1, now);
    const plan = planner.plan([yogurt, carrot], now);
    expect(plan.excludedFromCooking).toEqual(new Set([yogurt.id]));
    expect(plan.focusWeights.get(carrot.id)).toBe(3);
    expect(plan.focusWeights.get(yogurt.id)).toBeUndefined();
  });

  test("At most five picks", () => {
    const items = Array.from({ length: 8 }, (_, index) => TestSupport.item(`Carrot ${index}`, 0, now, { category: "produce" }));
    expect(planner.plan(items, now).picks.length).toBe(5);
  });

  test("When nothing is urgent, suggest the oldest fridge item", () => {
    const rice = TestSupport.item("Rice", 400, now, { addedDaysAgo: 30, location: "pantry" });
    const carrot = TestSupport.item("Carrot", 10, now, { addedDaysAgo: 6 });
    const milk = TestSupport.item("Milk", 5, now, { addedDaysAgo: 2 });
    const plan = planner.plan([rice, milk, carrot], now);
    expect(plan.kind).toBe("relaxed");
    expect(plan.picks.map((pick) => pick.item.name)).toEqual(["Carrot"]);
    expect(plan.picks[0]?.reason).toEqual(PickReason.oldest(6));
    expect(plan.focusWeights.get(carrot.id)).toBe(1);
  });

  test("Freezer-only kitchens get no nudge", () => {
    const peas = TestSupport.item("Frozen peas", 200, now, { location: "freezer" });
    const plan = planner.plan([peas], now);
    expect(plan.kind).toBe("relaxed");
    expect(plan.picks).toEqual([]);
  });

  test("Meal prep puts sturdy ingredients ahead of delicate ones", () => {
    const spinach = TestSupport.item("Spinach", 0, now, { addedDaysAgo: 6 });
    const carrot = TestSupport.item("Carrot", 0, now, { addedDaysAgo: 2 });
    expect(planner.plan([carrot, spinach], now, CookingMode.single).picks.map((pick) => pick.item.name)).toEqual(["Spinach", "Carrot"]);
    const mealPrep = planner.plan([carrot, spinach], now, CookingMode.mealPrep(MealPrepPlan.make()));
    expect(mealPrep.picks.map((pick) => pick.item.name)).toEqual(["Carrot", "Spinach"]);
  });
});
