/* ===========================================================================
   studio.js — the Content Studio: variables and FAQ answers, streamlined.

   A second, focused way into the same content as Process Hub. It opens the
   same draft, edits it with the same Edit functions and publishes with the
   same Publish to GitHub (publishing.js), so a change made here is a change
   in Process Hub, on the public FAQ page and in Ask — nothing is kept apart.

   What it leaves out on purpose: processes, fact sheets, verification,
   issues and the dashboards. They stay in Process Hub, a click away.

   This file is the shell: routing, the header, the list and work panes,
   toasts with Undo, and the small preferences the studio remembers. The two
   sections are studio-vars.js and studio-faq.js; the value picker in the
   answer editor is studio-picker.js.

   Routes:
     #/faqs              the FAQ list
     #/faqs/new          a new question
     #/faq/<id>          one question, in the editor
     #/variables         the variable list
     #/variable/<id>     one variable
     #/variables/new     a new variable
   =========================================================================== */

(function (global) {
  'use strict';

  var prefs = Storage.loadPrefs();
  if (!prefs.studio || typeof prefs.studio !== 'object') prefs.studio = {};

  function e(text) { return Data.escapeHtml(text); }
  function today() { return new Date().toISOString().slice(0, 10); }

  var listPane = document.getElementById('listPane');
  var workPane = document.getElementById('workPane');
  var section = '';

  // ---- preferences ---------------------------------------------------------
  // Kept beside Process Hub's own preferences, under "studio", and re-read
  // before each write so a preference saved by Process Hub in another tab is
  // not thrown away.

  function pref(key, fallback) {
    var value = prefs.studio[key];
    return value === undefined ? fallback : value;
  }

  function savePref(key, value) {
    prefs.studio[key] = value;
    var fresh = Storage.loadPrefs();
    if (!fresh.studio || typeof fresh.studio !== 'object') fresh.studio = {};
    fresh.studio[key] = value;
    Storage.savePrefs(fresh);
  }

  // ---- departments ---------------------------------------------------------

  /** Every department in tree order: [{ id, name, path, depth }]. */
  function departments() {
    var out = [];
    var children = Data.state.index.children;
    (function walk(parentKey, depth, trail) {
      (children[parentKey] || []).forEach(function (node) {
        var path = trail.concat(node.name);
        out.push({ id: node.id, name: node.name, path: path.join(' › '), depth: depth });
        walk(node.id, depth + 1, path);
      });
    }('__root__', 0, []));
    return out;
  }

  /** <option>s for a department select, indented by depth. */
  function departmentOptions(selected, placeholder) {
    return '<option value="">' + e(placeholder || 'Choose a department…') + '</option>' +
      departments().map(function (d) {
        return '<option value="' + e(d.id) + '"' + (d.id === selected ? ' selected' : '') + '>' +
          new Array(d.depth + 1).join('   ') + e(d.name) + '</option>';
      }).join('');
  }

  // ---- toasts --------------------------------------------------------------

  var toastTimer = null;

  /** A short message at the foot of the screen; undo, if given, adds Undo. */
  function toast(message, undo) {
    var box = document.getElementById('toast');
    clearTimeout(toastTimer);
    box.innerHTML = '<span>' + e(message) + '</span>' +
      (undo ? '<button class="btn small" id="toastUndo">Undo</button>' : '');
    box.hidden = false;
    if (undo) {
      document.getElementById('toastUndo').onclick = function () {
        box.hidden = true;
        undo();
      };
    }
    toastTimer = setTimeout(function () { box.hidden = true; }, undo ? 9000 : 3500);
  }

  // ---- routing -------------------------------------------------------------

  var ROUTES = [
    [/^#\/variables\/new$/, 'variables', function () { StudioVars.openNew(); return true; }],
    [/^#\/variable\/(.+)$/, 'variables', function (id) { StudioVars.open(id); return true; }],
    [/^#\/variables$/, 'variables', function () { StudioVars.empty(); return false; }],
    [/^#\/faqs\/new$/, 'faq', function () { StudioFaq.openNew(); return true; }],
    [/^#\/faq\/(.+)$/, 'faq', function (id) { StudioFaq.open(id); return true; }],
    [/^#\/faqs$/, 'faq', function () { StudioFaq.empty(); return false; }]
  ];

  function route() {
    // Whatever the answer editor holds goes into the draft before it is torn down.
    RichText.flush();
    var hash = location.hash || '';
    for (var i = 0; i < ROUTES.length; i++) {
      var match = hash.match(ROUTES[i][0]);
      if (!match) continue;
      showSection(ROUTES[i][1]);
      var detail = ROUTES[i][2](decodeURIComponent(match[1] || ''));
      document.body.classList.toggle('studio-detail', !!detail);
      refreshList();
      return;
    }
    navigate(pref('section', 'faq') === 'variables' ? '#/variables' : '#/faqs');
  }

  function navigate(target) {
    if (location.hash === target) route();
    else location.hash = target;
  }

  /** Switch the list pane to a section, drawing its search and filters once. */
  function showSection(name) {
    Array.prototype.forEach.call(document.querySelectorAll('.studio-tabs a'), function (a) {
      var on = a.dataset.section === name;
      a.classList.toggle('active', on);
      a.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (section === name) return;
    section = name;
    savePref('section', name);
    listPane.scrollTop = 0;
    if (name === 'variables') StudioVars.mountList(listPane);
    else StudioFaq.mountList(listPane);
  }

  var listTimer = null;

  /** Redraw the current list soon — after an edit, a few at a time. */
  function refreshList() {
    clearTimeout(listTimer);
    listTimer = setTimeout(function () {
      if (section === 'variables') StudioVars.renderList();
      if (section === 'faq') StudioFaq.renderList();
    }, 120);
  }

  // ---- saving --------------------------------------------------------------

  function onChange(count) {
    if (!count) return;
    Publishing.setStatus('draft', 'Draft · ' + count + ' change' + (count === 1 ? '' : 's'));
    refreshList();
  }

  function onSaved(count, err) {
    if (err) { Publishing.setStatus('error', 'Save failed'); return; }
    Publishing.setStatus('draft', 'Draft saved · ' + count + ' change' + (count === 1 ? '' : 's'));
  }

  // ---- start ---------------------------------------------------------------

  function start(data, from) {
    Data.load(data);
    Edit.init({ onChange: onChange, onSaved: onSaved });
    DraftGuard.start('Content Studio');

    if (from === 'draft') Publishing.setStatus('draft', 'Local draft');
    else Publishing.setStatus('live', 'Published · v' + (data.processes.version || 1));

    document.getElementById('publishBtn').addEventListener('click', function () {
      RichText.flush();
      Publishing.openPublish();
    });
    document.getElementById('connectBtn').addEventListener('click', function () {
      Publishing.openConnect();
    });

    // A data-route anywhere on the page navigates; a data-act is for the
    // section that drew it.
    document.addEventListener('click', function (event) {
      var link = event.target.closest('[data-route]');
      if (link) { event.preventDefault(); navigate(link.getAttribute('data-route')); return; }
      // The writing check links to Process Hub's rules; open them there.
      var anchor = event.target.closest('a[href^="#/"]');
      var href = anchor && anchor.getAttribute('href');
      if (href && !/^#\/(faqs?|variables?)(\/|$)/.test(href)) {
        event.preventDefault();
        window.open('index.html' + href, '_blank', 'noopener');
      }
    });

    document.addEventListener('keydown', function (event) {
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || event.target.isContentEditable;
      if (event.key === '/' && !typing) {
        var search = document.getElementById('slSearch');
        if (search) { event.preventDefault(); search.focus(); search.select(); }
      }
    });

    window.addEventListener('hashchange', route);
    window.addEventListener('beforeunload', function (event) {
      RichText.flush();
      if (Edit.unsaved()) {
        Edit.save();
        event.preventDefault();
        event.returnValue = '';
      }
    });
    route();
  }

  function fail(err) {
    Publishing.setStatus('error', 'Could not load');
    workPane.innerHTML = '<div class="work-empty"><h1>Could not load the content</h1>' +
      '<p>' + e(err.message) + '</p>' +
      '<p>The content is read from GitHub each time the studio opens. Check the connection ' +
      'and reload.</p></div>';
    console.error(err);
  }

  global.Studio = {
    pref: pref,
    savePref: savePref,
    departments: departments,
    departmentOptions: departmentOptions,
    toast: toast,
    navigate: navigate,
    refreshList: refreshList,
    today: today,
    workPane: function () { return workPane; }
  };

  Publishing.init({ onReload: function () { section = ''; route(); } });
  Publishing.boot({ start: start, fail: fail });
}(window));
