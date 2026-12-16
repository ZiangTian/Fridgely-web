import { useState } from "react";
import {
  CookingMode,
  MealPrepPlan,
  MealPrepStorage,
  MealPrepStorageCases,
  QuantityScaler,
  RecipeMatcher,
  UseTodayPlanner,
  type MealSize,
  type ParsedIngredient,
  type Pick,
  type RecipeFilter,
  type RecipeMatch,
  type UseTodayPlan,
} from "../../../core";
import { useApp } from "../../AppContext";
import { Copy, formatLongDate } from "../../design/copy";
import { DishTile, FoodEmoji, StatusBadge, inkClass } from "../../design/food";
import { Icon } from "../../design/Icon";
import {
  Button,
  EmptyState,
  FilterMenu,
  Row,
  Screen,
  Section,
  Segmented,
  SelectMenu,
  SentenceHeader,
  Stepper,
  ToolbarButton,
} from "../../design/ui";
import { idFromCandidateID, snapshot, sortByExpiry } from "../../model/helpers";
import { insertSampleData } from "../../model/seeding";
import type { FoodItem } from "../../model/store";
import { FoodActions } from "../fridge/FoodRow";
import { EditItemSheet } from "../fridge/EditItemSheet";
import { IconPickerSheet } from "../iconPicker/IconPickerSheet";
import { RecipeDetailSheet, RecipeListSheet } from "../recipeDetail/RecipeDetailSheet";
import { SettingsSheet } from "../settings/SettingsSheet";

const RECIPES_SHOWN = 3;

/** The home screen. Answers one question: what should I use today? */
export function TodayView({ onAdd }: { onAdd: () => void }) {
  const app = useApp();
  const { data, now, preferences, kitchen, recipeBook } = app;
  const [filter, setFilter] = useState<RecipeFilter>("bestMatch");
  const [mealSize, setMealSize] = useState<MealSize>("any");
  const [editing, setEditing] = useState<string | null>(null);
  const [iconFor, setIconFor] = useState<FoodItem | null>(null);
  const [openRecipe, setOpenRecipe] = useState<string | null>(null);
  const [showingAll, setShowingAll] = useState(false);
  const [showingSettings, setShowingSettings] = useState(false);

  const items = sortByExpiry(data.foodItems);
  const mode = preferences.cookingMode;

  // Today's plan and matching recipes, worked out from the current kitchen.
  const inventory = items.map((item) => snapshot(item, kitchen));
  const plan = new UseTodayPlanner(kitchen.calculator).plan(inventory, now, mode);
  const matcher = new RecipeMatcher(kitchen.catalog, kitchen.stapleKeys(preferences.staples));
  const sortedRecipes = [...data.savedRecipes].sort((a, b) => a.dateAdded.getTime() - b.dateAdded.getTime());
  const matches = matcher.rank(recipeBook.all(sortedRecipes), {
    inventory,
    focus: plan.focusWeights,
    excluded: plan.excludedFromCooking,
    mode,
    filter,
    mealSize,
  });

  const itemFor = (pick: Pick) => items.find((item) => item.id === pick.item.id) ?? null;
  const editingItem = editing ? data.foodItems.find((item) => item.id === editing) ?? null : null;
  const openRecipeID = openRecipe ? idFromCandidateID(openRecipe) : null;

  return (
    <Screen
      title="Today"
      subtitle={formatLongDate(now)}
      leading={<ToolbarButton icon="gear" label="Settings" onClick={() => setShowingSettings(true)} />}
      trailing={<ToolbarButton icon="plus" label="Add food" onClick={onAdd} />}
    >
      {items.length === 0 ? (
        <EmptyKitchen onAdd={onAdd} />
      ) : (
        <>
          <Section>
            <ModePicker />
          </Section>

          <HeroSection plan={plan} itemFor={itemFor} onEdit={setEditing} onChooseIcon={setIconFor} />

          <Section header={<span id="recipes">{recipesHeader(mealSize, preferences.mode)}</span>}>
            <div className="row filter-row">
              <FilterMenu
                title="Ingredients"
                value={filter}
                defaultValue="bestMatch"
                onChange={setFilter}
                options={[
                  { value: "bestMatch", title: "Best match", icon: "sparkles" },
                  { value: "fewestMissing", title: "Fewest missing", icon: "cart" },
                  { value: "usesExpiring", title: "Uses expiring", icon: "clock" },
                ]}
              />
              <FilterMenu
                title="Meal"
                value={mealSize}
                defaultValue="any"
                onChange={setMealSize}
                options={[
                  { value: "any", title: "Any meal", icon: "forkKnife" },
                  { value: "full", title: "Full meal", icon: "forkKnife" },
                  { value: "small", title: "Small meal", icon: "cup" },
                ]}
              />
            </div>

            {mealSize === "small"
              ? plan.readyToEat.map((pick) => {
                  const item = itemFor(pick);
                  if (!item) return null;
                  return (
                    <FoodActions key={`ready-${pick.id}`} item={item} onEdit={() => setEditing(item.id)} onChooseIcon={() => setIconFor(item)}>
                      <Row onClick={() => setEditing(item.id)}>
                        <ReadyToEatRow item={item} pick={pick} />
                      </Row>
                    </FoodActions>
                  );
                })
              : null}

            {matches.length === 0 && !(mealSize === "small" && plan.readyToEat.length > 0) ? (
              <div className="note-text">{emptyRecipesMessage(mealSize, filter, preferences.mode)}</div>
            ) : (
              <>
                {matches.slice(0, RECIPES_SHOWN).map((match) => (
                  <Row key={match.id} onClick={() => setOpenRecipe(match.recipe.recipe.id)}>
                    <RecipeRow match={match} mode={mode} />
                  </Row>
                ))}
                {matches.length > RECIPES_SHOWN ? (
                  <Row onClick={() => setShowingAll(true)} chevron>
                    <span className="row-title action-row">See all {Copy.recipeCount(matches.length)}</span>
                  </Row>
                ) : null}
              </>
            )}
          </Section>
        </>
      )}

      {editingItem ? <EditItemSheet item={editingItem} onClose={() => setEditing(null)} /> : null}
      {iconFor ? <IconPickerSheet name={iconFor.name} category={iconFor.category} onClose={() => setIconFor(null)} /> : null}
      {openRecipeID ? <RecipeDetailSheet recipeID={openRecipeID} mode={mode} onClose={() => setOpenRecipe(null)} /> : null}
      {showingAll ? <RecipeListSheet title="Recipes" matches={matches} mode={mode} onClose={() => setShowingAll(false)} /> : null}
      {showingSettings ? <SettingsSheet onClose={() => setShowingSettings(false)} /> : null}
    </Screen>
  );
}

