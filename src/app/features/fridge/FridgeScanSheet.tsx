import { useState } from "react";
import { FridgePhotoFormat, FridgeScanEntry, FridgeScanPlan, KitchenItemSnapshot } from "../../../core";
import { useApp } from "../../AppContext";
import { Copy } from "../../design/copy";
import { FoodEmoji } from "../../design/food";
import { Icon } from "../../design/Icon";
import { NavigationStack } from "../../design/nav";
import { ActionRow, BackButton, BarButton, Button, FieldRow, Section, Sheet, SheetBar, SheetBody, SheetFooter } from "../../design/ui";
import { sortByExpiry } from "../../model/helpers";
import type { FoodItem } from "../../model/store";
import { AssistantButtons, canReadClipboard } from "../recipes/AssistantButtons";

/** Read photos, matched against the kitchen as it was when they were read. */
interface FridgeScanReview {
  plan: FridgeScanPlan;
  kitchen: KitchenItemSnapshot[];
  /** Food item ids by position in the snapshot the plan refers to. */
  itemIDs: string[];
}

const snapshotOf = (items: FoodItem[]): KitchenItemSnapshot[] =>
  items.map(
    (item) =>
      new KitchenItemSnapshot({
        name: item.name,
        quantity: item.quantity,
        unit: item.unit,
        location: item.location,
        isOpened: item.openedDate !== null,
        expiry: item.expiryDate,
      }),
  );

/**
 * Stock the kitchen from photos of the fridge, read by an assistant the user picks (the
 * same copy-and-paste way as receipts). The prompt carries what Fridgely already has, so
 * the reply matches foods to it; the review shows what's new, what changed and what
 * wasn't in the photos before anything changes.
 */
export function FridgeScanSheet({ onClose }: { onClose: () => void }) {
  const { data } = useApp();
  const [reply, setReply] = useState("");
  const [unreadable, setUnreadable] = useState(false);
  const [review, setReview] = useState<FridgeScanReview | null>(null);

  const items = sortByExpiry(data.foodItems);

  const read = () => {
    const lines = FridgePhotoFormat.parse(reply);
    if (!lines) {
      setUnreadable(true);
      return;
    }
    const kitchen = snapshotOf(items);
    setReview({ plan: new FridgeScanPlan(lines, kitchen), kitchen, itemIDs: items.map((item) => item.id) });
  };

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setReply(text);
        setUnreadable(false);
      }
    } catch {
      // The browser said no; the field still takes a normal paste.
    }
  };

  const pastePage = (
    <>
      <SheetBar title="Scan your fridge" leading={<BarButton onClick={onClose}>Cancel</BarButton>} />
      <SheetBody>
        <Section header="Send photos of your fridge to an assistant" footer={Copy.fridgeScanPromptHint(items.length)}>
          <AssistantButtons prompt={() => FridgePhotoFormat.prompt(snapshotOf(sortByExpiry(data.foodItems)))} />
        </Section>

        <Section header="Paste the reply" footer="You'll see what's new and what changed before anything in your kitchen changes.">
          <FieldRow
            label="Paste the reply here"
            multiline
            mono
            rows={8}
            value={reply}
            onChange={(text) => {
              setReply(text);
              setUnreadable(false);
            }}
            placeholder="Paste the reply here"
            autoCapitalize="none"
          />
          {canReadClipboard ? (
            <ActionRow icon="paste" onClick={paste}>
              Paste
            </ActionRow>
          ) : null}
          <ActionRow icon="textViewfinder" onClick={read} disabled={reply.trim() === ""}>
            Read the photos
          </ActionRow>
          {unreadable ? (
            <div className="row warning-text inline-label" role="alert">
              <Icon name="warning" size={18} />
              <span>That doesn't look like the fridge format. Copy the whole reply, from FRIDGELY FRIDGE to END.</span>
            </div>
          ) : null}
        </Section>
      </SheetBody>
    </>
  );

  return (
    <Sheet label="Scan your fridge" onClose={onClose}>
      <NavigationStack
        pages={[
          { id: "paste", content: pastePage },
          review && { id: "review", content: <FridgeScanReviewPage review={review} onDone={onClose} />, onBack: () => setReview(null) },
        ]}
      />
    </Sheet>
  );
}

/**
 * What the photos mean: foods to add, amounts to update, what's already right, and what
 * wasn't seen (kept unless ticked). Every change can be left out.
 */
