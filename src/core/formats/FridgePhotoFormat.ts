import { Kitchen } from "../catalog/Kitchen";
import type { ItemUnit, StorageLocation } from "../domain/FoodTypes";
import { AssistantRecipeFormat } from "./AssistantRecipeFormat";
import { AssistantReply } from "./AssistantReply";

/** One food in the kitchen, as sent to the assistant with photos of the fridge. */
export class KitchenItemSnapshot {
  name: string;
  quantity: number;
  unit: ItemUnit;
  location: StorageLocation;
  isOpened: boolean;
  /** When it should be used by, so a smaller count comes off the soonest first. */
  expiry: Date;

  constructor(init: { name: string; quantity?: number; unit?: ItemUnit; location?: StorageLocation; isOpened?: boolean; expiry: Date }) {
    this.name = init.name;
    this.quantity = init.quantity ?? 1;
    this.unit = init.unit ?? "count";
    this.location = init.location ?? "fridge";
    this.isOpened = init.isOpened ?? false;
    this.expiry = init.expiry;
  }
}

/** One food the assistant saw in the photos. */
export class FridgePhotoLine {
  name: string;
  quantity: number;
  unit: ItemUnit;
  /** Where the photos show it; null if the reply didn't say. */
  location: StorageLocation | null;
  /** Clearly open, cut or partly used. */
  isOpened: boolean;
  /** The kitchen item the assistant matched it to, as it wrote it. */
  kitchenName: string | null;

  constructor(init: { name: string; quantity?: number; unit?: ItemUnit; location?: StorageLocation | null; isOpened?: boolean; kitchenName?: string | null }) {
    this.name = init.name;
    this.quantity = init.quantity ?? 1;
    this.unit = init.unit ?? "count";
    this.location = init.location ?? null;
    this.isOpened = init.isOpened ?? false;
    this.kitchenName = init.kitchenName ?? null;
  }
}

const marker = "FRIDGELY FRIDGE";

/**
 * The copy-and-paste fridge scan. Fridgely never calls a model itself: the person copies
 * `prompt(kitchen)` (which carries what Fridgely already has) into an assistant with
 * photos of their fridge, and pastes the reply back. `parse(text)` reads the reply and
 * `FridgeScanPlan` decides what's new, what changed and what's already there.
 */
export const FridgePhotoFormat = {
  marker,

  /** The prompt to copy, with the kitchen as it is right now. */
  prompt(kitchen: readonly KitchenItemSnapshot[]): string {
    const kitchenText =
      kitchen.length === 0
        ? "My app doesn't have anything yet, so everything you see is new."
        : "What my app already has:\n" +
          kitchen
            .map((item) => {
              const details = [AssistantReply.amount(item.quantity, item.unit), item.location];
              if (item.isOpened) details.push("opened");
              return `- ${item.name} (${details.join(", ")})`;
            })
            .join("\n");
    return [
      "I'm attaching photos of my fridge, and maybe my freezer or cupboard too. List the food and drink you can see with how much there is of each, match it against what my app already has, and reply in the exact format at the end so my app can read it.",
      "",
      kitchenText,
      "",
      "Rules:",
      "- Reply with one code block that contains only the filled-in format, and nothing before or after it.",
      "- Write one line per food or drink. If the same food shows up in more than one photo, combine it into one line, unless it's in different places (fridge and freezer).",
      '- Each line has six parts separated by " | ":',
      "  1. Food: a short, plain name in English without the brand, like Greek yogurt or Cherry tomatoes.",
      "  2. Quantity: how much you can see, as a number. Count separate items (6 eggs, 3 apples) and containers (2 cartons of milk, 1 jar of jam).",
      `  3. Unit: one of ${AssistantReply.unitList}. Use count for separate items and containers, a weight or volume only when you can read it on the pack, and pack for a multipack you can't count into. For a food my app already has, use the same unit it does when you can.`,
      "  4. Place: fridge, freezer or pantry, wherever the photo shows it.",
      "  5. Opened: yes if it's clearly open, cut or partly used, otherwise no.",
      "  6. Match: the name of the food in my app's list above that it is, copied exactly (without the part in brackets), or - if it isn't there.",
      "- Leave out things that aren't food or drink, empty containers, and anything you can't identify rather than guessing.",
      "- End with the line END.",
      "",
      "For example, a line could be: - Eggs | 6 | count | fridge | no | Eggs",
      "",
      marker,
      "Items:",
      "-",
      "END",
    ].join("\n");
  },

  /**
   * Reads the reply. Lines without a food are skipped; a missing quantity counts as 1.
   * Null if there's no food in it at all.
   */
  parse(text: string): FridgePhotoLine[] | null {
    const foods: FridgePhotoLine[] = [];
    let started = false;
    for (const raw of AssistantReply.lines(text, marker)) {
      const line = AssistantReply.clean(raw);
      if (line.startsWith("```")) {
        if (started) break;
        continue;
      }
      if (line.toUpperCase() === "END") break;
      if (line.toLowerCase().startsWith("items:")) {
        started = true;
        continue;
      }
      const found = foodFrom(line);
      if (found) {
        started = true;
        foods.push(found);
      }
    }
    return foods.length === 0 ? null : foods;
  },
} as const;

