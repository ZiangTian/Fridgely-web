import { ExpiryCalculator, type ExpiryEstimate } from "../domain/ExpiryCalculator";
import {
  CuisineCases,
  FoodCategory,
  FoodCategoryCases,
  ItemUnitCases,
  MealPrepSuitabilityCases,
  StorageLocationCases,
  type Cuisine,
  type ItemUnit,
  type StorageLocation,
} from "../domain/FoodTypes";
import { InventoryItem, RecipeCandidate, type PreparedRecipe } from "../domain/InventoryItem";
import dishIconsJSON from "../resources/dish_icons.json";
import fridgeGuideJSON from "../resources/fridge_guide.json";
import iconLibraryJSON from "../resources/icon_library.json";
import lexiconJSON from "../resources/lexicon.json";
import shelfLifeJSON from "../resources/shelf_life.json";
import staplesJSON from "../resources/staples.json";
import starterRecipesJSON from "../resources/starter_recipes.json";
import synonymsJSON from "../resources/synonyms.json";
import { DishIcons, IconLibrary, type DishIconsRule, type IconLibrarySection } from "./DishIcons";
import { CategoryDefaults, FoodCatalog, FoodCatalogEntry, type ShelfLifeFile } from "./FoodCatalog";
import { IngredientNormalizer } from "./IngredientNormalizer";
import { NormalizationLexicon, TextCleaner } from "./TextCleaner";

/** The decoded shape of `lexicon.json`. */
export interface LexiconFile {
  version: number;
  lexicon: NormalizationLexicon;
}

/** The decoded shape of `synonyms.json`. */
export interface SynonymsFile {
  version: number;
  synonyms: Record<string, string>;
}

/** The decoded shape of `staples.json`. */
export interface StaplesFile {
  version: number;
  staples: string[];
  /** Common foods offered as one-tap chips when adding. */
  quickPicks: string[] | null;
}

/** The decoded shape of `icon_library.json`. */
export interface IconLibraryFile {
  version: number;
  sections: IconLibrarySection[];
}

/** The decoded shape of `dish_icons.json`. */
export interface DishIconsFile {
  version: number;
  fallback: string;
  rules: DishIconsRule[];
}

/** One recipe in `starter_recipes.json`. */
export interface StarterRecipesFileRecipe {
  id: string;
  title: string;
  servings: number;
  ingredients: string[];
  cuisine: Cuisine | null;
  smallMeal: boolean | null;
}

/** The decoded shape of `starter_recipes.json`. */
export interface StarterRecipesFile {
  version: number;
  recipes: StarterRecipesFileRecipe[];
}

/** One section of `fridge_guide.json`: a stable id and catalog food names. */
export interface FridgeGuideFileSection {
  id: string;
  foods: string[];
}

/** The decoded shape of `fridge_guide.json`. */
export interface FridgeGuideFile {
  version: number;
  sections: FridgeGuideFileSection[];
}

/** One section of the "how long food keeps" guide, with its catalog foods. */
export interface FridgeGuideSection {
  /** A stable id the app turns into a title ("produce"). */
  id: string;
  foods: FoodCatalogEntry[];
}

/** A bundled file is missing or doesn't have the expected shape. */
export class BundledDataError extends Error {
  readonly resource: string;

  constructor(resource: string, detail: string) {
    super(`${resource}: ${detail}`);
    this.name = "BundledDataError";
    this.resource = resource;
  }
}

// Decoding. Keys in the files are snake_case ("fridge_days"); the types use camelCase.
// Like a strict decoder, a missing required value, a wrong type or an unknown enum value
// fails the whole file, while unknown keys are ignored.

type Decoder<T> = (value: unknown, path: string) => T;

class DecodingFailure extends Error {}

function fail(path: string, expected: string): never {
  throw new DecodingFailure(`expected ${expected} at ${path}`);
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(path, "an object");
  return value as Record<string, unknown>;
}

const string: Decoder<string> = (value, path) => (typeof value === "string" ? value : fail(path, "a string"));

const int: Decoder<number> = (value, path) =>
  typeof value === "number" && Number.isInteger(value) ? value : fail(path, "an integer");

