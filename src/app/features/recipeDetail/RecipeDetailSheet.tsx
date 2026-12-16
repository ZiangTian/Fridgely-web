import { useState } from "react";
import {
  CookingMode,
  QuantityScaler,
  RecipeMatcher,
  ShoppingAdvisor,
  UseTodayPlanner,
  type InventoryItem,
  type ParsedIngredient,
  type RecipeMatch,
} from "../../../core";
import { useApp } from "../../AppContext";
import { Copy } from "../../design/copy";
import { DishTile, FoodEmoji } from "../../design/food";
import { Icon, type IconName } from "../../design/Icon";
import { NavigationStack } from "../../design/nav";
import { ActionRow, BarButton, Button, EmptyState, LabeledRow, Row, Section, Sheet, SheetBar, SheetBody, Stepper } from "../../design/ui";
import { idFromCandidateID, snapshot, sortByExpiry } from "../../model/helpers";
import type { Removal, ShoppingChange } from "../../model/kitchenActions";
import { RecipeEditor } from "../recipes/RecipeEditor";
import { RecipeRow } from "../today/TodayView";

/**
 * One recipe from the collection, looked up by id so it stays current after edits and
 * works for any recipe, even one that uses nothing in the kitchen yet.
 */
export function RecipeDetailSheet({ recipeID, mode, onClose }: { recipeID: string; mode: CookingMode; onClose: () => void }) {
  const { data, kitchen, now, preferences, recipeBook, store, toaster } = useApp();
  const [editing, setEditing] = useState(false);
  const saved = data.savedRecipes.find((recipe) => recipe.id === recipeID) ?? null;

  /** The have/need checklist against what's in the kitchen right now. */
  const match = (() => {
    if (!saved) return null;
    const inventory = sortByExpiry(data.foodItems).map((item) => snapshot(item, kitchen));
    const plan = new UseTodayPlanner(kitchen.calculator).plan(inventory, now, mode);
    const usable = inventory.filter((item) => !plan.excludedFromCooking.has(item.id));
    const matcher = new RecipeMatcher(kitchen.catalog, kitchen.stapleKeys(preferences.staples));
    return matcher.checklist(recipeBook.prepared(saved), { inventory: usable, focus: plan.focusWeights, mode });
  })();

  const deleteRecipe = () => {
    if (!saved) return;
    onClose();
    store.change((d) => {
      d.savedRecipes = d.savedRecipes.filter((recipe) => recipe.id !== saved.id);
    });
    toaster.show(`Deleted ${saved.title}`, "trash", () =>
      store.change((d) => {
        d.savedRecipes.push(saved);
      }),
    );
  };

  return (
    <Sheet label={saved?.title ?? "Recipe"} onClose={onClose}>
      {!saved || !match ? (
        <>
          <SheetBar title="" trailing={<BarButton strong onClick={onClose}>Done</BarButton>} />
          <SheetBody>
            <EmptyState icon="book" title="This recipe is gone" />
          </SheetBody>
        </>
      ) : (
        <NavigationStack
          pages={[
            { id: "checklist", content: <RecipeChecklist match={match} mode={mode} onEdit={() => setEditing(true)} onClose={onClose} /> },
            editing && {
              id: "edit",
              content: <RecipeEditor recipe={saved} draft={null} onDone={() => setEditing(false)} onDelete={deleteRecipe} />,
              onBack: () => setEditing(false),
            },
          ]}
        />
      )}
    </Sheet>
  );
}

type LineState = "have" | "need" | "staple" | "optional" | "note";

/** One original recipe line with its state. */
interface Line {
  text: string;
  state: LineState;
  detail: string | null;
  missing: ParsedIngredient | null;
}

type ListStatus = "notOnList" | "addedNow" | "alreadyOnList";

/**
 * Ingredient checklist for one recipe: what you have, what you need, and a link to the
 * original for the method. Fridgely never stores or shows cooking steps.
 */
