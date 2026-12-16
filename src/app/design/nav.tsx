import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";

// MARK: - Navigation inside a sheet

/**
 * One page of a sheet's navigation stack. The sheet's own state decides which pages are
 * in the stack; the stack only animates between them, like a navigation controller.
 */
export interface NavigationPage {
  /** Stays the same for as long as the page is in the stack. */
  id: string;
  content: ReactNode;
  /** Goes back to the page below. Every page but the first has one. */
  onBack?: () => void;
}

interface PageContextValue {
  /** The title of the page below, for the back button. Null on the first page. */
  backTitle: string | null;
  /** Goes back to the page below; null on the first page and on a page that's leaving. */
  back: (() => void) | null;
  /** For the page's title, so the page is named by it and focus can land on it. */
  titleID: string;
  /** The sheet bar reports its title here, so the next page's back button can show it. */
  setTitle: (title: string) => void;
}

const PageContext = createContext<PageContextValue | null>(null);

/** The page this component is on, when it's inside a navigation stack. */
export function useNavigationPage(): PageContextValue | null {
  return useContext(PageContext);
}

const sameIDs = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, index) => b[index] === id);

/** How the stack changed: one page pushed on top, one taken off, or anything else. */
export function stackChange(before: readonly string[], after: readonly string[]): "push" | "pop" | null {
  const startsWith = (long: readonly string[], short: readonly string[]) => short.every((id, index) => long[index] === id);
  if (after.length === before.length + 1 && before.length > 0 && startsWith(after, before)) return "push";
  if (before.length === after.length + 1 && after.length > 0 && startsWith(before, after)) return "pop";
  return null;
}

interface Change {
  kind: "push" | "pop";
  /** The page that comes in (push) or goes (pop). */
  top: string;
  below: string;
  /** A pop the finger already finished, so there's nothing left to animate. */
  instant: boolean;
  /** What had focus before a push, to give it back when the page is popped. */
  returnFocus: Element | null;
}

interface StackState {
  ids: string[];
  /** A page on its way out, drawn until its pop animation ends. */
  leaving: NavigationPage | null;
  change: Change | null;
  serial: number;
}

/** How far from the left edge a drag can start and still go back. */
const EDGE_WIDTH = 24;
/** How far the page below sits to the left while it's covered, as a share of the width. */
const PARALLAX = 0.3;
/** How far a title travels as it fades, as a share of the width. */
const TITLE_SHIFT = 0.22;
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Pages that push and pop inside a sheet, as on iPhone: the new page slides in from the
 * right over the old one, which drifts left and dims; the bar's title crossfades; going
 * back reverses it. A drag from the left edge goes back with the finger. Pages below the
 * top one stay mounted, so they come back as they were left, scroll position included.
 */
