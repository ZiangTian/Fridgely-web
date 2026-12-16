import { characters, isLetter } from "../strings";
import { FoodCatalog } from "./FoodCatalog";

/** One keyword rule: any of `keywords` in a recipe title picks `icon`. */
export interface DishIconsRule {
  icon: string;
  keywords: string[];
}

/**
 * Picks an emoji for a recipe from words in its title ("Fish tacos" -> 🌮).
 * Rules live in `dish_icons.json` and are checked in order, so dish types
 * ("pasta", "soup") come before main ingredients ("chicken").
 */
export class DishIcons {
  fallback: string;
  rules: DishIconsRule[];

  constructor(fallback: string = FoodCatalog.fallbackIcon, rules: DishIconsRule[] = []) {
    this.fallback = fallback;
    this.rules = rules;
  }

  /**
   * The first rule with a keyword in the title wins. Keywords match whole words,
   * and a plural "s" or "es" on the title's word still counts ("tacos").
   */
  icon(title: string): string {
    const words = DishIcons.words(title);
    if (words.length === 0) return this.fallback;
    for (const rule of this.rules) {
      for (const keyword of rule.keywords) {
        if (DishIcons.contains(words, DishIcons.words(keyword))) return rule.icon;
      }
    }
    return this.fallback;
  }

  static words(text: string): string[] {
    const words: string[] = [];
    let current = "";
    for (const character of characters(text.toLowerCase())) {
      if (isLetter(character)) {
        current += character;
      } else if (current.length > 0) {
        words.push(current);
        current = "";
      }
    }
    if (current.length > 0) words.push(current);
    return words;
  }

  private static contains(words: readonly string[], phrase: readonly string[]): boolean {
    if (phrase.length === 0 || phrase.length > words.length) return false;
    for (let start = 0; start <= words.length - phrase.length; start += 1) {
      const matches = phrase.every((wanted, offset) => {
        const word = words[start + offset];
        return word === wanted || word === wanted + "s" || word === wanted + "es";
      });
      if (matches) return true;
    }
    return false;
  }
}

/** A titled group of icons, by a stable id the app turns into a title ("fruit", "dairy"). */
export interface IconLibrarySection {
  id: string;
  icons: string[];
}

/** Every icon a person can pick for a food, in sections (`icon_library.json`). */
export class IconLibrary {
  sections: IconLibrarySection[];

  constructor(sections: IconLibrarySection[] = []) {
    this.sections = sections;
  }

  get allIcons(): string[] {
    return this.sections.flatMap((section) => section.icons);
  }
}
