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
 * Helper: spin up a minimal browser-like VM with shared sessionStorage across "page loads".
 */
function simulatePageLoad({ sessionStore, cookie = '', pixelData = {}, fragmentJson = '[]' }) {
  const bpCalls = [];
  const docListeners = {};
  const bodyListeners = {};
  const fragmentEl = { textContent: fragmentJson };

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
      return id === 'bfpw-cart-events' ? fragmentEl : null;
    },
    querySelector() {
      return null;
    },
  };

  const windowObj = {
    bfpwPixelData: pixelData,
    jQuery,
    bp: (...args) => bpCalls.push(args),
    sessionStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(sessionStore, k) ? sessionStore[k] : null),
      setItem: (k, v) => {
        sessionStore[k] = String(v);
      },
    },
  };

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

// 1. Test multi-page WooCommerce cart-fragment replay deduplication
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

  // Page 1: user adds to cart -> fragment arrives and fires addToCart once
  const page1 = simulatePageLoad({ sessionStore: sharedSessionStorage, cookie, fragmentJson: cachedFragment });
  page1.triggerBody('added_to_cart');
  const p1Atc = page1.bpCalls.filter((c) => c[0] === 'track' && c[1] === 'addToCart');
  assert.equal(p1Atc.length, 1, 'Expected exactly 1 addToCart on Page 1');

  // Pages 2, 3, 4: WooCommerce replays the exact same cached fragment on wc_fragments_loaded
  for (let p = 2; p <= 4; p++) {
    const pageN = simulatePageLoad({ sessionStore: sharedSessionStorage, cookie, fragmentJson: cachedFragment });
    pageN.triggerBody('wc_fragments_loaded');
    const pNAtc = pageN.bpCalls.filter((c) => c[0] === 'track' && c[1] === 'addToCart');
    assert.equal(pNAtc.length, 0, `Expected 0 replayed addToCart events on Page ${p}`);
  }
}

// 2. Test strict GDPR opt-in gate (no marketing events when rejected, immediate stop on revoke)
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

  // Now user accepts marketing via CookieYes update -> grantConsent + identity + contentView fire
  page.triggerDoc('cookieyes_consent_update', { accepted: ['necessary', 'advertisement'] });
  assert.equal(page.bpCalls.filter((c) => c[1] === 'grantConsent').length, 1);
  assert.equal(page.bpCalls.filter((c) => c[1] === 'setEncryptedEmail').length, 1);
  assert.equal(page.bpCalls.filter((c) => c[1] === 'contentView').length, 1);

  // User revokes consent -> revokeConsent + rejectConsent fire
  page.triggerDoc('cookieyes_consent_update', { accepted: ['necessary'] });
  assert.equal(page.bpCalls.filter((c) => c[1] === 'revokeConsent').length, 1);
  assert.equal(page.bpCalls.filter((c) => c[1] === 'rejectConsent').length, 2);
}

// 3. Static schema assertions against bp.js allow-list regressions in PHP
{
  assert.match(phpSrc, /if\s*\(\s*'content_view'\s*!==\s*\$context\s*\)\s*\{\s*\$item\['totalItemPrice'\]/, 'totalItemPrice must be excluded for content_view context');
  assert.match(phpSrc, /if\s*\(\s*'cart_action'\s*!==\s*\$context\s*\)\s*\{[\s\S]*?\$item\['imageUrl'\]/, 'imageUrl must be excluded for cart_action context');
  assert.match(phpSrc, /JSON_HEX_TAG\s*\|\s*JSON_HEX_AMP\s*\|\s*JSON_HEX_APOS\s*\|\s*JSON_HEX_QUOT/, 'JSON_HEX_* flags must be used for inline script JSON');
  assert.match(phpSrc, /\$order->save_meta_data\(\);/, 'Thank-you dedup must use save_meta_data() instead of full order save()');
  assert.doesNotMatch(phpSrc, /\$_COOKIE\['woocommerce_items_in_cart'\]/, 'Must not drain session queue on cacheable pages based on woocommerce_items_in_cart cookie');
}

console.log('PASS: Fragment dedup, GDPR consent gate, and bp.js schema assertions all passed.');
