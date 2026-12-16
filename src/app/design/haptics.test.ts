import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The tests run without a browser, so each one builds just enough of one to see which
// way `haptic()` goes, then loads a fresh copy of the module.

class FakeElement {
  attributes = new Map<string, string>();
  children: FakeElement[] = [];
  style: Record<string, string> = {};
  isConnected = false;
  clicks = 0;
  type = "";
  tabIndex = 0;
  constructor(public tagName: string) {}
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  append(child: FakeElement) {
    this.children.push(child);
    child.isConnected = true;
  }
  click() {
    this.clicks++;
  }
  focus() {
    fakeDocument.activeElement = this;
  }
}

const fakeDocument = {
  head: new FakeElement("head"),
  activeElement: null as FakeElement | null,
  createElement: (tag: string) => new FakeElement(tag),
};

function browser({ coarse = true, switches = false, vibrate }: { coarse?: boolean; switches?: boolean; vibrate?: (pattern: number) => boolean }) {
  fakeDocument.head = new FakeElement("head");
  fakeDocument.head.isConnected = true;
  fakeDocument.activeElement = null;
  vi.stubGlobal("window", { matchMedia: (query: string) => ({ matches: coarse && query === "(pointer: coarse)" }) });
  vi.stubGlobal("document", fakeDocument);
  vi.stubGlobal("HTMLElement", FakeElement);
  vi.stubGlobal("HTMLInputElement", class extends FakeElement {});
  if (switches) Object.defineProperty(HTMLInputElement.prototype, "switch", { value: false, configurable: true });
  vi.stubGlobal("navigator", { vibrate, userActivation: { hasBeenActive: true } });
}

async function load() {
  vi.resetModules();
  return import("./haptics");
}

describe("haptic", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["performance"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("does nothing, and doesn't throw, outside a browser", async () => {
    vi.stubGlobal("window", undefined);
    const { haptic, selectionHaptic } = await load();
    expect(() => {
      haptic();
      selectionHaptic();
    }).not.toThrow();
  });

  it("vibrates briefly where it can, but not in a quick burst", async () => {
    const vibrate = vi.fn(() => true);
    browser({ vibrate });
    const { haptic } = await load();
    haptic();
    haptic();
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledWith(10);
    vi.advanceTimersByTime(60);
    haptic();
    expect(vibrate).toHaveBeenCalledTimes(2);
  });

  it("waits for the first tap before vibrating", async () => {
    const vibrate = vi.fn(() => true);
    browser({ vibrate });
    vi.stubGlobal("navigator", { vibrate, userActivation: { hasBeenActive: false } });
    const { haptic } = await load();
    haptic();
    expect(vibrate).not.toHaveBeenCalled();
  });

  it("flips one hidden switch on iPhone, and leaves focus where it was", async () => {
    browser({ switches: true });
    const field = new FakeElement("input");
    fakeDocument.activeElement = field;
    const { haptic, supportsSwitch } = await load();
    expect(supportsSwitch()).toBe(true);
    haptic();
    vi.advanceTimersByTime(60);
    haptic();
    expect(fakeDocument.head.children).toHaveLength(1);
    const label = fakeDocument.head.children[0];
    expect(label.tagName).toBe("label");
    expect(label.style.display).toBe("none");
    expect(label.attributes.get("aria-hidden")).toBe("true");
    expect(label.children[0].attributes.has("switch")).toBe(true);
    expect(label.clicks).toBe(2);
    expect(fakeDocument.activeElement).toBe(field);
  });

  it("stays still with a mouse or trackpad", async () => {
    const vibrate = vi.fn(() => true);
    browser({ coarse: false, vibrate });
    const { haptic } = await load();
    haptic();
    expect(vibrate).not.toHaveBeenCalled();
  });

  it("never lets a failure reach the control that asked", async () => {
    browser({
      vibrate: () => {
        throw new Error("not allowed");
      },
    });
    const { haptic } = await load();
    expect(() => haptic()).not.toThrow();
  });
});
