import { describe, expect, test } from "vitest";
import type { FoodCatalogEntry } from "../catalog/FoodCatalog";
import { BundledData, BundledDataError, Kitchen } from "../catalog/Kitchen";
import { FoodCategory, FoodCategoryCases, StorageLocationCases } from "../domain/FoodTypes";
import { MealPrepFilter } from "../domain/MealPrep";
import { RecipeMatcher } from "../domain/RecipeMatcher";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * Code points in the emoji blocks that later Unicode versions filled in, listed as the
 * ranges that were already assigned in Unicode 15.0. Anything else in these blocks is newer.
 */
const unicode15Ranges: readonly { block: [number, number]; assigned: [number, number][] }[] = [
  {
    // Symbols and Pictographs Extended-A
    block: [0x1fa70, 0x1faff],
    assigned: [
      [0x1fa70, 0x1fa7c],
      [0x1fa80, 0x1fa88],
      [0x1fa90, 0x1fabd],
      [0x1fabf, 0x1fac5],
      [0x1face, 0x1fadb],
      [0x1fae0, 0x1fae8],
      [0x1faf0, 0x1faf8],
    ],
  },
  {
    // Transport and Map Symbols
    block: [0x1f680, 0x1f6ff],
    assigned: [
      [0x1f680, 0x1f6d7],
      [0x1f6dc, 0x1f6ec],
      [0x1f6f0, 0x1f6fc],
    ],
  },
];

/** True when the code point existed in Unicode 15.0 (what iOS 17 and macOS 14 draw). */
function isUnicode15OrOlder(scalar: string): boolean {
  if (/\p{Cn}/u.test(scalar)) return false;
  const value = scalar.codePointAt(0) ?? 0;
  for (const { block, assigned } of unicode15Ranges) {
    if (value >= block[0] && value <= block[1]) {
      return assigned.some(([low, high]) => value >= low && value <= high);
    }
  }
  return true;
}

/**
 * One grapheme, emoji presentation, no ZWJ sequences, and nothing newer than
 * Unicode 15.0 (the emoji set iOS 17 and macOS 14 ship with).
 */
function isSupportedEmoji(text: string): boolean {
  if (Array.from(graphemes.segment(text)).length !== 1) return false;
  const scalars = Array.from(text);
  const first = scalars[0];
  if (first === undefined || !/\p{Emoji}/u.test(first)) return false;
  if (scalars.includes("‍")) return false;
  if (!/\p{Emoji_Presentation}/u.test(first) && !scalars.includes("️")) return false;
  return scalars.every(isUnicode15OrOlder);
}

