import { ItemUnit } from "../domain/FoodTypes";
import { characters, isLetter, trimCharacters, trimWhitespace, trimWhitespaceAndNewlines } from "../strings";
import { AssistantRecipeFormat } from "./AssistantRecipeFormat";

/** One line of the shopping list, as sent to the assistant with a receipt. */
export class ShoppingListSnapshot {
  name: string;
  /** How much is wanted, if the user said. */
  quantity: number | null;
  unit: ItemUnit;
  note: string;

  constructor(init: { name: string; quantity?: number | null; unit?: ItemUnit; note?: string }) {
    this.name = init.name;
    this.quantity = init.quantity ?? null;
    this.unit = init.unit ?? "count";
    this.note = init.note ?? "";
  }
}

/** One food read from a receipt. */
export class ReceiptLine {
  name: string;
  quantity: number;
  unit: ItemUnit;
  /** What was paid for the line, after discounts, if the receipt showed it. */
  price: number | null;
  /** The shopping list item the assistant matched it to, as it wrote it. */
  listName: string | null;

  constructor(init: { name: string; quantity: number; unit: ItemUnit; price?: number | null; listName?: string | null }) {
    this.name = init.name;
    this.quantity = init.quantity;
    this.unit = init.unit;
    this.price = init.price ?? null;
    this.listName = init.listName ?? null;
  }
}

export interface ReceiptImport {
  lines: ReceiptLine[];
  /** The receipt's three-letter currency code, if given. */
  currency: string | null;
}

/** A food going into the kitchen. */
export interface ReceiptPlanAddition {
  line: ReceiptLine;
  /** The list item it was bought for, by position in the snapshot. */
  listIndex: number | null;
}

/** What happens to a list item that was bought. */
export interface ReceiptPlanListChange {
  listIndex: number;
  /** What's still wanted when less was bought than the list asked for; null removes it. */
  remaining: number | null;
}

/** What a receipt means for the kitchen and the list. */
export interface ReceiptPlan {
  additions: ReceiptPlanAddition[];
  listChanges: ReceiptPlanListChange[];
  /** List items nothing was bought for. They stay on the list. */
  notBought: number[];
}

const marker = "FRIDGELY RECEIPT";

/** Units the assistant may use, in the order they're listed in the prompt. */
const unitWords: readonly (readonly [string, ItemUnit])[] = [
  ["count", "count"], ["g", "g"], ["kg", "kg"], ["ml", "ml"], ["l", "l"], ["oz", "oz"], ["lb", "lb"], ["pack", "pack"],
];

/**
 * The copy-and-paste receipt import. Fridgely never calls a model itself: the person
 * copies `prompt(list)` (which carries a snapshot of their shopping list) into an
 * assistant along with a receipt or order screenshot, and pastes the reply back.
 * `parse(text)` reads the reply and `ShoppingAdvisor.reconcile` decides what comes off
 * the list and what goes into the kitchen.
 */
