// Calendar helpers in the device's local time zone. Day arithmetic goes through calendar
// fields (year, month, day) rather than fixed 24-hour steps, so a 23- or 25-hour day around
// a daylight saving change still counts as exactly one day.

/** The first moment of the local calendar day that contains `date`. */
export function startOfDay(date: Date): Date {
  const result = new Date(date.getTime());
  result.setHours(0, 0, 0, 0);
  return result;
}

/** `date` moved by whole calendar days, keeping its local time of day. */
export function addDays(date: Date, days: number): Date {
  const result = new Date(date.getTime());
  result.setDate(result.getDate() + days);
  return result;
}

/**
 * The local calendar date of `date` as a running day number. The date's fields are
 * placed on the UTC calendar, which has no daylight saving, so every day is equally long.
 */
function dayNumber(date: Date): number {
  const utc = new Date(0);
  utc.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round(utc.getTime() / 86_400_000);
}

/**
 * Whole calendar days from `from` to `to`, comparing local dates only.
 * Negative when `to` is on an earlier day.
 */
export function calendarDaysBetween(from: Date, to: Date): number {
  return dayNumber(to) - dayNumber(from);
}

/** True when both dates fall on the same local calendar day. */
export function isSameDay(lhs: Date, rhs: Date): boolean {
  return calendarDaysBetween(lhs, rhs) === 0;
}

/** The same local day as `date` at `hour:minute:second`. */
export function settingTime(date: Date, hour: number, minute: number, second = 0): Date {
  const result = new Date(date.getTime());
  result.setHours(hour, minute, second, 0);
  return result;
}

/**
 * The start of the week containing `date`. `firstWeekday` uses `Date.getDay()` numbering:
 * 0 is Sunday, 1 is Monday.
 */
export function startOfWeek(date: Date, firstWeekday = 0): Date {
  const start = startOfDay(date);
  const offset = (start.getDay() - firstWeekday + 7) % 7;
  return addDays(start, -offset);
}

/** The weekday's name in the given or current locale: "Fri" (short) or "Friday" (long). */
export function weekdayName(date: Date, style: "short" | "long" = "short", locale?: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: style }).format(date);
}

/** Every weekday's name, Sunday first, in the given or current locale. */
export function weekdayNames(style: "short" | "long" = "short", locale?: string): string[] {
  const format = new Intl.DateTimeFormat(locale, { weekday: style });
  // 4 January 1970 was a Sunday.
  return Array.from({ length: 7 }, (_, index) => format.format(new Date(1970, 0, 4 + index, 12)));
}
