<p align="center">
  <img src="docs/assets/hero-banner.svg" alt="Barion Full Pixel for WooCommerce" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/lugosidomotor/barion-full-pixel-woocommerce/releases/latest">
    <img src="https://img.shields.io/github/v/release/lugosidomotor/barion-full-pixel-woocommerce?style=flat-square&color=1994D2" alt="Latest Release" />
  </a>
  <a href="https://github.com/lugosidomotor/barion-full-pixel-woocommerce/actions/workflows/release.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/lugosidomotor/barion-full-pixel-woocommerce/release.yml?style=flat-square&label=CI" alt="CI Status" />
  </a>
  <img src="https://img.shields.io/badge/PHP-8.0%2B-777BB4?style=flat-square" alt="PHP 8.0+" />
  <img src="https://img.shields.io/badge/WooCommerce-7.0%2B%20%7C%20HPOS-96588A?style=flat-square" alt="WooCommerce HPOS Ready" />
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-GPL--2.0--or--later-10B981?style=flat-square" alt="License GPL-2.0-or-later" />
  </a>
</p>

<p align="center">
  <strong>Lightweight, zero-dependency Full Barion Pixel tracking for WooCommerce with strict GDPR consent gating.</strong><br/>
  Built directly against live <code>pixel.barion.com/bp.js</code> validation rules so your store passes the Barion Advanced tier audit on the first try.
</p>

---

## Why This Plugin Exists

The standard free WooCommerce Barion Payment Gateway plugin (`pay-via-barion-for-woocommerce`) only loads the **Base Barion Pixel** (mandatory fraud prevention). To unlock **Barion Smart Gateway Advanced** pricing — reducing transaction fees by **0.30% to 0.40% across all turnover brackets** (both Fix and IC++) — Barion requires a verified **Full Barion Pixel** implementation with GDPR-compliant marketing consent.

Most stores either pay recurring annual subscription fees for bloated tracking plugins or attempt fragile DOM scraping in Google Tag Manager. **Barion Full Pixel for WooCommerce** takes a cleaner approach:

