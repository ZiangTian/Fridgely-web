import { describe, expect, test } from "vitest";
import { FoodCatalog, FoodCatalogEntry } from "../catalog/FoodCatalog";
import { IngredientNormalizer } from "../catalog/IngredientNormalizer";
import { TextCleaner } from "../catalog/TextCleaner";
import { TestSupport } from "./TestSupport";

describe("Text cleaning and ingredient normalization", () => {
  const cleaner = TestSupport.cleaner;
  const normalizer = TestSupport.kitchen.normalizer;

  test.each([
    ["2 cups chopped fresh spinach", "spinach"],
    ["200g spaghetti", "spaghetti"],
    ["1 1/2 cups milk", "milk"],
    ["1½ cups milk", "milk"],
    ["3 cloves garlic minced", "garlic"],
    ["Ground cloves", "ground clove"],
    ["a pinch of salt", "salt"],
    ["2-3 large tomatoes", "tomato"],
    ["Half and half", "half and half"],
  ])("Quantities, units and prep words are dropped: %s", (input, expected) => {
    expect(cleaner.cleanPhrase(input)).toBe(expected);
  });

  test.each([
    ["tomatoes", "tomato"], ["berries", "berry"], ["leaves", "leaf"], ["peaches", "peach"],
    ["cookies", "cookie"], ["hummus", "hummus"], ["olives", "olive"], ["chives", "chive"],
    ["eggs", "egg"], ["glasses", "glass"], ["asparagus", "asparagus"], ["peas", "pea"],
  ])("Singularizing is consistent for common food words: %s", (word, expected) => {
    expect(cleaner.singularize(word)).toBe(expected);
  });

  test.each([
    ["cup", "cups"], ["pinch", "pinches"], ["berry", "berries"], ["leaf", "leaves"], ["tomato", "tomatoes"], ["day", "days"],
  ])("Pluralizing handles the usual endings: %s", (word, expected) => {
    expect(cleaner.pluralize(word)).toBe(expected);
  });

  test("Aliases and synonyms land on the catalog entry", () => {
    expect(normalizer.parseLine("2 scallions, thinly sliced").map((i) => i.key)).toEqual(["green onion"]);
    expect(normalizer.parseLine("1 red capsicum").map((i) => i.name)).toEqual(["Bell pepper"]);
    expect(normalizer.keyForItemName("Baby spinach")).toBe("spinach");
    expect(normalizer.keyForItemName("Chicken breasts")).toBe("chicken breast");
    expect(normalizer.keyForItemName("Kimchi")).toBe("kimchi");
  });

  test("Longer phrases beat shorter ones, and the main noun wins ties", () => {
    expect(normalizer.parseLine("1 cup cream cheese").map((i) => i.name)).toEqual(["Cream cheese"]);
    expect(normalizer.parseLine("200 g egg noodles").map((i) => i.name)).toEqual(["Noodle"]);
    expect(normalizer.parseLine("1 tsp freshly ground black pepper").map((i) => i.name)).toEqual(["Black pepper"]);
    expect(normalizer.parseLine("1 green bell pepper").map((i) => i.name)).toEqual(["Bell pepper"]);
  });

  test("Compound modifiers mean a different product, unless the catalog knows the phrase", () => {
    const lexicon = { ...TestSupport.lexicon, compoundModifiers: ["oat", "coconut", "peanut"] };
    const entries = [
      ...TestSupport.entries,
      new FoodCatalogEntry({ name: "Coconut milk", category: "pantry", storage: "pantry", pantryDays: 365 }),
    ];
    const catalog = new FoodCatalog({ entries, categoryDefaults: TestSupport.defaults, cleaner: new TextCleaner(lexicon) });
    const normalizer = new IngredientNormalizer(catalog);
    expect(normalizer.keyForItemName("Oat milk")).toBe("oat milk");
    expect(normalizer.entryForItemName("Oat milk")).toBeNull();
    expect(normalizer.keyForItemName("Coconut milk")).toBe("coconut milk");
    expect(normalizer.entryForItemName("Coconut milk")?.name).toBe("Coconut milk");
    expect(normalizer.parseLine("2 tbsp peanut butter")[0]?.isKnown).toBe(false);
    expect(normalizer.keyForItemName("Whole milk")).toBe("milk");
  });

  test("A bare plural can mean a different food than its singular", () => {
    const lexicon = { ...TestSupport.lexicon, barePluralSynonyms: { peppers: "bell pepper" } };
    const catalog = new FoodCatalog({
      entries: TestSupport.entries,
      categoryDefaults: TestSupport.defaults,
      synonyms: TestSupport.synonyms,
      cleaner: new TextCleaner(lexicon),
    });
    const normalizer = new IngredientNormalizer(catalog);
    expect(normalizer.keyForItemName("Peppers")).toBe("bell pepper");
    expect(normalizer.parseLine("2 peppers, sliced").map((i) => i.name)).toEqual(["Bell pepper"]);
    expect(normalizer.parseLine("Salt and pepper").map((i) => i.name)).toEqual(["Salt", "Black pepper"]);
    expect(normalizer.parseLine("1 tsp ground pepper").map((i) => i.name)).toEqual(["Black pepper"]);
  });

  test("Leftover dishes ignore compound modifiers", () => {
    const lexicon = { ...TestSupport.lexicon, compoundModifiers: ["chickpea"] };
    const entries = [
      ...TestSupport.entries,
      new FoodCatalogEntry({ name: "Leftovers", aliases: ["curry"], category: "leftovers", storage: "fridge", fridgeDays: 3 }),
      new FoodCatalogEntry({ name: "Flour", category: "pantry", storage: "pantry", pantryDays: 365 }),
    ];
    const catalog = new FoodCatalog({ entries, categoryDefaults: TestSupport.defaults, cleaner: new TextCleaner(lexicon) });
    const normalizer = new IngredientNormalizer(catalog);
    expect(normalizer.entryForItemName("Chickpea curry")?.name).toBe("Leftovers");
    expect(normalizer.entryForItemName("Chickpea flour")).toBeNull();
  });

  test("Salt and pepper become two ingredients; unknown pairs stay whole", () => {
    expect(normalizer.parseLine("Salt and freshly ground black pepper").map((i) => i.name)).toEqual(["Salt", "Black pepper"]);
    expect(normalizer.parseLine("Salt & pepper").map((i) => i.name)).toEqual(["Salt", "Black pepper"]);
    expect(normalizer.parseLine("1 cup half and half").length).toBe(1);
  });

  test("Alternatives, optional markers, asides and headers", () => {
    const alternatives = normalizer.parseLine("2 tbsp butter or olive oil");
    expect(alternatives.length).toBe(1);
    expect(alternatives[0].key).toBe("butter");
    expect(alternatives[0].alternativeKeys).toEqual(["olive oil"]);

    const optional = normalizer.parseLine("Fresh basil, to serve");
    expect(optional[0]?.isOptional).toBe(true);
    expect(optional[0]?.key).toBe("basil");

    expect(normalizer.parseLine("1 (14 oz) can diced tomatoes").map((i) => i.key)).toEqual(["tomato"]);
    expect(normalizer.parseLine("1 - 2 cups spinach").map((i) => i.key)).toEqual(["spinach"]);
    expect(normalizer.parseLine("For the dressing:")).toEqual([]);
    expect(normalizer.parseLine("   ")).toEqual([]);
  });

  test("Specific foods cover general ones in both directions", () => {
    const catalog = TestSupport.catalog;
    expect(catalog.covers("chicken breast", "chicken")).toBe(true);
    expect(catalog.covers("chicken", "chicken thigh")).toBe(true);
    expect(catalog.covers("cherry tomato", "tomato")).toBe(true);
    expect(catalog.covers("chicken breast", "chicken thigh")).toBe(false);
    expect(catalog.covers("tomato", "basil")).toBe(false);
  });

  test("Autocomplete prefers names and prefixes", () => {
    const catalog = TestSupport.catalog;
    expect(catalog.suggestions("spi")[0]?.name).toBe("Spinach");
    expect(catalog.suggestions("chick").map((e) => e.name).slice(0, 3)).toEqual(["Chicken", "Chicken thigh", "Chicken breast"]);
    expect(catalog.suggestions("onion")[0]?.name).toBe("Onion");
    expect(catalog.suggestions("scal")[0]?.name).toBe("Green onion");
    expect(catalog.suggestions("")).toEqual([]);
  });
});
