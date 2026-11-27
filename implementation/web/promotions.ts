// Promotions: packs of sessions of a covered item at a discount, switched on and off by hand or on a schedule.
// Pure and client-safe: the storefront and the server compute the same coverage, links and pack prices.
import { rawSettings } from "./settings.ts";

export type Money = number;
export type LocalText = Record<string, string>;
export type PromotionImage = { data: string; mimeType: string; bytes: number };
export type Promotion = {
  _id: string;
  title: LocalText;
  conditions: LocalText;
  itemSlugs: string[];
  categorySlugs: string[];
  allItems: boolean;
  packSize: number;
  discountPercent: number;
  active: boolean;
  activateAt: Date | null;
  deactivateAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  image: PromotionImage | null;
};
// What the owner edits: everything but the id, the switch and the timestamps.
export type PromotionValues = Omit<Promotion, "_id" | "active" | "createdAt" | "updatedAt">;
export type Coverage = Pick<Promotion, "itemSlugs" | "categorySlugs" | "allItems">;
export type IndexEntry = { slug: string; categorySlug: string };
export type InputCode = "MISSING_FIELDS" | "IMAGE_TOO_LARGE" | "IMAGE_TYPE" | "INVALID_DATES";
export type InputResult<T> = { ok: true; value: T } | { ok: false; code: InputCode };
// What gift cards' checkout takes for a pack (its option `pack`).
export type PackOffer = { promotionId: string; packSize: number; discountPercent: number; price: Money };
export type PackOfferResult =
  | { ok: true; pack: PackOffer; itemPrice: Money; minutes: number }
  | { ok: false; code: "INACTIVE" | "NOT_COVERED" | "UNKNOWN_OPTION" };
export type ScheduleState = { _id: string; active: boolean; activateAt: Date | string | null; deactivateAt: Date | string | null };

export type PromotionSettings = { maximumPackSize: number; maximumImageBytes: number; featuredCount: number; imageTypes: string[] };

export const DEFAULT_SETTINGS: PromotionSettings = {
  maximumPackSize: 100,
  maximumImageBytes: 524288,
  featuredCount: 2,
  imageTypes: ["jpeg", "png", "webp", "gif"],
};

export const MINIMUM_DISCOUNT = 1;
export const MAXIMUM_DISCOUNT = 99;

// A value still in its {{name}} form (the source, before installation renders it) takes the default.
const unrendered = (value: unknown) => typeof value === "string" && /^\{\{[A-Za-z][A-Za-z0-9_.-]*\}\}$/.test(value);

function wholeSetting(raw: unknown, name: string, fallback: number, minimum: number, maximum: number): number {
  const value = raw === undefined || unrendered(raw) ? fallback : typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : raw;
  if (typeof value !== "number" || !Number.isInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(`${name} is a whole number from ${minimum} to ${maximum}`);
  }
  return value;
}

function imageTypesSetting(raw: unknown): string[] {
  if (raw === undefined || unrendered(raw)) return [...DEFAULT_SETTINGS.imageTypes];
  const words = typeof raw === "string" ? raw.split(" ").filter(Boolean) : raw;
  if (!Array.isArray(words) || words.length === 0 || !words.every((word) => typeof word === "string" && /^[A-Za-z][A-Za-z0-9-]{0,30}$/.test(word))) {
    throw new RangeError("imageTypes lists image subtypes separated by spaces, such as jpeg png webp gif");
  }
  return [...new Set(words.map((word: string) => word.toLowerCase()))];
}

export function settingsFrom(raw: Partial<Record<keyof PromotionSettings, unknown>>): PromotionSettings {
  return {
    maximumPackSize: wholeSetting(raw.maximumPackSize, "maximumPackSize", DEFAULT_SETTINGS.maximumPackSize, 1, 1000),
    maximumImageBytes: wholeSetting(raw.maximumImageBytes, "maximumImageBytes", DEFAULT_SETTINGS.maximumImageBytes, 1, 10485760),
    featuredCount: wholeSetting(raw.featuredCount, "featuredCount", DEFAULT_SETTINGS.featuredCount, 1, 100),
    imageTypes: imageTypesSetting(raw.imageTypes),
  };
}

export const installedSettings = (): PromotionSettings => settingsFrom(rawSettings);

// An item is covered by all items, its own slug or its own category.
export function coversItem(promo: Coverage, slug: string, categorySlug: string): boolean {
  return promo.allItems === true || promo.itemSlugs.includes(slug) || promo.categorySlugs.includes(categorySlug);
}

