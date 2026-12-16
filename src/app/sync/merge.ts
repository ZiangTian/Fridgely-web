import { Kitchen } from "../../core";
import { Preferences, type SyncedSettings } from "../model/services";
import { DELETION_MEMORY_MS, decodeData, recordCollections, type KitchenData, type SavedRecipe } from "../model/store";

// Merging two copies of the kitchen, record by record. The newer version of each record
// wins; a deletion wins over any version older than it. Ties are broken the same way on
// every device, so two devices always end up with the same kitchen.

type AnyRecord = { id: string };

export function mergeKitchens(local: KitchenData, remote: KitchenData, now: number): KitchenData {
  const deleted: Record<string, number> = { ...remote.stamps.deleted };
  for (const [id, when] of Object.entries(local.stamps.deleted)) deleted[id] = Math.max(deleted[id] ?? 0, when);
  const changed: Record<string, number> = {};
  const merged = { stamps: { changed, deleted } } as KitchenData;

  for (const collection of recordCollections) {
    const mine = new Map((local[collection] as AnyRecord[]).map((record) => [record.id, record]));
    const theirs = new Map((remote[collection] as AnyRecord[]).map((record) => [record.id, record]));
    const ids = [...mine.keys(), ...[...theirs.keys()].filter((id) => !mine.has(id))];
    const records: AnyRecord[] = [];
    for (const id of ids) {
      const a = mine.get(id);
      const b = theirs.get(id);
      const aTime = local.stamps.changed[id] ?? 0;
      const bTime = remote.stamps.changed[id] ?? 0;
      let record: AnyRecord;
      let time: number;
      if (a && b) {
        if (aTime !== bTime) [record, time] = aTime > bTime ? [a, aTime] : [b, bTime];
        else [record, time] = [JSON.stringify(a) >= JSON.stringify(b) ? a : b, aTime];
      } else if (a) [record, time] = [a, aTime];
      else [record, time] = [b as AnyRecord, bTime];

      const deletedAt = deleted[id];
      if (deletedAt !== undefined && deletedAt >= time) continue;
      if (deletedAt !== undefined) delete deleted[id];
      records.push(record);
      if (time > 0) changed[id] = time;
    }
    (merged as unknown as Record<string, AnyRecord[]>)[collection] = records;
  }

  for (const [id, when] of Object.entries(deleted)) {
    if (now - when > DELETION_MEMORY_MS) delete deleted[id];
  }
  return merged;
}

/** The settings changed most recently; untouched ones lose, and ties settle the same everywhere. */
export function mergeSettings(local: SyncedSettings, remote: SyncedSettings): SyncedSettings {
  if (local.syncedChangedAt !== remote.syncedChangedAt) return local.syncedChangedAt > remote.syncedChangedAt ? local : remote;
  return JSON.stringify(local) >= JSON.stringify(remote) ? local : remote;
}

/** A stable summary of a kitchen's content, to tell whether two copies differ. */
export function fingerprint(data: KitchenData): string {
  const sortedTimes = (times: Record<string, number>) => Object.keys(times).sort().map((id) => [id, times[id]]);
  return JSON.stringify([
    ...recordCollections.map((collection) => [...(data[collection] as AnyRecord[])].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))),
    sortedTimes(data.stamps.changed),
    sortedTimes(data.stamps.deleted),
  ]);
}

/** A built-in recipe nobody has changed. */
export function isPristineStarter(recipe: SavedRecipe, kitchen: Kitchen = Kitchen.bundled): boolean {
  if (!recipe.starterID) return false;
  const starter = kitchen.starterRecipes.find((candidate) => candidate.id === recipe.starterID);
  if (!starter) return false;
  return (
    recipe.title === starter.title &&
    recipe.servings === Math.max(1, Math.round(starter.servings)) &&
    recipe.cuisine === starter.cuisine &&
    recipe.isSmallMeal === starter.isSmallMeal &&
    recipe.sourceURLString === starter.sourceURL &&
    JSON.stringify(recipe.ingredientLines) === JSON.stringify(starter.ingredients)
  );
}

/** Anything the user put in themselves, beyond the built-in recipes. */
export function hasOwnData(data: KitchenData, kitchen: Kitchen = Kitchen.bundled): boolean {
  return (
    data.foodItems.length > 0 ||
    data.shoppingItems.length > 0 ||
    data.guideEntries.length > 0 ||
    data.usageEvents.length > 0 ||
    data.savedRecipes.some((recipe) => !isPristineStarter(recipe, kitchen))
  );
}

/**
 * Before a device first joins a kitchen that's already in Dropbox: built-in recipes it
 * seeded itself, untouched, that the kitchen in Dropbox doesn't have were deleted there
 * (possibly before deletions were recorded), so they're left out rather than brought back.
 */
export function withoutStartersMissingFrom(remote: KitchenData, local: KitchenData, kitchen: Kitchen = Kitchen.bundled): KitchenData {
  if (remote.savedRecipes.length === 0) return local;
  const present = new Set(remote.savedRecipes.map((recipe) => recipe.id));
  return {
    ...local,
    savedRecipes: local.savedRecipes.filter((recipe) => present.has(recipe.id) || !isPristineStarter(recipe, kitchen)),
  };
}

// MARK: - The file in Dropbox

export const SYNC_FORMAT = 1;

export interface SyncFile {
  kitchen: KitchenData;
  settings: SyncedSettings;
}

export class SyncFileError extends Error {
  constructor(readonly reason: "unreadable" | "newer") {
    super(reason === "newer" ? "The kitchen in Dropbox was saved by a newer version of Fridgely." : "The kitchen in Dropbox couldn't be read.");
  }
}

export function encodeSyncFile(file: SyncFile, now: Date): string {
  return JSON.stringify({ app: "fridgely", format: SYNC_FORMAT, savedAt: now.toISOString(), kitchen: file.kitchen, settings: file.settings });
}

/** Reads the file from Dropbox. Refuses anything it can't fully understand, so it's never overwritten by mistake. */
export function decodeSyncFile(text: string): SyncFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SyncFileError("unreadable");
  }
  if (typeof raw !== "object" || raw === null || (raw as Record<string, unknown>).app !== "fridgely") throw new SyncFileError("unreadable");
  const r = raw as Record<string, unknown>;
  if (typeof r.format !== "number" || r.format > SYNC_FORMAT) throw new SyncFileError("newer");
  return { kitchen: decodeData(r.kitchen), settings: Preferences.decodeSynced(r.settings) };
}
