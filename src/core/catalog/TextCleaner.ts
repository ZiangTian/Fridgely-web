import {
  characterCount,
  characters,
  foldDiacritics,
  foldWidth,
  isLetter,
  isNumber,
  isUppercase,
} from "../strings";

/**
 * Word lists that drive ingredient normalization. Loaded from `lexicon.json`
 * so the rules can be edited without touching code.
 */
export class NormalizationLexicon {
  /** Measurement words dropped when they follow a quantity ("2 cups", "200 g"). */
  units: string[];
  /** Preparation and size words that never identify a food ("chopped", "large"). */
  prepWords: string[];
  /** Filler words dropped anywhere ("of", "the"). */
  stopWords: string[];
  /** Words that act as a quantity at the start of a line ("a", "two", "dozen"). */
  quantityWords: string[];
  /** Phrases that mark an ingredient as optional. */
  optionalMarkers: string[];
  /** Words that must not be singularized ("hummus", "molasses"). */
  invariantWords: string[];
  /** Plural to singular forms the rules get wrong ("leaves" -> "leaf"). */
  irregularPlurals: Record<string, string>;
  /**
   * Words that, placed before a food, name a different product ("oat milk" is not milk).
   * Used only when the catalog has no entry for the whole phrase.
   */
  compoundModifiers: string[] | null;
  /**
   * Plurals that mean something else when they stand alone: in the UK "peppers"
   * are bell peppers, while "pepper" on its own is black pepper.
   */
  barePluralSynonyms: Record<string, string> | null;

  constructor(init: Partial<NormalizationLexicon> = {}) {
    this.units = init.units ?? [];
    this.prepWords = init.prepWords ?? [];
    this.stopWords = init.stopWords ?? [];
    this.quantityWords = init.quantityWords ?? [];
    this.optionalMarkers = init.optionalMarkers ?? [];
    this.invariantWords = init.invariantWords ?? [];
    this.irregularPlurals = init.irregularPlurals ?? {};
    this.compoundModifiers = init.compoundModifiers ?? null;
    this.barePluralSynonyms = init.barePluralSynonyms ?? null;
  }
}

function lowercasedSet(words: readonly string[]): Set<string> {
  return new Set(words.map((word) => word.toLowerCase()));
}

/**
 * Turns free text into comparable word lists. Every comparison in the app
 * (catalog names, recipe lines, fridge items) goes through the same cleaner,
 * so the rules only need to be consistent, not linguistically perfect.
 */
export class TextCleaner {
  readonly lexicon: NormalizationLexicon;
  private readonly units: Set<string>;
  private readonly prepWords: Set<string>;
  private readonly stopWords: Set<string>;
  private readonly quantityWords: Set<string>;
  private readonly invariantWords: Set<string>;
  private readonly irregularPlurals: Map<string, string>;
  private readonly irregularSingulars: Map<string, string>;
  private readonly barePlurals: Map<string, string[]>;

  constructor(lexicon: NormalizationLexicon) {
    this.lexicon = lexicon;
    this.units = lowercasedSet(lexicon.units);
    this.prepWords = lowercasedSet(lexicon.prepWords);
    this.stopWords = lowercasedSet(lexicon.stopWords);
    this.quantityWords = lowercasedSet(lexicon.quantityWords);
    this.invariantWords = lowercasedSet(lexicon.invariantWords);
    this.irregularPlurals = new Map();
    this.irregularSingulars = new Map();
    for (const [plural, singular] of Object.entries(lexicon.irregularPlurals)) {
      this.irregularPlurals.set(plural.toLowerCase(), singular.toLowerCase());
      // When several plurals share a singular ("chilies", "chillies"), the first listed is used.
      if (!this.irregularSingulars.has(singular.toLowerCase())) {
        this.irregularSingulars.set(singular.toLowerCase(), plural.toLowerCase());
      }
    }
    this.barePlurals = new Map();
    for (const [plural, phrase] of Object.entries(lexicon.barePluralSynonyms ?? {})) {
      this.barePlurals.set(
        plural.toLowerCase(),
        phrase
          .toLowerCase()
          .split(" ")
          .filter((word) => word.length > 0),
      );
    }
  }

  // Tokenizing

