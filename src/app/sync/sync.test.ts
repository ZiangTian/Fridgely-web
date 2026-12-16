import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Kitchen } from "../../core";
import { RecipeSeeder } from "../model/seeding";
import { Preferences } from "../model/services";
import { KitchenStore, decodeData, emptyData, makeFoodItem, starterRecordID, type KitchenData } from "../model/store";
import { DropboxClient, DropboxError } from "./dropbox";
import { decodeSyncFile, encodeSyncFile, fingerprint, mergeKitchens, mergeSettings, SyncFileError } from "./merge";
import { SYNC_PATH, SyncService } from "./SyncService";

const DAY = 24 * 60 * 60 * 1000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-16T09:00:00"));
});

const running: (() => void)[] = [];

afterEach(() => {
  running.splice(0).forEach((stop) => stop());
  vi.useRealTimers();
});

const later = (ms = 1000) => vi.setSystemTime(Date.now() + ms);

function kitchenWith(...names: string[]): KitchenData {
  const data = emptyData();
  for (const name of names) data.foodItems.push(makeFoodItem({ name, id: name.toLowerCase() }));
  return data;
}

describe("stamping changes in the store", () => {
  it("stamps added and edited records, and remembers deletions", () => {
    const store = new KitchenStore({ inMemory: true });
    store.change((data) => data.foodItems.push(makeFoodItem({ name: "Kale", id: "kale" })));
    const added = store.data.stamps.changed.kale;
    expect(added).toBe(Date.now());

    later();
    store.change(() => {
      store.data.foodItems[0].quantity = 3;
    });
    expect(store.data.stamps.changed.kale).toBeGreaterThan(added);

    later();
    store.change((data) => data.foodItems.splice(0, 1));
    expect(store.data.stamps.changed.kale).toBeUndefined();
    expect(store.data.stamps.deleted.kale).toBe(Date.now());
  });

  it("leaves records that didn't change alone", () => {
    const store = new KitchenStore({ inMemory: true });
    store.change((data) => data.foodItems.push(makeFoodItem({ name: "Kale", id: "kale" }), makeFoodItem({ name: "Leek", id: "leek" })));
    const before = { ...store.data.stamps.changed };
    later();
    store.change(() => {
      store.data.foodItems[1].notes = "for soup";
    });
    expect(store.data.stamps.changed.kale).toBe(before.kale);
    expect(store.data.stamps.changed.leek).toBeGreaterThan(before.leek);
  });

  it("forgets a deletion when the record comes back, as with Undo", () => {
    const store = new KitchenStore({ inMemory: true });
    store.change((data) => data.foodItems.push(makeFoodItem({ name: "Kale", id: "kale" })));
    const kale = store.data.foodItems[0];
    later();
    store.change((data) => data.foodItems.splice(0, 1));
    later();
    store.change((data) => data.foodItems.push(kale));
    expect(store.data.stamps.deleted.kale).toBeUndefined();
    expect(store.data.stamps.changed.kale).toBe(Date.now());
  });

  it("seeds built-in recipes with shared ids, counted as never changed", () => {
    const store = new KitchenStore({ inMemory: true });
    const preferences = new Preferences({ inMemory: true });
    RecipeSeeder.seedIfNeeded(store, preferences);
    const first = Kitchen.bundled.starterRecipes[0];
    const seeded = store.data.savedRecipes.find((recipe) => recipe.starterID === first.id);
    expect(seeded?.id).toBe(starterRecordID(first.id));
    expect(Object.keys(store.data.stamps.changed)).toHaveLength(0);
  });

  it("moves built-in recipes saved with random ids to their shared ids", () => {
    const first = Kitchen.bundled.starterRecipes[0];
    const data = decodeData({ savedRecipes: [{ id: "random-1", title: first.title, starterID: first.id }] });
    expect(data.savedRecipes[0].id).toBe(starterRecordID(first.id));
  });
});

