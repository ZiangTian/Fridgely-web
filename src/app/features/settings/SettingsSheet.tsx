import { useState } from "react";
import { useApp, useSync } from "../../AppContext";
import { Copy, formatNumber } from "../../design/copy";
import { Icon } from "../../design/Icon";
import { NavigationStack } from "../../design/nav";
import { ActionRow, BackButton, BarButton, ConfirmSheet, EmptyState, FieldRow, Row, Section, Sheet, SheetBar, SheetBody, SwipeRow } from "../../design/ui";
import { KitchenActions } from "../../model/kitchenActions";
import { RecipeSeeder, insertSampleData } from "../../model/seeding";
import type { FoodItem, UsageEvent } from "../../model/store";
import { toDateInput } from "../fridge/EditItemSheet";
import { SyncPage } from "./SyncPage";
import { WeeklyChart } from "./WeeklyChart";

type Page = "main" | "staples" | "summary" | "sync";

/** Everything used rarely, behind one button. Short on purpose. */
export function SettingsSheet({ onClose }: { onClose: () => void }) {
  const [page, setPage] = useState<Page>("main");
  const back = () => setPage("main");
  return (
    <Sheet label="Settings" onClose={onClose}>
      <NavigationStack
        pages={[
          { id: "main", content: <SettingsMain onClose={onClose} onOpen={setPage} /> },
          page === "staples" && { id: "staples", content: <StaplesEditor />, onBack: back },
          page === "summary" && { id: "summary", content: <KitchenSummary />, onBack: back },
          page === "sync" && { id: "sync", content: <SyncPage />, onBack: back },
        ]}
      />
    </Sheet>
  );
}

function SettingsMain({ onClose, onOpen }: { onClose: () => void; onOpen: (page: Page) => void }) {
  const { data, preferences, store, now, actions } = useApp();
  const { state: syncState } = useSync();
  const [confirmingClear, setConfirmingClear] = useState(false);
  const missing = RecipeSeeder.missingStarters(store).length;

  return (
    <>
      <SheetBar title="Settings" trailing={<BarButton strong onClick={onClose}>Done</BarButton>} />
      <SheetBody>
        <Section
          header="Recipes"
          footer="Your recipes live in the Recipes tab. Recipes assume you always have your staples, so they never show up as missing."
        >
          <Row onClick={() => onOpen("staples")} chevron>
            <span className="row-title labeled-row-label">Pantry staples</span>
            <span className="row-detail">{preferences.staples.length}</span>
          </Row>
          {missing > 0 ? (
            <ActionRow icon="undo" onClick={() => RecipeSeeder.addMissingStarters(store)}>
              {Copy.restoreRecipes(missing)}
            </ActionRow>
          ) : null}
        </Section>

        <Section header="Your kitchen">
          <ActionRow icon="chart" onClick={() => onOpen("summary")} trailing={<Icon name="chevronRight" size={16} className="row-chevron" />}>
            Used and tossed
          </ActionRow>
          {data.foodItems.length > 0 ? (
            <ActionRow icon="download" onClick={() => downloadCSV(data.foodItems, now)}>
              Export kitchen as CSV
            </ActionRow>
          ) : null}
          <ActionRow
            icon="wand"
            onClick={() => {
              insertSampleData(store, now);
              onClose();
            }}
          >
            Add sample food
          </ActionRow>
          <ActionRow icon="trash" destructive disabled={data.foodItems.length === 0} onClick={() => setConfirmingClear(true)}>
            Remove all food
          </ActionRow>
        </Section>

        <Section header="Sync" footer="Keep your kitchen the same on your phone and computer, through your own Dropbox.">
          <ActionRow
            icon="cloud"
            onClick={() => onOpen("sync")}
            trailing={
              <>
                <span className="row-detail">{syncState.phase === "off" ? "Off" : "On"}</span>
                <Icon name="chevronRight" size={16} className="row-chevron" />
              </>
            }
          >
            Dropbox
          </ActionRow>
        </Section>

        <Section header="About">
          <div className="row about-row">
            <Icon name="info" size={18} />
            <span>Dates are estimates based on typical shelf life. Trust your senses and the pack, and when in doubt, throw it out.</span>
          </div>
          <div className="row about-row">
            <Icon name="lock" size={18} />
            <span>Suggestions come from simple, visible rules. No AI, no account, no tracking. Your kitchen stays on this device, and in your own Dropbox only if you turn on sync.</span>
          </div>
        </Section>
      </SheetBody>

      {confirmingClear ? (
        <ConfirmSheet
          title="Remove all food from your kitchen?"
          message="Your shopping list and recipes stay."
          confirmTitle="Remove all food"
          onConfirm={() => actions.removeAllFood()}
          onClose={() => setConfirmingClear(false)}
        />
      ) : null}
    </>
  );
}

