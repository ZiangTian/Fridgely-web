import { useState } from "react";
import { ExpiryStatus, StorageLocationCases } from "../../../core";
import { useApp } from "../../AppContext";
import { Copy } from "../../design/copy";
import { Icon } from "../../design/Icon";
import { Button, EmptyState, MenuButton, Row, Screen, SearchField, Section, ToolbarButton, type MenuItem } from "../../design/ui";
import { FoodGroupCases, foodGroup, foodGroupTitle, sortByExpiry, type FoodGroup } from "../../model/helpers";
import type { FoodItem } from "../../model/store";
import { IconPickerSheet } from "../iconPicker/IconPickerSheet";
import { EditItemSheet } from "./EditItemSheet";
import { FoodActions, FoodRow } from "./FoodRow";
import { FridgeGuideSheet } from "./FridgeGuideSheet";
import { FridgeScanSheet } from "./FridgeScanSheet";

/** Everything in the kitchen, grouped by urgency by default. */
export function FridgeView({ onAdd }: { onAdd: () => void }) {
  const { data, now, kitchen, preferences } = useApp();
  const [search, setSearch] = useState("");
  const [shownGroup, setShownGroup] = useState<FoodGroup | null>(null);
  const [showingGuide, setShowingGuide] = useState(false);
  const [showingScan, setShowingScan] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [iconFor, setIconFor] = useState<FoodItem | null>(null);

  const items = sortByExpiry(data.foodItems);
  const calculator = kitchen.calculator;
  const grouping = preferences.fridgeGrouping;

  /** Food groups with at least one item, in store order. */
  const present = new Set(items.map((item) => foodGroup(item.category)));
  const presentGroups = FoodGroupCases.filter((group) => present.has(group));
  /** The chosen group, forgotten once its last item is gone. */
  const activeGroup = shownGroup && presentGroups.includes(shownGroup) ? shownGroup : null;

  const query = search.trim().toLowerCase();
  const filtered = items.filter(
    (item) => (activeGroup ? foodGroup(item.category) === activeGroup : true) && (query === "" || item.name.toLowerCase().includes(query)),
  );

  /** "12 items", or "4 of 12 · Produce" while a group is shown. */
  const subtitle = activeGroup
    ? `${items.filter((item) => foodGroup(item.category) === activeGroup).length} of ${items.length} · ${foodGroupTitle(activeGroup)}`
    : Copy.itemCount(items.length);

  const viewMenu: MenuItem[] = [
    { group: "Group", label: "By urgency", icon: "clock", checked: grouping === "urgency", onSelect: () => (preferences.fridgeGrouping = "urgency") },
    { label: "By place", icon: "grid", checked: grouping === "location", onSelect: () => (preferences.fridgeGrouping = "location") },
    { group: "Show", divider: true, label: "All food", checked: activeGroup === null, onSelect: () => setShownGroup(null) },
    ...presentGroups.map((group) => ({
      label: foodGroupTitle(group),
      checked: activeGroup === group,
      onSelect: () => setShownGroup(group),
    })),
  ];

  const editingItem = editing ? data.foodItems.find((item) => item.id === editing) ?? null : null;

  const section = (title: string, list: FoodItem[], showsLocation: boolean) =>
    list.length === 0 ? null : (
      <Section key={title} header={title}>
        {list.map((item) => (
          <FoodActions key={item.id} item={item} onEdit={() => setEditing(item.id)} onChooseIcon={() => setIconFor(item)}>
            <Row onClick={() => setEditing(item.id)}>
              <FoodRow item={item} showsLocation={showsLocation} />
            </Row>
          </FoodActions>
        ))}
      </Section>
    );

  return (
    <Screen
      title="Fridge"
      subtitle={subtitle}
      trailing={
        <>
          <ToolbarButton icon="question" label="How long food keeps" onClick={() => setShowingGuide(true)} />
          {items.length > 0 ? <MenuButton icon={activeGroup ? "filterFill" : "filter"} label="View options" items={viewMenu} /> : null}
          <ToolbarButton icon="plus" label="Add food" onClick={onAdd} />
        </>
      }
    >
      {items.length > 0 ? (
        <SearchField value={search} onChange={setSearch} placeholder="Search your kitchen" />
      ) : null}

      {items.length === 0 ? (
        <EmptyState icon="fridge" title="Nothing here yet" description="Add food as you put it away. It takes a few seconds.">
          <Button variant="prominent" onClick={onAdd}>
            Add food
          </Button>
          <Button onClick={() => setShowingScan(true)}>Scan your fridge</Button>
        </EmptyState>
      ) : filtered.length === 0 && activeGroup ? (
        // A filter left nothing: say so and offer the way back.
        <EmptyState
          icon="filter"
          title="Nothing to show"
          description={
            search.trim() === ""
              ? `No ${foodGroupTitle(activeGroup).toLowerCase()} in your kitchen.`
              : `Nothing in ${foodGroupTitle(activeGroup).toLowerCase()} matches “${search.trim()}”.`
          }
        >
          <Button onClick={() => setShownGroup(null)}>Show all food</Button>
        </EmptyState>
      ) : filtered.length === 0 ? (
        <EmptyState icon="search" title={`No results for “${search.trim()}”`} description="Check the spelling or try a new search." />
      ) : grouping === "urgency" ? (
        <>
          {section("Use soon", filtered.filter((item) => ExpiryStatus.isUrgent(calculator.status(item.expiryDate, now))), true)}
          {section("Later", filtered.filter((item) => !ExpiryStatus.isUrgent(calculator.status(item.expiryDate, now))), true)}
        </>
      ) : (
        StorageLocationCases.map((location) => section(Copy.location(location), filtered.filter((item) => item.location === location), false))
      )}

      {/* Room under the last row for the floating scan button. */}
      <div className="fab-room" aria-hidden="true" />

      {/* Floats over the list: photos of the fridge, read by an assistant, fill the kitchen in. */}
      <button
        type="button"
        className="fab"
        onClick={() => setShowingScan(true)}
        aria-label="Scan your fridge"
        title="Scan your fridge: photos of your fridge, read by an assistant, update your kitchen"
      >
        <Icon name="cameraViewfinder" size={28} />
      </button>

      {editingItem ? <EditItemSheet item={editingItem} onClose={() => setEditing(null)} /> : null}
      {iconFor ? <IconPickerSheet name={iconFor.name} category={iconFor.category} onClose={() => setIconFor(null)} /> : null}
      {showingGuide ? <FridgeGuideSheet onClose={() => setShowingGuide(false)} /> : null}
      {showingScan ? <FridgeScanSheet onClose={() => setShowingScan(false)} /> : null}
    </Screen>
  );
}
