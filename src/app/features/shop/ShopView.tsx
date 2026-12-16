import { useEffect, useRef, useState } from "react";
import { ItemUnitCases, ShoppingAdvisor, type InventoryItem, type ShoppingRequest } from "../../../core";
import { useApp } from "../../AppContext";
import { Copy, formatNumber } from "../../design/copy";
import { IconButton } from "../../design/food";
import { Icon } from "../../design/Icon";
import { ActionRow, BarButton, Button, FieldRow, MenuButton, Screen, Section, SelectMenu, Sheet, SheetBar, SheetBody, SwipeRow, ToolbarButton } from "../../design/ui";
import { FoodGroupCases, foodGroup, foodGroupTitle, parseDecimal, snapshot, sortByExpiry } from "../../model/helpers";
import { changedAnything } from "../../model/kitchenActions";
import type { ShoppingItem } from "../../model/store";
import { IconPickerSheet } from "../iconPicker/IconPickerSheet";
import { ReceiptImportSheet } from "./ReceiptImportSheet";
import { MoveToKitchenSheet, ShopModeSheet } from "./ShopMode";

interface Hint {
  text: string;
  isWarning: boolean;
}

/**
 * The shopping list: how much of each thing you want, a warning about food you already
 * have, nudges toward sensible amounts for one person, what you've run out of lately, and
 * one step to put bought items away.
 */
