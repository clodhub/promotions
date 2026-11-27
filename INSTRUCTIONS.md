# Promotions instructions

## For the agent
Select this component for the promotions slot when the shop sells packs of sessions (the recipe's promotions feature). Leave the settings at their defaults unless the owner asks for larger packs or images. Connect `records` to the records slot's component. The application's gift card route joins promotions and gift cards: it prices the pack with `packOffer` and passes `offer.pack` to gift cards' checkout.

- Select package `pkg:clod/com.clodhub/promotions` version `0.1.0`.
- Settings to configure:
  - `maximumPackSize` (integer; optional; default `100`)
  - `maximumImageBytes` (integer; optional; default `524288`)
  - `featuredCount` (integer; optional; default `2`)
  - `imageTypes` (string, label; optional; default `jpeg png webp gif`)
- Connect the provided `promotions` (1.0.0) to the application: its gift card route, storefront pages and the owner's page.
- Supply `records` (1.0.0) from the records slot's component.
- No accounts or keys are needed.

## For the developer
Nothing to supply. Call `ensureIndexes()` once at start and keep the owner's routes behind staff-access. Send schedule times as instants with their zone (JSON's Date text). Show prices with money's `formatMoney`; `packPrice` already rounds packs to whole currency units.

## How to check
From the component directory:

- `node --test tests/web.test.ts` (web, required-local; tools: node 26.5)
- `python3 -m clod review <digest> --store STORE --policy POLICY --trusted --allow-network` runs the packaged checks.