function FridgeScanReviewPage({ review, onDone }: { review: FridgeScanReview; onDone: () => void }) {
  const { actions, store, toaster, now } = useApp();
  /** Changes the user left out, by entry. */
  const [excluded, setExcluded] = useState<Set<number>>(() => new Set());
  /** Foods not in the photos that the user says are gone, by kitchen position. */
  const [gone, setGone] = useState<Set<number>>(() => new Set());

  const entries = review.plan.entries.map((entry, index) => ({ entry, index }));
  const added = entries.filter(({ entry }) => entry.kind.kind === "new");
  const updates = entries.filter(({ entry }) => entry.kind.kind !== "new" && FridgeScanEntry.changesSomething(entry));
  const alreadyRight = entries.filter(({ entry }) => !FridgeScanEntry.changesSomething(entry));
  const changeCount = entries.filter(({ entry, index }) => !excluded.has(index) && FridgeScanEntry.changesSomething(entry)).length + gone.size;

  const toggled = (set: Set<number>, index: number) => {
    const next = new Set(set);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    return next;
  };

  /** "Freezer · Opened", "Fridgely had 3", "Looks opened". */
  const detail = (entry: FridgeScanEntry): string | null => {
    const parts: string[] = [];
    switch (entry.kind.kind) {
      case "new":
        if (entry.line.location && entry.line.location !== "fridge") parts.push(Copy.location(entry.line.location));
        if (entry.line.isOpened) parts.push("Opened");
        break;
      case "recount":
        if (entry.previousQuantity !== null) parts.push(`Fridgely had ${Copy.amount(entry.previousQuantity, entry.line.unit)}`);
        if (entry.opens.length > 0) parts.push("Looks opened");
        break;
      case "unchanged":
        if (entry.opens.length > 0) parts.push("Looks opened, so its date comes forward");
        break;
    }
    return parts.length > 0 ? parts.join(" · ") : null;
  };

  const toggleRow = (key: string, options: { on: boolean; name: string; detail: string | null; amount: string; hint: string; toggle: () => void }) => (
    <button key={key} type="button" className="row row-button" role="checkbox" aria-checked={options.on} onClick={options.toggle} title={options.hint}>
      <Icon name={options.on ? "checkCircle" : "circle"} size={22} className={options.on ? "ink-accent" : "secondary"} />
      <FoodEmoji name={options.name} size={24} />
      <span className="row-main">
        <span className={options.on ? "row-title" : "row-title is-muted"}>{options.name}</span>
        {options.detail ? <span className="row-caption">{options.detail}</span> : null}
      </span>
      <span className="shopping-amount">{options.amount}</span>
    </button>
  );

  const entryRow = ({ entry, index }: { entry: FridgeScanEntry; index: number }) => {
    const included = !excluded.has(index);
    return toggleRow(`entry-${index}`, {
      on: included,
      name: entry.line.name,
      detail: detail(entry),
      amount: Copy.amount(entry.line.quantity, entry.line.unit),
      hint: included ? "Leave it out" : "Include it",
      toggle: () => setExcluded(toggled(excluded, index)),
    });
  };

  const goneRow = (index: number) => {
    const food = review.kitchen[index];
    const isGone = gone.has(index);
    return toggleRow(`gone-${index}`, {
      on: isGone,
      name: food.name,
      detail: isGone ? "Gone: will be removed" : null,
      amount: Copy.amount(food.quantity, food.unit),
      hint: isGone ? "Keep it" : "Remove it",
      toggle: () => setGone(toggled(gone, index)),
    });
  };

  /** Adds the new foods, updates amounts, marks what looks opened and removes what's gone. */
  const apply = () => {
    store.change((data) => {
      const item = (position: number): FoodItem | null => {
        const id = review.itemIDs[position];
        return id ? data.foodItems.find((food) => food.id === id) ?? null : null;
      };
      const markOpened = (food: FoodItem) => {
        if (food.openedDate !== null) return;
        food.openedDate = now;
        actions.reestimate(food, false);
      };

      const removals: FoodItem[] = [];
      entries.forEach(({ entry, index }) => {
        if (excluded.has(index) || !FridgeScanEntry.changesSomething(entry)) return;
        if (entry.kind.kind === "new") {
          const line = entry.line;
          const food = actions.addFood(line.name, { location: line.location, quantity: line.quantity, unit: line.unit });
          if (food && line.isOpened) markOpened(food);
        } else if (entry.kind.kind === "recount") {
          for (const [position, quantity] of entry.kind.quantities) {
            const food = item(position);
            if (!food) continue;
            if (quantity > 0.0001) food.quantity = quantity;
            else removals.push(food);
          }
        }
        for (const position of entry.opens) {
          const food = item(position);
          if (food && !removals.includes(food)) markOpened(food);
        }
      });
      for (const position of gone) {
        const food = item(position);
        if (food) removals.push(food);
      }
      for (const food of new Set(removals)) actions.remove(food, null);
    });
    onDone();
    toaster.show("Fridge updated", "fridge");
  };

  return (
    <>
      <SheetBar title="Check the photos" leading={<BackButton />} />
      <SheetBody>
        {added.length > 0 ? (
          <Section header="New to your kitchen" footer="Dates are estimated as usual.">
            {added.map(entryRow)}
          </Section>
        ) : null}
        {updates.length > 0 ? <Section header="Updates">{updates.map(entryRow)}</Section> : null}
        {alreadyRight.length > 0 ? (
          <Section header="Already right">
            {alreadyRight.map(({ entry, index }) => (
              <div key={`right-${index}`} className="row secondary">
                <FoodEmoji name={entry.line.name} size={22} />
                <span className="row-main">
                  <span className="row-title">{entry.line.name}</span>
                </span>
                <span className="shopping-amount secondary">{Copy.amount(entry.line.quantity, entry.line.unit)}</span>
              </div>
            ))}
          </Section>
        ) : null}
        {review.plan.notSeen.length > 0 ? (
          <Section
            header="Not in the photos"
            footer="These stay unless you tick them, since a photo can miss what's at the back. Ticked ones are removed without counting as used or tossed."
          >
            {review.plan.notSeen.map(goneRow)}
          </Section>
        ) : null}
        {added.length === 0 && updates.length === 0 && review.plan.notSeen.length === 0 ? (
          <Section>
            <div className="row secondary">Your kitchen already matches the photos.</div>
          </Section>
        ) : null}
      </SheetBody>
      <SheetFooter>
        <Button variant="prominent" large wide icon="fridge" onClick={apply} disabled={changeCount === 0}>
          {Copy.fridgeUpdateCount(changeCount)}
        </Button>
      </SheetFooter>
    </>
  );
}