export function ShopView() {
  const { data, kitchen, now, actions, toaster, preferences, store } = useApp();
  const [newItem, setNewItem] = useState("");
  const [shopMode, setShopMode] = useState(false);
  const [movingToKitchen, setMovingToKitchen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [importingReceipt, setImportingReceipt] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  const advisor = new ShoppingAdvisor(kitchen);
  const list = [...data.shoppingItems].sort((a, b) => a.dateAdded.getTime() - b.dateAdded.getTime());
  const inventory = sortByExpiry(data.foodItems).map((item) => snapshot(item, kitchen));
  const toBuy = list.filter((item) => !item.isChecked);
  const inCart = list.filter((item) => item.isChecked).sort((a, b) => (a.checkedDate?.getTime() ?? 0) - (b.checkedDate?.getTime() ?? 0));

  const restock = (() => {
    const used = [...data.usageEvents]
      .filter((event) => event.outcome === "used")
      .sort((a, b) => b.date.getTime() - a.date.getTime())
      .slice(0, 200)
      .map((event) => ({ name: event.itemName, date: event.date }));
    return advisor.restock({ used, inventory, list: list.map((item) => item.name), now });
  })();

  /** What's left to buy, split by aisle in store order. Items keep the order they were added. */
  const aisles = FoodGroupCases.map((group) => ({
    group,
    items: toBuy.filter((item) => foodGroup(kitchen.normalizer.entryForItemName(item.name)?.category ?? "other") === group),
  })).filter((aisle) => aisle.items.length > 0);

  /** The name part of what's being typed ("2 spinach" is about spinach). */
  const typedName = advisor.requestTyped(newItem).name;
  /** Shown under the field while typing: "You have spinach, use by ~ Fri". */
  const typedMatch = typedName.length >= 3 ? advisor.alreadyHave(typedName, inventory)[0] : undefined;
  const typedWarning = typedMatch ? Copy.alreadyHave(typedMatch, now, kitchen.calculator) : null;
  /** How long the typed food keeps, before it's even on the list. */
  const typedNudge = !typedWarning && typedName.length >= 3 ? advisor.nudge(typedName) : null;

  /** The most useful hint for an item: already at home beats a quantity nudge. */
  const hint = (item: ShoppingItem, inventory: InventoryItem[]): Hint | null => {
    if (item.isChecked) return null;
    const match = advisor.alreadyHave(item.name, inventory)[0];
    if (match) return { text: Copy.alreadyHave(match, now, kitchen.calculator), isWarning: true };
    const nudge = advisor.nudge(item.name);
    if (nudge) return { text: Copy.nudge(nudge), isWarning: false };
    if (item.sourceRecipeTitle) return { text: `For ${item.sourceRecipeTitle}`, isWarning: false };
    return null;
  };

  const add = (requests: ShoppingRequest[]) => {
    const result = actions.addToShoppingList(requests);
    if (changedAnything(result)) navigator.vibrate?.(8);
    return result;
  };

  const addTyped = () => {
    const request = advisor.requestTyped(newItem);
    if (request.name === "") return;
    const result = add([request]);
    if (result.added === 0) toaster.show(result.updated > 0 ? "Updated the amount" : "Already on your list", "checklist");
    setNewItem("");
    field.current?.focus();
  };

  /** Removes checked items without adding them to the kitchen, with undo. */
  const clearChecked = () => {
    const removed = actions.deleteShoppingItems(inCart.map((item) => item.id));
    toaster.show(`Cleared ${removed.length === 1 ? "1 item" : `${removed.length} items`}`, "cartMinus", () => actions.restoreShoppingItems(removed));
  };

  const deleteItem = (item: ShoppingItem) => {
    store.change((d) => {
      d.shoppingItems = d.shoppingItems.filter((other) => other.id !== item.id);
    });
  };

  const row = (item: ShoppingItem) => (
    <SwipeRow
      key={item.id}
      fullSwipe={false}
      trailing={[{ label: "Delete", icon: "trash", tint: "var(--destructive)", onAction: () => deleteItem(item) }]}
      menu={[
        { label: item.isChecked ? "Not bought" : "Bought", icon: "checkCircleOutline", onSelect: () => actions.toggleChecked(item) },
        { label: "Edit", icon: "pencil", onSelect: () => setEditing(item.id) },
        { label: "Delete", icon: "trash", destructive: true, onSelect: () => deleteItem(item) },
      ]}
    >
      <ShoppingRow item={item} hint={hint(item, inventory)} onToggle={() => actions.toggleChecked(item)} onEdit={() => setEditing(item.id)} />
    </SwipeRow>
  );

  const editingItem = editing ? data.shoppingItems.find((item) => item.id === editing) ?? null : null;
  const moveTitle = inCart.length === 1 ? "Put 1 item away" : `Put ${inCart.length} items away`;

  return (
    <Screen
      title="Shop"
      subtitle={toBuy.length === 0 && inCart.length === 0 ? undefined : `${toBuy.length} to buy`}
      trailing={
        <>
          <ToolbarButton icon="receipt" label="Add from a receipt" onClick={() => setImportingReceipt(true)} />
          <ToolbarButton icon="bag" label="Shop mode" onClick={() => setShopMode(true)} disabled={list.length === 0} />
          <MenuButton
            icon="more"
            label="More"
            items={[{ label: "Clear the cart", icon: "cartMinus", destructive: true, disabled: inCart.length === 0, onSelect: clearChecked }]}
          />
        </>
      }
      below={
        inCart.length > 0 ? (
          <Button variant="prominent" large wide icon="fridge" onClick={() => setMovingToKitchen(true)}>
            {moveTitle}
          </Button>
        ) : undefined
      }
    >
      <Section>
        <FieldRow
          label="Add to the list"
          value={newItem}
          onChange={setNewItem}
          placeholder="Add to the list, e.g. 2 lemons"
          onSubmit={addTyped}
          inputRef={field}
          enterKeyHint="next"
          leading={<Icon name="plus" size={22} className="add-field-icon" />}
        />
        {typedWarning ? (
          <div className="row warning-text inline-label" aria-label={`Already at home: ${typedWarning}`}>
            <Icon name="fridge" size={18} />
            <span>{typedWarning}</span>
          </div>
        ) : typedNudge ? (
          <div className="row row-detail inline-label">
            <Icon name="person" size={18} />
            <span>{Copy.nudge(typedNudge)}</span>
          </div>
        ) : null}
      </Section>

      {restock.length > 0 ? (
        <Section header="Running low?" footer={Copy.restockHint()}>
          <div className="flow">
            {restock.map((name) => (
              <button
                key={name}
                type="button"
                className="chip"
                aria-label={`Add ${name} to the list`}
                onClick={() => add([{ name, quantity: null, unit: "count", note: "" }])}
              >
                <span className="emoji" aria-hidden="true">
                  {preferences.icon(name, "other")}
                </span>
                <span>{name}</span>
                <Icon name="plus" size={14} />
              </button>
            ))}
          </div>
        </Section>
      ) : null}

      {toBuy.length === 0 && inCart.length === 0 ? (
        <Section>
          <div className="note-text">Your list is empty. Add things as you run out, or from a recipe.</div>
        </Section>
      ) : null}

      {aisles.map((aisle) => (
        <Section key={aisle.group} header={foodGroupTitle(aisle.group)}>
          {aisle.items.map(row)}
        </Section>
      ))}

      {inCart.length > 0 ? <Section header="In the cart">{inCart.map(row)}</Section> : null}

      {shopMode ? (
        <ShopModeSheet
          onClose={() => {
            setShopMode(false);
            if (store.data.shoppingItems.some((item) => item.isChecked)) setMovingToKitchen(true);
          }}
        />
      ) : null}
      {movingToKitchen ? <MoveToKitchenSheet items={inCart} onClose={() => setMovingToKitchen(false)} /> : null}
      {editingItem ? <ShoppingItemEditor item={editingItem} onClose={() => setEditing(null)} /> : null}
      {importingReceipt ? <ReceiptImportSheet onClose={() => setImportingReceipt(false)} /> : null}
    </Screen>
  );
}

/** How long a tick shows in place before the item moves to the cart (or back). */
const CHECK_SETTLE_MS = 550;

/**
 * A list row: a check circle to mark it bought, and the rest opens its details. Ticking
 * plays out in place first, as in Reminders: the circle fills, the check draws in and the
 * name dims, then the item moves. A second tap before then takes it back.
 */
function ShoppingRow({ item, hint, onToggle, onEdit }: { item: ShoppingItem; hint: Hint | null; onToggle: () => void; onEdit: () => void }) {
  const [pending, setPending] = useState<boolean | null>(null);
  const timer = useRef<number | null>(null);
  const toggleRef = useRef(onToggle);
  toggleRef.current = onToggle;
  const checked = pending ?? item.isChecked;

  // Leaving with a tick still settling keeps it.
  useEffect(
    () => () => {
      if (timer.current === null) return;
      window.clearTimeout(timer.current);
      timer.current = null;
      toggleRef.current();
    },
    [],
  );

  const toggle = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
      setPending(null);
      return;
    }
    setPending(!item.isChecked);
    navigator.vibrate?.(8);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      toggleRef.current();
      setPending(null);
    }, CHECK_SETTLE_MS);
  };

  return (
    <div className="row shopping-row" data-press="">
      <button
        type="button"
        className={checked ? "check-button is-checked" : "check-button"}
        onClick={toggle}
        role="checkbox"
        aria-checked={checked}
        aria-label={item.name}
        title={checked ? "Mark as not bought" : "Mark as bought"}
        data-press-ignore=""
      >
        <svg className="check-mark" width={26} height={26} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <circle className="check-ring" cx="12" cy="12" r="9" />
          <circle className="check-fill" cx="12" cy="12" r="10" />
          <path className="check-tick" d="m7.8 12.3 2.8 2.8 5.6-6" pathLength={1} />
        </svg>
      </button>
      <button type="button" className="shopping-main" onClick={onEdit} aria-label={`${item.name}. Edit how much and notes`}>
        <span className="row-main">
          <span className={checked ? "row-title is-done" : "row-title"}>{item.name}</span>
          {item.note !== "" ? <span className="row-caption">{item.note}</span> : null}
          {hint ? <span className={hint.isWarning ? "row-caption warning-text" : "row-caption"}>{hint.text}</span> : null}
        </span>
        {item.quantity > 0 ? <span className={checked ? "shopping-amount is-done" : "shopping-amount"}>{Copy.amount(item.quantity, item.unit)}</span> : null}
      </button>
    </div>
  );
}

