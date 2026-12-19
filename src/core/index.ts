// Fridgely's domain logic: the food catalog, ingredient parsing, expiry, Today's picks,
// recipe matching, quantity scaling, shopping advice and the copy-and-paste formats.
// Pure TypeScript with no UI or storage, so everything takes plain values and an injected `now`.

export {
  NormalizationLexicon,
  TextCleaner,
} from "./catalog/TextCleaner";
export {
  CategoryDefaults,
  FoodCatalog,
  FoodCatalogEntry,
  type CategoryDefaultsInit,
  type FoodCatalogEntryInit,
  type ShelfLifeFile,
} from "./catalog/FoodCatalog";
export { IngredientNormalizer, ParsedIngredient } from "./catalog/IngredientNormalizer";
export { DishIcons, IconLibrary, type DishIconsRule, type IconLibrarySection } from "./catalog/DishIcons";
export {
  BundledData,
  BundledDataError,
  Kitchen,
  type BundledFile,
  type BundledResource,
  type DishIconsFile,
  type FridgeGuideFile,
  type FridgeGuideFileSection,
  type FridgeGuideSection,
  type IconLibraryFile,
  type KitchenGuess,
  type LexiconFile,
  type StaplesFile,
  type StarterRecipesFile,
  type StarterRecipesFileRecipe,
  type SynonymsFile,
} from "./catalog/Kitchen";

export {
  Cuisine,
  CuisineCases,
  FoodCategory,
  FoodCategoryCases,
  ItemUnit,
  ItemUnitCases,
  MealPrepSuitability,
  MealPrepSuitabilityCases,
  MealSizeCases,
  StorageLocation,
  StorageLocationCases,
  type MealSize,
} from "./domain/FoodTypes";
export {
  InventoryItem,
  RecipeCandidate,
  RecipeCandidateOriginCases,
  type PreparedRecipe,
  type RecipeCandidateOrigin,
} from "./domain/InventoryItem";
export {
  EstimateBasisCases,
  ExpiryCalculator,
  ExpiryPolicy,
  ExpiryStatus,
  ExpiryStatusCases,
  RelativeExpiry,
  type EstimateBasis,
  type ExpiryEstimate,
} from "./domain/ExpiryCalculator";
export {
  MealPrepFilter,
  MealPrepPlan,
  MealPrepStorage,
  MealPrepStorageCases,
  type MealPrepConflict,
} from "./domain/MealPrep";
export {
  CookingMode,
  Pick,
  PickReason,
  UseTodayPlan,
  UseTodayPlanKindCases,
  UseTodayPlanner,
  type UseTodayPlanKind,
} from "./domain/UseTodayPlanner";
export {
  RecipeFilterCases,
  RecipeMatch,
  RecipeMatcher,
  RecipeMatcherWeights,
  type RecipeFilter,
  type RecipeMatcherContext,
  type UsedIngredient,
} from "./domain/RecipeMatcher";
export { QuantityScaler, type Quantity, type ScaledLine } from "./domain/QuantityScaler";
export { LeadingAmount, ShoppingRequest } from "./domain/ShoppingRequest";
export {
  DigestPlanner,
  QuantityNudge,
  ShoppingAdvisor,
  type Digest,
  type UsageRecord,
} from "./domain/ShoppingAdvisor";

export { AssistantRecipeFormat, type RecipeTextImport } from "./formats/AssistantRecipeFormat";
export { AssistantReply } from "./formats/AssistantReply";
export {
  FridgePhotoFormat,
  FridgePhotoLine,
  FridgeScanEntry,
  FridgeScanPlan,
  KitchenItemSnapshot,
  type FridgeScanEntryKind,
} from "./formats/FridgePhotoFormat";
export {
  ReceiptFormat,
  ReceiptLine,
  ShoppingListSnapshot,
  type ReceiptImport,
  type ReceiptPlan,
  type ReceiptPlanAddition,
  type ReceiptPlanListChange,
} from "./formats/ReceiptFormat";

export {
  addDays,
  calendarDaysBetween,
  isSameDay,
  settingTime,
  startOfDay,
  startOfWeek,
  weekdayName,
  weekdayNames,
} from "./dates";
export { localizedStandardCompare } from "./strings";
