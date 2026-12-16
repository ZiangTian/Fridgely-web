import { localizedStandardCompare } from "../strings";
import { ExpiryStatus, type ExpiryCalculator } from "./ExpiryCalculator";
import { FoodCategory } from "./FoodTypes";
import type { InventoryItem } from "./InventoryItem";
import type { MealPrepPlan } from "./MealPrep";

/** How the user is cooking today. */
export type CookingMode = { kind: "single" } | { kind: "mealPrep"; plan: MealPrepPlan };

export const CookingMode = {
  single: { kind: "single" } as CookingMode,

  mealPrep: (plan: MealPrepPlan): CookingMode => ({ kind: "mealPrep", plan }),

  isMealPrep(mode: CookingMode): boolean {
    return mode.kind === "mealPrep";
  },

  /** Portions recipes should be scaled to. */
  targetServings(mode: CookingMode): number {
    return mode.kind === "mealPrep" ? mode.plan.meals : 1;
  },
} as const;

/** Why an item is on the "use today" list. Turned into one plain line of copy. */
export type PickReason =
  /** `days` is how many days ago the date passed. */
  | { kind: "pastDate"; days: number; risky: boolean }
  | { kind: "expiresToday" }
  | { kind: "expiresTomorrow" }
  | { kind: "expiresIn"; days: number }
  /** Nothing is urgent; this is simply the item that has waited longest (`days` in the kitchen). */
  | { kind: "oldest"; days: number };

export const PickReason = {
  pastDate: (days: number, risky: boolean): PickReason => ({ kind: "pastDate", days, risky }),
  expiresToday: { kind: "expiresToday" } as PickReason,
  expiresTomorrow: { kind: "expiresTomorrow" } as PickReason,
  expiresIn: (days: number): PickReason => ({ kind: "expiresIn", days }),
  oldest: (days: number): PickReason => ({ kind: "oldest", days }),
} as const;

export class Pick {
  item: InventoryItem;
  status: ExpiryStatus;
  daysLeft: number;
  reason: PickReason;

  constructor(init: { item: InventoryItem; status: ExpiryStatus; daysLeft: number; reason: PickReason }) {
    this.item = init.item;
    this.status = init.status;
    this.daysLeft = init.daysLeft;
    this.reason = init.reason;
  }

  get id(): string {
    return this.item.id;
  }

  /** How strongly recipes should favour this item. */
  get urgencyWeight(): number {
    switch (this.reason.kind) {
      case "pastDate":
      case "expiresToday":
        return 3;
      case "expiresTomorrow":
        return 2.5;
      case "expiresIn":
        return 2;
      case "oldest":
        return 1;
    }
  }

  /** Past-date items in risky categories are listed but never suggested for cooking. */
  get isCookable(): boolean {
    if (this.reason.kind === "pastDate") return !this.reason.risky;
    return true;
  }
}

/** What Today shows: no items at all, something to use soon, or nothing close to its date. */
export type UseTodayPlanKind =
  /** No items at all. */
  | "empty"
  /** Something needs using soon. */
  | "urgent"
  /** Nothing is close to its date; picks hold a gentle suggestion, if any. */
  | "relaxed";

export const UseTodayPlanKindCases: readonly UseTodayPlanKind[] = ["empty", "urgent", "relaxed"];

/** The answer to "what should I use today?". */
export class UseTodayPlan {
  kind: UseTodayPlanKind;
  picks: Pick[];

  constructor(kind: UseTodayPlanKind, picks: Pick[]) {
    this.kind = kind;
    this.picks = picks;
  }

  /** Urgency weights by item id, for recipe scoring. Excludes items that shouldn't be cooked. */
  get focusWeights(): Map<string, number> {
    const weights = new Map<string, number>();
    for (const pick of this.picks) {
      if (pick.isCookable) weights.set(pick.item.id, pick.urgencyWeight);
    }
    return weights;
  }

  /** Ids of items that shouldn't be offered as recipe ingredients (risky and past date). */
  get excludedFromCooking(): Set<string> {
    return new Set(this.picks.filter((pick) => !pick.isCookable).map((pick) => pick.item.id));
  }

