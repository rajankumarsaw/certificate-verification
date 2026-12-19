/* Issue page: build a certificate card and a QR code that points at the verify page.
   Plain JavaScript, no dependencies except the vendored QR library. */
(function () {
  'use strict';

  var form = document.getElementById('issue-form');
  var output = document.getElementById('output');
  var errorBox = document.getElementById('form-error');
  var idInput = document.getElementById('cert-id');
  var dateInput = document.getElementById('issued');
  var nameInput = document.getElementById('name');
  var courseInput = document.getElementById('course');
  var qrCanvas = document.getElementById('qr');
  var registryStatus = document.getElementById('registry-status');
  var verifyLink = document.getElementById('verify-link');
  var openVerify = document.getElementById('open-verify');

  var nameOut = document.getElementById('cert-name');
  var courseOut = document.getElementById('cert-course');
  var idOut = document.getElementById('cert-id-out');
  var dateOut = document.getElementById('cert-date-out');

  var registry = null;

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function todayValue() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function randomInt(max) {
    if (window.crypto && window.crypto.getRandomValues) {
      var buffer = new Uint32Array(1);
      window.crypto.getRandomValues(buffer);
      return buffer[0] % max;
    }
    return Math.floor(Math.random() * max);
  }

  function makeId() {
    var year = new Date().getFullYear();
    var number = 1 + randomInt(999);
    return 'RC-' + year + '-' + String(number).padStart(3, '0');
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

  function verifyUrlFor(id) {
    var url = new URL('verify.html', window.location.href);
    url.search = '?id=' + encodeURIComponent(id);
    return url.href;
  }

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function clearError() {
    errorBox.textContent = '';
    errorBox.hidden = true;
  }

  function drawQr(text) {
    if (typeof window.qrcode !== 'function') {
      return false;
    }

    var code = window.qrcode(0, 'M');
    code.addData(text);
    code.make();

    var count = code.getModuleCount();
    var quiet = 4;
    var total = count + quiet * 2;
    var scale = Math.max(2, Math.floor(296 / total));
    var size = total * scale;
    var context = qrCanvas.getContext('2d');

    qrCanvas.width = size;
    qrCanvas.height = size;
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, size, size);
    context.fillStyle = '#0b1220';

    for (var row = 0; row < count; row += 1) {
      for (var col = 0; col < count; col += 1) {
        if (code.isDark(row, col)) {
          context.fillRect((col + quiet) * scale, (row + quiet) * scale, scale, scale);
        }
      }
    }

    return true;
  }

  function setRegistryStatus(id) {
    if (!registryStatus) {
      return;
    }
    if (!registry) {
      registryStatus.textContent = 'Could not read the demo registry, so this card is preview only.';
      registryStatus.hidden = false;
      return;
    }
    var found = false;
    var key = id.toLowerCase();
    for (var i = 0; i < registry.length; i += 1) {
      if (String(registry[i].id || '').toLowerCase() === key) {
        found = true;
        break;
      }
    }
    if (found) {
      registryStatus.textContent = 'This ID is in the demo registry, so scanning the QR code will show a valid certificate.';
    } else {
      registryStatus.textContent = 'This ID is not in the demo registry yet, so the verify page will say "not found". Add the record to certificates.json to make it verify (see the README).';
    }
    registryStatus.hidden = false;
  }

  function loadRegistry() {
    fetch('certificates.json', { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) {
          throw new Error('HTTP ' + response.status);
        }
        return response.json();
      })
      .then(function (data) {
        registry = Array.isArray(data) ? data : (data && data.certificates) || [];
      })
      .catch(function () {
        registry = null;
      });
  }

  function build(event) {
    event.preventDefault();
    clearError();

    var name = nameInput.value.trim().replace(/\s+/g, ' ');
    var course = courseInput.value.trim().replace(/\s+/g, ' ');
    var id = idInput.value.trim();
    var issued = dateInput.value;

    if (!name) {
      showError('Please enter the name that should appear on the certificate.');
      nameInput.focus();
      return;
    }
    if (!course) {
      showError('Please enter a course or programme name.');
      courseInput.focus();
      return;
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/.test(id)) {
      showError('Certificate ID must be 2 to 40 characters: letters, numbers, dots, underscores or dashes.');
      idInput.focus();
      return;
    }
    if (!issued) {
      showError('Please pick an issue date.');
      dateInput.focus();
      return;
    }

    var url = verifyUrlFor(id);

    nameOut.textContent = name;
    courseOut.textContent = course;
    idOut.textContent = id;
    dateOut.textContent = formatDate(issued);

    if (!drawQr(url)) {
      showError('The QR library did not load. Check that vendor/qrcode.js is present.');
      return;
    }

    verifyLink.textContent = url;
    verifyLink.href = url;
    openVerify.href = url;

    output.hidden = false;
    setRegistryStatus(id);

    if (output.scrollIntoView) {
      output.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function printCertificate() {
    window.print();
  }

  function copyLink() {
    var url = verifyLink.href;
    var button = document.getElementById('copy');
    var done = function () {
      var old = button.textContent;
      button.textContent = 'Link copied';
      window.setTimeout(function () {
        button.textContent = old;
      }, 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done, function () {
        window.prompt('Copy this link:', url);
      });
    } else {
      window.prompt('Copy this link:', url);
    }
  }

  document.getElementById('new-id').addEventListener('click', function () {
    idInput.value = makeId();
    idInput.focus();
  });
  document.getElementById('print').addEventListener('click', printCertificate);
  document.getElementById('copy').addEventListener('click', copyLink);
  form.addEventListener('submit', build);

  dateInput.value = todayValue();
  idInput.value = makeId();
  loadRegistry();
})();
