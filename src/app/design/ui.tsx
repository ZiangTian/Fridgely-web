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
import { haptic, selectionHaptic, supportsSwitch } from "./haptics";
import { Icon, type IconName } from "./Icon";
import { useNavigationPage } from "./nav";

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

/**
 * The bar at the top of a sheet: an inline title between two text buttons. On a page of a
 * navigation stack the title also names the page, for the back button and screen readers.
 */
export function SheetBar({
  title,
  leading,
  trailing,
}: {
  title: string;
  leading?: ReactNode;
  trailing?: ReactNode;
}) {
  const page = useNavigationPage();
  const reportTitle = page?.setTitle;
  useLayoutEffect(() => {
    reportTitle?.(title);
  }, [reportTitle, title]);
  return (
    <div className="sheet-bar">
      <div className="sheet-bar-side">{leading}</div>
      <h2 className="sheet-title" id={page?.titleID}>
        {title}
      </h2>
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

/**
 * Goes back a page. Inside a navigation stack it reads "‹ Settings", the title of the page
 * below, and falls back to "Back" when that title doesn't fit beside this page's title.
 */
export function BackButton({ onClick, label }: { onClick?: () => void; label?: string }) {
  const page = useNavigationPage();
  const title = (label ?? page?.backTitle ?? "").trim();
  const [fits, setFits] = useState(true);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const shownRef = useRef<HTMLSpanElement>(null);
  const fullRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const button = buttonRef.current;
    const side = button?.parentElement;
    const shown = shownRef.current;
    const full = fullRef.current;
    if (!button || !side || !shown || !full) return;
    const measure = () => {
      // The button's own margin pulls it 8px past the side's edge.
      const needed = button.offsetWidth - shown.offsetWidth + full.offsetWidth;
      setFits(needed <= side.clientWidth + 8);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(side);
    return () => observer.disconnect();
  }, [title]);

  const shown = title !== "" && fits ? title : "Back";
  return (
    <button
      ref={buttonRef}
      type="button"
      className="bar-button back-button"
      onClick={onClick ?? page?.back ?? undefined}
      aria-label={title !== "" ? `Back to ${title}` : undefined}
    >
      <Icon name="chevronLeft" size={22} className="back-button-chevron" />
      <span className="back-button-label" ref={shownRef}>
        {shown}
      </span>
      {title !== "" ? (
        <span className="back-button-measure" ref={fullRef} aria-hidden="true">
          {title}
        </span>
      ) : null}
    </button>
  );
}

// MARK: - Sheets

const SheetDepth = createContext(0);

type SheetSize = "regular" | "tall" | "short" | "full" | "action";

/** A sheet on screen, bottom to top in the order they opened. */
interface OpenSheet {
  dialog: HTMLDialogElement;
  scrim: HTMLDivElement;
  content: HTMLDivElement;
  size: SheetSize;
  /** What had focus before the sheet opened; it gets focus back when the sheet goes. */
  opener: Element | null;
  order: number;
}

const openSheets: OpenSheet[] = [];
let sheetOrder = 0;
/** How fast a sheet was flicked away, in px per ms, so its exit keeps the pace. */
const flickVelocity = new WeakMap<HTMLElement, number>();

const isPhone = () => window.matchMedia("(max-width: 699px)").matches;
const reducesMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Sheets that cover most of a phone screen push what's behind them back. Floating ones don't. */
const pushesBack = (sheet: OpenSheet, phone: boolean) => phone && sheet.size !== "short" && sheet.size !== "action";

/** The page behind page-style sheets, held still while it's pushed back. */
const page = { held: false, scroll: 0, releaseTimer: 0 };

/**
 * Holds the page where it is so it can shrink back as one piece: the frame is pinned to
 * the screen (which keeps the tab bar and the scroll edge attached to it) and the
 * content is offset by the scroll position, so nothing moves until it starts to recede.
 */
function holdPage() {
  window.clearTimeout(page.releaseTimer);
  page.releaseTimer = 0;
  if (page.held) return;
  const root = document.documentElement;
  page.held = true;
  page.scroll = window.scrollY;
  root.style.setProperty("--page-scroll", `${page.scroll}px`);
  root.style.setProperty("--page-recede", "0");
  root.classList.add("sheet-page-back");
  // Settle the resting state first, so the page animates from it.
  const frame = document.querySelector(".app");
  if (frame) void getComputedStyle(frame).scale;
}

/** Brings the page forward, then lets it scroll again once it's back in place. */
function releasePage() {
  if (!page.held || page.releaseTimer) return;
  const root = document.documentElement;
  root.style.setProperty("--page-recede", "0");
  page.releaseTimer = window.setTimeout(
    () => {
      page.releaseTimer = 0;
      page.held = false;
      root.classList.remove("sheet-page-back");
      root.style.removeProperty("--page-scroll");
      root.style.removeProperty("--page-recede");
      window.scrollTo({ top: page.scroll, behavior: "instant" });
      syncStatusBar();
    },
    reducesMotion() ? 0 : 520,
  );
}

/**
 * The status bar takes the colour of whatever is under it: the canvas, or the canvas
 * under a sheet's scrim (the backdrop behind a pushed-back page is the canvas too, so
 * the status bar text stays readable however iOS colours it).
 */
function syncStatusBar() {
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.dataset.base ??= meta.content;
    const color = openSheets.length > 0 ? meta.dataset.dimmed : meta.dataset.base;
    if (color && meta.content !== color) meta.content = color;
  }
}

/** A sheet being dragged, and how far in place it still is: 1 at rest, 0 gone. */
interface SheetDrag {
  sheet: OpenSheet;
  progress: number;
}

/**
 * Lays out the stack of open sheets: marks the page while any is open, pushes the page
 * and lower sheets back behind page-style sheets, and, while one is dragged, brings what
 * is behind it forward and fades its scrim in step with the finger.
 */
function syncOpenSheets(drag?: SheetDrag) {
  const root = document.documentElement;
  const phone = isPhone();
  const progress = drag ? Math.min(1, Math.max(0, drag.progress)) : 1;

  /** How far back something is, given the page-style sheets above it. */
  const depthUnder = (above: OpenSheet[]) => {
    const pushing = above.filter((sheet) => pushesBack(sheet, phone));
    if (pushing.length === 0) return 0;
    return pushing.length === 1 && drag?.sheet === pushing[0] ? progress : 1;
  };

  openSheets.forEach((sheet, index) => {
    const behind = depthUnder(openSheets.slice(index + 1));
    if (behind > 0) sheet.content.style.setProperty("--sheet-behind", String(behind));
    else sheet.content.style.removeProperty("--sheet-behind");
    if (drag?.sheet === sheet) sheet.scrim.style.opacity = String(progress);
    else sheet.scrim.style.removeProperty("opacity");
  });

  root.classList.toggle("has-sheet", openSheets.length > 0);
  root.classList.toggle("sheet-tracking", drag !== undefined);
  if (openSheets.some((sheet) => pushesBack(sheet, phone))) {
    holdPage();
    root.style.setProperty("--page-recede", String(depthUnder(openSheets)));
  } else {
    releasePage();
  }
  // The status bar doesn't change mid-drag.
  if (!drag) syncStatusBar();
}

let watchingScreen = false;

/**
 * Keeps sheets in the part of the screen the keyboard leaves free. On iPhone the keyboard
 * covers fixed content instead of resizing it, so sheets follow the visual viewport while
 * it's up, which keeps the focused field and the footer above the keys.
 */