function RecipeChecklist({ match, mode, onEdit, onClose }: { match: RecipeMatch; mode: CookingMode; onEdit: () => void; onClose: () => void }) {
  const { data, kitchen, now, actions } = useApp();
  /** What this visit put on the shopping list, by food, so a misclick can be taken back. Forgotten when the recipe closes. */
  const [sent, setSent] = useState<Record<string, ShoppingChange[]>>({});
  /** How many servings to make. Starts at one, or the meal-prep count, and can be changed here. */
  const [servings, setServings] = useState(() => CookingMode.targetServings(mode));
  const [showingCooked, setShowingCooked] = useState(false);

  const recipe = match.recipe.recipe;
  const scaler = new QuantityScaler(kitchen.catalog.cleaner);
  const factor = servings / Math.max(1, recipe.servings);
  const normalizer = kitchen.normalizer;
  const openList = data.shoppingItems.filter((item) => !item.isChecked);

  const listKey = (ingredient: ParsedIngredient) => normalizer.keyForItemName(ingredient.name);
  const status = (ingredient: ParsedIngredient): ListStatus => {
    const key = listKey(ingredient);
    if (sent[key]) return "addedNow";
    return openList.some((item) => normalizer.keyForItemName(item.name) === key) ? "alreadyOnList" : "notOnList";
  };

  /**
   * Each line's state comes from its food, so a food listed twice ("butter" for the pan and
   * for the sauce) reads the same on both lines. A line naming two foods ("salt and pepper")
   * shows the one that needs the most attention.
   */
  const lines: Line[] = recipe.ingredients.map((raw) => {
    const trimmed = raw.trim();
    const text = scaler.scale(trimmed, factor).text;
    const foods = match.recipe.ingredients.filter((ingredient) => ingredient.line === trimmed);
    if (foods.length === 0) return { text, state: "note", detail: null, missing: null };
    const keys = new Set(foods.map((food) => food.key));
    const missing = match.missing.find((ingredient) => keys.has(ingredient.key));
    if (missing) return { text, state: "need", detail: null, missing };
    const used = match.used.find((u) => keys.has(u.ingredient.key));
    if (used) {
      const relative = used.isFocus ? Copy.relative(kitchen.calculator.relative(used.item.expiry, now)) : null;
      return { text, state: "have", detail: relative ? `You have it · ${relative}` : "You have it", missing: null };
    }
    if (match.staples.some((staple) => keys.has(staple.key))) return { text, state: "staple", detail: "Pantry staple", missing: null };
    return { text, state: "optional", detail: "Optional", missing: null };
  });

  const remainingMissing = match.missing.filter((ingredient) => status(ingredient) === "notOnList");

  /**
   * Puts missing ingredients on the list with the amount this many servings needs,
   * remembering what changed so each one can be taken back while the recipe is open.
   */
  const addToList = (ingredients: ParsedIngredient[]) => {
    const advisor = new ShoppingAdvisor(kitchen);
    const next = { ...sent };
    for (const ingredient of ingredients) {
      if (status(ingredient) !== "notOnList") continue;
      const result = actions.addToShoppingList([advisor.requestFor(ingredient, factor)], recipe.title);
      next[listKey(ingredient)] = result.changes;
    }
    setSent(next);
    navigator.vibrate?.(10);
  };

  /** Undoes a misclick: takes the food back off the list. */
  const takeBack = (ingredient: ParsedIngredient) => {
    const key = listKey(ingredient);
    const changes = sent[key];
    if (!changes) return;
    actions.revert(changes);
    const next = { ...sent };
    delete next[key];
    setSent(next);
  };

  const have = match.usedItems.length;
  const summary =
    match.missing.length === 0
      ? "You have everything you need"
      : have === 0
        ? "Nothing for this in your kitchen yet"
        : `You have ${have} of ${have + match.missing.length} ingredients`;
  const tags = [Copy.cuisine(recipe.cuisine), ...(recipe.isSmallMeal ? ["Small meal"] : [])].join(" · ");
  const addMissingTitle =
    remainingMissing.length === 1 ? `Add ${Copy.sentenceName(remainingMissing[0].name)} to the list` : `Add ${remainingMissing.length} missing to the list`;
  const each = Copy.nutrition(recipe.caloriesPerServing, recipe.proteinPerServing);
  const all = Copy.nutrition(recipe.caloriesPerServing, recipe.proteinPerServing, servings);

  let host: string | null = null;
  if (recipe.sourceURL) {
    try {
      host = new URL(recipe.sourceURL).host;
    } catch {
      host = recipe.sourceURL;
    }
  }
  const searchURL = (() => {
    const url = new URL("https://duckduckgo.com/");
    url.searchParams.set("q", `${recipe.title} recipe`);
    return url.toString();
  })();

  return (
    <>
      <SheetBar title="" leading={<BarButton onClick={onEdit}>Edit</BarButton>} trailing={<BarButton strong onClick={onClose}>Done</BarButton>} />
      <SheetBody>
        <div className="recipe-hero">
          <DishTile title={recipe.title} size={64} />
          <h2>{recipe.title}</h2>
          <p className="row-detail">{tags}</p>
          <p className="recipe-summary">{summary}</p>
        </div>

        <Section header="How much to make" footer={Copy.recipeServes(recipe.servings, recipe.origin)}>
          <Stepper label="Servings" value={servings} min={1} max={24} onChange={setServings}>
            {Copy.servingCount(servings)}
          </Stepper>
          {each && all ? (
            <LabeledRow
              label={
                <span className="inline-label">
                  <Icon name="flame" size={18} className="ink-fresh" />
                  {servings === 1 ? "Per serving" : "In all"}
                </span>
              }
            >
              <span className="stacked-value">
                <span>{servings === 1 ? each : all}</span>
                {servings > 1 ? <span className="row-caption">{each} each</span> : null}
              </span>
            </LabeledRow>
          ) : null}
        </Section>

        <Section header="Ingredients">
          {lines.map((line, index) => (
            <IngredientLineRow
              key={index}
              line={line}
              listStatus={line.missing ? status(line.missing) : "notOnList"}
              onToggle={() => {
                if (!line.missing) return;
                if (status(line.missing) === "addedNow") takeBack(line.missing);
                else addToList([line.missing]);
              }}
            />
          ))}
        </Section>

        {remainingMissing.length > 0 ? (
          <div className="section">
            <Button variant="prominent" large wide icon="cartPlus" onClick={() => addToList(remainingMissing)}>
              {addMissingTitle}
            </Button>
          </div>
        ) : null}

        <Section
          footer={recipe.sourceURL ? "Fridgely keeps only the ingredients. The method stays with the people who wrote it." : "Got a link to the steps? Add it with Edit."}
        >
          {recipe.sourceURL ? (
            <a className="row row-button action-row link-row" href={recipe.sourceURL} target="_blank" rel="noopener noreferrer">
              <Icon name="globe" size={20} />
              <span className="row-main">
                <span>View recipe</span>
                <span className="row-caption">{host}</span>
              </span>
              <Icon name="external" size={14} />
            </a>
          ) : (
            <a className="row row-button action-row link-row" href={searchURL} target="_blank" rel="noopener noreferrer">
              <Icon name="search" size={20} />
              <span className="row-main">Find the method online</span>
              <Icon name="external" size={14} />
            </a>
          )}
        </Section>

        {match.usedItems.length > 0 ? (
          <Section footer="Marks what you used so your kitchen stays up to date.">
            <ActionRow icon="pan" onClick={() => setShowingCooked(true)}>
              I cooked this
            </ActionRow>
          </Section>
        ) : null}
      </SheetBody>

      {showingCooked ? (
        <CookedItSheet
          items={match.usedItems}
          onClose={() => setShowingCooked(false)}
          onDone={() => {
            setShowingCooked(false);
            onClose();
          }}
        />
      ) : null}
    </>
  );
}