describe("merging two kitchens", () => {
  it("keeps everything from both sides", () => {
    const merged = mergeKitchens(kitchenWith("Kale"), kitchenWith("Leek"), Date.now());
    expect(merged.foodItems.map((item) => item.name)).toEqual(["Kale", "Leek"]);
  });

  it("takes the newer version of a record", () => {
    const local = kitchenWith("Kale");
    const remote = kitchenWith("Kale");
    local.foodItems[0].quantity = 2;
    local.stamps.changed.kale = 100;
    remote.foodItems[0].quantity = 5;
    remote.stamps.changed.kale = 200;
    expect(mergeKitchens(local, remote, Date.now()).foodItems[0].quantity).toBe(5);
    expect(mergeKitchens(remote, local, Date.now()).foodItems[0].quantity).toBe(5);
  });

  it("lets a deletion win over older versions, and a later edit win over the deletion", () => {
    const local = kitchenWith("Kale");
    local.stamps.changed.kale = 100;
    const remote = emptyData();
    remote.stamps.deleted.kale = 200;
    expect(mergeKitchens(local, remote, Date.now()).foodItems).toHaveLength(0);

    local.stamps.changed.kale = 300;
    const merged = mergeKitchens(local, remote, Date.now());
    expect(merged.foodItems).toHaveLength(1);
    expect(merged.stamps.deleted.kale).toBeUndefined();
  });

  it("settles a tie in favour of the version already in Dropbox", () => {
    const local = kitchenWith("Kale");
    const remote = kitchenWith("Kale");
    remote.foodItems[0].notes = "curly";
    expect(mergeKitchens(local, remote, Date.now()).foodItems[0].notes).toBe("curly");
    expect(mergeKitchens(remote, local, Date.now()).foodItems[0].notes).toBe("");
  });

  it("forgets very old deletions", () => {
    const remote = emptyData();
    remote.stamps.deleted.old = Date.now() - 500 * DAY;
    remote.stamps.deleted.recent = Date.now() - DAY;
    const merged = mergeKitchens(emptyData(), remote, Date.now());
    expect(Object.keys(merged.stamps.deleted)).toEqual(["recent"]);
  });

  it("takes the settings changed last", () => {
    const local = { ...new Preferences({ inMemory: true }).syncedSettings, mealPrepMeals: 6, syncedChangedAt: 10 };
    const remote = { ...local, mealPrepMeals: 3, syncedChangedAt: 20 };
    expect(mergeSettings(local, remote).mealPrepMeals).toBe(3);
  });
});

describe("the file in Dropbox", () => {
  it("round-trips a kitchen and its settings", () => {
    const kitchen = kitchenWith("Kale");
    kitchen.stamps.changed.kale = 123;
    const settings = new Preferences({ inMemory: true }).syncedSettings;
    const file = decodeSyncFile(encodeSyncFile({ kitchen, settings }, new Date()));
    expect(file.kitchen.foodItems[0].name).toBe("Kale");
    expect(file.kitchen.stamps.changed.kale).toBe(123);
  });

  it("refuses files it can't fully read, so they're never overwritten", () => {
    expect(() => decodeSyncFile("not json")).toThrow(SyncFileError);
    expect(() => decodeSyncFile(JSON.stringify({ app: "other" }))).toThrow(SyncFileError);
    expect(() => decodeSyncFile(JSON.stringify({ app: "fridgely", format: 99 }))).toThrow(/newer version/);
  });
});

// MARK: - A pretend Dropbox

class FakeDropbox {
  files = new Map<string, { text: string; rev: number }>();
  revoked = 0;
  private tokens = 0;
  /** Lets a test change the file between another device's download and upload. */
  beforeUpload: (() => void) | null = null;
  /** A permission the Dropbox app hasn't been given in the App Console. */
  appLacksScope: string | null = null;

  fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = String(input);
    const headers = new Headers(init.headers);
    const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
      new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...extra } });

    if (url.endsWith("/oauth2/token")) {
      const form = new URLSearchParams(String(init.body));
      if (form.get("grant_type") === "authorization_code" && form.get("code") !== "good-code") return json({ error: "invalid_grant" }, 400);
      this.tokens += 1;
      return json({ access_token: `token-${this.tokens}`, expires_in: 14400, refresh_token: "refresh-1" });
    }
    if (!headers.get("Authorization")?.startsWith("Bearer token-")) return json({ error_summary: "invalid_access_token/" }, 401);
    if (url.endsWith("/2/users/get_current_account")) return json({ name: { display_name: "Sam" }, email: "sam@example.com" });
    if (this.appLacksScope && url.includes("/2/files/")) {
      const endpoint = url.split("/2/")[1];
      return new Response(
        `Error in call to API function "${endpoint}": Your app is not permitted to access this endpoint because it does not have the required scope '${this.appLacksScope}'. The owner of the app can enable the scope for the app using the Permissions tab on the App Console.`,
        { status: 400, headers: { "Content-Type": "text/plain; charset=utf-8" } },
      );
    }
    if (url.endsWith("/2/auth/token/revoke")) {
      this.revoked += 1;
      return json(null);
    }
    if (url.endsWith("/2/files/get_metadata")) {
      const file = this.files.get(JSON.parse(String(init.body)).path);
      return file ? json({ rev: String(file.rev) }) : json({ error_summary: "path/not_found/" }, 409);
    }
    const arg = JSON.parse(headers.get("Dropbox-API-Arg") ?? "{}");
    if (url.endsWith("/2/files/download")) {
      const file = this.files.get(arg.path);
      if (!file) return json({ error_summary: "path/not_found/." }, 409);
      return new Response(file.text, { status: 200, headers: { "Dropbox-API-Result": JSON.stringify({ rev: String(file.rev) }) } });
    }
    if (url.endsWith("/2/files/upload")) {
      this.beforeUpload?.();
      this.beforeUpload = null;
      const current = this.files.get(arg.path);
      const mode = arg.mode[".tag"];
      if ((mode === "add" && current) || (mode === "update" && (!current || String(current.rev) !== arg.mode.update))) {
        return json({ error_summary: "path/conflict/file/" }, 409);
      }
      const rev = (current?.rev ?? 0) + 1;
      this.files.set(arg.path, { text: await new Response(init.body as Blob).text(), rev });
      return json({ rev: String(rev) });
    }
    return json({ error_summary: "unknown" }, 400);
  };
}

function device(dropbox: FakeDropbox) {
  const store = new KitchenStore({ inMemory: true });
  const preferences = new Preferences({ inMemory: true });
  const client = new DropboxClient(null, dropbox.fetch as typeof fetch);
  const sync = new SyncService(store, preferences, client, null);
  running.push(sync.start());
  return { store, preferences, client, sync };
}

async function connect(phone: ReturnType<typeof device>) {
  await phone.sync.prepareSignIn();
  await phone.sync.connect("good-code");
}

const names = (store: KitchenStore) => store.data.foodItems.map((item) => item.name).sort();

