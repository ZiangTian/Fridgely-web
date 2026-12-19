import { expect, test, type Locator, type Page } from "@playwright/test";

/** Opens the app on a fresh in-memory kitchen, pinned to a known day. */
async function launch(page: Page, { samples = true, tab = "today", memory = true }: { samples?: boolean; tab?: string; memory?: boolean } = {}) {
  const params = new URLSearchParams({ now: "2026-12-16" });
  if (memory) params.set("memory", "1");
  if (samples) params.set("sample", "1");
  await page.goto(`/?${params}#${tab}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

/** The sheet on top. */
const topSheet = (page: Page) => page.locator("dialog[open]").last();

/** Drags a row sideways with the mouse, like a swipe. */
async function swipe(page: Page, row: Locator, distance: number) {
  const box = await row.boundingBox();
  if (!box) throw new Error("row not visible");
  const y = box.y + box.height / 2;
  const startX = distance > 0 ? box.x + 30 : box.x + box.width - 30;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  for (let step = 1; step <= 12; step++) await page.mouse.move(startX + (distance * step) / 12, y);
  await page.mouse.up();
}

test("typing a name and pressing return adds it; the sheet stays open for the next one", async ({ page }) => {
  await launch(page, { samples: false });
  await page.getByRole("button", { name: "Add groceries" }).click();
  const field = topSheet(page).getByRole("textbox", { name: "Add food" });
  await field.fill("spi");
  await field.press("Enter");
  await expect(topSheet(page).getByText("Spinach", { exact: true })).toBeVisible();
  await expect(field).toBeFocused();
  await field.fill("Kimchi");
  await field.press("Enter");
  await expect(topSheet(page).getByText("Kimchi", { exact: true })).toBeVisible();
  await topSheet(page).getByRole("button", { name: "Done" }).click();
  await page.getByRole("tab", { name: "Fridge" }).click();
  await expect(page.getByText("2 items")).toBeVisible();
});

test("swiping right marks an item as used, and Undo puts it back", async ({ page }) => {
  await launch(page);
  const row = page.getByRole("button", { name: /^Spinach(?! and)/ }).first();
  await swipe(page, row, 280);
  await expect(page.getByRole("status")).toHaveText(/Spinach used up/);
  await expect(page.getByRole("button", { name: /^Spinach(?! and)/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: /^Spinach(?! and)/ }).first()).toBeVisible();
});

test("the context menu offers the same actions as swiping", async ({ page }) => {
  await launch(page, { tab: "fridge" });
  await page.getByRole("button", { name: /^Mushroom/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Tossed" }).click();
  await expect(page.getByRole("status")).toHaveText(/Mushroom removed/);
  await expect(page.getByText("11 items")).toBeVisible();
});

test("the shopping list warns before you buy something you already have", async ({ page }) => {
  await launch(page, { tab: "shop" });
  await page.getByRole("textbox", { name: "Add to the list" }).fill("feta");
  await expect(page.getByText(/You have feta, use by ~/)).toBeVisible();
});

test("running low and checking off items both work, and bought items go into the kitchen", async ({ page }) => {
  await launch(page, { tab: "shop" });
  await page.getByRole("button", { name: "Add Garlic to the list" }).click();
  await expect(page.getByRole("checkbox", { name: "Garlic" })).toBeVisible();
  await page.getByRole("checkbox", { name: "Lemons" }).click();
  await expect(page.getByText("In the cart")).toBeVisible();
  await page.getByRole("button", { name: "Put 1 item away" }).click();
  await topSheet(page).getByRole("button", { name: "Add 1" }).click();
  await expect(page.getByRole("status")).toHaveText(/1 item put away/);
  await expect(page.getByRole("checkbox", { name: "Lemons" })).toHaveCount(0);
});

test('"3 apples" lands on the list as three, and the details show it', async ({ page }) => {
  await launch(page, { tab: "shop" });
  const field = page.getByRole("textbox", { name: "Add to the list" });
  await field.fill("3 apples");
  await field.press("Enter");
  const row = page.locator(".shopping-row", { hasText: "Apples" });
  await expect(row.locator(".shopping-amount")).toHaveText("3");
  await row.getByRole("button", { name: /Edit how much/ }).click();
  await expect(topSheet(page).getByRole("textbox", { name: "How many?" })).toHaveValue("3");
});

test("the recipe sheet can cook for more people, rescaling as it goes", async ({ page }) => {
  await launch(page);
  await page.locator(".recipe-row").first().click();
  await expect(topSheet(page).getByText("1 serving", { exact: true })).toBeVisible();
  await topSheet(page).getByRole("button", { name: "More: Servings" }).click();
  await expect(topSheet(page).getByText("2 servings", { exact: true })).toBeVisible();
});

test("the meal prep switch is right on Today and shows its options", async ({ page }) => {
  await launch(page);
  await page.getByText("Meal prep", { exact: true }).click();
  await expect(page.getByText("Keeps in", { exact: true })).toBeVisible();
  await expect(page.getByText("Meal prep ideas")).toBeVisible();
});

test('"See all" opens the full recipe list', async ({ page }) => {
  await launch(page);
  await page.getByRole("button", { name: /See all \d+ recipes/ }).click();
  await expect(topSheet(page).getByRole("heading", { name: "Recipes" })).toBeVisible();
});

test("a food's icon can be changed, and the choice sticks", async ({ page }) => {
  await launch(page, { tab: "fridge" });
  await page.getByRole("button", { name: /^Feta/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Change icon" }).click();
  await topSheet(page).getByRole("button", { name: "🥨" }).click();
  await expect(page.getByRole("button", { name: /^Feta/ }).locator(".emoji")).toHaveText("🥨");
  await page.getByRole("tab", { name: "Today" }).click();
  await page.getByRole("tab", { name: "Fridge" }).click();
  await expect(page.getByRole("button", { name: /^Feta/ }).locator(".emoji")).toHaveText("🥨");
});

test("a recipe typed in by hand lands in the collection", async ({ page }) => {
  await launch(page, { tab: "recipes" });
  await page.getByRole("button", { name: "Add recipe" }).click();
  await page.getByRole("menuitem", { name: "Type it in" }).click();
  await topSheet(page).getByRole("textbox", { name: "Title" }).fill("Feta toast");
  await topSheet(page).getByRole("textbox", { name: "Ingredients" }).fill("1 slice bread\n30 g feta");
  await topSheet(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText(/Saved Feta toast/);
  await page.getByRole("searchbox", { name: "Search recipes" }).fill("feta toast");
  await expect(page.getByRole("button", { name: /^Feta toast/ })).toBeVisible();
});

test("an assistant's reply pasted back fills in a recipe to check and save", async ({ page }) => {
  await launch(page, { tab: "recipes" });
  await page.getByRole("button", { name: "Add recipe" }).click();
  await page.getByRole("menuitem", { name: "Import from a link or screenshot" }).click();
  // Nothing on this sheet reads other sites: there's no "read the page" button.
  await expect(topSheet(page).getByRole("button", { name: /Read the page/ })).toHaveCount(0);
  const reply = [
    "```",
    "FRIDGELY RECIPE",
    "Title: Berry smoothie bowl",
    "Cuisine: American",
    "Serves: 1",
    "Small meal: yes",
    "Source:",
    "Ingredients:",
    "- 1 cup frozen berries",
    "- 1/2 banana",
    "- 1/2 cup Greek yogurt",
    "END",
    "```",
  ].join("\n");
  await topSheet(page).getByRole("textbox", { name: "Paste the reply here" }).fill(reply);
  await topSheet(page).getByRole("button", { name: "Fill in the recipe" }).click();
  await expect(topSheet(page).getByRole("heading", { name: "Check the recipe" })).toBeVisible();
  await expect(topSheet(page).getByRole("textbox", { name: "Title" })).toHaveValue("Berry smoothie bowl");
  await topSheet(page).getByRole("button", { name: "Save" }).click();
  await page.getByRole("searchbox", { name: "Search recipes" }).fill("berry smoothie bowl");
  await expect(page.getByRole("button", { name: /^Berry smoothie bowl/ })).toBeVisible();
});

