import { expect, test, type Page, type Route } from "@playwright/test";

// Dropbox sync against a pretend Dropbox: the browser's requests to Dropbox are answered
// here, so the tests never reach the real service.

interface StoredFile {
  text: string;
  rev: number;
}

function fakeDropbox(page: Page) {
  const files = new Map<string, StoredFile>();
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Dropbox-API-Arg",
    "Access-Control-Expose-Headers": "Dropbox-API-Result",
  };
  const json = (route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) =>
    route.fulfill({ status, contentType: "application/json", headers: { ...cors, ...headers }, body: JSON.stringify(body) });

  const handle = async (route: Route) => {
    const request = route.request();
    const url = request.url();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (url.endsWith("/oauth2/token")) {
      const form = new URLSearchParams(request.postData() ?? "");
      if (form.get("grant_type") === "authorization_code" && form.get("code") !== "good-code") return json(route, { error: "invalid_grant" }, 400);
      return json(route, { access_token: "token", expires_in: 14400, refresh_token: "refresh" });
    }
    if (url.endsWith("/2/users/get_current_account")) return json(route, { name: { display_name: "Sam Rivera" }, email: "sam@example.com" });
    if (url.endsWith("/2/files/get_metadata")) {
      const file = files.get(JSON.parse(request.postData() ?? "{}").path);
      return file ? json(route, { rev: String(file.rev) }) : json(route, { error_summary: "path/not_found/" }, 409);
    }
    const arg = JSON.parse((await request.headerValue("dropbox-api-arg")) ?? "{}");
    if (url.endsWith("/2/files/download")) {
      const file = files.get(arg.path);
      if (!file) return json(route, { error_summary: "path/not_found/." }, 409);
      return route.fulfill({ status: 200, headers: { ...cors, "Dropbox-API-Result": JSON.stringify({ rev: String(file.rev) }) }, body: file.text });
    }
    if (url.endsWith("/2/files/upload")) {
      const current = files.get(arg.path);
      if ((arg.mode[".tag"] === "add" && current) || (arg.mode[".tag"] === "update" && String(current?.rev) !== arg.mode.update)) {
        return json(route, { error_summary: "path/conflict/file/" }, 409);
      }
      const rev = (current?.rev ?? 0) + 1;
      files.set(arg.path, { text: request.postDataBuffer()?.toString("utf8") ?? "", rev });
      return json(route, { rev: String(rev) });
    }
    return json(route, { error_summary: "unknown" }, 400);
  };

  return {
    files,
    async install() {
      await page.route("https://api.dropboxapi.com/**", handle);
      await page.route("https://content.dropboxapi.com/**", handle);
    },
    /** What another device would do: add a food to the kitchen in Dropbox. */
    addFromAnotherDevice(name: string) {
      const file = files.get("/Fridgely/kitchen.json");
      if (!file) throw new Error("nothing synced yet");
      const data = JSON.parse(file.text);
      const id = `other-${name}`;
      const now = new Date();
      data.kitchen.foodItems.push({ id, name, category: "produce", location: "fridge", quantity: 1, unit: "count", dateAdded: now, expiryDate: new Date(now.getTime() + 5 * 86400000) });
      data.kitchen.stamps.changed[id] = Date.now();
      files.set("/Fridgely/kitchen.json", { text: JSON.stringify(data), rev: file.rev + 1 });
    },
    foodNames(): string[] {
      const file = files.get("/Fridgely/kitchen.json");
      return file ? JSON.parse(file.text).kitchen.foodItems.map((item: { name: string }) => item.name) : [];
    },
  };
}

const topSheet = (page: Page) => page.locator("dialog[open]").last();

async function openDropboxSettings(page: Page) {
  await page.getByRole("button", { name: "Settings" }).click();
  await topSheet(page).getByRole("button", { name: /^Dropbox/ }).click();
  await expect(topSheet(page).getByRole("heading", { name: "Dropbox" })).toBeVisible();
}

test("connecting Dropbox uploads the kitchen, and food added elsewhere arrives", async ({ page }) => {
  const dropbox = fakeDropbox(page);
  await dropbox.install();
  await page.goto("/?memory=1&sample=1&now=2026-12-16#today");
  await openDropboxSettings(page);

  const open = topSheet(page).getByRole("link", { name: "Open Dropbox" });
  await expect(open).toHaveAttribute("href", /dropbox\.com\/oauth2\/authorize\?client_id=73emx2h4b08hqyo.*token_access_type=offline/);

  const code = topSheet(page).getByRole("textbox", { name: "Code from Dropbox" });
  await code.fill("wrong");
  await topSheet(page).getByRole("button", { name: "Connect" }).click();
  await expect(topSheet(page).getByText(/That code didn't work/)).toBeVisible();

  await code.fill("good-code");
  await topSheet(page).getByRole("button", { name: "Connect" }).click();
  await expect(topSheet(page).getByText("Sam Rivera")).toBeVisible();
  await expect(topSheet(page).getByRole("status").filter({ hasText: /Synced just now/ })).toBeVisible();
  expect(dropbox.foodNames()).toContain("Spinach");
  expect(dropbox.foodNames()).toHaveLength(12);

  dropbox.addFromAnotherDevice("Dragon fruit");
  await topSheet(page).getByRole("button", { name: "Sync now" }).click();
  await expect(topSheet(page).getByRole("status").filter({ hasText: /Synced just now/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Fridge" }).click();
  await expect(page.getByRole("button", { name: /^Dragon fruit/ })).toBeVisible();
});

test("food added here reaches Dropbox on its own", async ({ page }) => {
  const dropbox = fakeDropbox(page);
  await dropbox.install();
  await page.goto("/?memory=1&now=2026-12-16#today");
  await openDropboxSettings(page);
  await topSheet(page).getByRole("textbox", { name: "Code from Dropbox" }).fill("good-code");
  await topSheet(page).getByRole("button", { name: "Connect" }).click();
  await expect(topSheet(page).getByText("Sam Rivera")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Add food" }).first().click();
  const field = topSheet(page).getByRole("textbox", { name: "Add food" });
  await field.fill("Kimchi");
  await field.press("Enter");
  await topSheet(page).getByRole("button", { name: "Done" }).click();
  await expect.poll(() => dropbox.foodNames(), { timeout: 8000 }).toContain("Kimchi");
});

test("a second device with food of its own is asked before joining", async ({ page }) => {
  const dropbox = fakeDropbox(page);
  await dropbox.install();
  dropbox.files.set("/Fridgely/kitchen.json", {
    rev: 1,
    text: JSON.stringify({
      app: "fridgely",
      format: 1,
      kitchen: { foodItems: [{ id: "a", name: "Tofu", category: "protein" }], shoppingItems: [], savedRecipes: [], usageEvents: [], guideEntries: [], stamps: { changed: { a: 1 }, deleted: {} } },
      settings: {},
    }),
  });
  await page.goto("/?memory=1&sample=1&now=2026-12-16#today");
  await openDropboxSettings(page);
  await topSheet(page).getByRole("textbox", { name: "Code from Dropbox" }).fill("good-code");
  await topSheet(page).getByRole("button", { name: "Connect" }).click();
  await expect(topSheet(page).getByRole("heading", { name: "Your Dropbox already has a kitchen" })).toBeVisible();
  await topSheet(page).getByRole("button", { name: "Combine both kitchens" }).click();
  await expect(topSheet(page).getByText("Sam Rivera")).toBeVisible();
  await expect.poll(() => dropbox.foodNames().length).toBe(13);
});