export const ReceiptFormat = {
  marker,

  /** Units the assistant may use, in the order they're listed in the prompt. */
  unitWords,

  /** The prompt to copy, with the shopping list as it is right now. */
  prompt(list: readonly ShoppingListSnapshot[]): string {
    let listText: string;
    if (list.length === 0) {
      listText = "My shopping list is empty, so everything I bought is new.";
    } else {
      listText =
        "My shopping list:\n" +
        list
          .map((item) => {
            let line = `- ${item.name}`;
            const details: string[] = [];
            if (item.quantity !== null && item.quantity > 0) {
              details.push(`want ${number(item.quantity)}${item.unit === "count" ? "" : ` ${word(item.unit)}`}`);
            }
            const note = trimWhitespaceAndNewlines(item.note);
            if (note.length > 0) details.push(note);
            if (details.length > 0) line += ` (${details.join("; ")})`;
            return line;
          })
          .join("\n");
    }
    const units = unitWords.map(([unitWord]) => unitWord).join(", ");
    return [
      "I just bought groceries. I'm attaching my receipt or online order. Read it, match it against my shopping list below, and reply in the exact format at the end so my app can read it.",
      "",
      listText,
      "",
      "Rules:",
      "- Reply with one code block that contains only the filled-in format, and nothing before or after it.",
      "- Write one line per food or drink bought. Leave out bags, deposits, delivery fees, tips, cleaning and household products, and discount lines (take discounts off the item's price instead).",
      "- If the same food appears on more than one receipt line, combine them into one line.",
      '- Each line has five parts separated by " | ":',
      "  1. Food: a short, plain name in English without the brand or pack size, like Greek yogurt or Chicken thighs.",
      '  2. Quantity: how much was bought, as a number. For multipacks and bundle deals give the total, for example 3 for "3 for 2" or 12 for a dozen eggs.',
      `  3. Unit: one of ${units}. Use count for separate items, a weight or volume when it's sold that way (500 g of mince, 1 l of milk), and pack only when there's no better unit.`,
      "  4. Price: the total paid for that line after discounts, as a plain number with no currency symbol. Leave it empty if you can't tell.",
      "  5. List: the name of the shopping list item it matches, copied exactly as written above (without the part in brackets), or - if it wasn't on my list.",
      "- Currency: the receipt's three-letter currency code, like USD or EUR.",
      "- Leave out anything you can't read rather than guessing.",
      "- End with the line END.",
      "",
      "For example, a line could be: - Lemons | 3 | count | 1.47 | Lemons",
      "",
      marker,
      "Currency:",
      "Items:",
      "-",
      "END",
    ].join("\n");
  },

  /**
   * Reads the reply. Tolerates code fences, bold labels, other bullets and chatter
   * around the block. Lines that don't have a food and a number are skipped.
   */
  parse(text: string): ReceiptImport | null {
    let lines = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n").split("\n");
    const start = lines.findIndex((line) => clean(line).toUpperCase().includes(marker));
    if (start >= 0) lines = lines.slice(start + 1);

    let currency: string | null = null;
    const items: ReceiptLine[] = [];
    let started = false;
    for (const raw of lines) {
      const line = clean(raw);
      if (line.startsWith("```")) {
        if (started) break;
        continue;
      }
      if (line.toUpperCase() === "END") break;
      const lower = line.toLowerCase();
      if (lower.startsWith("currency:")) {
        started = true;
        const code = trimWhitespace(characters(line).slice("currency:".length).join("")).toUpperCase();
        const codeCharacters = characters(code);
        currency = codeCharacters.length === 3 && codeCharacters.every(isLetter) ? code : null;
        continue;
      }
      if (lower.startsWith("items:")) {
        started = true;
        continue;
      }
      const item = itemFrom(line);
      if (item !== null) {
        started = true;
        items.push(item);
      }
    }
    return items.length === 0 ? null : { lines: items, currency };
  },
} as const;

const bullets = new Set(["-", "*", "•", "–", "—", "·"]);

function itemFrom(line: string): ReceiptLine | null {
  let text = line;
  const chars = characters(text);
  if (chars.length > 0 && bullets.has(chars[0])) {
    text = chars.slice(1).join("");
  }
  const parts = text.split("|").map((part) => trimWhitespace(part));
  if (parts.length < 3 || parts[0].length === 0) return null;
  const quantity = AssistantRecipeFormat.decimal(parts[1]);
  if (quantity === null || !(quantity > 0)) return null;
  const unitWord = trimCharacters(parts[2].toLowerCase(), ". ");
  const unit = unitWords.find(([candidate]) => candidate === unitWord)?.[1] ?? ItemUnit.fromUnitWord(unitWord) ?? "count";
  const price = parts.length > 3 ? AssistantRecipeFormat.decimal(parts[3]) : null;
  let listName: string | null = parts.length > 4 ? parts[4] : null;
  if (listName !== null && (listName.length === 0 || listName === "-" || listName === "–" || listName.toLowerCase() === "none")) {
    listName = null;
  }
  return new ReceiptLine({ name: parts[0], quantity, unit, price, listName });
}

function clean(line: string): string {
  let text = trimWhitespace(line);
  if (text.startsWith("```")) return text;
  text = text.replaceAll("**", "").replaceAll("`", "");
  while (text.startsWith("#")) text = text.slice(1);
  return trimWhitespace(text);
}

function number(value: number): string {
  return Number.isInteger(value) ? String(Math.trunc(value)) : String(value);
}

function word(unit: ItemUnit): string {
  return unitWords.find(([, candidate]) => candidate === unit)?.[0] ?? unit;
}