test("a reply in the wrong format says how to fix it", async ({ page }) => {
  await launch(page, { tab: "recipes" });
  await page.getByRole("button", { name: "Add recipe" }).click();
  await page.getByRole("menuitem", { name: "Import from a link or screenshot" }).click();
  await topSheet(page).getByRole("textbox", { name: "Paste the reply here" }).fill("Sure! Here is a recipe for pancakes.");
  await topSheet(page).getByRole("button", { name: "Fill in the recipe" }).click();
  await expect(topSheet(page).getByRole("alert")).toHaveText(/from FRIDGELY RECIPE to END/);
});

test("recipes can be edited from their sheet", async ({ page }) => {
  await launch(page, { tab: "recipes" });
  await page.getByRole("button", { name: /^Egg fried rice/ }).click();
  await topSheet(page).getByRole("button", { name: "Edit" }).click();
  await topSheet(page).getByRole("textbox", { name: "Title" }).fill("Weeknight fried rice");
  await topSheet(page).getByRole("button", { name: "Save" }).click();
  await expect(topSheet(page).getByRole("heading", { name: "Weeknight fried rice" })).toBeVisible();
});

test("the fridge guide links each time to a search, and takes foods of your own", async ({ page }) => {
  await launch(page, { tab: "fridge" });
  await page.getByRole("button", { name: "How long food keeps" }).click();
  const link = topSheet(page).locator("a.guide-time").first();
  await expect(link).toHaveAttribute("href", /google\.com\/search\?q=how\+long\+can/);
  await topSheet(page).getByRole("button", { name: "Add a food" }).click();
  await topSheet(page).getByRole("textbox", { name: "Food" }).fill("kimchi");
  await topSheet(page).getByRole("button", { name: "More: Days it keeps" }).click();
  await topSheet(page).getByRole("button", { name: "Save" }).click();
  await expect(topSheet(page).getByText("Kimchi", { exact: true })).toBeVisible();
});

