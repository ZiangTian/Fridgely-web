import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

// MARK: - Screens and bars

/** A tab's page: a large title with a subtitle, toolbar buttons, and the content below. */
export function Screen({
  title,
  subtitle,
  leading,
  trailing,
  children,
  below,
}: {
  title: string;
  subtitle?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  children: ReactNode;
  /** Stays in reach at the bottom of the screen, above the tab bar. */
  below?: ReactNode;
}) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [collapsed, setCollapsed] = useState(false);

  // When the large title scrolls up under the toolbar, show a small one there instead.
  useEffect(() => {
    const heading = titleRef.current;
    if (!heading || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setCollapsed(!entry.isIntersecting && entry.boundingClientRect.top < 100),
      { rootMargin: "-52px 0px 0px 0px" },
    );
    observer.observe(heading);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="screen">
      {/* Outside the header, so it stays at the top for the whole page. */}
      <div className={cx("toolbar", collapsed && "is-collapsed")}>
        <div className="toolbar-side">{leading}</div>
        <div className="toolbar-title" aria-hidden="true">
          {title}
        </div>
        <div className="toolbar-side toolbar-trailing">{trailing}</div>
      </div>
      <header className="screen-header">
        <h1 className="large-title" ref={titleRef}>
          {title}
        </h1>
        {subtitle ? <p className="large-subtitle">{subtitle}</p> : <p className="large-subtitle" aria-hidden="true">&nbsp;</p>}
      </header>
      <main className="screen-body">{children}</main>
      {below ? <div className="screen-below">{below}</div> : null}
    </div>
  );
}

/** A round toolbar button with an icon and a spoken label. */
export function ToolbarButton({
  icon,
  label,
  onClick,
  disabled,
  active,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <button type="button" className={cx("toolbar-button", active && "is-active")} onClick={onClick} disabled={disabled} aria-label={label} title={label}>
      <Icon name={icon} size={20} />
    </button>
  );
}

/** The bar at the top of a sheet: an inline title between two text buttons. */
export function SheetBar({
  title,
  leading,
  trailing,
}: {
  title: string;
  leading?: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <div className="sheet-bar">
      <div className="sheet-bar-side">{leading}</div>
      <h2 className="sheet-title">{title}</h2>
      <div className="sheet-bar-side sheet-bar-trailing">{trailing}</div>
    </div>
  );
}

export function BarButton({
  children,
  onClick,
  strong,
  disabled,
  icon,
  label,
}: {
  children?: ReactNode;
  onClick: () => void;
  strong?: boolean;
  disabled?: boolean;
  icon?: IconName;
  label?: string;
}) {
  return (
    <button type="button" className={cx("bar-button", strong && "is-strong")} onClick={onClick} disabled={disabled} aria-label={label}>
      {icon ? <Icon name={icon} size={20} /> : null}
      {children}
    </button>
  );
}

export function BackButton({ onClick, label = "Back" }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" className="bar-button back-button" onClick={onClick}>
      <Icon name="chevronLeft" size={20} />
      {label}
    </button>
  );
}

// MARK: - Sheets

const SheetDepth = createContext(0);

/**
 * Marks the page while any sheet is open, and dims the status bar's colour with the
 * sheet's scrim so the top of the screen darkens as one piece.
 */
function syncOpenSheets() {
  const open = document.querySelector("dialog.sheet[open]") !== null;
  document.documentElement.classList.toggle("has-sheet", open);
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.dataset.base ??= meta.content;
    const color = open ? meta.dataset.dimmed : meta.dataset.base;
    if (color && meta.content !== color) meta.content = color;
  }
}

/**
 * Lets a sheet be dragged down by its top bar or grabber and dismissed, as on iPhone.
 * A short pull springs back; a long or quick one closes the sheet.
 */
