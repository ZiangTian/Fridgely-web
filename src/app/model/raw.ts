import { CuisineCases, FoodCategoryCases, ItemUnitCases, StorageLocationCases, type Cuisine, type FoodCategory, type ItemUnit, type StorageLocation } from "../../core";

// Stored values are raw strings. Anything unknown (from an older or newer version)
// falls back to a safe default instead of breaking the record.

const pick = <T extends string>(cases: readonly T[], value: unknown, fallback: T): T =>
  typeof value === "string" && (cases as readonly string[]).includes(value) ? (value as T) : fallback;

export const foodCategoryFrom = (value: unknown): FoodCategory => pick(FoodCategoryCases, value, "other");
export const storageLocationFrom = (value: unknown): StorageLocation => pick(StorageLocationCases, value, "fridge");
export const itemUnitFrom = (value: unknown): ItemUnit => pick(ItemUnitCases, value, "count");
export const cuisineFrom = (value: unknown): Cuisine => pick(CuisineCases, value, "other");
