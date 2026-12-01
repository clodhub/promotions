import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_SETTINGS, PROMOTIONS_COLLECTION, coveredItems, coversItem, createPromotions, dueChanges, installedSettings, linkTarget, packOffer,
  packPrice, settingsFrom, validatePromotionInput, type Promotion,
} from "../implementation/server/index.ts";
import * as web from "../implementation/web/index.ts";
import { createStore } from "./fixtures/records.ts";
import { importRendered, placeholders } from "./render.ts";
import { springPack } from "../examples/consumer.ts";

const template = new URL("../implementation/web/settings.ts", import.meta.url);

function clock(start: string) {
  let time = Date.parse(start);
  return { now: () => new Date(time), advance: (minutes: number) => { time += minutes * 60_000; } };
}

const HOUR = 60;
const base64Of = (bytes: number) => Buffer.alloc(bytes, 7).toString("base64");
const index = [
  { slug: "example-service-1", categorySlug: "example-category-1" },
  { slug: "example-service-3", categorySlug: "example-category-1" },
  { slug: "example-service-2", categorySlug: "example-category-2" },
  { slug: "example-service-8", categorySlug: "example-category-2" },
];
const scope = (fields: Partial<{ itemSlugs: string[]; categorySlugs: string[]; allItems: boolean }>) => ({
  itemSlugs: [], categorySlugs: [], allItems: false, ...fields,
});
const pack = { title: { en: "Spring pack" }, itemSlugs: ["example-service-1"], packSize: 5, discountPercent: 10 };

test("the settings template names only declared plain settings and renders to the defaults", async () => {
  assert.deepEqual(placeholders(template).sort(), ["featuredCount", "imageTypes", "maximumImageBytes", "maximumPackSize"]);
  // The defaults declared in authoring/spec.json collect.
  const rendered = await importRendered<{ rawSettings: Record<string, string> }>(template, {
    maximumPackSize: 100, maximumImageBytes: 524288, featuredCount: 2, imageTypes: "jpeg png webp gif",
  });
  assert.deepEqual(settingsFrom(rendered.rawSettings), DEFAULT_SETTINGS);
  assert.deepEqual(installedSettings(), DEFAULT_SETTINGS);
  assert.deepEqual(settingsFrom({ maximumPackSize: "12", imageTypes: "png AVIF png" }), { ...DEFAULT_SETTINGS, maximumPackSize: 12, imageTypes: ["png", "avif"] });
  for (const bad of [{ maximumPackSize: "0" }, { maximumPackSize: "ten" }, { maximumPackSize: 1001 }, { featuredCount: 1.5 },
    { maximumImageBytes: -1 }, { imageTypes: "image/png" }, { imageTypes: "" }, { imageTypes: [] }]) {
    assert.throws(() => settingsFrom(bad), RangeError, JSON.stringify(bad));
  }
});

test("an item is covered by all items, its own slug or its own category", () => {
  assert.equal(coversItem(scope({ itemSlugs: ["example-service-1"] }), "example-service-1", "example-category-1"), true);
  assert.equal(coversItem(scope({ categorySlugs: ["example-category-2"] }), "example-service-2", "example-category-2"), true);
  assert.equal(coversItem(scope({ categorySlugs: ["example-category-2"] }), "example-service-1", "example-category-1"), false);
  assert.equal(coversItem(scope({ allItems: true }), "anything", "any"), true);
  assert.equal(coversItem(scope({}), "example-service-1", "example-category-1"), false);
});

test("covered items: the promotion's own items first, then its categories' items in catalogue order, unknown slugs left out", () => {
  assert.deepEqual(coveredItems(scope({ itemSlugs: ["example-service-2", "gone"], categorySlugs: ["example-category-1"] }), index), [
    { slug: "example-service-2", categorySlug: "example-category-2" },
    { slug: "example-service-1", categorySlug: "example-category-1" },
    { slug: "example-service-3", categorySlug: "example-category-1" },
  ]);
  assert.deepEqual(coveredItems(scope({ allItems: true }), index), index);
  assert.deepEqual(coveredItems(scope({ categorySlugs: ["nails"] }), index), []);
});