function IngredientLineRow({ line, listStatus, onToggle }: { line: Line; listStatus: ListStatus; onToggle: () => void }) {
  if (line.state === "note") {
    return (
      <div className="row">
        <span className="row-detail ingredient-note">{line.text}</span>
      </div>
    );
  }
  const symbol: IconName =
    line.state === "have"
      ? "checkCircle"
      : line.state === "need"
        ? listStatus === "notOnList"
          ? "circle"
          : "cart"
        : line.state === "staple"
          ? "circleDotted"
          : "circleDashed";
  const tint = line.state === "have" ? "ink-accent" : line.state === "need" ? "ink-soon" : "secondary";
  const detail =
    line.state === "need"
      ? listStatus === "notOnList"
        ? "You need this"
        : listStatus === "addedNow"
          ? "Added to your list. Tap again to take it back."
          : "On your list"
      : line.detail;
  const muted = line.state === "staple" || line.state === "optional";
  return (
    <div className="row ingredient-row">
      <Icon name={symbol} size={22} className={`ingredient-symbol ${tint}`} />
      <span className="row-main">
        <span className={muted ? "row-title is-muted" : "row-title"}>{line.text}</span>
        {detail ? <span className="row-caption">{detail}</span> : null}
      </span>
      {line.state === "need" && listStatus !== "alreadyOnList" ? (
        <button
          type="button"
          className="ingredient-toggle"
          onClick={onToggle}
          aria-label={listStatus === "addedNow" ? "Remove from the shopping list" : "Add to the shopping list"}
          title={listStatus === "addedNow" ? "Take it back" : "Add to the shopping list"}
        >
          <Icon name={listStatus === "addedNow" ? "checkCircle" : "plus"} size={22} />
        </button>
      ) : null}
    </div>
  );
}

