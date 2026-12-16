import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useApp, useToast } from "./AppContext";
import { Icon, type IconName } from "./design/Icon";
import { ToastView } from "./design/ui";
import { AddItemSheet } from "./features/addItem/AddItemSheet";
import { FridgeView } from "./features/fridge/FridgeView";
import { RecipesView } from "./features/recipes/RecipesView";
import { ShopView } from "./features/shop/ShopView";
import { TodayView } from "./features/today/TodayView";
import { RecipeSeeder, insertSampleData } from "./model/seeding";

export type Tab = "today" | "fridge" | "recipes" | "shop";

const tabs: { id: Tab; title: string; icon: IconName }[] = [
  { id: "today", title: "Today", icon: "forkKnife" },
  { id: "fridge", title: "Fridge", icon: "fridge" },
  { id: "recipes", title: "Recipes", icon: "book" },
  { id: "shop", title: "Shop", icon: "cart" },
];

function initialTab(): Tab {
  const hash = window.location.hash.replace("#", "");
  return tabs.some((tab) => tab.id === hash) ? (hash as Tab) : "today";
}

/**
 * Four tabs: what to use today, what's in the kitchen, your recipes, what to buy.
 * Rare settings live behind one button on Today.
 */
export function App() {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [showingAdd, setShowingAdd] = useState(false);
  const { store, preferences, clock } = useApp();
  const toaster = useToast();
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const firstTab = useRef(true);

  useEffect(() => {
    RecipeSeeder.seedIfNeeded(store, preferences);
  }, [store, preferences]);

  // Keep the address in step with the tab, so reloads and the back button land in the same place.
  useEffect(() => {
    const target = `#${tab}`;
    if (window.location.hash !== target) history.replaceState(null, "", target);
  }, [tab]);

  // The glass pill stretches as it travels to the new tab, then settles.
  useEffect(() => {
    if (firstTab.current) {
      firstTab.current = false;
      return;
    }
    const pill = indicatorRef.current;
    if (!pill || typeof pill.animate !== "function") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    pill.animate([{ scale: "1 1" }, { scale: "1.14 0.92", offset: 0.35 }, { scale: "1 1" }], {
      duration: 460,
      easing: "ease-out",
    });
  }, [tab]);

  // Changes saved in another tab or window show up here too.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === store.storageKey) store.reloadFromStorage();
      if (event.key === preferences.storageKey) preferences.reloadFromStorage();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [store, preferences]);

  // Development-only launch options for screenshots and manual testing,
  // e.g. ?sample=1&tab=shop&add=1.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("sample") === "1" && store.data.foodItems.length === 0) insertSampleData(store, clock.now);
    const requested = params.get("tab");
    if (requested && tabs.some((t) => t.id === requested)) setTab(requested as Tab);
    if (params.get("add") === "1") setShowingAdd(true);
    // Runs once per load, on purpose.
  }, []);

  // Command-N (or Ctrl-N where the browser allows it) opens Add food from Today and Fridge.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "n" && (tab === "today" || tab === "fridge")) {
        if (document.querySelector("dialog[open]")) return;
        event.preventDefault();
        setShowingAdd(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab]);

  const onAdd = () => setShowingAdd(true);

  const tabbarStyle = { "--tab-index": tabs.findIndex((item) => item.id === tab), "--tab-count": tabs.length } as CSSProperties;

  return (
    <div className="app">
      <div className="scroll-edge" aria-hidden="true" />
      <nav className="tabbar" role="tablist" aria-label="Fridgely" style={tabbarStyle}>
        <div className="brand" aria-hidden="true">
          <img src="./icons/icon-192.png" alt="" />
          Fridgely
        </div>
        <span className="tab-indicator" ref={indicatorRef} aria-hidden="true" />
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`panel-${item.id}`}
            className="tab"
            onClick={() => {
              setTab(item.id);
              window.scrollTo({ top: 0 });
            }}
          >
            <Icon name={item.icon} size={22} />
            <span>{item.title}</span>
          </button>
        ))}
      </nav>
      <div className="tab-panel" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "today" ? <TodayView onAdd={onAdd} /> : null}
        {tab === "fridge" ? <FridgeView onAdd={onAdd} /> : null}
        {tab === "recipes" ? <RecipesView /> : null}
        {tab === "shop" ? <ShopView /> : null}
      </div>
      {showingAdd ? <AddItemSheet onClose={() => setShowingAdd(false)} /> : null}
      <ToastView toast={toaster.current} onUndo={() => toaster.performUndo()} onDismiss={() => toaster.dismiss()} />
    </div>
  );
}
