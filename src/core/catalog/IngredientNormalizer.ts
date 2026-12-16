import { characters, isLetter, trimWhitespaceAndNewlines } from "../strings";
import type { FoodCatalog, FoodCatalogEntry } from "./FoodCatalog";
import type { TextCleaner } from "./TextCleaner";

/** One ingredient pulled out of a recipe line. */
export class ParsedIngredient {
  /** The full original line, shown in the recipe checklist. */
  line: string;
  /** A short display name: the catalog name when known, otherwise the cleaned phrase. */
  name: string;
  /** Canonical matching key. */
  key: string;
  /** Keys of acceptable alternatives ("butter or oil"). */
  alternativeKeys: string[];
  /** "to taste", "for garnish", "(optional)". */
  isOptional: boolean;
  /** Whether the key came from the catalog. */
  isKnown: boolean;

  constructor(init: {
    line: string;
    name: string;
    key: string;
    alternativeKeys: string[];
    isOptional: boolean;
    isKnown: boolean;
  }) {
    this.line = init.line;
    this.name = init.name;
    this.key = init.key;
    this.alternativeKeys = init.alternativeKeys;
    this.isOptional = init.isOptional;
    this.isKnown = init.isKnown;
  }

  get allKeys(): string[] {
    return [this.key, ...this.alternativeKeys];
  }
}

interface Description {
  name: string;
  key: string;
  isKnown: boolean;
}

/**
 * Deterministic ingredient normalization: lowercase, drop quantities, units and
 * prep words, singularize, then map to a catalog entry via names, aliases and synonyms.
 */
export class IngredientNormalizer {
  readonly catalog: FoodCatalog;

  constructor(catalog: FoodCatalog) {
    this.catalog = catalog;
  }

  private get cleaner(): TextCleaner {
    return this.catalog.cleaner;
  }

  /** Canonical key for a fridge item or shopping list name. */
  keyForItemName(name: string): string {
    const words = this.cleaner.cleanWords(name);
    const entry = this.catalog.bestEntryInCleanWords(words);
    if (entry !== null) return this.catalog.key(entry);
    return words.join(" ");
  }

  /** The catalog entry for a fridge item or shopping list name, if any. */
  entryForItemName(name: string): FoodCatalogEntry | null {
    return this.catalog.bestEntryInCleanWords(this.cleaner.cleanWords(name));
  }

  /**
   * Parses one recipe line into zero or more ingredients.
   * Headers ("For the sauce:") and empty lines produce nothing.
   */
  parseLine(rawLine: string): ParsedIngredient[] {
    const line = trimWhitespaceAndNewlines(rawLine);
    if (line.length === 0) return [];
    const lower = line.toLowerCase();
    if (lower.endsWith(":") || lower.startsWith("for the ")) return [];

    const isOptional = this.cleaner.lexicon.optionalMarkers.some((marker) => lower.includes(marker.toLowerCase()));
    const head = IngredientNormalizer.headSegment(IngredientNormalizer.removingBracketed(line)).toLowerCase();

    const alternatives = IngredientNormalizer.split(head, [" and/or ", " or "]);
    const primaryText = alternatives[0];
    if (primaryText === undefined) return [];
    const alternativeKeys = alternatives
      .slice(1)
      .map((text) => this.describe(text).key)
      .filter((key) => key.length > 0);

    // "salt and pepper" becomes two ingredients, but only when every part is a known food,
    // so "half and half" or "macaroni and cheese" style names stay whole.
    const parts = IngredientNormalizer.split(primaryText, [" and ", " & "]);
    if (parts.length > 1) {
      const described = parts.map((part) => this.describe(part));
      if (described.every((part) => part.isKnown)) {
        return described.map(
          (part) =>
            new ParsedIngredient({
              line,
              name: part.name,
              key: part.key,
              alternativeKeys: [],
              isOptional,
              isKnown: true,
            }),
        );
      }
    }

    const primary = this.describe(primaryText);
    if (primary.key.length === 0) return [];
    return [
      new ParsedIngredient({
        line,
        name: primary.name,
        key: primary.key,
        alternativeKeys,
        isOptional,
        isKnown: primary.isKnown,
      }),
    ];
  }

  /** Parses every line of a recipe. */
  parseLines(lines: readonly string[]): ParsedIngredient[] {
    return lines.flatMap((line) => this.parseLine(line));
  }

  // Helpers

  private describe(text: string): Description {
    const words = this.cleaner.cleanWords(text);
    const entry = this.catalog.bestEntryInCleanWords(words);
    if (entry !== null) {
      return { name: entry.name, key: this.catalog.key(entry), isKnown: true };
    }
    const phrase = words.join(" ");
    return { name: phrase, key: phrase, isKnown: false };
  }

  /** Removes "(14 oz)" and "[optional]" style asides. */
  static removingBracketed(text: string): string {
    let result = "";
    let depth = 0;
    for (const character of characters(text)) {
      switch (character) {
        case "(":
        case "[":
          depth += 1;
          break;
        case ")":
        case "]":
          depth = Math.max(0, depth - 1);
          break;
        default:
          if (depth === 0) result += character;
      }
    }
    return result;
  }

  /**
   * The part of a line before notes such as ", finely chopped" or " - divided".
   * Separators only count when a word comes before them, so "1 - 2 cups" stays intact.
   */
  static headSegment(text: string): string {
    let end = text.length;
    for (const separator of [",", ";", " – ", " — ", " - "]) {
      let searchStart = 0;
      for (;;) {
        const found = text.indexOf(separator, searchStart);
        if (found < 0) break;
        if (found < end && characters(text.slice(0, found)).some(isLetter)) {
          end = found;
          break;
        }
        searchStart = found + separator.length;
      }
    }
    return trimWhitespaceAndNewlines(text.slice(0, end));
  }

  static split(text: string, separators: readonly string[]): string[] {
    let parts = [text];
    for (const separator of separators) {
      parts = parts.flatMap((part) => part.split(separator));
    }
    return parts.map((part) => trimWhitespaceAndNewlines(part)).filter((part) => part.length > 0);
  }
}
