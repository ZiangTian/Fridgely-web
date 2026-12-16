import { Cuisine, CuisineCases } from "../domain/FoodTypes";
import {
  characters,
  roundHalfAwayFromZero,
  trimCharacters,
  trimNonLetters,
  trimWhitespace,
  trimWhitespaceAndNewlines,
} from "../strings";

/** A recipe read from text pasted back from an assistant (see `AssistantRecipeFormat`). */
export interface RecipeTextImport {
  title: string;
  cuisine: Cuisine | null;
  /** Null when the text didn't say. */
  servings: number | null;
  isSmallMeal: boolean | null;
  sourceURL: string | null;
  ingredients: string[];
  /** Per serving, as estimated by the assistant. */
  caloriesPerServing: number | null;
  proteinPerServing: number | null;
}

type Field = "title" | "cuisine" | "serves" | "smallMeal" | "calories" | "protein" | "source" | "ingredients";

const labels = new Map<string, Field>([
  ["title", "title"], ["name", "title"], ["recipe", "title"],
  ["cuisine", "cuisine"],
  ["serves", "serves"], ["servings", "serves"], ["yield", "serves"], ["portions", "serves"],
  ["small meal", "smallMeal"], ["smallmeal", "smallMeal"],
  ["calories per serving", "calories"], ["calories", "calories"], ["kcal", "calories"], ["energy", "calories"],
  ["protein per serving", "protein"], ["protein", "protein"],
  ["source", "source"], ["link", "source"], ["url", "source"],
  ["ingredients", "ingredients"],
]);

const marker = "FRIDGELY RECIPE";

/**
 * The copy-and-paste import: Fridgely never calls a model itself. The person copies
 * `prompt(link)` into an assistant of their choice along with a link or screenshot,
 * and pastes the reply back; `parse(text)` reads it. The prompt asks only for a
 * transcription of the ingredients, never for cooking steps or invented recipes.
 */
export const AssistantRecipeFormat = {
  /** The first line of the block the assistant is asked to fill in. */
  marker,

  /**
   * The prompt to copy. `link` is included when the person has one; otherwise the
   * prompt says a screenshot is attached.
   */
  prompt(link: string | null | undefined): string {
    const cuisines = CuisineCases.map((cuisine) => Cuisine.englishName(cuisine)).join(", ");
    const trimmedLink = link === null || link === undefined ? "" : trimWhitespaceAndNewlines(link);
    const source =
      trimmedLink.length === 0 ? "The recipe is in the screenshot I'm attaching." : `The recipe is here: ${trimmedLink}`;
    return [
      "I'm saving a recipe in my cooking app. Read the recipe I'm sharing and copy it into the exact format at the end so the app can read it.",
      "",
      "Only transcribe what the recipe says. Don't invent, swap or add ingredients, and leave out the cooking steps.",
      "",
      "Rules:",
      "- Reply with one code block that contains only the filled-in format, and nothing before or after it.",
      "- Keep every label exactly as written, in English, each on its own line.",
      "- Title: the recipe's name.",
      `- Cuisine: exactly one of ${cuisines}.`,
      "- Serves: one whole number, how many people or portions it makes. For a range, use the smaller number.",
      "- Small meal: yes for a snack, drink, smoothie, toast or anything light and quick; otherwise no.",
      "- Calories per serving: one whole number of kcal in a single serving. Use the recipe's figure if it gives one, otherwise estimate it from the ingredients and servings.",
      "- Protein per serving: one whole number of grams of protein in a single serving, from the recipe or estimated the same way.",
      "- Source: the recipe's web address if you have it, otherwise leave it empty.",
      '- Ingredients: one per line starting with "- ", amount and unit first, worded as the recipe words them (for example "- 200 g spaghetti" or "- 1 tbsp olive oil"). Skip section headings and equipment.',
      "- End with the line END.",
      "",
      marker,
      "Title:",
      "Cuisine:",
      "Serves:",
      "Small meal:",
      "Calories per serving:",
      "Protein per serving:",
      "Source:",
      "Ingredients:",
      "-",
      "END",
      "",
      source,
    ].join("\n");
  },

  /**
   * Reads the block back. Tolerates what assistants tend to add: code fences, bold
   * labels, other bullet styles, a missing END, chatter before or after. Returns null
   * without a title and at least one ingredient.
   */
  parse(text: string): RecipeTextImport | null {
    let lines = text.replaceAll("\r\n", "\n").replaceAll("\r", "\n").split("\n");
    const start = lines.findIndex((line) => clean(line).toUpperCase().includes(marker));
    if (start >= 0) lines = lines.slice(start + 1);

    let title = "";
    let cuisine: Cuisine | null = null;
    let servings: number | null = null;
    let isSmallMeal: boolean | null = null;
    let sourceURL: string | null = null;
    let calories: number | null = null;
    let protein: number | null = null;
    const ingredients: string[] = [];
    let inIngredients = false;
    let sawField = false;

    for (const raw of lines) {
      const line = clean(raw);
      // An opening fence comes before the fields; a closing one ends the block.
      if (line.startsWith("```")) {
        if (sawField) break;
        continue;
      }
      if (line.toUpperCase() === "END") break;
      if (line.length === 0) continue;

      const pair = labelled(line);
      if (pair !== null) {
        const [field, value] = pair;
        sawField = true;
        inIngredients = field === "ingredients";
        switch (field) {
          case "title":
            title = value;
            break;
          case "cuisine":
            cuisine = value.length === 0 ? null : Cuisine.fromText(value);
            break;
          case "serves":
            servings = firstNumber(value);
            break;
          case "smallMeal":
            isSmallMeal = yesOrNo(value);
            break;
          case "calories": {
            const amount = AssistantRecipeFormat.decimal(value);
            calories = amount === null ? null : Math.trunc(roundHalfAwayFromZero(amount));
            break;
          }
          case "protein":
            protein = AssistantRecipeFormat.decimal(value);
            break;
          case "source":
            sourceURL = webAddress(value);
            break;
          case "ingredients":
            for (const part of value.split(";")) {
              if (part.length === 0) continue;
              const item = ingredient(part);
              if (item !== null) ingredients.push(item);
            }
            break;
        }
        continue;
      }
      if (inIngredients) {
        const item = ingredient(line);
        if (item !== null) ingredients.push(item);
      }
    }

    const cleanTitle = trimWhitespace(title);
    if (cleanTitle.length === 0 || ingredients.length === 0) return null;
    return {
      title: cleanTitle,
      cuisine,
      servings,
      isSmallMeal,
      sourceURL,
      ingredients,
      caloriesPerServing: calories,
      proteinPerServing: protein,
    };
  },

  /** The first number in the text, decimals allowed ("about 520 kcal", "32.5 g"). */
  decimal(text: string): number | null {
    // Thousands separators first ("1,200" is 1200), then a decimal comma or point.
    const plain = text.replace(/(\d),(\d{3})(?!\d)/g, "$1$2");
    const match = /\d+(?:[.,]\d+)?/.exec(plain);
    if (match === null) return null;
    return Number(match[0].replace(",", "."));
  },
} as const;

