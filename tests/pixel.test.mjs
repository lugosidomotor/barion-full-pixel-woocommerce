import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const jsPath = path.resolve(__dirname, '../assets/js/barion-full-pixel.js');
const phpPath = path.resolve(__dirname, '../barion-full-pixel-woocommerce.php');
const jsSrc = fs.readFileSync(jsPath, 'utf8');
const phpSrc = fs.readFileSync(phpPath, 'utf8');

/**
 * Helper: spin up a minimal browser-like VM with shared sessionStorage & localStorage across page loads.
 */
function simulatePageLoad({
  sessionStore,
  localStore = {},
  cookie = '',
  pixelData = {},
  fragmentJson = '[]',
  thankYouJson = null,
  hasBp = true,
}) {
  const bpCalls = [];
  const docListeners = {};
  const bodyListeners = {};
  const fragmentEl = { textContent: fragmentJson };
  const thankYouEl = thankYouJson !== null ? { textContent: thankYouJson } : null;
  const inlineCartEls = [];

  const jQuery = function (target) {
    return {
      on(events, handler) {
        for (const ev of events.split(/\s+/)) {
          if (target === document.body) {
            bodyListeners[ev] = bodyListeners[ev] || [];
            bodyListeners[ev].push(handler);
          }
        }
      },
    };
  };

  const document = {
    readyState: 'complete',
    cookie,
    body: {},
    addEventListener(ev, fn) {
      docListeners[ev] = docListeners[ev] || [];
      docListeners[ev].push(fn);
    },
    getElementById(id) {
      if (id === 'bfpw-cart-events') return fragmentEl;
      if (id === 'bfpw-thankyou-data') return thankYouEl;
      return null;
    },
    querySelector() {
      return null;
    },
    querySelectorAll(sel) {
      if (sel === 'script.bfpw-inline-cart-events') return inlineCartEls;
      return [];
    },
  };

  const makeStorage = (store) => ({
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => {
      store[k] = String(v);
    },
  });

  const windowObj = {
    bfpwPixelData: pixelData,
    jQuery,
    sessionStorage: makeStorage(sessionStore),
    localStorage: makeStorage(localStore),
  };

  if (hasBp) {
    windowObj.bp = (...args) => bpCalls.push(args);
  }

  const sandbox = {
    window: windowObj,
    document,
    console,
    Array,
    Object,
    String,
    Boolean,
    JSON,
    RegExp,
    encodeURIComponent,
    decodeURIComponent,
    unescape,
  };

  vm.runInNewContext(jsSrc, sandbox);

  return {
    bpCalls,
    pushInlineCartEvent(json) {
      inlineCartEls.push({ textContent: json });
    },
    triggerBody(eventName) {
      for (const fn of bodyListeners[eventName] || []) {
        fn();
      }
    },
    triggerDoc(eventName, detail) {
      for (const fn of docListeners[eventName] || []) {
        fn({ detail });
      }
    },
  };
}

// 1. Multi-page WooCommerce cart-fragment replay deduplication
{
  const sharedSessionStorage = {};
  const cachedFragment = JSON.stringify([
    {
      eventId: 'evt-abc12345',
      event: 'addToCart',
      payload: {
        id: 'SKU-1',
        contentType: 'Product',
        name: 'Test Sofa',
        unit: 'db',
        unitPrice: 150000,
        totalItemPrice: 150000,
        currency: 'HUF',
        quantity: 1,
      },
    },
  ]);

  const cookie = 'cookieyes-consent=action:yes,advertisement:yes';

  const page1 = simulatePageLoad({ sessionStore: sharedSessionStorage, cookie, fragmentJson: cachedFragment });
  page1.triggerBody('added_to_cart');
  const p1Atc = page1.bpCalls.filter((c) => c[0] === 'track' && c[1] === 'addToCart');
  assert.equal(p1Atc.length, 1, 'Expected exactly 1 addToCart on Page 1');

  for (let p = 2; p <= 4; p++) {
    const pageN = simulatePageLoad({ sessionStore: sharedSessionStorage, cookie, fragmentJson: cachedFragment });
    pageN.triggerBody('wc_fragments_loaded');
    const pNAtc = pageN.bpCalls.filter((c) => c[0] === 'track' && c[1] === 'addToCart');
    assert.equal(pNAtc.length, 0, `Expected 0 replayed addToCart events on Page ${p}`);
  }
}

