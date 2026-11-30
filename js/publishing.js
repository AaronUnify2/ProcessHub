/* ===========================================================================
   publishing.js — opening the content, and sending it back to GitHub.

   Shared by every page that edits the content (index.html and studio.html),
   so there is one way to load, merge and publish, whichever page you are on:

     boot()         read the draft and the published files, decide which to
                    show, and show the conflict bar when the published files
                    have moved on since the draft started
     openPublish()  the Publish to GitHub dialog
     openConnect()  the GitHub connection dialog (token, test, sign out)
     setStatus()    the pill in the header

   Each page supplies its own start(data, from), which draws the page, and
   onReload(), which redraws it after a merge or after taking the published
   files. The dialogs themselves are plain markup in each page.
   =========================================================================== */

(function (global) {
  'use strict';

  var onReload = function () {};

  function e(text) { return Data.escapeHtml(text); }

  /** options.onReload: redraw the page after its content was replaced. */
  function init(options) {
    onReload = options.onReload || onReload;
  }

  // ---- status --------------------------------------------------------------

  function setStatus(kind, text) {
    var pill = document.getElementById('statusPill');
    if (!pill) return;
    pill.className = 'pill-status ' + kind;
    pill.textContent = text;
  }

  function currentData() {
    return {
      processes: Data.state.processes,
      library: Data.state.library,
      variables: Data.state.variables
    };
  }

  // ---- the conflict bar ----------------------------------------------------

  function showConflict(result) {
    var bar = document.getElementById('conflictBar');
    var draftDate = (result.draft.savedAt || '').slice(0, 10);
    bar.innerHTML =
      '<span>The published content has been updated since your draft of ' +
      e(draftDate) + ' (' + e(result.stale.join(', ')) + '). You are looking at your draft.</span>' +
      '<button class="btn primary" id="reviewMerge">Review and merge…</button>' +
      '<button class="btn" id="keepMine">Keep my draft</button>' +
      '<button class="btn" id="takePublished">Take published</button>';
    bar.hidden = false;

    document.getElementById('reviewMerge').addEventListener('click', function () {
      openMerge(result);
    });

    document.getElementById('keepMine').addEventListener('click', function () {
      if (!confirm('Keep your draft as it is? The next export will replace the ' +
          'newer published files with your version, so anything changed there ' +
          'since your draft will be lost. "Review and merge" keeps both.')) return;
      // Record that the newer files have been seen, so the next export
      // numbers itself above them and this bar does not come back.
      Storage.adoptVersions(currentData(), result.live);
      Storage.setBase(result.live);
      bar.hidden = true;
      Edit.touch();
      onReload();
    });

    document.getElementById('takePublished').addEventListener('click', function () {
      if (!confirm('Throw your draft away and load the published content?')) return;
      Storage.clearDraft().then(function () {
        bar.hidden = true;
        Storage.setBase(result.live);
        Data.load(Storage.clone(result.live));
        Edit.resetDirty();
        onReload();
        setStatus('live', 'Published · v' + (result.live.processes.version || 1));
      });
    });
  }

  // ---- merging -------------------------------------------------------------

  function openMerge(result) {
    var modal = document.getElementById('mergeModal');
    var body = document.getElementById('mergeBody');
    var plan = Merge.plan(currentData(), result.live, Storage.getBase());

    function row(entry, i, isConflict) {
      var key = entry.c.key + ':' + entry.id;
      var who = entry.take === 'live' ? 'Published' : 'Yours';
      var html = '<div class="merge-row' + (isConflict ? ' conflict' : '') + '">' +
        '<span class="merge-kind">' + e(entry.c.kind) + '</span>' +
        '<span class="merge-label">' + e(entry.label) + '</span>' +
        '<span class="merge-note">' + e(entry.note) +
        (entry.fields.length ? ' · ' + e(entry.fields.slice(0, 5).join(', ')) : '') + '</span>';
      if (isConflict) {
        html += '<span class="merge-choice">' +
          '<label><input type="radio" name="m' + i + '" value="mine" data-key="' + e(key) +
          '" checked> Mine</label>' +
          '<label><input type="radio" name="m' + i + '" value="live" data-key="' + e(key) +
          '"> Published</label></span>';
      } else {
        html += '<span class="merge-who ' + (entry.take === 'live' ? 'live' : 'mine') + '">' +
          who + '</span>';
      }
      return html + '</div>';
    }

    var html = '';
    if (!plan.hasBase) {
      html += '<p class="modal-sub">This draft was saved by an older version of Process ' +
        'Hub, which did not keep a copy of what it started from, so every difference ' +
        'is listed for you to choose. Yours is selected by default.</p>';
    }
    if (plan.conflicts.length) {
      html += '<h4>Choose ' + plan.conflicts.length + '</h4>' +
        plan.conflicts.map(function (entry, i) { return row(entry, i, true); }).join('');
    }
    if (plan.clean.length) {
      html += '<h4>Combine automatically · ' + plan.clean.length + '</h4>' +
        plan.clean.map(function (entry, i) { return row(entry, i, false); }).join('');
    }
    if (!plan.conflicts.length && !plan.clean.length) {
      html += '<p class="empty">Your draft and the published files hold the same ' +
        'content. Merging just brings the version numbers up to date.</p>';
    }
    body.innerHTML = html;
    modal.hidden = false;

    document.getElementById('mergeCancel').onclick = function () { modal.hidden = true; };
    document.getElementById('mergeApply').onclick = function () {
      var choices = {};
      Array.prototype.forEach.call(body.querySelectorAll('input[type="radio"]:checked'), function (input) {
        choices[input.dataset.key] = input.value;
      });
      var merged = Merge.apply(currentData(), result.live, plan, choices);
      Storage.setBase(result.live);
      Data.load(merged);
      modal.hidden = true;
      document.getElementById('conflictBar').hidden = true;
      Edit.touch();
      onReload();
    };
  }

  // ---- connecting to GitHub ------------------------------------------------

  /** afterConnect, if given, runs once a token has been checked and saved. */
  function openConnect(afterConnect) {
    var modal = document.getElementById('ghConnectModal');
    var input = document.getElementById('ghToken');
    var result = document.getElementById('ghResult');
    var saved = document.getElementById('ghSaved');

    function showSaved() {
      saved.hidden = !GitHub.hasToken();
    }

    input.value = '';
    result.textContent = '';
    result.className = 'gh-result';
    showSaved();
    modal.hidden = false;
    input.focus();

    function report(kind, text) {
      result.className = 'gh-result ' + kind;
      result.textContent = text;
    }

    document.getElementById('ghCheck').onclick = function () {
      var token = input.value.trim();
      if (!token) { input.focus(); return; }
      report('busy', 'Checking with GitHub…');
      GitHub.check(token).then(function (who) {
        if (!GitHub.setToken(token)) {
          report('bad', 'This browser will not store the token (private window, or ' +
            'storage blocked). Publishing needs it to be stored.');
          return;
        }
        input.value = '';
        showSaved();
        report('good', 'Connected as ' + (who.login || 'you') + ' — the token can read ' +
          GitHub.DATA_REPO + '. Writing is confirmed the first time you publish.');
        if (afterConnect) {
          setTimeout(function () { modal.hidden = true; afterConnect(); }, 900);
        }
      }).catch(function (err) {
        report('bad', err.message);
      });
    };

    document.getElementById('ghTest').onclick = function () {
      report('busy', 'Checking the saved token…');
      GitHub.check(GitHub.getToken()).then(function (who) {
        report('good', 'The saved token works — connected as ' + (who.login || 'you') + '.');
      }).catch(function (err) { report('bad', err.message); });
    };

    // Signing out also deletes the local draft: it is a full copy of the
    // internal content, and should not stay on a computer nobody is signed
    // in to.
    document.getElementById('ghForget').onclick = function () {
      var changes = changesSinceBase();
      Gate.signOut(!changes || changes.length > 0);
    };

    document.getElementById('ghClose').onclick = function () { modal.hidden = true; };
  }

  // ---- publishing ----------------------------------------------------------

  var FRIENDLY_NOTE = { 'you changed it': 'changed', 'you added it': 'added', 'you deleted it': 'deleted' };

  /**
   * What has changed since the draft's base, item by item, reusing the merge
   * comparison: the draft against its own base is exactly "what I changed".
   */
  function changesSinceBase() {
    var base = Storage.getBase();
    if (!base) return null;
    return Merge.plan(currentData(), base, base).clean;
  }

  function summarise(changes) {
    if (!changes) return 'Process Hub: update content';
    var counts = {};
    changes.forEach(function (c) { counts[c.c.kind] = (counts[c.c.kind] || 0) + 1; });
    var NOUNS = {
      Process: ['process', 'processes'], Department: ['department', 'departments'],
      Rule: ['rule', 'rules'], 'Fact sheet': ['fact sheet', 'fact sheets'],
      FAQ: ['FAQ question', 'FAQ questions'], 'Publish tab': ['publish tab', 'publish tabs'],
      Variable: ['variable', 'variables'], 'Content gap': ['content gap', 'content gaps']
    };
    var parts = Object.keys(counts).map(function (kind) {
      var n = counts[kind];
      var noun = NOUNS[kind] || [kind, kind + 's'];
      return n + ' ' + noun[n === 1 ? 0 : 1];
    });
    return 'Process Hub: ' + (parts.join(', ') || 'no content changes');
  }

  function commitBody(changes) {
    if (!changes || !changes.length) return '';
    var lines = changes.slice(0, 30).map(function (c) {
      return '- ' + c.c.kind + ': ' + c.label + ' (' + (FRIENDLY_NOTE[c.note] || c.note) + ')';
    });
    if (changes.length > 30) lines.push('- and ' + (changes.length - 30) + ' more');
    return '\n\n' + lines.join('\n');
  }

  function openPublish() {
    Edit.commitActive();

    if (!document.getElementById('conflictBar').hidden) {
      alert('The published files changed since your draft started. Use "Review and merge" ' +
        'in the bar at the top first, then publish.');
      return;
    }
    if (!GitHub.hasToken()) {
      openConnect(openPublish);
      return;
    }

    var modal = document.getElementById('publishModal');
    var list = document.getElementById('pubChanges');
    var message = document.getElementById('pubMessage');
    var status = document.getElementById('pubStatus');
    var go = document.getElementById('pubGo');
    var changes = changesSinceBase();

    document.getElementById('pubWhere').textContent = GitHub.DATA_REPO;
    document.getElementById('pubSite').textContent = GitHub.SITE_REPO;

    if (changes && !changes.length) {
      list.innerHTML = '<p class="empty">Nothing has changed since the last publish.</p>';
    } else if (changes) {
      list.innerHTML = changes.map(function (c) {
        return '<div class="pub-row"><span class="merge-kind">' + e(c.c.kind) + '</span>' +
          '<span class="pub-label">' + e(c.label) + '</span>' +
          '<span class="pub-note">' + e(FRIENDLY_NOTE[c.note] || c.note) + '</span></div>';
      }).join('');
    } else {
      list.innerHTML = '<p class="modal-sub">This draft does not know what it started from, ' +
        'so the changes cannot be listed. Everything is published as it stands.</p>';
    }

    message.value = summarise(changes);
    status.textContent = '';
    status.className = 'gh-result';
    go.disabled = !!(changes && !changes.length);
    go.textContent = 'Publish';
    modal.hidden = false;

    document.getElementById('pubCancel').onclick = function () { modal.hidden = true; };
    document.getElementById('pubConnection').onclick = function () {
      modal.hidden = true;
      openConnect();
    };

    function showPublished(done) {
      var links = [];
      if (done.data && done.data.url) {
        links.push('<a href="' + e(done.data.url) + '" target="_blank" rel="noopener">content commit</a>');
      }
      if (done.site && done.site.url) {
        links.push('<a href="' + e(done.site.url) + '" target="_blank" rel="noopener">public FAQ commit</a>');
      }
      status.className = 'gh-result good';
      status.innerHTML = 'Published.' +
        (done.site && done.site.url
          ? ' The public FAQ page picks up the change within a minute or two.'
          : ' The public FAQ was already up to date.') +
        (links.length ? ' See the ' + links.join(' and the ') + '.' : '');
      go.textContent = 'Done';
      go.disabled = false;
      go.onclick = function () { modal.hidden = true; };
    }

    go.onclick = function () {
      var built = Exporter.buildFiles();
      go.disabled = true;
      status.className = 'gh-result busy';

      GitHub.publish({
        files: built.files,
        message: (message.value.trim() || summarise(changes)) + commitBody(changes),
        baseVersions: Storage.versionsOf(currentData()),
        onProgress: function (text) { status.textContent = text; }
      }).then(function (done) {
        return Exporter.adopt(built).then(function () { return done; });
      }).then(function (done) {
        setStatus('live', 'Published · v' + Data.state.processes.version);
        showPublished(done);
      }).catch(function (err) {
        if (err.partial) {
          // The content went, the public FAQ did not. The app takes on the
          // new versions — they are on GitHub now — and offers to send the
          // FAQ on its own.
          Exporter.adopt(built);
          setStatus('live', 'Published · v' + Data.state.processes.version);
          status.className = 'gh-result bad';
          status.textContent = err.message;
          go.disabled = false;
          go.textContent = 'Send the FAQ';
          go.onclick = function () {
            go.disabled = true;
            status.className = 'gh-result busy';
            GitHub.publishSite(built.files, message.value.trim() || summarise(changes),
              function (text) { status.textContent = text; })
              .then(function (site) { showPublished({ data: { skipped: true }, site: site }); })
              .catch(function (again) {
                status.className = 'gh-result bad';
                status.textContent = again.message;
                go.disabled = false;
              });
          };
          return;
        }
        status.className = 'gh-result bad';
        status.textContent = err.message;
        go.disabled = false;
        go.textContent = 'Try again';
        if (err.status === 401) {
          status.textContent += ' ';
          var fix = document.createElement('button');
          fix.className = 'btn small';
          fix.textContent = 'Connect again';
          fix.onclick = function () { modal.hidden = true; openConnect(openPublish); };
          status.appendChild(fix);
        }
      });
    };
  }

  // ---- opening the content -------------------------------------------------

  /**
   * Nothing is shown until the private content has been read with a token.
   * No token, or one GitHub refuses, means the sign-in screen. If GitHub
   * cannot be reached at all, a draft already on this computer (whose owner
   * was signed in to make it) is shown so work can carry on offline.
   *
   * options.start(data, from)  draws the page; from is 'live' or 'draft'
   * options.fail(err)          shows that the content could not be loaded
   */
  function boot(options) {
    var savedDraft = null;
    setStatus('loading', 'Loading…');

    if (!GitHub.hasToken()) {
      Gate.show();
      return;
    }

    Storage.loadDraft()
      .then(function (draft) {
        savedDraft = draft;
        return Storage.fetchLive();
      })
      .catch(function (err) {
        if (err.signin) { Gate.show(err.message); throw null; }
        if (savedDraft && savedDraft.data) {
          Storage.setBase(savedDraft.base || null);
          options.start(savedDraft.data, 'draft');
          setStatus('error', 'Offline · local draft');
          throw null;
        }
        throw err;
      })
      .then(function (live) {
        var result = Storage.reconcile(live, savedDraft);
        if (result.state === 'conflict') {
          // Show the draft, not the published files: editing while the bar is
          // up must add to your work, never quietly replace it.
          Storage.setBase(result.draft.base || null);
          options.start(result.draft.data, 'draft');
          showConflict(result);
        } else if (result.state === 'draft') {
          // Same version numbers means the published files are exactly what
          // the draft started from, so they serve as its base when an older
          // draft did not keep one.
          Storage.setBase(result.draft.base || live);
          options.start(result.draft.data, 'draft');
        } else {
          Storage.setBase(live);
          options.start(Storage.clone(live), 'live');
        }
      })
      .catch(function (err) { if (err) options.fail(err); });
  }

  global.Publishing = {
    init: init,
    boot: boot,
    setStatus: setStatus,
    openPublish: openPublish,
    openConnect: openConnect,
    changesSinceBase: changesSinceBase
  };
}(window));