describe("the Dropbox client", () => {
  it("turns down a wrong code without connecting", async () => {
    const client = new DropboxClient(null, new FakeDropbox().fetch as typeof fetch);
    await client.prepareSignIn();
    await expect(client.finishSignIn("bad")).rejects.toMatchObject({ kind: "badCode" });
    expect(client.connected).toBe(false);
  });

  it("connects with a good code and learns the account's name", async () => {
    const client = new DropboxClient(null, new FakeDropbox().fetch as typeof fetch);
    const url = await client.prepareSignIn();
    expect(url).toContain("token_access_type=offline");
    expect(url).toContain("code_challenge_method=S256");
    expect(await client.finishSignIn("good-code")).toEqual({ name: "Sam", email: "sam@example.com" });
    expect(client.connected).toBe(true);
  });

  it("renews an expired access token by itself", async () => {
    const dropbox = new FakeDropbox();
    const client = new DropboxClient(null, dropbox.fetch as typeof fetch);
    await client.prepareSignIn();
    await client.finishSignIn("good-code");
    later(5 * 60 * 60 * 1000);
    expect(await client.revision(SYNC_PATH)).toBeNull();
  });

  it("says which setting to change when the Dropbox app lacks a permission", async () => {
    const dropbox = new FakeDropbox();
    dropbox.appLacksScope = "files.metadata.read";
    const phone = device(dropbox);
    await connect(phone);
    expect(phone.sync.state.phase).toBe("error");
    expect(phone.sync.state.message).toMatch(/Permissions tab.*files\.metadata\.read.*Submit/);
  });

  it("passes on Dropbox's own explanation of other refusals", async () => {
    const client = new DropboxClient(null, (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("/oauth2/token")) return new Response(JSON.stringify({ access_token: "token-1", expires_in: 14400, refresh_token: "r" }), { status: 200 });
      if (String(input).endsWith("get_current_account")) return new Response(JSON.stringify({ name: { display_name: "Sam" }, email: "" }), { status: 200 });
      void init;
      return new Response('Error in call to API function "files/get_metadata": request body: path: not a valid path', { status: 400 });
    }) as typeof fetch);
    await client.prepareSignIn();
    await client.finishSignIn("good-code");
    await expect(client.revision(SYNC_PATH)).rejects.toThrow("Dropbox said: request body: path: not a valid path");
  });

  it("reports a conflict instead of overwriting another device's save", async () => {
    const dropbox = new FakeDropbox();
    const client = new DropboxClient(null, dropbox.fetch as typeof fetch);
    await client.prepareSignIn();
    await client.finishSignIn("good-code");
    const rev = await client.upload(SYNC_PATH, "one", null);
    await client.upload(SYNC_PATH, "two", rev);
    await expect(client.upload(SYNC_PATH, "three", rev)).rejects.toBeInstanceOf(DropboxError);
    expect(dropbox.files.get(SYNC_PATH)?.text).toBe("two");
  });
});

