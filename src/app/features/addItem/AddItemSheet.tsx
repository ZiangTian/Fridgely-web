import { useRef, useState } from "react";
import { StorageLocationCases, type FoodCatalogEntry } from "../../../core";
import { useApp } from "../../AppContext";
import { Copy } from "../../design/copy";
import { FoodEmoji, StatusBadge } from "../../design/food";
import { Icon } from "../../design/Icon";
import { BarButton, FieldRow, LabeledRow, Row, Section, Segmented, Sheet, SheetBar, SheetBody, SwipeRow, ToggleRow } from "../../design/ui";
import type { FoodItem } from "../../model/store";
import { fromDateInput, toDateInput } from "../fridge/EditItemSheet";

/**
 * Fast entry: type a name, press return, keep going. Everything else is estimated and can
 * be adjusted afterwards, right here.
 */
export function AddItemSheet({ onClose }: { onClose: () => void }) {
  const { data, kitchen, actions, preferences } = useApp();
  const [query, setQuery] = useState("");
  const [added, setAdded] = useState<string[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);

  const trimmed = query.trim();
  const suggestions = kitchen.catalog.suggestions(trimmed, 5);

  /**
   * Return picks the top suggestion when the typed text is the start of its name, so
   * "spi⏎" adds spinach. Anything else is added exactly as typed.
   */
  const top = suggestions[0];
  const returnUsesTopSuggestion =
    trimmed.length >= 2 && top !== undefined && [top.name, ...(top.aliases ?? [])].some((name) => name.toLowerCase().startsWith(trimmed.toLowerCase()));

  /** One-tap chips: foods you've had recently, then common groceries, skipping anything already in the kitchen. */
  const quickPicks = (() => {
    const kitchenKeys = new Set(data.foodItems.map((item) => kitchen.normalizer.keyForItemName(item.name)));
    const recent = [...data.usageEvents].sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, 60).map((event) => event.itemName);
    const seen = new Set<string>();
    const result: FoodCatalogEntry[] = [];
    for (const name of [...recent, ...kitchen.quickPicks]) {
      const entry = kitchen.normalizer.entryForItemName(name);
      if (!entry) continue;
      const key = kitchen.catalog.key(entry);
      if (kitchenKeys.has(key) || seen.has(key)) continue;
      seen.add(key);
      result.push(entry);
      if (result.length === 12) break;
    }
    return result;
  })();

  const insert = (name: string, entry: FoodCatalogEntry | null) => {
    const item = actions.addFood(name, { entry });
    if (!item) return;
    setAdded((list) => [item.id, ...list]);
    setQuery("");
    navigator.vibrate?.(10);
    field.current?.focus();
  };

  const addFromField = () => {
    if (trimmed === "") return;
    if (returnUsesTopSuggestion && top) insert(top.name, top);
    else insert(trimmed, null);
  };

  const removeAdded = (item: FoodItem) => {
    actions.remove(item, null);
    setAdded((list) => list.filter((id) => id !== item.id));
  };

  const addedItems = added.map((id) => data.foodItems.find((item) => item.id === id)).filter((item): item is FoodItem => item !== undefined);

  return (
    <Sheet label="Add food" onClose={onClose} size="full">
      <SheetBar title="Add food" trailing={<BarButton strong onClick={onClose}>Done</BarButton>} />
      <SheetBody>
        <Section footer={addedItems.length === 0 ? "Press return to add. Dates are estimated for you." : undefined}>
          <FieldRow
            label="Add food"
            className="add-field"
            value={query}
            onChange={setQuery}
            placeholder="Add food, e.g. spinach"
            onSubmit={addFromField}
            autoFocus
            inputRef={field}
            enterKeyHint="next"
            leading={<Icon name="plus" size={22} className="add-field-icon" />}
          />
          {suggestions.map((entry, index) => (
            <Row key={entry.name} onClick={() => insert(entry.name, entry)} label={`${entry.name}. Adds it to your kitchen`}>
              <SuggestionRow entry={entry} isReturnDefault={index === 0 && returnUsesTopSuggestion} />
            </Row>
          ))}
        </Section>

        {trimmed === "" && quickPicks.length > 0 ? (
          <Section header="Quick picks">
            <div className="flow">
              {quickPicks.map((entry) => (
                <button key={entry.name} type="button" className="quick-pick" onClick={() => insert(entry.name, entry)} aria-label={`Add ${entry.name}`}>
                  <span className="emoji" aria-hidden="true">
                    {preferences.icon(entry.name, entry.category)}
                  </span>
                  {entry.name}
                </button>
              ))}
            </div>
          </Section>
        ) : null}

        {addedItems.length > 0 ? (
          <Section header="Added" footer="Dates are estimates. Tap one to adjust it.">
            {addedItems.map((item) => (
              <SwipeRow
                key={item.id}
                trailing={[{ label: "Delete", icon: "trash", tint: "var(--destructive)", onAction: () => removeAdded(item) }]}
                menu={[{ label: "Delete", icon: "trash", destructive: true, onSelect: () => removeAdded(item) }]}
              >
                <AddedItemRow item={item} isExpanded={expanded === item.id} onToggle={() => setExpanded(expanded === item.id ? null : item.id)} />
              </SwipeRow>
            ))}
          </Section>
        ) : null}
      </SheetBody>
    </Sheet>
  );
}

