import type { ItemUnit } from "./FoodTypes";

/** The amount written at the start of a line: "1 1/2 cups milk" is 1.5, "cups", "milk". */
export class LeadingAmount {
  low: number;
  high: number | null;
  /** The unit word, lowercased, when the lexicon knows it ("cups", "g"). */
  unit: string | null;
  /** The quantity and unit as written ("1 1/2 cups"). */
  text: string;
  /** Everything after the quantity and unit, trimmed. */
  rest: string;

  constructor(init: { low: number; high: number | null; unit: string | null; text: string; rest: string }) {
    this.low = init.low;
    this.high = init.high;
    this.unit = init.unit;
    this.text = init.text;
    this.rest = init.rest;
  }

  /** The amount to plan for: the top of a range. */
  get value(): number {
    return this.high ?? this.low;
  }
}

/** What goes on the shopping list: a name and, when known, how much. */
export class ShoppingRequest {
  name: string;
  /** Null when no amount was given. */
  quantity: number | null;
  unit: ItemUnit;
  /** An amount that isn't a number Fridgely tracks ("½ cup", "2 cans"), or any other detail. */
  note: string;

  constructor(init: { name: string; quantity?: number | null; unit?: ItemUnit; note?: string }) {
    this.name = init.name;
    this.quantity = init.quantity ?? null;
    this.unit = init.unit ?? "count";
    this.note = init.note ?? "";
  }
}
