=== Barion Full Pixel for WooCommerce ===
Contributors: lugosidomotor
Tags: barion, barion pixel, woocommerce, gdpr, cookieyes, analytics
Requires at least: 6.0
Tested up to: 6.8
Requires PHP: 8.0
Stable tag: 1.0.3
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Lightweight, zero-dependency Full Barion Pixel e-commerce event tracking for WooCommerce with strict GDPR consent gating (CookieYes & WP Consent API).

== Description ==

Builds directly on top of your existing Barion Payment Gateway Base Pixel (`window.bp()`) to implement all mandatory and recommended Full Barion Pixel e-commerce events so your WooCommerce store can qualify for Barion Advanced transaction fee tiers.

Features:
* Strict opt-in GDPR consent gate for CookieYes and WP Consent API (`grantConsent`, `rejectConsent`, `revokeConsent`)
* Complete funnel tracking: `contentView`, `customizeProduct`, `categorySelection`, `search`, `addToCart`, `removeFromCart`, `initiateCheckout`, `addPaymentInfo`, `initiatePurchase`, `purchase`
* Privacy-first SHA-1 `setEncryptedEmail` identity tracking (never transmits raw emails)
* WooCommerce HPOS compatible with order-key verification and purchase deduplication
* Zero external dependencies, zero custom SQL queries, zero custom AJAX/REST endpoints

== Installation ==

1. Download `barion-full-pixel-woocommerce.zip` from the latest GitHub Release.
2. In WordPress Admin, navigate to Plugins -> Add New -> Upload Plugin.
3. Upload the ZIP file, install, and activate.
4. Purge your page cache (e.g., WP Rocket).

== Changelog ==

= 1.0.3 =
* Fixed failed order `purchase` (`step: -1`) under Flatsome by also hooking `woocommerce_before_thankyou`.
* Fixed classic cart page `removeFromCart` tracking during `cart.js` XHR updates (including last-item removal under WP Rocket) via `woocommerce_after_cart_table` and `woocommerce_cart_is_empty`.

= 1.0.2 =
* Security: moved thank-you order data emission strictly into `woocommerce_thankyou` so no order data is ever rendered when WooCommerce requires login or guest email verification.
* Fixed lost `purchase` events by moving deduplication client-side (`localStorage` + `sessionStorage`) only after `window.bp()` actually executes (with 24h order recency guard and zero DB writes).
* Fixed false `step: 4` `purchase` tracking on unpaid/pending Barion orders (`barion` orders now require `$order->is_paid()`; `pending` orders are skipped; `failed`/`cancelled` emit `step: -1`).

= 1.0.1 =
* Fixed duplicate `addToCart` / `removeFromCart` replays from WooCommerce cached `sessionStorage` cart fragments via `eventId` deduplication.
* Removed disallowed event keys (`totalItemPrice` from `contentView`/`customizeProduct`, `imageUrl` from `addToCart`/`removeFromCart`) to eliminate `bp.js` `Invalid key` error pings.
* Restricted server-side session queue draining to uncacheable pages (prevents WP Rocket cache pollution).
* Switched thank-you deduplication persistence to `$order->save_meta_data()`.
* Hardened inline `<script>` JSON encoding with `JSON_HEX_*` flags.

= 1.0.0 =
* Initial release.