/** Trims and drops markdown decoration: bold, headings, inline code. */
function clean(line: string): string {
  let text = trimWhitespace(line);
  if (text.startsWith("```")) return text;
  text = text.replaceAll("**", "").replaceAll("__", "");
  text = text.replaceAll("`", "");
  while (text.startsWith("#")) text = text.slice(1);
  return trimWhitespace(text);
}

/** "Title: Shakshuka" -> ["title", "Shakshuka"]; null for anything that isn't a known label. */
function labelled(line: string): [Field, string] | null {
  const ascii = line.indexOf(":");
  const fullWidth = line.indexOf("：");
  const colon = ascii < 0 ? fullWidth : fullWidth < 0 ? ascii : Math.min(ascii, fullWidth);
  if (colon < 0) return null;
  const label = trimCharacters(line.slice(0, colon), " -*•").toLowerCase();
  const field = labels.get(label);
  if (field === undefined) return null;
  const value = trimWhitespace(line.slice(colon + 1));
  return [field, value];
}

const bullets = new Set(["-", "*", "•", "–", "—", "·"]);

/** An ingredient line without its bullet or number; null for headings and blanks. */
function ingredient(line: string): string | null {
  let text = trimWhitespace(line);
  const chars = characters(text);
  if (chars.length > 0 && bullets.has(chars[0])) {
    text = chars.slice(1).join("");
  } else {
    text = text.replace(/^\d+[.)]\s+/, "");
  }
  text = trimWhitespace(text);
  if (text.length === 0 || text.endsWith(":")) return null;
  return text;
}

const maxInt64 = 9223372036854775807n;

function firstNumber(text: string): number | null {
  const match = /\d+/.exec(text);
  if (match === null) return null;
  // Numbers too large for a 64-bit integer don't count.
  if (BigInt(match[0]) > maxInt64) return null;
  return Math.min(Math.max(Number(match[0]), 1), 99);
}

function yesOrNo(text: string): boolean | null {
  const word = trimNonLetters(text.toLowerCase());
  if (["yes", "y", "true"].includes(word)) return true;
  if (["no", "n", "false"].includes(word)) return false;
  return null;
}

function webAddress(text: string): string | null {
  const match = /https?:\/\/\S+/.exec(text);
  if (match === null) return null;
  const address = trimCharacters(match[0], ")>].,");
  try {
    new URL(address);
    return address;
  } catch {
    return null;
  }
}
