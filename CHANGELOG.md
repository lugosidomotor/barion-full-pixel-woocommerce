# Changelog

All notable changes to **Barion Full Pixel for WooCommerce** will be documented in this file.

## [1.0.3] - 2026-11-27

### Fixed
- **Failed order `purchase` (`step: -1`) under Flatsome:** Hooked `woocommerce_before_thankyou` in addition to `woocommerce_thankyou` (guarded by `$thankyou_rendered`). Flatsome's custom `checkout/thankyou.php` only invokes `woocommerce_thankyou` in the non-failed branch, whereas `woocommerce_before_thankyou` runs for all verified orders (including `failed`).
- **Classic cart page `removeFromCart` tracking:** Classic WooCommerce `cart.js` removes items via an XHR GET request and swaps only `.woocommerce-cart-form` (or `.woocommerce` when emptied), discarding `<script>` tags in `<head>`/`<footer>`. The plugin now skips draining the session queue into `window.bfpwPixelData` during XHR requests and instead emits `<script class="bfpw-inline-cart-events">` inside `woocommerce_after_cart_table` and `woocommerce_cart_is_empty`, consumed on `updated_wc_div`, `wc_cart_emptied`, and `item_removed_from_classic_cart`.

## [1.0.2] - 2026-11-27

### Security
- **Thank-you order data gated strictly behind WooCommerce access checks:** Moved thank-you `purchase` and order `emailHash` rendering out of `wp_enqueue_scripts` into the `woocommerce_thankyou` hook (inside `checkout/thankyou.php`), which WooCommerce only executes after verifying logged-in customer ownership and guest email verification. No order data is emitted in page HTML when WooCommerce prompts for login or email verification.

### Fixed
- **Prevented lost `purchase` events when Pixel/consent was not yet active:** Removed premature server-side order meta marking (`_bfpw_barion_purchase_tracked`). Purchase deduplication is now handled client-side (`localStorage` + `sessionStorage` via `purchase-{orderId}-{step}`) and only marked after `window.bp('track', 'purchase', ...)` actually executes with active marketing consent, paired with a server-side 24-hour recency guard (`bfpw_purchase_max_age`). The plugin now performs **zero database writes**.
- **Prevented false successful `purchase` tracking on unpaid/pending Barion orders:** Unpaid `pending` (and unpaid `barion` `on-hold`) orders are no longer reported as `step: 4`. Barion orders emit `step: 4` only when `$order->is_paid()`, failed/cancelled orders emit `step: -1`, and offline confirmed orders (`bacs`, `cod`, `cheque` in `processing`/`completed`/`on-hold`) continue to emit `step: 4`.

### Changed
- Expanded `tests/pixel.test.mjs` with thank-you pixel-failure, consent-rejection, reload-dedup, and static security assertions.

## [1.0.1] - 2026-11-27

### Fixed
- **Prevented `addToCart` / `removeFromCart` replay duplicates across page loads:** WooCommerce caches cart fragments in `sessionStorage` and replays them on `wc_fragments_loaded`. Queued cart events now include a unique `eventId` and are deduplicated in `sessionStorage` so each cart mutation fires strictly once.
- **Eliminated `bp.js` `Invalid key` error events:** Scoped product payload properties strictly to live `pixel.barion.com/bp.js` allow-lists per event (`contentView` / `customizeProduct` exclude `totalItemPrice`; `addToCart` / `removeFromCart` exclude `imageUrl`; `contents[]` items include both).
- **Prevented WP Rocket page-cache pollution:** Session-queued cart events are now drained into inline page HTML only on uncacheable pages (`is_cart()`, `is_checkout()`, `is_user_logged_in()`, or `POST` requests), never on cacheable product/category pages based on `woocommerce_items_in_cart`.
- **Lighter thank-you page persistence:** Switched order deduplication flag saving from `$order->save()` to `$order->save_meta_data()` to avoid triggering unrelated order-update hooks.
- **Hardened inline JSON script encoding:** Added `JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT` flags to `wp_json_encode()` for both `window.bfpwPixelData` and `#bfpw-cart-events` to prevent `</script>` / `<!--` breakout (e.g. from search queries).

### Changed
- Updated `WC tested up to` header to `11.3`.
- Added automated `tests/pixel.test.mjs` covering multi-page fragment deduplication, GDPR consent gating, and `bp.js` schema allow-list assertions.

## [1.0.0] - 2026-11-27

### Added
- Full Barion Pixel e-commerce event tracking (`contentView`, `customizeProduct`, `categorySelection`, `search`, `addToCart`, `removeFromCart`, `initiateCheckout`, `addPaymentInfo`, `initiatePurchase`, `purchase`).
- Strict GDPR consent gate integrating with CookieYes (`cookieyes_banner_load`, `cookieyes_consent_update`, `getCkyConsent()`, cookie fallback) and WP Consent API (`wp_has_consent`, `wp_listen_for_consent_change`).
- Barion consent lifecycle commands: `grantConsent`, `rejectConsent`, and `revokeConsent`.
- Privacy-first `setEncryptedEmail` identity tracking using lowercase UTF-8 **SHA-1** hashing (PHP server-side + zero-dependency pure-JS client-side).
- Native WooCommerce `woocommerce_add_to_cart_fragments` bridge for AJAX & non-AJAX cart mutations without exposing custom unauthenticated AJAX/REST endpoints.
- WooCommerce HPOS (`custom_order_tables`) compatibility declaration and order-key-verified, meta-deduplicated `purchase` tracking (including `step: -1` for failed/cancelled orders).
- Developer customization filters: `bfpw_is_enabled`, `bfpw_consent_category`, `bfpw_unit_label`, plus optional `window.bfpwDebug = true` console diagnostics.
- Automated Node.js SHA-1 test suite and GitHub Actions CI + Release ZIP workflow.
