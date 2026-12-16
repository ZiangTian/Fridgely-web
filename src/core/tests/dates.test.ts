import { describe, expect, test } from "vitest";
import { addDays, calendarDaysBetween, isSameDay, settingTime, startOfDay, startOfWeek, weekdayNames } from "../dates";

// These checks walk every day of two years in the local time zone, so any daylight saving
// change the zone has falls inside them.
describe("Calendar helpers", () => {
  test("Consecutive days are always one day apart, whatever their length", () => {
    let day = new Date(2026, 0, 1, 12);
    for (let index = 0; index < 730; index += 1) {
      const next = addDays(day, 1);
      expect(calendarDaysBetween(day, next)).toBe(1);
      expect(calendarDaysBetween(startOfDay(day), startOfDay(next))).toBe(1);
      expect(next.getHours()).toBe(12);
      expect(next.getDate()).toBe(new Date(2026, 0, 2 + index, 12).getDate());
      day = next;
    }
  });

  test("Start of day is the first moment of the same local date", () => {
    let day = new Date(2026, 0, 1, 23, 30);
    for (let index = 0; index < 730; index += 1) {
      const start = startOfDay(day);
      expect(isSameDay(start, day)).toBe(true);
      expect(start.getTime()).toBeLessThanOrEqual(day.getTime());
      expect(isSameDay(new Date(start.getTime() - 1), day)).toBe(false);
      day = addDays(day, 1);
    }
  });

  test("Day counts ignore the time of day and work across years", () => {
    expect(calendarDaysBetween(new Date(2026, 11, 15, 23, 59), new Date(2026, 11, 16, 0, 1))).toBe(1);
    expect(calendarDaysBetween(new Date(2026, 11, 16, 0, 1), new Date(2026, 11, 15, 23, 59))).toBe(-1);
    expect(calendarDaysBetween(new Date(2026, 11, 31), new Date(2027, 0, 1))).toBe(1);
    expect(calendarDaysBetween(new Date(2026, 0, 1), new Date(2027, 0, 1))).toBe(365);
    expect(calendarDaysBetween(new Date(2028, 0, 1), new Date(2029, 0, 1))).toBe(366);
  });

  test("Setting a time keeps the day", () => {
    const fire = settingTime(new Date(2026, 11, 15, 10, 42, 7), 17, 0);
    expect([fire.getDate(), fire.getHours(), fire.getMinutes(), fire.getSeconds()]).toEqual([15, 17, 0, 0]);
  });

  test("Weeks start on the chosen weekday", () => {
    const wednesday = new Date(2026, 11, 16, 9);
    expect(startOfWeek(wednesday)).toEqual(new Date(2026, 11, 13));
    expect(startOfWeek(wednesday, 1)).toEqual(new Date(2026, 11, 14));
    expect(weekdayNames("short", "en-US")).toEqual(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
  });
});
