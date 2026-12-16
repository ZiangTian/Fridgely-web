import { characters, isLetter } from "../strings";

/** Broad food groups. Stored as raw strings so persisted data stays stable. */
export type FoodCategory =
  | "produce"
  | "dairy"
  | "meat"
  | "fish"
  | "leftovers"
  | "bakery"
  | "pantry"
  | "frozen"
  | "condiments"
  | "drinks"
  | "other";

export const FoodCategoryCases: readonly FoodCategory[] = [
  "produce",
  "dairy",
  "meat",
  "fish",
  "leftovers",
  "bakery",
  "pantry",
  "frozen",
  "condiments",
  "drinks",
  "other",
];

export const FoodCategory = {
  fromRawValue(rawValue: string): FoodCategory | null {
    return (FoodCategoryCases as readonly string[]).includes(rawValue) ? (rawValue as FoodCategory) : null;
  },

  /**
   * Lower values are handled first when two items are equally urgent.
   * Fish, meat and leftovers spoil in ways that matter most.
   */
  riskRank(category: FoodCategory): number {
    switch (category) {
      case "fish":
      case "meat":
      case "leftovers":
        return 0;
      case "dairy":
        return 1;
      case "produce":
      case "bakery":
      case "other":
        return 2;
      case "condiments":
      case "frozen":
      case "pantry":
      case "drinks":
        return 3;
    }
  },

  /** Categories where copy and estimates must stay conservative. */
  isRisky(category: FoodCategory): boolean {
    switch (category) {
      case "meat":
      case "fish":
      case "leftovers":
      case "dairy":
        return true;
      default:
        return false;
    }
  },
} as const;

/** Where an item is kept. Affects shelf life. */
export type StorageLocation = "fridge" | "freezer" | "pantry";

export const StorageLocationCases: readonly StorageLocation[] = ["fridge", "freezer", "pantry"];

export const StorageLocation = {
  fromRawValue(rawValue: string): StorageLocation | null {
    return (StorageLocationCases as readonly string[]).includes(rawValue) ? (rawValue as StorageLocation) : null;
  },
} as const;

/** Units offered for quantities. `count` is the default and is hidden when the quantity is 1. */
export type ItemUnit = "count" | "g" | "kg" | "ml" | "l" | "oz" | "lb" | "pack";

export const ItemUnitCases: readonly ItemUnit[] = ["count", "g", "kg", "ml", "l", "oz", "lb", "pack"];

export const ItemUnit = {
  fromRawValue(rawValue: string): ItemUnit | null {
    return (ItemUnitCases as readonly string[]).includes(rawValue) ? (rawValue as ItemUnit) : null;
  },

  /**
   * The unit Fridgely tracks for a written unit word; no word means a count.
   * Null for kitchen measures like cups or cloves, which aren't how food is bought.
   */
  fromUnitWord(unitWord: string | null | undefined): ItemUnit | null {
    if (unitWord === null || unitWord === undefined) return "count";
    switch (unitWord.toLowerCase()) {
      case "g":
      case "gram":
      case "grams":
      case "gramme":
      case "grammes":
        return "g";
      case "kg":
      case "kilogram":
      case "kilograms":
        return "kg";
      case "ml":
      case "milliliter":
      case "milliliters":
      case "millilitre":
      case "millilitres":
        return "ml";
      case "l":
      case "liter":
      case "liters":
      case "litre":
      case "litres":
        return "l";
      case "oz":
      case "ounce":
      case "ounces":
        return "oz";
      case "lb":
      case "lbs":
      case "pound":
      case "pounds":
        return "lb";
      case "pack":
      case "packs":
      case "package":
      case "packages":
      case "packet":
      case "packets":
      case "pkg":
        return "pack";
      default:
        return null;
    }
  },
} as const;

/** Whether an ingredient holds up in batch-cooked meals. */
export type MealPrepSuitability = "sturdy" | "delicate";

export const MealPrepSuitabilityCases: readonly MealPrepSuitability[] = ["sturdy", "delicate"];