/** Guards the human-editable JSON files shipped with the app. */
describe("Bundled data", () => {
  const kitchen = BundledData.loadKitchen();
  const catalog = kitchen.catalog;

  test("Every file loads and the catalog is substantial", () => {
    expect(catalog.entries.length).toBeGreaterThanOrEqual(150);
    expect(kitchen.starterRecipes.length).toBeGreaterThanOrEqual(30);
    expect(kitchen.defaultStaples.length).toBeGreaterThan(0);
  });

  test("Every category has defaults", () => {
    for (const category of FoodCategoryCases) {
      expect(catalog.defaults(category), `Missing defaults for ${category}`).not.toBeNull();
    }
  });

  test("Names are unique and no phrase points at two different foods", () => {
    const issues: string[] = [];
    const owners = new Map<string, string>();
    const synonyms = BundledData.decode("synonyms").synonyms;
    const claim = (phrase: string, owner: string) => {
      const cleaned = catalog.cleaner.cleanPhrase(phrase);
      const existing = owners.get(cleaned);
      if (existing !== undefined && existing !== owner) {
        issues.push(`"${phrase}" (${cleaned}) belongs to both ${existing} and ${owner}`);
      }
      owners.set(cleaned, owner);
    };
    for (const entry of catalog.entries) claim(entry.name, entry.name);
    for (const entry of catalog.entries) {
      for (const alias of entry.aliases ?? []) claim(alias, entry.name);
    }
    for (const [variant, canonical] of Object.entries(synonyms)) {
      const entry = catalog.entryForKey(catalog.cleaner.cleanPhrase(canonical));
      if (entry === null) {
        issues.push(`Synonym "${variant}" points at unknown food "${canonical}"`);
        continue;
      }
      claim(variant, entry.name);
    }
    expect(issues).toEqual([]);
  });

  test("Every entry has a usable shelf life where it is normally stored", () => {
    for (const entry of catalog.entries) {
      const days = entry.days(entry.storage) ?? catalog.defaults(entry.category)?.days(entry.storage) ?? null;
      expect(days ?? 0, `${entry.name} has no shelf life in its default location`).toBeGreaterThan(0);
      for (const location of StorageLocationCases) {
        const value = entry.days(location);
        if (value !== null) {
          expect(value, `${entry.name} has negative days`).toBeGreaterThanOrEqual(0);
        }
      }
      if (entry.openedDays !== null) {
        expect(entry.openedDays, `${entry.name} has negative opened days`).toBeGreaterThanOrEqual(0);
      }
      for (const general of entry.satisfies ?? []) {
        expect(catalog.entryForKey(catalog.cleaner.cleanPhrase(general)), `${entry.name} satisfies unknown ${general}`).not.toBeNull();
      }
    }
  });

  test("Risky foods use conservative estimates", () => {
    const cured = ["smoked", "cured", "bacon", "ham", "salami", "sausage", "chorizo", "prosciutto", "pepperoni", "deli", "hot dog", "jerky", "canned", "tinned", "pancetta", "surimi"];
    for (const entry of catalog.entries) {
      const name = entry.name.toLowerCase();
      const isCured = cured.some((word) => name.includes(word));
      const fridge = entry.fridgeDays ?? catalog.defaults(entry.category)?.fridgeDays ?? 0;
      if (entry.category === "fish" && !isCured) {
        expect(fridge, `${entry.name}: fresh fish should be 2 days or less`).toBeLessThanOrEqual(2);
      } else if (entry.category === "meat" && !isCured) {
        expect(fridge, `${entry.name}: raw meat should be 3 days or less`).toBeLessThanOrEqual(3);
      } else if (entry.category === "leftovers") {
        expect(fridge, `${entry.name}: leftovers should be 4 days or less`).toBeLessThanOrEqual(4);
      }
      if (FoodCategory.isRisky(entry.category)) {
        expect((entry.pantryDays ?? 0) <= 1 || isCured, `${entry.name}: risky food shouldn't keep long unrefrigerated`).toBe(true);
        const perishableDairy = ["milk", "cream", "yogurt", "kefir", "ricotta", "cottage", "mascarpone"];
        if (entry.openedDays !== null && entry.category === "dairy" && perishableDairy.some((word) => name.includes(word))) {
          expect(entry.openedDays, `${entry.name}: opened milk, cream and yogurt should be a week or less`).toBeLessThanOrEqual(7);
        }
      }
    }
  });

  test("Staples resolve to keys", () => {
    const keys = kitchen.stapleKeys(kitchen.defaultStaples);
    expect(keys.size).toBe(kitchen.defaultStaples.length);
    expect(keys.has("salt")).toBe(true);
  });

  test("Starter recipes are well formed and every ingredient is a known food", () => {
    const stapleKeys = kitchen.stapleKeys(kitchen.defaultStaples);
    const matcher = new RecipeMatcher(catalog, stapleKeys);
    const ids = new Set<string>();
    const titles = new Set<string>();
    for (const recipe of kitchen.starterRecipes) {
      expect(ids.has(recipe.id), `Duplicate id ${recipe.id}`).toBe(false);
      ids.add(recipe.id);
      expect(titles.has(recipe.title.toLowerCase()), `Duplicate title ${recipe.title}`).toBe(false);
      titles.add(recipe.title.toLowerCase());
      expect(recipe.servings >= 1 && recipe.servings <= 8, `${recipe.title} has odd servings`).toBe(true);
      expect(
        recipe.ingredients.length >= 3 && recipe.ingredients.length <= 14,
        `${recipe.title} has ${recipe.ingredients.length} ingredients`,
      ).toBe(true);
      for (const line of recipe.ingredients) {
        const parsed = kitchen.normalizer.parseLine(line);
        expect(parsed.length, `${recipe.title}: "${line}" parses to nothing`).toBeGreaterThan(0);
        for (const ingredient of parsed) {
          if (ingredient.isOptional) continue;
          expect(
            ingredient.isKnown || matcher.isStaple(ingredient),
            `${recipe.title}: "${line}" -> "${ingredient.key}" is not in the catalog`,
          ).toBe(true);
        }
      }
    }
  });

  test("Starter recipes work for single meals and meal prep", () => {
    const prepared = kitchen.prepare(kitchen.starterRecipes);
    const filter = new MealPrepFilter(catalog);
    const keepsThreeDays = prepared.filter((recipe) => filter.keeps(recipe, "fridge3"));
    const freezes = prepared.filter((recipe) => filter.keeps(recipe, "freezer"));
    expect(keepsThreeDays.length).toBeGreaterThanOrEqual(10);
    expect(freezes.length).toBeGreaterThanOrEqual(6);
    expect(prepared.filter((recipe) => recipe.recipe.servings === 1).length).toBeGreaterThanOrEqual(6);
  });

  test("Every food and category has one emoji that iOS 17 can draw", () => {
    for (const entry of catalog.entries) {
      expect(entry.icon !== null && isSupportedEmoji(entry.icon), `${entry.name} needs a single emoji icon, got ${entry.icon}`).toBe(true);
    }
    for (const category of FoodCategoryCases) {
      const icon = catalog.defaults(category)?.icon ?? null;
      expect(icon !== null && isSupportedEmoji(icon), `${category} needs an icon`).toBe(true);
    }
    expect(isSupportedEmoji(kitchen.dishIcons.fallback)).toBe(true);
    for (const rule of kitchen.dishIcons.rules) {
      expect(isSupportedEmoji(rule.icon), `Dish rule ${rule.keywords.join(", ")} has an unusable icon`).toBe(true);
    }
  });

  test("The icon library is valid and offers every icon the catalog uses", () => {
    const library = kitchen.iconLibrary.allIcons;
    expect(library.length).toBeGreaterThanOrEqual(120);
    expect(new Set(library).size, "An icon appears twice in the library").toBe(library.length);
    for (const icon of library) {
      expect(isSupportedEmoji(icon), `${icon} can't be drawn on iOS 17`).toBe(true);
    }
    const used = new Set([
      ...catalog.entries.flatMap((entry) => (entry.icon === null ? [] : [entry.icon])),
      ...FoodCategoryCases.flatMap((category) => {
        const icon = catalog.defaults(category)?.icon ?? null;
        return icon === null ? [] : [icon];
      }),
    ]);
    const librarySet = new Set(library);
    const missing = [...used].filter((icon) => !librarySet.has(icon));
    expect(missing, "Used by the catalog but missing from icon_library.json").toEqual([]);
  });

  test("Starter recipes are tagged, with a few small meals", () => {
    const raw = BundledData.decode("starter_recipes").recipes;
    for (const recipe of raw) {
      expect(recipe.cuisine, `${recipe.title} needs a cuisine`).not.toBeNull();
    }
    expect(kitchen.starterRecipes.filter((recipe) => recipe.isSmallMeal).length).toBeGreaterThanOrEqual(10);
    expect(new Set(kitchen.starterRecipes.map((recipe) => recipe.cuisine)).size, "Enough variety to browse by cuisine").toBeGreaterThanOrEqual(8);
  });

  test("The fridge guide lists real catalog foods", () => {
    const file = BundledData.decode("fridge_guide");
    for (const section of file.sections) {
      const resolved = kitchen.fridgeGuide.find((guide) => guide.id === section.id)?.foods.map((food) => food.name) ?? [];
      expect(resolved, `Every name in ${section.id} must be a catalog name`).toEqual(section.foods);
      for (const name of section.foods) {
        const entry = catalog.entries.find((candidate) => candidate.name === name);
        expect(entry === undefined ? null : catalog.days(entry, "fridge"), `${name} needs fridge days`).not.toBeNull();
      }
    }
    expect(kitchen.fridgeGuide.flatMap((section) => section.foods).length).toBeGreaterThanOrEqual(30);
  });

  test("Ready-to-eat foods are marked where it matters", () => {
    const food = (name: string): FoodCatalogEntry => {
      const entry = catalog.entries.find((candidate) => candidate.name === name);
      if (entry === undefined) throw new Error(`${name} is not in the catalog`);
      return entry;
    };
    expect(catalog.eatsAsIs(food("Milk"))).toBe(true);
    expect(catalog.eatsAsIs(food("Strawberry"))).toBe(true);
    expect(catalog.eatsAsIs(food("Pizza")), "Leftovers count through their category").toBe(true);
    expect(catalog.eatsAsIs(food("Orange juice")), "Drinks count through their category").toBe(true);
    expect(catalog.eatsAsIs(food("Chicken breast"))).toBe(false);
    expect(catalog.eatsAsIs(food("Flour"))).toBe(false);
  });

  test("Every starter recipe gets a dish icon of its own", () => {
    for (const recipe of kitchen.starterRecipes) {
      expect(kitchen.dishIcon(recipe.title), `No dish rule matches "${recipe.title}"`).not.toBe(kitchen.dishIcons.fallback);
    }
  });

  test("Quick picks are catalog foods", () => {
    expect(kitchen.quickPicks.length).toBeGreaterThanOrEqual(12);
    for (const name of kitchen.quickPicks) {
      expect(catalog.entries.some((entry) => entry.name === name), `${name} is not a catalog name`).toBe(true);
    }
  });

  test.each([
    ["1 can coconut milk", "Coconut milk"],
    ["2 tbsp peanut butter", "Peanut butter"],
    ["1 tsp garlic powder", "Garlic powder"],
    ["500 ml chicken stock", "Chicken stock"],
    ["2 tbsp tomato paste", "Tomato paste"],
    ["200 g cream cheese", "Cream cheese"],
    ["1 tbsp rice vinegar", "Rice vinegar"],
    ["1 tsp onion powder", "Onion powder"],
    ["2 tbsp soy sauce", "Soy sauce"],
    ["3 tbsp sour cream", "Sour cream"],
    ["1 cup almond milk", "Almond milk"],
    ["2 scallions, sliced", "Green onion"],
    ["1 red bell pepper", "Bell pepper"],
    ["1 jalapeño pepper, seeded", "Jalapeño"],
    ["1/2 tsp red pepper flakes", "Red pepper flakes"],
    ["1 tbsp sesame oil", "Sesame oil"],
    ["1 cup frozen peas", "Frozen peas"],
    ["2 cups baby spinach", "Spinach"],
    ["1 lb ground beef", "Ground beef"],
    ["4 chicken thighs", "Chicken thigh"],
    ["1 can black beans, drained", "Black beans"],
    ["1 cup heavy cream", "Heavy cream"],
    ["2 cloves garlic, minced", "Garlic"],
    ["Juice of 1 lemon", "Lemon"],
    ["1 tbsp fish sauce", "Fish sauce"],
    ["1 cup Greek yogurt", "Greek yogurt"],
    ["1 aubergine", "Eggplant"],
    ["2 courgettes", "Zucchini"],
    ["3 peppers, sliced", "Bell pepper"],
    ["Salt and pepper", "Salt"],
  ])("Compound ingredients map to the right food: %j", (line, expected) => {
    const names = kitchen.normalizer.parseLine(line).map((ingredient) => ingredient.name);
    expect(names[0], `"${line}" mapped to ${names.join(", ")}`).toBe(expected);
    expect(names.length === 1 || line.toLowerCase().includes(" and "), `"${line}" mapped to ${names.join(", ")}`).toBe(true);
  });

  test.each<[string, string | null]>([
    ["Peppers", "Bell pepper"],
    ["Baby spinach", "Spinach"],
    ["Cooked rice", "Cooked rice"],
    ["Chickpea curry", "Leftovers"],
    ["Oat milk", null],
    ["Coconut water", null],
    ["Watermelon", "Watermelon"],
    ["Sparkling water", "Sparkling water"],
    ["Potato chips", "Potato chips"],
    ["Coffee creamer", "Coffee creamer"],
    ["Frozen cod", "Frozen fish"],
    ["Turkey breast", "Turkey breast"],
    ["Milk tea", "Bubble tea"],
  ])("Typed names land on the right food, or on none rather than a wrong one: %j", (name, expected) => {
    const entry = kitchen.normalizer.entryForItemName(name);
    if (expected !== null) {
      expect(entry?.name, `${name} -> ${entry?.name ?? "nothing"}`).toBe(expected);
    } else {
      expect(entry === null || entry.name.toLowerCase() === name.toLowerCase(), `${name} -> ${entry?.name ?? "nothing"}`).toBe(true);
    }
  });
});

