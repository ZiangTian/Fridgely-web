import type {
  Cuisine,
  ExpiryCalculator,
  FoodCategory,
  InventoryItem,
  ItemUnit,
  MealPrepStorage,
  PickReason,
  QuantityNudge,
  QuantityScaler,
  RelativeExpiry,
  StorageLocation,
  UseTodayPlan,
} from "../../core";
import { calendarDaysBetween } from "../../core";

/**
 * All user-facing wording built from domain values, in one place.
 * Tone: short, warm, plain. Never guilt.
 */

// MARK: - Helpers

/** "1 item", "3 items". */
export function plural(count: number, one: string, other: string): string {
  return `${count} ${count === 1 ? one : other}`;
}

const listFormatter = typeof Intl !== "undefined" && "ListFormat" in Intl ? new Intl.ListFormat("en", { style: "long", type: "conjunction" }) : null;

/** "a and b", "a, b, and c", like the system list formatter. */
export function joinList(parts: string[]): string {
  if (listFormatter) return listFormatter.format(parts);
  if (parts.length <= 1) return parts.join("");
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}

/** Up to two decimals, no grouping: "2", "0.5", "1.25". */
export function formatNumber(value: number, maxFraction = 2): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: maxFraction, useGrouping: false }).format(value);
}

const weekdayShort = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const monthDay = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const longDate = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" });
const mediumDate = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" });

export const formatLongDate = (date: Date) => longDate.format(date);
export const formatMediumDate = (date: Date) => mediumDate.format(date);

function currencyCode(): string {
  try {
    const region = new Intl.Locale(navigator.language).maximize().region;
    const byRegion: Record<string, string> = {
      US: "USD", CA: "CAD", GB: "GBP", AU: "AUD", NZ: "NZD", IE: "EUR", DE: "EUR", FR: "EUR", ES: "EUR", IT: "EUR",
      NL: "EUR", BE: "EUR", AT: "EUR", PT: "EUR", FI: "EUR", GR: "EUR", JP: "JPY", CN: "CNY", HK: "HKD", TW: "TWD",
      KR: "KRW", SG: "SGD", IN: "INR", CH: "CHF", SE: "SEK", NO: "NOK", DK: "DKK", MX: "MXN", BR: "BRL", ZA: "ZAR",
    };
    return (region && byRegion[region]) || "USD";
  } catch {
    return "USD";
  }
}

const currency = new Intl.NumberFormat(undefined, { style: "currency", currency: currencyCode() });

export const currencySymbol = (() => {
  const part = currency.formatToParts(0).find((p) => p.type === "currency");
  return part?.value ?? "$";
})();

export function lowercasedFirst(text: string): string {
  if (text === "") return text;
  return text[0].toLowerCase() + text.slice(1);
}

// MARK: - Expiry

const clockTime = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

