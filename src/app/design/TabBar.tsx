import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { selectionHaptic } from "./haptics";
import { Icon, type IconName } from "./Icon";

export interface TabItem<T extends string> {
  id: T;
  title: string;
  icon: IconName;
}

/** A damped spring with a little bounce, sampled for the pill's travel. */
const SPRING =
  "linear(0, 0.071, 0.234, 0.432, 0.625, 0.79, 0.917, 1.003, 1.055, 1.079, 1.083, 1.075, 1.06, 1.043, 1.028, 1.015, 1.005, 0.998, 0.995, 0.993, 0.993, 0.994, 0.995, 0.997, 1)";
const SPRING_FALLBACK = "cubic-bezier(0.3, 1.3, 0.5, 1)";
/** How much the pill swells into a drop while it travels or is dragged. */
const LIFT = { x: 1.14, y: 1.3 };

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** The floating bar; from 900px the tabs are a sidebar and the pill isn't used. */
const floating = () => typeof window !== "undefined" && window.matchMedia("(max-width: 899px)").matches;

function animate(element: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation | null {
  if (typeof element.animate !== "function") return null;
  try {
    return element.animate(keyframes, options);
  } catch {
    // Browsers without linear() easing.
    return element.animate(keyframes, { ...options, easing: SPRING_FALLBACK });
  }
}

/**
 * The floating tab bar. The selected tab sits in a glass pill that springs to the next
 * tab, swelling into a clear drop on the way that magnifies the tabs it passes, like the
 * tab bar on iOS. Press and drag along the bar to scrub between tabs; letting go picks
 * the one under the drop.
 */
export function TabBar<T extends string>({ tabs, selected, onSelect }: { tabs: TabItem<T>[]; selected: T; onSelect: (id: T) => void }) {
  const barRef = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const restingIndex = useRef(-1);
  const frame = useRef(0);
  const drag = useRef<{ pointer: number; startX: number; active: boolean; index: number; grab: number } | null>(null);
  const selectedIndex = Math.max(0, tabs.findIndex((tab) => tab.id === selected));

  const slot = useCallback((index: number) => {
    const tab = tabRefs.current[index];
    return tab ? { x: tab.offsetLeft, width: tab.offsetWidth } : { x: 0, width: 0 };
  }, []);

  /** Where the pill is drawn right now, mid-animation included. */
  const currentX = () => {
    const pill = pillRef.current;
    if (!pill) return 0;
    const value = parseFloat(getComputedStyle(pill).translate);
    return Number.isFinite(value) ? value : 0;
  };

  const rest = (index: number) => {
    const pill = pillRef.current;
    if (!pill) return;
    const { x, width } = slot(index);
    pill.style.width = `${width}px`;
    pill.style.translate = `${x}px 0`;
  };

  /** Magnifies the tabs under the drop, more the closer they are and the more it's lifted. */
  const updateLens = useCallback(() => {
    const pill = pillRef.current;
    if (!pill) return;
    const box = pill.getBoundingClientRect();
    const scaleY = parseFloat(getComputedStyle(pill).scale.split(" ")[1] ?? getComputedStyle(pill).scale) || 1;
    const lift = Math.max(0, Math.min(1, (scaleY - 1) / (LIFT.y - 1)));
    const center = box.left + box.width / 2;
    for (const tab of tabRefs.current) {
      if (!tab) continue;
      const rect = tab.getBoundingClientRect();
      const nearness = Math.max(0, 1 - Math.abs(rect.left + rect.width / 2 - center) / rect.width);
      tab.style.setProperty("--lens", (nearness * lift).toFixed(3));
    }
  }, []);

  /** Keeps the lens in step with the pill while it moves. */
  const followPill = useCallback(() => {
    cancelAnimationFrame(frame.current);
    const tick = () => {
      updateLens();
      const pill = pillRef.current;
      if (pill && (pill.getAnimations().length > 0 || drag.current?.active || pill.classList.contains("is-lifted"))) {
        frame.current = requestAnimationFrame(tick);
      } else {
        for (const tab of tabRefs.current) tab?.style.setProperty("--lens", "0");
      }
    };
    frame.current = requestAnimationFrame(tick);
  }, [updateLens]);

  /** Springs the pill from where it is to a tab, swelling on the way unless it's already lifted. */
  const travel = useCallback(
    (index: number, options: { fromLifted?: boolean } = {}) => {
      const pill = pillRef.current;
      if (!pill) return;
      const from = currentX();
      const fromWidth = pill.getBoundingClientRect().width / (parseFloat(getComputedStyle(pill).scale) || 1);
      pill.getAnimations().forEach((animation) => animation.cancel());
      rest(index);
      restingIndex.current = index;
      const { x, width } = slot(index);
      if (reducedMotion()) {
        animate(pill, [{ translate: `${from}px 0`, width: `${fromWidth}px` }, { translate: `${x}px 0`, width: `${width}px` }], { duration: 180, easing: "ease-out" });
        return;
      }
      animate(pill, [{ translate: `${from}px 0` }, { translate: `${x}px 0` }], { duration: 620, easing: SPRING });
      const lifted = `${LIFT.x} ${LIFT.y}`;
      const swell = options.fromLifted
        ? [{ scale: lifted }, { scale: "1 1" }]
        : [{ scale: "1 1" }, { scale: lifted, offset: 0.3 }, { scale: "1 1" }];
      pill.classList.add("is-lifted");
      const animation = animate(pill, swell, { duration: options.fromLifted ? 420 : 560, easing: "ease-out" });
      const settle = () => pill.classList.remove("is-lifted");
      if (animation) animation.finished.then(settle, settle);
      else settle();
      followPill();
    },
    [followPill, slot],
  );

  // First placement, and keeping the pill on its tab when the bar changes size.
  useLayoutEffect(() => {
    rest(selectedIndex);
    restingIndex.current = selectedIndex;
    const bar = barRef.current;
    if (!bar || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (!drag.current?.active && pillRef.current?.getAnimations().length === 0) rest(restingIndex.current);
    });
    observer.observe(bar);
    return () => observer.disconnect();
    // Placement on later changes is handled below.
  }, []);

  // A new selection (a tap, the keyboard, or the address) sends the pill on its way.
  useLayoutEffect(() => {
    if (restingIndex.current === -1 || restingIndex.current === selectedIndex) return;
    travel(selectedIndex);
  }, [selectedIndex, travel]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  // MARK: Scrubbing

  const pointToIndex = (pillX: number, width: number) => {
    let best = 0;
    let bestDistance = Infinity;
    tabRefs.current.forEach((tab, index) => {
      if (!tab) return;
      const distance = Math.abs(tab.offsetLeft + tab.offsetWidth / 2 - (pillX + width / 2));
      if (distance < bestDistance) [best, bestDistance] = [index, distance];
    });
    return best;
  };

  const onPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (!floating() || event.button !== 0 || reducedMotion()) return;
    const { x, width } = slot(restingIndex.current);
    const barLeft = barRef.current?.getBoundingClientRect().left ?? 0;
    // Grabbing the pill itself keeps the finger where it took hold; anywhere else centres it.
    const local = event.clientX - barLeft;
    const grab = local >= x && local <= x + width ? local - x : width / 2;
    drag.current = { pointer: event.pointerId, startX: event.clientX, active: false, index: restingIndex.current, grab };
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const state = drag.current;
    const pill = pillRef.current;
    const bar = barRef.current;
    if (!state || event.pointerId !== state.pointer || !pill || !bar) return;
    if (!state.active) {
      if (Math.abs(event.clientX - state.startX) < 8) return;
      state.active = true;
      bar.setPointerCapture(event.pointerId);
      pill.getAnimations().forEach((animation) => animation.cancel());
      pill.classList.add("is-lifted", "is-dragging");
      followPill();
    }
    const width = pill.offsetWidth;
    const first = slot(0).x;
    const last = slot(tabs.length - 1).x;
    const x = Math.max(first - 6, Math.min(last + 6, event.clientX - bar.getBoundingClientRect().left - state.grab));
    pill.style.translate = `${x}px 0`;
    const index = pointToIndex(x, width);
    if (index !== state.index) {
      state.index = index;
      selectionHaptic();
    }
  };

  const endDrag = (event: PointerEvent<HTMLElement>, cancelled: boolean) => {
    const state = drag.current;
    const pill = pillRef.current;
    if (!state || event.pointerId !== state.pointer) return;
    drag.current = null;
    if (!state.active || !pill) return;
    pill.classList.remove("is-dragging");
    const index = cancelled ? restingIndex.current : pointToIndex(currentX(), pill.offsetWidth);
    // The click that ends a drag shouldn't also press the tab it ended on.
    const swallow = (click: Event) => {
      click.stopPropagation();
      click.preventDefault();
    };
    barRef.current?.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => barRef.current?.removeEventListener("click", swallow, { capture: true }), 0);
    travel(index, { fromLifted: true });
    if (tabs[index] && tabs[index].id !== selected) onSelect(tabs[index].id);
  };

  // Arrow keys move between tabs, as in any tab list.
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (selectedIndex + step + tabs.length) % tabs.length;
    onSelect(tabs[next].id);
    tabRefs.current[next]?.focus();
  };

  return (
    <nav
      ref={barRef}
      className="tabbar"
      role="tablist"
      aria-label="Fridgely"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => endDrag(event, false)}
      onPointerCancel={(event) => endDrag(event, true)}
      onKeyDown={onKeyDown}
    >
      <div className="brand" aria-hidden="true">
        <img src="./icons/icon-192.png" alt="" />
        Fridgely
      </div>
      <span className="tab-indicator" ref={pillRef} aria-hidden="true" />
      {tabs.map((tab, index) => (
        <button
          key={tab.id}
          ref={(element) => {
            tabRefs.current[index] = element;
          }}
          type="button"
          role="tab"
          id={`tab-${tab.id}`}
          aria-selected={tab.id === selected}
          aria-controls={`panel-${tab.id}`}
          tabIndex={tab.id === selected ? 0 : -1}
          className="tab"
          onClick={() => onSelect(tab.id)}
        >
          <Icon name={tab.icon} size={22} />
          <span>{tab.title}</span>
        </button>
      ))}
    </nav>
  );
}
