import { useEffect, useState } from "react";
import { useApp } from "../../AppContext";
import { Copy } from "../../design/copy";
import { FoodEmoji } from "../../design/food";
import { Icon } from "../../design/Icon";
import { BarButton, Section, Sheet, SheetBar, SheetBody } from "../../design/ui";
import type { ShoppingItem } from "../../model/store";

/** Keeps the screen on while mounted, where the browser allows it. */
function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const request = async () => {
      try {
        const next = await navigator.wakeLock?.request("screen");
        if (cancelled) await next?.release();
        else lock = next ?? null;
      } catch {
        // Not allowed or not supported; the list still works.
      }
    };
    void request();
    const onVisible = () => {
      if (document.visibilityState === "visible" && !cancelled) void request();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release();
    };
  }, []);
}

/** Large, high-contrast list for one-handed use in the store. Keeps the screen on. */
export function ShopModeSheet({ onClose }: { onClose: () => void }) {
  const { data, actions } = useApp();
  useWakeLock();
  const list = [...data.shoppingItems].sort((a, b) => a.dateAdded.getTime() - b.dateAdded.getTime());
  /** Unchecked first, checked sink to the bottom. */
  const ordered = [...list.filter((item) => !item.isChecked), ...list.filter((item) => item.isChecked)];
  const done = list.filter((item) => item.isChecked).length;

  return (
    <Sheet label="Shop mode" onClose={onClose} size="full">
      <SheetBar title={`${done} of ${list.length}`} trailing={<BarButton strong onClick={onClose}>Done</BarButton>} />
      <SheetBody className="shop-mode">
        {ordered.map((item) => (
          <button
            key={item.id}
            type="button"
            role="checkbox"
            aria-checked={item.isChecked}
            className={item.isChecked ? "shop-mode-item is-checked" : "shop-mode-item"}
            onClick={() => {
              actions.toggleChecked(item);
              navigator.vibrate?.(8);
            }}
          >
            <Icon name={item.isChecked ? "checkCircle" : "circle"} size={34} className="shop-mode-check" />
            <FoodEmoji name={item.name} size={30} />
            <span className="row-main">
              <span className="shop-mode-name">{item.name}</span>
              {item.note !== "" ? <span className="shop-mode-note">{item.note}</span> : null}
            </span>
            {item.quantity > 0 ? <span className="shop-mode-amount">{Copy.amount(item.quantity, item.unit)}</span> : null}
          </button>
        ))}
      </SheetBody>
    </Sheet>
  );
}

/**
 * Bought items go into the kitchen with estimated dates, in one tap. Works from a
 * snapshot of names so nothing reads a list row after it's deleted.
 */
export function MoveToKitchenSheet({ items, onClose }: { items: ShoppingItem[]; onClose: () => void }) {
  const { kitchen, now, actions, store, toaster } = useApp();
  const [entries] = useState(() =>
    items.map((item) => ({ id: item.id, name: item.name, amount: item.quantity > 0 ? Copy.amount(item.quantity, item.unit) : null })),
  );

  const move = () => {
    const ids = new Set(entries.map((entry) => entry.id));
    const toMove = store.data.shoppingItems.filter((item) => ids.has(item.id));
    const added = actions.moveToKitchen(toMove);
    onClose();
    toaster.show(added.length === 1 ? "1 item put away" : `${added.length} items put away`, "fridge");
  };

  return (
    <Sheet label="Put away" onClose={onClose} size="short">
      <SheetBar
        title="Put away"
        leading={<BarButton onClick={onClose}>Not now</BarButton>}
        trailing={
          <BarButton strong onClick={move} disabled={entries.length === 0}>
            Add {entries.length}
          </BarButton>
        }
      />
      <SheetBody>
        <Section footer="Dates are estimates. You can adjust any of them later in Fridge.">
          {entries.map((entry) => {
            const guess = kitchen.guess(entry.name, null, now);
            const details = [entry.amount, Copy.location(guess.location), Copy.useBy(guess.estimate.expiry, now)].filter((part): part is string => !!part);
            return (
              <div key={entry.id} className="row">
                <FoodEmoji name={entry.name} category={guess.category} size={26} />
                <span className="row-main">
                  <span className="row-title">{guess.entry?.name ?? entry.name}</span>
                  <span className="row-caption">{details.join(" · ")}</span>
                </span>
              </div>
            );
          })}
        </Section>
      </SheetBody>
    </Sheet>
  );
}
