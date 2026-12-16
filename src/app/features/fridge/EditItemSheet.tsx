import { useRef, useState } from "react";
import { ItemUnitCases, StorageLocationCases } from "../../../core";
import { useApp } from "../../AppContext";
import { Copy, currencySymbol, formatMediumDate, formatNumber } from "../../design/copy";
import { IconButton, inkClass, locationIcon } from "../../design/food";
import { ActionRow, BarButton, FieldRow, LabeledRow, Section, Segmented, SelectMenu, Sheet, SheetBar, SheetBody, ToggleRow } from "../../design/ui";
import { eatsAsIs, parseDecimal } from "../../model/helpers";
import type { FoodItem, UsageOutcome } from "../../model/store";
import { IconPickerSheet } from "../iconPicker/IconPickerSheet";

export function toDateInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function fromDateInput(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/**
 * Details for one food. Changes save as you go; location and "opened" re-estimate the
 * date unless you've set one yourself.
 */
export function EditItemSheet({ item, onClose }: { item: FoodItem; onClose: () => void }) {
  const { actions, kitchen, now, toaster } = useApp();
  const [quantityText, setQuantityText] = useState(() => formatNumber(item.quantity));
  const [priceText, setPriceText] = useState(() => (item.pricePaid != null ? formatNumber(item.pricePaid) : ""));
  const [choosingIcon, setChoosingIcon] = useState(false);
  const originalName = useRef(item.name);
  const calculator = kitchen.calculator;
  const status = calculator.status(item.expiryDate, now);

  // An emptied name goes back to what it was when the sheet closes.
  const close = () => {
    if (item.name.trim() === "") actions.update(item, { name: originalName.current });
    onClose();
  };

  const finish = (outcome: UsageOutcome | null, mistake = false) => {
    const name = item.name.trim() === "" ? originalName.current : item.name;
    onClose();
    const record = actions.remove(item, mistake ? null : outcome);
    if (outcome === "used") toaster.show(`${name} used up`, "checkCircle", () => actions.undo(record));
    else toaster.show(`${name} removed`, mistake ? "xCircle" : "trash", () => actions.undo(record));
  };

  return (
    <Sheet label={item.name || "Food"} onClose={close}>
      <SheetBar title={item.name.trim() === "" ? "Food" : item.name} trailing={<BarButton strong onClick={close}>Done</BarButton>} />
      <SheetBody>
        <Section>
          <FieldRow
            label="Name"
            className="field-title"
            value={item.name}
            onChange={(name) => actions.update(item, { name })}
            leading={<IconButton name={item.name} category={item.category} onClick={() => setChoosingIcon(true)} />}
            enterKeyHint="done"
          />
        </Section>

        <Section
          footer={
            item.isExpiryUserSet ? (
              <button type="button" className="button-plain link-button" onClick={() => actions.resetExpiryToEstimate(item)}>
                Go back to the estimate
              </button>
            ) : (
              "Estimated from typical shelf life. Change it if the pack says otherwise, and always check before eating."
            )
          }
        >
          <div className="row segmented-row">
            <Segmented
              label="Kept in"
              value={item.location}
              onChange={(location) => actions.setLocation(location, item)}
              options={StorageLocationCases.map((location) => ({ value: location, title: Copy.location(location), icon: locationIcon(location) }))}
            />
          </div>
          <LabeledRow
            htmlFor="use-by"
            label={
              <span className="stacked-label">
                <span>Use by</span>
                <span className={`row-caption ${inkClass(status)}`}>{Copy.relative(calculator.relative(item.expiryDate, now))}</span>
              </span>
            }
          >
            <input
              id="use-by"
              className="date-input"
              type="date"
              value={toDateInput(item.expiryDate)}
              onChange={(event) => {
                const date = fromDateInput(event.target.value);
                if (date) actions.setExpiry(date, item);
              }}
            />
          </LabeledRow>
          <ToggleRow label="Opened" checked={item.openedDate !== null} onChange={(opened) => actions.setOpened(opened, item)} />
        </Section>

        <Section footer="Food you can just eat or drink, like fruit, yogurt or leftovers. It shows up under Small meal on Today when it needs using.">
          <ToggleRow
            label="Ready to eat as is"
            checked={eatsAsIs(item, kitchen)}
            onChange={(value) => {
              // The catalog's answer until the user changes it; matching the catalog again clears the override.
              const catalogSays = eatsAsIs({ ...item, eatsAsIsOverride: null }, kitchen);
              actions.update(item, { eatsAsIsOverride: catalogSays === value ? null : value });
            }}
          />
        </Section>

        <Section header="Amount">
          <div className="row">
            <input
              className="field"
              inputMode="decimal"
              value={quantityText}
              aria-label="Quantity"
              placeholder="Quantity"
              onChange={(event) => {
                setQuantityText(event.target.value);
                const value = parseDecimal(event.target.value);
                if (value !== null && value > 0) actions.update(item, { quantity: value });
              }}
            />
            <SelectMenu
              label="Unit"
              value={item.unit}
              onChange={(unit) => actions.update(item, { unit })}
              options={ItemUnitCases.map((unit) => ({ value: unit, title: Copy.unit(unit) }))}
            />
          </div>
        </Section>

        <Section header="Price" footer="Just for your own records.">
          <div className="row">
            <span className="row-detail" aria-hidden="true">
              {currencySymbol}
            </span>
            <input
              className="field"
              inputMode="decimal"
              value={priceText}
              aria-label="What you paid (optional)"
              placeholder="What you paid (optional)"
              onChange={(event) => {
                setPriceText(event.target.value);
                const value = parseDecimal(event.target.value);
                actions.update(item, { pricePaid: value !== null && value > 0 ? value : null });
              }}
            />
          </div>
        </Section>

        <Section header="Notes">
          <FieldRow label="Notes" multiline rows={2} value={item.notes} onChange={(notes) => actions.update(item, { notes })} placeholder="Anything to remember" />
        </Section>

        <Section footer={`Added ${formatMediumDate(item.dateAdded)}.`}>
          <ActionRow icon="checkCircle" onClick={() => finish("used")}>
            Used it
          </ActionRow>
          <ActionRow icon="trash" onClick={() => finish("tossed")}>
            <span className="secondary-action">Tossed</span>
          </ActionRow>
          <ActionRow icon="xCircle" destructive onClick={() => finish(null, true)}>
            Remove without counting
          </ActionRow>
        </Section>
      </SheetBody>
      {choosingIcon ? <IconPickerSheet name={item.name} category={item.category} onClose={() => setChoosingIcon(false)} /> : null}
    </Sheet>
  );
}
