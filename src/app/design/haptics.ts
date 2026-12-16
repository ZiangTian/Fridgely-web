/**
 * A light tap of the phone's haptics, for moments like a switch flipping or a segment
 * snapping into place.
 *
 * Best effort only: browsers have no haptics API on iPhone. Safari on iOS 18 and later
 * plays the system tick when a switch (`<input type="checkbox" switch>`) is toggled, so
 * on iPhone this toggles a hidden one. Where `navigator.vibrate` exists (Android) it
 * vibrates briefly instead. Everywhere else it does nothing. It never throws, never
 * moves focus and never scrolls, so it's safe to call from any event handler. It works
 * best when called straight from a tap or key press, while the browser still counts
 * the user as interacting.
 */
export function haptic(): void {
  try {
    if (typeof window === "undefined" || !touchScreen()) return;
    const now = performance.now();
    // A burst of calls (a held stepper, say) still feels like separate ticks, not a buzz.
    if (now - lastTick < MIN_GAP) return;
    lastTick = now;

    if (supportsSwitch()) {
      toggleHiddenSwitch();
    } else if (typeof navigator.vibrate === "function") {
      // Chrome refuses, with a console warning, until the page has been tapped.
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
      navigator.vibrate(10);
    }
  } catch {
    // Haptics are a nicety; never let them break the control that asked for one.
  }
}

/** The tick for moving between choices, like a segmented control or a picker. */
export function selectionHaptic(): void {
  haptic();
}

/**
 * True where checkboxes can be native switches (Safari 17.4 and later). Toggling one of
 * those plays the haptic by itself, so controls built on one shouldn't call `haptic()`
 * as well.
 */
export function supportsSwitch(): boolean {
  if (switchSupport === null) {
    try {
      switchSupport = typeof HTMLInputElement !== "undefined" && "switch" in HTMLInputElement.prototype;
    } catch {
      switchSupport = false;
    }
  }
  return switchSupport;
}

const MIN_GAP = 45;
let lastTick = -Infinity;
let switchSupport: boolean | null = null;
let hiddenLabel: HTMLLabelElement | null = null;

function touchScreen(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
}

/** A switch nobody sees, kept in the document head and flipped through its label. */
function toggleHiddenSwitch() {
  if (!hiddenLabel || !hiddenLabel.isConnected) {
    const label = document.createElement("label");
    label.setAttribute("aria-hidden", "true");
    label.style.display = "none";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("switch", "");
    input.tabIndex = -1;
    label.append(input);
    document.head.append(label);
    hiddenLabel = label;
  }
  const focused = document.activeElement;
  hiddenLabel.click();
  // Clicking a label can hand focus to its control in some browsers; give it back.
  if (focused instanceof HTMLElement && document.activeElement !== focused) {
    focused.focus({ preventScroll: true });
  }
}