export function NavigationStack({ pages }: { pages: (NavigationPage | false | null | undefined)[] }) {
  const list = pages.filter((page): page is NavigationPage => !!page);
  const ids = list.map((page) => page.id);
  const [state, setState] = useState<StackState>(() => ({ ids, leaving: null, change: null, serial: 0 }));
  const [titles, setTitles] = useState<Record<string, string>>({});
  const stackRef = useRef<HTMLDivElement>(null);
  /** The pages as last drawn, for the content of a page that's being popped. */
  const drawn = useRef<NavigationPage[]>(list);
  /** The top page and its way back, for the edge swipe. */
  const topPage = useRef<NavigationPage | null>(null);
  /** Set when the finger has already popped this page, so the pop isn't animated again. */
  const poppedByFinger = useRef<string | null>(null);
  const returnFocus = useRef(new Map<string, Element>());
  const [motion] = useState(() => new StackMotion());

  // The stack follows the sheet's state: work out what changed since the last render.
  if (!sameIDs(state.ids, ids)) {
    const kind = stackChange(state.ids, ids);
    let change: Change | null = null;
    let leaving: NavigationPage | null = null;
    if (kind === "push") {
      change = { kind, top: ids[ids.length - 1], below: ids[ids.length - 2], instant: false, returnFocus: document.activeElement };
    } else if (kind === "pop") {
      const top = state.ids[state.ids.length - 1];
      const instant = poppedByFinger.current === top;
      const page = drawn.current.find((other) => other.id === top) ?? null;
      leaving = instant ? null : page;
      change = { kind, top, below: ids[ids.length - 1], instant, returnFocus: null };
    }
    setState({ ids, leaving, change, serial: state.serial + 1 });
  }

  const leaving = state.leaving && !ids.includes(state.leaving.id) ? state.leaving : null;
  const rendered = leaving ? [...list, leaving] : list;

  useLayoutEffect(() => {
    drawn.current = list;
    topPage.current = list[list.length - 1] ?? null;
  });

  const setTitle = useCallback((id: string, title: string) => {
    setTitles((current) => (current[id] === title ? current : { ...current, [id]: title }));
  }, []);

  // Animate each change once it's on the page.
  useLayoutEffect(() => {
    const change = state.change;
    const stack = stackRef.current;
    if (!change || !stack) return;
    const top = pageElement(stack, change.top);
    const below = pageElement(stack, change.below);

    if (change.kind === "push") {
      poppedByFinger.current = null;
      if (below && change.returnFocus && below.contains(change.returnFocus)) returnFocus.current.set(change.below, change.returnFocus);
      if (top) focusPage(top);
      if (top && below) motion.run(top, below, 1, { crossfade: prefersReducedMotion() });
      return;
    }

    // A pop: hand focus back to what opened the page, or to the top of the page below.
    const previous = returnFocus.current.get(change.below);
    returnFocus.current.delete(change.below);
    if (below) {
      if (previous instanceof HTMLElement && previous.isConnected && below.contains(previous)) focusSoon(previous);
      else focusPage(below);
    }
    if (change.instant) {
      poppedByFinger.current = null;
      motion.release();
      return;
    }
    const done = () => setState((current) => (current.leaving?.id === change.top ? { ...current, leaving: null } : current));
    if (top && below) motion.run(top, below, 0, { crossfade: prefersReducedMotion(), onDone: done });
    else done();
  }, [state.serial]);

  useEffect(() => () => motion.stop(), [motion]);

  // Going back with a drag from the left edge.
  useEffect(() => {
    const stack = stackRef.current;
    if (!stack) return;
    let gesture: {
      pointer: number;
      x: number;
      y: number;
      target: EventTarget | null;
      engaged: boolean;
      width: number;
      last: { x: number; time: number };
      velocity: number;
    } | null = null;

    const onDown = (event: PointerEvent) => {
      if (event.pointerType === "mouse" || !event.isPrimary || event.button !== 0) return;
      if (!topPage.current?.onBack || motion.busy) return;
      const rect = stack.getBoundingClientRect();
      if (event.clientX - rect.left > EDGE_WIDTH) return;
      const target = event.target as Element | null;
      // The bar keeps its own drag (pulling the sheet down), and fields keep theirs.
      if (target?.closest(".sheet-bar, .sheet-grabber, input, textarea, select, [contenteditable]")) return;
      gesture = {
        pointer: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        target: event.target,
        engaged: false,
        width: rect.width,
        last: { x: event.clientX, time: event.timeStamp },
        velocity: 0,
      };
    };

    const onMove = (event: PointerEvent) => {
      if (!gesture || event.pointerId !== gesture.pointer) return;
      const dx = event.clientX - gesture.x;
      const dy = event.clientY - gesture.y;
      if (!gesture.engaged) {
        // A vertical drag is a scroll and a leftward one isn't going back.
        if ((Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) || dx < -8) {
          gesture = null;
          return;
        }
        if (dx < 8 || dx < Math.abs(dy)) return;
        const top = topPage.current ? pageElement(stack, topPage.current.id) : null;
        const below = top?.previousElementSibling instanceof HTMLElement ? top.previousElementSibling : null;
        if (!top || !below || motion.busy) {
          gesture = null;
          return;
        }
        gesture.engaged = true;
        motion.begin(top, below);
        try {
          stack.setPointerCapture(event.pointerId);
        } catch {
          // Capture is a nicety; the drag works without it.
        }
        // Anything else following this finger (a row's swipe or long press) lets go of it.
        gesture.target?.dispatchEvent(new PointerEvent("pointercancel", { pointerId: event.pointerId, pointerType: event.pointerType, bubbles: true }));
      }
      event.stopPropagation();
      const elapsed = event.timeStamp - gesture.last.time;
      if (elapsed > 0) gesture.velocity = 0.6 * ((event.clientX - gesture.last.x) / elapsed) + 0.4 * gesture.velocity;
      gesture.last = { x: event.clientX, time: event.timeStamp };
      motion.pose(1 - clamp(dx / gesture.width, 0, 1));
    };

    const onUp = (event: PointerEvent) => {
      if (!gesture || event.pointerId !== gesture.pointer) return;
      const finished = gesture;
      gesture = null;
      if (!finished.engaged) return;
      event.stopPropagation();
      swallowNextClick(stack);
      const dx = event.clientX - finished.x;
      // A finger that stopped before lifting has no speed left.
      const velocity = event.timeStamp - finished.last.time > 80 ? 0 : finished.velocity;
      // Halfway across, or a flick to the right, goes back; anything less springs back.
      const goesBack = (dx > finished.width / 2 && velocity > -0.2) || velocity > 0.5;
      const page = topPage.current;
      if (goesBack && page?.onBack) {
        const back = page.onBack;
        motion.settle(0, velocity, finished.width, () => {
          poppedByFinger.current = page.id;
          back();
          // If the sheet chose to stay on this page after all, put it back.
          window.setTimeout(() => {
            if (poppedByFinger.current !== page.id) return;
            poppedByFinger.current = null;
            motion.settle(1, 0, finished.width, () => motion.release());
          }, 200);
        });
      } else {
        motion.settle(1, velocity, finished.width, () => motion.release());
      }
    };

    const onCancel = (event: PointerEvent) => {
      // Ignores the cancel this stack sends to others when it takes over a drag.
      if (!event.isTrusted || !gesture || event.pointerId !== gesture.pointer) return;
      const cancelled = gesture;
      gesture = null;
      if (cancelled.engaged) motion.settle(1, 0, cancelled.width, () => motion.release());
    };

    stack.addEventListener("pointerdown", onDown);
    stack.addEventListener("pointermove", onMove);
    stack.addEventListener("pointerup", onUp);
    stack.addEventListener("pointercancel", onCancel);
    return () => {
      stack.removeEventListener("pointerdown", onDown);
      stack.removeEventListener("pointermove", onMove);
      stack.removeEventListener("pointerup", onUp);
      stack.removeEventListener("pointercancel", onCancel);
    };
  }, [motion]);

  return (
    <div className="nav-stack" ref={stackRef}>
      {rendered.map((page, index) => {
        const isLeaving = page === leaving;
        const isTop = !isLeaving && index === list.length - 1;
        const belowID = isLeaving ? list[list.length - 1]?.id : list[index - 1]?.id;
        return (
          <PageView
            key={page.id}
            page={page}
            covered={!isTop && !isLeaving}
            active={isTop}
            backTitle={belowID !== undefined ? (titles[belowID] ?? "") : null}
            setTitle={setTitle}
          />
        );
      })}
    </div>
  );
}

