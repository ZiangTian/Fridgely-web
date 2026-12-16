import { useState } from "react";
import { AssistantRecipeFormat } from "../../../core";
import { Icon } from "../../design/Icon";
import { NavigationStack } from "../../design/nav";
import { ActionRow, BarButton, FieldRow, Section, Sheet, SheetBar, SheetBody } from "../../design/ui";
import { linkFrom } from "../../model/helpers";
import { AssistantButtons, canReadClipboard } from "./AssistantButtons";
import { RecipeEditor, type RecipeDraft } from "./RecipeEditor";

/**
 * Bring in a recipe from elsewhere through an assistant: copy the prompt (with the
 * recipe's link, if there is one), paste it there with the recipe or a screenshot, and
 * paste the reply back here. Fridgely itself never opens or reads other sites. Nothing is
 * saved until the recipe has been checked in the editor.
 */
export function RecipeImportSheet({ onClose }: { onClose: () => void }) {
  const [link, setLink] = useState("");
  const [reply, setReply] = useState("");
  const [unreadable, setUnreadable] = useState(false);
  const [draft, setDraft] = useState<RecipeDraft | null>(null);

  const trimmedLink = link.trim();

  const fillIn = () => {
    const parsed = AssistantRecipeFormat.parse(reply);
    if (!parsed) {
      setUnreadable(true);
      return;
    }
    setDraft({
      title: parsed.title,
      servings: parsed.servings,
      ingredients: parsed.ingredients,
      sourceURL: parsed.sourceURL ?? linkFrom(trimmedLink),
      cuisine: parsed.cuisine,
      isSmallMeal: parsed.isSmallMeal,
      caloriesPerServing: parsed.caloriesPerServing,
      proteinPerServing: parsed.proteinPerServing,
    });
  };

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setReply(text);
        setUnreadable(false);
      }
    } catch {
      // The browser said no; the field still takes a normal paste.
    }
  };

  const importPage = (
    <>
      <SheetBar title="Import a recipe" leading={<BarButton onClick={onClose}>Cancel</BarButton>} />
      <SheetBody>
        <Section
          header="The recipe's link (optional)"
          footer="Fridgely doesn't open recipe pages itself. Add the link here and the assistant reads the page for you, or attach a screenshot when you get there."
        >
          <FieldRow label="Recipe link (optional)" type="url" inputMode="url" value={link} onChange={setLink} placeholder="Recipe link (optional)" autoCapitalize="none" />
        </Section>

        <Section
          header="With an assistant"
          footer="Opening an assistant copies the prompt too, with your link if you added one. Paste it there, attach your screenshot if you have one, then copy the whole reply."
        >
          <AssistantButtons prompt={() => AssistantRecipeFormat.prompt(trimmedLink === "" ? null : trimmedLink)} />
        </Section>

        <Section header="Paste the reply" footer="You'll check everything before it's saved.">
          <FieldRow
            label="Paste the reply here"
            multiline
            mono
            rows={8}
            value={reply}
            onChange={(text) => {
              setReply(text);
              setUnreadable(false);
            }}
            placeholder="Paste the reply here"
            autoCapitalize="none"
          />
          {canReadClipboard ? (
            <ActionRow icon="paste" onClick={paste}>
              Paste
            </ActionRow>
          ) : null}
          <ActionRow icon="pencilSquare" onClick={fillIn} disabled={reply.trim() === ""}>
            Fill in the recipe
          </ActionRow>
          {unreadable ? (
            <div className="row warning-text inline-label" role="alert">
              <Icon name="warning" size={18} />
              <span>That doesn't look like the recipe format. Copy the whole reply, from FRIDGELY RECIPE to END.</span>
            </div>
          ) : null}
        </Section>
      </SheetBody>
    </>
  );

  return (
    <Sheet label="Import a recipe" onClose={onClose}>
      <NavigationStack
        pages={[
          { id: "import", content: importPage },
          draft && { id: "check", content: <RecipeEditor recipe={null} draft={draft} onDone={onClose} />, onBack: () => setDraft(null) },
        ]}
      />
    </Sheet>
  );
}