test("a pack costs the item price times the pack size less the discount, in whole currency units as the source rounded euros", () => {
  assert.equal(packPrice(7500, 5, 10), 33800);
  assert.equal(packPrice(6000, 3, 15), 15300);
  assert.equal(packPrice(4550, 1, 15), 3900);
  assert.equal(packPrice(8000, 1, 0), 8000);
  assert.equal(packPrice(1250, 2, 10, 0), 2250);
  assert.equal(packPrice(12345, 2, 10, 3), 22000);
  for (const args of [[-1, 1, 10], [10.5, 1, 10], [100, 0, 10], [100, 1.5, 10], [100, 1, 101], [100, 1, -1], [100, 1, 10, 5]] as const) {
    assert.throws(() => packPrice(...(args as unknown as [number, number, number, number?])), RangeError, JSON.stringify(args));
  }
});

test("the pack offer for a gift card checkout is priced from the catalogue, never from the page's total", () => {
  const promo = { _id: "p1", active: true, packSize: 5, discountPercent: 10, ...scope({ categorySlugs: ["example-category-1"] }) };
  const coveredItem = { slug: "example-service-1", categorySlug: "example-category-1", options: [{ minutes: 45, price: 6000 }, { minutes: 60, price: 7000 }] };
  const offer = packOffer(promo, coveredItem, 60);
  assert.deepEqual(offer, { ok: true, pack: { promotionId: "p1", packSize: 5, discountPercent: 10, price: 31500 }, itemPrice: 7000, minutes: 60 });
  assert.deepEqual(packOffer({ ...promo, active: false }, coveredItem, 60), { ok: false, code: "INACTIVE" });
  assert.deepEqual(packOffer(promo, { ...coveredItem, slug: "example-service-2", categorySlug: "example-category-2" }, 60), { ok: false, code: "NOT_COVERED" });
  assert.deepEqual(packOffer(promo, coveredItem, 90), { ok: false, code: "UNKNOWN_OPTION" });
  assert.deepEqual(packOffer(promo, { ...coveredItem, options: [{ minutes: null, price: 7500 }] }, 60), { ok: false, code: "UNKNOWN_OPTION" });
  const yen = packOffer(promo, { ...coveredItem, options: [{ minutes: 60, price: 9999 }] }, 60, 0);
  assert.equal(yen.ok && yen.pack.price, 44996);
});

test("a promotion links to its first catalogue item, else the first item of a category, else the fallback for all items", () => {
  assert.deepEqual(linkTarget(scope({ itemSlugs: ["gone", "example-service-2"] }), index, null), { itemSlug: "example-service-2", categorySlug: "example-category-2" });
  assert.deepEqual(linkTarget(scope({ categorySlugs: ["nails", "example-category-1"] }), index, null), { itemSlug: "example-service-1", categorySlug: "example-category-1" });
  assert.deepEqual(linkTarget(scope({ allItems: true }), index, "example-service-8"), { itemSlug: "example-service-8", categorySlug: "example-category-2" });
  assert.equal(linkTarget(scope({ allItems: true }), index, null), null);
  assert.equal(linkTarget(scope({ allItems: true }), index, "gone"), null);
  assert.equal(linkTarget(scope({ itemSlugs: ["gone"] }), index, "example-service-2"), null);
});

test("the owner's input is checked as the source did: required fields, pack and discount kept within bounds", () => {
  const full = validatePromotionInput({
    title: { en: " Spring pack ", es: "Bono de primavera", fr: "Forfait printemps", "pt-BR": "Pacote" },
    conditions: { en: "Within a year.", es: "" },
    itemSlugs: ["example-service-1", "example-service-1"], categorySlugs: ["example-category-2"], packSize: 5, discountPercent: 10,
  });
  assert.deepEqual(full, { ok: true, value: {
    title: { en: "Spring pack", es: "Bono de primavera", fr: "Forfait printemps", "pt-BR": "Pacote" }, conditions: { en: "Within a year." },
    itemSlugs: ["example-service-1"], categorySlugs: ["example-category-2"], allItems: false, packSize: 5, discountPercent: 10, image: null,
    activateAt: null, deactivateAt: null,
  } });
  const missing = [null, "x", {}, { ...pack, title: undefined }, { ...pack, title: { en: "  " } }, { ...pack, title: { English: "x" } },
    { ...pack, title: { en: 3 } }, { ...pack, packSize: 0 }, { ...pack, packSize: "5" }, { ...pack, packSize: undefined },
    { ...pack, discountPercent: 0 }, { ...pack, discountPercent: Number.NaN }, { ...pack, itemSlugs: [] }, { ...pack, itemSlugs: "example-service-1" },
    { ...pack, itemSlugs: [""] }, { ...pack, allItems: "yes" }, { ...pack, conditions: "none" }, { ...pack, image: { data: "AAAA" } }];
  for (const input of missing) assert.deepEqual(validatePromotionInput(input), { ok: false, code: "MISSING_FIELDS" }, JSON.stringify(input));
  const value = (input: object) => {
    const checked = validatePromotionInput({ ...pack, ...input });
    assert.ok(checked.ok, JSON.stringify(input));
    return checked.value;
  };
  assert.equal(value({ packSize: 500 }).packSize, 100);
  assert.equal(value({ packSize: -3 }).packSize, 1);
  assert.equal(value({ packSize: 2.6 }).packSize, 3);
  assert.equal(validatePromotionInput({ ...pack, packSize: 30 }, { ...DEFAULT_SETTINGS, maximumPackSize: 12 }).ok && 12, 12);
  assert.equal(value({ discountPercent: 150 }).discountPercent, 99);
  assert.equal(value({ discountPercent: -5 }).discountPercent, 1);
  assert.equal(value({ allItems: true, itemSlugs: [] }).allItems, true);
});