function watchScreen() {
  if (watchingScreen) return;
  watchingScreen = true;
  window.matchMedia("(max-width: 699px)").addEventListener("change", () => syncOpenSheets());
  const viewport = window.visualViewport;
  if (!viewport) return;
  let frame = 0;
  let lastHeight = 0;
  const update = () => {
    frame = 0;
    const root = document.documentElement;
    const covered = root.clientHeight - viewport.height;
    // Pinch zoom also shrinks the visual viewport; only a keyboard-sized gap counts.
    const keyboard = viewport.scale < 1.01 && covered > 120;
    root.classList.toggle("has-keyboard", keyboard);
    if (!keyboard) {
      root.style.removeProperty("--viewport-top");
      root.style.removeProperty("--viewport-height");
      lastHeight = 0;
      return;
    }
    root.style.setProperty("--viewport-top", `${viewport.offsetTop}px`);
    root.style.setProperty("--viewport-height", `${viewport.height}px`);
    if (viewport.height === lastHeight) return;
    lastHeight = viewport.height;
    const field = document.activeElement;
    if (field instanceof HTMLElement && field.closest(".sheet-content") && field.matches("input, textarea, select, [contenteditable='true']")) {
      field.scrollIntoView({ block: "nearest" });
    }
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  viewport.addEventListener("resize", schedule);
  viewport.addEventListener("scroll", schedule);
  schedule();
}

/** What a closing sheet looked like at the moment it left, so it can slide away from there. */
interface SheetExit {
  sheet: OpenSheet;
  className: string;
  style: string;
  translate: string;
  scale: string;
  scrimOpacity: string;
  height: number;
  scrolled: [HTMLElement, number, number][];
  phone: boolean;
  order: number;
}

function captureExit(sheet: OpenSheet): SheetExit {
  const { dialog, content, scrim } = sheet;
  const style = getComputedStyle(content);
  const scrolled: [HTMLElement, number, number][] = [];
  for (const element of dialog.querySelectorAll<HTMLElement>("*")) {
    if (element.scrollTop > 0 || element.scrollLeft > 0) scrolled.push([element, element.scrollTop, element.scrollLeft]);
  }
  return {
    sheet,
    className: dialog.className,
    style: dialog.style.cssText,
    translate: style.translate,
    scale: style.scale,
    scrimOpacity: getComputedStyle(scrim).opacity,
    height: content.getBoundingClientRect().height,
    scrolled,
    phone: isPhone(),
    order: sheetOrder,
  };
}

/**
 * Plays a sheet's exit after it has left the page: its last frame is put back in the top
 * layer, out of reach of focus, taps and assistive technology, and slides down (or fades
 * on large screens) while its scrim lifts.
 */
function playExit(exit: SheetExit) {
  // A sheet that opened in the same moment takes its place; it shouldn't slide over it.
  if (reducesMotion() || sheetOrder > exit.order) return;
  const { content, scrim } = exit.sheet;
  const ghost = document.createElement("div");
  ghost.className = `${exit.className} sheet-ghost`;
  ghost.style.cssText = exit.style;
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  ghost.popover = "manual";
  ghost.append(scrim, content);
  document.body.append(ghost);
  try {
    ghost.showPopover();
  } catch {
    // Without the top layer it still sits above the page.
  }
  for (const [element, top, left] of exit.scrolled) {
    element.scrollTop = top;
    element.scrollLeft = left;
  }
  // Keep a toast that just appeared (an Undo, say) above the sheet that's leaving.
  for (const layer of document.querySelectorAll<HTMLElement>('[popover="manual"]:not(.sheet-ghost)')) {
    if (!layer.matches(":popover-open")) continue;
    try {
      layer.hidePopover();
      layer.showPopover();
    } catch {
      // Ignore.
    }
  }

  let animation: Animation;
  if (exit.phone) {
    const offset = Number.parseFloat(exit.translate.split(" ")[1] ?? "0") || 0;
    const distance = exit.height + 60;
    const velocity = flickVelocity.get(content) ?? 0;
    // A flick carries on at the finger's speed and slows to a stop off screen; a tap on
    // Done or Escape sets off on the same spring the sheet came up on.
    const flicked = velocity > 0.3;
    const spring = getComputedStyle(document.documentElement).getPropertyValue("--sheet-spring").trim();
    const easing = flicked ? "cubic-bezier(0.2, 0.75, 0.4, 1)" : spring && CSS.supports("transition-timing-function", spring) ? spring : "cubic-bezier(0.3, 0.6, 0.3, 1)";
    const duration = flicked ? Math.min(380, Math.max(160, (3.75 * (distance - offset)) / velocity)) : 440;
    animation = content.animate([{ translate: exit.translate, scale: exit.scale }, { translate: `0 ${distance}px`, scale: exit.scale }], {
      duration,
      easing,
      fill: "forwards",
    });
    scrim.animate([{ opacity: exit.scrimOpacity }, { opacity: 0 }], { duration, easing: "ease-out", fill: "forwards" });
  } else {
    animation = content.animate([{ opacity: 1, scale: 1 }, { opacity: 0, scale: 0.97 }], { duration: 180, easing: "ease-in", fill: "forwards" });
    scrim.animate([{ opacity: exit.scrimOpacity }, { opacity: 0 }], { duration: 200, easing: "ease-out", fill: "forwards" });
  }
  const finish = () => ghost.remove();
  animation.finished.then(finish, finish);
}

/**
 * Gives focus back to what opened the sheet, unless it has already moved on somewhere
 * else. Focus that only fell back to the page or to a sheet below doesn't count.
 */
function restoreFocus(opener: Element | null) {
  const active = document.activeElement;
  if (active && active !== document.body && !(active instanceof HTMLDialogElement)) return;
  if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
}

/** The element a gesture should scroll instead of moving the sheet, if any. */
function scrollerFor(target: Element, content: HTMLElement): HTMLElement | null {
  for (let element: Element | null = target; element && element !== content; element = element.parentElement) {
    if (!(element instanceof HTMLElement) || element.scrollHeight <= element.clientHeight + 1) continue;
    const overflow = getComputedStyle(element).overflowY;
    if (overflow === "auto" || overflow === "scroll") return element;
  }
  return null;
}

/**
 * Lets the sheet on top be dragged down and dismissed, as on iPhone: by its top bar or
 * grabber, or by its content when that is scrolled to the top (otherwise the content
 * scrolls as usual). The scrim and whatever is behind follow the finger. A short pull
 * springs back; a long or quick one closes the sheet.
 */
function useDragToDismiss(contentRef: React.RefObject<HTMLDivElement | null>, close: () => void, enabled: boolean) {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    const content = contentRef.current;
    if (!content || !enabled) return;

    interface Gesture {
      id: number;
      x: number;
      y: number;
      fromBar: boolean;
      scroller: HTMLElement | null;
      state: "pending" | "claimed" | "dragging" | "ignored";
      height: number;
      samples: { y: number; time: number }[];
    }
    let gesture: Gesture | null = null;
    let offset = 0;
    let closing = false;
    let swallowClicksUntil = 0;

    const sheet = () => openSheets.find((entry) => entry.content === content);

    const begin = (id: number, x: number, y: number, time: number, target: EventTarget | null, touch: boolean) => {
      if (!isPhone() || closing || !(target instanceof Element)) return;
      const entry = sheet();
      // Only the sheet on top moves.
      if (!entry || openSheets[openSheets.length - 1] !== entry) return;
      // A finger can pull a sheet from anywhere; a mouse dragging over text selects it.
      if (!touch && target.closest("input, textarea, select, [contenteditable='true']")) return;
      const fromBar = target.closest(".sheet-grabber, .sheet-bar") !== null;
      gesture = { id, x, y, fromBar, scroller: fromBar ? null : scrollerFor(target, content), state: "pending", height: 0, samples: [{ y, time }] };
    };

    /** Follows a move; returns true when the browser shouldn't scroll for it. */
    const move = (id: number, x: number, y: number, time: number): boolean => {
      if (!gesture || gesture.id !== id || gesture.state === "ignored") return false;
      const dx = x - gesture.x;
      const dy = y - gesture.y;
      if (gesture.state === "pending") {
        // A few points of wobble don't decide anything yet.
        const slop = gesture.fromBar ? 8 : 4;
        if (Math.abs(dx) < slop && Math.abs(dy) < slop) return false;
        const atTop = !gesture.scroller || gesture.scroller.scrollTop <= 0;
        // Only a pull down, from a bar or from content at its top, moves the sheet.
        if (!atTop || dy <= 0 || Math.abs(dx) > dy) {
          gesture.state = "ignored";
          return false;
        }
        gesture.state = "claimed";
      }
      if (gesture.state === "claimed") {
        // Turning back up before the sheet has moved hands the gesture to the content.
        if (dy < -4 && gesture.scroller) {
          gesture.state = "ignored";
          return false;
        }
        // A tap stays a tap; the sheet moves once the pull is clear.
        if (Math.abs(dy) < 8) return true;
        gesture.state = "dragging";
        gesture.height = content.getBoundingClientRect().height;
        for (const animation of content.getAnimations()) animation.cancel();
        content.classList.add("is-dragging");
      }
      // Pulling up meets resistance, like the end of a scroll view.
      offset = dy > 0 ? dy : dy / 6;
      content.style.setProperty("--sheet-drag", `${offset}px`);
      gesture.samples.push({ y, time });
      if (gesture.samples.length > 8) gesture.samples.shift();
      const entry = sheet();
      if (entry) syncOpenSheets({ sheet: entry, progress: 1 - offset / gesture.height });
      return true;
    };

    const springBack = () => {
      offset = 0;
      content.classList.remove("is-dragging");
      content.style.removeProperty("--sheet-drag");
      syncOpenSheets();
    };

    const end = (id: number, time: number) => {
      if (!gesture || gesture.id !== id) return;
      const ended = gesture;
      gesture = null;
      if (ended.state !== "dragging") return;
      // The click that ends a drag shouldn't also press the button it started on.
      swallowClicksUntil = performance.now() + 400;
      const recent = ended.samples.filter((sample) => time - sample.time < 100);
      const first = recent[0];
      const last = recent[recent.length - 1];
      const velocity = first && last && last.time > first.time ? (last.y - first.y) / (last.time - first.time) : 0;
      if (offset > Math.min(150, ended.height * 0.3) || (velocity > 0.5 && offset > 24)) {
        closing = true;
        flickVelocity.set(content, Math.max(0, velocity));
        closeRef.current();
        // Closing is up to the owner of the sheet; if it stays, it settles back.
        window.setTimeout(() => {
          if (!content.isConnected) return;
          closing = false;
          flickVelocity.delete(content);
          springBack();
        }, 250);
      } else {
        springBack();
      }
    };

    const cancel = (id: number) => {
      if (!gesture || gesture.id !== id) return;
      const wasDragging = gesture.state === "dragging";
      gesture = null;
      if (wasDragging) springBack();
    };

    // Mouse and pen come as pointer events; touch comes as touch events, which are the
    // only ones that can stop the content from scrolling once a pull has started.
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === "touch" || event.button !== 0) return;
      begin(event.pointerId, event.clientX, event.clientY, event.timeStamp, event.target, false);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const wasDragging = gesture?.state === "dragging";
      if (move(event.pointerId, event.clientX, event.clientY, event.timeStamp) && !wasDragging && gesture?.state === "dragging") {
        content.setPointerCapture(event.pointerId);
      }
    };
    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerType !== "touch") end(event.pointerId, event.timeStamp);
    };
    const onPointerCancel = (event: PointerEvent) => {
      if (event.pointerType !== "touch") cancel(event.pointerId);
    };
    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length > 1) {
        if (gesture) cancel(gesture.id);
        return;
      }
      const touch = event.changedTouches[0];
      if (touch) begin(touch.identifier, touch.clientX, touch.clientY, event.timeStamp, event.target, true);
    };
    const onTouchMove = (event: TouchEvent) => {
      if (!gesture) return;
      const touch = [...event.changedTouches].find((item) => item.identifier === gesture?.id);
      if (touch && move(touch.identifier, touch.clientX, touch.clientY, event.timeStamp) && event.cancelable) event.preventDefault();
    };
    const onTouchEnd = (event: TouchEvent) => {
      for (const touch of event.changedTouches) end(touch.identifier, event.timeStamp);
    };
    const onTouchCancel = (event: TouchEvent) => {
      for (const touch of event.changedTouches) cancel(touch.identifier);
    };
    const onClick = (event: MouseEvent) => {
      if (performance.now() > swallowClicksUntil) return;
      swallowClicksUntil = 0;
      event.stopPropagation();
      event.preventDefault();
    };

    content.addEventListener("pointerdown", onPointerDown);
    content.addEventListener("pointermove", onPointerMove);
    content.addEventListener("pointerup", onPointerUp);
    content.addEventListener("pointercancel", onPointerCancel);
    content.addEventListener("touchstart", onTouchStart, { passive: true });
    content.addEventListener("touchmove", onTouchMove, { passive: false });
    content.addEventListener("touchend", onTouchEnd);
    content.addEventListener("touchcancel", onTouchCancel);
    content.addEventListener("click", onClick, { capture: true });
    return () => {
      content.removeEventListener("pointerdown", onPointerDown);
      content.removeEventListener("pointermove", onPointerMove);
      content.removeEventListener("pointerup", onPointerUp);
      content.removeEventListener("pointercancel", onPointerCancel);
      content.removeEventListener("touchstart", onTouchStart);
      content.removeEventListener("touchmove", onTouchMove);
      content.removeEventListener("touchend", onTouchEnd);
      content.removeEventListener("touchcancel", onTouchCancel);
      content.removeEventListener("click", onClick, { capture: true });
    };
  }, [contentRef, enabled]);
}

