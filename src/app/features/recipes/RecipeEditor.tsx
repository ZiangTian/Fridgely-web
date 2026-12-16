import { useState } from "react";
import { AssistantRecipeFormat, CuisineCases, type Cuisine } from "../../../core";
import { useApp } from "../../AppContext";
import { Copy, formatNumber } from "../../design/copy";
import { DishTile } from "../../design/food";
import { useNavigationPage } from "../../design/nav";
import { ActionRow, BackButton, BarButton, ConfirmSheet, FieldRow, LabeledRow, Section, SelectMenu, Sheet, SheetBar, SheetBody, Stepper, ToggleRow } from "../../design/ui";
import { linkFrom } from "../../model/helpers";
import { makeSavedRecipe, type SavedRecipe } from "../../model/store";

/** A recipe read from an assistant's reply, waiting to be checked and saved. */
export interface RecipeDraft {
  title: string;
  /** Null when the source didn't say. */
  servings: number | null;
  ingredients: string[];
  sourceURL: string | null;
  cuisine: Cuisine | null;
  isSmallMeal: boolean | null;
  caloriesPerServing: number | null;
  proteinPerServing: number | null;
}

const formatProtein = (value: number) => formatNumber(value, 1);

/**
 * Create, check or edit a recipe: title, how many it serves, cuisine, small meal, one
 * ingredient per line, and an optional link to the steps. Shown as a page inside a sheet;
 * pushed onto another page, it has a back button instead of Cancel.
 */