test("an image is stored as base64 within the size and type limits, its size measured from the data", () => {
  const image = (data: string, mimeType = "image/png", settings = DEFAULT_SETTINGS) => validatePromotionInput({ ...pack, image: { data, mimeType, bytes: 1 } }, settings);
  const largest = image(base64Of(DEFAULT_SETTINGS.maximumImageBytes));
  assert.ok(largest.ok);
  assert.deepEqual(largest.value.image && { ...largest.value.image, data: largest.value.image.data.length }, {
    data: base64Of(DEFAULT_SETTINGS.maximumImageBytes).length, mimeType: "image/png", bytes: 524288,
  });
  assert.deepEqual(image(base64Of(DEFAULT_SETTINGS.maximumImageBytes + 1)), { ok: false, code: "IMAGE_TOO_LARGE" });
  assert.deepEqual(image(base64Of(10), "image/svg+xml"), { ok: false, code: "IMAGE_TYPE" });
  assert.deepEqual(image("not base64!"), { ok: false, code: "IMAGE_TYPE" });
  assert.deepEqual(image(""), { ok: false, code: "IMAGE_TYPE" });
  assert.deepEqual(image(base64Of(10), "image/jpeg", { ...DEFAULT_SETTINGS, imageTypes: ["png"] }), { ok: false, code: "IMAGE_TYPE" });
  assert.deepEqual(image(base64Of(100), "image/png", { ...DEFAULT_SETTINGS, maximumImageBytes: 99 }), { ok: false, code: "IMAGE_TOO_LARGE" });
  const wrapped = image("AAAA\nAAA=", "IMAGE/WEBP");
  assert.deepEqual(wrapped.ok && wrapped.value.image, { data: "AAAAAAA=", mimeType: "image/webp", bytes: 5 });
});

test("schedule dates are instants with a zone, and the end comes after the start", () => {
  const dates = (activateAt: unknown, deactivateAt: unknown = null) => validatePromotionInput({ ...pack, activateAt, deactivateAt });
  const checked = dates("2026-04-01T08:00:00.000Z", new Date("2026-04-30T22:00:00+02:00"));
  assert.ok(checked.ok);
  assert.deepEqual([checked.value.activateAt, checked.value.deactivateAt], [new Date("2026-04-01T08:00:00Z"), new Date("2026-04-30T20:00:00Z")]);
  const empty = dates("");
  assert.equal(empty.ok && empty.value.activateAt, null);
  for (const [start, end] of [["2026-04-01T10:00", null], ["soon", null], [null, new Date(Number.NaN)], ["2026-04-02T00:00:00Z", "2026-04-01T00:00:00Z"],
    ["2026-04-01T00:00:00Z", "2026-04-01T00:00:00Z"], [5, null]]) {
    assert.deepEqual(dates(start, end), { ok: false, code: "INVALID_DATES" }, JSON.stringify([start, end]));
  }
});