/**
 * The sheet's scrim. It also opens the dialog: its effect runs before the sheet's content
 * is laid out, so fields and buttons marked autoFocus can take focus in an open dialog.
 */
function SheetScrim({ scrimRef, openerRef }: { scrimRef: React.RefObject<HTMLDivElement | null>; openerRef: React.RefObject<Element | null> }) {
  useLayoutEffect(() => {
    const dialog = scrimRef.current?.parentElement;
    if (!(dialog instanceof HTMLDialogElement) || dialog.open) return;
    const active = document.activeElement;
    openerRef.current = active && active !== document.body ? active : null;
    try {
      dialog.showModal();
    } catch {
      dialog.setAttribute("open", "");
    }
  }, [scrimRef, openerRef]);
  return <div className="sheet-scrim" ref={scrimRef} aria-hidden="true" />;
}

/**
 * A modal sheet: rises from the bottom on small screens, a centred panel on large ones.
 * Uses the native dialog element, so focus stays inside and Escape closes it. On a phone,
 * page-style sheets push the page (or the sheet below) back, and every sheet slides away
 * when it closes, however it was closed.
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
  size?: SheetSize;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<Element | null>(null);
  const entryRef = useRef<OpenSheet | null>(null);
  const depth = useContext(SheetDepth);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useDragToDismiss(contentRef, onClose, size !== "action");

  useLayoutEffect(() => {
    const dialog = ref.current;
    const scrim = scrimRef.current;
    const content = contentRef.current;
    if (!dialog || !scrim || !content) return;
    const sheet: OpenSheet = { dialog, scrim, content, size, opener: openerRef.current, order: ++sheetOrder };
    entryRef.current = sheet;
    openSheets.push(sheet);
    watchScreen();
    syncOpenSheets();
    return () => {
      const index = openSheets.indexOf(sheet);
      if (index >= 0) openSheets.splice(index, 1);
      const exit = captureExit(sheet);
      queueMicrotask(() => {
        // Still on the page: the effect is only being run again, not the sheet closing.
        if (dialog.isConnected) return;
        playExit(exit);
        restoreFocus(sheet.opener);
        syncOpenSheets();
      });
    };
    // The sheet registers once; its size is kept up to date below.
  }, []);

  useLayoutEffect(() => {
    if (!entryRef.current || entryRef.current.size === size) return;
    entryRef.current.size = size;
    syncOpenSheets();
  }, [size]);

  return createPortal(
    <SheetDepth.Provider value={depth + 1}>
      <dialog
        ref={ref}
        className={cx("sheet", `sheet-${size}`)}
        aria-label={label}
        onCancel={(event) => {
          // React passes a nested sheet's Escape up to this one too; it only closes the top one.
          if (event.target !== ref.current) return;
          event.preventDefault();
          closeRef.current();
        }}
        onMouseDown={(event) => {
          if (event.target === ref.current || event.target === scrimRef.current) closeRef.current();
        }}
      >
        <SheetScrim scrimRef={scrimRef} openerRef={openerRef} />
        <div className="sheet-content" ref={contentRef}>
          {size === "action" ? null : <div className="sheet-grabber" aria-hidden="true" />}
          {children}
        </div>
      </dialog>
    </SheetDepth.Provider>,
    document.body,
  );
}

/**
 * Asks before something that can't be undone, like the system action sheet: the question
 * and the destructive choice in one group, Cancel on its own below.
 */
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
    <Sheet label={title} onClose={onClose} size="action">
      <div className="confirm">
        <div className="confirm-group">
          <div className="confirm-header">
            <h2>{title}</h2>
            {message ? <p>{message}</p> : null}
          </div>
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
        </div>
        <button type="button" className="confirm-button confirm-cancel" onClick={onClose} autoFocus>
          Cancel
        </button>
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