export const MealPrepSuitability = {
  fromRawValue(rawValue: string): MealPrepSuitability | null {
    return (MealPrepSuitabilityCases as readonly string[]).includes(rawValue)
      ? (rawValue as MealPrepSuitability)
      : null;
  },
} as const;

/** Where a recipe comes from, culinarily. Used to browse the recipe collection. */
export type Cuisine =
  | "chinese"
  | "japanese"
  | "korean"
  | "southeast_asian"
  | "indian"
  | "middle_eastern"
  | "mediterranean"
  | "italian"
  | "french"
  | "mexican"
  | "american"
  | "british"
  | "other";

export const CuisineCases: readonly Cuisine[] = [
  "chinese",
  "japanese",
  "korean",
  "southeast_asian",
  "indian",
  "middle_eastern",
  "mediterranean",
  "italian",
  "french",
  "mexican",
  "american",
  "british",
  "other",
];

const cuisineEnglishNames: Record<Cuisine, string> = {
  chinese: "Chinese",
  japanese: "Japanese",
  korean: "Korean",
  southeast_asian: "Southeast Asian",
  indian: "Indian",
  middle_eastern: "Middle Eastern",
  mediterranean: "Mediterranean",
  italian: "Italian",
  french: "French",
  mexican: "Mexican",
  american: "American",
  british: "British",
  other: "Other",
};

const cuisineKeywords: readonly (readonly [Cuisine, readonly string[]])[] = [
  ["southeast_asian", ["southeast asian", "south east asian", "thai", "vietnamese", "malaysian", "indonesian", "filipino", "singaporean", "burmese", "cambodian", "laotian"]],
  ["middle_eastern", ["middle eastern", "lebanese", "turkish", "persian", "iranian", "israeli", "syrian", "moroccan", "egyptian", "arabic", "levantine"]],
  ["chinese", ["chinese", "cantonese", "sichuan", "szechuan", "hunan", "taiwanese", "dim sum"]],
  ["japanese", ["japanese"]],
  ["korean", ["korean"]],
  ["indian", ["indian", "pakistani", "bangladeshi", "sri lankan", "nepali", "south asian"]],
  ["mediterranean", ["mediterranean", "greek", "spanish", "portuguese", "cypriot"]],
  ["italian", ["italian"]],
  ["french", ["french"]],
  ["mexican", ["mexican", "tex mex"]],
  ["american", ["american", "southern", "cajun", "creole", "canadian", "usa"]],
  ["british", ["british", "english", "scottish", "irish", "welsh"]],
];

export const Cuisine = {
  fromRawValue(rawValue: string): Cuisine | null {
    return (CuisineCases as readonly string[]).includes(rawValue) ? (rawValue as Cuisine) : null;
  },

  /** The English name, as written in the import prompt. */
  englishName(cuisine: Cuisine): string {
    return cuisineEnglishNames[cuisine];
  },

  /**
   * Reads a cuisine from free text, allowing for common names ("Thai" is Southeast Asian).
   * Anything unrecognised is `other`.
   */
  fromText(text: string): Cuisine {
    const spaced = characters(text.toLowerCase())
      .map((character) => (isLetter(character) ? character : " "))
      .join("");
    const words = " " + spaced.split(" ").filter((word) => word.length > 0).join(" ") + " ";
    const exact = CuisineCases.find((cuisine) => ` ${cuisineEnglishNames[cuisine].toLowerCase()} ` === words);
    if (exact !== undefined) return exact;
    for (const [cuisine, names] of cuisineKeywords) {
      if (names.some((name) => words.includes(` ${name} `))) return cuisine;
    }
    return "other";
  },
} as const;

/** The meal-size chips on Today: every recipe, proper meals only, or small ones. */
export type MealSize =
  /** Every recipe. */
  | "any"
  /** Proper meals only. */
  | "full"
  /** Snacks, drinks and light bites, plus food you can just eat as it is. */
  | "small";

export const MealSizeCases: readonly MealSize[] = ["any", "full", "small"];