test("a partial input checks and returns only the fields it has; image null removes the image", () => {
  assert.deepEqual(validatePromotionInput({ title: { es: "Bono" } }, DEFAULT_SETTINGS, true), { ok: true, value: { title: { es: "Bono" } } });
  assert.deepEqual(validatePromotionInput({ image: null, packSize: 4 }, DEFAULT_SETTINGS, true), { ok: true, value: { image: null, packSize: 4 } });
  assert.deepEqual(validatePromotionInput({}, DEFAULT_SETTINGS, true), { ok: true, value: {} });
  assert.deepEqual(validatePromotionInput({ itemSlugs: [] }, DEFAULT_SETTINGS, true), { ok: true, value: { itemSlugs: [] } });
  assert.deepEqual(validatePromotionInput({ discountPercent: 0 }, DEFAULT_SETTINGS, true), { ok: false, code: "MISSING_FIELDS" });
  assert.deepEqual(validatePromotionInput({ deactivateAt: "tomorrow" }, DEFAULT_SETTINGS, true), { ok: false, code: "INVALID_DATES" });
});

test("due schedules: a passed start switches on, a passed end switches off, both passed stays off", () => {
  const now = new Date("2026-05-01T12:00:00Z");
  const before = "2026-05-01T11:00:00.000Z";
  const after = new Date("2026-05-01T13:00:00Z");
  assert.deepEqual(dueChanges([
    { _id: "starts", active: false, activateAt: before, deactivateAt: after },
    { _id: "ends", active: true, activateAt: null, deactivateAt: new Date(before) },
    { _id: "both", active: false, activateAt: "2026-05-01T09:00:00Z", deactivateAt: before },
    { _id: "later", active: false, activateAt: after, deactivateAt: null },
    { _id: "running", active: true, activateAt: before, deactivateAt: after },
    { _id: "exact", active: false, activateAt: now, deactivateAt: null },
  ], now), { activate: ["starts", "exact"], deactivate: ["ends"] });
});

