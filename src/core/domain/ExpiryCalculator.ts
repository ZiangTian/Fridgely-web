import type { CategoryDefaults, FoodCatalog, FoodCatalogEntry } from "../catalog/FoodCatalog";
import { addDays, calendarDaysBetween, startOfDay } from "../dates";
import { roundHalfAwayFromZero } from "../strings";
import type { FoodCategory, StorageLocation } from "./FoodTypes";

/** The single place where expiry thresholds live. */
export class ExpiryPolicy {
  /** Items expiring within this many days (after today) count as `soon`. */
  soonWindowDays: number;

  constructor(soonWindowDays = 2) {
    this.soonWindowDays = soonWindowDays;
  }

  static readonly standard: ExpiryPolicy = new ExpiryPolicy();
}

/** Expiry state, ordered from most to least urgent. */
export type ExpiryStatus = "expired" | "today" | "soon" | "fresh";

export const ExpiryStatusCases: readonly ExpiryStatus[] = ["expired", "today", "soon", "fresh"];

const expiryStatusRawValues: Record<ExpiryStatus, number> = { expired: 0, today: 1, soon: 2, fresh: 3 };

export const ExpiryStatus = {
  /** 0 for expired up to 3 for fresh. */
  rawValue(status: ExpiryStatus): number {
    return expiryStatusRawValues[status];
  },

  /** Sort comparator: negative when `lhs` is more urgent than `rhs`. */
  compare(lhs: ExpiryStatus, rhs: ExpiryStatus): number {
    return expiryStatusRawValues[lhs] - expiryStatusRawValues[rhs];
  },

  /** True for anything that needs attention now. */
  isUrgent(status: ExpiryStatus): boolean {
    return status !== "fresh";
  },
} as const;

/** A relative description of an expiry date, ready to be turned into copy. */
export type RelativeExpiry =
  | { kind: "expired"; daysAgo: number }
  | { kind: "today" }
  | { kind: "tomorrow" }
  | { kind: "days"; days: number }
  | { kind: "weeks"; weeks: number }
  | { kind: "months"; months: number };

export const RelativeExpiry = {
  expired: (daysAgo: number): RelativeExpiry => ({ kind: "expired", daysAgo }),
  today: { kind: "today" } as RelativeExpiry,
  tomorrow: { kind: "tomorrow" } as RelativeExpiry,
  days: (days: number): RelativeExpiry => ({ kind: "days", days }),
  weeks: (weeks: number): RelativeExpiry => ({ kind: "weeks", weeks }),
  months: (months: number): RelativeExpiry => ({ kind: "months", months }),
} as const;

/** Where an estimate came from, so the UI can be honest about it. */
export type EstimateBasis = "catalog" | "category" | "fallback";

export const EstimateBasisCases: readonly EstimateBasis[] = ["catalog", "category", "fallback"];

export interface ExpiryEstimate {
  /** Start of the last day the item is expected to be good. */
  expiry: Date;
  /** Shelf life in days used for the estimate. */
  days: number;
  basis: EstimateBasis;
}

/**
 * Calendar-day expiry math in the device's local time zone. Everything compares
 * start-of-day dates so labels don't flip at the wrong hour or across DST changes.
 */
export class ExpiryCalculator {
  policy: ExpiryPolicy;

  constructor(policy: ExpiryPolicy = ExpiryPolicy.standard) {
    this.policy = policy;
  }

  startOfDay(date: Date): Date {
    return startOfDay(date);
  }

  /** Whole calendar days from `now` to `date`. Negative when `date` is in the past. */
  daysBetween(now: Date, date: Date): number {
    return calendarDaysBetween(now, date);
  }

  daysUntil(expiry: Date, now: Date): number {
    return this.daysBetween(now, expiry);
  }

  status(expiry: Date, now: Date): ExpiryStatus {
    const days = this.daysUntil(expiry, now);
    if (days < 0) return "expired";
    if (days === 0) return "today";
    if (days <= this.policy.soonWindowDays) return "soon";
    return "fresh";
  }

  relative(expiry: Date, now: Date): RelativeExpiry {
    const days = this.daysUntil(expiry, now);
    if (days < 0) return { kind: "expired", daysAgo: -days };
    if (days === 0) return { kind: "today" };
    if (days === 1) return { kind: "tomorrow" };
    if (days < 14) return { kind: "days", days };
    if (days < 60) return { kind: "weeks", weeks: Math.trunc(days / 7) };
    return { kind: "months", months: Math.max(2, roundHalfAwayFromZero(days / 30)) };
  }

  /** Adds whole days to the start of `date`. */
  adding(days: number, to: Date): Date {
    return addDays(startOfDay(to), days);
  }

  /**
   * Estimates an expiry date from bundled shelf-life data.
   *
   * - `entry`: The matching catalog entry, if the food is known.
   * - `category`: Category used for defaults when `entry` is missing or incomplete.
   * - `location`: Where the item is kept.
   * - `from`: When the item went into `location` (usually the day it was added).
   * - `openedOn`: When the item was opened, if it was.
   * - `catalog`: Supplies category defaults.
   */
  estimate(options: {
    entry: FoodCatalogEntry | null;
    category: FoodCategory;
    location: StorageLocation;
    from: Date;
    openedOn?: Date | null;
    catalog: FoodCatalog;
  }): ExpiryEstimate {
    const { entry, category, location, from: start, catalog } = options;
    const openedOn = options.openedOn ?? null;
    const defaults: CategoryDefaults | null = catalog.defaults(entry?.category ?? category);
    let basis: EstimateBasis;
    let days: number;
    const entryDays = entry?.days(location) ?? null;
    const defaultDays = defaults?.days(location) ?? null;
    if (entryDays !== null) {
      days = entryDays;
      basis = "catalog";
    } else if (defaultDays !== null) {
      days = defaultDays;
      basis = entry === null ? "category" : "catalog";
    } else {
      days = 1;
      basis = "fallback";
    }
    days = Math.max(0, days);
    let expiry = this.adding(days, start);

    const openedDays = entry?.openedDays ?? defaults?.openedDays ?? null;
    if (openedOn !== null && openedDays !== null && location !== "freezer") {
      const openedExpiry = this.adding(Math.max(0, openedDays), openedOn);
      if (openedExpiry.getTime() < expiry.getTime()) {
        expiry = openedExpiry;
        days = Math.max(0, this.daysBetween(start, openedExpiry));
      }
    }
    return { expiry, days, basis };
  }
}
