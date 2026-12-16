import { useState } from "react";
import { FoodCategory as FoodCategoryHelpers, type FoodCatalogEntry, type FoodCategory } from "../../../core";
import { useApp } from "../../AppContext";
import { Copy } from "../../design/copy";
import { FoodEmoji } from "../../design/food";
import { Icon } from "../../design/Icon";
import { ActionRow, BarButton, FieldRow, Section, Sheet, SheetBar, SheetBody, Stepper, SwipeRow, type MenuItem, type SwipeAction } from "../../design/ui";
import { KitchenActions } from "../../model/kitchenActions";
import { makeGuideEntry, type GuideEntry } from "../../model/store";

type Editing = { kind: "new" } | { kind: "builtIn"; food: FoodCatalogEntry } | { kind: "user"; entryID: string };

/**
 * How long common foods keep in the fridge. The built-in times are the ones Fridgely
 * estimates with; the user can change them, delete foods and add their own, and their
 * times are then used for new food in the fridge too. Each time links to a web search so
 * it's easy to double-check.
 */
export function FridgeGuideSheet({ onClose }: { onClose: () => void }) {
  const { data, kitchen, preferences, store } = useApp();
  const [editing, setEditing] = useState<Editing | null>(null);
  const entries = [...data.guideEntries].sort((a, b) => a.name.localeCompare(b.name));

  /** The user's entry for a built-in food, if they've changed it. */
  const override = (name: string) => entries.find((entry) => entry.name.toLowerCase() === name.toLowerCase()) ?? null;
  const builtInNames = new Set(kitchen.fridgeGuide.flatMap((section) => section.foods).map((food) => food.name.toLowerCase()));
  /** Foods the user added that aren't in the built-in list. */
  const additions = entries.filter((entry) => !builtInNames.has(entry.name.toLowerCase()));

  const deleteEntry = (entry: GuideEntry) =>
    store.change((d) => {
      d.guideEntries = d.guideEntries.filter((other) => other.id !== entry.id);
    });

  /** Takes a built-in food out of the guide, and forgets any time the user gave it. */
  const hide = (food: FoodCatalogEntry) => {
    const existing = override(food.name);
    if (existing) deleteEntry(existing);
    preferences.hiddenGuideFoods = [...preferences.hiddenGuideFoods, food.name];
  };

  /** Where else a food is usually kept: "Also keeps in the pantry, about 3 weeks". */
  const note = (food: FoodCatalogEntry): string | null => {
    if (food.storage === "fridge") return null;
    const days = kitchen.catalog.days(food, food.storage);
    if (days == null || days <= 0) return null;
    return `Also keeps in the ${Copy.location(food.storage).toLowerCase()}, about ${Copy.keepingTime(days)}`;
  };

  const actionsFor = (onEdit: () => void, onDelete: () => void) => {
    const leading: SwipeAction[] = [{ label: "Edit", icon: "pencil", tint: "var(--swipe-used)", onAction: onEdit }];
    const trailing: SwipeAction[] = [{ label: "Delete", icon: "trash", tint: "var(--destructive)", onAction: onDelete }];
    const menu: MenuItem[] = [
      { label: "Edit", icon: "pencil", onSelect: onEdit },
      { label: "Delete", icon: "trash", destructive: true, onSelect: onDelete },
    ];
    return { leading, trailing, menu };
  };

  const editingUser = editing?.kind === "user" ? data.guideEntries.find((entry) => entry.id === editing.entryID) ?? null : null;

  return (
    <Sheet label="How long food keeps" onClose={onClose}>
      <SheetBar title="How long food keeps" trailing={<BarButton strong onClick={onClose}>Done</BarButton>} />
      <SheetBody>
        <p className="sheet-intro">
          Typical times in the fridge. Fridgely estimates with these, so a change here applies to new food too. Swipe right to edit, left to delete (or
          right-click), or tap a time to look it up.
        </p>

        {kitchen.fridgeGuide.map((section) => {
          const foods = section.foods.filter((food) => !preferences.hiddenGuideFoods.includes(food.name));
          if (foods.length === 0) return null;
          return (
            <Section key={section.id} header={Copy.guideSection(section.id)}>
              {foods.map((food) => {
                const mine = override(food.name);
                const config = actionsFor(() => setEditing({ kind: "builtIn", food }), () => hide(food));
                return (
                  <SwipeRow key={food.name} {...config} fullSwipe={false}>
                    <GuideRow
                      name={food.name}
                      category={food.category}
                      days={mine?.fridgeDays ?? kitchen.catalog.days(food, "fridge") ?? 0}
                      note={mine ? (mine.note === "" ? "Your time" : mine.note) : note(food)}
                    />
                  </SwipeRow>
                );
              })}
            </Section>
          );
        })}

        <Section header="Your additions" footer="Times are estimates. Trust your senses and the pack, and when in doubt, throw it out.">
          {additions.map((entry) => {
            const config = actionsFor(() => setEditing({ kind: "user", entryID: entry.id }), () => deleteEntry(entry));
            return (
              <SwipeRow key={entry.id} {...config} fullSwipe={false}>
                <GuideRow name={entry.name} category="other" days={entry.fridgeDays} note={entry.note === "" ? null : entry.note} />
              </SwipeRow>
            );
          })}
          <ActionRow icon="plus" onClick={() => setEditing({ kind: "new" })}>
            Add a food
          </ActionRow>
        </Section>

        {preferences.hiddenGuideFoods.length > 0 ? (
          <Section>
            <ActionRow icon="eye" onClick={() => (preferences.hiddenGuideFoods = [])}>
              {Copy.showHiddenFoods(preferences.hiddenGuideFoods.length)}
            </ActionRow>
          </Section>
        ) : null}
      </SheetBody>

      {editing && (editing.kind !== "user" || editingUser) ? (
        <GuideEntryEditor
          editing={editing}
          entry={editingUser}
          override={editing.kind === "builtIn" ? override(editing.food.name) : null}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </Sheet>
  );
}

/** A web search for "how long can <food> stay in the fridge". */
function searchURL(name: string): string {
  const url = new URL("https://www.google.com/search");
  url.searchParams.set("q", `how long can ${name.toLowerCase()} stay in the fridge`);
  return url.toString();
}

/** One food: its icon, its name, a note, and the time as a link to a web search. */
function GuideRow({ name, category, days, note }: { name: string; category: FoodCategory; days: number; note: string | null }) {
  return (
    <div className="row">
      <FoodEmoji name={name} category={category} size={24} />
      <span className="row-main">
        <span className="row-title">{name}</span>
        {note ? <span className="row-caption">{note}</span> : null}
      </span>
      {days > 0 ? (
        <a
          className="guide-time"
          href={searchURL(name)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${name}: ${Copy.keepingTime(days)} in the fridge. Looks it up on the web.`}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <span>{Copy.keepingTime(days)}</span>
          <Icon name="external" size={13} />
        </a>
      ) : (
        <span className="row-detail">Don't refrigerate</span>
      )}
    </div>
  );
}

/**
 * Adds a food to the guide, or changes one: its name (for the user's own foods), how many
 * days it keeps in the fridge, and a note. Built-in foods can go back to Fridgely's figure.
 */
function GuideEntryEditor({
  editing,
  entry,
  override,
  onClose,
}: {
  editing: Editing;
  entry: GuideEntry | null;
  override: GuideEntry | null;
  onClose: () => void;
}) {
  const { kitchen, store } = useApp();
  const builtIn = editing.kind === "builtIn" ? editing.food : null;
  const catalogDays = builtIn ? kitchen.catalog.days(builtIn, "fridge") : null;

  const [name, setName] = useState(() => (builtIn ? builtIn.name : entry?.name ?? ""));
  const [days, setDays] = useState(() => (builtIn ? override?.fridgeDays ?? catalogDays ?? 5 : entry?.fridgeDays ?? 5));
  const [note, setNote] = useState(() => (builtIn ? override?.note ?? "" : entry?.note ?? ""));

  const save = () => {
    const cleanName = KitchenActions.displayName(name.trim());
    const cleanNote = note.trim();
    store.change((data) => {
      if (editing.kind === "new") {
        data.guideEntries.push(makeGuideEntry({ name: cleanName, fridgeDays: days, note: cleanNote }));
      } else if (editing.kind === "builtIn") {
        if (override) {
          override.fridgeDays = days;
          override.note = cleanNote;
        } else {
          data.guideEntries.push(makeGuideEntry({ name: editing.food.name, fridgeDays: days, note: cleanNote }));
        }
      } else if (entry) {
        entry.name = cleanName;
        entry.fridgeDays = days;
        entry.note = cleanNote;
      }
    });
    onClose();
  };

  const useCatalogFigure = () => {
    if (override) {
      store.change((data) => {
        data.guideEntries = data.guideEntries.filter((other) => other.id !== override.id);
      });
    }
    onClose();
  };

  const title = editing.kind === "new" ? "Add a food" : "Edit";

  return (
    <Sheet label={title} onClose={onClose} size="short">
      <SheetBar
        title={title}
        leading={<BarButton onClick={onClose}>Cancel</BarButton>}
        trailing={
          <BarButton strong onClick={save} disabled={name.trim() === ""}>
            Save
          </BarButton>
        }
      />
      <SheetBody>
        <Section
          footer={
            <>
              {builtIn && catalogDays != null ? (
                <>
                  <span className="block">Fridgely's figure is {Copy.keepingTime(catalogDays)}.</span>
                  {FoodCategoryHelpers.isRisky(builtIn.category) && days > catalogDays ? (
                    <span className="block warning-text">That's longer than Fridgely's careful estimate for this kind of food. When in doubt, throw it out.</span>
                  ) : null}
                </>
              ) : null}
              <span className="block">How long it keeps in the fridge. New food in the fridge gets this date.</span>
            </>
          }
        >
          {builtIn ? (
            <div className="row">
              <FoodEmoji name={name} category={builtIn.category} size={28} />
              <span className="row-headline">{name}</span>
            </div>
          ) : (
            <FieldRow
              label="Food"
              value={name}
              onChange={setName}
              placeholder="Food, e.g. kimchi"
              autoFocus={editing.kind === "new"}
              leading={<FoodEmoji name={name} size={28} />}
              onSubmit={() => name.trim() !== "" && save()}
            />
          )}
          <Stepper label="Days it keeps" value={days} min={1} max={365} onChange={setDays}>
            Keeps {Copy.keepingTime(days)}
          </Stepper>
        </Section>
        <Section header="Note">
          <FieldRow label="Note" multiline rows={2} value={note} onChange={setNote} placeholder="Once opened, in a sealed tub…" />
        </Section>
        {builtIn && override ? (
          <Section>
            <ActionRow onClick={useCatalogFigure}>Use Fridgely's figure again</ActionRow>
          </Section>
        ) : null}
      </SheetBody>
    </Sheet>
  );
}