function PageView({
  page,
  covered,
  active,
  backTitle,
  setTitle,
}: {
  page: NavigationPage;
  covered: boolean;
  active: boolean;
  backTitle: string | null;
  setTitle: (id: string, title: string) => void;
}) {
  const titleID = useId();
  const { id, onBack } = page;
  const reportTitle = useCallback((title: string) => setTitle(id, title), [setTitle, id]);
  const value = useMemo<PageContextValue>(
    () => ({ backTitle, back: active && onBack ? onBack : null, titleID, setTitle: reportTitle }),
    [backTitle, active, onBack, titleID, reportTitle],
  );
  return (
    <section
      className="nav-page"
      data-nav-id={id}
      data-covered={covered ? "" : undefined}
      data-nav-back={onBack ? "" : undefined}
      inert={!active}
      aria-labelledby={titleID}
    >
      <div className="nav-backdrop" aria-hidden="true" />
      <PageContext.Provider value={value}>{page.content}</PageContext.Provider>
      <div className="nav-dim" aria-hidden="true" />
    </section>
  );
}

function pageElement(stack: HTMLElement, id: string): HTMLElement | null {
  for (const child of stack.children) {
    if (child instanceof HTMLElement && child.dataset.navId === id) return child;
  }
  return null;
}

/**
 * Puts focus at the start of a page: its title, so it's announced, or its first control
 * when it has none. The title only takes focus for the moment it's needed, so opening a
 * sheet still starts on its first control.
 */