// The catalogue items a promotion covers: its own items first, then the items of its categories, in catalogue order.
// Slugs the catalogue no longer has are left out.
export function coveredItems(promo: Coverage, index: readonly IndexEntry[]): IndexEntry[] {
  if (promo.allItems) return index.map(({ slug, categorySlug }) => ({ slug, categorySlug }));
  const categoryOf = new Map(index.map((entry) => [entry.slug, entry.categorySlug]));
  const slugs = new Set(promo.itemSlugs);
  for (const category of promo.categorySlugs) {
    for (const entry of index) if (entry.categorySlug === category) slugs.add(entry.slug);
  }
  return [...slugs].filter((slug) => categoryOf.has(slug)).map((slug) => ({ slug, categorySlug: categoryOf.get(slug) as string }));
}

// The price of a pack: the item price times the pack size less the discount, rounded to whole currency units.
export function packPrice(itemPrice: Money, packSize: number, discountPercent: number, minorDigits = 2): Money {
  if (!Number.isInteger(itemPrice) || itemPrice < 0) throw new RangeError("itemPrice is a whole amount in minor units");
  if (!Number.isInteger(packSize) || packSize < 1) throw new RangeError("packSize is a whole number of at least 1");
  if (typeof discountPercent !== "number" || !(discountPercent >= 0 && discountPercent <= 100)) throw new RangeError("discountPercent is from 0 to 100");
  if (!Number.isInteger(minorDigits) || minorDigits < 0 || minorDigits > 4) throw new RangeError("minorDigits is from 0 to 4");
  const unit = 10 ** minorDigits;
  return Math.round((itemPrice * packSize * (100 - discountPercent)) / (100 * unit)) * unit;
}

// What a gift card checkout for a pack needs, from the promotion and the catalogue item's options, so the server never
// takes a price from the page.
export function packOffer(
  promo: Coverage & Pick<Promotion, "_id" | "active" | "packSize" | "discountPercent">,
  item: { slug: string; categorySlug: string; options: ReadonlyArray<{ minutes: number | null; price: Money }> },
  minutes: number,
  minorDigits = 2,
): PackOfferResult {
  if (!promo.active) return { ok: false, code: "INACTIVE" };
  if (!coversItem(promo, item.slug, item.categorySlug)) return { ok: false, code: "NOT_COVERED" };
  const option = item.options.find((entry) => entry.minutes !== null && entry.minutes === minutes);
  if (!option) return { ok: false, code: "UNKNOWN_OPTION" };
  return {
    ok: true,
    pack: { promotionId: promo._id, packSize: promo.packSize, discountPercent: promo.discountPercent,
      price: packPrice(option.price, promo.packSize, promo.discountPercent, minorDigits) },
    itemPrice: option.price,
    minutes,
  };
}

// Where a promotion card links: its first item the catalogue has, else the first item of its first category that has
// any, else the fallback item for a promotion on all items.
export function linkTarget(promo: Coverage, index: readonly IndexEntry[], fallbackSlug: string | null): { itemSlug: string; categorySlug: string } | null {
  const categoryOf = new Map(index.map((entry) => [entry.slug, entry.categorySlug]));
  let slug = promo.itemSlugs.find((candidate) => categoryOf.has(candidate)) ?? null;
  for (const category of promo.categorySlugs) {
    if (slug !== null) break;
    slug = index.find((entry) => entry.categorySlug === category)?.slug ?? null;
  }
  if (slug === null && promo.allItems && fallbackSlug !== null && categoryOf.has(fallbackSlug)) slug = fallbackSlug;
  return slug === null ? null : { itemSlug: slug, categorySlug: categoryOf.get(slug) as string };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date);
}

const LANGUAGE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

// Text by language; blank texts are dropped. Null when the value is not text by language code.
function localText(value: unknown): LocalText | null {
  if (!isObject(value)) return null;
  const out: LocalText = {};
  for (const [language, text] of Object.entries(value)) {
    if (!LANGUAGE.test(language) || typeof text !== "string") return null;
    if (text.trim() !== "") out[language] = text.trim();
  }
  return out;
}

function slugList(value: unknown): string[] | null {
  if (!Array.isArray(value) || !value.every((slug) => typeof slug === "string" && slug.trim() !== "")) return null;
  return [...new Set(value.map((slug: string) => slug.trim()))];
}

// A date-time with its zone (as JSON writes a Date), or a Date. Wall-clock times are refused: the shop's time zone
// turns them into instants before they reach here.
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

