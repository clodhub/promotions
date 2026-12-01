# Source mapping

Reference revision: `219d7dc979278f850fe0efd83c5e11eee26c3217` of `george-mcintyre/totalsculpt` (the totalsculpt.com web monorepo). Paths below are relative to that repository's root.

- `implementation/web/promotions.ts` <- the rules the source spread over its routes and pages:
  - the document: `web/apps/beauty-center/src/lib/collections.ts:27-49` (`LocalizedText`, `PromotionDoc`);
  - the limits: `web/apps/beauty-center/src/app/api/promotions/route.ts:7-8` (512 KB, JPEG, PNG, WebP, GIF), `:88-89,155-158` (pack size 1 to 100, discount 1 to 99), `web/apps/beauty-center/src/app/api/promotions/featured/route.ts:9` (two featured);
  - `coversItem`: `web/apps/beauty-center/src/app/api/gift-cards/checkout/route.ts:44-46`;
  - `coveredItems`: `web/apps/beauty-center/src/app/api/promotions/treatments/route.ts:24-64`;
  - `packPrice`: `web/apps/beauty-center/src/app/[locale]/gift-cards/page.tsx:99-106`, `web/apps/beauty-center/src/app/[locale]/promotions/page.tsx:77-84`, `web/apps/beauty-center/src/app/[locale]/services/[category]/[treatment]/promotion-banner.tsx:83-92`;
  - `packOffer`: `web/apps/beauty-center/src/app/api/gift-cards/checkout/route.ts:33-63`;
  - `linkTarget`: `web/apps/beauty-center/src/app/[locale]/page.tsx:62-106` (`buildPromotionLink`), `web/apps/beauty-center/src/app/[locale]/promotions/page.tsx:144-165`;
  - `validatePromotionInput`: `web/apps/beauty-center/src/app/api/promotions/route.ts:51-98` (create), `:111-163` (update), `:71-79,134-146` (image), `web/apps/beauty-center/src/app/[locale]/admin/promotions/page.tsx:259-319` (the form's payload, the image read as base64);
  - `dueChanges`: `web/apps/beauty-center/src/lib/promotions.ts:3-16`.
  - Generalised: titles and conditions in any number of languages (the source required `en` and `es`); the source's services become items, `redemptionsTotal` becomes `packSize`, `allTreatments` becomes `allItems`; the three image fields become one `image` object; prices in minor units, rounded to whole currency units of any currency (`minorDigits`); the limits are settings; ids are text.
  - Also: an item is covered only by all items, its own slug or its own category; the pack is priced from the catalogue option; the image size is measured from the data; schedule dates must carry their zone, and an end before the start is refused.
  - Added: `checkValues`, the check that a promotion covers something.
- `implementation/server/service.ts` <- `web/apps/beauty-center/src/lib/promotions.ts:3-16` (`applySchedules`), `web/apps/beauty-center/src/app/api/promotions/route.ts:30-44` (list, newest first, active only for the storefront), `:46-104` (create, switched off), `:106-177` (update), `:179-197` (delete), `:199-221` (switch on or off), `web/apps/beauty-center/src/app/api/promotions/[id]/route.ts:10-32` (one promotion; an inactive one refused), `web/apps/beauty-center/src/app/api/promotions/featured/route.ts:5-12` and `web/apps/beauty-center/src/app/[locale]/page.tsx:108-112` (featured), `web/apps/beauty-center/src/lib/collections.ts:131-134` (the collection `promotions`).
  - Generalised: the records store and the clock are passed in; every list applies the due schedules first, as each source route did; a promotion whose start and end have both passed is left off without switching it on and off again.
  - Also: switching a promotion off by hand clears a start that has passed, and switching it on clears an end that has passed, so the next schedule check keeps the choice.
  - Added: `ensureIndexes`.
  - Left behind: the per-route PIN checks (staff-access), the error texts chosen by `Accept-Language` (`route.ts:10-19`), `ObjectId` ids.
- `implementation/web/settings.ts`: new; the settings template clod renders at install.
- `implementation/web/index.ts`, `implementation/server/index.ts`: new; the entry modules.
- `tests/web.test.ts`: new; the source behaviours kept are named in the test names.
- `examples/consumer.ts`: new.
- Left behind in the application: the promotions page, the promotion banner and the owner's page (`web/apps/beauty-center/src/app/[locale]/promotions/page.tsx`, `.../services/[category]/[treatment]/promotion-banner.tsx`, `.../admin/promotions/page.tsx`), the item image shown for a promotion of one item without its own image (`promotions/page.tsx:203-210`), and the payment line item text (`app/api/gift-cards/checkout/route.ts:55-56`). The gift card for a pack (its sessions) is gift-cards' (`web/apps/beauty-center/src/lib/gift-fulfilment.ts:122-125`).