function focusPage(page: HTMLElement) {
  const title = page.querySelector<HTMLElement>(":scope > .sheet-bar .sheet-title");
  if (title && title.textContent?.trim()) {
    title.tabIndex = -1;
    title.addEventListener("blur", () => title.removeAttribute("tabindex"), { once: true });
    focusSoon(title);
    return;
  }
  const control = page.querySelector<HTMLElement>(FOCUSABLE);
  if (control) focusSoon(control);
}

/**
 * Focuses now, or over the next few frames while a page that was covered becomes visible
 * (with reduced motion, even that change is a very short transition). Stops early if
 * something else has taken focus in the meantime.
 */
function focusSoon(element: HTMLElement, frames = 4) {
  element.focus({ preventScroll: true });
  if (document.activeElement === element || frames === 0) return;
  requestAnimationFrame(() => {
    const active = document.activeElement;
    const free = !active || active === document.body || active.closest("[inert]") !== null;
    if (free && element.isConnected && !element.closest("[inert]")) focusSoon(element, frames - 1);
  });
}

/** The click a drag ends with shouldn't also press what it started on. */
function swallowNextClick(element: HTMLElement) {
  const swallow = (click: Event) => {
    click.stopPropagation();
    click.preventDefault();
  };
  element.addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(() => element.removeEventListener("click", swallow, { capture: true }), 0);
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Reads a timing token from the stylesheet, so the curves live with the other tokens. */
function token(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function milliseconds(value: string, fallback: number): number {
  const number = parseFloat(value);
  if (Number.isNaN(number)) return fallback;
  return value.trim().endsWith("ms") ? number : number * 1000;
}

// MARK: - Motion

/**
 * The parts of two pages that move during a push or pop. The pages themselves stay put:
 * their content slides, with a backdrop behind the incoming page's, while both bars sit
 * above everything and crossfade, as the navigation bar does on iPhone.
 */
interface Parts {
  top: HTMLElement;
  below: HTMLElement;
  /** The incoming page's backdrop and content: everything but its bar. */
  topSlides: HTMLElement[];
  belowSlides: HTMLElement[];
  topBar: HTMLElement | null;
  belowBar: HTMLElement | null;
  topTitle: HTMLElement | null;
  belowTitle: HTMLElement | null;
  dim: HTMLElement | null;
  width: number;
}

type Pose = [HTMLElement | null, Keyframe][];

const fade = (value: number) => String(Math.round(clamp(value, 0, 1) * 1000) / 1000);
const shift = (x: number) => `translate3d(${Math.round(x * 100) / 100}px, 0, 0)`;

/** Where everything sits when the top page is `p` of the way in (1 is fully in). */
function pose(parts: Parts, p: number, crossfade: boolean): Pose {
  if (crossfade) {
    return [
      ...parts.topSlides.map((element): Pose[number] => [element, { opacity: fade(p) }]),
      [parts.topBar, { opacity: fade(p) }],
      [parts.belowBar, { opacity: fade(1 - p) }],
    ];
  }
  const width = parts.width;
  const incoming = { transform: shift((1 - p) * width) };
  const outgoing = { transform: shift(-p * width * PARALLAX) };
  return [
    ...parts.topSlides.map((element): Pose[number] => [element, incoming]),
    ...parts.belowSlides.map((element): Pose[number] => [element, outgoing]),
    // The outgoing bar is gone before the incoming one shows much, so titles never stack.
    [parts.topBar, { opacity: fade((p - 0.35) / 0.65) }],
    [parts.topTitle, { transform: shift((1 - p) * width * TITLE_SHIFT) }],
    [parts.belowBar, { opacity: fade(1 - p / 0.45) }],
    [parts.belowTitle, { transform: shift(-p * width * TITLE_SHIFT) }],
    [parts.dim, { opacity: fade(p) }],
  ];
}

/** A page's content without its bar and the stack's own layers. */
function slides(page: HTMLElement): HTMLElement[] {
  return [...page.children].filter((child): child is HTMLElement => child instanceof HTMLElement && !child.matches(".sheet-bar, .nav-backdrop, .nav-dim"));
}

/**
 * Moves two pages against each other: animated for a push or pop, or set directly while a
 * finger drags. Only transform and opacity change, so it stays smooth.
 */
class StackMotion {
  private parts: Parts | null = null;
  /** The stack the pages are in, marked busy while they animate. */
  private stack: HTMLElement | null = null;
  private crossfade = false;
  private progress = 1;
  private animations: Animation[] = [];
  private running: { from: number; to: number } | null = null;

  /** True while a push or pop is animating on its own. */
  get busy(): boolean {
    return this.running !== null;
  }

  /** Gets two pages ready to move: the one below shows, and the incoming one gets its backdrop. */
  begin(top: HTMLElement, below: HTMLElement, crossfade = false) {
    if (this.parts && (this.parts.top !== top || this.parts.below !== below)) this.release();
    this.stopAnimations();
    const bar = (page: HTMLElement) => page.querySelector<HTMLElement>(":scope > .sheet-bar");
    const topBar = bar(top);
    const belowBar = bar(below);
    const backdrop = top.querySelector<HTMLElement>(":scope > .nav-backdrop");
    this.parts = {
      top,
      below,
      topSlides: [...(backdrop ? [backdrop] : []), ...slides(top)],
      belowSlides: slides(below),
      topBar,
      belowBar,
      topTitle: topBar?.querySelector<HTMLElement>(".sheet-title") ?? null,
      belowTitle: belowBar?.querySelector<HTMLElement>(".sheet-title") ?? null,
      dim: below.querySelector<HTMLElement>(":scope > .nav-dim"),
      width: top.getBoundingClientRect().width,
    };
    this.stack = top.parentElement;
    this.crossfade = crossfade;
    top.dataset.navMoving = "top";
    below.dataset.navMoving = "below";
    below.style.visibility = "visible";
  }

  /** Sets where the pages sit right now, for a finger that's dragging. */
  pose(p: number) {
    if (!this.parts) return;
    this.progress = p;
    for (const [element, style] of pose(this.parts, p, this.crossfade)) {
      if (!element) continue;
      element.style.transform = (style.transform as string | undefined) ?? "";
      element.style.opacity = (style.opacity as string | undefined) ?? "";
    }
  }

  /**
   * Animates a push (to 1) or pop (to 0). A transition that's still running between the
   * same two pages turns around from where it is instead of starting over.
   */
  run(top: HTMLElement, below: HTMLElement, to: number, { crossfade = false, onDone }: { crossfade?: boolean; onDone?: () => void } = {}) {
    const samePages = this.parts?.top === top && this.parts.below === below;
    let from = to === 1 ? 0 : 1;
    if (samePages && this.running) from = this.currentProgress();
    else if (samePages) from = this.progress;
    this.begin(top, below, crossfade);
    this.pose(from);
    const duration = crossfade ? milliseconds(token("--nav-fade-duration", "0.2s"), 200) : milliseconds(token("--nav-duration", "0.5s"), 500);
    const easing = crossfade ? "ease" : token("--nav-ease", "cubic-bezier(0.32, 0.72, 0, 1)");
    this.animate(from, to, duration * Math.max(0.35, Math.abs(to - from)), easing, onDone);
  }

  /** Finishes a drag: on to `to`, at a pace that carries on from the finger's speed. */
  settle(to: number, velocity: number, width: number, onDone: () => void) {
    if (!this.parts) {
      onDone();
      return;
    }
    const from = this.progress;
    const distance = Math.abs(to - from) * width;
    const speed = Math.max(Math.abs(velocity), 1);
    const duration = clamp(distance / speed, 140, 380);
    this.animate(from, to, duration, token("--nav-settle-ease", "cubic-bezier(0.25, 0.8, 0.25, 1)"), onDone);
  }

  /** Puts both pages back at rest and forgets them. */
  release() {
    this.stopAnimations();
    const parts = this.parts;
    this.parts = null;
    this.progress = 1;
    if (!parts) return;
    clearStyles(parts, true);
  }

  /** Stops everything, for when the stack goes away. */
  stop() {
    this.stopAnimations();
    this.parts = null;
  }

  private animate(from: number, to: number, duration: number, easing: string, onDone?: () => void) {
    const parts = this.parts;
    if (!parts) return;
    this.stopAnimations();
    const steps = 9;
    const frames = new Map<HTMLElement, Keyframe[]>();
    for (let step = 0; step < steps; step++) {
      const offset = step / (steps - 1);
      for (const [element, style] of pose(parts, from + (to - from) * offset, this.crossfade)) {
        if (!element) continue;
        const list = frames.get(element) ?? [];
        list.push({ ...style, offset });
        frames.set(element, list);
      }
    }
    this.running = { from, to };
    // Taps wait for the pages to settle, so a quick second tap can't land on the page below.
    this.stack?.setAttribute("data-nav-busy", "");
    this.animations = [...frames].map(([element, keyframes]) => element.animate(keyframes, { duration, easing, fill: "both" }));
    const first = this.animations[0];
    if (!first) {
      this.running = null;
      onDone?.();
      return;
    }
    first.onfinish = () => {
      if (this.animations[0] !== first) return;
      this.running = null;
      // Keep the end pose without the animations, then let whoever asked carry on.
      this.pose(to);
      this.stopAnimations();
      if (to === 1 && !onDone) this.release();
      if (to === 0) this.releaseBelow();
      onDone?.();
    };
  }

  /** The page below is the top page now; the one that left keeps its place off to the side. */
  private releaseBelow() {
    if (this.parts) clearStyles(this.parts, false);
  }

  private currentProgress(): number {
    const running = this.running;
    const timing = this.animations[0]?.effect?.getComputedTiming();
    if (!running || !timing || timing.progress == null) return this.progress;
    return running.from + (running.to - running.from) * timing.progress;
  }

  private stopAnimations() {
    for (const animation of this.animations) {
      animation.onfinish = null;
      animation.cancel();
    }
    this.animations = [];
    this.running = null;
    this.stack?.removeAttribute("data-nav-busy");
  }
}

/** Clears what a transition set on the page below, and on the incoming page too unless it's leaving. */
function clearStyles(parts: Parts, includingTop: boolean) {
  const elements = [...parts.belowSlides, parts.belowBar, parts.belowTitle, parts.dim];
  if (includingTop) elements.push(...parts.topSlides, parts.topBar, parts.topTitle);
  for (const element of elements) {
    if (!element) continue;
    element.style.transform = "";
    element.style.opacity = "";
  }
  delete parts.below.dataset.navMoving;
  if (includingTop) {
    delete parts.top.dataset.navMoving;
    parts.below.style.visibility = "";
  }
}
