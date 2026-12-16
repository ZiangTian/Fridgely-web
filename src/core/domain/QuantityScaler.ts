import type { TextCleaner } from "../catalog/TextCleaner";
import { characterCount, characters, isLetter, isWhitespace, parseDecimal, roundHalfAwayFromZero, trimCharacters, trimWhitespace } from "../strings";
import { LeadingAmount } from "./ShoppingRequest";

/** A recipe line after scaling. */
export interface ScaledLine {
  text: string;
  /** False when the line had no quantity we could read; it is shown unchanged. */
  wasScaled: boolean;
}

/** A quantity read from the start of a line. */
export interface Quantity {
  low: number;
  high: number | null;
  /** Index (in characters) just past the quantity. */
  end: number;
}

/** Units written as abbreviations or symbols; these never change form. */
const invariantUnits = new Set([
  "g", "kg", "mg", "ml", "l", "dl", "cl", "oz", "lb", "tsp", "tbsp", "tbs", "tbl", "t", "c",
  "fl", "qt", "pt", "pkg", "cm", "in",
]);
/** Short plural units the general singularizer leaves alone. */
const singularUnits = new Map([["lbs", "lb"], ["pkgs", "pkg"], ["qts", "qt"], ["pts", "pt"]]);
const metricUnits = new Set([
  "g", "gram", "grams", "gramme", "grammes", "ml", "milliliter", "milliliters", "millilitre", "millilitres", "mg",
]);
const unicodeFractions = new Map<string, number>([
  ["½", 1 / 2], ["⅓", 1 / 3], ["⅔", 2 / 3], ["¼", 1 / 4], ["¾", 3 / 4],
  ["⅕", 1 / 5], ["⅖", 2 / 5], ["⅗", 3 / 5], ["⅘", 4 / 5], ["⅙", 1 / 6], ["⅚", 5 / 6],
  ["⅛", 1 / 8], ["⅜", 3 / 8], ["⅝", 5 / 8], ["⅞", 7 / 8],
]);
const fractionOptions: readonly (readonly [number, string])[] = [
  [0, ""], [1 / 8, "⅛"], [1 / 4, "¼"], [1 / 3, "⅓"], [1 / 2, "½"], [2 / 3, "⅔"], [3 / 4, "¾"], [1, ""],
];

/**
 * Scales the leading quantity of a recipe line ("1 1/2 cups milk" × 2 = "3 cups milk").
 * Anything it can't parse is returned unchanged, so it never fails.
 */
export class QuantityScaler {
  cleaner: TextCleaner;

  constructor(cleaner: TextCleaner) {
    this.cleaner = cleaner;
  }

  scale(line: string, factor: number): ScaledLine {
    if (!Number.isFinite(factor) || factor <= 0) return { text: line, wasScaled: false };
    const chars = characters(line);
    let start = 0;
    while (start < chars.length && isWhitespace(chars[start])) start += 1;
    const quantity = QuantityScaler.parseQuantity(chars, start);
    if (quantity === null) return { text: line, wasScaled: false };
    if (Math.abs(factor - 1) < 0.0001) return { text: line, wasScaled: false };

    const leading = chars.slice(0, start).join("");
    let rest = chars.slice(quantity.end).join("");
    const unitWord = QuantityScaler.firstWord(rest, true);
    let unit: string | null = null;
    if (unitWord !== null) {
      const lower = trimCharacters(unitWord.toLowerCase(), ".");
      if (this.cleaner.isUnit(lower)) unit = lower;
    }
    const isMetric = unit !== null && metricUnits.has(unit);

    const low = quantity.low * factor;
    const high = quantity.high === null ? null : quantity.high * factor;
    let formatted = this.format(low, isMetric);
    if (high !== null) {
      formatted += "–" + this.format(high, isMetric);
    }

    // Keep the grammar right when crossing 1 ("2 eggs" -> "1 egg", "1 cup" -> "2 cups").
    const originalAmount = quantity.high ?? quantity.low;
    const scaledAmount = high ?? low;
    const roundedScaled = this.roundedForGrammar(scaledAmount, isMetric);
    if (originalAmount > 1 && roundedScaled <= 1) {
      rest = this.adjustWord(rest, unit, (word) => singularUnits.get(word.toLowerCase()) ?? this.cleaner.singularize(word.toLowerCase()));
    } else if (originalAmount <= 1 && roundedScaled > 1) {
      rest = this.adjustWord(rest, unit, (word) => this.cleaner.pluralize(word));
    }

    return { text: leading + formatted + rest, wasScaled: true };
  }

