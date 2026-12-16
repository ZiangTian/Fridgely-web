import { useState } from "react";
import { Kitchen, ReceiptFormat, ShoppingAdvisor, type ReceiptPlan, type ShoppingListSnapshot } from "../../../core";
import { useApp } from "../../AppContext";
import { Copy, formatNumber } from "../../design/copy";
import { FoodEmoji } from "../../design/food";
import { Icon } from "../../design/Icon";
import { ActionRow, BackButton, BarButton, Button, FieldRow, LabeledRow, Section, Sheet, SheetBar, SheetBody, SheetFooter } from "../../design/ui";
import { AssistantButtons, canReadClipboard } from "../recipes/AssistantButtons";

/** A read receipt, matched against the list as it was when it was read. */
interface ReceiptReview {
  plan: ReceiptPlan;
  /** Shopping item ids by position in the snapshot the plan refers to. */
  listIDs: string[];
  listNames: string[];
}

/**
 * The third way groceries reach the kitchen: from a receipt or order screenshot, read by an
 * assistant the user picks. The prompt carries a snapshot of the shopping list so the reply
 * says which list items were bought; anything else goes straight to the kitchen. Nothing
 * changes until the user has reviewed the result.
 */
export function ReceiptImportSheet({ onClose }: { onClose: () => void }) {
  const { data } = useApp();
  const [reply, setReply] = useState("");
  const [unreadable, setUnreadable] = useState(false);
  const [review, setReview] = useState<ReceiptReview | null>(null);

  const list = [...data.shoppingItems].sort((a, b) => a.dateAdded.getTime() - b.dateAdded.getTime());
  const snapshotList = (): ShoppingListSnapshot[] =>
    list.map((item) => ({ name: item.name, quantity: item.quantity > 0 ? item.quantity : null, unit: item.unit, note: item.note }));

  const read = () => {
    const receipt = ReceiptFormat.parse(reply);
    if (!receipt) {
      setUnreadable(true);
      return;
    }
    const plan = new ShoppingAdvisor(Kitchen.bundled).reconcile(receipt, snapshotList());
    setReview({ plan, listIDs: list.map((item) => item.id), listNames: list.map((item) => item.name) });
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

  return (
    <Sheet label="Add from a receipt" onClose={onClose}>
      {review ? (
        <ReceiptReviewPage review={review} onBack={() => setReview(null)} onDone={onClose} />
      ) : (
        <>
          <SheetBar title="Add from a receipt" leading={<BarButton onClick={onClose}>Cancel</BarButton>} />
          <SheetBody>
            <Section header="Send your receipt to an assistant" footer={Copy.receiptPromptHint(list.length)}>
              <AssistantButtons prompt={() => ReceiptFormat.prompt(snapshotList())} />
            </Section>

            <Section header="Paste the reply" footer="You'll see what goes into the kitchen and what comes off your list before anything changes.">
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
              <ActionRow icon="docSearch" onClick={read} disabled={reply.trim() === ""}>
                Read the receipt
              </ActionRow>
              {unreadable ? (
                <div className="row warning-text inline-label" role="alert">
                  <Icon name="warning" size={18} />
                  <span>That doesn't look like the receipt format. Copy the whole reply, from FRIDGELY RECEIPT to END.</span>
                </div>
              ) : null}
            </Section>
          </SheetBody>
        </>
      )}
    </Sheet>
  );
}

/**
 * What the receipt means: foods for the kitchen (from the list, or extra) and what's left
 * on the list. Every line can be left out before putting things away.
 */
function ReceiptReviewPage({ review, onBack, onDone }: { review: ReceiptReview; onBack: () => void; onDone: () => void }) {
  const { actions, store, toaster } = useApp();
  const [excluded, setExcluded] = useState<Set<number>>(() => new Set());

  const additions = review.plan.additions.map((addition, index) => ({ addition, index }));
  const fromList = additions.filter(({ addition }) => addition.listIndex != null);
  const extra = additions.filter(({ addition }) => addition.listIndex == null);
  const includedCount = additions.filter(({ index }) => !excluded.has(index)).length;
  const prices = additions.filter(({ index }) => !excluded.has(index)).map(({ addition }) => addition.line.price).filter((price): price is number => price != null);
  const total = prices.length === 0 ? null : prices.reduce((sum, price) => sum + price, 0);

  const toggle = (index: number) => {
    const next = new Set(excluded);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    setExcluded(next);
  };

  /** "Comes off your list" or "1 still on your list" for foods bought from the list. */
  const listNote = (addition: ReceiptPlan["additions"][number]): string | null => {
    const index = addition.listIndex;
    if (index == null) return null;
    const change = review.plan.listChanges.find((c) => c.listIndex === index);
    if (!change) return null;
    const name = review.listNames[index];
    // Name the list item only when the receipt calls it something else.
    const sameName = name.toLowerCase() === addition.line.name.toLowerCase();
    if (change.remaining == null) return sameName ? "Comes off your list" : `Comes off your list (${name})`;
    const remaining = formatNumber(change.remaining);
    return sameName ? `${remaining} still on your list` : `${remaining} still on your list (${name})`;
  };

  /** Puts the chosen foods away and updates the list for the ones bought from it. */
  const apply = () => {
    let count = 0;
    store.change((data) => {
      const boughtFromList = new Set<number>();
      for (const { addition, index } of additions) {
        if (excluded.has(index)) continue;
        const line = addition.line;
        if (actions.addFood(line.name, { quantity: line.quantity, unit: line.unit, price: line.price })) count += 1;
        if (addition.listIndex != null) boughtFromList.add(addition.listIndex);
      }
      for (const change of review.plan.listChanges) {
        if (!boughtFromList.has(change.listIndex)) continue;
        const id = review.listIDs[change.listIndex];
        const item = data.shoppingItems.find((other) => other.id === id);
        if (!item) continue;
        if (change.remaining != null) item.quantity = change.remaining;
        else data.shoppingItems = data.shoppingItems.filter((other) => other.id !== id);
      }
    });
    onDone();
    toaster.show(count === 1 ? "1 item put away" : `${count} items put away`, "fridge");
  };

  const row = ({ addition, index }: { addition: ReceiptPlan["additions"][number]; index: number }) => {
    const line = addition.line;
    const included = !excluded.has(index);
    const note = listNote(addition);
    return (
      <button
        key={index}
        type="button"
        className="row row-button"
        role="checkbox"
        aria-checked={included}
        onClick={() => toggle(index)}
        title={included ? "Leave it out" : "Put it away too"}
      >
        <Icon name={included ? "checkCircle" : "circle"} size={22} className={included ? "ink-accent" : "secondary"} />
        <FoodEmoji name={line.name} size={24} />
        <span className="row-main">
          <span className={included ? "row-title" : "row-title is-muted"}>{line.name}</span>
          {note ? <span className="row-caption">{note}</span> : null}
        </span>
        <span className="stacked-value">
          <span className="shopping-amount">{Copy.amount(line.quantity, line.unit)}</span>
          {line.price != null ? <span className="row-caption">{Copy.price(line.price)}</span> : null}
        </span>
      </button>
    );
  };

  return (
    <>
      <SheetBar title="Check the receipt" leading={<BackButton onClick={onBack} />} />
      <SheetBody>
        {fromList.length > 0 ? <Section header="From your list">{fromList.map(row)}</Section> : null}
        {extra.length > 0 ? (
          <Section header="Also bought" footer="These weren't on your list. They go straight into the kitchen.">
            {extra.map(row)}
          </Section>
        ) : null}
        {review.plan.notBought.length > 0 ? (
          <Section header="Still on your list">
            {review.plan.notBought.map((index) => (
              <div key={index} className="row row-detail">
                {review.listNames[index]}
              </div>
            ))}
          </Section>
        ) : null}
        <Section footer="Dates are estimated as usual. You can change anything later in Fridge.">
          {total != null ? <LabeledRow label="Spent on food">{Copy.price(total)}</LabeledRow> : undefined}
        </Section>
      </SheetBody>
      <SheetFooter>
        <Button variant="prominent" large wide icon="fridge" onClick={apply} disabled={includedCount === 0}>
          {Copy.putAwayCount(includedCount)}
        </Button>
      </SheetFooter>
    </>
  );
}