/** An autocomplete row: name, usual place and typical shelf life. */
function SuggestionRow({ entry, isReturnDefault }: { entry: FoodCatalogEntry; isReturnDefault: boolean }) {
  const { kitchen } = useApp();
  const days = kitchen.catalog.days(entry, entry.storage);
  const place = Copy.location(entry.storage);
  return (
    <>
      <FoodEmoji name={entry.name} category={entry.category} size={24} />
      <span className="row-main">
        <span className="row-title">{entry.name}</span>
        {days != null ? <span className="row-caption">{days >= 60 ? `${place} · keeps for months` : `${place} · about ${days === 1 ? "1 day" : `${days} days`}`}</span> : null}
      </span>
      {isReturnDefault ? (
        <span className="ink-fresh" title="Return adds this">
          <Icon name="returnKey" size={18} label="Return adds this" />
        </span>
      ) : null}
    </>
  );
}

/** A just-added item. Tap to adjust where it lives and when to use it. */
function AddedItemRow({ item, isExpanded, onToggle }: { item: FoodItem; isExpanded: boolean; onToggle: () => void }) {
  const { kitchen, now, actions } = useApp();
  const calculator = kitchen.calculator;
  const status = calculator.status(item.expiryDate, now);
  const relative = calculator.relative(item.expiryDate, now);
  return (
    <div className="added-item">
      <button type="button" className="row row-button" onClick={onToggle} aria-expanded={isExpanded} aria-label={Copy.accessibilityExpiry(item.name, relative)}>
        <FoodEmoji name={item.name} category={item.category} size={24} />
        <span className="row-main">
          <span className="row-title">{item.name}</span>
          <span className="row-caption">
            {Copy.location(item.location)} · {Copy.useBy(item.expiryDate, now)}
          </span>
        </span>
        <StatusBadge status={status} text={Copy.badge(relative)} />
        <Icon name="chevronDown" size={16} className={isExpanded ? "row-chevron is-open" : "row-chevron"} />
      </button>
      {isExpanded ? (
        <div className="added-item-options">
          <div className="row segmented-row">
            <Segmented
              label="Kept in"
              value={item.location}
              onChange={(location) => actions.setLocation(location, item)}
              options={StorageLocationCases.map((location) => ({ value: location, title: Copy.location(location) }))}
            />
          </div>
          <LabeledRow label="Use by" htmlFor={`use-by-${item.id}`}>
            <input
              id={`use-by-${item.id}`}
              className="date-input"
              type="date"
              value={toDateInput(item.expiryDate)}
              onChange={(event) => {
                const date = fromDateInput(event.target.value);
                if (date) actions.setExpiry(date, item);
              }}
            />
          </LabeledRow>
          <ToggleRow label="Already opened" checked={item.openedDate !== null} onChange={(opened) => actions.setOpened(opened, item)} />
        </div>
      ) : null}
    </div>
  );
}