  // Formatting

  /**
   * Formats amounts the way recipes write them: fractions for cups and counts,
   * whole numbers for grams and millilitres.
   */
  format(value: number, metric: boolean): string {
    if (metric) {
      if (value >= 100) return String(Math.trunc(roundHalfAwayFromZero(value / 5) * 5));
      if (value >= 10) return String(Math.trunc(roundHalfAwayFromZero(value)));
      const rounded = roundHalfAwayFromZero(value * 10) / 10;
      return rounded === roundHalfAwayFromZero(rounded) ? String(Math.trunc(rounded)) : rounded.toFixed(1);
    }
    if (value >= 10) return String(Math.trunc(roundHalfAwayFromZero(value)));

    let whole = Math.trunc(value);
    const fraction = value - whole;
    let best = fractionOptions[0];
    for (const option of fractionOptions) {
      if (Math.abs(option[0] - fraction) < Math.abs(best[0] - fraction)) best = option;
    }
    if (best[0] === 1) {
      whole += 1;
      best = fractionOptions[0];
    }
    if (whole === 0 && best[1].length === 0) return "⅛";
    if (whole === 0) return best[1];
    return String(whole) + best[1];
  }

  private roundedForGrammar(value: number, metric: boolean): number {
    return parseDecimal(this.format(value, metric)) ?? value;
  }

  // Amounts

  /**
   * Reads the quantity and unit at the start of a line, glued or spaced ("500g", "2 cups").
   * Null when the line doesn't start with a number.
   */
  leadingAmount(line: string): LeadingAmount | null {
    const chars = characters(line);
    let start = 0;
    while (start < chars.length && isWhitespace(chars[start])) start += 1;
    const quantity = QuantityScaler.parseQuantity(chars, start);
    if (quantity === null) return null;

    let end = quantity.end;
    let wordStart = end;
    while (wordStart < chars.length && chars[wordStart] === " ") wordStart += 1;
    let wordEnd = wordStart;
    while (wordEnd < chars.length && isLetter(chars[wordEnd])) wordEnd += 1;
    let unit: string | null = null;
    if (wordEnd > wordStart) {
      const word = chars.slice(wordStart, wordEnd).join("").toLowerCase();
      if (this.cleaner.isUnit(word)) {
        unit = word;
        end = wordEnd < chars.length && chars[wordEnd] === "." ? wordEnd + 1 : wordEnd;
      }
    }

    const text = trimWhitespace(chars.slice(start, end).join(""));
    let rest = trimWhitespace(chars.slice(end).join(""));
    if (unit !== null && rest.toLowerCase().startsWith("of ")) {
      rest = characters(rest).slice(3).join("");
    }
    return new LeadingAmount({ low: quantity.low, high: quantity.high, unit, text, rest });
  }

  // Parsing

  static parseQuantity(chars: readonly string[], start: number): Quantity | null {
    const first = QuantityScaler.parseNumber(chars, start);
    if (first === null) return null;
    const index = first.end;
    let probe = index;
    while (probe < chars.length && chars[probe] === " ") probe += 1;

    let separatorEnd: number | null = null;
    if (probe < chars.length && ["-", "–", "—"].includes(chars[probe])) {
      separatorEnd = probe + 1;
    } else if (
      probe + 2 <= chars.length &&
      chars.slice(probe, probe + 2).join("").toLowerCase() === "to" &&
      probe + 2 < chars.length &&
      chars[probe + 2] === " "
    ) {
      separatorEnd = probe + 2;
    }
    if (separatorEnd !== null) {
      let next = separatorEnd;
      while (next < chars.length && chars[next] === " ") next += 1;
      const second = QuantityScaler.parseNumber(chars, next);
      if (second !== null && second.value > first.value) {
        return { low: first.value, high: second.value, end: second.end };
      }
    }
    return { low: first.value, high: null, end: index };
  }