// MARK: - Press highlight

/** Anything that lights up grey while pressed: row buttons, and rows marked with data-press. */
const PRESSABLE = ".row-button, [data-press]";
let pressHighlightInstalled = false;
let endPress: (flash: boolean) => void = () => {};

/**
 * Rows flash the grey selection highlight while a finger is on them, as in a native list.
 * A touch waits a moment first, so one that turns into a scroll or a swipe never lights
 * up; a quick tap still flashes on release. One set of listeners serves every row.
 */
function installPressHighlight() {
  if (pressHighlightInstalled || typeof document === "undefined") return;
  pressHighlightInstalled = true;
  let track: { element: HTMLElement; pointer: number; x: number; y: number; timer: number } | null = null;

  endPress = (flash) => {
    if (!track) return;
    const { element, timer } = track;
    track = null;
    if (timer && flash) {
      window.clearTimeout(timer);
      element.classList.add("is-pressed");
      window.setTimeout(() => element.classList.remove("is-pressed"), 90);
      return;
    }
    window.clearTimeout(timer);
    element.classList.remove("is-pressed");
  };

  document.addEventListener(
    "pointerdown",
    (event) => {
      endPress(false);
      if (event.button !== 0 || !event.isPrimary) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || target.closest("[data-press-ignore]")) return;
      const element = target.closest<HTMLElement>(PRESSABLE);
      if (!element || element.matches(":disabled")) return;
      const timer =
        event.pointerType === "mouse"
          ? 0
          : window.setTimeout(() => {
              if (track?.element !== element) return;
              track.timer = 0;
              element.classList.add("is-pressed");
            }, 80);
      if (event.pointerType === "mouse") element.classList.add("is-pressed");
      track = { element, pointer: event.pointerId, x: event.clientX, y: event.clientY, timer };
    },
    true,
  );
  document.addEventListener(
    "pointermove",
    (event) => {
      if (track && event.pointerId === track.pointer && Math.hypot(event.clientX - track.x, event.clientY - track.y) > 10) endPress(false);
    },
    true,
  );
  document.addEventListener("pointerup", (event) => track?.pointer === event.pointerId && endPress(true), true);
  document.addEventListener("pointercancel", () => endPress(false), true);
  document.addEventListener("scroll", () => endPress(false), { capture: true, passive: true });
}

function usePressHighlight() {
  useEffect(installPressHighlight, []);
}

// MARK: - Rows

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
  usePressHighlight();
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
  usePressHighlight();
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
  /**
   * The action takes the row away (used up, tossed, deleted), so a tap on it plays the
   * same exit as a full swipe. Red actions count as removing unless this says otherwise.
   */
  removes?: boolean;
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

type Side = "leading" | "trailing";

/** The width of one action button while the row is open. */
const ACTION_WIDTH = 78;

const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** The give of a scroll view pulled past its end: the further it goes, the less it moves. */
function rubberBand(overshoot: number, dimension: number) {
  return (1 - 1 / ((overshoot * 0.55) / dimension + 1)) * dimension;
}

interface Spring {
  value: number;
  velocity: number;
  target: number;
}

/** Moves a damped spring on by `dt` seconds. Returns true once it has come to rest. */
function stepSpring(spring: Spring, dt: number, response: number, damping: number, precision: number) {
  const omega = (2 * Math.PI) / response;
  let remaining = dt;
  while (remaining > 0) {
    const step = Math.min(remaining, 1 / 240);
    const acceleration = -omega * omega * (spring.value - spring.target) - 2 * damping * omega * spring.velocity;
    spring.velocity += acceleration * step;
    spring.value += spring.velocity * step;
    remaining -= step;
  }
  if (Math.abs(spring.value - spring.target) < precision && Math.abs(spring.velocity) < precision * 20) {
    spring.value = spring.target;
    spring.velocity = 0;
    return true;
  }
  return false;
}

/** The finger's speed over its last few moves, in pixels a second. */
function releaseVelocity(samples: { time: number; x: number }[]) {
  const last = samples[samples.length - 1];
  const first = samples.find((sample) => last.time - sample.time <= 100) ?? last;
  const elapsed = (last.time - first.time) / 1000;
  if (elapsed <= 0) return 0;
  return Math.max(-3000, Math.min(3000, (last.x - first.x) / elapsed));
}

/** After a tap that only closed an open row, the click it makes does nothing else. */
function swallowNextClick() {
  const onClick = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    stop();
  };
  const stop = () => document.removeEventListener("click", onClick, true);
  document.addEventListener("click", onClick, true);
  window.setTimeout(stop, 700);
}

/** The row whose actions are showing. Only one is open at a time. */
let openSwipeRow: SwipeMotion | null = null;

interface SwipeConfig {
  leading: SwipeAction[];
  trailing: SwipeAction[];
  fullSwipe: boolean;
}

/**
 * The physics of one swipe row, outside React so a drag can follow the finger every frame:
 * where the row sits, how far the first action has grown over the others, and springs
 * that carry both to rest.
 */
class SwipeMotion {
  x: Spring = { value: 0, velocity: 0, target: 0 };
  expand: Spring = { value: 0, velocity: 0, target: 0 };
  /** The side whose actions are open, or null when the row is closed or moving freely. */
  side: Side | null = null;
  dragging = false;
  committing = false;
  container: HTMLDivElement | null = null;
  content: HTMLDivElement | null = null;
  panes: Record<Side, HTMLDivElement | null> = { leading: null, trailing: null };
  private spring = { response: 0.42, damping: 0.86 };
  private frame = 0;
  private lastTime = 0;
  private listening = false;

  constructor(private config: () => SwipeConfig) {}

  width() {
    return this.container?.offsetWidth || 360;
  }

  openWidth(side: Side) {
    return ACTION_WIDTH * this.config()[side].length;
  }

  /** Where a full swipe takes over: well past the buttons, and over half the row. */
  private threshold(side: Side) {
    return Math.max(this.openWidth(side) + 48, this.width() * 0.55);
  }

  /** Writes the current position to the row and lays out the action buttons behind it. */
  render() {
    const x = this.x.value;
    if (this.content) this.content.style.transform = Math.abs(x) < 0.01 ? "" : `translateX(${x}px)`;
    this.layout("leading", Math.max(0, x));
    this.layout("trailing", Math.max(0, -x));
  }

  /**
   * Buttons share the revealed width; past their natural size, each label stays next to
   * the row. During a full swipe the first button grows over the others to fill it.
   */
  private layout(side: Side, width: number) {
    const pane = this.panes[side];
    if (!pane) return;
    if (width < 0.5) {
      pane.style.visibility = "hidden";
      return;
    }
    pane.style.visibility = "visible";
    pane.style.width = `${width}px`;
    const buttons = pane.children;
    const share = width / buttons.length;
    for (let index = 0; index < buttons.length; index++) {
      const button = buttons[index] as HTMLElement;
      const size = index === 0 ? share + (width - share) * this.expand.value : share;
      button.style.width = `${size}px`;
      button.style[side === "leading" ? "left" : "right"] = `${index * share}px`;
      const label = button.firstElementChild as HTMLElement | null;
      if (!label) continue;
      const offset = size > ACTION_WIDTH ? (side === "leading" ? size - ACTION_WIDTH : 0) : (size - ACTION_WIDTH) / 2;
      label.style.transform = `translateX(${offset}px)`;
      label.style.opacity = String(Math.min(1, Math.max(0, (size - 20) / 28)));
    }
  }

