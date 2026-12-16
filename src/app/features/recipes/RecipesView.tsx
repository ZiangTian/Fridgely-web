import { useState } from "react";
import { CuisineCases, RecipeMatcher, type Cuisine, type RecipeMatch } from "../../../core";
import { useApp } from "../../AppContext";
import { Copy } from "../../design/copy";
import { DishTile } from "../../design/food";
import { Icon } from "../../design/Icon";
import { Button, EmptyState, FilterChip, MenuButton, Row, Screen, Section, SwipeRow } from "../../design/ui";
import { snapshot, sortByExpiry } from "../../model/helpers";
import { RecipeSeeder } from "../../model/seeding";
import type { SavedRecipe } from "../../model/store";
import { RecipeDetailSheet } from "../recipeDetail/RecipeDetailSheet";
import { RecipeEditorSheet } from "./RecipeEditor";
import { RecipeImportSheet } from "./RecipeImportSheet";

/**
 * The recipe collection: every recipe, built-in or added, grouped by cuisine. Add one by
 * typing it in or importing it; tap one for its checklist.
 */
export function RecipesView() {
  const { data, kitchen, preferences, recipeBook, store, toaster } = useApp();
  const [cuisine, setCuisine] = useState<Cuisine | null>(null);
  const [smallOnly, setSmallOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState<"manual" | "importing" | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const recipes = [...data.savedRecipes].sort((a, b) => a.title.localeCompare(b.title));
  const inventory = sortByExpiry(data.foodItems).map((item) => snapshot(item, kitchen));
  const matcher = new RecipeMatcher(kitchen.catalog, kitchen.stapleKeys(preferences.staples));

  /** Cuisines that have at least one recipe, in the order of the list. */
  const present = new Set(recipes.map((recipe) => recipe.cuisine));
  const presentCuisines = CuisineCases.filter((c) => present.has(c));
  /** The chosen cuisine, forgotten once it has no recipes. */
  const activeCuisine = cuisine && presentCuisines.includes(cuisine) ? cuisine : null;

  const query = search.trim().toLowerCase();
  const visible = recipes.filter(
    (recipe) =>
      (activeCuisine ? recipe.cuisine === activeCuisine : true) &&
      (!smallOnly || recipe.isSmallMeal) &&
      (query === "" || recipe.title.toLowerCase().includes(query) || recipe.ingredientLines.some((line) => line.toLowerCase().includes(query))),
  );
  const sections = CuisineCases.map((c) => ({ cuisine: c, recipes: visible.filter((recipe) => recipe.cuisine === c) })).filter(
    (section) => section.recipes.length > 0,
  );

  const noMatchMessage = (() => {
    if (query !== "") return `No recipes match “${search.trim()}” with these filters.`;
    if (smallOnly && activeCuisine) return `No ${Copy.cuisine(activeCuisine)} small meals yet.`;
    if (smallOnly) return "No small meals yet. Mark a recipe as a small meal when you edit it.";
    return "No recipes match these filters.";
  })();

  const deleteRecipe = (recipe: SavedRecipe) => {
    store.change((d) => {
      d.savedRecipes = d.savedRecipes.filter((other) => other.id !== recipe.id);
    });
    toaster.show(`Deleted ${recipe.title}`, "trash", () =>
      store.change((d) => {
        d.savedRecipes.push(recipe);
      }),
    );
  };

  return (
    <Screen
      title="Recipes"
      subtitle={Copy.recipeCount(recipes.length)}
      trailing={
        <MenuButton
          icon="plus"
          label="Add recipe"
          items={[
            { label: "Type it in", icon: "pencilSquare", onSelect: () => setAdding("manual") },
            { label: "Import from a link or screenshot", icon: "importDown", onSelect: () => setAdding("importing") },
          ]}
        />
      }
    >
      {recipes.length === 0 ? (
        <EmptyState
          art="🍝 🥗 🍛"
          title="Your recipes live here"
          description="Type one in, or import it from a link or a screenshot. Fridgely keeps the ingredients and how many it serves."
        >
          <Button variant="prominent" large onClick={() => setAdding("manual")}>
            Type in a recipe
          </Button>
          <Button variant="plain" onClick={() => setAdding("importing")}>
            Import a recipe
          </Button>
          {RecipeSeeder.missingStarters(store).length > 0 ? (
            <Button variant="plain" onClick={() => RecipeSeeder.addMissingStarters(store)}>
              Add the built-in recipes
            </Button>
          ) : null}
        </EmptyState>
      ) : (
        <>
          <div className="search-field">
            <Icon name="search" size={18} />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search recipes"
              aria-label="Search recipes"
              enterKeyHint="search"
            />
          </div>

          {/* The chips stay put even when nothing matches, so there's always a way back. */}
          <div className="chip-scroller" role="group" aria-label="Filter recipes">
            <FilterChip title="All" isOn={activeCuisine === null} onClick={() => setCuisine(null)} />
            <FilterChip title="Small meals" icon="cup" isOn={smallOnly} onClick={() => setSmallOnly(!smallOnly)} />
            {presentCuisines.map((option) => (
              <FilterChip key={option} title={Copy.cuisine(option)} isOn={activeCuisine === option} onClick={() => setCuisine(activeCuisine === option ? null : option)} />
            ))}
          </div>

          {sections.length === 0 ? (
            <Section>
              <div className="note-block">
                <p>{noMatchMessage}</p>
                <Button
                  onClick={() => {
                    setCuisine(null);
                    setSmallOnly(false);
                    setSearch("");
                  }}
                >
                  Show all recipes
                </Button>
              </div>
            </Section>
          ) : null}

          {sections.map((section) => (
            <Section key={section.cuisine} header={Copy.cuisine(section.cuisine)}>
              {section.recipes.map((recipe) => (
                <SwipeRow
                  key={recipe.id}
                  fullSwipe={false}
                  trailing={[{ label: "Delete", icon: "trash", tint: "var(--destructive)", onAction: () => deleteRecipe(recipe) }]}
                  menu={[
                    { label: "Open", icon: "book", onSelect: () => setOpen(recipe.id) },
                    { label: "Delete", icon: "trash", destructive: true, onSelect: () => deleteRecipe(recipe) },
                  ]}
                >
                  <Row onClick={() => setOpen(recipe.id)} label={`${recipe.title}. Shows ingredients`}>
                    <RecipeCollectionRow recipe={recipe} match={matcher.checklist(recipeBook.prepared(recipe), { inventory, focus: new Map() })} />
                  </Row>
                </SwipeRow>
              ))}
            </Section>
          ))}
        </>
      )}

      {adding === "manual" ? <RecipeEditorSheet recipe={null} draft={null} onClose={() => setAdding(null)} /> : null}
      {adding === "importing" ? <RecipeImportSheet onClose={() => setAdding(null)} /> : null}
      {open ? <RecipeDetailSheet recipeID={open} mode={preferences.cookingMode} onClose={() => setOpen(null)} /> : null}
    </Screen>
  );
}

/** A recipe in the collection: its dish, how many it serves, and how much of it is at home. */
function RecipeCollectionRow({ recipe, match }: { recipe: SavedRecipe; match: RecipeMatch }) {
  const parts = [`Serves ${recipe.servings}`, Copy.ingredientCount(recipe.ingredientLines.length)];
  if (recipe.isSmallMeal) parts.push("Small meal");
  const have = match.usedItems.length;
  const haveLine = have === 0 ? null : match.missing.length === 0 ? "You have everything" : `You have ${have} of ${have + match.missing.length}`;
  return (
    <>
      <DishTile title={recipe.title} size={44} />
      <span className="row-main">
        <span className="row-headline">{recipe.title}</span>
        <span className="row-caption">{parts.join(" · ")}</span>
        {haveLine ? <span className="row-caption is-strong">{haveLine}</span> : null}
      </span>
    </>
  );
}