/** After cooking: mark what was used, pre-selected, in one tap. */
function CookedItSheet({ items, onClose, onDone }: { items: InventoryItem[]; onClose: () => void; onDone: () => void }) {
  const { data, actions, toaster } = useApp();
  const [selected, setSelected] = useState<Set<string>>(() => new Set(items.map((item) => item.id)));

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const markUsed = () => {
    const removals: Removal[] = [];
    for (const id of selected) {
      const item = data.foodItems.find((food) => food.id === id);
      if (item) removals.push(actions.remove(item, "used"));
    }
    onDone();
    if (removals.length === 0) return;
    toaster.show(`${removals.length === 1 ? "1 item" : `${removals.length} items`} used up`, "checkCircle", () => removals.forEach((removal) => actions.undo(removal)));
  };

  return (
    <Sheet label="Nice cooking" onClose={onClose} size="short">
      <SheetBar
        title="Nice cooking"
        leading={<BarButton onClick={onClose}>Cancel</BarButton>}
        trailing={
          <BarButton strong onClick={markUsed}>
            {selected.size === 0 ? "Done" : `Mark ${selected.size} used`}
          </BarButton>
        }
      />
      <SheetBody>
        <Section header="What did you use up?" footer="Leave anything you still have some of unticked.">
          {items.map((item) => (
            <Row key={item.id} onClick={() => toggle(item.id)}>
              <span role="checkbox" aria-checked={selected.has(item.id)} className="check-mark">
                <Icon name={selected.has(item.id) ? "checkCircle" : "circle"} size={24} className={selected.has(item.id) ? "ink-accent" : "secondary"} />
              </span>
              <FoodEmoji name={item.name} category={item.category} size={24} />
              <span className="row-title">{item.name}</span>
            </Row>
          ))}
        </Section>
      </SheetBody>
    </Sheet>
  );
}

/** Every matching recipe, for when the top three aren't enough. */
export function RecipeListSheet({ title, matches, mode, onClose }: { title: string; matches: RecipeMatch[]; mode: CookingMode; onClose: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const openID = open ? idFromCandidateID(open) : null;
  return (
    <Sheet label={title} onClose={onClose}>
      <SheetBar title={title} trailing={<BarButton strong onClick={onClose}>Done</BarButton>} />
      <SheetBody>
        <Section>
          {matches.map((match) => (
            <Row key={match.id} onClick={() => setOpen(match.recipe.recipe.id)}>
              <RecipeRow match={match} mode={mode} />
            </Row>
          ))}
        </Section>
      </SheetBody>
      {openID ? <RecipeDetailSheet recipeID={openID} mode={mode} onClose={() => setOpen(null)} /> : null}
    </Sheet>
  );
}