  /**
   * Lowercases, folds accents and splits on anything that isn't a letter or digit.
   * Glued quantities such as "200g" become two tokens: "200" and "g".
   */
  tokens(text: string): string[] {
    const folded = foldDiacritics(foldWidth(text)).toLowerCase();
    const result: string[] = [];
    let current = "";
    let currentIsNumber = false;

    const flush = () => {
      if (current.length > 0) result.push(current);
      current = "";
    };

    for (const character of characters(folded)) {
      if (character === "'" || character === "’") {
        // Drop apostrophes inside words ("confectioners' sugar").
        continue;
      }
      if (isNumber(character)) {
        if (!currentIsNumber) flush();
        currentIsNumber = true;
        current += character;
      } else if (isLetter(character)) {
        if (currentIsNumber) flush();
        currentIsNumber = false;
        current += character;
      } else {
        flush();
        currentIsNumber = false;
      }
    }
    flush();
    return result;
  }

  isNumeric(token: string): boolean {
    return token.length > 0 && characters(token).every(isNumber);
  }

  isUnit(token: string): boolean {
    return this.units.has(token);
  }

  // Cleaning

  /**
   * Words that identify a food: quantities, units, prep words and filler removed,
   * each word singularized. Falls back to all words when cleaning removes everything.
   */
  cleanWords(text: string): string[] {
    const raw = this.tokens(text);
    const kept: string[] = [];
    const keptOriginals: string[] = [];
    let leading = true;
    let afterQuantity = false;

    for (const token of raw) {
      if (this.isNumeric(token)) {
        afterQuantity = true;
        continue;
      }
      if (leading && this.quantityWords.has(token)) {
        afterQuantity = true;
        continue;
      }
      if ((afterQuantity || leading) && this.units.has(token)) {
        continue;
      }
      if (this.prepWords.has(token) || this.stopWords.has(token)) {
        continue;
      }
      kept.push(this.singularize(token));
      keptOriginals.push(token);
      leading = false;
      afterQuantity = false;
    }

    if (kept.length === 1) {
      const mapped = this.barePlurals.get(keptOriginals[0]);
      if (mapped !== undefined) return [...mapped];
    }

    if (kept.length === 0) {
      // Names made only of "filler" words ("half and half") keep every word.
      return raw.filter((token) => !this.isNumeric(token)).map((token) => this.singularize(token));
    }
    return kept;
  }

  /** The cleaned words joined with single spaces. */
  cleanPhrase(text: string): string {
    return this.cleanWords(text).join(" ");
  }

  // Number

  singularize(word: string): string {
    if (this.invariantWords.has(word)) return word;
    const irregular = this.irregularPlurals.get(word);
    if (irregular !== undefined) return irregular;
    const count = characterCount(word);
    if (count <= 3) return word;
    if (word.endsWith("ies") && count > 4) {
      return word.slice(0, -3) + "y";
    }
    if (word.endsWith("oes")) {
      return word.slice(0, -2);
    }
    for (const suffix of ["ches", "shes", "xes", "sses", "zes"]) {
      if (word.endsWith(suffix)) return word.slice(0, -2);
    }
    if (word.endsWith("ss") || word.endsWith("us") || word.endsWith("is")) {
      return word;
    }
    if (word.endsWith("s")) {
      return word.slice(0, -1);
    }
    return word;
  }

  /** English plural for a single word. Used when scaling quantities up ("1 cup" -> "2 cups"). */
  pluralize(word: string): string {
    const lower = word.toLowerCase();
    if (this.invariantWords.has(lower)) return word;
    const plural = this.irregularSingulars.get(lower);
    if (plural !== undefined) return matchCase(plural, word);
    if (lower.endsWith("s") || lower.endsWith("x") || lower.endsWith("ch") || lower.endsWith("sh") || lower.endsWith("z")) {
      return word + "es";
    }
    if (lower.endsWith("y")) {
      const lowerCharacters = characters(lower);
      const beforeY = lowerCharacters[lowerCharacters.length - 2];
      if (beforeY !== undefined && !"aeiou".includes(beforeY)) {
        return characters(word).slice(0, -1).join("") + "ies";
      }
    }
    if (lower === "tomato" || lower === "potato" || lower === "mango") {
      return word + "es";
    }
    return word + "s";
  }
}

function matchCase(word: string, original: string): string {
  const first = characters(original)[0];
  if (first === undefined || !isUppercase(first)) return word;
  const wordCharacters = characters(word);
  if (wordCharacters.length === 0) return word;
  return wordCharacters[0].toUpperCase() + wordCharacters.slice(1).join("");
}