// 2. Strict GDPR opt-in gate (no marketing events when rejected, immediate stop on revoke)
{
  const sharedSessionStorage = {};
  const page = simulatePageLoad({
    sessionStore: sharedSessionStorage,
    cookie: 'cookieyes-consent=action:yes,advertisement:no',
    pixelData: {
      events: [{ event: 'contentView', payload: { id: '1', contentType: 'Product', name: 'Chair', unit: 'db', unitPrice: 10000, currency: 'HUF', quantity: 1 } }],
      emailHash: 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3',
    },
  });

  assert.deepEqual(page.bpCalls, [['consent', 'rejectConsent']], 'Only rejectConsent should fire when advertisement is rejected');

  page.triggerDoc('cookieyes_consent_update', { accepted: ['necessary', 'advertisement'] });
  assert.equal(page.bpCalls.filter((c) => c[1] === 'grantConsent').length, 1);
  assert.equal(page.bpCalls.filter((c) => c[1] === 'setEncryptedEmail').length, 1);
  assert.equal(page.bpCalls.filter((c) => c[1] === 'contentView').length, 1);

  page.triggerDoc('cookieyes_consent_update', { accepted: ['necessary'] });
  assert.equal(page.bpCalls.filter((c) => c[1] === 'revokeConsent').length, 1);
  assert.equal(page.bpCalls.filter((c) => c[1] === 'rejectConsent').length, 2);
}

// 3. Thank-you purchase: never burned if bp.js missing or consent rejected; fires once when allowed; deduped on reload
{
  const sharedLocalStorage = {};
  const thankYouJson = JSON.stringify({
    eventId: 'purchase-9001-4',
    event: 'purchase',
    persistDedup: true,
    emailHash: 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3',
    payload: {
      contents: [{ id: 'SKU-9', contentType: 'Product', name: 'Table', unit: 'db', unitPrice: 99000, totalItemPrice: 99000, currency: 'HUF', quantity: 1 }],
      currency: 'HUF',
      revenue: 99000,
      orderNumber: '9001',
      contentType: 'Product',
      step: 4,
    },
  });

  // Load 1: bp.js unavailable (blocked) -> must NOT mark purchase as dispatched
  simulatePageLoad({
    sessionStore: {},
    localStore: sharedLocalStorage,
    cookie: 'cookieyes-consent=action:yes,advertisement:yes',
    thankYouJson,
    hasBp: false,
  });
  assert.equal(Object.keys(sharedLocalStorage).length, 0, 'Must not mark purchase dispatched when window.bp is absent');

  // Load 2: consent rejected -> must NOT fire purchase and must NOT burn purchase ID
  const rejectedLoad = simulatePageLoad({
    sessionStore: {},
    localStore: sharedLocalStorage,
    cookie: 'cookieyes-consent=action:yes,advertisement:no',
    thankYouJson,
    hasBp: true,
  });
  assert.equal(rejectedLoad.bpCalls.filter((c) => c[1] === 'purchase').length, 0, 'Must not fire purchase when consent rejected');
  assert.equal(Object.keys(sharedLocalStorage).length, 0, 'Must not burn purchase ID when consent rejected');

  // Load 3: consent granted + bp.js active -> purchase & identity fire once and persist in localStorage
  const allowedLoad = simulatePageLoad({
    sessionStore: {},
    localStore: sharedLocalStorage,
    cookie: 'cookieyes-consent=action:yes,advertisement:yes',
    thankYouJson,
    hasBp: true,
  });
  assert.equal(allowedLoad.bpCalls.filter((c) => c[1] === 'purchase').length, 1, 'Expected 1 purchase when consent granted');
  assert.equal(allowedLoad.bpCalls.filter((c) => c[1] === 'setEncryptedEmail').length, 1, 'Expected 1 setEncryptedEmail on thank-you');

  // Load 4: F5 reload (even in a fresh sessionStorage tab sharing localStorage) -> deduplicated
  const reloadLoad = simulatePageLoad({
    sessionStore: {},
    localStore: sharedLocalStorage,
    cookie: 'cookieyes-consent=action:yes,advertisement:yes',
    thankYouJson,
    hasBp: true,
  });
  assert.equal(reloadLoad.bpCalls.filter((c) => c[1] === 'purchase').length, 0, 'Expected 0 duplicate purchase events on reload');
}

