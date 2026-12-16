import type { ReactNode } from "react";
import { useApp } from "../../AppContext";
import { Copy } from "../../design/copy";
import { FoodEmoji, StatusBadge, inkClass } from "../../design/food";
import { SwipeRow, type MenuItem, type SwipeAction } from "../../design/ui";
import type { FoodItem } from "../../model/store";

/** One food in a list: its emoji, name, small details and a relative expiry badge. */
export function FoodRow({ item, showsLocation = true, detail }: { item: FoodItem; showsLocation?: boolean; detail?: string }) {
  const { kitchen, now } = useApp();
  const calculator = kitchen.calculator;
  const status = calculator.status(item.expiryDate, now);
  const relative = calculator.relative(item.expiryDate, now);
  const facts: string[] = [];
  if (showsLocation && item.location !== "fridge") facts.push(Copy.location(item.location));
  const quantity = Copy.quantity(item.quantity, item.unit);
  if (quantity) facts.push(quantity);
  if (item.openedDate) facts.push("Opened");
  if (item.pricePaid != null) facts.push(Copy.price(item.pricePaid));

  return (
    <>
      <FoodEmoji name={item.name} category={item.category} />
      <span className="row-main">
        <span className="row-title">{item.name}</span>
        {detail ? <span className={status === "expired" ? `row-detail ${inkClass(status)}` : "row-detail"}>{detail}</span> : null}
        {facts.length > 0 ? <span className="row-caption">{facts.join(" · ")}</span> : null}
      </span>
      <StatusBadge status={status} text={Copy.relative(relative)} />
      <span className="visually-hidden">{Copy.accessibilityExpiry(item.name, relative)}</span>
    </>
  );
}

/**
 * Swipe actions and a context menu for "Used it", "Tossed" and edit, with undo.
 * Wraps a row whose button opens the item.
 */
export function FoodActions({
  item,
  onEdit,
  onChooseIcon,
  children,
}: {
  item: FoodItem;
  onEdit: () => void;
  onChooseIcon: () => void;
  children: ReactNode;
}) {
  const { actions, toaster, preferences } = useApp();

  const use = () => {
    const removal = actions.remove(item, "used");
    preferences.learnedSwipe = true;
    navigator.vibrate?.(12);
    toaster.show(`${item.name} used up`, "checkCircle", () => actions.undo(removal));
  };

  const toss = () => {
    const removal = actions.remove(item, "tossed");
    preferences.learnedSwipe = true;
    toaster.show(`${item.name} removed`, "trash", () => actions.undo(removal));
  };

  const leading: SwipeAction[] = [{ label: "Used it", icon: "checkCircleOutline", tint: "var(--swipe-used)", onAction: use, removes: true }];
  const trailing: SwipeAction[] = [
    { label: "Tossed", icon: "trash", tint: "var(--swipe-toss)", onAction: toss, removes: true },
    { label: "Edit", icon: "pencil", tint: "var(--swipe-edit)", onAction: onEdit },
  ];
  const menu: MenuItem[] = [
    { label: "Used it", icon: "checkCircleOutline", onSelect: use },
    { label: "Tossed", icon: "trash", onSelect: toss },
    { label: "Edit", icon: "pencil", onSelect: onEdit, divider: true },
    { label: "Change icon", icon: "smiley", onSelect: onChooseIcon },
  ];

  return (
    <SwipeRow leading={leading} trailing={trailing} menu={menu}>
      {children}
    </SwipeRow>
  );
}
