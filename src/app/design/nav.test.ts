import { describe, expect, it } from "vitest";
import { stackChange } from "./nav";

describe("stackChange", () => {
  it("sees one page added on top as a push", () => {
    expect(stackChange(["main"], ["main", "staples"])).toBe("push");
    expect(stackChange(["main", "edit"], ["main", "edit", "more"])).toBe("push");
  });

  it("sees the top page taken off as a pop", () => {
    expect(stackChange(["main", "staples"], ["main"])).toBe("pop");
  });

  it("doesn't animate anything else", () => {
    expect(stackChange(["main"], ["main"])).toBeNull();
    expect(stackChange(["main", "staples"], ["main", "summary"])).toBeNull();
    expect(stackChange(["gone"], ["checklist"])).toBeNull();
    expect(stackChange(["main"], ["other", "staples"])).toBeNull();
    expect(stackChange(["main", "a", "b"], ["main"])).toBeNull();
    expect(stackChange([], ["main"])).toBeNull();
  });
});