// 4. Classic cart.js XHR removal (inline .bfpw-inline-cart-events swapped into cart DOM)
{
  const sharedSessionStorage = {};
  const page = simulatePageLoad({
    sessionStore: sharedSessionStorage,
    cookie: 'cookieyes-consent=action:yes,advertisement:yes',
  });

  page.pushInlineCartEvent(
    JSON.stringify([
      {
        eventId: 'evt-rem-777',
        event: 'removeFromCart',
        payload: {
          id: 'SKU-7',
          contentType: 'Product',
          name: 'Lamp',
          unit: 'db',
          unitPrice: 25000,
          totalItemPrice: 25000,
          currency: 'HUF',
          quantity: 1,
        },
      },
    ])
  );
  page.triggerBody('item_removed_from_classic_cart');
  page.triggerBody('wc_cart_emptied');

  const remCalls = page.bpCalls.filter((c) => c[0] === 'track' && c[1] === 'removeFromCart');
  assert.equal(remCalls.length, 1, 'Expected exactly 1 removeFromCart from classic cart.js XHR swap');
}

// 5. Static PHP security, status & bp.js schema assertions
{
  assert.match(phpSrc, /if\s*\(\s*'content_view'\s*!==\s*\$context\s*\)\s*\{\s*\$item\['totalItemPrice'\]/, 'totalItemPrice must be excluded for content_view context');
  assert.match(phpSrc, /if\s*\(\s*'cart_action'\s*!==\s*\$context\s*\)\s*\{[\s\S]*?\$item\['imageUrl'\]/, 'imageUrl must be excluded for cart_action context');
  assert.match(phpSrc, /JSON_HEX_TAG\s*\|\s*JSON_HEX_AMP\s*\|\s*JSON_HEX_APOS\s*\|\s*JSON_HEX_QUOT/, 'JSON_HEX_* flags must be used for inline script JSON');
  assert.match(phpSrc, /add_action\(\s*'woocommerce_before_thankyou'/, 'Must hook woocommerce_before_thankyou so failed orders fire step -1 under Flatsome');
  assert.match(phpSrc, /add_action\(\s*'woocommerce_thankyou'/, 'Must also hook woocommerce_thankyou as fallback');
  assert.match(phpSrc, /add_action\(\s*'woocommerce_after_cart_table'/, 'Must emit inline cart events for classic cart.js XHR updates');
  assert.match(phpSrc, /add_action\(\s*'woocommerce_cart_is_empty'/, 'Must emit inline cart events when last cart item is removed');
  assert.doesNotMatch(phpSrc, /\$_GET\['key'\]/, 'Must not bypass WooCommerce thank-you login/email checks with manual $_GET[key] reads');
  assert.doesNotMatch(phpSrc, /update_meta_data\(/, 'Must not burn server-side purchase meta before browser pixel execution');
  assert.match(phpSrc, /'barion'\s*===\s*\$order->get_payment_method\(\)/, 'Barion orders must require is_paid() before emitting successful purchase');
  assert.doesNotMatch(phpSrc, /\$_COOKIE\['woocommerce_items_in_cart'\]/, 'Must not drain session queue on cacheable pages based on woocommerce_items_in_cart cookie');
}

console.log('PASS: Fragment dedup, classic cart removal, GDPR consent gate, thank-you gating/dedup, and bp.js schema assertions all passed.');
