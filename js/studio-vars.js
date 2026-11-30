/* ===========================================================================
   studio-vars.js — the Content Studio's Variables section.

   The card asks for what a variable needs and nothing more up front:

     Value · What it is · Department · Where it comes from

   "What it is" is not a field of its own. The meaning of a variable already
   lives in its question — "Is this still the pre-lodgement meeting fee:
   $300?" — so the card writes the question from what it is and the value,
   and reads what it is back out of a question written that way. The
   question stays on show and can be changed by hand; a question that does
   not follow the pattern is left exactly as it is.

   Everything else a variable can carry — type, definition, note, internal —
   sits under "More details". Verification stays in Process Hub.

   The same card makes a new variable from the answer editor's picker
   (studio-picker.js), through form() and readForm().
   =========================================================================== */

(function (global) {
  'use strict';

  var TYPES = ['text', 'money', 'url', 'phone', 'email', 'time', 'date', 'system', 'form', 'org'];
  var TYPE_LABEL = {
    text: 'Text', money: 'Money', url: 'Web address', phone: 'Phone number', email: 'Email address',
    time: 'Time or hours', date: 'Date', system: 'System name', form: 'Form', org: 'Organisation'
  };
  var STATUS_LABEL = { current: 'Verified', pending: 'Not verified yet', stale: 'Needs checking' };
  var FILTERS = [
    ['all', 'All'], ['source', 'Needs a source'], ['unverified', 'Not verified'],
    ['unused', 'Not used'], ['internal', 'Internal']
  ];

  var filter = 'all';
  var query = '';
  var activeId = null;
  var listRoot = null;

  function e(text) { return Data.escapeHtml(text); }
  function vars() { return Data.state.variables.variables; }
  function norm(text) { return String(text == null ? '' : text).replace(/\s+/g, ' ').trim().toLowerCase(); }

  // ---- what a variable is, and its question --------------------------------

  /** The question a confirmation email asks, written the house way. */
  function questionFor(what, value, type) {
    what = String(what || '').replace(/\s+/g, ' ').trim().replace(/[?:.]+$/, '');
    if (!what) return '';
    var the = /^(the|a|an)\s/i.test(what) ? '' : 'the ';
    if (type === 'url') return 'Is this still the correct web address for ' + the + what + '?';
    return 'Is this still ' + the + what + ': ' + String(value == null ? '' : value).trim() + '?';
  }

  var PATTERNS = [
    // Is this still the correct web address for the X?
    { re: /^Is this still the correct (?:web address|link|URL|address) for (?:the )?(.+?)\??$/i, url: true },
    // Is this still the X: value?
    { re: /^Is this still (?:the )?(.+?):\s*(.+?)\?$/i },
    // What is the (current) X?
    { re: /^What is the (?:current )?(.+?)\??$/i, loose: true }
  ];

  /**
   * What a variable is, read from its question. linked is true when the
   * question is exactly what questionFor() would write, so editing the value
   * or what it is can safely rewrite it.
   */
  function describe(v) {
    var q = String(v.question || '').trim();
    if (!q) return { what: '', linked: true };
    for (var i = 0; i < PATTERNS.length; i++) {
      var m = q.match(PATTERNS[i].re);
      if (!m) continue;
      if (PATTERNS[i].url && v.type !== 'url') continue;
      var what = m[1].replace(/[?\s]+$/, '').trim();
      return { what: what, linked: !PATTERNS[i].loose && q === questionFor(what, v.value, v.type) };
    }
    return { what: '', linked: false };
  }

  /** How a variable is named in a list: what it is, or its question. */
  function labelOf(v) {
    var d = describe(v);
    return d.what || String(v.question || '').trim() || 'No description yet';
  }

  /** A sensible type for a value typed in, before anyone chooses one. */
  function inferType(value) {
    var v = String(value || '').trim();
    if (/^https?:\/\/\S+$/i.test(v) || /^www\.\S+\.\S+$/i.test(v)) return 'url';
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return 'email';
    if (/^\$\s?\d/.test(v)) return 'money';
    if (/^(\+?61|0|1300|1800|13)[\d\s()-]{5,}$/.test(v)) return 'phone';
    if (/\b\d{1,2}([:.]\d{2})?\s?(am|pm)\b/i.test(v)) return 'time';
    return 'text';
  }

  /** Other variables holding the same value — possible duplicates. */
  function sameValue(value, exceptId) {
    var key = norm(value);
    if (!key) return [];
    return vars().filter(function (v) { return v.id !== exceptId && norm(v.value) === key; });
  }

  // ---- where a variable is used --------------------------------------------

  function usageOf(id) {
    var out = { faqs: [], sheets: [], processes: [], total: 0 };
    var usage = Data.state.index.usage[id];
    (usage ? usage.processes : []).forEach(function (owner) {
      var idx = Data.state.index;
      if (idx.faqs[owner]) out.faqs.push(idx.faqs[owner]);
      else if (idx.factSheets[owner]) out.sheets.push(idx.factSheets[owner]);
      else if (idx.processes[owner]) out.processes.push(idx.processes[owner]);
    });
    out.total = out.faqs.length + out.sheets.length + out.processes.length;
    return out;
  }

  // ---- the list ------------------------------------------------------------

  function passesFilter(v) {
    if (filter === 'source') return Data.needsSource(v);
    if (filter === 'unverified') return v.status !== 'current';
    if (filter === 'unused') return !usageOf(v.id).total;
    if (filter === 'internal') return v.internal === true;
    return true;
  }

  function passesQuery(v) {
    if (!query) return true;
    var s = v.source || {};
    var hay = norm([v.value, v.question, v.note, v.definition, s.title, v.id,
      v.ownerId ? Data.taxonomyPath(v.ownerId) : ''].join(' '));
    return query.split(' ').every(function (word) { return hay.indexOf(word) !== -1; });
  }

  /** Variables grouped under their department, in tree order. */
  function grouped(list) {
    var byOwner = {};
    list.forEach(function (v) {
      var key = v.ownerId && Data.state.index.taxonomy[v.ownerId] ? v.ownerId : '';
      (byOwner[key] = byOwner[key] || []).push(v);
    });
    var out = Studio.departments().filter(function (d) { return byOwner[d.id]; }).map(function (d) {
      return { key: d.id, label: d.path, items: byOwner[d.id] };
    });
    if (byOwner['']) out.push({ key: '', label: 'No department yet', items: byOwner[''], warn: true });
    out.forEach(function (g) {
      g.items.sort(function (a, b) { return labelOf(a).localeCompare(labelOf(b)); });
    });
    return out;
  }

  function mountList(root) {
    listRoot = root;
    root.innerHTML =
      '<div class="sl-head">' +
      '<div class="sl-search"><input type="search" id="slSearch" autocomplete="off" spellcheck="false" ' +
      'placeholder="Search values, what they are, documents…" aria-label="Search variables" value="' +
      e(query) + '"><kbd>/</kbd></div>' +
      '<div class="sl-filters" role="group" aria-label="Show">' +
      FILTERS.map(function (f) {
        return '<button class="chip' + (f[0] === filter ? ' on' : '') + '" data-filter="' + f[0] +
          '" aria-pressed="' + (f[0] === filter) + '">' + e(f[1]) + '</button>';
      }).join('') + '</div>' +
      '<div class="sl-actions"><a class="btn primary small" href="#/variables/new">+ New variable</a>' +
      '<span class="sl-count" id="slCount"></span></div>' +
      '</div><div class="sl-body" id="slBody"></div>';

    var search = root.querySelector('#slSearch');
    search.addEventListener('input', function () {
      query = norm(search.value);
      renderList();
    });
    root.querySelector('.sl-filters').addEventListener('click', function (event) {
      var chip = event.target.closest('[data-filter]');
      if (!chip) return;
      filter = chip.dataset.filter;
      Array.prototype.forEach.call(root.querySelectorAll('[data-filter]'), function (c) {
        var on = c.dataset.filter === filter;
        c.classList.toggle('on', on);
        c.setAttribute('aria-pressed', on);
      });
      renderList();
    });
    root.querySelector('#slBody').addEventListener('click', function (event) {
      var head = event.target.closest('[data-group]');
      if (!head) return;
      var closed = Studio.pref('varsClosed', {});
      closed[head.dataset.group] = !closed[head.dataset.group];
      Studio.savePref('varsClosed', closed);
      renderList();
    });
    renderList();
  }

  /** www.example.gov.au/…/last-part — enough to recognise a link. */
  function shortUrl(url) {
    var m = String(url || '').match(/^https?:\/\/(?:www\.)?([^/?#]+)(.*)$/i);
    if (!m) return String(url || '');
    var parts = m[2].split(/[/?#]/).filter(Boolean);
    var last = parts.length ? decodeURIComponentSafe(parts[parts.length - 1]) : '';
    return m[1] + (parts.length > 1 ? '/…/' : '/') + last;
  }

  function decodeURIComponentSafe(text) {
    try { return decodeURIComponent(text); } catch (err) { return text; }
  }

  function statusDot(v) {
    var st = v.status || 'pending';
    return '<span class="dot st-' + e(st) + '" title="' + e(STATUS_LABEL[st] || st) + '"></span>';
  }

  function renderList() {
    if (!listRoot || !document.getElementById('slBody')) return;
    var body = document.getElementById('slBody');
    var scroll = listRoot.scrollTop;
    var shown = vars().filter(function (v) { return passesFilter(v) && passesQuery(v); });
    var closed = Studio.pref('varsClosed', {});
    var searching = !!query || filter !== 'all';

    body.innerHTML = shown.length ? grouped(shown).map(function (g) {
      var open = searching || !closed[g.key || '_none'];
      return '<section class="sl-group' + (g.warn ? ' warn' : '') + '">' +
        '<button class="sl-group-head" data-group="' + e(g.key || '_none') + '" aria-expanded="' + open + '">' +
        '<span class="caret">' + (open ? '▾' : '▸') + '</span><span class="sl-group-name">' + e(g.label) +
        '</span><span class="count">' + g.items.length + '</span></button>' +
        (open ? g.items.map(function (v) {
          var used = usageOf(v.id).total;
          // A web address says little at a glance; what it is says more.
          var isLink = v.type === 'url' && describe(v).what;
          var main = isLink ? labelOf(v) : (v.value || '—');
          var sub = isLink ? shortUrl(v.value) : labelOf(v);
          return '<a class="sl-row' + (v.id === activeId ? ' active' : '') + '" href="#/variable/' +
            encodeURIComponent(v.id) + '">' +
            statusDot(v) +
            '<span class="sl-text"><span class="sl-main">' + e(main) +
            (v.internal === true ? ' <span class="lock" title="Internal — never published">🔒</span>' : '') +
            '</span><span class="sl-sub">' + e(sub) + '</span></span>' +
            '<span class="sl-tags">' +
            (Data.needsSource(v) ? '<span class="tag">no source</span>' : '') +
            (used ? '' : '<span class="tag quiet">unused</span>') +
            '</span></a>';
        }).join('') : '') +
        '</section>';
    }).join('') : '<p class="sl-empty">Nothing matches.' +
      (searching ? ' Try fewer words, or show All.' : '') + '</p>';

    document.getElementById('slCount').textContent = shown.length + ' of ' + vars().length;
    listRoot.scrollTop = scroll;
  }

  // ---- the card ------------------------------------------------------------

  /**
   * The form's starting values. For an existing variable they come from it;
   * for a new one, from what was selected and what was used last.
   */
  function modelOf(v) {
    var d = describe(v);
    var s = v.source || {};
    return {
      id: v.id, value: v.value || '', what: d.what, question: v.question || '', questionAuto: d.linked,
      type: v.type || 'text', typeAuto: false, ownerId: v.ownerId || '',
      title: s.title || '', url: s.url || '', excerpt: s.excerpt || '', checked: s.checked || '',
      seenToday: false, definition: v.definition || '', note: v.note || '', internal: v.internal === true,
      status: v.status || 'pending', lastVerified: v.lastVerified || '', verifiedBy: v.verifiedBy || ''
    };
  }

  function newModel(value, ownerId) {
    var last = Studio.pref('lastSource', null) || {};
    var type = inferType(value);
    return {
      id: '', value: value || '', what: '', question: '', questionAuto: true,
      type: type, typeAuto: true, ownerId: ownerId || Studio.pref('lastOwnerId', ''),
      title: last.title || '', url: last.url || '', excerpt: '', checked: '',
      // A document chosen from those already cited was not necessarily
      // opened today, so the box starts unticked (see wireForm).
      seenToday: false, definition: '', note: '', internal: false, status: 'pending'
    };
  }

  function sourcesDatalist() {
    return '<datalist id="studioSources">' + Data.sources().map(function (s) {
      return '<option value="' + e(s.title || s.url) + '">' +
        e(s.variables.length + ' value' + (s.variables.length === 1 ? '' : 's')) + '</option>';
    }).join('') + '</datalist>';
  }

  /**
   * The card's fields. mode 'edit' saves each change as it is made; 'new'
   * and 'quick' (the picker's compact version) hold the values until the
   * person presses Create.
   */
  function form(m, mode) {
    var quick = mode === 'quick';
    var typeOptions = TYPES.map(function (t) {
      return '<option value="' + t + '"' + (t === m.type ? ' selected' : '') + '>' + e(TYPE_LABEL[t]) + '</option>';
    }).join('');

    return '<div class="vf" data-mode="' + mode + '">' +
      '<div class="vf-row">' +
      '<label class="fld vf-value"><span class="fld-label">Value <em>required</em></span>' +
      '<input type="text" data-f="value" value="' + e(m.value) + '" autocomplete="off" ' +
      'placeholder="$300, 1300 697 372, https://…"></label>' +
      '<label class="fld vf-type"><span class="fld-label">Kind</span><select data-f="type">' + typeOptions +
      '</select></label></div>' +
      '<div class="vf-dupes" data-slot="dupes" hidden></div>' +

      '<label class="fld"><span class="fld-label">What it is <em>required</em></span>' +
      '<input type="text" data-f="what" value="' + e(m.what) + '" autocomplete="off" ' +
      'placeholder="e.g. pre-lodgement meeting fee"></label>' +

      '<label class="fld"><span class="fld-label">Question for the confirmation email</span>' +
      '<input type="text" data-f="question" value="' + e(m.question) + '" autocomplete="off" ' +
      'placeholder="Written for you from what it is and the value">' +
      '<span class="fld-hint" data-slot="qhint">' +
      (m.questionAuto ? 'Written from what it is — change it if it reads oddly.'
        : 'Written by hand, so it is left as it is. Clear it to have it written for you.') +
      '</span></label>' +

      '<label class="fld"><span class="fld-label">Department that confirms it <em>required</em></span>' +
      '<select data-f="ownerId">' + Studio.departmentOptions(m.ownerId) + '</select></label>' +

      '<fieldset class="fld-group"><legend>Where it comes from</legend>' +
      '<label class="fld"><span class="fld-label">Document</span>' +
      '<input type="text" data-f="title" list="studioSources" value="' + e(m.title) + '" autocomplete="off" ' +
      'placeholder="Start typing — documents already cited come up"></label>' +
      '<label class="fld"><span class="fld-label">Link</span>' +
      '<input type="url" data-f="url" value="' + e(m.url) + '" autocomplete="off" placeholder="https://…"></label>' +
      '<label class="fld"><span class="fld-label">Where it says so <span class="optional">optional</span></span>' +
      '<input type="text" data-f="excerpt" value="' + e(m.excerpt) + '" autocomplete="off" ' +
      'placeholder="Page or section, and the words quoted"></label>' +
      '<label class="check"><input type="checkbox" data-f="seenToday"' + (m.seenToday ? ' checked' : '') + '> ' +
      '<span data-slot="seenLabel">' + (m.checked && mode === 'edit'
        ? 'I checked it again today <span class="hint">(last checked ' + e(m.checked) + ')</span>'
        : 'I looked at this document today') + '</span></label>' +
      '<p class="fld-hint" data-slot="srchint"></p>' +
      '</fieldset>' +

      (quick ? '' :
        '<details class="more"' + (m.definition || m.note || m.internal ? ' open' : '') + '>' +
        '<summary>More details</summary>' +
        '<label class="fld"><span class="fld-label">Definition shown on hover <span class="optional">optional</span></span>' +
        '<textarea data-f="definition" rows="2" placeholder="What it means, for readers who hover over it in an answer">' +
        e(m.definition) + '</textarea></label>' +
        '<label class="fld"><span class="fld-label">Note for the department <span class="optional">optional</span></span>' +
        '<textarea data-f="note" rows="2" placeholder="Context for whoever confirms it">' + e(m.note) + '</textarea></label>' +
        '<label class="check"><input type="checkbox" data-f="internal"' + (m.internal ? ' checked' : '') + '> ' +
        'Internal only — never published</label>' +
        '</details>') +
      sourcesDatalist() +
      '</div>';
  }

  /**
   * Bring a form to life: the question follows what it is and the value,
   * the kind follows the value until chosen, a known document fills in its
   * link, a possible duplicate is pointed out. onField(name, value) is told
   * of every change; in 'edit' mode that is what saves it.
   */
  function wireForm(root, m, mode, onField, onPickDuplicate) {
    var $ = function (name) { return root.querySelector('[data-f="' + name + '"]'); };
    var slot = function (name) { return root.querySelector('[data-slot="' + name + '"]'); };
    var known = Data.sources();

    function findSource(text) {
      var key = norm(text);
      if (!key) return null;
      return known.find(function (s) { return norm(s.title) === key || norm(s.url) === key; }) || null;
    }

    function rewriteQuestion() {
      if (!m.questionAuto) return;
      m.question = questionFor(m.what, m.value, m.type);
      $('question').value = m.question;
    }

    function showDupes() {
      var box = slot('dupes');
      var list = sameValue(m.value, m.id);
      if (!list.length) { box.hidden = true; box.innerHTML = ''; return; }
      box.hidden = false;
      box.innerHTML = '<p><strong>Already a variable with this value.</strong> ' +
        (mode === 'edit' ? 'Check it is a different fact:' : 'Use it if it is the same fact:') + '</p>' +
        list.slice(0, 4).map(function (v) {
          return '<div class="dupe"><span class="dupe-main">' + e(v.value) + '</span>' +
            '<span class="dupe-sub">' + e(labelOf(v)) +
            (v.ownerId ? ' · ' + e(Data.taxonomyName(v.ownerId)) : '') + '</span>' +
            (onPickDuplicate
              ? '<button type="button" class="btn small" data-dupe="' + e(v.id) + '">Use this one</button>'
              : '<a class="btn small" href="#/variable/' + encodeURIComponent(v.id) + '">Open</a>') +
            '</div>';
        }).join('');
    }

    /**
     * A document typed or pasted in fresh is one the person has in front of
     * them, so the box is ticked for them — on a new variable, or the first
     * time an existing one is given a source. Never over a date already held.
     */
    function seenNow() {
      if (m.seenToday || (mode === 'edit' && m.checked)) return;
      m.seenToday = true;
      $('seenToday').checked = true;
      if (mode === 'edit') { m.checked = Studio.today(); onField('seenToday', true); }
    }

    function sourceHint() {
      var hint = slot('srchint');
      if (!m.title && !m.url) {
        hint.textContent = 'No source yet. That is fine for a draft — Process Hub lists the values still needing one.';
      } else if (findSource(m.title) || findSource(m.url)) {
        hint.textContent = 'A document already cited — it groups with the other values from it.';
      } else {
        hint.textContent = 'A new document. Name it as it is titled, and link straight to it.';
      }
    }

    root.addEventListener('input', function (event) {
      var name = event.target.getAttribute('data-f');
      if (name === 'what') {
        m.what = event.target.value;
        rewriteQuestion();
      }
      if (name === 'value') {
        m.value = event.target.value;
        if (m.typeAuto) { m.type = inferType(m.value); $('type').value = m.type; }
        rewriteQuestion();
        showDupes();
      }
    });

    root.addEventListener('change', function (event) {
      var input = event.target;
      var name = input.getAttribute('data-f');
      if (!name) return;
      var value = input.type === 'checkbox' ? input.checked : input.value;

      if (name === 'value') {
        m.value = value.trim();
        input.value = m.value;
        onField('value', m.value);
        if (m.questionAuto) onField('question', m.question);
      } else if (name === 'what') {
        m.what = value.trim();
        if (!m.questionAuto && m.what) {
          // Typing what it is takes the question back over.
          m.questionAuto = true;
          slot('qhint').textContent = 'Written from what it is — change it if it reads oddly.';
        }
        rewriteQuestion();
        onField('question', m.question);
      } else if (name === 'question') {
        m.question = value.trim();
        m.questionAuto = !m.question || m.question === questionFor(m.what, m.value, m.type);
        if (!m.question) rewriteQuestion();
        slot('qhint').textContent = m.questionAuto
          ? 'Written from what it is — change it if it reads oddly.'
          : 'Written by hand, so it is left as it is. Clear it to have it written for you.';
        onField('question', m.question);
      } else if (name === 'type') {
        m.type = value;
        m.typeAuto = false;
        rewriteQuestion();
        onField('type', m.type);
        if (m.questionAuto) onField('question', m.question);
      } else if (name === 'title') {
        m.title = value.trim();
        var byTitle = findSource(m.title);
        if (byTitle) {
          m.title = byTitle.title || m.title;
          input.value = m.title;
          if (!m.url || findSource(m.url)) { m.url = byTitle.url; $('url').value = m.url; onField('url', m.url); }
          // An existing document: ticking that it was looked at today is
          // the person's call, not a default.
          if (mode !== 'edit') { m.seenToday = false; $('seenToday').checked = false; }
        }
        onField('title', m.title);
        if (!byTitle && m.title) seenNow();
      } else if (name === 'url') {
        m.url = value.trim();
        var byUrl = findSource(m.url);
        if (byUrl && !m.title) { m.title = byUrl.title; $('title').value = m.title; onField('title', m.title); }
        onField('url', m.url);
        if (!byUrl && m.url) seenNow();
      } else {
        m[name] = typeof value === 'string' ? value.trim() : value;
        onField(name, m[name]);
      }
      if (name === 'title' || name === 'url') sourceHint();
    });

    root.addEventListener('click', function (event) {
      var pick = event.target.closest('[data-dupe]');
      if (pick && onPickDuplicate) onPickDuplicate(pick.dataset.dupe);
    });

    showDupes();
    sourceHint();
  }

  /** What is missing before a new variable can be made, as messages. */
  function problems(m) {
    var out = [];
    if (!m.value.trim()) out.push(['value', 'Type the value.']);
    if (!m.question.trim()) out.push(['what', 'Say what it is — it writes the question for the confirmation email.']);
    if (!m.ownerId) out.push(['ownerId', 'Choose the department that confirms it.']);
    return out;
  }

  /** Make the variable a new form describes. Returns its id. */
  function createFrom(m) {
    var source = (m.title || m.url)
      ? { title: m.title, url: m.url, excerpt: m.excerpt, checked: m.seenToday ? Studio.today() : '' }
      : null;
    var id = Edit.createVariable(m.value.trim(), {
      name: m.what || m.value, type: m.type, question: m.question.trim(), ownerId: m.ownerId,
      note: m.note, definition: m.definition, internal: m.internal, source: source
    });
    Studio.savePref('lastOwnerId', m.ownerId);
    if (source) Studio.savePref('lastSource', { title: m.title, url: m.url });
    return id;
  }

  /** Mark each problem on its field, and focus the first. */
  function showProblems(root, list) {
    Array.prototype.forEach.call(root.querySelectorAll('.fld.bad'), function (f) {
      f.classList.remove('bad');
      var msg = f.querySelector('.fld-error');
      if (msg) msg.remove();
    });
    list.forEach(function (p, i) {
      var input = root.querySelector('[data-f="' + p[0] + '"]');
      if (!input) return;
      var fld = input.closest('.fld');
      fld.classList.add('bad');
      fld.insertAdjacentHTML('beforeend', '<span class="fld-error">' + e(p[1]) + '</span>');
      if (i === 0) input.focus();
    });
  }

  // ---- pages ---------------------------------------------------------------

  function backLink() {
    return '<a class="back-link" href="#/variables">‹ All variables</a>';
  }

  function empty() {
    activeId = null;
    var all = vars();
    var unsourced = all.filter(Data.needsSource).length;
    var unowned = all.filter(function (v) { return !v.ownerId; }).length;
    Studio.workPane().innerHTML = '<div class="work-empty">' +
      '<h1>Variables</h1>' +
      '<p>Each fee, phone number, link and time, written once and used everywhere. Change one and ' +
      'every answer that uses it changes with it.</p>' +
      '<p><a class="btn primary" href="#/variables/new">+ New variable</a></p>' +
      '<p class="hint">Pick one on the left to change it. Making a variable while writing an answer is ' +
      'quicker still: select the words in the answer and press <strong>＋Var</strong>.</p>' +
      (unsourced || unowned
        ? '<p class="hint">' + (unsourced ? unsourced + ' public values still need a source. ' : '') +
          (unowned ? unowned + ' have no department yet. ' : '') + 'The chips above the list find them.</p>'
        : '') +
      '</div>';
  }

  function usedHtml(id) {
    var u = usageOf(id);
    if (!u.total) return '<section class="card-section"><h2>Where it’s used</h2>' +
      '<p class="hint">Nowhere yet. Put it into an answer with <strong>＋Var</strong> in the editor.</p></section>';
    var row = function (href, title, sub, external) {
      return '<a class="used-row" href="' + e(href) + '"' + (external ? ' target="_blank" rel="noopener"' : '') + '>' +
        '<span class="used-title">' + e(title) + '</span><span class="used-sub">' + e(sub) + '</span></a>';
    };
    return '<section class="card-section"><h2>Where it’s used <span class="count">' + u.total + '</span></h2>' +
      '<p class="hint">Change the value here and each of these changes with it.</p>' +
      u.faqs.map(function (q) {
        var tab = q.publish && q.publish.tabId ? FaqOrder.tab(q.publish.tabId) : null;
        return row('#/faq/' + encodeURIComponent(q.id), Data.plainText(q.q),
          'FAQ · ' + (tab ? Data.plainText(tab.label) + ' tab' : 'not published'));
      }).join('') +
      u.sheets.map(function (s) {
        return row('index.html#/factsheet/' + encodeURIComponent(s.id), s.title, 'Fact sheet · opens in Process Hub', true);
      }).join('') +
      u.processes.map(function (p) {
        return row('index.html#/process/' + encodeURIComponent(p.id), p.name, 'Process · opens in Process Hub', true);
      }).join('') +
      '</section>';
  }

  function open(id) {
    var v = Data.variable(id);
    if (!v) {
      Studio.workPane().innerHTML = '<div class="work-empty"><h1>Not found</h1><p>No variable called ' +
        e(id) + '. It may have been deleted.</p>' + backLink() + '</div>';
      return;
    }
    activeId = id;
    var m = modelOf(v);
    var used = usageOf(id).total;
    var st = v.status || 'pending';

    Studio.workPane().innerHTML = '<article class="card">' +
      '<div class="card-top">' + backLink() +
      '<span class="status-chip st-' + e(st) + '">' + e(STATUS_LABEL[st] || st) + '</span>' +
      (v.lastVerified ? '<span class="hint">verified ' + e(v.lastVerified) +
        (v.verifiedBy ? ' by ' + e(v.verifiedBy) : '') + '</span>' : '') +
      '<span class="spacer"></span>' +
      '<a class="btn small" href="index.html#/variable/' + encodeURIComponent(id) + '" target="_blank" rel="noopener" ' +
      'title="Verify it, raise an issue or see its history in Process Hub">Open in Process Hub ↗</a></div>' +
      '<h1 class="card-title">' + e(v.value || 'No value') + '</h1>' +
      '<p class="card-sub">' + e(labelOf(v)) + '</p>' +
      form(m, 'edit') +
      usedHtml(id) +
      '<div class="card-foot">' +
      '<span class="hint">Changes save as you go, into the same draft as Process Hub. ' +
      '<strong>Publish</strong> sends them live.</span><span class="spacer"></span>' +
      (used
        ? '<span class="hint">In use, so it can’t be deleted</span>'
        : '<button class="btn small danger" id="delVar">Delete variable</button>') +
      '</div></article>';

    var root = Studio.workPane().querySelector('.vf');
    wireForm(root, m, 'edit', function (name, value) { saveField(v, name, value); });

    var del = document.getElementById('delVar');
    if (del) del.addEventListener('click', function () { remove(v); });
  }

  /** Save one field of an existing variable. */
  function saveField(v, name, value) {
    var id = v.id;
    if (name === 'seenToday') {
      if (value && Data.hasSource(v)) Edit.sourceSeen(id);
      return;
    }
    if (name === 'title' || name === 'url' || name === 'excerpt') {
      var s = v.source || {};
      var next = { title: s.title || '', url: s.url || '', excerpt: s.excerpt || '' };
      next[name] = value;
      if (!next.title && !next.url && !next.excerpt) {
        // Nothing left of the source: no source at all, as before one was added.
        if (v.source) { delete v.source; Edit.touch(); }
        return;
      }
      Edit.set('variable:' + id + ':source.' + name, value);
      return;
    }
    if (name === 'internal') { Edit.set('variable:' + id + ':internal', value ? 'true' : 'false'); return; }
    if (name === 'definition' && !value && v.definition === undefined) return;
    Edit.set('variable:' + id + ':' + name, value);
    if (name === 'value') {
      var title = Studio.workPane().querySelector('.card-title');
      if (title) title.textContent = value || 'No value';
    }
    if (name === 'question') {
      var sub = Studio.workPane().querySelector('.card-sub');
      if (sub) sub.textContent = labelOf(v);
    }
  }

  function remove(v) {
    if (usageOf(v.id).total) return;
    var list = vars();
    var index = list.indexOf(v);
    var copy = Storage.clone(v);
    if (!Edit.deleteVariable(v.id)) {
      Studio.toast('It is still used somewhere, so it was not deleted.');
      return;
    }
    Studio.navigate('#/variables');
    Studio.toast('Deleted ' + (copy.value || 'the variable') + '.', function () {
      Edit.restore('variable', copy, index);
      Studio.navigate('#/variable/' + encodeURIComponent(copy.id));
    });
  }

  function openNew(value, ownerId) {
    activeId = null;
    var m = newModel(value || '', ownerId);
    Studio.workPane().innerHTML = '<article class="card">' +
      '<div class="card-top">' + backLink() + '</div>' +
      '<h1 class="card-title">New variable</h1>' +
      '<p class="card-sub">Three things and a source. Everything else can wait.</p>' +
      form(m, 'new') +
      '<div class="card-foot"><span class="hint" id="newHint"></span><span class="spacer"></span>' +
      '<a class="btn" href="#/variables">Cancel</a>' +
      '<button class="btn primary" id="createVar">Create variable</button></div>' +
      '</article>';

    var root = Studio.workPane().querySelector('.vf');
    var button = document.getElementById('createVar');
    function label() {
      var noSource = !m.title && !m.url;
      button.textContent = noSource ? 'Create without a source' : 'Create variable';
      document.getElementById('newHint').textContent = noSource
        ? 'You can add the source later.' : '';
    }
    wireForm(root, m, 'new', function () { label(); });
    label();

    function submit() {
      var list = problems(m);
      if (list.length) { showProblems(root, list); return; }
      var id = createFrom(m);
      Studio.toast('Made ' + m.value + '. Put it into an answer with ＋Var.');
      Studio.navigate('#/variable/' + encodeURIComponent(id));
    }
    button.addEventListener('click', submit);
    root.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && event.target.tagName === 'INPUT' && event.target.type !== 'checkbox') {
        event.preventDefault();
        submit();
      }
    });
    root.querySelector('[data-f="' + (m.value ? 'what' : 'value') + '"]').focus();
  }

  global.StudioVars = {
    mountList: mountList,
    renderList: renderList,
    empty: empty,
    open: open,
    openNew: openNew,
    // for the picker
    form: form,
    wireForm: wireForm,
    newModel: newModel,
    problems: problems,
    showProblems: showProblems,
    createFrom: createFrom,
    labelOf: labelOf,
    describe: describe,
    questionFor: questionFor,
    STATUS_LABEL: STATUS_LABEL
  };
}(window));