const bool: Decoder<boolean> = (value, path) => (typeof value === "boolean" ? value : fail(path, "a boolean"));

function oneOf<T extends string>(cases: readonly T[]): Decoder<T> {
  return (value, path) =>
    typeof value === "string" && (cases as readonly string[]).includes(value) ? (value as T) : fail(path, cases.join(" | "));
}

function array<T>(element: Decoder<T>): Decoder<T[]> {
  return (value, path) => {
    if (!Array.isArray(value)) fail(path, "an array");
    return value.map((item, index) => element(item, `${path}[${index}]`));
  };
}

function dictionary<T>(element: Decoder<T>): Decoder<Record<string, T>> {
  return (value, path) => {
    const source = object(value, path);
    const result: Record<string, T> = {};
    for (const [key, item] of Object.entries(source)) result[key] = element(item, `${path}.${key}`);
    return result;
  };
}

/** Reads `fields[key]` with `decode`, or null when it's absent or null. */
function optional<T>(fields: Record<string, unknown>, key: string, decode: Decoder<T>, path: string): T | null {
  const value = fields[key];
  return value === undefined || value === null ? null : decode(value, `${path}.${key}`);
}

function required<T>(fields: Record<string, unknown>, key: string, decode: Decoder<T>, path: string): T {
  return decode(fields[key], `${path}.${key}`);
}

const strings = array(string);

const decodeLexicon: Decoder<NormalizationLexicon> = (value, path) => {
  const fields = object(value, path);
  return new NormalizationLexicon({
    units: required(fields, "units", strings, path),
    prepWords: required(fields, "prep_words", strings, path),
    stopWords: required(fields, "stop_words", strings, path),
    quantityWords: required(fields, "quantity_words", strings, path),
    optionalMarkers: required(fields, "optional_markers", strings, path),
    invariantWords: required(fields, "invariant_words", strings, path),
    irregularPlurals: required(fields, "irregular_plurals", dictionary(string), path),
    compoundModifiers: optional(fields, "compound_modifiers", strings, path),
    barePluralSynonyms: optional(fields, "bare_plural_synonyms", dictionary(string), path),
  });
};

const mealPrepSuitability = oneOf(MealPrepSuitabilityCases);

const decodeCategoryDefaults: Decoder<CategoryDefaults> = (value, path) => {
  const fields = object(value, path);
  return new CategoryDefaults({
    fridgeDays: optional(fields, "fridge_days", int, path),
    freezerDays: optional(fields, "freezer_days", int, path),
    pantryDays: optional(fields, "pantry_days", int, path),
    openedDays: optional(fields, "opened_days", int, path),
    mealPrep: optional(fields, "meal_prep", mealPrepSuitability, path),
    prepDays: optional(fields, "prep_days", int, path),
    freezes: optional(fields, "freezes", bool, path),
    icon: optional(fields, "icon", string, path),
    eatAsIs: optional(fields, "eat_as_is", bool, path),
  });
};

const decodeEntry: Decoder<FoodCatalogEntry> = (value, path) => {
  const fields = object(value, path);
  return new FoodCatalogEntry({
    name: required(fields, "name", string, path),
    aliases: optional(fields, "aliases", strings, path),
    category: required(fields, "category", oneOf(FoodCategoryCases), path),
    storage: required(fields, "storage", oneOf(StorageLocationCases), path),
    fridgeDays: optional(fields, "fridge_days", int, path),
    freezerDays: optional(fields, "freezer_days", int, path),
    pantryDays: optional(fields, "pantry_days", int, path),
    openedDays: optional(fields, "opened_days", int, path),
    mealPrep: optional(fields, "meal_prep", mealPrepSuitability, path),
    prepDays: optional(fields, "prep_days", int, path),
    freezes: optional(fields, "freezes", bool, path),
    satisfies: optional(fields, "satisfies", strings, path),
    unit: optional(fields, "unit", oneOf<ItemUnit>(ItemUnitCases), path),
    icon: optional(fields, "icon", string, path),
    eatAsIs: optional(fields, "eat_as_is", bool, path),
  });
};