/** Plain-text export of the kitchen, for people who like their data portable. */
export function kitchenCSV(items: FoodItem[]): string {
  const rows = ["name,location,quantity,unit,added,use_by,opened,price"];
  for (const item of items) {
    rows.push(
      [
        `"${item.name.replace(/"/g, '""')}"`,
        item.location,
        formatNumber(item.quantity, 6),
        item.unit,
        toDateInput(item.dateAdded),
        toDateInput(item.expiryDate),
        item.openedDate ? "yes" : "no",
        item.pricePaid != null ? formatNumber(item.pricePaid) : "",
      ].join(","),
    );
  }
  return rows.join("\n");
}

function downloadCSV(items: FoodItem[], now: Date) {
  const blob = new Blob([kitchenCSV(items)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `fridgely-kitchen-${toDateInput(now)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Staples are assumed to be in every kitchen, so recipes never list them as missing. */
function StaplesEditor() {
  const { preferences } = useApp();
  const [newStaple, setNewStaple] = useState("");

  const add = () => {
    const name = newStaple.trim();
    if (name === "") return;
    const staples = [...preferences.staples];
    if (!staples.some((staple) => staple.toLowerCase() === name.toLowerCase())) staples.push(KitchenActions.displayName(name));
    preferences.customStaples = staples;
    setNewStaple("");
  };

  const remove = (staple: string) => {
    preferences.customStaples = preferences.staples.filter((other) => other !== staple);
  };

  return (
    <>
      <SheetBar title="Pantry staples" leading={<BackButton />} />
      <SheetBody>
        <Section footer="Things you always have, like salt or oil. Swipe left to remove one.">
          {preferences.staples.map((staple) => (
            <SwipeRow
              key={staple}
              fullSwipe={false}
              trailing={[{ label: "Delete", icon: "trash", tint: "var(--destructive)", onAction: () => remove(staple) }]}
              menu={[{ label: "Delete", icon: "trash", destructive: true, onSelect: () => remove(staple) }]}
            >
              <div className="row">
                <span className="row-title labeled-row-label">{staple}</span>
                <button type="button" className="row-delete" onClick={() => remove(staple)} aria-label={`Remove ${staple}`} title="Remove">
                  <Icon name="close" size={16} />
                </button>
              </div>
            </SwipeRow>
          ))}
          <FieldRow
            label="Add a staple"
            value={newStaple}
            onChange={setNewStaple}
            placeholder="Add a staple"
            onSubmit={add}
            leading={<Icon name="plus" size={20} className="add-field-icon" />}
          />
        </Section>
        {preferences.customStaples !== null ? (
          <Section>
            <ActionRow onClick={() => (preferences.customStaples = null)}>Restore the defaults</ActionRow>
          </Section>
        ) : null}
      </SheetBody>
    </>
  );
}

/** Start of the week (Sunday or Monday, as the browser's locale has it) for a date. */
function weekStart(date: Date): Date {
  let firstDay = 0;
  try {
    const info = (new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } });
    const week = info.getWeekInfo?.() ?? info.weekInfo;
    if (week) firstDay = week.firstDay % 7;
  } catch {
    firstDay = 0;
  }
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diff = (start.getDay() - firstDay + 7) % 7;
  start.setDate(start.getDate() - diff);
  return start;
}

/** A quiet look at what got used and what got tossed. Information, never a score. */
function KitchenSummary() {
  const { data, now } = useApp();
  const cutoff = now.getTime() - 56 * 86_400_000;
  const recent = data.usageEvents.filter((event) => event.date.getTime() > cutoff);
  const used = recent.filter((event) => event.outcome === "used").length;
  const tossed = recent.filter((event) => event.outcome === "tossed").length;

  return (
    <>
      <SheetBar title="Used and tossed" leading={<BackButton />} />
      <SheetBody>
        {recent.length === 0 ? (
          <EmptyState icon="chart" title="Nothing yet" description="When you mark food as used or tossed, a simple summary appears here." />
        ) : (
          <>
            <Section footer="Last 8 weeks.">
              <div className="row summary-tiles">
                <div className="summary-tile">
                  <span className="summary-value ink-fresh">{used}</span>
                  <span className="row-detail">Used</span>
                </div>
                <div className="summary-tile">
                  <span className="summary-value secondary">{tossed}</span>
                  <span className="row-detail">Tossed</span>
                </div>
              </div>
            </Section>
            <Section header="By week">
              <div className="row chart-row">
                <WeeklyChart weeks={weekly(recent, now)} summary={`Used ${used} and tossed ${tossed === 1 ? "1 item" : `${tossed} items`} over the last 8 weeks`} />
              </div>
            </Section>
          </>
        )}
      </SheetBody>
    </>
  );
}

export interface WeekCount {
  week: Date;
  used: number;
  tossed: number;
}

/** The last eight weeks, oldest first, each with its counts (zero weeks included). */
function weekly(events: UsageEvent[], now: Date): WeekCount[] {
  const current = weekStart(now);
  const weeks: WeekCount[] = [];
  for (let i = 7; i >= 0; i--) {
    const week = new Date(current);
    week.setDate(week.getDate() - i * 7);
    weeks.push({ week, used: 0, tossed: 0 });
  }
  for (const event of events) {
    const start = weekStart(event.date).getTime();
    const bucket = weeks.find((w) => w.week.getTime() === start);
    if (bucket) bucket[event.outcome] += 1;
  }
  return weeks;
}