- **Builds on your existing Base Pixel** — never double-loads `bp.js` or touches your Barion checkout gateway.
- **Zero external dependencies** — 1 PHP file + 1 vanilla JS file (~28 KB total, no Composer packages, no external crypto libs).
- **Strict GDPR opt-in gate** — integrates natively with **CookieYes** (Web App JS API + cookie fallback) and the **WP Consent API**; emits zero marketing events or identity hashes until marketing consent is granted.
- **Zero custom attack surface** — no custom SQL queries, zero database writes, no admin forms, no file uploads, and no custom unauthenticated AJAX/REST endpoints.
- **Cache & HPOS safe** — works seamlessly with WP Rocket and WooCommerce High-Performance Order Storage (HPOS), rendering thank-you data strictly inside `woocommerce_thankyou` (after WooCommerce's own login / guest email verification checks).

---

## Quick Installation (1 Minute)

### Prerequisites
1. **WooCommerce 7.0+** (Classic `[woocommerce_checkout]` shortcode) and **PHP 8.0+**.
2. **Base Barion Pixel** already active (e.g., `Barion Payment Gateway for WooCommerce` with your `Barion Pixel ID` configured).
3. A supported Cookie Consent banner (**CookieYes** or any **WP Consent API** compatible CMP).

### Install from Release Artifact
1. Download the latest **`barion-full-pixel-woocommerce.zip`** from [**GitHub Releases**](https://github.com/lugosidomotor/barion-full-pixel-woocommerce/releases/latest).
2. In WordPress Admin, go to **Plugins → Add New → Upload Plugin**.
3. Upload `barion-full-pixel-woocommerce.zip`, click **Install Now**, then **Activate**.
4. Purge your page cache (e.g., WP Rocket / Cloudflare).

There is **no settings screen** — the plugin automatically reads your existing `woocommerce_barion_settings['barion_pixel_id']` and hooks directly into `window.bp()`.

---

## System Architecture

<p align="center">
  <img src="docs/assets/architecture.svg" alt="System Architecture Diagram" width="100%" />
</p>

### How Cart & AJAX Tracking Works Without Custom Endpoints
Themes like Flatsome trigger both classic form POST submissions and AJAX add-to-cart / mini-cart removals. Instead of scraping fragile HTML or exposing a custom `wp_ajax_nopriv_*` endpoint:
1. Server-side WooCommerce hooks (`woocommerce_add_to_cart`, `woocommerce_remove_cart_item`) push exact `WC_Product` payloads into `WC()->session`.
2. For AJAX mutations, the plugin hooks WooCommerce's native `woocommerce_add_to_cart_fragments` filter to deliver the queued JSON inside a tiny `<script id="bfpw-cart-events" type="application/json">` element.
3. For non-AJAX redirects, the queue is drained on the next page load into `window.bfpwPixelData.events`.
4. Client-side JS consumes the events **only when marketing consent is active**.

---

## GDPR Consent Gate

<p align="center">
  <img src="docs/assets/consent-flow.svg" alt="GDPR Consent Gate State Machine" width="100%" />
</p>

The plugin enforces a strict **opt-in by default** state machine:

| User Action | Consent Signal Sent to Barion | Full Pixel Marketing Events | Base Pixel (Fraud) |
| :--- | :--- | :---: | :---: |
| Before banner interaction | *(none)* | Blocked | Active (`Art. 6(1)(f)`) |
| Accepts `advertisement` / `marketing` | `bp('consent', 'grantConsent')` | **Active** (`Art. 6(1)(a)`) | Active |
| Rejects `advertisement` / `marketing` | `bp('consent', 'rejectConsent')` | Blocked | Active |
| Revokes previously granted consent | `bp('consent', 'revokeConsent')` + `rejectConsent` | **Immediately Stopped** | Active |

> See [**docs/COOKIEYES-GDPR.md**](docs/COOKIEYES-GDPR.md) for CookieYes configuration, privacy policy requirements (including Barion's independent controller status), and footer acceptance banner rules.

---

## Tracked E-Commerce Funnel (11 Events)

<p align="center">
  <img src="docs/assets/event-funnel.svg" alt="Full Barion Pixel E-Commerce Funnel" width="100%" />
</p>

Every event payload is built directly from WooCommerce objects and verified against the mandatory keys enforced inside live `pixel.barion.com/bp.js`:

| Event | Method | Trigger | Mandatory & Key Properties |
| :--- | :--- | :--- | :--- |
| **`grantConsent`** ★ | `bp('consent', ...)` | Marketing consent granted | — |
| **`rejectConsent`** ★ | `bp('consent', ...)` | Marketing consent rejected | — |
| **`revokeConsent`** | `bp('consent', ...)` | Granted consent later revoked | — |
| **`setEncryptedEmail`** ★ | `bp('identity', ...)` | Logged-in user, checkout `#billing_email`, thank-you page | 40-char lowercase **SHA-1** hex (never transmits raw email) |
| **`contentView`** ★ | `bp('track', ...)` | Single product page | `id` (SKU or ID), `contentType: 'Product'`, `name`, `unit`, `unitPrice`, `currency`, `quantity`, `category`, `imageUrl` |
| **`customizeProduct`** | `bp('track', ...)` | Variable product variation selected (`found_variation`) | Same product item + `variant` |
| **`categorySelection`** | `bp('track', ...)` | Product category archive | `id`, `name`, `category` (pipe-delimited hierarchy), `contentType: 'Page'` |
| **`search`** | `bp('track', ...)` | Storefront search results | `searchString`, `totalResults`, `currency`, `contentType: 'Product'`, `contents[]` (top 20) |
| **`addToCart`** ★ | `bp('track', ...)` | AJAX & POST add-to-cart (simple + variable) | `id`, `contentType`, `name`, `unit`, `unitPrice`, `totalItemPrice`, `currency`, `quantity`, `category`, `variant` (`eventId` deduped) |
| **`removeFromCart`** | `bp('track', ...)` | Cart & mini-cart item removal | Same cart item payload with removed `quantity` (`eventId` deduped) |
| **`initiateCheckout`** ★ | `bp('track', ...)` | Checkout page load | `contents[]`, `step: 1`, `revenue`, `currency`, `contentType: 'Product'` |
| **`addPaymentInfo`** | `bp('track', ...)` | Default & changed payment method on checkout | `contents[]`, `step: 2`, `paymentMethod`, `revenue`, `currency` |
| **`initiatePurchase`** | `bp('track', ...)` | Checkout `checkout_place_order` submission | `contents[]`, `step: 3`, `revenue`, `currency` |
| **`purchase`** ★ | `bp('track', ...)` | Thank-you page (`woocommerce_thankyou` hook) | `contents[]`, `currency`, `step: 4` (paid/confirmed) or `-1` (failed/cancelled; unpaid `pending` skipped), `revenue`, `orderNumber` — client-side `localStorage` dedup after `bp()` executes |

*★ = Core mandatory events required for Barion Full Pixel audit approval.*

---

## Security & Minimal Attack Surface

Designed to be a "set and forget" internal-grade plugin that does not require constant security patching:

- **No custom SQL queries & zero database writes** — reads WooCommerce CRUD objects only and leaves nothing behind if deactivated.
- **No unauthenticated custom endpoints** — zero `wp_ajax_nopriv_*` or custom REST routes.
- **WooCommerce-enforced order access** — thank-you order data is emitted exclusively inside `woocommerce_thankyou`, after WooCommerce verifies order key, customer login, and guest email verification.
- **Strict escaping** — all PHP-to-JS data passes through `wp_json_encode()` with `JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT` and `wp_strip_all_tags()`.
- **Privacy-first identity hashing** — customer emails are normalized (`trim` + `lowercase`) and hashed with **SHA-1** before leaving the page (`php sha1()` on server, built-in zero-dependency UTF-8 `sha1()` in JS).

---

## Verification & Barion Audit Checklist

### 1. Live Browser Debug Mode
Open Chrome DevTools → Console on your storefront and enable verbose logging:

```javascript
window.bfpwDebug = true;
```

### 2. DevTools Network Verification (Incognito Window)
Filter the **Network** tab by `pixel.barion.com`:
1. **Reject cookies:** Verify `rejectConsent` fires and **zero** `contentView` / `addToCart` / `setEncryptedEmail` requests appear.
2. **Accept cookies:** Verify `grantConsent` fires, followed by `contentView` on a product page, `addToCart` when adding to cart, `initiateCheckout` + `addPaymentInfo` on checkout, and `purchase` on the thank-you page.
3. **Zero validation errors:** Confirm there are **no** requests with `event_name=error`.

### 3. Before Requesting Barion Audit
- [ ] Privacy Policy updated to include Full Barion Pixel marketing processing (`GDPR Art. 6(1)(a)`) and Barion Payment Zrt. as an independent data controller.
- [ ] CookieYes lists Barion marketing tracking under the `Advertisement` category.
- [ ] Storefront footer and checkout display the **current unmodified official Barion acceptance logo strip** (Visa, Mastercard, Apple Pay, Google Pay — no discontinued Maestro / Visa Electron marks).
- [ ] Request Full Barion Pixel audit and **Advanced** tier upgrade via the Barion Merchant Portal (**Customer Center / Ügyfélközpont**).

---

## Developer Filters

Customize behavior from your child theme or a companion snippet without modifying plugin files:

```php
// Change the CookieYes consent category slug (default: 'advertisement')
add_filter( 'bfpw_consent_category', fn() => 'analytics' );

// Override the unit label sent in product items (default: 'db' for hu_*, 'pcs' otherwise)
add_filter( 'bfpw_unit_label', fn() => 'pcs' );

// Force-enable if your Base Barion Pixel is injected via GTM instead of the Barion gateway plugin
add_filter( 'bfpw_is_enabled', '__return_true' );

// Adjust maximum order age (in seconds) eligible for thank-you `purchase` tracking (default: 86400 / 24h)
add_filter( 'bfpw_purchase_max_age', fn() => 2 * DAY_IN_SECONDS );
```

---

## Building & Testing Locally

```bash
# Run JS syntax check and automated test suites (SHA-1, dedup, GDPR gate, bp.js schema)
node --check assets/js/barion-full-pixel.js
node tests/sha1.test.mjs
node tests/pixel.test.mjs

# Build a clean, WordPress-ready plugin ZIP into dist/
bash scripts/build-zip.sh
```

---

## Magyar összefoglaló (Quick Guide)

Ez a könnyűsúlyú, külső függőségektől mentes WooCommerce kiegészítő a meglévő Barion fizetési kapu **Base Pixeljére** épülve beköti a **Teljes (Full) Barion Pixel** összes kötelező és ajánlott e-commerce eseményét, szigorú **CookieYes / GDPR** hozzájárulás-kezeléssel.

- **Telepítés:** Töltsd le a legfrissebb `barion-full-pixel-woocommerce.zip` fájlt a [Releases](https://github.com/lugosidomotor/barion-full-pixel-woocommerce/releases/latest) oldalról → *WP Admin → Bővítmények → Új hozzáadása → Bővítmény feltöltése → Bekapcsolás* → gyorsítótár ürítése.
- **Miért éri meg?** A sikeres Barion audit után jogosulttá tesz az **Advanced** díjcsomagokra (**-0,30% – -0,40%** alacsonyabb tranzakciós jutalék Fix és IC++ csomagban egyaránt).
- **GDPR megfelelőség:** Marketing eseményeket és SHA-1 hash-elt e-mailt kizárólag a CookieYes **Hirdetés (`advertisement`)** kategória elfogadása után küld; elutasítás vagy visszavonás esetén `rejectConsent` / `revokeConsent` jelzést ad le. Részletek: [docs/COOKIEYES-GDPR.md](docs/COOKIEYES-GDPR.md).

---

## License

Licensed under the [GNU General Public License v2.0 or later](LICENSE).
