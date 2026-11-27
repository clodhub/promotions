// The entry module of promotions's server code: the web module and the records-backed service.
export * from "../web/index.ts";
export { PROMOTIONS_COLLECTION, createPromotions } from "./service.ts";
export type { Promotions, PromotionsCollection, PromotionsOptions, RecordsStore } from "./service.ts";