test("a new promotion starts switched off and the storefront refuses it until it is on", async () => {
  const time = clock("2026-03-02T10:00:00Z");
  const store = createStore({ now: time.now });
  const promotions = createPromotions({ records: store, now: time.now });
  const created = await promotions.create(pack);
  assert.ok(created.ok);
  const { promotion } = created;
  assert.match(promotion._id, /^[0-9a-f]{24}$/);
  assert.equal(promotion.active, false);
  assert.deepEqual([promotion.createdAt, promotion.updatedAt], [time.now(), time.now()]);
  assert.deepEqual(await store.collection(PROMOTIONS_COLLECTION).findOne({ _id: promotion._id }), promotion);
  assert.deepEqual(await promotions.get(promotion._id), { ok: false, code: "INACTIVE" });
  assert.deepEqual(await promotions.get("000000000000000000000000"), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(await promotions.get(42), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(await promotions.create({ title: { en: "No pack" } }), { ok: false, code: "MISSING_FIELDS" });
  assert.deepEqual(await promotions.list({ activeOnly: true }), []);
  time.advance(5);
  const switched = await promotions.setActive(promotion._id, true);
  assert.ok(switched.ok);
  assert.equal(switched.promotion.active, true);
  assert.deepEqual(switched.promotion.updatedAt, time.now());
  const found = await promotions.get(promotion._id);
  assert.ok(found.ok);
  assert.equal(found.promotion.title.en, "Spring pack");
  assert.deepEqual((await promotions.list({ activeOnly: true })).map((item) => item._id), [promotion._id]);
  assert.deepEqual(await promotions.setActive(promotion._id, "yes"), { ok: false, code: "MISSING_FIELDS" });
  assert.deepEqual(await promotions.setActive("missing", false), { ok: false, code: "NOT_FOUND" });
});

test("schedules switch promotions on and off by the injected clock", async () => {
  const time = clock("2026-03-02T10:00:00Z");
  const promotions = createPromotions({ records: createStore({ now: time.now }), now: time.now });
  const start = new Date(time.now().getTime() + HOUR * 60_000);
  const end = new Date(time.now().getTime() + 3 * HOUR * 60_000);
  const created = await promotions.create({ ...pack, activateAt: start.toISOString(), deactivateAt: end });
  assert.ok(created.ok);
  const id = created.promotion._id;
  assert.deepEqual(await promotions.applySchedules(), { activated: 0, deactivated: 0 });
  time.advance(HOUR);
  const on = await promotions.get(id);
  assert.ok(on.ok);
  assert.deepEqual(on.promotion.updatedAt, start);
  assert.deepEqual(await promotions.applySchedules(), { activated: 0, deactivated: 0 });
  time.advance(2 * HOUR);
  assert.deepEqual(await promotions.get(id), { ok: false, code: "INACTIVE" });
  const late = await promotions.create({ ...pack, activateAt: new Date(time.now().getTime() - 2 * HOUR * 60_000), deactivateAt: new Date(time.now().getTime() - 60_000) });
  assert.ok(late.ok);
  assert.deepEqual(await promotions.applySchedules(), { activated: 0, deactivated: 0 });
  assert.equal((await promotions.list()).every((item) => !item.active), true);
});

test("switching by hand is not undone by a schedule that has already passed; a future schedule is kept", async () => {
  const time = clock("2026-03-02T10:00:00Z");
  const promotions = createPromotions({ records: createStore({ now: time.now }), now: time.now });
  const started = await promotions.create({ ...pack, activateAt: time.now() });
  assert.ok(started.ok);
  assert.equal((await promotions.featured()).length, 1);
  const off = await promotions.setActive(started.promotion._id, false);
  assert.ok(off.ok);
  assert.equal(off.promotion.activateAt, null);
  assert.deepEqual(await promotions.applySchedules(), { activated: 0, deactivated: 0 });
  assert.deepEqual(await promotions.get(started.promotion._id), { ok: false, code: "INACTIVE" });

  const ended = await promotions.create({ ...pack, deactivateAt: new Date(time.now().getTime() + 60_000) });
  assert.ok(ended.ok);
  await promotions.setActive(ended.promotion._id, true);
  time.advance(2);
  assert.deepEqual(await promotions.get(ended.promotion._id), { ok: false, code: "INACTIVE" });
  const again = await promotions.setActive(ended.promotion._id, true);
  assert.ok(again.ok);
  assert.equal(again.promotion.deactivateAt, null);
  assert.equal((await promotions.get(ended.promotion._id)).ok, true);

  const future = new Date(time.now().getTime() + HOUR * 60_000);
  const later = await promotions.create({ ...pack, activateAt: future });
  assert.ok(later.ok);
  const kept = await promotions.setActive(later.promotion._id, false);
  assert.ok(kept.ok);
  assert.deepEqual(kept.promotion.activateAt, future);
  time.advance(HOUR);
  assert.equal((await promotions.get(later.promotion._id)).ok, true);
});

test("the storefront lists the newest active promotions and features as many as featuredCount", async () => {
  const time = clock("2026-03-02T10:00:00Z");
  const records = createStore({ now: time.now });
  const promotions = createPromotions({ records, now: time.now });
  const ids: string[] = [];
  for (const name of ["first", "second", "third"]) {
    const created = await promotions.create({ ...pack, title: { en: name } });
    assert.ok(created.ok);
    ids.push(created.promotion._id);
    await promotions.setActive(created.promotion._id, true);
    time.advance(1);
  }
  const draft = await promotions.create({ ...pack, title: { en: "draft" } });
  assert.ok(draft.ok);
  const titles = (list: Promotion[]) => list.map((item) => item.title.en);
  assert.deepEqual(titles(await promotions.featured()), ["third", "second"]);
  assert.deepEqual(titles(await promotions.featured(5)), ["third", "second", "first"]);
  assert.deepEqual(titles(await promotions.list()), ["draft", "third", "second", "first"]);
  assert.deepEqual(titles(await promotions.list({ activeOnly: true })), ["third", "second", "first"]);
  const one = createPromotions({ records, now: time.now, settings: { featuredCount: 1 } });
  assert.deepEqual(titles(await one.featured()), ["third"]);
  assert.equal(one.settings.featuredCount, 1);
  await assert.rejects(promotions.featured(0), RangeError);
  assert.throws(() => createPromotions({ records, settings: { featuredCount: 0 } }), RangeError);
});

test("an update changes the fields given and keeps the promotion coherent", async () => {
  const time = clock("2026-03-02T10:00:00Z");
  const promotions = createPromotions({ records: createStore({ now: time.now }), now: time.now });
  const created = await promotions.create({ ...pack, image: { data: base64Of(30), mimeType: "image/jpeg" }, activateAt: "2026-04-01T00:00:00Z" });
  assert.ok(created.ok);
  const id = created.promotion._id;
  assert.equal(created.promotion.image?.bytes, 30);
  time.advance(1);
  const renamed = await promotions.update(id, { title: { en: "Example pack", es: "Bono de ejemplo" }, packSize: 3 });
  assert.ok(renamed.ok);
  assert.deepEqual([renamed.promotion.title, renamed.promotion.packSize, renamed.promotion.discountPercent], [{ en: "Example pack", es: "Bono de ejemplo" }, 3, 10]);
  assert.deepEqual(renamed.promotion.updatedAt, time.now());
  assert.deepEqual(renamed.promotion.createdAt, created.promotion.createdAt);
  const plain = await promotions.update(id, { image: null });
  assert.ok(plain.ok);
  assert.equal(plain.promotion.image, null);
  assert.deepEqual(await promotions.update(id, { deactivateAt: "2026-03-30T00:00:00Z" }), { ok: false, code: "INVALID_DATES" });
  assert.deepEqual(await promotions.update(id, { itemSlugs: [] }), { ok: false, code: "MISSING_FIELDS" });
  const widened = await promotions.update(id, { itemSlugs: [], allItems: true });
  assert.ok(widened.ok);
  assert.deepEqual(await promotions.update(id, { image: { data: base64Of(600000), mimeType: "image/png" } }), { ok: false, code: "IMAGE_TOO_LARGE" });
  assert.deepEqual(await promotions.update("missing", { packSize: 2 }), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(await promotions.update(undefined, {}), { ok: false, code: "NOT_FOUND" });
});

test("remove deletes a promotion", async () => {
  const promotions = createPromotions({ records: createStore() });
  const created = await promotions.create(pack);
  assert.ok(created.ok);
  assert.deepEqual(await promotions.remove(created.promotion._id), { ok: true });
  assert.deepEqual(await promotions.remove(created.promotion._id), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(await promotions.remove(null), { ok: false, code: "NOT_FOUND" });
  assert.deepEqual(await promotions.list(), []);
});

test("ensureIndexes creates the storefront's list index", async () => {
  const records = createStore();
  await createPromotions({ records }).ensureIndexes();
  assert.deepEqual(await records.collection(PROMOTIONS_COLLECTION).listIndexes(), [{ key: { active: 1, createdAt: -1 } }]);
});

test("the records export carries promotions to another store with their dates and images (migration.json)", async () => {
  const time = clock("2026-03-02T10:00:00Z");
  const source = createStore({ now: time.now });
  const promotions = createPromotions({ records: source, now: time.now });
  await promotions.ensureIndexes();
  const created = await promotions.create({ ...pack, image: { data: base64Of(12), mimeType: "image/gif" }, deactivateAt: "2027-01-01T00:00:00Z" });
  assert.ok(created.ok);
  const exported = source.exportAll();
  const lines = exported.trim().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(lines.map((line) => line.collection), [PROMOTIONS_COLLECTION, PROMOTIONS_COLLECTION]);
  assert.equal(lines[1].document.createdAt.$date, "2026-03-02T10:00:00.000Z");
  const target = createStore({ now: time.now });
  assert.deepEqual(target.importAll(exported), { collections: 1, records: 1 });
  const moved = await createPromotions({ records: target, now: time.now }).list();
  assert.deepEqual(moved, [created.promotion]);
  assert.ok(moved[0].deactivateAt instanceof Date);
});

test("the web entry holds the pure functions and the server entry adds the service", () => {
  assert.equal("createPromotions" in web, false);
  for (const name of ["coversItem", "coveredItems", "packPrice", "packOffer", "linkTarget", "validatePromotionInput", "dueChanges", "settingsFrom", "installedSettings"]) {
    assert.equal(typeof (web as Record<string, unknown>)[name], "function", name);
  }
  assert.equal(PROMOTIONS_COLLECTION, "promotions");
});

test("the example features Example Shop's spring pack and prices it for the gift card checkout", async () => {
  const time = clock("2026-03-02T10:00:00Z");
  const result = await springPack(createStore({ now: time.now }), time.now);
  assert.deepEqual(result, {
    title: "Spring pack",
    link: { itemSlug: "example-service-1", categorySlug: "example-category-1" },
    covered: [{ slug: "example-service-1", categorySlug: "example-category-1" }],
    offer: { ok: true, pack: { promotionId: result.offer.ok ? result.offer.pack.promotionId : "", packSize: 5, discountPercent: 10, price: 31500 }, itemPrice: 7000, minutes: 60 },
  });
});
