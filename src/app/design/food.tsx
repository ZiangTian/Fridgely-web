import { Kitchen, type ExpiryStatus, type FoodCategory } from "../../core";
import { useApp } from "../AppContext";
import { Icon, type IconName } from "./Icon";

// MARK: - Status

/** Status symbols. Colour is never the only signal: every status also has text, and the urgent ones a symbol. */
export function statusIcon(status: ExpiryStatus): IconName {
  switch (status) {
    case "expired":
      return "exclamation";
    case "today":
      return "alarm";
    case "soon":
      return "clockFill";
    case "fresh":
      return "leaf";
  }
}

/** Text colour class for a status, readable on the canvas, rows and its badge. */
export const inkClass = (status: ExpiryStatus) => `ink-${status}`;

/** A compact capsule such as "Tomorrow" or "In 4 days", tinted by urgency. */
export function StatusBadge({ status, text }: { status: ExpiryStatus; text: string }) {
  return (
    <span className={`status-badge status-${status}`} aria-hidden="true">
      {status !== "fresh" ? <Icon name={statusIcon(status)} size={13} /> : null}
      {text}
    </span>
  );
}

export function locationIcon(location: "fridge" | "freezer" | "pantry"): IconName {
  return location === "fridge" ? "fridge" : location === "freezer" ? "snowflake" : "cabinet";
}

// MARK: - Food art

/** A food or dish emoji at a fixed size, so rows stay tidy. */
export function Emoji({ glyph, size = 26 }: { glyph: string; size?: number }) {
  return (
    <span className="emoji" style={{ fontSize: size, width: size * 1.2, height: size * 1.2 }} aria-hidden="true">
      {glyph}
    </span>
  );
}

/** A food's icon: the one the user picked for it, else Fridgely's. */
export function FoodEmoji({ name, category = "other", size = 26 }: { name: string; category?: FoodCategory; size?: number }) {
  const { preferences } = useApp();
  return <Emoji glyph={preferences.icon(name, category)} size={size} />;
}

const artTints = ["var(--tint-0)", "var(--tint-1)", "var(--tint-2)", "var(--tint-3)", "var(--tint-4)"];

/** A stable tint for a title (djb2 over its code points, like the iOS app). */
export function artTint(title: string): string {
  let hash = 5381;
  for (const char of title) {
    hash = (Math.imul(hash, 33) + (char.codePointAt(0) ?? 0)) >>> 0;
  }
  return artTints[hash % artTints.length];
}

/** A recipe's dish emoji on its own soft colour, the stand-in for a photo. */
export function DishTile({ title, size = 48 }: { title: string; size?: number }) {
  return (
    <span
      className="dish-tile"
      style={{ width: size, height: size, borderRadius: size * 0.28, background: artTint(title), fontSize: size * 0.55 }}
      aria-hidden="true"
    >
      {Kitchen.bundled.dishIcon(title)}
    </span>
  );
}

/** A food's icon as a button that opens the icon picker. */
export function IconButton({ name, category = "other", onClick }: { name: string; category?: FoodCategory; onClick: () => void }) {
  return (
    <button type="button" className="icon-button" onClick={onClick} aria-label="Change icon" title="Change icon">
      <FoodEmoji name={name} category={category} size={34} />
      <span className="icon-button-badge" aria-hidden="true">
        <Icon name="pencil" size={11} />
      </span>
    </button>
  );
}
