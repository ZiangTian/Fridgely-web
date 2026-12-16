import { expect, test, type Locator, type Page } from "@playwright/test";

// The system-style controls: the search field's Cancel, the sliding segmented thumb, the
// stepper that repeats while held, and the haptic tick they ask for.

async function launch(page: Page, tab = "today") {
  await page.goto(`/?memory=1&sample=1&now=2026-12-16#${tab}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

const topSheet = (page: Page) => page.locator("dialog[open]").last();

/** An element's box, once it has stopped moving (springs settle slowly near the end). */
async function settledBox(locator: Locator) {
  let last: { x: number; y: number; width: number; height: number } | null = null;
  let still = 0;
  for (let i = 0; i < 60 && still < 3; i++) {
    const box = await locator.boundingBox();
    if (!box) throw new Error("not visible");
    still = last && Math.abs(box.x - last.x) < 0.25 && Math.abs(box.y - last.y) < 0.25 ? still + 1 : 0;
    last = box;
    await locator.page().waitForTimeout(80);
  }
  if (!last) throw new Error("not visible");
  return last;
}

async function settledCenter(locator: Locator) {
  const box = await settledBox(locator);
  return box.x + box.width / 2;
}

test("the search field shows Cancel while in use, and Cancel clears it and puts it away", async ({ page }) => {
  await launch(page, "fridge");
  const field = page.getByRole("searchbox", { name: "Search your kitchen" });
  const cancel = page.getByRole("button", { name: "Cancel" });
  await expect(cancel).toBeHidden();

  await field.click();
  await expect(cancel).toBeVisible();
  await field.fill("fet");
  await expect(page.getByRole("button", { name: /^Feta/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Mushroom/ })).toHaveCount(0);

  // The clear button empties the field and leaves the keyboard up.
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();

  await field.fill("mush");
  await cancel.click();
  await expect(field).toHaveValue("");
  await expect(field).not.toBeFocused();
  await expect(cancel).toBeHidden();
  await expect(page.getByRole("button", { name: /^Mushroom/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Feta/ })).toBeVisible();
});

test("the segmented thumb slides to the chosen option, and can be dragged there", async ({ page }) => {
  await launch(page);
  const group = page.getByRole("radiogroup", { name: "Cooking" });
  const thumb = group.locator(".segmented-thumb");
  const single = group.locator(".segment", { hasText: "Single meal" });
  const prep = group.locator(".segment", { hasText: "Meal prep" });

  await expect(group.getByRole("radio", { name: "Single meal" })).toBeChecked();
  expect(Math.abs((await settledCenter(thumb)) - (await settledCenter(single)))).toBeLessThan(2);

  await prep.click();
  await expect(group.getByRole("radio", { name: "Meal prep" })).toBeChecked();
  expect(Math.abs((await settledCenter(thumb)) - (await settledCenter(prep)))).toBeLessThan(2);

  // Pick up the thumb and drag it back to the first option.
  const from = await settledBox(prep);
  const to = await settledBox(single);
  const y = from.y + from.height / 2;
  await page.mouse.move(from.x + from.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, y, { steps: 8 });
  await page.mouse.up();
  await expect(group.getByRole("radio", { name: "Single meal" })).toBeChecked();
  await expect(page.getByText("Keeps in", { exact: true })).toHaveCount(0);
  expect(Math.abs((await settledCenter(thumb)) - (await settledCenter(single)))).toBeLessThan(2);
});

test("arrow keys move between segments", async ({ page }) => {
  await launch(page);
  const group = page.getByRole("radiogroup", { name: "Cooking" });
  await group.getByRole("radio", { name: "Single meal" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(group.getByRole("radio", { name: "Meal prep" })).toBeChecked();
  await expect(page.getByText("Keeps in", { exact: true })).toBeVisible();
});

test("holding a stepper button keeps stepping, and a tap steps once", async ({ page }) => {
  await launch(page);
  await page.locator(".recipe-row").first().click();
  const sheet = topSheet(page);
  await expect(sheet.getByText("1 serving", { exact: true })).toBeVisible();

  const more = sheet.getByRole("button", { name: "More: Servings" });
  const box = await settledBox(more);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1100);
  await page.mouse.up();
  const held = Number((await sheet.locator(".stepper-label").first().textContent())?.match(/\d+/)?.[0]);
  expect(held).toBeGreaterThan(3);

  // Letting go doesn't add one more, and a tap adds exactly one.
  await page.waitForTimeout(300);
  await expect(sheet.getByText(`${held} servings`, { exact: true })).toBeVisible();
  await sheet.getByRole("button", { name: "Fewer: Servings" }).click();
  await expect(sheet.getByText(`${held - 1} servings`, { exact: true })).toBeVisible();
});

test("a stepper stops at its end, and that end can't be pressed", async ({ page }) => {
  await launch(page);
  await page.locator(".recipe-row").first().click();
  const fewer = topSheet(page).getByRole("button", { name: "Fewer: Servings" });
  await expect(fewer).toBeDisabled();
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("switches, segments and steppers ask for a haptic tick", async ({ page }) => {
    // Counts both kinds of tick: a vibration, or a flip of the hidden switch Safari plays one for.
    await page.addInitScript(() => {
      const counter = window as unknown as { ticks: number };
      counter.ticks = 0;
      Object.defineProperty(navigator, "vibrate", { configurable: true, value: () => ++counter.ticks > 0 });
      document.addEventListener(
        "click",
        (event) => {
          if (event.target instanceof HTMLLabelElement && event.target.parentElement === document.head) counter.ticks++;
        },
        true,
      );
    });
    await launch(page);
    const ticks = () => page.evaluate(() => (window as unknown as { ticks: number }).ticks);

    await page.getByRole("radiogroup", { name: "Cooking" }).locator(".segment", { hasText: "Meal prep" }).tap();
    await expect.poll(ticks).toBe(1);

    await page.waitForTimeout(100);
    await page.getByRole("button", { name: "More: Meals" }).tap();
    await expect.poll(ticks).toBe(2);

    await page.getByRole("tab", { name: "Fridge" }).tap();
    await page.getByRole("button", { name: /^Feta/ }).tap();
    await page.waitForTimeout(100);
    const opened = topSheet(page).getByRole("switch", { name: "Opened" });
    await opened.tap();
    await expect(opened).toBeChecked();
    // Where the switch is a native one, Safari plays the tick itself.
    const native = (await opened.getAttribute("switch")) !== null;
    await expect.poll(ticks).toBe(native ? 2 : 3);
  });
});
