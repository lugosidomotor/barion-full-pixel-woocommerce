# Changelog

All notable changes to **Barion Full Pixel for WooCommerce** will be documented in this file.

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