const fileDecoders = {
  lexicon: (value: unknown): LexiconFile => {
    const fields = object(value, "lexicon");
    return {
      version: required(fields, "version", int, "lexicon"),
      lexicon: required(fields, "lexicon", decodeLexicon, "lexicon"),
    };
  },
  shelf_life: (value: unknown): ShelfLifeFile => {
    const fields = object(value, "shelf_life");
    return {
      version: required(fields, "version", int, "shelf_life"),
      categoryDefaults: required(fields, "category_defaults", dictionary(decodeCategoryDefaults), "shelf_life"),
      items: required(fields, "items", array(decodeEntry), "shelf_life"),
    };
  },
  synonyms: (value: unknown): SynonymsFile => {
    const fields = object(value, "synonyms");
    return {
      version: required(fields, "version", int, "synonyms"),
      synonyms: required(fields, "synonyms", dictionary(string), "synonyms"),
    };
  },
  staples: (value: unknown): StaplesFile => {
    const fields = object(value, "staples");
    return {
      version: required(fields, "version", int, "staples"),
      staples: required(fields, "staples", strings, "staples"),
      quickPicks: optional(fields, "quick_picks", strings, "staples"),
    };
  },
  icon_library: (value: unknown): IconLibraryFile => {
    const fields = object(value, "icon_library");
    const section: Decoder<IconLibrarySection> = (item, path) => {
      const sectionFields = object(item, path);
      return { id: required(sectionFields, "id", string, path), icons: required(sectionFields, "icons", strings, path) };
    };
    return {
      version: required(fields, "version", int, "icon_library"),
      sections: required(fields, "sections", array(section), "icon_library"),
    };
  },
  dish_icons: (value: unknown): DishIconsFile => {
    const fields = object(value, "dish_icons");
    const rule: Decoder<DishIconsRule> = (item, path) => {
      const ruleFields = object(item, path);
      return { icon: required(ruleFields, "icon", string, path), keywords: required(ruleFields, "keywords", strings, path) };
    };
    return {
      version: required(fields, "version", int, "dish_icons"),
      fallback: required(fields, "fallback", string, "dish_icons"),
      rules: required(fields, "rules", array(rule), "dish_icons"),
    };
  },
  fridge_guide: (value: unknown): FridgeGuideFile => {
    const fields = object(value, "fridge_guide");
    const section: Decoder<FridgeGuideFileSection> = (item, path) => {
      const sectionFields = object(item, path);
      return { id: required(sectionFields, "id", string, path), foods: required(sectionFields, "foods", strings, path) };
    };
    return {
      version: required(fields, "version", int, "fridge_guide"),
      sections: required(fields, "sections", array(section), "fridge_guide"),
    };
  },
  starter_recipes: (value: unknown): StarterRecipesFile => {
    const fields = object(value, "starter_recipes");
    const recipe: Decoder<StarterRecipesFileRecipe> = (item, path) => {
      const recipeFields = object(item, path);
      return {
        id: required(recipeFields, "id", string, path),
        title: required(recipeFields, "title", string, path),
        servings: required(recipeFields, "servings", int, path),
        ingredients: required(recipeFields, "ingredients", strings, path),
        cuisine: optional(recipeFields, "cuisine", oneOf(CuisineCases), path),
        smallMeal: optional(recipeFields, "small_meal", bool, path),
      };
    };
    return {
      version: required(fields, "version", int, "starter_recipes"),
      recipes: required(fields, "recipes", array(recipe), "starter_recipes"),
    };
  },
} as const;

/** The JSON files shipped with the app, by resource name. */
export type BundledResource = keyof typeof fileDecoders;

/** The decoded type of each bundled file. */
export type BundledFile<Resource extends BundledResource> = ReturnType<(typeof fileDecoders)[Resource]>;

const bundledJSON: Record<BundledResource, unknown> = {
  lexicon: lexiconJSON,
  shelf_life: shelfLifeJSON,
  synonyms: synonymsJSON,
  staples: staplesJSON,
  icon_library: iconLibraryJSON,
  dish_icons: dishIconsJSON,
  fridge_guide: fridgeGuideJSON,
  starter_recipes: starterRecipesJSON,
};

