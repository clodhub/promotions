import { coveredItems, createPromotions, linkTarget, packOffer, type RecordsStore } from "../implementation/server/index.ts";

// Example Shop's catalogue index and one item's options, as shop-catalogue's query gives them.
const index = [
  { slug: "example-service-1", categorySlug: "example-category-1" },
  { slug: "example-service-2", categorySlug: "example-category-2" },
];
const serviceOne = {
  slug: "example-service-1",
  categorySlug: "example-category-1",
  options: [{ minutes: 45, price: 6000 }, { minutes: 60, price: 7000 }],
};

// The owner schedules a spring pack of five sessions at 10% off; the home page features it, links it to its item and
// prices the pack the application hands to the gift card checkout.
export async function springPack(records: RecordsStore, now: () => Date) {
  const promotions = createPromotions({ records, now });
  await promotions.ensureIndexes();
  const created = await promotions.create({
    title: { en: "Spring pack", es: "Bono de primavera" },
    conditions: { en: "Five sessions, to be used within a year." },
    itemSlugs: ["example-service-1"],
    packSize: 5,
    discountPercent: 10,
    activateAt: now().toISOString(),
  });
  if (!created.ok) throw new Error(created.code);
  const [featured] = await promotions.featured();
  return {
    title: featured.title.en,
    link: linkTarget(featured, index, null),
    covered: coveredItems(featured, index),
    offer: packOffer(featured, serviceOne, 60),
  };
}