function useDragToDismiss(contentRef: React.RefObject<HTMLDivElement | null>, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const phone = window.matchMedia("(max-width: 699px)");
    let start: { y: number; pointer: number } | null = null;
    let dragging = false;
    let offset = 0;
    let velocity = 0;
    let last = { y: 0, time: 0 };
    let closed = false;

    const reset = () => {
      start = null;
      dragging = false;
      content.classList.remove("is-dragging");
    };

    const onDown = (event: PointerEvent) => {
      if (!phone.matches || event.button !== 0 || closed) return;
      const target = event.target as Element;
      if (!target.closest(".sheet-grabber, .sheet-bar") || target.closest("input, textarea, select")) return;
      start = { y: event.clientY, pointer: event.pointerId };
      last = { y: event.clientY, time: event.timeStamp };
      velocity = 0;
      offset = 0;
    };

    const onMove = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.pointer) return;
      const distance = event.clientY - start.y;
      if (!dragging) {
        // A tap on a bar button stays a tap; only a clear downward pull starts a drag.
        if (Math.abs(distance) < 8) return;
        if (distance < 0) {
          start = null;
          return;
        }
        dragging = true;
        content.classList.add("is-dragging");
        content.setPointerCapture(event.pointerId);
      }
      // Pulling up meets resistance, like the end of a scroll view.
      offset = distance > 0 ? distance : distance / 6;
      content.style.transform = `translateY(${offset}px)`;
      const elapsed = event.timeStamp - last.time;
      if (elapsed > 0) velocity = (event.clientY - last.y) / elapsed;
      last = { y: event.clientY, time: event.timeStamp };
    };

    const onUp = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.pointer) return;
      const wasDragging = dragging;
      reset();
      if (!wasDragging) return;
      // The click that ends a drag shouldn't also press the button it started on.
      const swallow = (click: Event) => {
        click.stopPropagation();
        click.preventDefault();
      };
      content.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => content.removeEventListener("click", swallow, { capture: true }), 0);

      const height = content.getBoundingClientRect().height;
      if (offset > Math.min(150, height * 0.3) || (velocity > 0.5 && offset > 24)) {
        closed = true;
        content.classList.add("is-dismissing");
        content.style.transform = `translateY(${height + 40}px)`;
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          closeRef.current();
        };
        content.addEventListener("transitionend", (end) => {
          if (end.target === content) finish();
        });
        // In case the slide is skipped (reduced motion) and never reports its end.
        setTimeout(finish, 320);
      } else {
        content.style.transform = "";
      }
    };

    const onCancel = (event: PointerEvent) => {
      if (!start || event.pointerId !== start.pointer) return;
      reset();
      content.style.transform = "";
    };

    content.addEventListener("pointerdown", onDown);
    content.addEventListener("pointermove", onMove);
    content.addEventListener("pointerup", onUp);
    content.addEventListener("pointercancel", onCancel);
    return () => {
      content.removeEventListener("pointerdown", onDown);
      content.removeEventListener("pointermove", onMove);
      content.removeEventListener("pointerup", onUp);
      content.removeEventListener("pointercancel", onCancel);
    };
  }, [contentRef]);
}

/**
 * A modal sheet: rises from the bottom on small screens, a centred panel on large ones.
 * Uses the native dialog element, so focus stays inside and Escape closes it.
 */
export function Sheet({
  onClose,
  children,
  label,
  size = "regular",
}: {
  onClose: () => void;
  children: ReactNode;
  label: string;
  size?: "regular" | "tall" | "short" | "full";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const depth = useContext(SheetDepth);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useDragToDismiss(contentRef, onClose);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      try {
        dialog.showModal();
      } catch {
        dialog.setAttribute("open", "");
      }
    }
    syncOpenSheets();
    return () => {
      // Checked once this sheet has left the page; another may still be open below it.
      requestAnimationFrame(syncOpenSheets);
    };
  }, []);

  return createPortal(
    <SheetDepth.Provider value={depth + 1}>
      <dialog
        ref={ref}
        className={cx("sheet", `sheet-${size}`)}
        aria-label={label}
        onCancel={(event) => {
          event.preventDefault();
          closeRef.current();
        }}
        onMouseDown={(event) => {
          if (event.target === ref.current) closeRef.current();
        }}
      >
        <div className="sheet-content" ref={contentRef}>
          <div className="sheet-grabber" aria-hidden="true" />
          {children}
        </div>
      </dialog>
    </SheetDepth.Provider>,
    document.body,
  );
}

