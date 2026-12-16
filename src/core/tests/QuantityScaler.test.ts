import { describe, expect, test } from "vitest";
import { QuantityScaler } from "../domain/QuantityScaler";
import { TestSupport } from "./TestSupport";

describe("Quantity scaler", () => {
  const scaler = new QuantityScaler(TestSupport.cleaner);

  test.each([
    ["2 cups spinach", 0.5, "1 cup spinach"],
    ["1/2 tsp salt", 2.0, "1 tsp salt"],
    ["1 1/2 cups milk", 2.0, "3 cups milk"],
    ["½ cup rice", 4.0, "2 cups rice"],
    ["1½ cups stock", 2.0, "3 cups stock"],
    ["200g pasta", 0.5, "100g pasta"],
    ["2-3 cloves garlic", 0.5, "1–1½ cloves garlic"],
    ["4 eggs", 0.25, "1 egg"],
    ["4 large eggs, beaten", 0.25, "1 large egg, beaten"],
    ["1 onion, diced", 3.0, "3 onions, diced"],
    ["1 (14 oz) can tomatoes", 2.0, "2 (14 oz) cans tomatoes"],
    ["3 tbsp olive oil", 1.0 / 3.0, "1 tbsp olive oil"],
    ["2 lbs potatoes", 0.25, "½ lb potatoes"],
    ["1 tomato", 0.5, "½ tomato"],
    ["500 ml stock", 0.25, "125 ml stock"],
    ["1.5 kg chicken", 2.0, "3 kg chicken"],
  ])("Scales leading quantities and keeps the grammar right: %s × %s", (line, factor, expected) => {
    const scaled = scaler.scale(line, factor);
    expect(scaled.text).toBe(expected);
    expect(scaled.wasScaled).toBe(true);
  });

  test.each(["Salt to taste", "A pinch of chili flakes", "Fresh basil", ""])(
    "Lines without a readable quantity are left alone: %j",
    (line) => {
      const scaled = scaler.scale(line, 2);
      expect(scaled.text).toBe(line);
      expect(scaled.wasScaled).toBe(false);
    },
  );

  test("A factor of one changes nothing", () => {
    expect(scaler.scale("2 cups spinach", 1)).toEqual({ text: "2 cups spinach", wasScaled: false });
  });

  test("Formatting uses kitchen fractions and whole metric amounts", () => {
    expect(scaler.format(1.0 / 3.0, false)).toBe("⅓");
    expect(scaler.format(0.1, false)).toBe("⅛");
    expect(scaler.format(0.01, false)).toBe("⅛");
    expect(scaler.format(2.5, false)).toBe("2½");
    expect(scaler.format(0.97, false)).toBe("1");
    expect(scaler.format(12.4, false)).toBe("12");
    expect(scaler.format(237, true)).toBe("235");
    expect(scaler.format(7.25, true)).toBe("7.3");
    expect(scaler.format(12.6, true)).toBe("13");
  });
});