function foodFrom(line: string): FridgePhotoLine | null {
  const parts = AssistantReply.parts(line);
  // A food line has at least a name and a quantity; plain sentences have no pipes.
  if (parts.length < 2 || parts[0].length === 0 || parts[0].toLowerCase() === "food") return null;
  const decimal = AssistantRecipeFormat.decimal(parts[1]);
  return new FridgePhotoLine({
    name: parts[0],
    quantity: decimal !== null && decimal > 0 ? decimal : 1,
    unit: parts.length > 2 ? AssistantReply.unit(parts[2]) : "count",
    location: parts.length > 3 ? locationFrom(parts[3]) : null,
    isOpened: parts.length > 4 ? ["yes", "y", "true", "opened", "open"].includes(parts[4].toLowerCase()) : false,
    kitchenName: AssistantReply.optional(parts.length > 5 ? parts[5] : null),
  });
}

function locationFrom(text: string): StorageLocation | null {
  const word = text.toLowerCase();
  if (word.includes("freez")) return "freezer";
  if (word.includes("fridge") || word.includes("refrigerator")) return "fridge";
  if (["pantry", "cupboard", "cabinet", "shelf", "counter"].some((place) => word.includes(place))) return "pantry";
  return null;
}

// MARK: - The plan

export type FridgeScanEntryKind =
  /** Not in the kitchen yet: add it. */
  | { kind: "new" }
  /** In the kitchen with the amount the photos show (or in another unit, so the amounts can't be compared). */
  | { kind: "unchanged" }
  /** In the kitchen with a different amount: each matched item's new quantity, by position in the snapshot (0 removes it). */
  | { kind: "recount"; quantities: Map<number, number> };

export interface FridgeScanEntry {
  line: FridgePhotoLine;
  kind: FridgeScanEntryKind;
  /** The kitchen items it matched, by position in the snapshot. */
  matches: number[];
  /** Matched items that weren't marked opened but look opened in the photos. */
  opens: number[];
  /** How much the kitchen had of it, when that can be compared with the photos. */
  previousQuantity: number | null;
}

export const FridgeScanEntry = {
  /** Applying it would change something. */
  changesSomething(entry: FridgeScanEntry): boolean {
    if (entry.kind.kind === "unchanged") return entry.opens.length > 0;
    return true;
  },
} as const;

/** What photos of the fridge mean for the kitchen, food by food. */
export class FridgeScanPlan {
  entries: FridgeScanEntry[];
  /**
   * Kitchen items in the places photographed that weren't seen. They stay unless the user
   * says they're gone: a photo can miss what's at the back.
   */
  notSeen: number[];

  /**
   * Matches each food the assistant saw to the kitchen (its match first, then the same
   * food by name, preferring the same place), and works out what to change. Each kitchen
   * item is matched at most once. A lower count comes off the soonest-dated items first;
   * a higher one goes on the latest-dated one, so dates stay put.
   */
  constructor(lines: readonly FridgePhotoLine[], snapshot: readonly KitchenItemSnapshot[], kitchen: Kitchen = Kitchen.bundled) {
    const keys = snapshot.map((item) => kitchen.normalizer.keyForItemName(item.name));
    const taken = new Set<number>();
    const entries: FridgeScanEntry[] = [];
    const indices = snapshot.map((_, index) => index);

    for (const line of lines) {
      const free = indices.filter((index) => !taken.has(index));
      let matches: number[] = [];
      if (line.kitchenName !== null) {
        const name = line.kitchenName;
        matches = free.filter((index) => snapshot[index].name.toLowerCase() === name.toLowerCase());
        if (matches.length === 0) {
          const key = kitchen.normalizer.keyForItemName(name);
          if (key.length > 0) matches = free.filter((index) => keys[index] === key);
        }
      }
      if (matches.length === 0) {
        const key = kitchen.normalizer.keyForItemName(line.name);
        matches =
          key.length === 0
            ? free.filter((index) => snapshot[index].name.toLowerCase() === line.name.toLowerCase())
            : free.filter((index) => keys[index] === key);
      }
      if (line.location !== null) {
        const place = line.location;
        const samePlace = matches.filter((index) => snapshot[index].location === place);
        if (samePlace.length > 0) matches = samePlace;
      }
      for (const index of matches) taken.add(index);

      const opens = line.isOpened ? matches.filter((index) => !snapshot[index].isOpened) : [];
      if (matches.length === 0) {
        entries.push({ line, kind: { kind: "new" }, matches: [], opens: [], previousQuantity: null });
        continue;
      }
      if (!matches.every((index) => snapshot[index].unit === line.unit)) {
        entries.push({ line, kind: { kind: "unchanged" }, matches, opens, previousQuantity: null });
        continue;
      }
      const had = matches.reduce((sum, index) => sum + snapshot[index].quantity, 0);
      let kind: FridgeScanEntryKind;
      if (Math.abs(had - line.quantity) < 0.0001) {
        kind = { kind: "unchanged" };
      } else {
        const bySoonest = [...matches].sort((a, b) => snapshot[a].expiry.getTime() - snapshot[b].expiry.getTime());
        const quantities = new Map<number, number>();
        if (line.quantity > had) {
          const latest = bySoonest[bySoonest.length - 1];
          quantities.set(latest, snapshot[latest].quantity + line.quantity - had);
        } else {
          let toRemove = had - line.quantity;
          for (const index of bySoonest) {
            if (toRemove <= 0.0001) break;
            const removed = Math.min(snapshot[index].quantity, toRemove);
            quantities.set(index, snapshot[index].quantity - removed);
            toRemove -= removed;
          }
        }
        kind = { kind: "recount", quantities };
      }
      entries.push({ line, kind, matches, opens, previousQuantity: had });
    }

    const places = new Set(lines.map((line) => line.location ?? "fridge"));
    this.entries = entries;
    this.notSeen = indices.filter((index) => !taken.has(index) && places.has(snapshot[index].location));
  }
}
