import { describe, expect, test } from "vitest";
import { Kitchen } from "../catalog/Kitchen";
import type { ItemUnit, StorageLocation } from "../domain/FoodTypes";
import { FridgePhotoFormat, FridgePhotoLine, FridgeScanEntry, FridgeScanPlan, KitchenItemSnapshot } from "../formats/FridgePhotoFormat";
import { TestSupport } from "./TestSupport";

// The fridge scan: the prompt, reading the reply, and what it changes in the kitchen.
describe("Fridge photos", () => {
  const day = TestSupport.date(2026, 12, 17);
  const catalog = Kitchen.bundled;

  const item = (name: string, quantity = 1, unit: ItemUnit = "count", options: { place?: StorageLocation; opened?: boolean; daysLeft?: number } = {}) =>
    new KitchenItemSnapshot({
      name,
      quantity,
      unit,
      location: options.place ?? "fridge",
      isOpened: options.opened ?? false,
      expiry: new Date(day.getTime() + (options.daysLeft ?? 3) * 86_400_000),
    });

  // MARK: The prompt

  test("The prompt carries what the kitchen has", () => {
    const prompt = FridgePhotoFormat.prompt([item("Milk", 1, "l", { opened: true }), item("Egg", 6), item("Frozen peas", 1, "count", { place: "freezer" })]);
    expect(prompt).toContain("- Milk (1 l, fridge, opened)");
    expect(prompt).toContain("- Egg (6, fridge)");
    expect(prompt).toContain("- Frozen peas (1, freezer)");
    expect(prompt).toContain("count, g, kg, ml, l, oz, lb, pack");
    expect(prompt.endsWith("FRIDGELY FRIDGE\nItems:\n-\nEND")).toBe(true);
  });

  test("The prompt says when the kitchen is empty", () => {
    expect(FridgePhotoFormat.prompt([])).toContain("everything you see is new");
  });

  // MARK: Reading the reply

  test("A reply is read through chatter and fences", () => {
    const reply = [
      "Here's what I can see!",
      "```",
      "**FRIDGELY FRIDGE**",
      "**Items:**",
      "- Eggs | 6 | count | fridge | no | Egg",
      "* Greek yogurt | 2 | count | Fridge door | yes | -",
      "- Butter | 250 g | g | fridge | no |",
      "- Peas | 1 | pack | freezer drawer | no | Frozen peas",
      "- Mystery sauce",
      "END",
      "```",
      "Let me know if you need anything else.",
    ].join("\n");
    const lines = FridgePhotoFormat.parse(reply);
    expect(lines).not.toBeNull();
    if (!lines) return;
    expect(lines.map((line) => line.name)).toEqual(["Eggs", "Greek yogurt", "Butter", "Peas"]);
    expect(lines[0]).toEqual(new FridgePhotoLine({ name: "Eggs", quantity: 6, unit: "count", location: "fridge", isOpened: false, kitchenName: "Egg" }));
    expect(lines[1].isOpened).toBe(true);
    expect(lines[1].location).toBe("fridge");
    expect(lines[1].kitchenName).toBeNull();
    expect(lines[2].quantity).toBe(250);
    expect(lines[2].unit).toBe("g");
    expect(lines[3].location).toBe("freezer");
    expect(lines[3].unit).toBe("pack");
  });

  test("Missing parts are tolerated", () => {
    const lines = FridgePhotoFormat.parse("FRIDGELY FRIDGE\n- Lemons | a few\n- Kimchi | 1 | jar | shelf\nEND");
    expect(lines).not.toBeNull();
    if (!lines) return;
    expect(lines[0].quantity).toBe(1);
    expect(lines[0].unit).toBe("count");
    expect(lines[0].location).toBeNull();
    expect(lines[1].location).toBe("pantry");
    expect(lines[1].isOpened).toBe(false);
  });

  test("Replies without food are refused", () => {
    expect(FridgePhotoFormat.parse("Sorry, I can't see any food in these photos.")).toBeNull();
    expect(FridgePhotoFormat.parse("FRIDGELY FRIDGE\nItems:\n-\nEND")).toBeNull();
  });

  // MARK: What it changes

  test("New foods are added and matching ones left alone", () => {
    const kitchen = [item("Egg", 6), item("Milk", 1, "count", { opened: true })];
    const plan = new FridgeScanPlan(
      [
        new FridgePhotoLine({ name: "Eggs", quantity: 6, kitchenName: "Egg" }),
        new FridgePhotoLine({ name: "Milk", quantity: 1, location: "fridge", isOpened: true }),
        new FridgePhotoLine({ name: "Butter", quantity: 1 }),
      ],
      kitchen,
      catalog,
    );
    expect(plan.entries.map((entry) => entry.kind)).toEqual([{ kind: "unchanged" }, { kind: "unchanged" }, { kind: "new" }]);
    expect(plan.entries.map((entry) => entry.matches)).toEqual([[0], [1], []]);
    expect(FridgeScanEntry.changesSomething(plan.entries[0])).toBe(false);
    expect(FridgeScanEntry.changesSomething(plan.entries[2])).toBe(true);
    expect(plan.notSeen).toEqual([]);
  });

  test("A higher count goes on the latest-dated item", () => {
    const kitchen = [item("Egg", 2, "count", { daysLeft: 4 }), item("Egg", 1, "count", { daysLeft: 12 })];
    const plan = new FridgeScanPlan([new FridgePhotoLine({ name: "Eggs", quantity: 6 })], kitchen, catalog);
    expect(plan.entries[0].kind).toEqual({ kind: "recount", quantities: new Map([[1, 4]]) });
    expect(plan.entries[0].previousQuantity).toBe(3);
  });

  test("A lower count comes off the soonest-dated first", () => {
    const kitchen = [item("Egg", 4, "count", { daysLeft: 12 }), item("Egg", 2, "count", { daysLeft: 2 })];
    const plan = new FridgeScanPlan([new FridgePhotoLine({ name: "Egg", quantity: 3 })], kitchen, catalog);
    expect(plan.entries[0].kind).toEqual({ kind: "recount", quantities: new Map([[1, 0], [0, 3]]) });
  });

  test("Amounts in another unit are left alone", () => {
    const plan = new FridgeScanPlan([new FridgePhotoLine({ name: "Milk", quantity: 1, unit: "l" })], [item("Milk", 2)], catalog);
    expect(plan.entries[0].kind).toEqual({ kind: "unchanged" });
    expect(plan.entries[0].previousQuantity).toBeNull();
  });

  test("Looking opened marks an unopened item", () => {
    const plan = new FridgeScanPlan([new FridgePhotoLine({ name: "Greek yogurt", isOpened: true })], [item("Greek yogurt")], catalog);
    expect(plan.entries[0].kind).toEqual({ kind: "unchanged" });
    expect(plan.entries[0].opens).toEqual([0]);
    expect(FridgeScanEntry.changesSomething(plan.entries[0])).toBe(true);
  });

  test("The assistant's match wins, and each item matches once", () => {
    const kitchen = [item("Cheddar"), item("Feta")];
    const plan = new FridgeScanPlan(
      [new FridgePhotoLine({ name: "Block of cheese", kitchenName: "Cheddar" }), new FridgePhotoLine({ name: "Cheddar" })],
      kitchen,
      catalog,
    );
    expect(plan.entries[0].matches).toEqual([0]);
    // Cheddar was already matched.
    expect(plan.entries[1].kind).toEqual({ kind: "new" });
    expect(plan.notSeen).toEqual([1]);
  });

  test("The same place is preferred", () => {
    const kitchen = [item("Peas", 1, "count", { place: "freezer" }), item("Peas", 1, "count", { place: "fridge" })];
    const plan = new FridgeScanPlan([new FridgePhotoLine({ name: "Peas", location: "fridge" })], kitchen, catalog);
    expect(plan.entries[0].matches).toEqual([1]);
  });

  test("Only places in the photos can have food not seen", () => {
    const kitchen = [item("Spinach"), item("Rice", 1, "count", { place: "pantry" }), item("Frozen peas", 1, "count", { place: "freezer" }), item("Lemon")];
    const plan = new FridgeScanPlan([new FridgePhotoLine({ name: "Lemon", location: "fridge" })], kitchen, catalog);
    expect(plan.notSeen).toEqual([0]);
    // No place given counts as the fridge.
    const unplaced = new FridgeScanPlan([new FridgePhotoLine({ name: "Lemon" })], kitchen, catalog);
    expect(unplaced.notSeen).toEqual([0]);
  });
});