  private tick = (time: number) => {
    const dt = this.lastTime ? Math.min(0.05, (time - this.lastTime) / 1000) : 1 / 60;
    this.lastTime = time;
    let resting = true;
    if (!this.dragging) {
      const before = this.x.value;
      resting = stepSpring(this.x, dt, this.spring.response, this.spring.damping, 0.3);
      // Closing never swings through to the other side's actions.
      if (this.x.target === 0 && before !== 0 && Math.sign(this.x.value) !== Math.sign(before)) {
        this.x.value = 0;
        this.x.velocity = 0;
        resting = true;
      }
    }
    resting = stepSpring(this.expand, dt, 0.34, 0.78, 0.002) && resting;
    this.render();
    if (resting) {
      this.frame = 0;
      this.lastTime = 0;
    } else {
      this.frame = requestAnimationFrame(this.tick);
    }
  };

  private animate() {
    if (prefersReducedMotion()) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      if (!this.dragging) this.x.value = this.x.target;
      this.x.velocity = 0;
      this.expand.value = this.expand.target;
      this.render();
      return;
    }
    if (!this.frame) {
      this.lastTime = 0;
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  private moveTo(x: number, velocity: number, spring = { response: 0.42, damping: 0.86 }) {
    this.spring = spring;
    this.x.target = x;
    this.x.velocity = velocity;
    this.animate();
  }

  private setExpanded(expanded: boolean) {
    if ((this.expand.target === 1) === expanded) return;
    this.expand.target = expanded ? 1 : 0;
    if (expanded) navigator.vibrate?.(8);
    this.animate();
  }

  beginDrag() {
    if (openSwipeRow && openSwipeRow !== this) openSwipeRow.close();
    this.dragging = true;
    this.x.velocity = 0;
  }

  /** Follows the finger: 1:1 while there's room, then with a rubber band's give. */
  dragTo(raw: number) {
    const config = this.config();
    const side: Side | null = raw > 0 ? "leading" : raw < 0 ? "trailing" : null;
    let x = 0;
    let expanded = false;
    if (side && config[side].length) {
      const width = this.width();
      const distance = Math.abs(raw);
      const limit = config.fullSwipe ? width : this.openWidth(side);
      const moved = distance <= limit ? distance : limit + rubberBand(distance - limit, width);
      x = side === "leading" ? moved : -moved;
      if (config.fullSwipe) {
        const threshold = this.threshold(side);
        expanded = this.expand.target === 1 ? moved > threshold - 16 : moved > threshold;
      }
    }
    this.setExpanded(expanded);
    this.x.value = x;
    this.x.target = x;
    this.render();
  }

  /** Lets go: a full swipe runs the first action, otherwise the row opens or closes, carried by the fling. */
  release(velocity: number) {
    this.dragging = false;
    const x = this.x.value;
    const side: Side | null = x > 0.5 ? "leading" : x < -0.5 ? "trailing" : null;
    if (!side) {
      this.close();
      return;
    }
    const outward = velocity * (side === "leading" ? 1 : -1);
    if (this.expand.target === 1 && outward > -300) {
      this.commit(side, this.config()[side][0], velocity);
      return;
    }
    const projected = Math.abs(x) + outward * 0.15;
    if (projected > this.openWidth(side) / 2) this.open(side, velocity);
    else this.close(velocity);
  }

  open(side: Side, velocity = 0) {
    if (openSwipeRow && openSwipeRow !== this) openSwipeRow.close();
    openSwipeRow = this;
    this.side = side;
    this.setExpanded(false);
    this.moveTo((side === "leading" ? 1 : -1) * this.openWidth(side), velocity);
    this.listen(true);
  }

  close(velocity = 0) {
    if (openSwipeRow === this) openSwipeRow = null;
    this.side = null;
    this.dragging = false;
    this.setExpanded(false);
    this.moveTo(0, velocity);
    this.listen(false);
  }

  /** The first action fills the row, the row slides away and closes up, then the action runs. */
  commit(side: Side, action: SwipeAction, velocity = 0) {
    if (this.committing) return;
    this.committing = true;
    if (openSwipeRow === this) openSwipeRow = null;
    this.side = null;
    this.dragging = false;
    this.listen(false);
    const finish = () => {
      action.onAction();
      // If the action kept the row, it comes back into place.
      requestAnimationFrame(() => this.reset());
    };
    if (prefersReducedMotion()) {
      finish();
      return;
    }
    const direction = side === "leading" ? 1 : -1;
    const index = this.config()[side].indexOf(action);
    if (index === 0) this.setExpanded(true);
    this.moveTo(direction * this.width(), velocity, { response: 0.3, damping: 1 });
    window.setTimeout(() => {
      this.collapse();
      window.setTimeout(finish, 230);
    }, 210);
  }

  private collapse() {
    const container = this.container;
    if (!container) return;
    container.style.height = `${container.offsetHeight}px`;
    container.getBoundingClientRect();
    container.style.transition = "height 0.23s cubic-bezier(0.3, 0, 0.2, 1)";
    container.style.height = "0px";
  }

  private reset() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.committing = false;
    this.x = { value: 0, velocity: 0, target: 0 };
    this.expand = { value: 0, velocity: 0, target: 0 };
    if (this.container) {
      this.container.style.transition = "";
      this.container.style.height = "";
    }
    this.render();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.listen(false);
    if (openSwipeRow === this) openSwipeRow = null;
  }

  /** A touch anywhere else closes the row; in the list, that touch does nothing more. */
  private onOutsideDown = (event: PointerEvent) => {
    const target = event.target as Node;
    if (this.container?.contains(target)) return;
    this.close();
    if (target instanceof Element && target.closest(".section-rows")) swallowNextClick();
  };

  /** Scrolling what holds the row closes it too. */
  private onScroll = (event: Event) => {
    const target = event.target;
    if (target === document || (target instanceof Node && this.container && target.contains(this.container))) this.close();
  };

  private listen(on: boolean) {
    if (on === this.listening) return;
    this.listening = on;
    if (on) {
      document.addEventListener("pointerdown", this.onOutsideDown, true);
      document.addEventListener("scroll", this.onScroll, { capture: true, passive: true });
    } else {
      document.removeEventListener("pointerdown", this.onOutsideDown, true);
      document.removeEventListener("scroll", this.onScroll, true);
    }
  }
}

type RowMenu = { kind: "point"; x: number; y: number } | { kind: "lift"; source: HTMLElement; x: number; y: number; pointer: number | null; keyboard: boolean };