  static parseNumber(chars: readonly string[], start: number): { value: number; end: number } | null {
    if (start >= chars.length) return null;
    const leadingFraction = unicodeFractions.get(chars[start]);
    if (leadingFraction !== undefined) return { value: leadingFraction, end: start + 1 };
    const whole = readInteger(chars, start);
    if (whole === null) return null;
    let index = whole.end;
    let value = whole.value;

    // Decimal: 1.5
    if (index + 1 < chars.length && chars[index] === ".") {
      const decimals = readDigits(chars, index + 1);
      if (decimals !== null) {
        value = parseDecimal(`${whole.value}.${decimals.digits}`) ?? value;
        return { value, end: decimals.end };
      }
    }
    // Glued unicode fraction: 1½
    if (index < chars.length) {
      const glued = unicodeFractions.get(chars[index]);
      if (glued !== undefined) return { value: value + glued, end: index + 1 };
    }
    // Simple fraction: 1/2
    const simple = readFraction(chars, whole.value, index);
    if (simple !== null) return { value: simple.value, end: simple.end };
    // Mixed number: 1 1/2 or 1 ½
    if (index < chars.length && chars[index] === " ") {
      const next = index + 1;
      if (next < chars.length) {
        const spaced = unicodeFractions.get(chars[next]);
        if (spaced !== undefined) return { value: value + spaced, end: next + 1 };
      }
      const numerator = readInteger(chars, next);
      if (numerator !== null) {
        const fraction = readFraction(chars, numerator.value, numerator.end);
        if (fraction !== null && fraction.value < 1) {
          value += fraction.value;
          index = fraction.end;
          return { value, end: index };
        }
      }
    }
    if (!(value > 0)) return null;
    return { value, end: index };
  }

  // Words

  static firstWord(text: string, skippingParentheses: boolean): string | null {
    let depth = 0;
    let word = "";
    for (const character of characters(text)) {
      if (skippingParentheses && character === "(") {
        depth += 1;
        continue;
      }
      if (skippingParentheses && character === ")") {
        depth = Math.max(0, depth - 1);
        continue;
      }
      if (depth > 0) continue;
      if (isLetter(character) || character === ".") {
        word += character;
      } else if (word.length > 0) {
        break;
      }
    }
    const trimmed = trimCharacters(word, ".");
    return trimmed.length === 0 ? null : trimmed;
  }

  /** Changes either the unit word or, when there is no unit, the last word before any note. */
  private adjustWord(rest: string, unit: string | null, transform: (word: string) => string): string {
    if (unit !== null) {
      if (invariantUnits.has(unit)) return rest;
      return replacingFirstWord(rest, unit, transform);
    }
    return replacingLastHeadWord(rest, transform);
  }
}

function readDigits(chars: readonly string[], start: number): { digits: string; end: number } | null {
  let index = start;
  let digits = "";
  while (index < chars.length && chars[index].length === 1 && chars[index] >= "0" && chars[index] <= "9") {
    digits += chars[index];
    index += 1;
  }
  return digits.length === 0 ? null : { digits, end: index };
}

function readInteger(chars: readonly string[], start: number): { value: number; end: number } | null {
  const digits = readDigits(chars, start);
  if (digits === null || digits.digits.length > 6) return null;
  return { value: Number(digits.digits), end: digits.end };
}

function readFraction(chars: readonly string[], numerator: number, index: number): { value: number; end: number } | null {
  if (index >= chars.length || (chars[index] !== "/" && chars[index] !== "⁄")) return null;
  const denominator = readInteger(chars, index + 1);
  if (denominator === null || denominator.value <= 0) return null;
  return { value: numerator / denominator.value, end: denominator.end };
}

/** Character ranges `[start, end)` of alphabetic words, optionally stopping at the first comma, semicolon or bracket. */
function wordRanges(chars: readonly string[], stopAtNote: boolean): [number, number][] {
  const ranges: [number, number][] = [];
  let wordStart: number | null = null;
  let index = 0;
  for (; index < chars.length; index += 1) {
    const character = chars[index];
    if (stopAtNote && [",", ";", "(", "["].includes(character)) break;
    if (isLetter(character)) {
      if (wordStart === null) wordStart = index;
    } else if (wordStart !== null) {
      ranges.push([wordStart, index]);
      wordStart = null;
    }
  }
  if (wordStart !== null) ranges.push([wordStart, index]);
  return ranges;
}

function replacingFirstWord(text: string, target: string, transform: (word: string) => string): string {
  const chars = characters(text);
  const range = wordRanges(chars, false).find(([start, end]) => chars.slice(start, end).join("").toLowerCase() === target);
  if (range === undefined) return text;
  const [start, end] = range;
  return chars.slice(0, start).join("") + transform(chars.slice(start, end).join("")) + chars.slice(end).join("");
}

function replacingLastHeadWord(text: string, transform: (word: string) => string): string {
  const chars = characters(text);
  const ranges = wordRanges(chars, true);
  const range = ranges[ranges.length - 1];
  if (range === undefined) return text;
  const [start, end] = range;
  const word = chars.slice(start, end).join("");
  if (characterCount(word) <= 1) return text;
  return chars.slice(0, start).join("") + transform(word) + chars.slice(end).join("");
}
