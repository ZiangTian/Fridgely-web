import type { FoodCategory, ItemUnit, MealPrepSuitability, StorageLocation } from "../domain/FoodTypes";
import { characterCount, foldDiacritics, trimWhitespaceAndNewlines } from "../strings";
import type { TextCleaner } from "./TextCleaner";

/** The values every `FoodCatalogEntry` is built from. */
export interface FoodCatalogEntryInit {
  name: string;
  aliases?: string[] | null;
  category: FoodCategory;
  storage: StorageLocation;
  fridgeDays?: number | null;
  freezerDays?: number | null;
  pantryDays?: number | null;
  openedDays?: number | null;
  mealPrep?: MealPrepSuitability | null;
  prepDays?: number | null;
  freezes?: boolean | null;
  satisfies?: string[] | null;
  unit?: ItemUnit | null;
  icon?: string | null;
  eatAsIs?: boolean | null;
}

/**
 * One food in the bundled shelf-life table (`shelf_life.json`).
 * Missing values fall back to the category defaults in the same file.
 */
export class FoodCatalogEntry {
  /** Display name in sentence case, e.g. "Greek yogurt". */
  name: string;
  /** Other names and spellings that mean exactly this food. */
  aliases: string[] | null;
  category: FoodCategory;
  /** Where the food is usually kept when bought. */
  storage: StorageLocation;
  fridgeDays: number | null;
  freezerDays: number | null;
  pantryDays: number | null;
  /** Days the food keeps once opened (milk, sauces). Caps the unopened estimate. */
  openedDays: number | null;
  mealPrep: MealPrepSuitability | null;
  /** Days a cooked dish containing this food keeps in the fridge. */
  prepDays: number | null;
  /** Whether a cooked dish containing this food freezes well. */
  freezes: boolean | null;
  /** More general foods this one can stand in for ("Chicken thigh" satisfies "Chicken"). */
  satisfies: string[] | null;
  /** Default unit when added. */
  unit: ItemUnit | null;
  /** A single emoji shown next to the food. Falls back to the category's icon. */
  icon: string | null;
  /** Can be eaten or drunk as it is ("eat_as_is" in the JSON). Falls back to the category. */
  eatAsIs: boolean | null;

  constructor(init: FoodCatalogEntryInit) {
    this.name = init.name;
    this.aliases = init.aliases ?? null;
    this.category = init.category;
    this.storage = init.storage;
    this.fridgeDays = init.fridgeDays ?? null;
    this.freezerDays = init.freezerDays ?? null;
    this.pantryDays = init.pantryDays ?? null;
    this.openedDays = init.openedDays ?? null;
    this.mealPrep = init.mealPrep ?? null;
    this.prepDays = init.prepDays ?? null;
    this.freezes = init.freezes ?? null;
    this.satisfies = init.satisfies ?? null;
    this.unit = init.unit ?? null;
    this.icon = init.icon ?? null;
    this.eatAsIs = init.eatAsIs ?? null;
  }

  get id(): string {
    return this.name;
  }

  days(location: StorageLocation): number | null {
    switch (location) {
      case "fridge":
        return this.fridgeDays;
      case "freezer":
        return this.freezerDays;
      case "pantry":
        return this.pantryDays;
    }
  }
}

/** The values every `CategoryDefaults` is built from. */
export interface CategoryDefaultsInit {
  fridgeDays?: number | null;
  freezerDays?: number | null;
  pantryDays?: number | null;
  openedDays?: number | null;
  mealPrep?: MealPrepSuitability | null;
  prepDays?: number | null;
  freezes?: boolean | null;
  icon?: string | null;
  eatAsIs?: boolean | null;
}

/** Per-category fallbacks used when an entry leaves a value out, or the food isn't in the table. */
export class CategoryDefaults {
  fridgeDays: number | null;
  freezerDays: number | null;
  pantryDays: number | null;
  openedDays: number | null;
  mealPrep: MealPrepSuitability | null;
  prepDays: number | null;
  freezes: boolean | null;
  /** Emoji for foods in this category that have no icon of their own. */
  icon: string | null;
  /** Whether foods in this category can usually be eaten as they are. */
  eatAsIs: boolean | null;

  constructor(init: CategoryDefaultsInit = {}) {
    this.fridgeDays = init.fridgeDays ?? null;
    this.freezerDays = init.freezerDays ?? null;
    this.pantryDays = init.pantryDays ?? null;
    this.openedDays = init.openedDays ?? null;
    this.mealPrep = init.mealPrep ?? null;
    this.prepDays = init.prepDays ?? null;
    this.freezes = init.freezes ?? null;
    this.icon = init.icon ?? null;
    this.eatAsIs = init.eatAsIs ?? null;
  }

  days(location: StorageLocation): number | null {
    switch (location) {
      case "fridge":
        return this.fridgeDays;
      case "freezer":
        return this.freezerDays;
      case "pantry":
        return this.pantryDays;
    }
  }
}