/** Asks before something that can't be undone, like the system confirmation dialog. */
export function ConfirmSheet({
  title,
  message,
  confirmTitle,
  onConfirm,
  onClose,
}: {
  title: string;
  message?: string;
  confirmTitle: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet label={title} onClose={onClose} size="short">
      <div className="confirm">
        <h2>{title}</h2>
        {message ? <p>{message}</p> : null}
        <div className="confirm-actions">
          <button
            type="button"
            className="confirm-button is-destructive"
            onClick={() => {
              onClose();
              onConfirm();
            }}
          >
            {confirmTitle}
          </button>
          <button type="button" className="confirm-button" onClick={onClose} autoFocus>
            Cancel
          </button>
        </div>
      </div>
    </Sheet>
  );
}

/** The scrolling body of a sheet, below its bar. */
export function SheetBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("sheet-body", className)}>{children}</div>;
}

/** Content pinned to the bottom of a sheet. */
export function SheetFooter({ children }: { children: ReactNode }) {
  return <div className="sheet-footer">{children}</div>;
}

// MARK: - Grouped lists

export function Section({
  header,
  footer,
  children,
  plain,
  id,
}: {
  header?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  /** No card behind the rows. */
  plain?: boolean;
  id?: string;
}) {
  const hasRows = children !== undefined && children !== null && children !== false;
  return (
    <section className="section" id={id}>
      {header ? <div className="section-header">{header}</div> : null}
      {hasRows ? <div className={cx("section-rows", plain && "is-plain")}>{children}</div> : null}
      {footer ? <div className="section-footer">{footer}</div> : null}
    </section>
  );
}

/** A section header that reads as a sentence rather than a shouting label. */
export function SentenceHeader({ title, subtitle }: { title: string; subtitle?: string | null }) {
  return (
    <div className="sentence-header">
      <h2>{title}</h2>
      {subtitle ? <p>{subtitle}</p> : null}
    </div>
  );
}

/** One row in a section. With `onClick` it's a button. */
export function Row({
  children,
  onClick,
  className,
  label,
  chevron,
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  className?: string;
  label?: string;
  chevron?: boolean;
  disabled?: boolean;
}) {
  if (onClick) {
    return (
      <button type="button" className={cx("row", "row-button", className)} onClick={onClick} aria-label={label} disabled={disabled}>
        <span className="row-inner">{children}</span>
        {chevron ? <Icon name="chevronRight" size={16} className="row-chevron" /> : null}
      </button>
    );
  }
  return <div className={cx("row", className)}>{children}</div>;
}

/** A row that's a button with an icon and a label, in the accent colour. */
export function ActionRow({
  icon,
  children,
  onClick,
  destructive,
  disabled,
  trailing,
}: {
  icon?: IconName;
  children: ReactNode;
  onClick: () => void;
  destructive?: boolean;
  disabled?: boolean;
  trailing?: ReactNode;
}) {
  return (
    <button type="button" className={cx("row", "row-button", "action-row", destructive && "is-destructive")} onClick={onClick} disabled={disabled}>
      {icon ? <Icon name={icon} size={20} /> : null}
      <span className="action-row-label">{children}</span>
      {trailing}
    </button>
  );
}

/** A label on the left and a value or control on the right. */
export function LabeledRow({ label, children, htmlFor }: { label: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="row labeled-row">
      {htmlFor ? (
        <label className="labeled-row-label" htmlFor={htmlFor}>
          {label}
        </label>
      ) : (
        <span className="labeled-row-label">{label}</span>
      )}
      <span className="labeled-row-value">{children}</span>
    </div>
  );
}

// MARK: - Swipe actions

export interface SwipeAction {
  label: string;
  icon: IconName;
  tint: string;
  onAction: () => void;
}

export interface MenuItem {
  label: string;
  icon?: IconName;
  destructive?: boolean;
  onSelect: () => void;
  divider?: boolean;
  /** Set for choices in a group: true for the current one. */
  checked?: boolean;
  /** A small heading above this item, for a group of choices. */
  group?: string;
  disabled?: boolean;
}