function recipesHeader(mealSize: MealSize, mode: "single" | "mealPrep"): string {
  if (mealSize === "small") return "Something small";
  return mode === "mealPrep" ? "Meal prep ideas" : "Cook with what you have";
}

function emptyRecipesMessage(mealSize: MealSize, filter: RecipeFilter, mode: "single" | "mealPrep"): string {
  if (mealSize === "small") {
    return "No small meals with what you have. Recipes you mark as a small meal show up here, along with fruit, yogurt and other food you can just eat.";
  }
  if (filter === "usesExpiring") return "Nothing close to its date is in a recipe yet.";
  if (mode === "mealPrep") return "No recipes keep that long with what you have. Try a shorter time or the freezer.";
  return "No recipe uses what you have yet. Add a favourite in the Recipes tab.";
}

function HeroSection({
  plan,
  itemFor,
  onEdit,
  onChooseIcon,
}: {
  plan: UseTodayPlan;
  itemFor: (pick: Pick) => FoodItem | null;
  onEdit: (id: string) => void;
  onChooseIcon: (item: FoodItem) => void;
}) {
  const { preferences } = useApp();
  const headline = Copy.headline(plan);
  return (
    <Section
      header={<SentenceHeader title={headline.title} subtitle={headline.subtitle} />}
      footer={
        plan.kind === "urgent" && !preferences.learnedSwipe ? (
          <span className="inline-label">
            <Icon name="hand" size={16} />
            Swipe right when you've used something.
          </span>
        ) : undefined
      }
    >
      {plan.picks.length > 0
        ? plan.picks.map((pick) => {
            const item = itemFor(pick);
            if (!item) return null;
            return (
              <FoodActions key={pick.id} item={item} onEdit={() => onEdit(item.id)} onChooseIcon={() => onChooseIcon(item)}>
                <Row onClick={() => onEdit(item.id)}>
                  <PickRow item={item} pick={pick} />
                </Row>
              </FoodActions>
            );
          })
        : undefined}
    </Section>
  );
}

// MARK: - Pieces

/** Single meal vs. meal prep, right on the home screen. */
export function ModePicker() {
  const { preferences } = useApp();
  return (
    <>
      <div className="row segmented-row">
        <Segmented
          label="Cooking"
          value={preferences.mode}
          onChange={(mode) => (preferences.mode = mode)}
          options={[
            { value: "single", title: "Single meal" },
            { value: "mealPrep", title: "Meal prep" },
          ]}
        />
      </div>
      {preferences.mode === "mealPrep" ? (
        <>
          <Stepper
            label="Meals"
            value={preferences.mealPrepMeals}
            min={MealPrepPlan.mealRange.min}
            max={MealPrepPlan.mealRange.max}
            onChange={(value) => (preferences.mealPrepMeals = value)}
          >
            <Icon name="stack" size={20} className="ink-fresh" />
            {Copy.servingsNote(preferences.mealPrepMeals, preferences.mealPrepMeals, true)}
          </Stepper>
          <div className="row labeled-row">
            <span className="labeled-row-label stepper-label">
              <Icon name={MealPrepStorage.isFreezer(preferences.mealPrepStorage) ? "snowflake" : "fridge"} size={20} className="ink-fresh" />
              Keeps in
            </span>
            <SelectMenu
              label="Keeps in"
              value={preferences.mealPrepStorage}
              onChange={(value) => (preferences.mealPrepStorage = value)}
              options={MealPrepStorageCases.map((storage) => ({ value: storage, title: Copy.mealPrepStorage(storage) }))}
            />
          </div>
        </>
      ) : null}
    </>
  );
}