/** The decoded shape of `shelf_life.json`. */
export interface ShelfLifeFile {
  version: number;
  categoryDefaults: Record<string, CategoryDefaults>;
  items: FoodCatalogEntry[];
}

interface SearchTerm {
  term: string;
  index: number;
  isName: boolean;
}

/**
 * Searchable food table. Names, aliases and synonyms are indexed by their cleaned
 * phrase so "2 scallions, sliced" and "Green onion" land on the same entry.
 */
export class FoodCatalog {
  readonly entries: FoodCatalogEntry[];
  readonly cleaner: TextCleaner;
  private readonly categoryDefaults: Map<FoodCategory, CategoryDefaults>;
  /** Cleaned phrase -> entry index. Includes names, aliases and synonyms. */
  private readonly phraseIndex: Map<string, number>;
  /** Canonical key (cleaned name) -> entry index. */
  private readonly keyIndex: Map<string, number>;
  /** Canonical key -> keys of the general foods it satisfies. */
  private readonly satisfiesIndex: Map<string, Set<string>>;
  private readonly maxPhraseWords: number;
  private readonly compoundModifiers: Set<string>;
  /** Lowercased display strings used for autocomplete, with their entry index. */
  private readonly searchTerms: SearchTerm[];

  /** Shown when neither the food nor its category has an icon. */
  static readonly fallbackIcon = "🍽️";

  constructor(init: {
    entries: FoodCatalogEntry[];
    categoryDefaults?: Partial<Record<FoodCategory, CategoryDefaults>>;
    synonyms?: Record<string, string>;
    cleaner: TextCleaner;
  }) {
    const { entries, cleaner } = init;
    this.entries = entries;
    this.cleaner = cleaner;
    this.categoryDefaults = new Map(
      Object.entries(init.categoryDefaults ?? {}).filter(
        (pair): pair is [FoodCategory, CategoryDefaults] => pair[1] !== undefined,
      ),
    );

    const phraseIndex = new Map<string, number>();
    const keyIndex = new Map<string, number>();
    const terms: SearchTerm[] = [];
    let maxWords = 1;

    const register = (phrase: string, index: number, overwrite: boolean) => {
      const cleaned = cleaner.cleanPhrase(phrase);
      if (cleaned.length === 0) return;
      if (overwrite || !phraseIndex.has(cleaned)) {
        phraseIndex.set(cleaned, index);
      }
      maxWords = Math.max(maxWords, cleaned.split(" ").filter((word) => word.length > 0).length);
    };

    entries.forEach((entry, index) => {
      const key = cleaner.cleanPhrase(entry.name);
      if (!keyIndex.has(key)) keyIndex.set(key, index);
      register(entry.name, index, true);
      terms.push({ term: entry.name.toLowerCase(), index, isName: true });
    });
    entries.forEach((entry, index) => {
      for (const alias of entry.aliases ?? []) {
        register(alias, index, false);
        terms.push({ term: alias.toLowerCase(), index, isName: false });
      }
    });
    for (const [variant, canonical] of Object.entries(init.synonyms ?? {})) {
      const index = keyIndex.get(cleaner.cleanPhrase(canonical));
      if (index !== undefined) {
        register(variant, index, false);
        terms.push({ term: variant.toLowerCase(), index, isName: false });
      }
    }

    const satisfies = new Map<string, Set<string>>();
    for (const entry of entries) {
      const key = cleaner.cleanPhrase(entry.name);
      const general = (entry.satisfies ?? []).map((name) => cleaner.cleanPhrase(name)).filter((name) => name.length > 0);
      if (general.length > 0) {
        const existing = satisfies.get(key) ?? new Set<string>();
        for (const name of general) existing.add(name);
        satisfies.set(key, existing);
      }
    }

    this.phraseIndex = phraseIndex;
    this.keyIndex = keyIndex;
    this.satisfiesIndex = satisfies;
    this.maxPhraseWords = maxWords;
    this.compoundModifiers = new Set(
      (cleaner.lexicon.compoundModifiers ?? []).map((word) => cleaner.singularize(word.toLowerCase())),
    );
    this.searchTerms = terms;
  }

  // Lookup

  defaults(category: FoodCategory): CategoryDefaults | null {
    return this.categoryDefaults.get(category) ?? null;
  }

  /** The emoji for a category. */
  iconCategory(category: FoodCategory): string {
    return this.categoryDefaults.get(category)?.icon ?? FoodCatalog.fallbackIcon;
  }

  /** The emoji for a food: its own, else its category's. */
  icon(entry: FoodCatalogEntry): string {
    return entry.icon ?? this.iconCategory(entry.category);
  }

  /** Whether a category's foods can usually be eaten as they are. */
  eatsAsIsCategory(category: FoodCategory): boolean {
    return this.categoryDefaults.get(category)?.eatAsIs ?? false;
  }

