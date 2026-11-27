# Promotions component

## Purpose and facilities
A promotion is a pack of sessions of one catalogue item at a discount, such as five massages at 10% off, with a title and conditions in each of the shop's languages, an optional image and a schedule that switches it on and off. The pack is sold as a gift card for that many sessions: the application takes the pack this component prices (`packOffer`) to gift cards' checkout. The rules (which items a promotion covers, the pack price in whole currency units, where its card links, the checks on the owner's form and which schedules are due) are pure and run the same in the browser and on the server; the server keeps the promotions in the records store the application passes.

Facilities: `promotions` (Promotions with scheduled switching on and off, pack prices, covered items and links, kept in a records store).

## User inputs
`maximumPackSize` bounds the sessions in a pack: a larger pack is lowered to it, as the source lowered packs to 100. `maximumImageBytes` and `imageTypes` limit the image kept in each promotion (512 KB of JPEG, PNG, WebP or GIF by default; `imageTypes` lists image subtypes separated by spaces). `featuredCount` is how many promotions the home page features.

- `maximumPackSize` (integer; optional; default `100`)
- `maximumImageBytes` (integer; optional; default `524288`)
- `featuredCount` (integer; optional; default `2`)
- `imageTypes` (string, label; optional; default `jpeg png webp gif`)

## Artefacts and dependencies
`component.json` maps every `implementation/` source into `components/promotions/`:

- `implementation/server/index.ts` -> `components/promotions/server/index.ts`
- `implementation/server/service.ts` -> `components/promotions/server/service.ts`
- `implementation/web/index.ts` -> `components/promotions/web/index.ts`
- `implementation/web/promotions.ts` -> `components/promotions/web/promotions.ts`
- `implementation/web/settings.ts` -> `components/promotions/web/settings.ts`

Dependencies: none.
`tools.lock.json` pins verification tools: node 26.5. Licence: `Apache-2.0` (`LICENCE`, `NOTICE`).

## Provided interfaces
- `promotions` version 1.0.0: `interfaces/promotions.json` (OpenRPC). The web entry module `web/index.ts` has the pure rules; the server entry module `server/index.ts` adds `createPromotions`. The stored document is described by `interfaces/promotion.schema.json`.

## Required interfaces
- `records` version 1.0.0 (`interfaces/required-records.json`): the records slot's store (memory-records or mongodb-records), passed to `createPromotions` as `records`. The web entry module needs nothing.

## Integration
The application creates the service once per process with `createPromotions({ records })` and calls `ensureIndexes()` at start. The owner's routes (behind staff-access) call `create`, `update`, `setActive`, `remove` and `list()`; the storefront's routes call `list({ activeOnly: true })`, `featured()` and `get(id)`, each of which applies the due schedules first. Pages import `coveredItems`, `linkTarget` and `packPrice` from `web/index.ts` and give them the catalogue's `index()` to show the covered items and their pack prices. To sell a pack, the gift card route calls `get(id)`, then `packOffer(promotion, catalogue.item(slug, language), minutes, money.minorDigits(currency))`, and passes `offer.pack` to gift cards' `checkout(purchase, urls, { pack })`; promotions never imports gift cards. Schedule times are instants: the owner's page turns its wall-clock times into instants with opening-hours' `zonedInstant` before sending them.

## Visual definition and connected examples
`visual/definition.json` maps its ports to the provided and required interfaces. `visual/examples/connected.json` connects the component to an illustrative application consumer. Both image formats and a text description are retained under `visual/output/`.

## Infrastructure
No service or account. Promotions are documents in the records collection `promotions` (`PROMOTIONS_COLLECTION`), images included, so each document is at most `maximumImageBytes` of image (a third more as base64) plus a few kilobytes.

## Verification
`tests/web.test.ts` checks the settings template and its defaults; coverage; covered items; pack prices and offers priced from the catalogue; links; the form checks; due schedules; the service over the records fixture (creation, schedules by an injected clock, switching by hand, featured and listed promotions, updates, removal, indexes); the records export carried to another store; and the example. The promotions class suite (`classes/promotions-class/check.mjs`) checks the same contract against any implementation.

- `node --test tests/web.test.ts` (web, required-local; tools: node 26.5)

## Scenarios and presentation
Example Studio schedules a spring pack of five Relaxing Massages at 10% off for April. It switches on when April starts, the home page features it and links to the massage, and the 60-minute pack sells as a five-session gift card for 338 euros (5 x 75 euros less 10%, rounded to whole euros). The owner switches another promotion off early by hand and it stays off although its start date has passed.

## Updates and removal
Patch updates replace the files only; promotions stay in the records store in the form `interfaces/promotion.schema.json` describes. Removing the component leaves the collection `promotions` in the store; gift cards already sold for a promotion keep their sessions.
