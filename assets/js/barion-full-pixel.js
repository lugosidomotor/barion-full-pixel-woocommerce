(function (window, document, $) {
  'use strict';

  var data = window.bfpwPixelData || {};
  var consentCategory = data.consentCategory || 'advertisement';
  var consentGranted = null; // null = pending, true = granted, false = rejected
  var lastSentConsent = null;
  var lastEmailHashSent = '';
  var pageEventsDispatched = false;
  var lastPaymentMethodSent = '';
  var initiatePurchaseSent = false;
  var DISPATCHED_STORAGE_KEY = 'bfpw_dispatched_event_ids';
  var DISPATCHED_PERSIST_KEY = 'bfpw_dispatched_purchase_ids';
  var MAX_STORED_EVENT_IDS = 100;
  var dispatchedIdsMemory = [];
  var dispatchedPersistMemory = [];

  function readStorageList(storage, key, fallback) {
    try {
      if (storage) {
        var raw = storage.getItem(key);
        if (raw) {
          var parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            return parsed;
          }
        }
      }
    } catch (e) {
      // Ignore storage access errors in restricted privacy modes.
    }
    return fallback;
  }

  function writeStorageList(storage, key, list) {
    try {
      if (storage) {
        storage.setItem(key, JSON.stringify(list));
      }
    } catch (e) {
      // Ignore storage quota / privacy mode errors.
    }
  }

  function hasDispatchedEventId(eventId, persistent) {
    if (!eventId) {
      return false;
    }
    var id = String(eventId);
    var sessionList = readStorageList(window.sessionStorage, DISPATCHED_STORAGE_KEY, dispatchedIdsMemory);
    dispatchedIdsMemory = sessionList;
    if (sessionList.indexOf(id) !== -1) {
      return true;
    }
    if (persistent) {
      var persistList = readStorageList(window.localStorage, DISPATCHED_PERSIST_KEY, dispatchedPersistMemory);
      dispatchedPersistMemory = persistList;
      if (persistList.indexOf(id) !== -1) {
        return true;
      }
    }
    return false;
  }

  function markDispatchedEventId(eventId, persistent) {
    if (!eventId) {
      return;
    }
    var id = String(eventId);
    var sessionList = readStorageList(window.sessionStorage, DISPATCHED_STORAGE_KEY, dispatchedIdsMemory);
    if (sessionList.indexOf(id) === -1) {
      sessionList.push(id);
      if (sessionList.length > MAX_STORED_EVENT_IDS) {
        sessionList = sessionList.slice(sessionList.length - MAX_STORED_EVENT_IDS);
      }
      dispatchedIdsMemory = sessionList;
      writeStorageList(window.sessionStorage, DISPATCHED_STORAGE_KEY, sessionList);
    }

    if (persistent) {
      var persistList = readStorageList(window.localStorage, DISPATCHED_PERSIST_KEY, dispatchedPersistMemory);
      if (persistList.indexOf(id) === -1) {
        persistList.push(id);
        if (persistList.length > MAX_STORED_EVENT_IDS) {
          persistList = persistList.slice(persistList.length - MAX_STORED_EVENT_IDS);
        }
        dispatchedPersistMemory = persistList;
        writeStorageList(window.localStorage, DISPATCHED_PERSIST_KEY, persistList);
      }
    }
  }

  function debugLog() {
    if (window.bfpwDebug === true && window.console && typeof window.console.debug === 'function') {
      var args = Array.prototype.slice.call(arguments);
      args.unshift('[BFPW]');
      window.console.debug.apply(window.console, args);
    }
  }

  /**
   * Safe wrapper around the global Barion Pixel function initialized by Base Pixel.
   * Returns true only when window.bp was actually invoked without error.
   */
  function callBp() {
    if (typeof window.bp !== 'function') {
      debugLog('Skipped bp() call (Base Pixel not initialized):', arguments);
      return false;
    }
    debugLog('bp()', Array.prototype.slice.call(arguments));
    try {
      window.bp.apply(window, arguments);
      return true;
    } catch (e) {
      debugLog('bp() threw an error:', e);
      return false;
    }
  }

  /**
   * Pure JS UTF-8 SHA-1 returning a 40-char lowercase hex digest (matches bp.js identity validation).
   */
  function sha1(str) {
    function rotl(n, s) {
      return (n << s) | (n >>> (32 - s));
    }
    function toHex(val) {
      var hex = '';
      for (var i = 7; i >= 0; i--) {
        hex += ((val >>> (i * 4)) & 0x0f).toString(16);
      }
      return hex;
    }

    var utf8 = unescape(encodeURIComponent(str));
    var len = utf8.length;
    var words = [];
    var i;

    for (i = 0; i < len - 3; i += 4) {
      words.push(
        (utf8.charCodeAt(i) << 24) |
          (utf8.charCodeAt(i + 1) << 16) |
          (utf8.charCodeAt(i + 2) << 8) |
          utf8.charCodeAt(i + 3)
      );
    }

    var rem = len % 4;
    if (rem === 0) {
      words.push(0x080000000);
    } else if (rem === 1) {
      words.push((utf8.charCodeAt(len - 1) << 24) | 0x0800000);
    } else if (rem === 2) {
      words.push((utf8.charCodeAt(len - 2) << 24) | (utf8.charCodeAt(len - 1) << 16) | 0x08000);
    } else {
      words.push(
        (utf8.charCodeAt(len - 3) << 24) |
          (utf8.charCodeAt(len - 2) << 16) |
          (utf8.charCodeAt(len - 1) << 8) |
          0x80
      );
    }

    while (words.length % 16 !== 14) {
      words.push(0);
    }
    words.push(len >>> 29);
    words.push((len << 3) & 0x0ffffffff);

    var H0 = 0x67452301;
    var H1 = 0xefcdab89;
    var H2 = 0x98badcfe;
    var H3 = 0x10325476;
    var H4 = 0xc3d2e1f0;
    var W = new Array(80);

    for (var block = 0; block < words.length; block += 16) {
      for (i = 0; i < 16; i++) {
        W[i] = words[block + i];
      }
      for (i = 16; i < 80; i++) {
        W[i] = rotl(W[i - 3] ^ W[i - 8] ^ W[i - 14] ^ W[i - 16], 1);
      }

      var A = H0;
      var B = H1;
      var C = H2;
      var D = H3;
      var E = H4;

      for (i = 0; i < 80; i++) {
        var f, k;
        if (i < 20) {
          f = (B & C) | (~B & D);
          k = 0x5a827999;
        } else if (i < 40) {
          f = B ^ C ^ D;
          k = 0x6ed9eba1;
        } else if (i < 60) {
          f = (B & C) | (B & D) | (C & D);
          k = 0x8f1bbcdc;
        } else {
          f = B ^ C ^ D;
          k = 0xca62c1d6;
        }

        var temp = (rotl(A, 5) + f + E + k + W[i]) & 0x0ffffffff;
        E = D;
        D = C;
        C = rotl(B, 30);
        B = A;
        A = temp;
      }

      H0 = (H0 + A) & 0x0ffffffff;
      H1 = (H1 + B) & 0x0ffffffff;
      H2 = (H2 + C) & 0x0ffffffff;
      H3 = (H3 + D) & 0x0ffffffff;
      H4 = (H4 + E) & 0x0ffffffff;
    }

    return (toHex(H0) + toHex(H1) + toHex(H2) + toHex(H3) + toHex(H4)).toLowerCase();
  }

  function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  }

  /**
   * Send SHA-1 hashed email identity strictly when marketing consent is granted.
   */
  function sendEncryptedEmailHash(hash) {
    if (!consentGranted || !hash || !/^[a-f0-9]{40}$/.test(hash)) {
      return;
    }
    if (hash === lastEmailHashSent) {
      return;
    }
    lastEmailHashSent = hash;
    callBp('identity', 'setEncryptedEmail', hash);
  }

  function sendRawEmailAsHash(rawEmail) {
    if (!consentGranted || typeof rawEmail !== 'string') {
      return;
    }
    var normalized = rawEmail.trim().toLowerCase();
    if (!isValidEmail(normalized)) {
      return;
    }
    sendEncryptedEmailHash(sha1(normalized));
  }

  /**
   * Dispatch a Barion Full Pixel event (strictly gated on marketing consent).
   * When an eventId is supplied, deduplicates via sessionStorage (and localStorage for purchase).
   * Only marks an event as dispatched after window.bp() actually executes.
   */
  function trackEvent(eventName, payload, eventId, persistentDedup) {
    if (!eventName || !payload) {
      return false;
    }
    if (eventId && hasDispatchedEventId(eventId, persistentDedup)) {
      debugLog('Skipping already-dispatched eventId:', eventId, eventName);
      return false;
    }
    if (consentGranted === false) {
      // Discard non-persistent cart fragment events while marketing consent is rejected
      // so stale cached fragments do not fire retroactively on later pages.
      if (eventId && !persistentDedup) {
        markDispatchedEventId(eventId, false);
      }
      return false;
    }
    if (!consentGranted) {
      return false;
    }
    var sent = callBp('track', eventName, payload);
    if (sent && eventId) {
      markDispatchedEventId(eventId, Boolean(persistentDedup));
    }
    return sent;
  }

  /**
   * Read thank-you purchase payload rendered exclusively inside WooCommerce's `woocommerce_thankyou` hook.
   */
  function processThankYouData() {
    var el = document.getElementById('bfpw-thankyou-data');
    if (!el) {
      return;
    }
    var raw = (el.textContent || '').trim();
    if (!raw) {
      return;
    }
    try {
      var ty = JSON.parse(raw);
      if (ty && ty.emailHash) {
        sendEncryptedEmailHash(ty.emailHash);
      }
      if (ty && ty.event && ty.payload) {
        trackEvent(ty.event, ty.payload, ty.eventId, Boolean(ty.persistDedup));
      }
    } catch (e) {
      // Ignore malformed JSON.
    }
  }

  /**
   * Dispatch server-prepared page events once marketing consent is granted.
   */
  function dispatchInitialPageEvents() {
    if (!consentGranted || pageEventsDispatched) {
      return;
    }
    pageEventsDispatched = true;

    if (data.emailHash) {
      sendEncryptedEmailHash(data.emailHash);
    }

    if (Array.isArray(data.events)) {
      for (var i = 0; i < data.events.length; i++) {
        var ev = data.events[i];
        if (ev && ev.event && ev.payload) {
          trackEvent(ev.event, ev.payload, ev.eventId, Boolean(ev.persistDedup));
        }
      }
    }

    processThankYouData();
    processCartFragmentEvents();

    if (data.isCheckout) {
      syncCheckoutEmailAndPayment();
    }
  }

  /**
   * Apply marketing consent state to Barion Pixel.
   */
  function applyConsentState(isAccepted, isUserAction) {
    consentGranted = Boolean(isAccepted);

    if (consentGranted) {
      if (lastSentConsent !== true) {
        lastSentConsent = true;
        callBp('consent', 'grantConsent');
      }
      dispatchInitialPageEvents();
    } else {
      if (lastSentConsent === true) {
        callBp('consent', 'revokeConsent');
        callBp('consent', 'rejectConsent');
        lastSentConsent = false;
      } else if (isUserAction && lastSentConsent !== false) {
        callBp('consent', 'rejectConsent');
        lastSentConsent = false;
      }
    }
  }

  /**
   * Read the CookieYes consent cookie directly when getCkyConsent() is not yet initialized.
   */
  function readCookieYesCookie() {
    var match = document.cookie.match(/(?:^|;\s*)cookieyes-consent=([^;]+)/);
    if (!match) {
      return null;
    }
    var raw = decodeURIComponent(match[1]);
    var parts = raw.split(',');
    var map = {};
    for (var i = 0; i < parts.length; i++) {
      var kv = parts[i].split(':');
      if (kv.length === 2) {
        map[kv[0].trim()] = kv[1].trim();
      }
    }
    return map;
  }

  function evaluateConsent() {
    // 1. CookieYes Web App JS API
    if (typeof window.getCkyConsent === 'function') {
      try {
        var cky = window.getCkyConsent();
        if (cky && cky.categories) {
          applyConsentState(Boolean(cky.categories[consentCategory]), Boolean(cky.isUserActionCompleted));
          return;
        }
      } catch (e) {
        // Fall through to cookie parser.
      }
    }

    // 2. CookieYes browser cookie fallback
    var parsed = readCookieYesCookie();
    if (parsed && parsed.action === 'yes') {
      applyConsentState(parsed[consentCategory] === 'yes', true);
      return;
    }

    // 3. WP Consent API fallback (Complianz, Cookiebot, Real Cookie Banner, etc.)
    if (typeof window.wp_has_consent === 'function') {
      applyConsentState(Boolean(window.wp_has_consent('marketing')), true);
    }
  }

  // CookieYes lifecycle events
  document.addEventListener('cookieyes_banner_load', function () {
    evaluateConsent();
  });

  document.addEventListener('cookieyes_consent_update', function (event) {
    var detail = event && event.detail ? event.detail : null;
    if (detail && Array.isArray(detail.accepted)) {
      applyConsentState(detail.accepted.indexOf(consentCategory) !== -1, true);
    } else {
      evaluateConsent();
    }
  });

  // WP Consent API change listener (optional compatibility)
  document.addEventListener('wp_listen_for_consent_change', function (event) {
    var changed = event && event.detail ? event.detail : null;
    if (changed && Object.prototype.hasOwnProperty.call(changed, 'marketing')) {
      applyConsentState(changed.marketing === 'allow', true);
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', evaluateConsent);
  } else {
    evaluateConsent();
  }

  /**
   * Consume queued addToCart / removeFromCart events embedded either in WooCommerce
   * AJAX cart fragments (#bfpw-cart-events) or in classic cart.js XHR DOM swaps
   * (.bfpw-inline-cart-events). eventId deduplication ensures each mutation fires strictly once.
   */
  function consumeEventScriptElement(el) {
    if (!el) {
      return;
    }
    var raw = (el.textContent || '').trim();
    if (!raw || raw === '[]') {
      return;
    }
    try {
      var list = JSON.parse(raw);
      if (Array.isArray(list) && list.length > 0) {
        if (consentGranted !== null) {
          el.textContent = '[]';
        }
        for (var i = 0; i < list.length; i++) {
          var item = list[i];
          if (item && item.event && item.payload) {
            trackEvent(item.event, item.payload, item.eventId, false);
          }
        }
      }
    } catch (e) {
      // Ignore malformed JSON.
    }
  }

  function processCartFragmentEvents() {
    consumeEventScriptElement(document.getElementById('bfpw-cart-events'));

    if (typeof document.querySelectorAll === 'function') {
      var inlineEls = document.querySelectorAll('script.bfpw-inline-cart-events');
      for (var i = 0; i < inlineEls.length; i++) {
        consumeEventScriptElement(inlineEls[i]);
      }
    }
  }

  /**
   * Checkout helpers: payment method selection (addPaymentInfo), email hashing, and initiatePurchase.
   */
  function sendSelectedPaymentMethod() {
    if (!data.checkoutContext || !data.checkoutContext.contents || !data.checkoutContext.contents.length) {
      return;
    }
    var checked = document.querySelector('input[name="payment_method"]:checked');
    if (!checked || !checked.value) {
      return;
    }
    var method = String(checked.value);
    if (method === lastPaymentMethodSent) {
      return;
    }
    lastPaymentMethodSent = method;

    trackEvent('addPaymentInfo', {
      contents: data.checkoutContext.contents,
      currency: data.checkoutContext.currency,
      revenue: data.checkoutContext.revenue,
      contentType: 'Product',
      step: 2,
      paymentMethod: method
    });
  }

  function syncCheckoutEmailAndPayment() {
    var emailInput = document.getElementById('billing_email');
    if (emailInput && emailInput.value) {
      sendRawEmailAsHash(emailInput.value);
    }
    sendSelectedPaymentMethod();
  }

  function bindWooCommerceListeners() {
    if (!$) {
      return;
    }

    $(document.body).on(
      'added_to_cart removed_from_cart wc_fragments_refreshed wc_fragments_loaded updated_wc_div wc_cart_emptied item_removed_from_classic_cart',
      function () {
        processCartFragmentEvents();
      }
    );

    if (data.variationsMap && Object.keys(data.variationsMap).length > 0) {
      $('form.variations_form').on('found_variation', function (_evt, variation) {
        if (!variation || !variation.variation_id) {
          return;
        }
        var item = data.variationsMap[String(variation.variation_id)];
        if (item && item.variant) {
          trackEvent('customizeProduct', item);
        }
      });
    }

    if (data.isCheckout) {
      $(document.body).on('change blur', '#billing_email', function () {
        sendRawEmailAsHash($(this).val());
      });

      $(document.body).on('change', 'input[name="payment_method"]', function () {
        sendSelectedPaymentMethod();
      });

      $(document.body).on('updated_checkout', function () {
        sendSelectedPaymentMethod();
      });

      $('form.checkout').on('checkout_place_order', function () {
        var emailInput = document.getElementById('billing_email');
        if (emailInput && emailInput.value) {
          sendRawEmailAsHash(emailInput.value);
        }

        if (!initiatePurchaseSent && data.checkoutContext && data.checkoutContext.contents && data.checkoutContext.contents.length) {
          initiatePurchaseSent = true;
          trackEvent('initiatePurchase', {
            contents: data.checkoutContext.contents,
            currency: data.checkoutContext.currency,
            revenue: data.checkoutContext.revenue,
            contentType: 'Product',
            step: 3
          });
        }
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindWooCommerceListeners);
  } else {
    bindWooCommerceListeners();
  }
})(window, document, window.jQuery);