/** Reads the JSON files shipped with the app. Nothing is fetched over the network. */
export const BundledData = {
  /**
   * Decodes one bundled file, or `json` in its place. Throws `BundledDataError` when
   * the data doesn't have the expected shape.
   */
  decode<Resource extends BundledResource>(resource: Resource, json: unknown = bundledJSON[resource]): BundledFile<Resource> {
    if (json === undefined) throw new BundledDataError(resource, "missing resource");
    try {
      return fileDecoders[resource](json) as BundledFile<Resource>;
    } catch (error) {
      if (error instanceof DecodingFailure) throw new BundledDataError(resource, error.message);
      throw error;
    }
  },

  /**
   * Loads every bundled file. Throws if any file is missing or malformed;
   * the test suite guarantees they are not.
   */
  loadKitchen(): Kitchen {
    const lexicon = BundledData.decode("lexicon").lexicon;
    const shelfLife = BundledData.decode("shelf_life");
    const synonyms = BundledData.decode("synonyms").synonyms;
    const staplesFile = BundledData.decode("staples");
    const dishIcons = BundledData.decode("dish_icons");
    const iconLibrary = BundledData.decode("icon_library");
    const guide = BundledData.decode("fridge_guide");
    const recipes = BundledData.decode("starter_recipes").recipes;

    const defaults: Partial<Record<FoodCategory, CategoryDefaults>> = {};
    for (const [name, value] of Object.entries(shelfLife.categoryDefaults)) {
      const category = FoodCategory.fromRawValue(name);
      if (category !== null) defaults[category] = value;
    }

    const catalog = new FoodCatalog({
      entries: shelfLife.items,
      categoryDefaults: defaults,
      synonyms,
      cleaner: new TextCleaner(lexicon),
    });
    const starter = recipes.map(
      (recipe) =>
        new RecipeCandidate({
          id: `starter:${recipe.id}`,
          title: recipe.title,
          servings: recipe.servings,
          ingredients: recipe.ingredients,
          sourceURL: null,
          origin: "starter",
          cuisine: recipe.cuisine ?? "other",
          isSmallMeal: recipe.smallMeal ?? false,
        }),
    );
    return new Kitchen({
      catalog,
      calculator: new ExpiryCalculator(),
      starterRecipes: starter,
      defaultStaples: staplesFile.staples,
      quickPicks: staplesFile.quickPicks ?? [],
      dishIcons: new DishIcons(dishIcons.fallback, dishIcons.rules),
      iconLibrary: new IconLibrary(iconLibrary.sections),
      fridgeGuide: guide.sections.map((section) => ({
        id: section.id,
        foods: section.foods.flatMap((name) => {
          const entry = catalog.entries.find((candidate) => candidate.name === name);
          return entry === undefined ? [] : [entry];
        }),
      })),
    });
  },
} as const;

/**
 * What the app needs when a food name is typed: its catalog entry (if any),
 * a category, a default location and an estimated expiry.
 */
export interface KitchenGuess {
  entry: FoodCatalogEntry | null;
  category: FoodCategory;
  location: StorageLocation;
  unit: ItemUnit;
  estimate: ExpiryEstimate;
}

let bundledKitchen: Kitchen | null = null;

/**
 * Everything the app needs to reason about food: the catalog, the normalizer,
 * expiry math and the starter recipes. Built once and shared.
 */
export class Kitchen {
  readonly catalog: FoodCatalog;
  readonly normalizer: IngredientNormalizer;
  readonly calculator: ExpiryCalculator;
  readonly starterRecipes: RecipeCandidate[];
  readonly defaultStaples: string[];
  /** Common foods offered as one-tap chips when adding. */
  readonly quickPicks: string[];
  readonly dishIcons: DishIcons;
  /** Icons a person can choose for a food. */
  readonly iconLibrary: IconLibrary;
  /** Common foods and how long they keep, for the guide in Fridge. */
  readonly fridgeGuide: FridgeGuideSection[];