/** "just now", "5 minutes ago", "today at 9:41", "yesterday at 18:02", "on Dec 14". */
export function syncedAgo(when: Date, now: Date): string {
  const seconds = Math.max(0, (now.getTime() - when.getTime()) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${plural(Math.floor(seconds / 60), "minute", "minutes")} ago`;
  const days = calendarDaysBetween(when, now);
  if (days === 0) return `today at ${clockTime.format(when)}`;
  if (days === 1) return `yesterday at ${clockTime.format(when)}`;
  return `on ${formatMediumDate(when)}`;
}

export const Copy = {
  relative(relative: RelativeExpiry): string {
    switch (relative.kind) {
      case "expired":
        return relative.daysAgo === 1 ? "Expired yesterday" : `Expired ${plural(relative.daysAgo, "day", "days")} ago`;
      case "today":
        return "Today";
      case "tomorrow":
        return "Tomorrow";
      case "days":
        return `In ${plural(relative.days, "day", "days")}`;
      case "weeks":
        return `In ${plural(relative.weeks, "week", "weeks")}`;
      case "months":
        return `In ${plural(relative.months, "month", "months")}`;
    }
  },

  /** Badges: "Today", "2 days". */
  badge(relative: RelativeExpiry): string {
    switch (relative.kind) {
      case "expired":
        return "Past date";
      case "today":
        return "Today";
      case "tomorrow":
        return "Tomorrow";
      case "days":
        return plural(relative.days, "day", "days");
      case "weeks":
        return plural(relative.weeks, "week", "weeks");
      case "months":
        return plural(relative.months, "month", "months");
    }
  },

  itemCount: (count: number) => plural(count, "item", "items"),
  restoreRecipes: (count: number) => `Add ${count} built-in ${count === 1 ? "recipe" : "recipes"} back`,
  showHiddenFoods: (count: number) => `Show ${count} deleted ${count === 1 ? "food" : "foods"} again`,
  recipeCount: (count: number) => plural(count, "recipe", "recipes"),
  ingredientCount: (count: number) => plural(count, "ingredient", "ingredients"),

  /**
   * "Use by ~ Fri" for the coming week, "Use by ~ Dec 28" beyond it. The tilde keeps it
   * honest: these are estimates.
   */
  useBy(date: Date, now: Date): string {
    const days = calendarDaysBetween(now, date);
    const formatted = days >= 0 && days <= 6 ? weekdayShort.format(date) : monthDay.format(date);
    return `Use by ~ ${formatted}`;
  },

  accessibilityExpiry(name: string, relative: RelativeExpiry): string {
    switch (relative.kind) {
      case "expired":
        return relative.daysAgo === 1 ? `${name}, expired yesterday` : `${name}, expired ${plural(relative.daysAgo, "day", "days")} ago`;
      case "today":
        return `${name}, expires today`;
      case "tomorrow":
        return `${name}, expires tomorrow`;
      case "days":
        return `${name}, expires in ${plural(relative.days, "day", "days")}`;
      case "weeks":
        return `${name}, expires in ${plural(relative.weeks, "week", "weeks")}`;
      case "months":
        return `${name}, expires in ${plural(relative.months, "month", "months")}`;
    }
  },

  // MARK: Today

  /** One plain line explaining why an item is suggested. */
  reason(reason: PickReason): string {
    switch (reason.kind) {
      case "pastDate":
        return reason.risky ? "Past its date. When in doubt, throw it out." : "Past its date. Check it before using.";
      case "expiresToday":
        return "Expires today";
      case "expiresTomorrow":
        return "Expires tomorrow";
      case "expiresIn":
        return `Expires in ${plural(reason.days, "day", "days")}`;
      case "oldest":
        if (reason.days === 0) return "Added today";
        if (reason.days === 1) return "In your kitchen since yesterday";
        return `In your kitchen for ${plural(reason.days, "day", "days")}`;
    }
  },

  /** The one-sentence answer at the top of Today, said the way a thoughtful roommate would. */
  headline(plan: UseTodayPlan): { title: string; subtitle: string | null } {
    const noPressure = "Some ideas below. No pressure, make what feels right.";
    switch (plan.kind) {
      case "empty":
        return { title: "Your fridge is empty", subtitle: null };
      case "relaxed": {
        const pick = plan.picks[0];
        if (!pick) return { title: "Nothing is expiring soon", subtitle: null };
        return {
          title: "Nothing is expiring soon",
          subtitle: `Longest in your kitchen: ${Copy.sentenceName(pick.item.name)}. Maybe tonight?`,
        };
      }
      case "urgent": {
        const today = plan.picks.filter((p) => p.status === "today" || (p.status === "expired" && p.isCookable));
        const soon = plan.picks.filter((p) => p.status === "soon");
        if (today.length > 0) {
          return { title: `Hey, ${Copy.theList(today.map((p) => p.item.name))} should go today.`, subtitle: noPressure };
        }
        const first = soon[0];
        if (first) {
          const names = Copy.theList(soon.filter((p) => p.daysLeft === first.daysLeft).map((p) => p.item.name));
          const title =
            first.daysLeft <= 1
              ? `Hey, ${names} should go by tomorrow.`
              : `Hey, ${names} should go in the next ${plural(first.daysLeft, "day", "days")}.`;
          return { title, subtitle: noPressure };
        }
        return { title: "Check what's past its date", subtitle: "When in doubt, throw it out." };
      }
    }
  },

  /** "the spinach", "the spinach and yogurt", "the spinach, yogurt and 2 more". */
  theList(names: string[], limit = 2): string {
    const shown = names.slice(0, limit).map(Copy.sentenceName);
    const extra = names.length - shown.length;
    const list = extra > 0 ? joinList([...shown, `${extra} more`]) : joinList(shown);
    return `the ${list}`;
  },

  // MARK: Names

  /** Lowercases the first letter for use mid-sentence, keeping proper words and acronyms. */
  sentenceName(name: string): string {
    const firstWord = name.split(" ").filter(Boolean)[0] ?? name;
    if (properWords.has(firstWord.toLowerCase())) return name;
    const letters = Array.from(firstWord).filter((c) => /\p{L}/u.test(c));
    if (letters.length > 1 && letters.every((c) => c === c.toUpperCase() && c !== c.toLowerCase())) return name;
    if (name === "") return name;
    return name[0].toLowerCase() + name.slice(1);
  },

  list(names: string[]): string {
    return joinList(names.map(Copy.sentenceName));
  },

  // MARK: Recipes

  needs(names: string[]): string {
    return names.length === 0 ? "You have everything" : `You need ${Copy.list(names)}`;
  },

  /** "Uses 1 handful baby spinach and 30 g feta": amounts already scaled. */
  usesAmounts(parts: string[]): string {
    return `Uses ${joinList(parts)}`;
  },

  needsAmounts(parts: string[]): string {
    return parts.length === 0 ? "You have everything" : `You need ${joinList(parts)}`;
  },

  /**
   * A recipe line cut to its amount and food: "2 cloves garlic, minced" -> "2 cloves garlic".
   * The amount and its unit never break across lines.
   */
  shortIngredient(line: string, fallback: string, scaler: QuantityScaler): string {
    const head = line.split(/[,;(]/).filter((part) => part.length > 0)[0] ?? line;
    const trimmed = head.trim();
    if (trimmed === "") return Copy.sentenceName(fallback);
    const amount = scaler.leadingAmount(trimmed);
    if (!amount) return Copy.sentenceName(trimmed);
    const quantity = amount.text.replace(/ /g, " ");
    return amount.rest === "" ? quantity : `${quantity} ${amount.rest}`;
  },

  receiptPromptHint(listCount: number): string {
    const list =
      listCount === 0
        ? "Your list is empty, so everything on the receipt goes into the kitchen."
        : `The prompt includes your shopping list (${plural(listCount, "item", "items")}), so the assistant can tick off what you bought.`;
    return `${list} Paste it into the assistant, attach your receipt or order screenshot, then copy the whole reply.`;
  },

  putAwayCount(count: number): string {
    return count === 1 ? "Put 1 item away" : `Put ${count} items away`;
  },

  fridgeScanPromptHint(itemCount: number): string {
    const kitchen =
      itemCount === 0
        ? "Your kitchen is empty, so everything in the photos is added."
        : `The prompt includes what's in your kitchen (${plural(itemCount, "item", "items")}), so the assistant can match what it sees.`;
    return `Take a photo of each shelf, the door and the drawers. ${kitchen} Paste it into the assistant, attach the photos, then copy the whole reply.`;
  },

  fridgeUpdateCount(count: number): string {
    if (count === 0) return "Nothing to update";
    return count === 1 ? "Make 1 change" : `Make ${count} changes`;
  },

  /** "$3.49" in the user's currency. */
  price(value: number): string {
    return currency.format(value);
  },

  /** "520 kcal · 32 g protein", or null when neither is known. */
  nutrition(calories: number | null, protein: number | null, factor = 1): string | null {
    const parts: string[] = [];
    if (calories != null) {
      const total = Math.round(calories * factor);
      parts.push(`${new Intl.NumberFormat().format(total)} kcal`);
    }
    if (protein != null) {
      parts.push(`${Math.round(protein * factor)} g protein`);
    }
    return parts.length === 0 ? null : parts.join(" · ");
  },

  /** "1 serving", "4 servings". */
  servingCount(count: number): string {
    return plural(count, "serving", "servings");
  },

  /** What the original recipe makes, under the servings stepper. */
  recipeServes(servings: number, origin: "starter" | "saved"): string {
    const serves = `The recipe serves ${servings}. Amounts below are scaled to match.`;
    return origin === "starter" ? serves : `${serves} Saved on this device, so it works offline.`;
  },

  servingsNote(target: number, original: number, mealPrep: boolean): string {
    if (mealPrep) {
      return target === original ? plural(target, "meal", "meals") : `Scaled to ${target} meals from ${plural(original, "serving", "servings")}`;
    }
    return original === 1 ? "One serving" : `Scaled to 1 serving from ${original}`;
  },

  // MARK: Shopping

  alreadyHave(item: InventoryItem, now: Date, calculator: ExpiryCalculator): string {
    const relative = calculator.relative(item.expiry, now);
    const name = Copy.sentenceName(item.name);
    switch (relative.kind) {
      case "expired":
        return `You have ${name}, past its date`;
      case "today":
        return `You have ${name}, expires today`;
      case "tomorrow":
        return `You have ${name}, expires tomorrow`;
      default:
        return `You have ${name}, ${lowercasedFirst(Copy.useBy(item.expiry, now))}`;
    }
  },

  nudge(nudge: QuantityNudge): string {
    const keeps = `Keeps about ${plural(nudge.keepsDays, "day", "days")}.`;
    if (!nudge.isCookingIngredient) return `${keeps} A smaller pack may be enough.`;
    const plan = nudge.meals === 1 ? "Plan it for 1 meal." : `Plan ${nudge.meals} meals with it.`;
    return `${keeps} ${plan}`;
  },

  restockHint(): string {
    return "You used these up recently.";
  },

  // MARK: Labels

  location(location: StorageLocation): string {
    switch (location) {
      case "fridge":
        return "Fridge";
      case "freezer":
        return "Freezer";
      case "pantry":
        return "Pantry";
    }
  },

  cuisine(cuisine: Cuisine): string {
    const names: Record<Cuisine, string> = {
      chinese: "Chinese",
      japanese: "Japanese",
      korean: "Korean",
      southeast_asian: "Southeast Asian",
      indian: "Indian",
      middle_eastern: "Middle Eastern",
      mediterranean: "Mediterranean",
      italian: "Italian",
      french: "French",
      mexican: "Mexican",
      american: "American",
      british: "British",
      other: "Other",
    };
    return names[cuisine] ?? "Other";
  },

  /** Titles for the sections of the fridge guide. */
  guideSection(id: string): string {
    switch (id) {
      case "produce":
        return "Fruit and vegetables";
      case "dairy":
        return "Dairy and eggs";
      case "meat":
        return "Meat and fish";
      case "leftovers":
        return "Cooked food";
      default:
        return "Other";
    }
  },

  /** A keeping time in the unit people think in: "6 days", "3 weeks", "6 months". */
  keepingTime(days: number): string {
    if (days >= 60) return plural(Math.floor(days / 30), "month", "months");
    if (days >= 14) return plural(Math.floor(days / 7), "week", "weeks");
    return plural(days, "day", "days");
  },

  /** "Have the yogurt as it is", or "Drink the milk" for drinks. */
  eatAsIs(name: string, category: FoodCategory): string {
    const lowered = Copy.sentenceName(name);
    const isDrink = category === "drinks" || ["milk", "kefir", "juice", "smoothie"].some((word) => lowered.includes(word));
    return isDrink ? `Drink the ${lowered}` : `Have the ${lowered} as it is`;
  },

  /** Titles for the sections of the icon library. */
  iconSection(id: string): string {
    const titles: Record<string, string> = {
      fruit: "Fruit",
      vegetables: "Vegetables",
      herbs: "Herbs and greens",
      grains: "Bread and grains",
      dairy: "Dairy and eggs",
      meat: "Meat",
      seafood: "Fish and seafood",
      meals: "Meals and leftovers",
      pantry: "Pantry",
      sweets: "Sweets and snacks",
      drinks: "Drinks",
    };
    return titles[id] ?? "Other";
  },

  mealPrepStorage(storage: MealPrepStorage): string {
    switch (storage) {
      case "fridge2":
        return "Fridge, 2 days";
      case "fridge3":
        return "Fridge, 3 days";
      case "fridge4":
        return "Fridge, 4 days";
      case "freezer":
        return "Freezer, up to 3 months";
    }
  },

  unit(unit: ItemUnit): string {
    const names: Record<ItemUnit, string> = { count: "pcs", g: "g", kg: "kg", ml: "ml", l: "L", oz: "oz", lb: "lb", pack: "pack" };
    return names[unit] ?? unit;
  },

  /** How much to buy: "2", "500 g", "1 pack". */
  amount(quantity: number, unit: ItemUnit): string {
    const number = formatNumber(quantity);
    return unit === "count" ? number : `${number} ${Copy.unit(unit)}`;
  },

  /** "500 g", "2 pcs"; null for a single item, which needs no label. */
  quantity(quantity: number, unit: ItemUnit): string | null {
    if (unit === "count" && quantity === 1) return null;
    const number = formatNumber(quantity);
    return unit === "count" ? number : `${number} ${Copy.unit(unit)}`;
  },
};

const properWords = new Set([
  "greek", "brussels", "dijon", "swiss", "italian", "french", "thai", "cajun", "worcestershire", "parmesan",
  "mexican", "chinese", "japanese", "korean", "indian", "spanish", "english", "parma", "parmigiano", "romano",
  "manchego", "gruyere", "gruyère", "camembert", "brie", "cheddar", "gouda", "emmental", "sriracha", "tabasco",
]);