  /** Whether a food can be eaten as it is, no cooking needed. */
  eatsAsIs(entry: FoodCatalogEntry): boolean {
    return entry.eatAsIs ?? this.eatsAsIsCategory(entry.category);
  }

  /** Typical days in a place: the food's own figure, else its category's. */
  days(entry: FoodCatalogEntry, location: StorageLocation): number | null {
    return entry.days(location) ?? this.defaults(entry.category)?.days(location) ?? null;
  }

  /** The canonical key for an entry. */
  key(entry: FoodCatalogEntry): string {
    return this.cleaner.cleanPhrase(entry.name);
  }

  entryForKey(key: string): FoodCatalogEntry | null {
    const index = this.keyIndex.get(key);
    return index === undefined ? null : this.entries[index];
  }

  /**
   * Finds the entry whose name, alias or synonym appears in `words`.
   * Longer phrases win ("bell pepper" over "pepper"); on a tie the rightmost
   * phrase wins, because English puts the main noun last ("egg noodles").
   * A compound modifier before the match ("oat milk") means a different product,
   * so there is no match rather than a wrong one.
   */
  bestEntryInCleanWords(words: readonly string[]): FoodCatalogEntry | null {
    if (words.length === 0) return null;
    const longest = Math.min(words.length, this.maxPhraseWords);
    for (let length = longest; length >= 1; length -= 1) {
      for (let start = words.length - length; start >= 0; start -= 1) {
        const phrase = words.slice(start, start + length).join(" ");
        const index = this.phraseIndex.get(phrase);
        if (index !== undefined) {
          // Dishes keep their leftover status whatever goes in them ("chickpea curry").
          if (
            this.entries[index].category !== "leftovers" &&
            words.slice(0, start).some((word) => this.compoundModifiers.has(word))
          ) {
            return null;
          }
          return this.entries[index];
        }
      }
    }
    return null;
  }

  bestEntry(text: string): FoodCatalogEntry | null {
    return this.bestEntryInCleanWords(this.cleaner.cleanWords(text));
  }

  /** Keys of the general foods that `key` can stand in for. */
  generalKeys(key: string): ReadonlySet<string> {
    return this.satisfiesIndex.get(key) ?? emptyKeys;
  }

  /**
   * True when an item with `itemKey` covers an ingredient with `ingredientKey`.
   * Works in both directions: chicken thighs cover "chicken", and plain
   * "chicken" in the fridge covers a recipe asking for chicken thighs.
   */
  covers(itemKey: string, ingredientKey: string): boolean {
    if (itemKey === ingredientKey) return true;
    if (this.generalKeys(itemKey).has(ingredientKey)) return true;
    if (this.generalKeys(ingredientKey).has(itemKey)) return true;
    return false;
  }

  // Autocomplete

  /**
   * Entries for an autocomplete list, best first. Names beat aliases, prefixes
   * beat word-prefixes, and each entry appears once.
   */
  suggestions(query: string, limit = 6): FoodCatalogEntry[] {
    const needle = trimWhitespaceAndNewlines(foldDiacritics(query).toLowerCase());
    if (needle.length === 0) return [];

    const scored: { score: number; index: number }[] = [];
    for (const { term, index, isName } of this.searchTerms) {
      const folded = foldDiacritics(term);
      let score: number | null = null;
      if (folded === needle) {
        score = isName ? 0 : 1;
      } else if (folded.startsWith(needle)) {
        score = isName ? 2 : 3;
      } else if (folded.split(" ").some((word) => word.length > 0 && word.startsWith(needle))) {
        score = isName ? 4 : 5;
      }
      if (score === null) continue;
      scored.push({ score, index });
    }
    scored.sort((lhs, rhs) => {
      if (lhs.score !== rhs.score) return lhs.score - rhs.score;
      const lhsName = this.entries[lhs.index].name;
      const rhsName = this.entries[rhs.index].name;
      const lhsCount = characterCount(lhsName);
      const rhsCount = characterCount(rhsName);
      if (lhsCount !== rhsCount) return lhsCount - rhsCount;
      return lhsName < rhsName ? -1 : lhsName > rhsName ? 1 : 0;
    });
    const seen = new Set<number>();
    const result: FoodCatalogEntry[] = [];
    for (const item of scored) {
      if (seen.has(item.index)) continue;
      seen.add(item.index);
      result.push(this.entries[item.index]);
      if (result.length === limit) break;
    }
    return result;
  }

  // Derived properties

  mealPrep(entry: FoodCatalogEntry): MealPrepSuitability {
    return entry.mealPrep ?? this.defaults(entry.category)?.mealPrep ?? "sturdy";
  }

  prepDays(entry: FoodCatalogEntry): number {
    return entry.prepDays ?? this.defaults(entry.category)?.prepDays ?? 3;
  }

  freezes(entry: FoodCatalogEntry): boolean {
    return entry.freezes ?? this.defaults(entry.category)?.freezes ?? true;
  }
}

const emptyKeys: ReadonlySet<string> = new Set();