/**
 * A row with swipe actions, like the native list: drag right for the leading actions,
 * left for the trailing ones. The row follows the finger, gives like a rubber band past
 * its buttons, and a long swipe grows the first action across the row and runs it. A fling
 * opens or closes it, only one row is open at a time, and a tap elsewhere or a scroll
 * closes it. A long press lifts the row with its actions in a menu; right-click and the
 * context-menu key open the same menu.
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
  const latest = useRef({ leading, trailing, menu, fullSwipe });
  latest.current = { leading, trailing, menu, fullSwipe };
  const [motion] = useState(() => new SwipeMotion(() => latest.current));
  const [rowMenu, setRowMenu] = useState<RowMenu | null>(null);
  const menuOpen = useRef(false);
  const content = useRef<HTMLDivElement>(null);
  const gesture = useRef<{
    pointer: number;
    x: number;
    y: number;
    start: number;
    active: boolean;
    moved: boolean;
    samples: { time: number; x: number }[];
  } | null>(null);
  const timers = useRef({ hold: 0, press: 0 });
  const suppressClickUntil = useRef(0);
  const lastPointer = useRef({ type: "", button: 0, time: 0 });
  const returnFocus = useRef<HTMLElement | null>(null);
  usePressHighlight();

  // Styles written during a gesture survive any re-render.
  useLayoutEffect(() => motion.render());
  useEffect(() => () => motion.dispose(), [motion]);
  useEffect(
    () => () => {
      window.clearTimeout(timers.current.hold);
      window.clearTimeout(timers.current.press);
    },
    [],
  );

  const clearTimers = () => {
    window.clearTimeout(timers.current.hold);
    window.clearTimeout(timers.current.press);
    timers.current = { hold: 0, press: 0 };
    content.current?.classList.remove("is-holding");
  };

  const run = (side: Side, action: SwipeAction) => {
    if (action.removes ?? action.tint === "var(--destructive)") {
      motion.commit(side, action);
    } else {
      motion.close();
      action.onAction();
    }
  };

  const lift = (at: { x: number; y: number }, pointer: number | null, keyboard: boolean) => {
    const source = content.current;
    if (!source || menuOpen.current) return;
    clearTimers();
    endPress(false);
    gesture.current = null;
    menuOpen.current = true;
    returnFocus.current = keyboard && document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!keyboard) navigator.vibrate?.(10);
    setRowMenu({ kind: "lift", source, x: at.x, y: at.y, pointer, keyboard });
  };

  const closeMenu = (item: MenuItem | null) => {
    menuOpen.current = false;
    suppressClickUntil.current = performance.now() + 350;
    setRowMenu(null);
    item?.onSelect();
  };

  // A menu opened from the keyboard hands focus back to the row once the row shows again,
  // unless what was chosen (a sheet, say) took it.
  useEffect(() => {
    const target = returnFocus.current;
    if (rowMenu || !target) return;
    returnFocus.current = null;
    const active = document.activeElement;
    if (target.isConnected && (!active || active === document.body)) target.focus({ preventScroll: true });
  }, [rowMenu]);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    lastPointer.current = { type: event.pointerType, button: event.button, time: performance.now() };
    if (event.button !== 0 || motion.committing || menuOpen.current) return;
    clearTimers();
    gesture.current = {
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      start: motion.x.value,
      active: false,
      moved: false,
      samples: [{ time: event.timeStamp, x: event.clientX }],
    };
    if (event.pointerType !== "mouse" && latest.current.menu?.length && motion.side === null) {
      const at = { x: event.clientX, y: event.clientY };
      const pointer = event.pointerId;
      // The row sinks a little under a held finger, then lifts out with its menu.
      timers.current.hold = window.setTimeout(() => content.current?.classList.add("is-holding"), 150);
      timers.current.press = window.setTimeout(() => {
        const state = gesture.current;
        if (state && !state.moved && !state.active) lift(at, pointer, false);
      }, 500);
    }
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = gesture.current;
    if (!state || state.pointer !== event.pointerId) return;
    const dx = event.clientX - state.x;
    const dy = event.clientY - state.y;
    if (!state.active) {
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
        state.moved = true;
        clearTimers();
      }
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        // Picks up from where the row is, so it never jumps under the finger.
        state.active = true;
        state.x = event.clientX;
        state.start = motion.x.value;
        motion.beginDrag();
        endPress(false);
        event.currentTarget.setPointerCapture?.(event.pointerId);
      } else if (Math.abs(dy) > 10) {
        gesture.current = null;
        return;
      } else {
        return;
      }
    }
    state.samples.push({ time: event.timeStamp, x: event.clientX });
    if (state.samples.length > 8) state.samples.shift();
    motion.dragTo(state.start + (event.clientX - state.x));
  };

  const finish = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = gesture.current;
    if (!state || state.pointer !== event.pointerId) return;
    clearTimers();
    gesture.current = null;
    if (!state.active) return;
    suppressClickUntil.current = performance.now() + 400;
    motion.release(event.type === "pointercancel" ? 0 : releaseVelocity(state.samples));
  };

  const renderActions = (side: Side, actions: SwipeAction[]) =>
    actions.length ? (
      <div
        className={`swipe-actions swipe-${side}`}
        ref={(element) => {
          motion.panes[side] = element;
        }}
        style={{ background: actions[0].tint }}
      >
        {actions.map((action) => (
          <button key={action.label} type="button" className="swipe-action" style={{ background: action.tint }} onClick={() => run(side, action)} tabIndex={-1}>
            <span className="swipe-action-label" style={{ width: ACTION_WIDTH }}>
              <Icon name={action.icon} size={20} />
              <span>{action.label}</span>
            </span>
          </button>
        ))}
      </div>
    ) : null;

  return (
    <div
      className="swipe-row"
      ref={(element) => {
        motion.container = element;
      }}
    >
      {renderActions("leading", leading)}
      {renderActions("trailing", trailing)}
      <div
        ref={(element) => {
          content.current = element;
          motion.content = element;
        }}
        className={cx("swipe-content", rowMenu?.kind === "lift" && "is-lifted", rowMenu?.kind === "point" && "is-menu-open")}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        onClickCapture={(event) => {
          if (performance.now() < suppressClickUntil.current || menuOpen.current) {
            suppressClickUntil.current = 0;
            event.preventDefault();
            event.stopPropagation();
          } else if (motion.side !== null) {
            event.preventDefault();
            event.stopPropagation();
            motion.close();
          }
        }}
        onContextMenu={(event) => {
          if (!latest.current.menu?.length) return;
          event.preventDefault();
          if (menuOpen.current) return;
          clearTimers();
          const recent = lastPointer.current;
          const rect = event.currentTarget.getBoundingClientRect();
          // The context-menu key has no pointer behind it.
          const keyboard = (event.clientX === 0 && event.clientY === 0) || performance.now() - recent.time > 1500;
          const at = keyboard ? { x: rect.left + 24, y: rect.top + rect.height / 2 } : { x: event.clientX, y: event.clientY };
          if (!keyboard && recent.type === "mouse") {
            // A mouse gets a plain menu at the pointer, as on a desktop.
            gesture.current = null;
            menuOpen.current = true;
            setRowMenu({ kind: "point", ...at });
          } else {
            // The context-menu key, or a long press the browser reports itself.
            lift(at, keyboard ? null : (gesture.current?.pointer ?? null), keyboard);
          }
        }}
      >
        {children}
      </div>
      {rowMenu?.kind === "point" && menu ? (
        <PopoverMenu
          items={menu}
          at={rowMenu}
          onClose={() => {
            menuOpen.current = false;
            setRowMenu(null);
          }}
        />
      ) : null}
      {rowMenu?.kind === "lift" && menu ? (
        <ContextMenuLayer source={rowMenu.source} items={menu} at={rowMenu} pointer={rowMenu.pointer} keyboard={rowMenu.keyboard} onDone={closeMenu} />
      ) : null}
    </div>
  );
}

// MARK: - Menus

/** The items of a menu, with dividers and group headings. */
function MenuList({
  items,
  title,
  highlighted = -1,
  onSelect,
}: {
  items: MenuItem[];
  title?: string;
  highlighted?: number;
  onSelect: (item: MenuItem, event: React.MouseEvent) => void;
}) {
  return (
    <>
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
            data-index={index}
            className={cx("popover-item", item.destructive && "is-destructive", highlighted === index && "is-highlighted")}
            onClick={(event) => onSelect(item, event)}
          >
            <span className="popover-label">
              {item.checked !== undefined ? <span className="popover-check">{item.checked ? <Icon name="check" size={16} /> : null}</span> : null}
              {item.label}
            </span>
            {item.icon ? <Icon name={item.icon} size={18} /> : null}
          </button>
        </div>
      ))}
    </>
  );
}

/** Arrow keys, Home and End move between a menu's items. */
function moveMenuFocus(event: React.KeyboardEvent<HTMLElement>) {
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(".popover-item:not(:disabled)"));
  if (buttons.length === 0) return;
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const next =
    event.key === "ArrowDown"
      ? (index + 1) % buttons.length
      : event.key === "ArrowUp"
        ? (index - 1 + buttons.length) % buttons.length
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? buttons.length - 1
            : null;
  if (next === null) return;
  event.preventDefault();
  buttons[next].focus();
}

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
    // Layout sizes, not the bounding box: the menu is still scaled down as it grows in.
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = at.alignRight ? at.x - width : at.x;
    let top = at.y;
    left = Math.max(8, Math.min(left, vw - width - 8));
    const flipped = top + height > vh - 8;
    if (flipped) top = Math.max(8, at.y - height);
    const originX = Math.max(0, Math.min(width, at.x - left));
    setPos({ left, top, visibility: "visible", transformOrigin: `${originX}px ${flipped ? "100%" : "0"}` });
    const first = el.querySelector<HTMLButtonElement>(".popover-item:not(:disabled)");
    first?.focus({ preventScroll: true });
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

  return (
    <div ref={ref} className="popover-menu" popover="auto" role="menu" aria-label={title} style={pos} onKeyDown={moveMenuFocus}>
      <MenuList
        items={items}
        title={title}
        onSelect={(item) => {
          closeRef.current();
          item.onSelect();
        }}
      />
    </div>
  );
}

