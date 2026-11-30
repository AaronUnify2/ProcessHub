/* ===========================================================================
   draft-guard.js — one draft, more than one open page.

   The draft is a single record in this browser, and each open page holds its
   own copy in memory and writes the whole of it on every save. With Process
   Hub open in one tab and the Content Studio in another, whichever saved last
   would quietly undo the other's changes.

   So each page says on a BroadcastChannel that it is open, and says again
   each time it saves. A page that hears another tab save puts up a bar:
   reload before editing here. A page that opens while another is already
   open says so, more gently. Nothing is blocked; the bar just makes sure
   nobody loses work without knowing why.

   Browsers without BroadcastChannel (very old ones) simply get no warning.
   =========================================================================== */

(function (global) {
  'use strict';

  var CHANNEL = 'processhub-draft';
  var channel = null;
  var page = '';
  var self = Math.random().toString(36).slice(2);

  function bar() {
    var el = document.getElementById('guardBar');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'guardBar';
    el.className = 'conflict-bar guard-bar';
    el.hidden = true;
    var conflict = document.getElementById('conflictBar');
    if (conflict && conflict.parentNode) conflict.parentNode.insertBefore(el, conflict.nextSibling);
    else document.body.insertBefore(el, document.body.firstChild);
    return el;
  }

  function show(html, serious) {
    var el = bar();
    // "Out of date" stays until the page is reloaded: a later, gentler
    // notice must not hide it.
    if (!serious && !el.hidden && el.classList.contains('serious')) return;
    el.classList.toggle('serious', !!serious);
    el.innerHTML = html +
      '<button class="btn primary" data-guard="reload">Reload this page</button>' +
      (serious ? '' : '<button class="btn" data-guard="dismiss">Dismiss</button>');
    el.hidden = false;
    el.onclick = function (event) {
      var act = event.target.getAttribute('data-guard');
      if (act === 'reload') location.reload();
      if (act === 'dismiss') el.hidden = true;
    };
  }

  function e(text) {
    return String(text == null ? '' : text).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  /** name: what this page is called, for the other tab's message. */
  function start(name) {
    page = name;
    if (!global.BroadcastChannel || channel) return;
    channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = function (event) {
      var msg = event.data || {};
      if (msg.from === self || !msg.page) return;
      if (msg.type === 'hello') {
        channel.postMessage({ type: 'here', from: self, page: page });
        show('<span><strong>' + e(msg.page) + '</strong> was just opened in another tab. Both edit ' +
          'the same draft, so edit in one at a time, and reload this page before editing here again.</span>');
      }
      if (msg.type === 'here') {
        show('<span><strong>' + e(msg.page) + '</strong> is also open in another tab. Both edit ' +
          'the same draft, so edit in one at a time, and reload the other before using it.</span>');
      }
      if (msg.type === 'saved') {
        show('<span><strong>Changes were saved in another tab (' + e(msg.page) + ').</strong> ' +
          'This page is now out of date. Reload it before editing here, or your next change ' +
          'will overwrite them.</span>', true);
      }
    };
    channel.postMessage({ type: 'hello', from: self, page: page });
  }

  /** Called after each successful save of the draft. */
  function saved() {
    if (channel) channel.postMessage({ type: 'saved', from: self, page: page });
  }

  global.DraftGuard = { start: start, saved: saved };
}(window));
