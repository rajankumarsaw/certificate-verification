/* Verify page: read the ?id= parameter, look it up in certificates.json and show the result. */
(function () {
  'use strict';

  var form = document.getElementById('search-form');
  var input = document.getElementById('search-input');
  var resultBox = document.getElementById('result');
  var samplesBox = document.getElementById('samples');
  var sampleList = document.getElementById('sample-list');

  var registry = null;
  var loadError = null;

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDate(value) {
    var parts = String(value || '').split('-');
    if (parts.length !== 3) {
      return value || '';
    }
    var d = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
    if (isNaN(d.getTime())) {
      return value;
    }
    return d.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC'
    });
  }

  function idFromUrl() {
    var params = new URLSearchParams(window.location.search);
    return (params.get('id') || '').trim();
  }

  function putIdInUrl(id) {
    var url = new URL(window.location.href);
    if (id) {
      url.searchParams.set('id', id);
    } else {
      url.searchParams.delete('id');
    }
    window.history.replaceState({}, '', url.toString());
  }

  function findRecord(id) {
    var key = id.toLowerCase();
    for (var i = 0; i < registry.length; i += 1) {
      if (String(registry[i].id || '').trim().toLowerCase() === key) {
        return registry[i];
      }
    }
    return null;
  }

  function renderIdle() {
    resultBox.innerHTML =
      '<div class="result result-idle">' +
        '<div class="result-head">' +
          '<span class="result-icon" aria-hidden="true">?</span>' +
          '<div>' +
            '<h2>Waiting for an ID</h2>' +
            '<p>Enter a certificate ID above, or open a verification link from a QR code.</p>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderValid(record) {
    resultBox.innerHTML =
      '<div class="result result-valid">' +
        '<div class="result-head">' +
          '<span class="result-icon" aria-hidden="true">&#10003;</span>' +
          '<div>' +
            '<h2>Valid certificate</h2>' +
            '<p>This ID is recorded in the demo registry.</p>' +
          '</div>' +
        '</div>' +
        '<dl class="details">' +
          '<div><dt>Name</dt><dd>' + escapeHtml(record.name) + '</dd></div>' +
          '<div><dt>Course</dt><dd>' + escapeHtml(record.course) + '</dd></div>' +
          '<div><dt>Issued on</dt><dd>' + escapeHtml(formatDate(record.issued)) + '</dd></div>' +
          '<div><dt>Certificate ID</dt><dd class="mono">' + escapeHtml(record.id) + '</dd></div>' +
          '<div><dt>Record</dt><dd>Demo data. Not a real certificate and not proof of a qualification.</dd></div>' +
        '</dl>' +
      '</div>';
  }

  function renderInvalid(id) {
    resultBox.innerHTML =
      '<div class="result result-invalid">' +
        '<div class="result-head">' +
          '<span class="result-icon" aria-hidden="true">&#10005;</span>' +
          '<div>' +
            '<h2>Certificate not found</h2>' +
            '<p>No record in the demo registry matches this ID.</p>' +
          '</div>' +
        '</div>' +
        '<dl class="details">' +
          '<div><dt>Searched for</dt><dd class="mono">' + escapeHtml(id) + '</dd></div>' +
          '<div><dt>What to check</dt><dd>Look for a typo or a missing dash. Only IDs listed in certificates.json verify here.</dd></div>' +
        '</dl>' +
      '</div>';
  }

  function renderLoadError() {
    resultBox.innerHTML =
      '<div class="result result-invalid">' +
        '<div class="result-head">' +
          '<span class="result-icon" aria-hidden="true">!</span>' +
          '<div>' +
            '<h2>Could not load the registry</h2>' +
            '<p>certificates.json did not load, so nothing can be checked.</p>' +
          '</div>' +
        '</div>' +
        '<dl class="details">' +
          '<div><dt>Why</dt><dd>' + escapeHtml(loadError) + '</dd></div>' +
          '<div><dt>Fix</dt><dd>Serve the folder over HTTP (for example <code>python -m http.server</code>) instead of opening the file directly. Browsers block local JSON reads from <code>file://</code> pages.</dd></div>' +
        '</dl>' +
      '</div>';
  }

  function check(id) {
    if (loadError) {
      renderLoadError();
      return;
    }
    if (!id) {
      renderIdle();
      return;
    }
    var record = findRecord(id);
    if (record) {
      renderValid(record);
    } else {
      renderInvalid(id);
    }
  }

  function renderSamples() {
    if (!registry || !registry.length || !sampleList) {
      return;
    }
    var shown = registry.slice(0, 4);
    sampleList.innerHTML = shown.map(function (record) {
      return '<li><button type="button" data-id="' + escapeHtml(record.id) + '">' + escapeHtml(record.id) + '</button></li>';
    }).join('');
    samplesBox.hidden = false;
    sampleList.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-id]');
      if (!button) {
        return;
      }
      var id = button.getAttribute('data-id');
      input.value = id;
      putIdInUrl(id);
      check(id);
    });
  }

  function onSubmit(event) {
    event.preventDefault();
    var id = input.value.trim();
    putIdInUrl(id);
    check(id);
  }

  form.addEventListener('submit', onSubmit);

  fetch('certificates.json', { cache: 'no-store' })
    .then(function (response) {
      if (!response.ok) {
        throw new Error('HTTP ' + response.status + ' while loading certificates.json');
      }
      return response.json();
    })
    .then(function (data) {
      registry = Array.isArray(data) ? data : (data && data.certificates) || [];
      renderSamples();
      var id = idFromUrl();
      input.value = id;
      check(id);
    })
    .catch(function (error) {
      loadError = error && error.message ? error.message : 'Unknown error';
      renderLoadError();
    });
})();
