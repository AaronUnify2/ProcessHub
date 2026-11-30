/* ===========================================================================
   studio-faq.js — the Content Studio's FAQ section.

   The list is the public FAQ page as a list: each tab, its section headings
   and its questions, then the questions not published in any tab.

   A question opens with the answer editor taking the room — the writing is
   the work — and only what is needed to finish it above: the question, its
   status with an Approve button, and its department. Where it sits on the
   page, its other phrasings and its history are in the panel beside it (under
   it on a phone).

   ＋Var in the editor opens the studio's picker (studio-picker.js), which can
   make a variable from the selected words without leaving the answer.
   =========================================================================== */

(function (global) {
  'use strict';

  var STATUSES = ['draft', 'review', 'approved', 'published'];
  var STATUS_LABEL = { draft: 'Draft', review: 'In review', approved: 'Approved', published: 'Published' };
  var FILTERS = [['all', 'All'], ['approval', 'Not approved'], ['unpublished', 'Not on the page']];
  var PUBLIC_FAQ = 'FAQ.html';

  var filter = 'all';
  var query = '';
  var activeId = null;
  var listRoot = null;
  var editor = null;

  function e(text) { return Data.escapeHtml(text); }
  function norm(text) { return String(text == null ? '' : text).replace(/\s+/g, ' ').trim().toLowerCase(); }
  function lib() { return Data.state.library; }

  /** Questions are stored as HTML: keep < > & safe, leave quotes alone. */
  function escapeText(text) {
    return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function tabs() { return lib().publishTabs; }
  function tabLabel(t) { return t ? Data.plainText(t.label) : 'Not published'; }

  // ---- the list ------------------------------------------------------------

  function passesFilter(f) {
    if (filter === 'approval') return f.status !== 'published';
    if (filter === 'unpublished') return !(f.publish && f.publish.tabId);
    return true;
  }

  var textCache = {};
  function searchText(f) {
    var key = f.id + '|' + (f.a || '').length + '|' + f.q;
    if (!textCache[key]) {
      textCache[key] = norm(Data.plainText(f.q) + ' ' + (f.alsoAsked || []).join(' ') + ' ' + Data.plainText(f.a));
    }
    return textCache[key];
  }

  function passesQuery(f) {
    if (!query) return true;
    var hay = searchText(f);
    return query.split(' ').every(function (w) { return hay.indexOf(w) !== -1; });
  }

  function mountList(root) {
    listRoot = root;
    root.innerHTML =
      '<div class="sl-head">' +
      '<div class="sl-search"><input type="search" id="slSearch" autocomplete="off" spellcheck="false" ' +
      'placeholder="Search questions and answers…" aria-label="Search the FAQ" value="' + e(query) + '"><kbd>/</kbd></div>' +
      '<div class="sl-filters" role="group" aria-label="Show">' +
      FILTERS.map(function (f) {
        return '<button class="chip' + (f[0] === filter ? ' on' : '') + '" data-filter="' + f[0] +
          '" aria-pressed="' + (f[0] === filter) + '">' + e(f[1]) + '</button>';
      }).join('') + '</div>' +
      '<div class="sl-actions"><a class="btn primary small" href="#/faqs/new">+ New question</a>' +
      '<span class="sl-count" id="slCount"></span></div>' +
      '</div><div class="sl-body" id="slBody"></div>';

    var search = root.querySelector('#slSearch');
    search.addEventListener('input', function () { query = norm(search.value); renderList(); });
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
      var closed = Studio.pref('faqClosed', {});
      closed[head.dataset.group] = !closed[head.dataset.group];
      Studio.savePref('faqClosed', closed);
      renderList();
    });
    renderList();
  }

  function row(f) {
    var st = f.status || 'draft';
    return '<a class="sl-row' + (f.id === activeId ? ' active' : '') + '" href="#/faq/' + encodeURIComponent(f.id) + '">' +
      '<span class="dot fq-' + e(st) + '" title="' + e(STATUS_LABEL[st] || st) + '"></span>' +
      '<span class="sl-text"><span class="sl-q">' + e(Data.plainText(f.q)) +
      (f.internal === true ? ' <span class="lock" title="Internal">🔒</span>' : '') + '</span></span>' +
      (f.ownerId ? '' : '<span class="sl-tags"><span class="tag">no department</span></span>') +
      '</a>';
  }

  function renderList() {
    if (!listRoot || !document.getElementById('slBody')) return;
    var body = document.getElementById('slBody');
    var scroll = listRoot.scrollTop;
    var closed = Studio.pref('faqClosed', {});
    var narrowing = !!query || filter !== 'all';
    var shown = 0;

    var groups = tabs().map(function (t) { return { key: t.id, label: tabLabel(t), tabId: t.id }; })
      .concat([{ key: '_unpublished', label: 'Not published', tabId: '' }]);

    var html = groups.map(function (g) {
      var rows = FaqOrder.rows(g.tabId);
      var matches = rows.filter(function (r) { return r.type === 'faq' && passesFilter(r.faq) && passesQuery(r.faq); });
      if (narrowing && !matches.length) return '';
      var total = rows.filter(function (r) { return r.type === 'faq'; }).length;
      shown += matches.length;
      var open = narrowing || !closed[g.key];
      var inner = '';
      if (open) {
        inner = narrowing
          ? matches.map(function (r) { return row(r.faq); }).join('')
          : rows.map(function (r) {
              return r.type === 'group'
                ? '<div class="sl-section' + (r.pending ? ' pending' : '') + '">' + e(r.title) + '</div>'
                : row(r.faq);
            }).join('');
      }
      return '<section class="sl-group' + (g.tabId ? '' : ' quiet') + '">' +
        '<button class="sl-group-head" data-group="' + e(g.key) + '" aria-expanded="' + open + '">' +
        '<span class="caret">' + (open ? '▾' : '▸') + '</span><span class="sl-group-name">' + e(g.label) +
        '</span><span class="count">' + (narrowing ? matches.length + ' / ' : '') + total + '</span></button>' +
        inner + '</section>';
    }).join('');

    body.innerHTML = html || '<p class="sl-empty">Nothing matches. Try fewer words, or show All.</p>';
    document.getElementById('slCount').textContent = narrowing
      ? shown + ' of ' + lib().faqs.length : lib().faqs.length + ' questions';
    listRoot.scrollTop = scroll;
  }

  // ---- pages ---------------------------------------------------------------

  function backLink() { return '<a class="back-link" href="#/faqs">‹ All questions</a>'; }

  function empty() {
    activeId = null;
    editor = null;
    var waiting = lib().faqs.filter(function (f) { return f.status !== 'published'; }).length;
    Studio.workPane().innerHTML = '<div class="work-empty">' +
      '<h1>FAQ</h1>' +
      '<p>Pick a question on the left to write or change its answer, or start a new one.</p>' +
      '<p><a class="btn primary" href="#/faqs/new">+ New question</a></p>' +
      '<p class="hint">In the answer, select a fee, phone number or link and press <strong>＋Var</strong> ' +
      'to use a variable for it — or make one there and then.</p>' +
      (waiting ? '<p class="hint">' + waiting + ' question' + (waiting === 1 ? ' is' : 's are') +
        ' not approved yet. <strong>Not approved</strong> above the list shows them.</p>' : '') +
      '</div>';
  }

  /** The department most of a tab's questions belong to, as a default. */
  function usualOwner(tabId) {
    var count = {};
    FaqOrder.questionsIn(tabId).forEach(function (f) {
      if (f.ownerId) count[f.ownerId] = (count[f.ownerId] || 0) + 1;
    });
    var best = '';
    Object.keys(count).forEach(function (id) { if (!best || count[id] > count[best]) best = id; });
    return best;
  }

  function tabOptions(selected) {
    return tabs().map(function (t) {
      return '<option value="' + e(t.id) + '"' + (t.id === selected ? ' selected' : '') + '>' + e(tabLabel(t)) + '</option>';
    }).join('') + '<option value=""' + (!selected ? ' selected' : '') + '>Not published (no tab yet)</option>';
  }

  function openNew() {
    activeId = null;
    editor = null;
    var lastTab = Studio.pref('lastTabId', '');
    if (lastTab && !FaqOrder.tab(lastTab)) lastTab = '';

    Studio.workPane().innerHTML = '<article class="card">' +
      '<div class="card-top">' + backLink() + '</div>' +
      '<h1 class="card-title">New question</h1>' +
      '<p class="card-sub">Write it the way a customer would ask it. The answer comes next.</p>' +
      '<div class="vf">' +
      '<label class="fld"><span class="fld-label">Question <em>required</em></span>' +
      '<input type="text" id="nqText" autocomplete="off" placeholder="e.g. Can I keep chickens in town?"></label>' +
      '<div class="vf-row">' +
      '<label class="fld"><span class="fld-label">Tab on the FAQ page</span><select id="nqTab">' + tabOptions(lastTab) + '</select></label>' +
      '<label class="fld"><span class="fld-label">Department <em>required</em></span><select id="nqOwner">' +
      Studio.departmentOptions(usualOwner(lastTab) || Studio.pref('lastOwnerId', '')) + '</select></label>' +
      '</div>' +
      '<p class="fld-hint">It goes at the end of the tab. Its section and place can be set beside the editor.</p>' +
      '</div>' +
      '<div class="card-foot"><span class="spacer"></span><a class="btn" href="#/faqs">Cancel</a>' +
      '<button class="btn primary" id="nqGo">Create and write the answer</button></div></article>';

    var text = document.getElementById('nqText');
    var tab = document.getElementById('nqTab');
    var owner = document.getElementById('nqOwner');
    tab.addEventListener('change', function () {
      var usual = usualOwner(tab.value);
      if (usual) owner.value = usual;
    });

    function submit() {
      var q = text.value.replace(/\s+/g, ' ').trim();
      var bad = [];
      if (!q) bad.push([text, 'Type the question.']);
      if (!owner.value) bad.push([owner, 'Choose the department that owns the answer.']);
      Array.prototype.forEach.call(document.querySelectorAll('.fld-error'), function (n) { n.remove(); });
      Array.prototype.forEach.call(document.querySelectorAll('.fld.bad'), function (n) { n.classList.remove('bad'); });
      if (bad.length) {
        bad.forEach(function (b) {
          b[0].closest('.fld').classList.add('bad');
          b[0].closest('.fld').insertAdjacentHTML('beforeend', '<span class="fld-error">' + e(b[1]) + '</span>');
        });
        bad[0][0].focus();
        return;
      }
      var id = FaqOrder.addQuestion(tab.value, escapeText(q));
      Edit.set('faq:' + id + ':ownerId', owner.value);
      Studio.savePref('lastTabId', tab.value);
      Studio.savePref('lastOwnerId', owner.value);
      Studio.navigate('#/faq/' + encodeURIComponent(id));
      setTimeout(function () {
        var area = document.querySelector('#feHost .rt-area');
        if (area) area.focus();
      }, 50);
    }
    document.getElementById('nqGo').addEventListener('click', submit);
    text.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') { event.preventDefault(); submit(); }
    });
    text.focus();
  }

  /** Where a question sits: tab › section, as words. */
  function crumbs(f) {
    var tabId = f.publish && f.publish.tabId;
    var t = tabId ? FaqOrder.tab(tabId) : null;
    var heading = tabId && f.publish.groupTitle;
    return '<span class="crumbs">' + (t ? e(tabLabel(t)) + (heading ? ' › ' + e(heading) : '') : 'Not published') + '</span>';
  }

  function statusBar(f) {
    var st = f.status || 'draft';
    return '<span class="status-chip fq-' + e(st) + '">' + e(STATUS_LABEL[st] || st) + '</span>' +
      (st !== 'published'
        ? '<button class="btn small primary" id="feApprove" title="Mark it approved for the public page. ' +
          'It goes live with the next Publish.">✓ Approve</button>'
        : '');
  }

  function sideHtml(f) {
    var tabId = (f.publish && f.publish.tabId) || '';
    var rows = FaqOrder.rows(tabId);
    var questions = rows.filter(function (r) { return r.type === 'faq'; });
    var position = questions.findIndex(function (r) { return r.faq.id === f.id; }) + 1;
    var at = FaqOrder.indexOf(f.id);
    var section = FaqOrder.sectionOf(f.id);
    var headings = [];
    rows.forEach(function (r, i) { if (r.type === 'group') headings.push({ index: i, title: r.title }); });
    var usage = Data.state.index.usage[f.id] || { processes: [] };
    var history = String(f.lastReviewed || '').split(' · ').filter(Boolean);
    var steps = usage.processes.filter(function (pid) { return Data.state.index.processes[pid]; });
    var sheets = lib().factSheets.filter(function (s) { return (s.faqRefs || []).indexOf(f.id) !== -1; });

    return '<section class="side-block"><h2>On the FAQ page</h2>' +
      '<label class="fld"><span class="fld-label">Tab</span><select id="feTab">' + tabOptions(tabId) + '</select></label>' +
      (tabId && headings.length
        ? '<label class="fld"><span class="fld-label">Section</span><select id="feSection">' +
          '<option value="-1"' + (section === -1 ? ' selected' : '') + '>No section (top of the tab)</option>' +
          headings.map(function (h) {
            return '<option value="' + h.index + '"' + (h.index === section ? ' selected' : '') + '>' + e(h.title) + '</option>';
          }).join('') + '</select></label>'
        : '') +
      (tabId
        ? '<div class="fe-position"><span>' + position + ' of ' + questions.length + ' in the tab</span>' +
          '<button class="btn tiny" id="feUp" title="Move up"' + (position <= 1 ? ' disabled' : '') + '>↑</button>' +
          '<button class="btn tiny" id="feDown" title="Move down"' + (position >= questions.length ? ' disabled' : '') + '>↓</button></div>' +
          '<a class="side-link" href="' + e(PUBLIC_FAQ + '#' + tabId) + '" target="_blank" rel="noopener" ' +
          'title="Shows what is published now, not your draft">View the public tab ↗</a>'
        : '<p class="hint">Not on the public page until it is given a tab.</p>') +
      '</section>' +

      '<section class="side-block"><h2>Status</h2>' +
      '<select id="feStatus" aria-label="Status">' + STATUSES.map(function (s) {
        return '<option value="' + s + '"' + (s === (f.status || 'draft') ? ' selected' : '') + '>' + e(STATUS_LABEL[s]) + '</option>';
      }).join('') + '</select>' +
      '<label class="check"><input type="checkbox" id="feInternal"' + (f.internal === true ? ' checked' : '') + '> ' +
      'Internal only — never published</label></section>' +

      '<section class="side-block"><h2>Also asked as</h2>' +
      '<textarea id="feAlso" rows="' + Math.max(3, (f.alsoAsked || []).length + 1) + '" ' +
      'placeholder="Other ways people ask it, one per line">' + e((f.alsoAsked || []).join('\n')) + '</textarea>' +
      '<p class="hint">Never shown on the page. They help Probe and Ask find this answer.</p>' +
      '<label class="check"><input type="checkbox" id="feCommon"' + (f.common === true ? ' checked' : '') + '> ' +
      'Everyday question</label></section>' +

      ((steps.length || sheets.length)
        ? '<section class="side-block"><h2>Used in</h2>' +
          steps.map(function (pid) {
            var p = Data.state.index.processes[pid];
            return '<a class="side-link" href="index.html#/process/' + encodeURIComponent(pid) + '" target="_blank" rel="noopener">' +
              e(p.name) + ' ↗</a>';
          }).join('') +
          sheets.map(function (s) {
            return '<a class="side-link" href="index.html#/factsheet/' + encodeURIComponent(s.id) + '" target="_blank" rel="noopener">' +
              e(s.title) + ' ↗</a>';
          }).join('') + '</section>'
        : '') +

      (history.length
        ? '<section class="side-block"><h2>Review history</h2><p class="hint">' + e(history[history.length - 1]) + '</p>' +
          (history.length > 1
            ? '<details><summary>Earlier (' + (history.length - 1) + ')</summary><ul class="history">' +
              history.slice(0, -1).reverse().map(function (h) { return '<li>' + e(h) + '</li>'; }).join('') +
              '</ul></details>'
            : '') + '</section>'
        : '') +

      '<section class="side-block side-actions">' +
      '<a class="side-link" href="index.html#/faq/' + encodeURIComponent(f.id) + '" target="_blank" rel="noopener">Open in Process Hub ↗</a>' +
      '<button class="btn small danger" id="feDelete">Delete question</button></section>';
  }

  function open(id) {
    var f = Data.state.index.faqs[id];
    if (!f) {
      Studio.workPane().innerHTML = '<div class="work-empty"><h1>Not found</h1><p>No question called ' + e(id) +
        '. It may have been deleted.</p>' + backLink() + '</div>';
      return;
    }
    activeId = id;
    var showPreview = Studio.pref('preview', false);

    Studio.workPane().innerHTML = '<article class="faq-ed">' +
      '<div class="card-top">' + backLink() + crumbs(f) + '</div>' +
      '<textarea class="fe-q" id="feQ" rows="1" aria-label="Question" spellcheck="true">' + e(Data.plainText(f.q)) + '</textarea>' +
      '<div class="fe-bar"><span id="feStatusBar">' + statusBar(f) + '</span>' +
      '<label class="inline-fld"><span>Department</span><select id="feOwner">' +
      Studio.departmentOptions(f.ownerId || '', 'No department yet') + '</select></label>' +
      '<span class="spacer"></span>' +
      '<label class="check"><input type="checkbox" id="fePreview"' + (showPreview ? ' checked' : '') + '> Preview</label></div>' +
      '<div class="fe-grid">' +
      '<div class="fe-main' + (showPreview ? ' show-preview' : '') + '" id="feHost"></div>' +
      '<aside class="fe-side" id="feSide">' + sideHtml(f) + '</aside>' +
      '</div></article>';

    editor = RichText.mount(document.getElementById('feHost'), {
      html: f.a,
      headerHtml: f.q,
      check: 'faq',
      onChange: function (html) { Edit.set('faq:' + id + ':a', html); },
      pickVariable: function (selected, insert) { StudioPicker.open(selected, insert, f.ownerId); }
    });

    wireEditor(f);
  }

  /** The question box grows with its text. A hidden box measures nothing, so it is left alone. */
  function growQuestion(box) {
    if (!box || !box.offsetParent) return;
    box.style.height = 'auto';
    box.style.height = box.scrollHeight + 'px';
  }

  // Sized again whenever the window changes, and once the page has shown
  // the editor (on a phone it is hidden until the route has finished).
  window.addEventListener('resize', function () { growQuestion(document.getElementById('feQ')); });

  /** Redraw the page after a move, keeping what the editor holds. */
  function reopen(id) {
    RichText.flush();
    open(id);
  }

  function wireEditor(f) {
    var id = f.id;
    var q = document.getElementById('feQ');
    growQuestion(q);
    setTimeout(function () { growQuestion(q); }, 0);
    q.addEventListener('input', function () { growQuestion(q); });
    q.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') { event.preventDefault(); q.blur(); }
    });
    q.addEventListener('change', function () {
      var text = q.value.replace(/\s+/g, ' ').trim();
      if (!text) { q.value = Data.plainText(f.q); return; }
      if (text === Data.plainText(f.q)) return;
      Edit.set('faq:' + id + ':q', escapeText(text));
      if (editor) editor.setHeader(f.q);
    });

    document.getElementById('feOwner').addEventListener('change', function (event) {
      Edit.set('faq:' + id + ':ownerId', event.target.value);
    });

    document.getElementById('fePreview').addEventListener('change', function (event) {
      Studio.savePref('preview', event.target.checked);
      document.getElementById('feHost').classList.toggle('show-preview', event.target.checked);
    });

    function setStatus(status) {
      Edit.set('faq:' + id + ':status', status);
      document.getElementById('feStatusBar').innerHTML = statusBar(f);
      document.getElementById('feStatus').value = f.status;
      wireApprove();
    }
    function wireApprove() {
      var approve = document.getElementById('feApprove');
      if (approve) approve.addEventListener('click', function () {
        setStatus('published');
        Studio.toast('Approved. It goes live with the next Publish.');
      });
    }
    wireApprove();

    var side = document.getElementById('feSide');
    side.addEventListener('change', function (event) {
      var t = event.target;
      if (t.id === 'feTab') {
        FaqOrder.moveToTab(id, t.value);
        if (t.value) Studio.savePref('lastTabId', t.value);
        reopen(id);
      }
      if (t.id === 'feSection') { FaqOrder.moveToSection(id, Number(t.value)); reopen(id); }
      if (t.id === 'feStatus') setStatus(t.value);
      if (t.id === 'feInternal') Edit.set('faq:' + id + ':internal', t.checked ? 'true' : 'false');
      if (t.id === 'feCommon') {
        // Left off the question altogether when not set, as Process Hub does.
        if (t.checked) Edit.set('faq:' + id + ':common', 'true');
        else if (f.common !== undefined) { delete f.common; Edit.touch(); }
      }
      if (t.id === 'feAlso') Edit.setAlsoAsked(id, t.value);
    });
    side.addEventListener('click', function (event) {
      var t = event.target;
      if (t.id === 'feUp' || t.id === 'feDown') {
        // One row at a time, as in Process Hub: past a section heading
        // moves it into the next section.
        var at = FaqOrder.indexOf(id);
        FaqOrder.nudge(at.tab, at.index, t.id === 'feUp' ? -1 : 1);
        reopen(id);
      }
      if (t.id === 'feDelete') remove(f);
    });
  }

  function remove(f) {
    var list = lib().faqs;
    var index = list.indexOf(f);
    var refs = Edit.faqRefs(f.id);
    var copy = Storage.clone(f);
    editor = null;
    RichText.flush();
    Edit.deleteFaq(f.id);
    Studio.navigate('#/faqs');
    Studio.toast('Deleted “' + Data.plainText(copy.q).slice(0, 60) + '”.', function () {
      Edit.restore('faq', copy, index, refs);
      Studio.navigate('#/faq/' + encodeURIComponent(copy.id));
    });
  }

  global.StudioFaq = {
    mountList: mountList,
    renderList: renderList,
    empty: empty,
    open: open,
    openNew: openNew
  };
}(window));