  constructor(init: {
    catalog: FoodCatalog;
    calculator: ExpiryCalculator;
    starterRecipes?: RecipeCandidate[];
    defaultStaples?: string[];
    quickPicks?: string[];
    dishIcons?: DishIcons;
    iconLibrary?: IconLibrary;
    fridgeGuide?: FridgeGuideSection[];
  }) {
    this.catalog = init.catalog;
    this.normalizer = new IngredientNormalizer(init.catalog);
    this.calculator = init.calculator;
    this.starterRecipes = init.starterRecipes ?? [];
    this.defaultStaples = init.defaultStaples ?? [];
    this.quickPicks = init.quickPicks ?? [];
    this.dishIcons = init.dishIcons ?? new DishIcons();
    this.iconLibrary = init.iconLibrary ?? new IconLibrary();
    this.fridgeGuide = init.fridgeGuide ?? [];
  }

  /**
   * The bundled kitchen, built on first use. If the bundled files were ever
   * unreadable the app keeps working with an empty catalog instead of crashing.
   */
  static get bundled(): Kitchen {
    if (bundledKitchen === null) {
      try {
        bundledKitchen = BundledData.loadKitchen();
      } catch {
        bundledKitchen = Kitchen.empty();
      }
    }
    return bundledKitchen;
  }

  /** A kitchen with no foods, recipes or icons: what `bundled` falls back to. */
  static empty(): Kitchen {
    return new Kitchen({
      catalog: new FoodCatalog({ entries: [], cleaner: new TextCleaner(new NormalizationLexicon()) }),
      calculator: new ExpiryCalculator(),
    });
  }

  // Conveniences

  guess(name: string, location: StorageLocation | null, addedOn: Date, openedOn: Date | null = null): KitchenGuess {
    const entry = this.normalizer.entryForItemName(name);
    const category = entry?.category ?? "other";
    const resolvedLocation = location ?? entry?.storage ?? "fridge";
    const estimate = this.calculator.estimate({
      entry,
      category,
      location: resolvedLocation,
      from: addedOn,
      openedOn,
      catalog: this.catalog,
    });
    return { entry, category, location: resolvedLocation, unit: entry?.unit ?? "count", estimate };
  }

  /** The emoji for a food name: the matching catalog food's, else the category's. */
  foodIcon(name: string, category: FoodCategory): string {
    const entry = this.normalizer.entryForItemName(name);
    if (entry !== null) return this.catalog.icon(entry);
    return this.catalog.iconCategory(category);
  }

  /** The emoji for a recipe title. */
  dishIcon(title: string): string {
    return this.dishIcons.icon(title);
  }

  /** Canonical keys for a list of staple names. */
  stapleKeys(names: readonly string[]): Set<string> {
    return new Set(names.map((name) => this.normalizer.keyForItemName(name)).filter((key) => key.length > 0));
  }

  /** Parses recipes once so matching stays cheap. */
  prepare(recipes: readonly RecipeCandidate[]): PreparedRecipe[] {
    return recipes.map((recipe) => ({ id: recipe.id, recipe, ingredients: this.normalizer.parseLines(recipe.ingredients) }));
  }

  /** Builds a snapshot, filling the key and meal-prep tag from the catalog. */
  inventoryItem(options: {
    id: string;
    name: string;
    category: FoodCategory;
    location: StorageLocation;
    dateAdded: Date;
    expiry: Date;
    isOpened: boolean;
    eatsAsIs?: boolean | null;
  }): InventoryItem {
    const { name, category } = options;
    const entry = this.normalizer.entryForItemName(name);
    const key = entry !== null ? this.catalog.key(entry) : this.normalizer.keyForItemName(name);
    const mealPrep =
      entry !== null ? this.catalog.mealPrep(entry) : (this.catalog.defaults(category)?.mealPrep ?? "sturdy");
    const eatsAsIs = options.eatsAsIs ?? (entry !== null ? this.catalog.eatsAsIs(entry) : this.catalog.eatsAsIsCategory(category));
    return new InventoryItem({
      id: options.id,
      name,
      key,
      category,
      location: options.location,
      dateAdded: options.dateAdded,
      expiry: options.expiry,
      isOpened: options.isOpened,
      mealPrep,
      eatsAsIs,
    });
  }
}
