// The entry module of promotions's web code: everything code outside the component may use in the browser.
export {
  DEFAULT_SETTINGS, MAXIMUM_DISCOUNT, MINIMUM_DISCOUNT, checkValues, coveredItems, coversItem, dueChanges, installedSettings, linkTarget,
  packOffer, packPrice, settingsFrom, validatePromotionInput,
} from "./promotions.ts";
export type {
  Coverage, IndexEntry, InputCode, InputResult, LocalText, Money, PackOffer, PackOfferResult, Promotion, PromotionImage, PromotionSettings, PromotionValues,
  ScheduleState,
} from "./promotions.ts";
