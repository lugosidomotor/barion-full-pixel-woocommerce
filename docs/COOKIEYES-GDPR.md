# CookieYes & GDPR Compliance Guide (EN / HU)

Implementing the **Full Barion Pixel** involves marketing and behavioral analytics data collection (`Barion Metrics` and personalized recommendations), which requires **explicit, prior user consent** under **GDPR Art. 6(1)(a)** — unlike the mandatory Base Barion Pixel, which operates under **legitimate interest** (`GDPR Art. 6(1)(f)`) solely for payment fraud prevention.

---

## 1. How Consent Works in This Plugin

1. **Base Barion Pixel** (loaded by `pay-via-barion-for-woocommerce`): Always loads for fraud prevention (`ba_vid`, `ba_sid`, `ba_test`).
2. **Full Barion Pixel** (this plugin):
   - Starts in a **blocked / pending** state on every page load.
   - Listens to CookieYes `cookieyes_banner_load` and `cookieyes_consent_update` events (with a direct `cookieyes-consent` cookie fallback and **WP Consent API** fallback).
   - **When the visitor accepts `advertisement` (Marketing):**
     - Calls `bp('consent', 'grantConsent')`.
     - Releases all page, cart, checkout, purchase, and SHA-1 `setEncryptedEmail` events.
   - **When the visitor rejects `advertisement`:**
     - Calls `bp('consent', 'rejectConsent')`.
     - Blocks all Full Pixel events and identity calls.
   - **When the visitor later revokes consent:**
     - Calls `bp('consent', 'revokeConsent')` followed by `bp('consent', 'rejectConsent')`.
     - Immediately stops dispatching Full Pixel events.

---

## 2. CookieYes Configuration Checklist

1. Ensure CookieYes is connected to your CookieYes web app so `cookieyes_banner_load` and `cookieyes_consent_update` events fire reliably.
2. In your CookieYes dashboard, confirm that:
   - **Necessary (`necessary`)** lists the Base Barion Pixel fraud-prevention cookies (`ba_vid`, `ba_sid`, `ba_test`) under legitimate interest (`GDPR Art. 6(1)(f)`).
   - **Advertisement (`advertisement`)** explains that, upon consent, Barion Payment Zrt. uses `ba_vid` / `ba_sid` and storefront events (product views, cart, checkout, purchases, SHA-1 hashed email) for marketing and analytics (`GDPR Art. 6(1)(a)`).
3. Do **not** block `pixel.barion.com/bp.js` completely in CookieYes script blocking — Base Barion Pixel must remain able to run for fraud prevention, while this plugin strictly gates Full Pixel marketing events via `bp('consent', ...)`.

---

## 3. Privacy Policy Checklist (Adatkezelési Tájékoztató)

Before activating Full Barion Pixel on a live store (especially in Hungary under NAIH scrutiny), ensure your Privacy Policy includes:

- **Independent Data Controller notice:** State clearly that **Barion Payment Zrt.** (1083 Budapest, Bókay János utca 44–46. C5 ép. 8. em.; MNB license: `H-EN-I-1064/2013`) acts as an **independent data controller** (*önálló adatkezelő*) for data collected by the Barion Pixel.
- **Two distinct legal bases:**
  - *Base Barion Pixel (fraud prevention):* `GDPR Art. 6(1)(f)` (legitimate interest).
  - *Full Barion Pixel (marketing & Barion Metrics):* `GDPR Art. 6(1)(a)` (explicit prior consent, revocable at any time via the cookie settings panel).
- **Exact data scope:** Browser/device identifiers (`ba_vid` up to 18 months / 400 days browser cap; `ba_sid` 30 minutes), viewed pages/products, categories, searches, cart/checkout/purchase events, and one-way **SHA-1** hashed email address.
- **Links to Barion's own notices:**
  - https://www.barion.com/hu/adatvedelmi-tajekoztato/
  - https://www.barion.com/hu/suti-tajekoztato/

---

## 4. Official Acceptance Banner Requirement

To pass the Barion Advanced tier review, your storefront **homepage/footer** and **checkout page** must display the current, unmodified Barion payment acceptance logo strip (Visa, Mastercard, Apple Pay, Google Pay — without discontinued Maestro / Visa Electron marks):

- Official EU/HU banner package: https://download.barion.com/barion/barion-smart-payment-banner-EU.zip