  /** Today's picks that can simply be eaten or drunk as they are. Nothing past its date. */
  get readyToEat(): Pick[] {
    return this.picks.filter((pick) => pick.item.eatsAsIs && pick.isCookable && pick.status !== "expired");
  }
}

interface Evaluated {
  item: InventoryItem;
  status: ExpiryStatus;
  days: number;
}

/** Ranks fridge items by urgency. Deterministic and explainable. */
export class UseTodayPlanner {
  calculator: ExpiryCalculator;
  /** At most this many items are suggested at once. */
  maxPicks: number;

  constructor(calculator: ExpiryCalculator, maxPicks = 5) {
    this.calculator = calculator;
    this.maxPicks = maxPicks;
  }

  plan(items: readonly InventoryItem[], now: Date, mode: CookingMode = CookingMode.single): UseTodayPlan {
    if (items.length === 0) return new UseTodayPlan("empty", []);

    const evaluated: Evaluated[] = items.map((item) => ({
      item,
      status: this.calculator.status(item.expiry, now),
      days: this.calculator.daysUntil(item.expiry, now),
    }));

    const urgent = evaluated
      .filter((entry) => ExpiryStatus.isUrgent(entry.status))
      .sort((lhs, rhs) => {
        if (lhs.status !== rhs.status) return ExpiryStatus.compare(lhs.status, rhs.status);
        if (CookingMode.isMealPrep(mode) && lhs.item.mealPrep !== rhs.item.mealPrep) {
          return lhs.item.mealPrep === "sturdy" ? -1 : 1;
        }
        const lhsRisk = FoodCategory.riskRank(lhs.item.category);
        const rhsRisk = FoodCategory.riskRank(rhs.item.category);
        if (lhsRisk !== rhsRisk) return lhsRisk - rhsRisk;
        if (lhs.days !== rhs.days) return lhs.days - rhs.days;
        const lhsAdded = lhs.item.dateAdded.getTime();
        const rhsAdded = rhs.item.dateAdded.getTime();
        if (lhsAdded !== rhsAdded) return lhsAdded - rhsAdded;
        return localizedStandardCompare(lhs.item.name, rhs.item.name);
      });

    if (urgent.length > 0) {
      const picks = urgent.slice(0, this.maxPicks).map(
        (entry) =>
          new Pick({
            item: entry.item,
            status: entry.status,
            daysLeft: entry.days,
            reason: this.reason(entry.status, entry.days, entry.item),
          }),
      );
      return new UseTodayPlan("urgent", picks);
    }

    // Nothing urgent: suggest whatever has waited longest outside the freezer.
    const candidates = evaluated.filter((entry) => entry.item.location !== "freezer");
    const comesFirst = (lhs: Evaluated, rhs: Evaluated): boolean => {
      if (lhs.item.location !== rhs.item.location) return lhs.item.location === "fridge";
      const lhsAdded = lhs.item.dateAdded.getTime();
      const rhsAdded = rhs.item.dateAdded.getTime();
      if (lhsAdded !== rhsAdded) return lhsAdded < rhsAdded;
      return lhs.days < rhs.days;
    };
    let oldest: Evaluated | null = null;
    for (const candidate of candidates) {
      if (oldest === null || comesFirst(candidate, oldest)) oldest = candidate;
    }
    if (oldest === null) return new UseTodayPlan("relaxed", []);
    const waited = Math.max(0, this.calculator.daysBetween(oldest.item.dateAdded, now));
    const pick = new Pick({
      item: oldest.item,
      status: oldest.status,
      daysLeft: oldest.days,
      reason: { kind: "oldest", days: waited },
    });
    return new UseTodayPlan("relaxed", [pick]);
  }

  private reason(status: ExpiryStatus, days: number, item: InventoryItem): PickReason {
    switch (status) {
      case "expired":
        return { kind: "pastDate", days: -days, risky: FoodCategory.isRisky(item.category) };
      case "today":
        return { kind: "expiresToday" };
      case "soon":
        return days === 1 ? { kind: "expiresTomorrow" } : { kind: "expiresIn", days };
      case "fresh":
        return { kind: "expiresIn", days };
    }
  }
}
