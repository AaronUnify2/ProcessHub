/* ===========================================================================
   studio-picker.js — find or make a variable without leaving the answer.

   Behind ＋Var in the studio's answer editor. Select the words that should
   be a variable ("$450") and press ＋Var:

     1. Variables already holding those words come first, each with what it
        is and its department, so the right one is picked and a duplicate
        is not made. ↑ ↓ and Enter choose without the mouse.
     2. If none is right, "Make a new variable" turns the box into the
        variable card's short form — value filled in, department from the
        question, document from the last one used — and Create puts it
        straight into the answer.

   A web-address variable chosen over other words ("our fees page") becomes
   a link on those words; anything else becomes a value chip, as ＋Var has
   always made.
   =========================================================================== */

(function (global) {
  'use strict';

  var MAX = 40;

  function e(text) { return Data.escapeHtml(text); }
  function norm(text) { return String(text == null ? '' : text).replace(/\s+/g, ' ').trim().toLowerCase(); }

  /** Variables ranked for a search: same value first, then partial matches. */
  function ranked(text) {
    var q = norm(text);
    var list = Data.state.variables.variables;
    if (!q) return list.slice().sort(function (a, b) {
      return String(a.value).localeCompare(String(b.value));
    }).slice(0, MAX);
    var words = q.split(' ');
    return list.map(function (v) {
      var value = norm(v.value);
      var label = norm(StudioVars.labelOf(v));
      var hay = value + ' ' + label + ' ' + norm(v.question) + ' ' + norm((v.source || {}).title);
      var score = value === q ? 100 : value.indexOf(q) === 0 ? 60 : value.indexOf(q) !== -1 ? 40 : 0;
      if (!score && words.every(function (w) { return hay.indexOf(w) !== -1; })) score = 20;
      return { v: v, score: score };
    }).filter(function (r) { return r.score; })
      .sort(function (a, b) { return b.score - a.score || String(a.v.value).localeCompare(String(b.v.value)); })
      .slice(0, MAX)
      .map(function (r) { return r.v; });
  }

  /** The markup to put into the answer for a variable. */
  function markupFor(v, selected) {
    var words = String(selected || '').trim();
    if (v.type === 'url' && words && norm(words) !== norm(v.value)) {
      return '<a href="' + e(v.value) + '" target="_blank" data-var-href="' + e(v.id) + '">' + e(words) + '</a>';
    }
    // Through editableHtml, so it is a chip like the rest from the moment it
    // lands: dotted while unverified, closed to the caret.
    return Data.editableHtml('<span class="faq-var" data-var="' + e(v.id) + '">' + e(v.value) + '</span>') + '&nbsp;';
  }

  /**
   * selected  the words selected in the answer when ＋Var was pressed
   * insert    puts markup where they were (from RichText)
   * ownerId   the question's department, the default for a new variable
   */
  function open(selected, insert, ownerId) {
    var modal = document.getElementById('valueModal');
    var body = document.getElementById('vmBody');
    var title = document.getElementById('vmTitle');
    var sub = document.getElementById('vmSub');
    var cursor = 0;
    var results = [];

    function close() {
      modal.hidden = true;
      document.removeEventListener('keydown', onKey, true);
    }

    function choose(v) {
      close();
      insert(markupFor(v, selected));
      Studio.toast('Inserted ' + v.value + '.');
    }

    function onKey(event) {
      if (modal.hidden) return;
      if (event.key === 'Escape') { event.preventDefault(); close(); }
    }

    // ---- step 1: find --------------------------------------------------------

    function showFind(text) {
      title.textContent = 'Insert a value';
      sub.textContent = selected
        ? 'Use a variable for “' + selected.trim().slice(0, 60) + '”, or make a new one.'
        : 'Pick a variable to put where the cursor is, or make a new one.';
      body.innerHTML =
        '<input type="search" id="vmSearch" autocomplete="off" spellcheck="false" ' +
        'placeholder="Search by value, what it is or document" value="' + e(text) + '" aria-label="Search variables">' +
        '<div class="vm-list" id="vmList" role="listbox"></div>' +
        '<div class="vm-new"><button class="btn primary" id="vmMake">＋ Make a new variable' +
        (text ? ' for “' + e(text.slice(0, 40)) + '”' : '') + '</button>' +
        '<span class="hint">↑ ↓ to move · Enter to insert · Esc to close</span></div>';

      var search = document.getElementById('vmSearch');
      var list = document.getElementById('vmList');

      function draw() {
        results = ranked(search.value);
        cursor = Math.min(cursor, Math.max(0, results.length - 1));
        var exact = results.filter(function (v) { return norm(v.value) === norm(search.value); }).length;
        list.innerHTML = results.length
          ? (exact > 1 ? '<p class="vm-note">' + exact + ' variables hold this value — check what each one is.</p>' : '') +
            results.map(function (v, i) {
              var st = v.status || 'pending';
              return '<button class="vm-row' + (i === cursor ? ' active' : '') + '" role="option" data-i="' + i + '"' +
                (i === cursor ? ' aria-selected="true"' : '') + '>' +
                '<span class="dot st-' + e(st) + '" title="' + e(StudioVars.STATUS_LABEL[st] || st) + '"></span>' +
                '<span class="vm-text"><span class="vm-main">' + e(v.value) +
                (v.internal === true ? ' 🔒' : '') + '</span>' +
                '<span class="vm-sub">' + e(StudioVars.labelOf(v)) +
                (v.ownerId ? ' · ' + e(Data.taxonomyName(v.ownerId)) : '') + '</span></span></button>';
            }).join('')
          : '<p class="vm-note">No variable holds that yet. Make one below.</p>';
        var make = document.getElementById('vmMake');
        make.innerHTML = '＋ Make a new variable' +
          (search.value.trim() ? ' for “' + e(search.value.trim().slice(0, 40)) + '”' : '');
        var active = list.querySelector('.vm-row.active');
        if (active) active.scrollIntoView({ block: 'nearest' });
      }

      search.addEventListener('input', function () { cursor = 0; draw(); });
      search.addEventListener('keydown', function (event) {
        if (event.key === 'ArrowDown') { event.preventDefault(); cursor = Math.min(results.length - 1, cursor + 1); draw(); }
        if (event.key === 'ArrowUp') { event.preventDefault(); cursor = Math.max(0, cursor - 1); draw(); }
        if (event.key === 'Enter') {
          event.preventDefault();
          if (results[cursor]) choose(results[cursor]);
          else showMake(search.value.trim());
        }
      });
      list.addEventListener('click', function (event) {
        var row = event.target.closest('[data-i]');
        if (row) choose(results[Number(row.dataset.i)]);
      });
      document.getElementById('vmMake').addEventListener('click', function () {
        showMake(search.value.trim());
      });
      draw();
      search.focus();
      search.select();
    }

    // ---- step 2: make --------------------------------------------------------

    function showMake(value) {
      // The selected words start as the value. For a link, type its address
      // over them: the words stay in the answer as the link's text.
      var m = StudioVars.newModel(value, ownerId);
      title.textContent = 'New variable';
      sub.textContent = 'It goes into the answer as soon as it is made. Type, definition and the rest can be added later.';
      body.innerHTML = StudioVars.form(m, 'quick') +
        '<div class="modal-actions"><button class="btn" id="vmBack">‹ Back to search</button>' +
        '<span class="spacer"></span><button class="btn primary" id="vmCreate">Create and insert</button></div>';

      var root = body.querySelector('.vf');
      var button = document.getElementById('vmCreate');
      function label() {
        button.textContent = (!m.title && !m.url) ? 'Create without a source, and insert' : 'Create and insert';
      }
      StudioVars.wireForm(root, m, 'quick', label, function (id) {
        var v = Data.variable(id);
        if (v) choose(v);
      });
      label();

      function submit() {
        var list = StudioVars.problems(m);
        if (list.length) { StudioVars.showProblems(root, list); return; }
        var id = StudioVars.createFrom(m);
        var v = Data.variable(id);
        close();
        insert(markupFor(v, selected));
        Studio.toast('Made ' + v.value + ' and put it in the answer.');
      }
      button.addEventListener('click', submit);
      document.getElementById('vmBack').addEventListener('click', function () { showFind(value); });
      root.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' && event.target.tagName === 'INPUT' && event.target.type !== 'checkbox') {
          event.preventDefault();
          submit();
        }
      });
      root.querySelector('[data-f="' + (m.value ? 'what' : 'value') + '"]').focus();
    }

    document.getElementById('vmClose').onclick = close;
    modal.onclick = function (event) { if (event.target === modal) close(); };
    document.addEventListener('keydown', onKey, true);
    modal.hidden = false;
    showFind(String(selected || '').trim());
  }

  global.StudioPicker = { open: open, markupFor: markupFor };
}(window));