/** How much you want of something, and anything to remember about it. Changes save as you type. */
function ShoppingItemEditor({ item, onClose }: { item: ShoppingItem; onClose: () => void }) {
  const { data, kitchen, now, actions, store } = useApp();
  const [quantityText, setQuantityText] = useState(() => (item.quantity > 0 ? formatNumber(item.quantity) : ""));
  const [choosingIcon, setChoosingIcon] = useState(false);
  const originalName = useRef(item.name);
  const advisor = new ShoppingAdvisor(kitchen);
  const nudge = advisor.nudge(item.name);
  const inventory = sortByExpiry(data.foodItems).map((food) => snapshot(food, kitchen));
  const match = advisor.alreadyHave(item.name, inventory)[0];

  const close = () => {
    if (item.name.trim() === "") actions.updateShoppingItem(item, { name: originalName.current });
    onClose();
  };

  const remove = () => {
    onClose();
    store.change((d) => {
      d.shoppingItems = d.shoppingItems.filter((other) => other.id !== item.id);
    });
  };

  return (
    <Sheet label={item.name || "Item"} onClose={close} size="short">
      <SheetBar title={item.name.trim() === "" ? "Item" : item.name} trailing={<BarButton strong onClick={close}>Done</BarButton>} />
      <SheetBody>
        <Section>
          <FieldRow
            label="Name"
            className="field-title"
            value={item.name}
            onChange={(name) => actions.updateShoppingItem(item, { name })}
            leading={<IconButton name={item.name} onClick={() => setChoosingIcon(true)} />}
          />
        </Section>

        <Section header="How much" footer={nudge ? Copy.nudge(nudge) : undefined}>
          <div className="row">
            <input
              className="field"
              inputMode="decimal"
              placeholder="How many?"
              aria-label="How many?"
              value={quantityText}
              onChange={(event) => {
                setQuantityText(event.target.value);
                actions.updateShoppingItem(item, { quantity: Math.max(0, parseDecimal(event.target.value) ?? 0) });
              }}
            />
            <SelectMenu
              label="Unit"
              value={item.unit}
              onChange={(unit) => actions.updateShoppingItem(item, { unit })}
              options={ItemUnitCases.map((unit) => ({ value: unit, title: Copy.unit(unit) }))}
            />
          </div>
        </Section>

        <Section header="Note">
          <FieldRow label="Note" multiline rows={2} value={item.note} onChange={(note) => actions.updateShoppingItem(item, { note })} placeholder="Size, brand, ripe ones…" />
        </Section>

        {match ? (
          <Section>
            <div className="row warning-text inline-label">
              <Icon name="fridge" size={18} />
              <span>{Copy.alreadyHave(match, now, kitchen.calculator)}</span>
            </div>
          </Section>
        ) : null}
        {item.sourceRecipeTitle ? (
          <Section>
            <div className="row row-detail inline-label">
              <Icon name="forkKnife" size={18} />
              <span>For {item.sourceRecipeTitle}</span>
            </div>
          </Section>
        ) : null}

        <Section>
          <ActionRow icon="trash" destructive onClick={remove}>
            Remove from the list
          </ActionRow>
        </Section>
      </SheetBody>
      {choosingIcon ? <IconPickerSheet name={item.name} onClose={() => setChoosingIcon(false)} /> : null}
    </Sheet>
  );
}