describe("syncing two devices", () => {
  it("brings the first device's kitchen to the second", async () => {
    const dropbox = new FakeDropbox();
    const phone = device(dropbox);
    phone.store.change((data) => data.foodItems.push(makeFoodItem({ name: "Kale" })));
    await connect(phone);
    expect(dropbox.files.has(SYNC_PATH)).toBe(true);

    const laptop = device(dropbox);
    await connect(laptop);
    expect(laptop.sync.state.phase).toBe("idle");
    expect(names(laptop.store)).toEqual(["Kale"]);
  });

  it("carries additions, edits and deletions both ways", async () => {
    const dropbox = new FakeDropbox();
    const phone = device(dropbox);
    const laptop = device(dropbox);
    await connect(phone);
    await connect(laptop);

    later();
    phone.store.change((data) => data.foodItems.push(makeFoodItem({ name: "Kale" }), makeFoodItem({ name: "Leek" })));
    await phone.sync.syncNow();
    await laptop.sync.syncNow();
    expect(names(laptop.store)).toEqual(["Kale", "Leek"]);

    later();
    laptop.store.change((data) => data.foodItems.splice(data.foodItems.findIndex((item) => item.name === "Leek"), 1));
    later();
    phone.store.change(() => {
      phone.store.data.foodItems.find((item) => item.name === "Kale")!.notes = "for soup";
    });
    await laptop.sync.syncNow();
    await phone.sync.syncNow();
    await laptop.sync.syncNow();
    expect(names(phone.store)).toEqual(["Kale"]);
    expect(names(laptop.store)).toEqual(["Kale"]);
    expect(laptop.store.data.foodItems[0].notes).toBe("for soup");
  });

  it("tries again when another device saves at the same moment", async () => {
    const dropbox = new FakeDropbox();
    const phone = device(dropbox);
    await connect(phone);

    later();
    phone.store.change((data) => data.foodItems.push(makeFoodItem({ name: "Kale" })));
    // Another device saves Leek while the phone is between downloading and uploading.
    dropbox.beforeUpload = () => {
      const current = dropbox.files.get(SYNC_PATH)!;
      const file = decodeSyncFile(current.text);
      file.kitchen.foodItems.push(makeFoodItem({ name: "Leek", id: "leek" }));
      file.kitchen.stamps.changed.leek = Date.now();
      dropbox.files.set(SYNC_PATH, { text: encodeSyncFile(file, new Date()), rev: current.rev + 1 });
    };
    await phone.sync.syncNow();
    expect(phone.sync.state.phase).toBe("idle");
    expect(names(phone.store)).toEqual(["Kale", "Leek"]);
    expect(names({ data: decodeSyncFile(dropbox.files.get(SYNC_PATH)!.text).kitchen } as KitchenStore)).toEqual(["Kale", "Leek"]);
  });

  it("asks before joining a kitchen when this device has food too, and can combine", async () => {
    const dropbox = new FakeDropbox();
    const phone = device(dropbox);
    phone.store.change((data) => data.foodItems.push(makeFoodItem({ name: "Kale" })));
    await connect(phone);

    const laptop = device(dropbox);
    laptop.store.change((data) => data.foodItems.push(makeFoodItem({ name: "Leek" })));
    await connect(laptop);
    expect(laptop.sync.state.phase).toBe("choose");
    await laptop.sync.choose("combine");
    expect(names(laptop.store)).toEqual(["Kale", "Leek"]);
    await phone.sync.syncNow();
    expect(names(phone.store)).toEqual(["Kale", "Leek"]);
  });

  it("can replace this device's kitchen with the one in Dropbox", async () => {
    const dropbox = new FakeDropbox();
    const phone = device(dropbox);
    phone.store.change((data) => data.foodItems.push(makeFoodItem({ name: "Kale" })));
    await connect(phone);

    const laptop = device(dropbox);
    laptop.store.change((data) => data.foodItems.push(makeFoodItem({ name: "Sample spinach" })));
    await connect(laptop);
    await laptop.sync.choose("replace");
    expect(names(laptop.store)).toEqual(["Kale"]);
    await phone.sync.syncNow();
    expect(names(phone.store)).toEqual(["Kale"]);
  });

  it("doesn't bring back built-in recipes the first device deleted", async () => {
    const dropbox = new FakeDropbox();
    const phone = device(dropbox);
    RecipeSeeder.seedIfNeeded(phone.store, phone.preferences);
    later();
    phone.store.change((data) => data.savedRecipes.splice(0, 1));
    await connect(phone);

    const laptop = device(dropbox);
    RecipeSeeder.seedIfNeeded(laptop.store, laptop.preferences);
    await connect(laptop);
    expect(laptop.store.data.savedRecipes).toHaveLength(phone.store.data.savedRecipes.length);
    expect(fingerprint(laptop.store.data)).toBe(fingerprint(phone.store.data));
  });

  it("shares settings like the meal prep plan", async () => {
    const dropbox = new FakeDropbox();
    const phone = device(dropbox);
    const laptop = device(dropbox);
    await connect(phone);
    await connect(laptop);
    later();
    phone.preferences.mealPrepMeals = 7;
    await phone.sync.syncNow();
    await laptop.sync.syncNow();
    expect(laptop.preferences.mealPrepMeals).toBe(7);
  });

  it("stops syncing and forgets the connection on disconnect", async () => {
    const dropbox = new FakeDropbox();
    const phone = device(dropbox);
    await connect(phone);
    await phone.sync.disconnect();
    expect(phone.sync.state.phase).toBe("off");
    expect(phone.client.connected).toBe(false);
    expect(dropbox.revoked).toBe(1);
  });
});
