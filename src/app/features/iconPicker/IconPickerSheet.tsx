import type { FoodCategory } from "../../../core";
import { useApp } from "../../AppContext";
import { Copy } from "../../design/copy";
import { Icon } from "../../design/Icon";
import { BarButton, Sheet, SheetBar, SheetBody } from "../../design/ui";

/**
 * Every food icon in sections, plus "Automatic". A pick is remembered for that food
 * (however it's written) from then on.
 */
export function IconPickerSheet({ name, category = "other", onClose }: { name: string; category?: FoodCategory; onClose: () => void }) {
  const { kitchen, preferences } = useApp();
  const automatic = kitchen.foodIcon(name, category);
  const isCustom = preferences.hasCustomIcon(name);
  const current = preferences.icon(name, category);
  const trimmed = name.trim();
  const displayName = trimmed === "" ? "this food" : Copy.sentenceName(trimmed);

  const choose = (icon: string | null) => {
    preferences.setIcon(icon, name);
    onClose();
  };

  return (
    <Sheet label="Choose an icon" onClose={onClose}>
      <SheetBar title="Choose an icon" leading={<BarButton onClick={onClose}>Cancel</BarButton>} />
      <SheetBody>
        <button type="button" className="icon-automatic" onClick={() => choose(null)} aria-pressed={!isCustom}>
          <span className="emoji" style={{ fontSize: 32 }} aria-hidden="true">
            {automatic}
          </span>
          <span className="row-main">
            <span className="row-headline">Automatic</span>
            <span className="row-detail">Fridgely's pick for {displayName}</span>
          </span>
          {!isCustom ? <Icon name="check" size={20} className="ink-fresh" /> : null}
        </button>

        {kitchen.iconLibrary.sections.map((section) => (
          <div key={section.id} className="icon-section">
            <h3>{Copy.iconSection(section.id)}</h3>
            <div className="icon-grid">
              {section.icons.map((icon) => {
                const selected = isCustom && icon === current;
                return (
                  <button
                    key={icon}
                    type="button"
                    className={selected ? "icon-cell is-selected" : "icon-cell"}
                    onClick={() => choose(icon)}
                    aria-pressed={selected}
                    aria-label={icon}
                  >
                    <span className="emoji">{icon}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        <p className="sheet-note">Your pick is used for {displayName} from now on, everywhere in Fridgely.</p>
      </SheetBody>
    </Sheet>
  );
}