describe("Bundled data loading", () => {
  test("The emoji check accepts Unicode 15.0 emoji and rejects newer ones, sequences and text symbols", () => {
    expect(isSupportedEmoji("🫛")).toBe(true); // pea pod, Unicode 15.0
    expect(isSupportedEmoji("🍽️")).toBe(true); // text-default symbol with VS16
    expect(isSupportedEmoji("🥬")).toBe(true);
    expect(isSupportedEmoji("🫜")).toBe(false); // root vegetable, Unicode 16.0
    expect(isSupportedEmoji("👨‍🍳")).toBe(false); // ZWJ sequence
    expect(isSupportedEmoji("🍽")).toBe(false); // no emoji presentation
    expect(isSupportedEmoji("🍎🍏")).toBe(false);
    expect(isSupportedEmoji("A")).toBe(false);
  });

  test("Malformed data is reported instead of half-loaded", () => {
    expect(() => BundledData.decode("lexicon", { version: 1 })).toThrow(BundledDataError);
    expect(() => BundledData.decode("shelf_life", { version: 1, category_defaults: {}, items: [{ name: "Kale", category: "veg", storage: "fridge" }] })).toThrow(
      BundledDataError,
    );
    expect(BundledData.decode("staples", { version: 1, staples: ["Salt"] }).quickPicks).toBeNull();
  });

  test("The shared kitchen is the bundled one, built once", () => {
    expect(Kitchen.bundled).toBe(Kitchen.bundled);
    expect(Kitchen.bundled.catalog.entries.length).toBeGreaterThanOrEqual(150);
  });

  test("The fallback kitchen is empty but works", () => {
    const empty = Kitchen.empty();
    expect(empty.catalog.entries).toEqual([]);
    expect(empty.normalizer.keyForItemName("2 Lemons")).toBe("lemon");
    expect(empty.foodIcon("Lemon", "produce")).toBe("🍽️");
  });
});