test("guide rows can be deleted, built-in ones included, and come back", async ({ page }) => {
  await launch(page, { tab: "fridge" });
  await page.getByRole("button", { name: "How long food keeps" }).click();
  const first = topSheet(page).locator(".swipe-row").first();
  const name = (await first.locator(".row-title").textContent()) ?? "";
  await first.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(topSheet(page).locator(".row-title", { hasText: new RegExp(`^${name}$`) })).toHaveCount(0);
  await topSheet(page).getByRole("button", { name: "Show 1 deleted food again" }).click();
  await expect(topSheet(page).locator(".row-title", { hasText: new RegExp(`^${name}$`) }).first()).toBeVisible();
});

test("small meal shows food that can be eaten as it is", async ({ page }) => {
  await launch(page);
  await page.getByRole("combobox", { name: "Meal" }).selectOption("small");
  await expect(page.getByText("Something small")).toBeVisible();
  await expect(page.getByText(/^(Have the .* as it is|Drink the .*)$/).first()).toBeVisible();
});

test("a receipt read by an assistant ticks off the list and stocks the kitchen", async ({ page }) => {
  await launch(page, { tab: "shop" });
  await page.getByRole("button", { name: "Add from a receipt" }).click();
  const receipt = [
    "FRIDGELY RECEIPT",
    "Currency: USD",
    "Items:",
    "- Lemons | 2 | count | 0.98 | Lemons",
    "- Tortillas | 1 | pack | 2.49 | Tortillas",
    "- Greek yogurt | 1 | count | 3.20 | -",
    "END",
  ].join("\n");
  await topSheet(page).getByRole("textbox", { name: "Paste the reply here" }).fill(receipt);
  await topSheet(page).getByRole("button", { name: "Read the receipt" }).click();
  await expect(topSheet(page).getByRole("heading", { name: "Check the receipt" })).toBeVisible();
  await topSheet(page).getByRole("button", { name: "Put 3 items away" }).click();
  await expect(page.getByRole("status")).toHaveText(/3 items put away/);
  await expect(page.getByRole("checkbox", { name: "Lemons" })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Tortillas" })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "Oat milk" })).toBeVisible();
});

test("what a food cost can be noted and shows on its row", async ({ page }) => {
  await launch(page, { tab: "fridge" });
  await page.getByRole("button", { name: /^Feta/ }).click();
  await topSheet(page).getByRole("textbox", { name: "What you paid (optional)" }).fill("3.49");
  await topSheet(page).getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: /^Feta/ })).toContainText("3.49");
});

