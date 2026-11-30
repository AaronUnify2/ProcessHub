/* ===========================================================================
   app.js — bootstrap, routing and the header controls.

   Opens the content through publishing.js (the published files reconciled
   against any saved draft — shared with the Content Studio), then wires the
   sidebar to the detail pane through the URL hash so that back, forward and a
   copied link all work.
   =========================================================================== */

(function (global) {
  'use strict';

  var prefs = Storage.loadPrefs();

  function e(text) { return Data.escapeHtml(text); }

  // ---- routing -------------------------------------------------------------

  // Each route names the sidebar section it belongs to and what to highlight.
  // A route with no section leaves the sidebar on
  // whichever section was showing.
  var ROUTES = [
    [/^#\/process\/(.+)$/, 'processes', function (id) { Detail.process(id); return id; }],
    [/^#\/faq\/(.+)$/, 'faq', function (id) { Detail.faq(id); return id; }],
    [/^#\/faqs$/, 'faq', function () { Detail.faqDashboard(); }],
    [/^#\/tab\/(.+)$/, 'faq', function (id) { Detail.tab(id); return 'tab:' + id; }],
    [/^#\/factsheet\/(.+)$/, 'factsheets', function (id) { Detail.factSheet(id); return id; }],
    [/^#\/factsheets$/, 'factsheets', function () { Detail.factSheetList(); }],
    [/^#\/variable\/(.+)$/, 'variables', function (id) { Detail.variable(id); return id; }],
    [/^#\/variables$/, 'variables', function () { Detail.variableList(); }],
    [/^#\/source\/(.+)$/, 'variables', function (key) { Detail.source(key); return 'source:' + key; }],
    [/^#\/issue\/([^/]+)\/(.+)$/, 'issues', function (pid, iid) {
      Detail.issue(pid, iid); return 'issue:' + pid + ':' + iid;
    }],
    // #/issues?show=high|medium|low|gaps|resolved — the register showing one tile's issues
    [/^#\/issues(?:\?show=(\w+))?$/, 'issues', function (show) { Detail.issues(show); }],
    // Probe: #/probe, #/probe?q=<question>, #/probe?gap=<content gap id>
    [/^#\/probe(?:\?(q|gap)=(.*))?$/, 'probe', function (mode, value) {
      ProbePage.render(mode, value);
      return mode ? mode + ':' + value : 'probe';
    }],
    [/^#\/rule\/(.+)$/, 'rules', function (id) { Detail.rule(id); return 'rule:' + id.split('/')[0]; }],
    [/^#\/rules$/, 'rules', function () { Detail.rules(); }],
    // Coverage is now part of Departments; old links still land in the right place.
    [/^#\/coverage\/(.+)$/, 'departments', function (id) { Detail.department(id); return 'dept:' + id; }],
    [/^#\/coverage$/, 'departments', function () { Detail.departments(); }],
    [/^#\/department\/(.+)$/, 'departments', function (id) { Detail.department(id); return 'dept:' + id; }],
    [/^#\/departments$/, 'departments', function () { Detail.departments(); }]
  ];

  function route() {
    var hash = location.hash || '#/';
    for (var i = 0; i < ROUTES.length; i++) {
      var match = hash.match(ROUTES[i][0]);
      if (match) {
        var active = ROUTES[i][2](decodeURIComponent(match[1] || ''),
          decodeURIComponent(match[2] || ''));
        Sidebar.render({ section: ROUTES[i][1], active: active || null });
        closeDrawer();
        return;
      }
    }
    Detail.home();
    Sidebar.render({ section: 'processes', active: null });
    closeDrawer();
  }

  function navigate(target) {
    if (location.hash === target) { route(); return; }
    location.hash = target;
  }

  function closeDrawer() {
    document.body.classList.remove('drawer-open');
  }

  // ---- status --------------------------------------------------------------

  function setStatus(kind, text) { Publishing.setStatus(kind, text); }

  // Fields whose value changes more than their own box: a department move
  // redraws the handoff markers, a status change redraws the badge and the
  // tree, a reparent moves the process, a publish tab moves an FAQ, a source shows its link.
  var STRUCTURAL = /:(departmentId|type|status|taxonomyId|ownerId|internal|publish\.tabId|parentId|name|severity|condition|stepperFrom|label|new|source\.title|source\.url|current\.url)$/;

  function showDirty(count, spec) {
    if (!count) return;
    setStatus('draft', 'Draft · ' + count + ' change' + (count === 1 ? '' : 's'));
    // Every part of a rule changes what it finds, so any rule edit redraws.
    // A fact sheet's title is also its preview's heading and its sidebar row.
    if (spec && (STRUCTURAL.test(spec) || spec.indexOf('rule:') === 0 ||
        spec.indexOf('taxonomy:') === 0 || /^factsheet:[^:]+:title$/.test(spec))) route();
    else if (spec) Sidebar.render();
  }

  function showSaved(count, err) {
    if (err) { setStatus('error', 'Save failed'); return; }
    setStatus('draft', 'Draft saved · ' + count + ' change' + (count === 1 ? '' : 's'));
  }

  // Loading, the conflict bar, merging, the GitHub connection and publishing
  // live in publishing.js, shared with the Content Studio (studio.html).

  // ---- export menu ---------------------------------------------------------

  function wireExportMenu() {
    var menu = document.getElementById('exportMenu');
    var button = document.getElementById('exportBtn');

    button.addEventListener('click', function (event) {
      event.stopPropagation();
      menu.hidden = !menu.hidden;
    });
    document.addEventListener('click', function (event) {
      if (!menu.hidden && !event.target.closest('#exportMenu')) menu.hidden = true;
    });

    menu.addEventListener('click', function (event) {
      // The buttons wrap a <strong> and a <span>, so the click usually lands
      // on a child rather than the button itself.
      var chosen = event.target.closest('[data-export]');
      if (!chosen) return;
      var action = chosen.dataset.export;
      menu.hidden = true;
      Edit.commitActive();

      if (action === 'publish') Publishing.openPublish();
      if (action === 'connect') Publishing.openConnect();
      if (action === 'github') {
        Exporter.exportForGitHub().then(function () {
          setStatus('live', 'Exported · v' + Data.state.processes.version);
        });
      }
      if (action === 'faq') Exporter.exportFaqOnly();
      if (action === 'faq-html') {
        Exporter.faqHtml().then(function (made) {
          if (!made.questions) alert('No questions are published in a tab yet, so there is nothing to export.');
        }, function () {
          alert('The FAQ page could not be fetched to make the copy. Check the internet connection and try again.');
        });
      }
      if (action === 'issues') Exporter.issuesHtml();
      if (action === 'coverage') Exporter.coverageHtml();
      if (action === 'verification') {
        Exporter.download('verification-all.html',
          Exporter.verificationHtml(''), 'text/html');
      }
      if (action === 'discard') {
        if (!confirm('Discard every local change and reload the published content?')) return;
        Storage.clearDraft().then(function () { location.reload(); });
      }
    });
  }

  // ---- start ---------------------------------------------------------------

  function start(data, from) {
    Data.load(data);
    Sidebar.init({ prefs: prefs, onNavigate: navigate });
    Detail.init({ onNavigate: navigate, prefs: prefs });
    ProbePage.init({ onNavigate: navigate, prefs: prefs });
    Edit.init({ onChange: showDirty, onSaved: showSaved });
    wireExportMenu();
    DraftGuard.start('Process Hub');

    if (from === 'draft') {
      setStatus('draft', 'Local draft');
    } else {
      setStatus('live', 'Published · v' + (data.processes.version || 1));
    }

    window.addEventListener('hashchange', route);
    // Only ask when something typed has genuinely not reached the draft yet.
    // Once saved, a draft survives closing the tab, so there is nothing to
    // warn about.
    window.addEventListener('beforeunload', function (event) {
      if (Edit.unsaved()) {
        Edit.commitActive();
        Edit.save();
        event.preventDefault();
        event.returnValue = '';
      }
    });
    route();
  }

  function fail(err) {
    setStatus('error', 'Could not load');
    document.getElementById('detail').innerHTML =
      '<article class="pane"><header class="pane-head"><h1>Could not load the content</h1>' +
      '<p class="lede">' + Data.escapeHtml(err.message) + '</p>' +
      '<p>The content is read from GitHub each time Process Hub opens. Check the ' +
      'connection and reload.</p>' +
      '</header></article>';
    console.error(err);
  }

  document.getElementById('drawerToggle').addEventListener('click', function () {
    document.body.classList.toggle('drawer-open');
  });
  document.getElementById('varPickerClose').addEventListener('click', function () {
    document.getElementById('varPicker').hidden = true;
  });

  Publishing.init({ onReload: route });
  Publishing.boot({ start: start, fail: fail });

  global.App = { route: route, navigate: navigate, publish: Publishing.openPublish };
}(window));