export function RecipeEditor({
  recipe,
  draft,
  onDone,
  onDelete,
}: {
  recipe: SavedRecipe | null;
  draft: RecipeDraft | null;
  /** Called after saving, or on Cancel for a new recipe. */
  onDone: () => void;
  /** Offered when editing an existing recipe. */
  onDelete?: () => void;
}) {
  const { store, toaster } = useApp();
  const canGoBack = useNavigationPage()?.backTitle != null;
  const [title, setTitle] = useState(() => recipe?.title ?? draft?.title ?? "");
  const [servings, setServings] = useState(() => recipe?.servings ?? Math.min(Math.max(draft?.servings ?? 2, 1), 24));
  const [cuisine, setCuisine] = useState<Cuisine>(() => recipe?.cuisine ?? draft?.cuisine ?? "other");
  const [isSmallMeal, setIsSmallMeal] = useState(() => recipe?.isSmallMeal ?? draft?.isSmallMeal ?? false);
  const [ingredients, setIngredients] = useState(() => (recipe?.ingredientLines ?? draft?.ingredients ?? []).join("\n"));
  const [link, setLink] = useState(() => recipe?.sourceURLString ?? draft?.sourceURL ?? "");
  const [caloriesText, setCaloriesText] = useState(() => {
    const value = recipe ? recipe.caloriesPerServing : draft?.caloriesPerServing;
    return value != null ? String(value) : "";
  });
  const [proteinText, setProteinText] = useState(() => {
    const value = recipe ? recipe.proteinPerServing : draft?.proteinPerServing;
    return value != null ? formatProtein(value) : "";
  });
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const lines = ingredients
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const canSave = title.trim() !== "" && lines.length > 0;
  const navigationTitle = recipe ? "Edit recipe" : draft ? "Check the recipe" : "New recipe";

  const calories = (() => {
    const value = AssistantRecipeFormat.decimal(caloriesText);
    if (value == null) return null;
    const rounded = Math.round(value);
    return rounded > 0 ? rounded : null;
  })();
  const protein = (() => {
    const value = AssistantRecipeFormat.decimal(proteinText);
    return value != null && value > 0 ? value : null;
  })();

  const save = () => {
    if (!canSave) return;
    const url = linkFrom(link);
    const cleanTitle = title.trim();
    if (recipe) {
      store.change(() => {
        recipe.title = cleanTitle;
        recipe.servings = servings;
        recipe.cuisine = cuisine;
        recipe.isSmallMeal = isSmallMeal;
        recipe.ingredientLines = lines;
        recipe.sourceURLString = url;
        recipe.caloriesPerServing = calories;
        recipe.proteinPerServing = protein;
      });
    } else {
      const saved = makeSavedRecipe({
        title: cleanTitle,
        sourceURLString: url,
        servings,
        ingredientLines: lines,
        cuisine,
        isSmallMeal,
        caloriesPerServing: calories,
        proteinPerServing: protein,
      });
      store.change((data) => data.savedRecipes.push(saved));
      toaster.show(`Saved ${cleanTitle}`, "checkCircle");
    }
    onDone();
  };

  return (
    <>
      <SheetBar
        title={navigationTitle}
        leading={canGoBack ? <BackButton /> : !recipe ? <BarButton onClick={onDone}>Cancel</BarButton> : null}
        trailing={
          <BarButton strong onClick={save} disabled={!canSave}>
            Save
          </BarButton>
        }
      />
      <SheetBody>
        <Section>
          <FieldRow
            label="Title"
            className="field-title"
            value={title}
            onChange={setTitle}
            placeholder="Title"
            leading={<DishTile title={title} size={40} />}
            enterKeyHint="next"
          />
        </Section>

        <Section
          header="How many is it for?"
          footer={
            <>
              {draft && draft.servings === null ? <span className="block warning-text">The source didn't say, so check this one.</span> : null}
              <span className="block">How many people it feeds, or how many meals it makes. Fridgely scales the amounts from this to what you're cooking.</span>
            </>
          }
        >
          <Stepper label="Servings" value={servings} min={1} max={24} onChange={setServings}>
            Serves {servings}
          </Stepper>
        </Section>

        <Section footer="Small meals are snacks, drinks and light bites, like a smoothie or a yogurt bowl. They show up under Small meal on Today.">
          <LabeledRow label="Cuisine" htmlFor="recipe-cuisine">
            <SelectMenu
              id="recipe-cuisine"
              label="Cuisine"
              value={cuisine}
              onChange={setCuisine}
              options={CuisineCases.map((c) => ({ value: c, title: Copy.cuisine(c) }))}
            />
          </LabeledRow>
          <ToggleRow label="Small meal" checked={isSmallMeal} onChange={setIsSmallMeal} />
        </Section>

        <Section header="Per serving (optional)" footer="Rough figures are fine. Fridgely multiplies them by what you're cooking.">
          <LabeledRow label="Calories" htmlFor="recipe-calories">
            <input id="recipe-calories" className="inline-input" inputMode="decimal" placeholder="kcal" value={caloriesText} onChange={(e) => setCaloriesText(e.target.value)} />
          </LabeledRow>
          <LabeledRow label="Protein" htmlFor="recipe-protein">
            <input id="recipe-protein" className="inline-input" inputMode="decimal" placeholder="grams" value={proteinText} onChange={(e) => setProteinText(e.target.value)} />
          </LabeledRow>
        </Section>

        <Section header="Ingredients" footer="One per line, the way the recipe writes them.">
          <FieldRow label="Ingredients" multiline rows={7} value={ingredients} onChange={setIngredients} placeholder={"2 eggs\n1 handful spinach\n30 g feta"} autoCapitalize="none" />
        </Section>

        <Section header="Link to the steps (optional)" footer="Fridgely keeps the ingredients. View recipe opens this link for the method.">
          <FieldRow label="Link to the steps" type="url" inputMode="url" value={link} onChange={setLink} placeholder="https://" autoCapitalize="none" />
        </Section>

        {recipe && onDelete ? (
          <Section>
            <ActionRow icon="trash" destructive onClick={() => setConfirmingDelete(true)}>
              Delete recipe
            </ActionRow>
          </Section>
        ) : null}
      </SheetBody>

      {confirmingDelete && onDelete ? (
        <ConfirmSheet
          title="Delete this recipe?"
          message={recipe?.starterID ? "You can add the built-in recipes back from Settings." : undefined}
          confirmTitle="Delete recipe"
          onConfirm={onDelete}
          onClose={() => setConfirmingDelete(false)}
        />
      ) : null}
    </>
  );
}

/** The editor in its own sheet, for a new recipe. */
export function RecipeEditorSheet({ recipe, draft, onClose }: { recipe: SavedRecipe | null; draft: RecipeDraft | null; onClose: () => void }) {
  return (
    <Sheet label="Recipe" onClose={onClose}>
      <RecipeEditor recipe={recipe} draft={draft} onDone={onClose} />
    </Sheet>
  );
}