test("filters that match nothing keep their chips and offer a way back", async ({ page }) => {
  await launch(page, { tab: "recipes" });
  await page.getByRole("searchbox", { name: "Search recipes" }).fill("zzzz");
  await expect(page.getByText(/No recipes match/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Small meals" })).toBeVisible();
  await page.getByRole("button", { name: "Show all recipes" }).click();
  await expect(page.getByRole("button", { name: /^Egg fried rice/ })).toBeVisible();
});

test("the kitchen is saved in the browser and survives a reload", async ({ page }) => {
  await launch(page, { samples: false, memory: false });
  await page.getByRole("button", { name: "Add groceries" }).click();
  const field = topSheet(page).getByRole("textbox", { name: "Add food" });
  await field.fill("Kale");
  await field.press("Enter");
  await topSheet(page).getByRole("button", { name: "Done" }).click();
  await page.reload();
  await page.getByRole("tab", { name: "Fridge" }).click();
  await expect(page.getByRole("button", { name: /^Kale/ })).toBeVisible();
});

/** Drags from a point straight down with the mouse, like pulling a sheet. */
async function pullDown(page: Page, target: Locator, distance: number) {
  const box = await target.boundingBox();
  if (!box) throw new Error("not visible");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 10; step++) await page.mouse.move(x, y + (distance * step) / 10);
  await page.mouse.up();
}

test("a sheet pulled down by its top bar closes, and a short pull springs back", async ({ page }) => {
  await launch(page);
  await page.getByRole("button", { name: "Add food" }).first().click();
  const bar = topSheet(page).locator(".sheet-bar");
  await pullDown(page, bar, 40);
  await expect(topSheet(page).getByRole("textbox", { name: "Add food" })).toBeVisible();
  await pullDown(page, bar, 320);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

/** Waits for the sheet on top to finish rising. */
async function settled(page: Page) {
  await topSheet(page)
    .locator(".sheet-content")
    .evaluate((content) => Promise.all(content.getAnimations().map((animation) => animation.finished)));
}

test("a sheet pulled down from the top of its content closes, but not while the content is scrolled", async ({ page }) => {
  await launch(page, { tab: "fridge" });
  await page.getByRole("button", { name: /^Mushroom/ }).click();
  const body = topSheet(page).locator(".sheet-body");
  const note = topSheet(page).getByText(/Estimated from typical shelf life/);
  await body.evaluate((element) => element.scrollTo(0, 120));
  await pullDown(page, note, 320);
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await body.evaluate((element) => element.scrollTo(0, 0));
  await pullDown(page, note, 320);
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test.describe("with a finger", () => {
  test.use({ hasTouch: true, isMobile: true });

  /** Pulls straight down with one finger, as a touch screen reports it. */
  async function touchPull(page: Page, target: Locator, distance: number) {
    const box = await target.boundingBox();
    if (!box) throw new Error("not visible");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let step = 1; step <= 10; step++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + (distance * step) / 10 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }

  test("scrolled content scrolls back first; at the top, the same pull closes the sheet", async ({ page }) => {
    await launch(page, { tab: "fridge" });
    await page.getByRole("button", { name: /^Mushroom/ }).tap();
    await settled(page);
    const body = topSheet(page).locator(".sheet-body");
    await body.evaluate((element) => element.scrollTo(0, 200));
    await touchPull(page, body, 120);
    await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeLessThan(200);
    await expect(page.locator("dialog[open]")).toHaveCount(1);
    await body.evaluate((element) => element.scrollTo(0, 0));
    await touchPull(page, body, 380);
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  });
});

test("the page steps back behind a sheet and comes back where it was", async ({ page }) => {
  await launch(page, { tab: "fridge" });
  await page.evaluate(() => window.scrollTo(0, 200));
  const scrolled = await page.evaluate(() => window.scrollY);
  await page.getByRole("button", { name: /^Mushroom/ }).click();
  await expect(page.locator("html")).toHaveClass(/sheet-page-back/);
  await expect.poll(() => page.locator(".app").evaluate((app) => getComputedStyle(app).scale)).toBe("0.93");
  await page.keyboard.press("Escape");
  await expect(page.locator("html")).not.toHaveClass(/sheet-page-back/);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  await expect(page.getByRole("button", { name: /^Mushroom/ })).toBeFocused();
});

test("Escape in a confirmation closes only the confirmation, which starts on Cancel", async ({ page }) => {
  await launch(page);
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Remove all food" }).click();
  await expect(topSheet(page).getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await expect(topSheet(page).getByRole("heading", { name: "Settings" })).toBeVisible();
});

test("an open sheet keeps clear of the on-screen keyboard", async ({ page }) => {
  await launch(page, { tab: "fridge" });
  await page.getByRole("button", { name: /^Mushroom/ }).click();
  const notes = topSheet(page).getByPlaceholder("Anything to remember");
  await notes.focus();
  // The keyboard takes the bottom 340 points: the visual viewport shrinks, the page doesn't.
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, "height", { configurable: true, get: () => window.innerHeight - 340 });
    viewport.dispatchEvent(new Event("resize"));
  });
  const visible = await page.evaluate(() => window.innerHeight - 340);
  await expect(page.locator("html")).toHaveClass(/has-keyboard/);
  await expect.poll(async () => (await topSheet(page).locator(".sheet-content").boundingBox())!.y + (await topSheet(page).locator(".sheet-content").boundingBox())!.height).toBeLessThanOrEqual(visible + 1);
  const field = (await notes.boundingBox())!;
  expect(field.y + field.height).toBeLessThanOrEqual(visible);
});

test("the large title moves into the toolbar once it scrolls away", async ({ page }) => {
  await launch(page, { tab: "fridge" });
  const toolbar = page.locator(".toolbar");
  await expect(toolbar).not.toHaveClass(/is-collapsed/);
  await page.mouse.wheel(0, 600);
  await expect(toolbar).toHaveClass(/is-collapsed/);
  await page.mouse.wheel(0, -2000);
  await expect(toolbar).not.toHaveClass(/is-collapsed/);
});

/** The swipe actions behind a food's row. */
const actionsOf = (page: Page, name: RegExp) => page.locator(".swipe-row", { has: page.getByRole("button", { name }) }).locator(".swipe-action");

test("only one row stays open at a time, and a tap elsewhere closes it", async ({ page }) => {
  await launch(page, { tab: "fridge" });
  await swipe(page, page.getByRole("button", { name: /^Mushroom/ }), -100);
  await expect(actionsOf(page, /^Mushroom/).filter({ hasText: "Edit" })).toBeVisible();
  await swipe(page, page.getByRole("button", { name: /^Milk/ }), -100);
  await expect(actionsOf(page, /^Milk/).filter({ hasText: "Edit" })).toBeVisible();
  await expect(actionsOf(page, /^Mushroom/).filter({ hasText: "Edit" })).toBeHidden();
  await page.getByRole("heading", { level: 1 }).click();
  await expect(actionsOf(page, /^Milk/).filter({ hasText: "Edit" })).toBeHidden();
});

test("with a row open, tapping another row only closes it; tapping an action runs it", async ({ page }) => {
  await launch(page, { tab: "fridge" });
  await swipe(page, page.getByRole("button", { name: /^Mushroom/ }), -100);
  await page.getByRole("button", { name: /^Feta/ }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(actionsOf(page, /^Mushroom/).filter({ hasText: "Edit" })).toBeHidden();
  await swipe(page, page.getByRole("button", { name: /^Mushroom/ }), -100);
  await actionsOf(page, /^Mushroom/).filter({ hasText: "Edit" }).click();
  await expect(topSheet(page)).toHaveAttribute("aria-label", "Mushroom");
});

test("ticking a shopping item fills its circle at once, then moves it to the cart", async ({ page }) => {
  await launch(page, { tab: "shop" });
  const lemons = page.getByRole("checkbox", { name: "Lemons" });
  await lemons.click();
  await expect(lemons).toHaveAttribute("aria-checked", "true");
  await expect(page.locator(".section", { hasText: "In the cart" }).getByRole("checkbox", { name: "Lemons" })).toBeVisible();
  // A second tap while it settles takes the tick back, and it stays where it is.
  const lemonsInCart = page.locator(".section", { hasText: "In the cart" }).getByRole("checkbox", { name: "Lemons" });
  await lemonsInCart.dblclick();
  await page.waitForTimeout(800);
  await expect(lemonsInCart).toHaveAttribute("aria-checked", "true");
});

test.describe("with a finger", () => {
  test.use({ hasTouch: true });

  /** Holds a finger on a point for a while, then lifts it. */
  async function longPress(page: Page, target: Locator) {
    const box = await target.boundingBox();
    if (!box) throw new Error("not visible");
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + 80, y: box.y + box.height / 2 }] });
    await page.waitForTimeout(800);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }

  test("a long press lifts the row with its menu, and a tap outside puts it back", async ({ page }) => {
    await launch(page, { tab: "fridge" });
    const row = page.getByRole("button", { name: /^Mushroom/ });
    await longPress(page, row);
    const menu = page.locator(".context-menu");
    await expect(menu.getByRole("menuitem", { name: "Tossed" })).toBeVisible();
    await expect(row).toBeHidden();
    await page.locator(".context-backdrop").click({ position: { x: 20, y: 20 } });
    await expect(menu).toHaveCount(0);
    await expect(row).toBeVisible();
    await longPress(page, row);
    await menu.getByRole("menuitem", { name: "Tossed" }).click();
    await expect(page.getByRole("status")).toHaveText(/Mushroom removed/);
  });
});

