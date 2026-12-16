// Text helpers with the semantics the domain logic relies on: user-perceived characters
// (grapheme clusters), Unicode letter and number tests, accent and width folding, and
// trimming with the same character sets as the original rules.

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const plainAscii = /^[\x00-\x7F]*$/;

/**
 * Splits text into user-perceived characters, so "é" written as "e" plus a combining
 * accent, or a flag, counts as one character.
 */
export function characters(text: string): string[] {
  if (plainAscii.test(text) && !text.includes("\r\n")) return text.split("");
  return Array.from(graphemes.segment(text), (part) => part.segment);
}

/** The number of user-perceived characters. */
export function characterCount(text: string): number {
  if (plainAscii.test(text) && !text.includes("\r\n")) return text.length;
  return characters(text).length;
}

const letterPattern = /^\p{Alphabetic}/u;
// Numbers are digits and other numeric characters, plus the CJK and cuneiform ideographs
// that carry a numeric value ("四", "十", "百").
const numberPattern = /^(?:\p{N}|[\u{3405}\u{3483}\u{382a}\u{3b4d}\u{4e00}\u{4e03}\u{4e07}\u{4e09}\u{4e24}\u{4e5d}\u{4e8c}\u{4e94}\u{4e96}\u{4eac}\u{4ebf}\u{4ec0}\u{4edf}\u{4ee8}\u{4f0d}\u{4f70}\u{4fe9}\u{5006}\u{5104}\u{5146}\u{5169}\u{516b}\u{516d}\u{5341}\u{5343}\u{5344}\u{5345}\u{534c}\u{53c1}\u{53c2}\u{53c3}\u{53c4}\u{56db}\u{58f1}\u{58f9}\u{5e7a}\u{5efe}\u{5eff}\u{5f0c}\u{5f0d}\u{5f0e}\u{5f10}\u{62d0}\u{62fe}\u{634c}\u{67d2}\u{6d1e}\u{6f06}\u{7396}\u{767e}\u{7695}\u{79ed}\u{8086}\u{842c}\u{8cae}\u{8cb3}\u{8d30}\u{920e}\u{94a9}\u{9621}\u{9646}\u{964c}\u{9678}\u{96f6}\u{f96b}\u{f973}\u{f978}\u{f9b2}\u{f9d1}\u{f9d3}\u{f9fd}\u{12038}\u{12039}\u{12079}\u{12226}\u{1222b}\u{1230b}\u{1230d}\u{12399}\u{20001}\u{20064}\u{200e2}\u{20121}\u{2092a}\u{20983}\u{2098c}\u{2099c}\u{20aea}\u{20afd}\u{20b19}\u{22390}\u{22998}\u{23b1b}\u{2626d}\u{2f890}])/u;
const whitespacePattern = /^\p{White_Space}/u;
const uppercasePattern = /^\p{Uppercase}/u;
const casedPattern = /^\p{Cased}/u;

/** True when the character is a letter (judged by its first code point). */
export function isLetter(character: string): boolean {
  return letterPattern.test(character);
}

/** True when the character is a digit or another numeric character such as "½". */
export function isNumber(character: string): boolean {
  return numberPattern.test(character);
}

export function isWhitespace(character: string): boolean {
  return whitespacePattern.test(character);
}

/** True for uppercase letters, and for cased characters that uppercasing leaves unchanged. */
export function isUppercase(character: string): boolean {
  if (uppercasePattern.test(character)) return true;
  return casedPattern.test(character) && character.toUpperCase() === character;
}

/** Removes accents: "jalapeño" becomes "jalapeno". */
export function foldDiacritics(text: string): string {
  return text.normalize("NFD").replace(/\p{Mn}/gu, "").normalize("NFC");
}

/** Maps full-width and half-width forms to their ordinary equivalents. */
export function foldWidth(text: string): string {
  return text.replace(/[　！-￮]/g, (character) => character.normalize("NFKC"));
}

const leadingWhitespace = /^[\t\p{Zs}]+/u;
const trailingWhitespace = /[\t\p{Zs}]+$/u;
const leadingWhitespaceAndNewlines = /^[\t-\r\x85\p{Z}]+/u;
const trailingWhitespaceAndNewlines = /[\t-\r\x85\p{Z}]+$/u;

/** Trims spaces and tabs from both ends, leaving line breaks. */
export function trimWhitespace(text: string): string {
  return text.replace(leadingWhitespace, "").replace(trailingWhitespace, "");
}

/** Trims spaces, tabs and line breaks from both ends. */
export function trimWhitespaceAndNewlines(text: string): string {
  return text.replace(leadingWhitespaceAndNewlines, "").replace(trailingWhitespaceAndNewlines, "");
}

/** Trims any of the characters in `set` from both ends. */
export function trimCharacters(text: string, set: string): string {
  const members = new Set(set);
  const points = Array.from(text);
  let start = 0;
  let end = points.length;
  while (start < end && members.has(points[start])) start += 1;
  while (end > start && members.has(points[end - 1])) end -= 1;
  return points.slice(start, end).join("");
}

/** Trims everything that isn't a letter (or a mark on one) from both ends. */
export function trimNonLetters(text: string): string {
  return text.replace(/^[^\p{L}\p{M}]+/u, "").replace(/[^\p{L}\p{M}]+$/u, "");
}

const standardCollator = new Intl.Collator(undefined, { numeric: true });

/**
 * Orders names the way a file browser does: ignoring case first, and reading digits as
 * numbers ("Carrot 2" before "Carrot 10"). Negative when `lhs` comes first.
 */
export function localizedStandardCompare(lhs: string, rhs: string): number {
  return standardCollator.compare(lhs, rhs);
}

/** Rounds to the nearest whole number, halves away from zero (2.5 is 3, -2.5 is -3). */
export function roundHalfAwayFromZero(value: number): number {
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

const decimalNumber = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

/** Reads a plain decimal number. Null for anything else, including "" and "1½". */
export function parseDecimal(text: string): number | null {
  return decimalNumber.test(text) ? Number(text) : null;
}