/**
 * The menu a long press opens, like the system context menu: the row lifts out of the
 * list with rounded corners and a shadow, everything behind it blurs, and the menu grows
 * out of the row just below it (above, if there's no room; the row moves up if neither
 * fits). A tap outside puts the row back. With the finger still down, sliding onto an
 * item and letting go chooses it.
 */
function ContextMenuLayer({
  source,
  items,
  at,
  pointer,
  keyboard,
  onDone,
}: {
  source: HTMLElement;
  items: MenuItem[];
  at: { x: number; y: number };
  pointer: number | null;
  keyboard: boolean;
  onDone: (item: MenuItem | null) => void;
}) {
  const layerRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [highlighted, setHighlighted] = useState(-1);
  const closing = useRef(false);
  /** Taps count only when they start in the layer, not as the long press's own finger lifts. */
  const armed = useRef(false);
  const latest = useRef({ items, onDone });
  latest.current = { items, onDone };

  const dismiss = useCallback(
    (item: MenuItem | null) => {
      if (closing.current) return;
      closing.current = true;
      const layer = layerRef.current;
      const preview = previewRef.current;
      if (layer && preview) {
        // Back to wherever the row sits now.
        const rect = source.getBoundingClientRect();
        const dx = rect.left + rect.width / 2 - (preview.offsetLeft + preview.offsetWidth / 2);
        const dy = rect.top + rect.height / 2 - (preview.offsetTop + preview.offsetHeight / 2);
        preview.style.transform = `translate(${dx}px, ${dy}px)`;
        layer.classList.add("is-closing");
      }
      window.setTimeout(() => latest.current.onDone(item), prefersReducedMotion() ? 0 : 320);
    },
    [source],
  );

  useLayoutEffect(() => {
    const layer = layerRef.current;
    const preview = previewRef.current;
    const menu = menuRef.current;
    if (!layer || !preview || !menu) return;
    try {
      layer.showPopover?.();
    } catch {
      // Unsupported: the layer is fixed over the page instead.
    }

    // A copy of the row lifts; the row itself keeps its place in the list, hidden.
    const copy = source.cloneNode(true) as HTMLElement;
    copy.removeAttribute("style");
    copy.classList.remove("is-holding", "is-lifted", "is-menu-open");
    copy.inert = true;
    for (const node of copy.querySelectorAll("[id]")) node.removeAttribute("id");
    for (const node of copy.querySelectorAll(".is-pressed")) node.classList.remove("is-pressed");
    preview.replaceChildren(copy);

    const rect = source.getBoundingClientRect();
    const width = source.offsetWidth;
    const height = source.offsetHeight;
    const style = getComputedStyle(layer);
    const top = parseFloat(style.paddingTop) + 12;
    const bottom = layer.clientHeight - parseFloat(style.paddingBottom) - 12;
    const side = 12;
    const gap = 10;
    const menuWidth = menu.offsetWidth;
    const menuHeight = menu.offsetHeight;
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    const left = centerX - width / 2;
    let y = Math.max(top, centerY - height / 2);
    let below = true;
    if (y + height + gap + menuHeight > bottom) {
      if (centerY - height / 2 - gap - menuHeight >= top) {
        below = false;
        y = Math.min(centerY - height / 2, bottom - height);
      } else {
        y = Math.max(top, bottom - menuHeight - gap - height);
      }
    }
    preview.style.left = `${left}px`;
    preview.style.top = `${y}px`;
    preview.style.width = `${width}px`;
    preview.style.height = `${height}px`;

    const alignRight = at.x > layer.clientWidth / 2;
    const menuLeft = Math.max(side, Math.min(alignRight ? left + width - menuWidth : left, layer.clientWidth - side - menuWidth));
    menu.style.left = `${menuLeft}px`;
    menu.style.top = `${below ? y + height + gap : y - gap - menuHeight}px`;
    menu.style.transformOrigin = `${alignRight ? "100%" : "0"} ${below ? "0" : "100%"}`;

    // Start exactly where the row is (sunk a little under the finger), then spring up.
    const scale = width ? rect.width / width : 1;
    preview.style.transform = `translate(${centerX - (left + width / 2)}px, ${centerY - (y + height / 2)}px) scale(${scale})`;
    layer.getBoundingClientRect();
    layer.classList.add("is-open");
    preview.style.transform = "";

    if (keyboard) menu.querySelector<HTMLButtonElement>(".popover-item:not(:disabled)")?.focus({ preventScroll: true });
    else menu.focus({ preventScroll: true });
    // Runs once: the layer is made for one opening.
  }, []);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    // Nothing behind the menu scrolls while it's open.
    const block = (event: Event) => event.preventDefault();
    const onResize = () => dismiss(null);
    document.addEventListener("touchmove", block, { passive: false });
    layer.addEventListener("wheel", block, { passive: false });
    window.addEventListener("resize", onResize);

    // Sliding the finger that opened the menu onto an item, and letting go there, chooses it.
    let moved = false;
    const itemAt = (x: number, y: number) => {
      const element = document.elementFromPoint(x, y)?.closest<HTMLButtonElement>(".popover-item");
      return element && !element.disabled && menuRef.current?.contains(element) ? Number(element.dataset.index) : -1;
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerId !== pointer || closing.current) return;
      if (Math.hypot(event.clientX - at.x, event.clientY - at.y) > 10) moved = true;
      setHighlighted(itemAt(event.clientX, event.clientY));
    };
    const stopTracking = () => {
      document.removeEventListener("pointermove", onMove, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("pointercancel", stopTracking, true);
    };
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      stopTracking();
      const index = moved ? itemAt(event.clientX, event.clientY) : -1;
      setHighlighted(-1);
      if (index >= 0) dismiss(latest.current.items[index]);
    };
    if (pointer !== null) {
      document.addEventListener("pointermove", onMove, true);
      document.addEventListener("pointerup", onUp, true);
      document.addEventListener("pointercancel", stopTracking, true);
    }
    return () => {
      stopTracking();
      document.removeEventListener("touchmove", block);
      layer.removeEventListener("wheel", block);
      window.removeEventListener("resize", onResize);
    };
  }, [dismiss, pointer, at.x, at.y]);

  const outside = (event: React.MouseEvent) => {
    if (armed.current || event.detail === 0) dismiss(null);
  };

  return (
    <div
      ref={layerRef}
      className="context-layer"
      popover="manual"
      onPointerDown={() => {
        armed.current = true;
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          // Only the menu closes, not a sheet it sits in.
          event.preventDefault();
          event.stopPropagation();
          dismiss(null);
        }
      }}
    >
      <div className="context-backdrop" aria-hidden="true" onClick={outside} />
      <div ref={previewRef} className="context-preview" aria-hidden="true" onClick={outside} />
      <div ref={menuRef} className="context-menu" role="menu" tabIndex={-1} onKeyDown={moveMenuFocus}>
        <MenuList
          items={items}
          highlighted={highlighted}
          onSelect={(item, event) => {
            if (armed.current || event.detail === 0) dismiss(item);
          }}
        />
      </div>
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

/**
 * Where Safari can make the checkbox a native switch, it does: the look stays ours, and
 * on iPhone the system plays its own haptic tick when it flips.
 */
const markNativeSwitch = (input: HTMLInputElement | null) => {
  if (input && supportsSwitch()) input.setAttribute("switch", "");
};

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
        ref={markNativeSwitch}
        type="checkbox"
        role="switch"
        className="switch"
        checked={checked}
        onChange={(event) => {
          if (!supportsSwitch()) haptic();
          onChange(event.target.checked);
        }}
      />
    </div>
  );
}

/** How long a stepper button is held before it starts repeating, and how fast it gets. */
const REPEAT_DELAY = 450;
const REPEAT_FIRST = 170;
const REPEAT_FASTEST = 40;