/** A "use today" item: the food's emoji, its name, one plain reason and a short badge. */
function PickRow({ item, pick }: { item: FoodItem; pick: Pick }) {
  const { kitchen, now } = useApp();
  const relative = kitchen.calculator.relative(item.expiryDate, now);
  const parts = [Copy.reason(pick.reason)];
  if (item.openedDate) parts.push("Opened");
  const quantity = Copy.quantity(item.quantity, item.unit);
  if (quantity) parts.push(quantity);
  const detail = parts.join(" · ");
  return (
    <>
      <FoodEmoji name={item.name} category={item.category} size={28} />
      <span className="row-main">
        <span className="row-title is-strong">{item.name}</span>
        <span className={pick.status === "expired" ? `row-detail ${inkClass(pick.status)}` : "row-detail"}>{detail}</span>
      </span>
      <StatusBadge status={pick.status} text={Copy.badge(relative)} />
    </>
  );
}

/** Food that needs using and needs no cooking: "Drink the milk". Swipe to mark it used. */
function ReadyToEatRow({ item, pick }: { item: FoodItem; pick: Pick }) {
  return (
    <>
      <FoodEmoji name={item.name} category={item.category} size={28} />
      <span className="row-main">
        <span className="row-title is-strong">{Copy.eatAsIs(item.name, item.category)}</span>
        <span className="row-detail">{Copy.reason(pick.reason)}. No cooking needed.</span>
      </span>
    </>
  );
}

/**
 * A recipe suggestion: its dish, what it uses and what's missing, with amounts scaled to
 * what you're cooking (one serving, or your meal-prep count).
 */
export function RecipeRow({ match, mode }: { match: RecipeMatch; mode: CookingMode }) {
  const { kitchen } = useApp();
  const recipe = match.recipe.recipe;
  const target = CookingMode.targetServings(mode);
  const scaler = new QuantityScaler(kitchen.catalog.cleaner);
  const factor = target / Math.max(1, recipe.servings);

  /** "30 g feta": the recipe line scaled and trimmed to its amount and food. */
  const amount = (ingredient: ParsedIngredient) => Copy.shortIngredient(scaler.scale(ingredient.line, factor).text, ingredient.name, scaler);

  // Per serving for one meal; per meal and in all for meal prep.
  let nutrition: string | null = null;
  const each = Copy.nutrition(recipe.caloriesPerServing, recipe.proteinPerServing);
  if (each) {
    const all = Copy.nutrition(recipe.caloriesPerServing, recipe.proteinPerServing, target);
    nutrition = CookingMode.isMealPrep(mode) && target > 1 && all ? `${each} a meal, ${all} in all` : `${each} a serving`;
  }

  return (
    <span className="recipe-row">
      <DishTile title={recipe.title} size={48} />
      <span className="row-main">
        <span className="row-headline">{recipe.title}</span>
        <span className="row-caption">{Copy.servingsNote(target, recipe.servings, CookingMode.isMealPrep(mode))}</span>
        {nutrition ? (
          <span className="row-caption inline-label">
            <Icon name="flame" size={14} />
            {nutrition}
          </span>
        ) : null}
        {match.used.length > 0 ? <span className="row-detail">{Copy.usesAmounts(match.used.map((used) => amount(used.ingredient)))}</span> : null}
        <span className={match.missing.length === 0 ? "row-detail inline-label ink-fresh" : "row-detail inline-label"}>
          <Icon name={match.missing.length === 0 ? "checkCircle" : "cart"} size={16} />
          {match.missing.length === 0 ? Copy.needs([]) : Copy.needsAmounts(match.missing.map(amount))}
        </span>
      </span>
    </span>
  );
}

/** First run: one obvious action, plus a way to look around with sample food. */
function EmptyKitchen({ onAdd }: { onAdd: () => void }) {
  const { store, now } = useApp();
  return (
    <EmptyState
      art="🥬 🥚 🍅"
      title="What's in your fridge?"
      description="Add what you have and Fridgely will tell you what to use first, so nothing goes to waste."
    >
      <Button variant="prominent" large onClick={onAdd}>
        Add groceries
      </Button>
      <Button variant="plain" onClick={() => insertSampleData(store, now)}>
        Explore with sample food
      </Button>
    </EmptyState>
  );
}