const OPEN_WIDTH = 82;

/**
 * A row with swipe actions, like the native list: drag right for the leading action,
 * left for the trailing ones; a long drag runs the first one. Right-click, a long press
 * or the context-menu key opens the same actions as a menu.
 */
export function SwipeRow({
  children,
  leading = [],
  trailing = [],
  menu,
  fullSwipe = true,
}: {
  children: ReactNode;
  leading?: SwipeAction[];
  trailing?: SwipeAction[];
  menu?: MenuItem[];
  fullSwipe?: boolean;
}) {
  const [offset, setOffset] = useState(0);
  const [settled, setSettled] = useState<"none" | "leading" | "trailing">("none");
  const [dragging, setDragging] = useState(false);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; start: number; active: boolean; pointer: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const pressTimer = useRef<number | null>(null);

  const width = () => container.current?.offsetWidth ?? 360;
  const close = useCallback(() => {
    setOffset(0);
    setSettled("none");
  }, []);

  const clearPress = () => {
    if (pressTimer.current !== null) {
      window.clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  };

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) return;
    const base = settled === "leading" ? OPEN_WIDTH * leading.length : settled === "trailing" ? -OPEN_WIDTH * trailing.length : 0;
    drag.current = { x: event.clientX, y: event.clientY, start: base, active: false, pointer: event.pointerId, moved: false };
    if (event.pointerType !== "mouse" && menu?.length) {
      const { clientX, clientY } = event;
      pressTimer.current = window.setTimeout(() => {
        if (drag.current && !drag.current.moved) {
          suppressClick.current = true;
          drag.current = null;
          setMenuAt({ x: clientX, y: clientY });
          navigator.vibrate?.(10);
        }
      }, 500);
    }
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const state = drag.current;
    if (!state || state.pointer !== event.pointerId) return;
    const dx = event.clientX - state.x;
    const dy = event.clientY - state.y;
    if (!state.active) {
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
        state.moved = true;
        clearPress();
      }
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        state.active = true;
        setDragging(true);
        (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
      } else if (Math.abs(dy) > 10) {
        drag.current = null;
        return;
      } else {
        return;
      }
    }
    let next = state.start + dx;
    if (!leading.length) next = Math.min(next, 0);
    if (!trailing.length) next = Math.max(next, 0);
    const limit = width();
    next = Math.max(-limit, Math.min(limit, next));
    setOffset(next);
  };

  const finish = (event: React.PointerEvent) => {
    clearPress();
    const state = drag.current;
    drag.current = null;
    if (!state || !state.active) return;
    setDragging(false);
    suppressClick.current = true;
    const w = width();
    const current = offset;
    if (fullSwipe && current > w * 0.5 && leading[0]) {
      setOffset(w);
      window.setTimeout(() => {
        leading[0].onAction();
        close();
      }, 160);
    } else if (fullSwipe && current < -w * 0.5 && trailing[0]) {
      setOffset(-w);
      window.setTimeout(() => {
        trailing[0].onAction();
        close();
      }, 160);
    } else if (current > 40 && leading.length) {
      setOffset(OPEN_WIDTH * leading.length);
      setSettled("leading");
    } else if (current < -40 && trailing.length) {
      setOffset(-OPEN_WIDTH * trailing.length);
      setSettled("trailing");
    } else {
      close();
    }
    void event;
  };

  // Close an open row when something else is touched.
  useEffect(() => {
    if (settled === "none") return;
    const onDown = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [settled, close]);

  const run = (action: SwipeAction) => {
    close();
    action.onAction();
  };

  return (
    <div className="swipe-row" ref={container}>
      {offset > 0 ? (
        <div className="swipe-actions swipe-leading" style={{ width: Math.max(offset, 0) }}>
          {leading.map((action) => (
            <button
              key={action.label}
              type="button"
              className="swipe-action"
              style={{ background: action.tint, flexGrow: 1 }}
              onClick={() => run(action)}
              tabIndex={-1}
            >
              <Icon name={action.icon} size={20} />
              <span>{action.label}</span>
            </button>
          ))}
        </div>
      ) : null}
      {offset < 0 ? (
        <div className="swipe-actions swipe-trailing" style={{ width: Math.max(-offset, 0) }}>
          {[...trailing].reverse().map((action) => (
            <button
              key={action.label}
              type="button"
              className="swipe-action"
              style={{ background: action.tint, flexGrow: 1 }}
              onClick={() => run(action)}
              tabIndex={-1}
            >
              <Icon name={action.icon} size={20} />
              <span>{action.label}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div
        className={cx("swipe-content", dragging && "is-dragging")}
        style={{ transform: offset ? `translateX(${offset}px)` : undefined }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        onClickCapture={(event) => {
          if (suppressClick.current) {
            suppressClick.current = false;
            event.preventDefault();
            event.stopPropagation();
          } else if (settled !== "none") {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
        onContextMenu={(event) => {
          if (!menu?.length) return;
          event.preventDefault();
          clearPress();
          drag.current = null;
          let { clientX: x, clientY: y } = event;
          if (x === 0 && y === 0) {
            const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
            x = rect.left + 24;
            y = rect.top + rect.height / 2;
          }
          setMenuAt({ x, y });
        }}
      >
        {children}
      </div>
      {menuAt && menu ? <PopoverMenu items={menu} at={menuAt} onClose={() => setMenuAt(null)} /> : null}
    </div>
  );
}

// MARK: - Menus

/** A small menu in the top layer, at a point or under an anchor. Closes on outside tap or Escape. */
export function PopoverMenu({
  items,
  at,
  onClose,
  title,
}: {
  items: MenuItem[];
  at: { x: number; y: number; alignRight?: boolean };
  onClose: () => void;
  title?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties>({ left: at.x, top: at.y, visibility: "hidden" });
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    try {
      el.showPopover?.();
    } catch {
      // Already shown or unsupported.
    }
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = at.alignRight ? at.x - rect.width : at.x;
    let top = at.y;
    left = Math.max(8, Math.min(left, vw - rect.width - 8));
    const flipped = top + rect.height > vh - 8;
    if (flipped) top = Math.max(8, at.y - rect.height);
    const originX = Math.max(0, Math.min(rect.width, at.x - left));
    setPos({ left, top, visibility: "visible", transformOrigin: `${originX}px ${flipped ? "100%" : "0"}` });
    const first = el.querySelector<HTMLButtonElement>("button");
    first?.focus();
  }, [at.x, at.y, at.alignRight]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onToggle = (event: Event) => {
      if ((event as ToggleEvent).newState === "closed") closeRef.current();
    };
    el.addEventListener("toggle", onToggle);
    const supportsPopover = typeof el.showPopover === "function";
    const onDown = (event: PointerEvent) => {
      if (!el.contains(event.target as Node)) closeRef.current();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    if (!supportsPopover) {
      document.addEventListener("pointerdown", onDown, true);
      document.addEventListener("keydown", onKey);
    }
    return () => {
      el.removeEventListener("toggle", onToggle);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const onKeyDown = (event: React.KeyboardEvent) => {
    const buttons = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "ArrowDown") {
      event.preventDefault();
      buttons[(index + 1) % buttons.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      buttons[(index - 1 + buttons.length) % buttons.length]?.focus();
    }
  };

  return (
    <div ref={ref} className="popover-menu" popover="auto" role="menu" aria-label={title} style={pos} onKeyDown={onKeyDown}>
      {title ? <div className="popover-title">{title}</div> : null}
      {items.map((item, index) => (
        <div key={`${item.label}-${index}`}>
          {item.divider ? <div className="popover-divider" role="separator" /> : null}
          {item.group ? <div className="popover-title">{item.group}</div> : null}
          <button
            type="button"
            role={item.checked === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={item.checked}
            disabled={item.disabled}
            className={cx("popover-item", item.destructive && "is-destructive")}
            onClick={() => {
              closeRef.current();
              item.onSelect();
            }}
          >
            <span className="popover-label">
              {item.checked !== undefined ? (
                <span className="popover-check">{item.checked ? <Icon name="check" size={16} /> : null}</span>
              ) : null}
              {item.label}
            </span>
            {item.icon ? <Icon name={item.icon} size={18} /> : null}
          </button>
        </div>
      ))}
    </div>
  );
}

/** A toolbar button that opens a menu below it. */
export function MenuButton({ icon, label, items, title }: { icon: IconName; label: string; items: MenuItem[]; title?: string }) {
  const [at, setAt] = useState<{ x: number; y: number; alignRight: boolean } | null>(null);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="toolbar-button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={at !== null}
        onClick={() => {
          const rect = ref.current?.getBoundingClientRect();
          if (rect) setAt({ x: rect.right, y: rect.bottom + 6, alignRight: true });
        }}
      >
        <Icon name={icon} size={20} />
      </button>
      {at ? <PopoverMenu items={items} at={at} title={title} onClose={() => setAt(null)} /> : null}
    </>
  );
}

// MARK: - Controls

export function Button({
  children,
  onClick,
  variant = "glass",
  icon,
  disabled,
  large,
  wide,
  label,
  type = "button",
}: {
  children?: ReactNode;
  onClick?: () => void;
  variant?: "prominent" | "glass" | "plain" | "destructive";
  icon?: IconName;
  disabled?: boolean;
  large?: boolean;
  wide?: boolean;
  label?: string;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      className={cx("button", `button-${variant}`, large && "is-large", wide && "is-wide")}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
    >
      {icon ? <Icon name={icon} size={large ? 20 : 18} /> : null}
      {children ? <span>{children}</span> : null}
    </button>
  );
}

/** An on/off switch with its label, as a full row. */
export function ToggleRow({
  label,
  checked,
  onChange,
  detail,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (value: boolean) => void;
  detail?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="row toggle-row">
      <label htmlFor={id} className="toggle-row-label">
        <span>{label}</span>
        {detail ? <span className="row-detail">{detail}</span> : null}
      </label>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="switch"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </div>
  );
}

/** A value with minus and plus buttons. */
export function Stepper({
  value,
  min,
  max,
  onChange,
  children,
  label,
}: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  children: ReactNode;
  label: string;
}) {
  return (
    <div className="row stepper-row">
      <span className="stepper-label" aria-live="polite">
        {children}
      </span>
      <span className="stepper" role="group" aria-label={label}>
        <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={`Fewer: ${label}`}>
          <span aria-hidden="true">−</span>
        </button>
        <span className="stepper-divider" aria-hidden="true" />
        <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={`More: ${label}`}>
          <span aria-hidden="true">+</span>
        </button>
      </span>
    </div>
  );
}

/** A segmented control. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; title: string; icon?: IconName }[];
  onChange: (value: T) => void;
  label: string;
}) {
  const name = useId();
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <label key={option.value} className={cx("segment", value === option.value && "is-selected")}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
            className="visually-hidden"
          />
          {option.icon ? <Icon name={option.icon} size={16} /> : null}
          <span>{option.title}</span>
        </label>
      ))}
    </div>
  );
}

/** A native select dressed as a quiet menu button. */
export function SelectMenu<T extends string>({
  value,
  options,
  onChange,
  label,
  id,
}: {
  value: T;
  options: { value: T; title: string }[];
  onChange: (value: T) => void;
  label: string;
  id?: string;
}) {
  return (
    <span className="select-menu">
      <select id={id} value={value} onChange={(event) => onChange(event.target.value as T)} aria-label={label}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.title}
          </option>
        ))}
      </select>
      <Icon name="chevronDown" size={14} />
    </span>
  );
}

/** A toggle chip for filters. */
export function FilterChip({
  title,
  icon,
  emoji,
  isOn,
  onClick,
}: {
  title: string;
  icon?: IconName;
  emoji?: string;
  isOn: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={cx("chip", isOn && "is-on")} aria-pressed={isOn} onClick={onClick}>
      {emoji ? <span className="emoji" aria-hidden="true">{emoji}</span> : icon ? <Icon name={icon} size={16} /> : null}
      <span>{title}</span>
    </button>
  );
}

/**
 * A pop-up filter: shows the current choice and opens the options. Highlighted while a
 * choice other than the default is in effect.
 */
export function FilterMenu<T extends string>({
  title,
  options,
  value,
  defaultValue,
  onChange,
}: {
  title: string;
  options: { value: T; title: string; icon: IconName }[];
  value: T;
  defaultValue: T;
  onChange: (value: T) => void;
}) {
  const current = options.find((option) => option.value === value) ?? options[0];
  return (
    <label className={cx("chip", "filter-menu", value !== defaultValue && "is-on")}>
      <Icon name={current.icon} size={16} />
      <span className="filter-menu-title">{current.title}</span>
      <Icon name="chevronDown" size={12} />
      <select value={value} onChange={(event) => onChange(event.target.value as T)} aria-label={title}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.title}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Lays children out in rows, wrapping when a row is full. */
export function Flow({ children }: { children: ReactNode }) {
  return <div className="flow">{children}</div>;
}

/** A centred message for an empty screen, with its actions. */
export function EmptyState({
  art,
  icon,
  title,
  description,
  children,
}: {
  art?: string;
  icon?: IconName;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="empty-state">
      {art ? (
        <div className="empty-art emoji" aria-hidden="true">
          {art}
        </div>
      ) : icon ? (
        <Icon name={icon} size={44} className="empty-icon" />
      ) : null}
      <h2>{title}</h2>
      {description ? <p>{description}</p> : null}
      {children ? <div className="empty-actions">{children}</div> : null}
    </div>
  );
}

/** A text field that fills its row. */
export function FieldRow({
  value,
  onChange,
  placeholder,
  onSubmit,
  autoFocus,
  multiline,
  rows,
  inputMode,
  type = "text",
  label,
  className,
  leading,
  mono,
  inputRef,
  enterKeyHint,
  onBlur,
  autoCapitalize = "sentences",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  onSubmit?: () => void;
  autoFocus?: boolean;
  multiline?: boolean;
  rows?: number;
  inputMode?: "text" | "decimal" | "numeric" | "url";
  type?: "text" | "url" | "search";
  label: string;
  className?: string;
  leading?: ReactNode;
  mono?: boolean;
  inputRef?: React.Ref<HTMLInputElement>;
  enterKeyHint?: "done" | "next" | "go" | "search" | "enter";
  onBlur?: () => void;
  autoCapitalize?: "sentences" | "none" | "words";
}) {
  return (
    <div className={cx("row", "field-row", className)}>
      {leading}
      {multiline ? (
        <textarea
          className={cx("field", mono && "is-mono")}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          rows={rows ?? 4}
          aria-label={label}
          autoFocus={autoFocus}
          onBlur={onBlur}
          spellCheck={!mono}
          autoCapitalize={autoCapitalize}
        />
      ) : (
        <input
          ref={inputRef}
          className="field"
          type={type}
          value={value}
          inputMode={inputMode}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          aria-label={label}
          autoFocus={autoFocus}
          enterKeyHint={enterKeyHint}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize={autoCapitalize}
          spellCheck={false}
          onBlur={onBlur}
          onKeyDown={(event) => {
            if (event.key === "Enter" && onSubmit && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onSubmit();
            }
          }}
        />
      )}
    </div>
  );
}

// MARK: - Toast

export interface ToastData {
  id: number;
  message: string;
  icon: IconName;
  undo?: () => void;
}

/** A small, transient confirmation at the bottom of the screen with an optional Undo. */
export function ToastView({ toast, onUndo, onDismiss }: { toast: ToastData | null; onUndo: () => void; onDismiss: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof el.showPopover !== "function") return;
    try {
      // Re-show so it sits above any open sheet.
      if (el.matches(":popover-open")) el.hidePopover();
      el.showPopover();
    } catch {
      // Ignore.
    }
  }, [toast?.id]);
  void onDismiss;
  return (
    <div ref={ref} className="toast-layer" popover="manual" aria-live="polite">
      {toast ? (
        <div className="toast" key={toast.id} role="status">
          <Icon name={toast.icon} size={20} className="toast-icon" />
          <span className="toast-message">{toast.message}</span>
          {toast.undo ? (
            <button type="button" className="toast-undo" onClick={onUndo}>
              Undo
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