/**
 * One half of a stepper. A tap steps once; holding it steps again and again, faster the
 * longer it's held, until it's let go or the value reaches its end.
 */
function StepperButton({
  label,
  glyph,
  disabled,
  onStep,
}: {
  label: string;
  glyph: string;
  disabled: boolean;
  /** Steps once; returns false when there's no further to go. */
  onStep: () => boolean;
}) {
  const timer = useRef<number | null>(null);
  const repeatedAt = useRef(-Infinity);
  const stepRef = useRef(onStep);
  stepRef.current = onStep;

  const stop = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  useEffect(() => stop, [stop]);
  useEffect(() => {
    if (disabled) stop();
  }, [disabled, stop]);

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0 || disabled) return;
    stop();
    let repeated = false;
    let interval = REPEAT_FIRST;
    const tick = () => {
      repeated = true;
      if (!stepRef.current()) {
        timer.current = null;
        return;
      }
      interval = Math.max(REPEAT_FASTEST, interval * 0.84);
      timer.current = window.setTimeout(tick, interval);
    };
    timer.current = window.setTimeout(tick, REPEAT_DELAY);
    const end = () => {
      stop();
      // The click that follows a hold shouldn't add one more step.
      if (repeated) repeatedAt.current = performance.now();
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={label}
      onPointerDown={onPointerDown}
      onPointerLeave={stop}
      onContextMenu={(event) => event.preventDefault()}
      onClick={() => {
        if (performance.now() - repeatedAt.current < 600) {
          repeatedAt.current = -Infinity;
          return;
        }
        stepRef.current();
      }}
    >
      <span aria-hidden="true">{glyph}</span>
    </button>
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
  // Held buttons step faster than the screen re-renders, so the latest value lives here.
  const current = useRef(value);
  current.current = value;
  const changeRef = useRef(onChange);
  changeRef.current = onChange;

  const step = (delta: number) => {
    const next = Math.min(max, Math.max(min, current.current + delta));
    if (next === current.current) return false;
    current.current = next;
    haptic();
    changeRef.current(next);
    return next > min && next < max;
  };

  return (
    <div className="row stepper-row">
      <span className="stepper-label" aria-live="polite">
        {children}
      </span>
      <span className="stepper" role="group" aria-label={label}>
        <StepperButton label={`Fewer: ${label}`} glyph="−" disabled={value <= min} onStep={() => step(-1)} />
        <span className="stepper-divider" aria-hidden="true" />
        <StepperButton label={`More: ${label}`} glyph="+" disabled={value >= max} onStep={() => step(1)} />
      </span>
    </div>
  );
}

/**
 * A segmented control. One thumb slides between the choices; it can also be pressed and
 * dragged across them, as on iPhone. The choices are radio buttons underneath, so arrow
 * keys and screen readers work as usual.
 */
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
  const container = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const selected = Math.max(0, options.findIndex((option) => option.value === value));
  /** Where the thumb is while a finger drags it, in pixels from the first segment. */
  const [dragX, setDragX] = useState<number | null>(null);
  const [pressed, setPressed] = useState(false);
  const gesture = useRef<{ pointer: number; startX: number; moved: boolean; over: number } | null>(null);
  /** Until when a click is the end of a drag rather than a tap of its own. */
  const swallowClicksUntil = useRef(-Infinity);

  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.value === value) return;
    selectionHaptic();
    onChange(option.value);
  };

  /** The thumb's travel: its width is one segment, and it can go from the first to the last. */
  const geometry = () => {
    const width = thumb.current?.offsetWidth ?? 0;
    return { width, max: width * (options.length - 1) };
  };

  const finish = (commit: boolean) => {
    const state = gesture.current;
    gesture.current = null;
    setPressed(false);
    setDragX(null);
    if (!state?.moved) return;
    swallowClicksUntil.current = performance.now() + 400;
    if (commit) {
      const option = options[state.over];
      if (option && option.value !== value) onChange(option.value);
    }
  };

  return (
    <div
      ref={container}
      className={cx("segmented", pressed && "is-pressed", dragX !== null && "is-dragging")}
      role="radiogroup"
      aria-label={label}
      style={{ "--segment-count": options.length, "--segment-index": selected } as CSSProperties}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const segment = (event.target as Element).closest<HTMLElement>(".segment");
        if (!segment || Number(segment.dataset.index) !== selected) return;
        // Pressing the selected choice picks up the thumb.
        gesture.current = { pointer: event.pointerId, startX: event.clientX, moved: false, over: selected };
        setPressed(true);
      }}
      onPointerMove={(event) => {
        const state = gesture.current;
        if (!state || state.pointer !== event.pointerId) return;
        const dx = event.clientX - state.startX;
        if (!state.moved) {
          if (Math.abs(dx) < 4) return;
          state.moved = true;
          container.current?.setPointerCapture?.(event.pointerId);
        }
        const { width, max } = geometry();
        if (width === 0) return;
        const x = Math.max(0, Math.min(max, selected * width + dx));
        setDragX(x);
        const over = Math.round(x / width);
        if (over !== state.over) {
          state.over = over;
          selectionHaptic();
        }
      }}
      onPointerUp={(event) => {
        if (gesture.current?.pointer === event.pointerId) finish(true);
      }}
      onPointerCancel={(event) => {
        if (gesture.current?.pointer === event.pointerId) finish(false);
      }}
      onClickCapture={(event) => {
        // The drag already chose; the click it ends with mustn't choose again.
        if (performance.now() < swallowClicksUntil.current) {
          swallowClicksUntil.current = -Infinity;
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <span className="segmented-thumb" ref={thumb} aria-hidden="true" style={dragX !== null ? { translate: `${dragX}px 0` } : undefined} />
      {options.map((option, index) => (
        <label key={option.value} className={cx("segment", index === selected && "is-selected")} data-index={index}>
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => choose(index)}
            className="visually-hidden"
          />
          {option.icon ? <Icon name={option.icon} size={16} /> : null}
          {/* Holds room for the bold title, so choosing never shifts the text. */}
          <span className="segment-title" data-title={option.title}>
            {option.title}
          </span>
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

/** Pressing these buttons leaves the keyboard up: the field keeps its focus. */
const keepFieldFocus = (event: React.SyntheticEvent) => event.preventDefault();

/**
 * A search field like the system one: a magnifier, a clear button once there's text, and
 * Cancel sliding in beside it while it's in use. Cancel empties it and puts the keyboard
 * away.
 */
export function SearchField({
  value,
  onChange,
  placeholder,
  label = placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label?: string;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const [focused, setFocused] = useState(false);
  // Like the system search, it stays in use while there's text, even with the keyboard away.
  const active = focused || value !== "";

  // The field makes exactly as much room as Cancel needs, in whatever font it ends up in.
  useLayoutEffect(() => {
    const width = cancelButton.current?.offsetWidth;
    if (width) bar.current?.style.setProperty("--search-cancel-width", `${width}px`);
  }, []);

  const cancel = () => {
    onChange("");
    input.current?.blur();
    setFocused(false);
  };

  return (
    <div ref={bar} className={cx("search-bar", active && "is-active")}>
      <div className="search-field" onClick={() => input.current?.focus()}>
        <Icon name="search" size={18} />
        <input
          ref={input}
          type="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          aria-label={label}
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") {
              event.preventDefault();
              if (value !== "") onChange("");
              else event.currentTarget.blur();
            } else if (event.key === "Enter" && window.matchMedia("(pointer: coarse)").matches) {
              // The Search key puts the keyboard away and leaves the results showing.
              event.currentTarget.blur();
            }
          }}
        />
        {value !== "" ? (
          <button
            type="button"
            className="search-clear"
            aria-label="Clear search"
            onPointerDown={keepFieldFocus}
            onMouseDown={keepFieldFocus}
            onClick={(event) => {
              event.stopPropagation();
              onChange("");
              input.current?.focus();
            }}
          >
            <Icon name="xCircle" size={18} />
          </button>
        ) : null}
      </div>
      <button ref={cancelButton} type="button" className="search-cancel" onPointerDown={keepFieldFocus} onMouseDown={keepFieldFocus} onClick={cancel}>
        Cancel
      </button>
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
