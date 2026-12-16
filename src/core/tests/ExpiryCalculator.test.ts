import { describe, expect, test } from "vitest";
import { ExpiryCalculator, ExpiryPolicy, RelativeExpiry } from "../domain/ExpiryCalculator";
import { TestSupport } from "./TestSupport";

const { date } = TestSupport;

describe("Expiry calculator", () => {
  const calculator = TestSupport.calculator;
  const now = date(2026, 12, 15);

  test("Status follows calendar days and the central soon window", () => {
    expect(calculator.status(date(2026, 12, 14), now)).toBe("expired");
    expect(calculator.status(date(2026, 12, 15, 0, 0), now)).toBe("today");
    expect(calculator.status(date(2026, 12, 16), now)).toBe("soon");
    expect(calculator.status(date(2026, 12, 17), now)).toBe("soon");
    expect(calculator.status(date(2026, 12, 18), now)).toBe("fresh");
    expect(ExpiryPolicy.standard.soonWindowDays).toBe(2);
  });

  test("A wider soon window comes from the policy, not the call site", () => {
    const wide = new ExpiryCalculator(new ExpiryPolicy(4));
    expect(wide.status(date(2026, 12, 19), now)).toBe("soon");
  });

  test("Tomorrow stays tomorrow late at night and flips right after midnight", () => {
    const expiry = date(2026, 12, 16, 0, 0);
    expect(calculator.daysUntil(expiry, date(2026, 12, 15, 23, 59))).toBe(1);
    expect(calculator.daysUntil(expiry, date(2026, 12, 16, 0, 1))).toBe(0);
  });

  test("Day counts survive daylight saving changes", () => {
    // Clocks go back on Nov 1, 2026 and forward on Mar 8, 2026 in New York.
    expect(calculator.daysUntil(date(2026, 11, 2, 0, 0), date(2026, 10, 31, 12))).toBe(2);
    expect(calculator.daysUntil(date(2026, 3, 9, 0, 0), date(2026, 3, 7, 23, 30))).toBe(2);
    const added = calculator.adding(1, date(2026, 3, 7, 18));
    expect(added.getDate()).toBe(8);
    expect(added.getHours()).toBe(0);
  });

  test("Relative labels cover past, near and far dates", () => {
    expect(calculator.relative(date(2026, 12, 13), now)).toEqual(RelativeExpiry.expired(2));
    expect(calculator.relative(date(2026, 12, 15), now)).toEqual(RelativeExpiry.today);
    expect(calculator.relative(date(2026, 12, 16), now)).toEqual(RelativeExpiry.tomorrow);
    expect(calculator.relative(date(2026, 12, 19), now)).toEqual(RelativeExpiry.days(4));
    expect(calculator.relative(date(2026, 12, 31), now)).toEqual(RelativeExpiry.weeks(2));
    expect(calculator.relative(date(2027, 3, 15), now)).toEqual(RelativeExpiry.months(3));
  });

  test("Estimates come from the catalog, then category defaults", () => {
    const catalog = TestSupport.catalog;
    const spinach = catalog.bestEntry("spinach");
    const fromCatalog = calculator.estimate({ entry: spinach, category: "produce", location: "fridge", from: now, catalog });
    expect(fromCatalog.expiry).toEqual(date(2026, 12, 20, 0, 0));
    expect(fromCatalog.basis).toBe("catalog");

    const unknown = calculator.estimate({ entry: null, category: "produce", location: "fridge", from: now, catalog });
    expect(unknown.days).toBe(5);
    expect(unknown.basis).toBe("category");

    // Garlic has no fridge value; the produce default fills in.
    const garlic = catalog.bestEntry("garlic");
    expect(calculator.estimate({ entry: garlic, category: "produce", location: "fridge", from: now, catalog }).days).toBe(5);

    // Raw meat left out of the fridge should be used today.
    const chicken = catalog.bestEntry("chicken breast");
    expect(calculator.estimate({ entry: chicken, category: "meat", location: "pantry", from: now, catalog }).days).toBe(0);
  });

  test("Opening shortens the estimate but never extends it", () => {
    const catalog = TestSupport.catalog;
    const milk = catalog.bestEntry("milk");
    const added = date(2026, 12, 10);
    const opened = calculator.estimate({ entry: milk, category: "dairy", location: "fridge", from: added, openedOn: date(2026, 12, 11), catalog });
    expect(opened.expiry).toEqual(date(2026, 12, 16, 0, 0));

    const openedLate = calculator.estimate({ entry: milk, category: "dairy", location: "fridge", from: added, openedOn: date(2026, 12, 16), catalog });
    expect(openedLate.expiry).toEqual(date(2026, 12, 17, 0, 0));

    const frozen = calculator.estimate({ entry: milk, category: "dairy", location: "freezer", from: added, openedOn: date(2026, 12, 11), catalog });
    expect(frozen.days).toBe(60);
  });
});