function instant(value: unknown): Date | null | undefined {
  if (value === null || value === "") return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : new Date(value.getTime());
  if (typeof value !== "string" || !INSTANT.test(value)) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

// A count from a form: missing, zero or not a number is missing; otherwise rounded and kept within its bounds.
function bounded(value: unknown, minimum: number, maximum: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value === 0) return null;
  return Math.min(maximum, Math.max(minimum, Math.round(value)));
}

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function image(value: unknown, settings: PromotionSettings): { ok: true; image: PromotionImage | null } | { ok: false; code: InputCode } {
  if (value === null) return { ok: true, image: null };
  if (!isObject(value) || typeof value.data !== "string" || typeof value.mimeType !== "string") return { ok: false, code: "MISSING_FIELDS" };
  const data = value.data.replace(/\s+/g, "");
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  const bytes = Math.floor((data.length * 3) / 4) - padding;
  if (bytes > settings.maximumImageBytes) return { ok: false, code: "IMAGE_TOO_LARGE" };
  const mimeType = value.mimeType.trim().toLowerCase();
  if (data === "" || !BASE64.test(data) || !settings.imageTypes.some((type) => mimeType === `image/${type}`)) return { ok: false, code: "IMAGE_TYPE" };
  return { ok: true, image: { data, mimeType, bytes } };
}

// The checks that need the whole promotion: something is covered and the schedule ends after it starts.
export function checkValues(values: PromotionValues): InputCode | null {
  if (!values.allItems && values.itemSlugs.length === 0 && values.categorySlugs.length === 0) return "MISSING_FIELDS";
  if (Object.keys(values.title).length === 0) return "MISSING_FIELDS";
  if (values.activateAt && values.deactivateAt && values.deactivateAt.getTime() <= values.activateAt.getTime()) return "INVALID_DATES";
  return null;
}

// Checks what the owner's form sends. Pack size and discount are rounded and kept within bounds as the source did. With
// `partial`, only the fields present are checked and returned (an update); `image: null` removes the image.
export function validatePromotionInput(input: unknown, settings?: PromotionSettings, partial?: false): InputResult<PromotionValues>;
export function validatePromotionInput(input: unknown, settings: PromotionSettings | undefined, partial: true): InputResult<Partial<PromotionValues>>;
export function validatePromotionInput(input: unknown, settings: PromotionSettings = installedSettings(), partial = false): InputResult<Partial<PromotionValues>> {
  if (!isObject(input)) return { ok: false, code: "MISSING_FIELDS" };
  const given = (key: string) => input[key] !== undefined;
  const value: Partial<PromotionValues> = {};
  const missing = { ok: false, code: "MISSING_FIELDS" } as const;

  if (given("title") || !partial) {
    const title = localText(input.title);
    if (title === null || Object.keys(title).length === 0) return missing;
    value.title = title;
  }
  if (given("conditions") || !partial) {
    const conditions = given("conditions") ? localText(input.conditions) : {};
    if (conditions === null) return missing;
    value.conditions = conditions;
  }
  for (const key of ["itemSlugs", "categorySlugs"] as const) {
    if (given(key) || !partial) {
      const list = given(key) ? slugList(input[key]) : [];
      if (list === null) return missing;
      value[key] = list;
    }
  }
  if (given("allItems") || !partial) {
    if (given("allItems") && typeof input.allItems !== "boolean") return missing;
    value.allItems = input.allItems === true;
  }
  if (given("packSize") || !partial) {
    const packSize = bounded(input.packSize, 1, settings.maximumPackSize);
    if (packSize === null) return missing;
    value.packSize = packSize;
  }
  if (given("discountPercent") || !partial) {
    const discount = bounded(input.discountPercent, MINIMUM_DISCOUNT, MAXIMUM_DISCOUNT);
    if (discount === null) return missing;
    value.discountPercent = discount;
  }
  if (given("image") || !partial) {
    const checked = given("image") ? image(input.image, settings) : ({ ok: true, image: null } as const);
    if (!checked.ok) return checked;
    value.image = checked.image;
  }
  for (const key of ["activateAt", "deactivateAt"] as const) {
    if (given(key) || !partial) {
      const date = given(key) ? instant(input[key]) : null;
      if (date === undefined) return { ok: false, code: "INVALID_DATES" };
      value[key] = date;
    }
  }
  if (value.activateAt && value.deactivateAt && value.deactivateAt.getTime() <= value.activateAt.getTime()) return { ok: false, code: "INVALID_DATES" };
  if (!partial) {
    const problem = checkValues(value as PromotionValues);
    if (problem) return { ok: false, code: problem };
  }
  return { ok: true, value };
}

function due(value: Date | string | null | undefined, now: number): boolean {
  if (value === null || value === undefined) return false;
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(time) && time <= now;
}

// The scheduled switches due at `now`: an inactive promotion whose start has come (and whose end has not) is switched
// on; an active one whose end has come is switched off.
export function dueChanges(promos: readonly ScheduleState[], now: Date): { activate: string[]; deactivate: string[] } {
  const at = now.getTime();
  return {
    activate: promos.filter((promo) => !promo.active && due(promo.activateAt, at) && !due(promo.deactivateAt, at)).map((promo) => promo._id),
    deactivate: promos.filter((promo) => promo.active && due(promo.deactivateAt, at)).map((promo) => promo._id),
  };
}
