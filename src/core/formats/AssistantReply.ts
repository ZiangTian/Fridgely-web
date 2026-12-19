import { ItemUnit } from "../domain/FoodTypes";
import { characters, trimCharacters, trimWhitespace } from "../strings";

const bullets = new Set(["-", "*", "•", "–", "—", "·"]);

/** Units the assistant may use, in the order the prompts list them. */
const unitWords: readonly (readonly [string, ItemUnit])[] = [
  ["count", "count"], ["g", "g"], ["kg", "kg"], ["ml", "ml"], ["l", "l"], ["oz", "oz"], ["lb", "lb"], ["pack", "pack"],
];

/**
 * Reading the pipe-separated replies of the copy-and-paste assistant formats (receipts,
 * fridge photos). Forgiving on purpose: code fences, bold labels, headings, other bullets
 * and chatter around the block are all fine.
 */
export const AssistantReply = {
  unitWords,

  get unitList(): string {
    return unitWords.map(([word]) => word).join(", ");
  },

  /** The lines after the marker (or every line if the marker is missing). */
  lines(text: string, marker: string): string[] {
    let lines = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n").split("\n");
    const start = lines.findIndex((line) => AssistantReply.clean(line).toUpperCase().includes(marker));
    if (start >= 0) lines = lines.slice(start + 1);
    return lines;
  },

  /** The parts of a "- a | b | c" line, trimmed, without the bullet. */
  parts(line: string): string[] {
    let text = line;
    const chars = characters(text);
    if (chars.length > 0 && bullets.has(chars[0])) text = chars.slice(1).join("");
    return text.split("|").map((part) => trimWhitespace(part));
  },

  unit(word: string): ItemUnit {
    const cleaned = trimCharacters(word.toLowerCase(), ". ");
    return unitWords.find(([candidate]) => candidate === cleaned)?.[1] ?? ItemUnit.fromUnitWord(cleaned) ?? "count";
  },

  /** Empty, "-" or "none": nothing. */
  optional(value: string | null | undefined): string | null {
    if (value == null || value.length === 0 || value === "-" || value === "–" || value.toLowerCase() === "none") return null;
    return value;
  },

  /** A line without markdown decoration. Code fences are left as they are. */
  clean(line: string): string {
    let text = trimWhitespace(line);
    if (text.startsWith("```")) return text;
    text = text.replaceAll("**", "").replaceAll("`", "");
    while (text.startsWith("#")) text = text.slice(1);
    return trimWhitespace(text);
  },

  number(value: number): string {
    return Number.isInteger(value) ? String(Math.trunc(value)) : String(value);
  },

  word(unit: ItemUnit): string {
    return unitWords.find(([, candidate]) => candidate === unit)?.[0] ?? unit;
  },

  /** "6", "500 g": an amount as the prompts write it. */
  amount(quantity: number, unit: ItemUnit): string {
    return AssistantReply.number(quantity) + (unit === "count" ? "" : ` ${AssistantReply.word(unit)}`);
  },
} as const;