test("a page pushed in a sheet goes back to the page below, named on its back button", async ({ page }) => {
  await launch(page);
  await page.getByRole("button", { name: "Settings" }).click();
  await topSheet(page).getByRole("button", { name: /^Pantry staples/ }).click();
  const title = topSheet(page).getByRole("heading", { name: "Pantry staples" });
  await expect(title).toBeVisible();
  await expect(title).toBeFocused();
  const back = topSheet(page).getByRole("button", { name: "Back to Settings" });
  await expect(back.locator(".back-button-label")).toHaveText("Settings");
  await back.click();
  await expect(topSheet(page).getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(topSheet(page).getByRole("heading", { name: "Pantry staples" })).toHaveCount(0);
  // Focus goes back to the row that opened the page.
  await expect(topSheet(page).getByRole("button", { name: /^Pantry staples/ })).toBeFocused();
  // Escape closes the whole sheet, from any page.
  await topSheet(page).getByRole("button", { name: /^Pantry staples/ }).click();
  await expect(topSheet(page).getByRole("heading", { name: "Pantry staples" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test('a back button whose title doesn\'t fit just says "Back"', async ({ page }) => {
  await launch(page, { tab: "recipes" });
  await page.getByRole("button", { name: "Add recipe" }).click();
  await page.getByRole("menuitem", { name: "Import from a link or screenshot" }).click();
  const reply = ["FRIDGELY RECIPE", "Title: Toast", "Serves: 1", "Ingredients:", "- 1 slice bread", "END"].join("\n");
  await topSheet(page).getByRole("textbox", { name: "Paste the reply here" }).fill(reply);
  await topSheet(page).getByRole("button", { name: "Fill in the recipe" }).click();
  await expect(topSheet(page).getByRole("heading", { name: "Check the recipe" })).toBeVisible();
  const back = topSheet(page).getByRole("button", { name: "Back to Import a recipe" });
  await expect(back.locator(".back-button-label")).toHaveText("Back");
  await back.click();
  // The reply is still there, as it was left.
  await expect(topSheet(page).getByRole("textbox", { name: "Paste the reply here" })).toHaveValue(reply);
});

test("going back keeps the page below as it was, scroll position included", async ({ page }) => {
  await launch(page, { tab: "recipes" });
  await page.getByRole("button", { name: /^Egg fried rice/ }).click();
  await topSheet(page).getByRole("button", { name: "More: Servings" }).click();
  await expect(topSheet(page).getByText("2 servings", { exact: true })).toBeVisible();
  const body = topSheet(page).locator(".nav-page:not([inert]) .sheet-body");
  await body.evaluate((element) => (element.scrollTop = 240));
  const scrolled = await body.evaluate((element) => element.scrollTop);
  expect(scrolled).toBeGreaterThan(100);
  await topSheet(page).getByRole("button", { name: "Edit" }).click();
  await expect(topSheet(page).getByRole("heading", { name: "Edit recipe" })).toBeVisible();
  await topSheet(page).getByRole("button", { name: "Back", exact: true }).click();
  await expect(topSheet(page).getByRole("heading", { name: "Edit recipe" })).toHaveCount(0);
  await expect(topSheet(page).getByText("2 servings", { exact: true })).toBeVisible();
  expect(await body.evaluate((element) => element.scrollTop)).toBe(scrolled);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });

  /** Drags a finger across the screen through Chromium's touch input. */
  async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 12) {
    const client = await page.context().newCDPSession(page);
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
    for (let step = 1; step <= steps; step++) {
      const x = from.x + ((to.x - from.x) * step) / steps;
      const y = from.y + ((to.y - from.y) * step) / steps;
      await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] });
    }
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await client.detach();
  }

  test("a drag from the left edge goes back, and a short one springs back", async ({ page }) => {
    await launch(page);
    await page.getByRole("button", { name: "Settings" }).click();
    await topSheet(page).getByRole("button", { name: /^Pantry staples/ }).click();
    const staples = topSheet(page).getByRole("heading", { name: "Pantry staples" });
    await expect(staples).toBeVisible();
    // Wait for the push to settle before touching.
    await expect(topSheet(page).locator(".nav-stack[data-nav-busy]")).toHaveCount(0);

    await drag(page, { x: 4, y: 500 }, { x: 80, y: 504 });
    await expect(topSheet(page).locator(".nav-stack[data-nav-busy]")).toHaveCount(0);
    await expect(staples).toBeVisible();

    await drag(page, { x: 4, y: 500 }, { x: 320, y: 510 });
    await expect(topSheet(page).getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(staples).toHaveCount(0);
    // The page underneath is back at rest.
    await expect(topSheet(page).locator(".nav-page")).toHaveCount(1);
    await expect(topSheet(page).locator(".nav-page .sheet-body")).toHaveAttribute("style", /^$|transform: none/);
  });
});

test("dragging along the tab bar picks the tab under the finger", async ({ page }) => {
  await launch(page);
  const today = await page.getByRole("tab", { name: "Today" }).boundingBox();
  const recipes = await page.getByRole("tab", { name: "Recipes" }).boundingBox();
  if (!today || !recipes) throw new Error("tab bar not visible");
  const y = today.y + today.height / 2;
  await page.mouse.move(today.x + today.width / 2, y);
  await page.mouse.down();
  for (let step = 1; step <= 12; step++) await page.mouse.move(today.x + today.width / 2 + ((recipes.x - today.x) * step) / 12, y);
  await page.mouse.up();
  await expect(page.getByRole("tab", { name: "Recipes" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { level: 1, name: "Recipes" })).toBeVisible();
});

test("arrow keys move between tabs", async ({ page }) => {
  await launch(page);
  await page.getByRole("tab", { name: "Today" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Fridge" })).toBeFocused();
  await expect(page.getByRole("heading", { level: 1, name: "Fridge" })).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("heading", { level: 1, name: "Today" })).toBeVisible();
});

test("photos of the fridge add new food, update counts, and remove what's gone only if ticked", async ({ page }) => {
  await launch(page, { tab: "fridge" });
  await page.getByRole("button", { name: "Scan your fridge" }).click();
  const sheet = topSheet(page);
  await expect(sheet.getByRole("heading", { name: "Scan your fridge" })).toBeVisible();
  await sheet.getByRole("textbox", { name: "Paste the reply here" }).fill(
    [
      "```",
      "FRIDGELY FRIDGE",
      "Items:",
      "- Eggs | 6 | count | fridge | no | Egg",
      "- Milk | 1 | count | fridge | yes | Milk",
      "- Butter | 1 | count | fridge | no | -",
      "- Cheddar | 1 | count | fridge | yes | -",
      "END",
      "```",
    ].join("\n"),
  );
  await sheet.getByRole("button", { name: "Read the photos" }).click();

  await expect(sheet.getByRole("heading", { name: "Check the photos" })).toBeVisible();
  // Eggs recounted, butter and cheddar added; milk is already right.
  await expect(sheet.getByRole("button", { name: "Make 3 changes" })).toBeVisible();
  await expect(sheet.getByText("Fridgely had 1")).toBeVisible();
  await sheet.getByRole("checkbox", { name: /^Spinach/ }).click();
  await sheet.getByRole("button", { name: "Make 4 changes" }).click();

  await expect(page.getByRole("status")).toHaveText(/Fridge updated/);
  await expect(page.getByRole("button", { name: /^Spinach(?! and)/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Butter/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Egg/ }).first()).toContainText("6");
});

test("a fridge reply in the wrong format says how to fix it", async ({ page }) => {
  await launch(page, { tab: "fridge" });
  await page.getByRole("button", { name: "Scan your fridge" }).click();
  await topSheet(page).getByRole("textbox", { name: "Paste the reply here" }).fill("Sorry, I can't see any food.");
  await topSheet(page).getByRole("button", { name: "Read the photos" }).click();
  await expect(topSheet(page).getByRole("alert")).toContainText("FRIDGELY FRIDGE to END");
});
