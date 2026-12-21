/* Certificate Registry - shared page logic. Plain JavaScript, no build step. */
(function () {
  "use strict";

  var API = "/api";
  var TOKEN_KEY = "cert-registry-unlock";

  function getToken() {
    try {
      return window.localStorage.getItem(TOKEN_KEY) || "";
    } catch (error) {
      return "";
    }
  }

  function setToken(token) {
    try {
      window.localStorage.setItem(TOKEN_KEY, token);
    } catch (error) {
      /* private mode: the unlock lasts for this page only */
    }
  }

  function clearToken() {
    try {
      window.localStorage.removeItem(TOKEN_KEY);
    } catch (error) {
      /* nothing stored */
    }
  }

  function byId(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatDate(value) {
    var parts = String(value || "").split("-");
    if (parts.length !== 3) return value || "";
    var d = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
    if (isNaN(d.getTime())) return value;
    return d.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC"
    });
  }

  function request(path, options) {
    var opts = Object.assign({}, options || {});
    var headers = Object.assign({}, opts.headers || {});
    var token = getToken();
    if (token) headers.authorization = "Bearer " + token;
    opts.headers = headers;
    return fetch(API + path, opts).then(function (response) {
      return response.json().then(
        function (data) {
          if (!response.ok) {
            if (response.status === 401 && path !== "/login") {
              clearToken();
              showGate("Your unlock expired. Enter the password again.");
            }
            var error = new Error(
              (data && (data.message || data.error)) || "Request failed (" + response.status + ")"
            );
            error.status = response.status;
            error.data = data;
            throw error;
          }
          return data;
        },
        function () {
          throw new Error("Unexpected response (" + response.status + ")");
        }
      );
    });
  }

  /* -------------------------------------------------------------- unlock */

  function addLockButton() {
    var nav = document.querySelector(".nav");
    if (!nav || document.getElementById("lock-btn")) return;
    var button = document.createElement("button");
    button.type = "button";
    button.id = "lock-btn";
    button.className = "nav-lock";
    button.textContent = "Lock";
    button.title = "Lock the issuer pages on this device";
    button.addEventListener("click", function () {
      clearToken();
      window.location.reload();
    });
    nav.appendChild(button);
  }

  function showGate(message) {
    var main = byId("main");
    if (!main) return;
    var gate = byId("auth-gate");
    if (!gate) {
      gate = document.createElement("section");
      gate.id = "auth-gate";
      gate.className = "fade-in";
      gate.innerHTML =
        '<div class="page-head">' +
        "<h1>Issuer password</h1>" +
        '<p class="lede">Issuing and managing certificates needs the password. Verifying a certificate stays open to everyone.</p>' +
        "</div>" +
        '<form class="card form auth-card" id="auth-form" novalidate>' +
        '<div class="field">' +
        '<label for="auth-password">Password</label>' +
        '<input id="auth-password" name="password" type="password" autocomplete="current-password" required>' +
        "</div>" +
        '<p class="flash flash-error" id="auth-error" hidden></p>' +
        '<button class="btn btn-primary" type="submit" id="auth-submit">Unlock</button>' +
        '<p class="hint">Only you need this. <a href="verify.html">Verify a certificate</a> needs no password.</p>' +
        "</form>";
      main.insertBefore(gate, main.firstChild);
      Array.prototype.slice.call(main.children).forEach(function (child) {
        if (child !== gate) child.hidden = true;
      });
      byId("auth-form").addEventListener("submit", function (event) {
        event.preventDefault();
        var input = byId("auth-password");
        var button = byId("auth-submit");
        var box = byId("auth-error");
        box.hidden = true;
        button.disabled = true;
        button.textContent = "Checking\u2026";
        request("/login", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ password: input.value })
        })
          .then(function (data) {
            setToken(data.token);
            window.location.reload();
          })
          .catch(function (error) {
            button.disabled = false;
            button.textContent = "Unlock";
            box.textContent =
              error.status === 401
                ? "Wrong password. Try again."
                : error.message || "Could not check the password.";
            box.hidden = false;
            input.select();
          });
      });
    }
    if (message) {
      var errorBox = byId("auth-error");
      if (errorBox) {
        errorBox.textContent = message;
        errorBox.hidden = false;
      }
    }
    gate.hidden = false;
    var field = byId("auth-password");
    if (field) field.focus();
  }

  function verifyUrlFor(id) {
    var url = new URL("verify.html", window.location.href);
    url.search = "?id=" + encodeURIComponent(id);
    return url.href;
  }

  function renderQR(target, text) {
    if (!target) return;
    target.innerHTML = "";
    if (typeof window.qrcode !== "function") {
      target.textContent = "QR library did not load.";
      return;
    }
    var qr = window.qrcode(0, "M");
    qr.addData(text);
    qr.make();
    target.innerHTML = qr.createSvgTag({
      cellSize: 6,
      margin: 2,
      scalable: true,
      alt: "QR code that opens the verification page"
    });
  }

  function showError(box, message) {
    if (!box) return;
    box.textContent = message || "";
    box.hidden = !message;
  }

  function copyText(text, button) {
    var original = button.textContent;
    function done(ok) {
      button.textContent = ok ? "Link copied" : "Copy failed";
      window.setTimeout(function () {
        button.textContent = original;
      }, 1800);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        done(true);
      }, function () {
        done(false);
      });
      return;
    }
    var field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    var ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (error) {
      ok = false;
    }
    document.body.removeChild(field);
    done(ok);
  }

  /* ---------------------------------------------------------------- issue */

  function initIssue() {
    var form = byId("issue-form");
    var errorBox = byId("form-error");
    var nextId = byId("next-id");
    var totalLine = byId("total-count");
    var submit = byId("submit-btn");

    request("/certificates")
      .then(function (data) {
        if (nextId) nextId.textContent = data.nextId;
        if (totalLine) {
          totalLine.textContent =
            data.total + (data.total === 1 ? " certificate" : " certificates") + " in the registry.";
        }
      })
      .catch(function (error) {
        showError(errorBox, "Could not load the registry: " + error.message);
      });

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      showError(errorBox, "");
      submit.disabled = true;
      submit.textContent = "Creating…";
      request("/certificates", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: byId("name").value,
          course: byId("course").value,
          date: byId("date").value
        })
      })
        .then(function (record) {
          window.location.href = "certificate.html?id=" + encodeURIComponent(record.id);
        })
        .catch(function (error) {
          submit.disabled = false;
          submit.textContent = "Create certificate";
          showError(errorBox, error.message);
        });
    });
  }

  /* --------------------------------------------------------------- verify */

  function initVerify() {
    var form = byId("verify-form");
    var input = byId("cert-id");
    var panel = byId("verify-result");
    var params = new URLSearchParams(window.location.search);
    var initial = (params.get("id") || "").trim();

    if (initial) {
      input.value = initial;
      check(initial);
    } else {
      panel.innerHTML = '<p class="muted">Type a certificate ID above, or scan the QR code on a certificate.</p>';
    }

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var value = input.value.trim();
      if (!value) return;
      var url = new URL(window.location.href);
      url.search = "?id=" + encodeURIComponent(value);
      window.history.replaceState({}, "", url);
      check(value);
    });

    function check(value) {
      panel.innerHTML = '<p class="muted">Checking…</p>';
      request("/certificates/" + encodeURIComponent(value))
        .then(function (cert) {
          panel.innerHTML =
            '<section class="result result-ok fade-in" aria-live="polite">' +
            '<p class="result-title"><span class="badge badge-ok" aria-hidden="true">&#10003;</span> Valid certificate</p>' +
            '<dl class="result-grid">' +
            "<div><dt>Name</dt><dd>" + escapeHtml(cert.name) + "</dd></div>" +
            "<div><dt>Course or programme</dt><dd>" + escapeHtml(cert.course) + "</dd></div>" +
            '<div><dt>Certificate ID</dt><dd><code>' + escapeHtml(cert.id) + "</code></dd></div>" +
            "<div><dt>Date of issue</dt><dd>" + escapeHtml(formatDate(cert.date)) + "</dd></div>" +
            "</dl>" +
            '<p class="small muted">Found in the registry.</p>' +
            "</section>";
        })
        .catch(function (error) {
          if (error.status === 404) {
            panel.innerHTML =
              '<section class="result result-bad fade-in" aria-live="polite">' +
              '<p class="result-title"><span class="badge badge-bad" aria-hidden="true">&#10005;</span> Certificate not found</p>' +
              "<p>No certificate with ID <code>" + escapeHtml(value) + "</code> is in the registry. " +
              "Check the ID for a typo, or ask the issuer to confirm it.</p>" +
              "</section>";
            return;
          }
          panel.innerHTML =
            '<p class="flash flash-error">Could not reach the registry: ' + escapeHtml(error.message) + "</p>";
        });
    }
  }

  /* ------------------------------------------------------------- registry */

  function initRegistry() {
    var body = byId("registry-body");
    var empty = byId("registry-empty");
    var count = byId("registry-count");
    var search = byId("q");
    var exportButton = byId("export-btn");
    var rows = [];

    if (exportButton) {
      exportButton.addEventListener("click", function () {
        exportButton.disabled = true;
        var label = exportButton.textContent;
        exportButton.textContent = "Preparing\u2026";
        var token = getToken();
        fetch(API + "/export.csv", {
          headers: token ? { authorization: "Bearer " + token } : {}
        })
          .then(function (response) {
            if (!response.ok) throw new Error("Could not download the registry (" + response.status + ")");
            return response.blob();
          })
          .then(function (blob) {
            var url = URL.createObjectURL(blob);
            var link = document.createElement("a");
            link.href = url;
            link.download = "certificates.csv";
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(function () {
              URL.revokeObjectURL(url);
            }, 4000);
          })
          .catch(function (error) {
            window.alert(error.message);
          })
          .then(function () {
            exportButton.disabled = false;
            exportButton.textContent = label;
          });
      });
    }

    request("/certificates")
      .then(function (data) {
        rows = data.items.slice().reverse();
        render(rows);
      })
      .catch(function (error) {
        if (empty) {
          empty.hidden = false;
          empty.textContent = "Could not load the registry: " + error.message;
        }
      });

    if (body) {
      body.addEventListener("click", function (event) {
        var button = event.target.closest("[data-delete]");
        if (!button) return;
        var id = button.getAttribute("data-delete");
        if (!window.confirm("Delete certificate " + id + " from the registry? This cannot be undone.")) return;
        button.disabled = true;
        request("/certificates/" + encodeURIComponent(id), { method: "DELETE" })
          .then(function () {
            rows = rows.filter(function (row) { return row.id !== id; });
            render(rows);
          })
          .catch(function (error) {
            button.disabled = false;
            window.alert(error.message);
          });
      });
    }

    if (search) {
      search.addEventListener("input", function () {
        var q = search.value.trim().toLowerCase();
        var filtered = !q
          ? rows
          : rows.filter(function (row) {
              return (
                row.id.toLowerCase().indexOf(q) !== -1 ||
                String(row.name).toLowerCase().indexOf(q) !== -1 ||
                String(row.course).toLowerCase().indexOf(q) !== -1
              );
            });
        render(filtered);
      });
    }

    function render(list) {
      if (!body) return;
      if (count) {
        count.textContent = list.length === rows.length
          ? rows.length + (rows.length === 1 ? " certificate" : " certificates") + "."
          : "Showing " + list.length + " of " + rows.length + ".";
      }
      body.innerHTML = list
        .map(function (row) {
          return (
            "<tr>" +
            '<td data-label="ID"><a href="verify.html?id=' + encodeURIComponent(row.id) + '"><code>' +
            escapeHtml(row.id) + "</code></a></td>" +
            '<td data-label="Name">' + escapeHtml(row.name) + "</td>" +
            '<td data-label="Course">' + escapeHtml(row.course) + "</td>" +
            '<td data-label="Date of issue">' + escapeHtml(formatDate(row.date)) + "</td>" +
            '<td data-label="Created" class="muted">' + escapeHtml(String(row.createdAt || "").replace("T", " ").slice(0, 16)) + "</td>" +
            '<td class="row-actions"><button class="btn btn-ghost btn-sm" type="button" data-delete="' +
            escapeHtml(row.id) + '">Delete</button></td>' +
            "</tr>"
          );
        })
        .join("");
      if (empty) {
        if (list.length === 0) {
          empty.hidden = false;
          empty.textContent = rows.length
            ? "No certificate matches that search."
            : "No certificates yet. Create the first one on the Issue page.";
        } else {
          empty.hidden = true;
        }
      }
      var table = byId("registry-table");
      if (table) table.hidden = list.length === 0;
      var wrap = byId("registry-table-wrap");
      if (wrap) wrap.hidden = list.length === 0;
    }
  }

  /* ------------------------------------------------------------- settings */

  function initSettings() {
    var form = byId("settings-form");
    var prefix = byId("prefix");
    var nextNumber = byId("next_number");
    var preview = byId("preview-id");
    var errorBox = byId("settings-error");
    var okBox = byId("settings-ok");
    var submit = byId("settings-submit");

    function previewId() {
      var p = prefix.value.trim();
      var n = parseInt(nextNumber.value, 10);
      if (!isFinite(n) || n < 1) n = 1;
      var digits = String(n).padStart(4, "0");
      return p ? p + "-" + digits : digits;
    }

    function refresh() {
      if (preview) preview.textContent = previewId();
    }

    request("/settings")
      .then(function (data) {
        prefix.value = data.prefix || "";
        nextNumber.value = data.nextNumber || 1;
        refresh();
      })
      .catch(function (error) {
        showError(errorBox, "Could not load settings: " + error.message);
      });

    prefix.addEventListener("input", refresh);
    nextNumber.addEventListener("input", refresh);

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      showError(errorBox, "");
      if (okBox) okBox.hidden = true;
      submit.disabled = true;
      submit.textContent = "Saving…";
      request("/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          prefix: prefix.value.trim(),
          nextNumber: parseInt(nextNumber.value, 10)
        })
      })
        .then(function (data) {
          prefix.value = data.prefix || "";
          nextNumber.value = data.nextNumber || 1;
          refresh();
          if (okBox) {
            okBox.textContent = "Saved. The next certificate ID will be " + data.previewId + ".";
            okBox.hidden = false;
          }
          submit.disabled = false;
          submit.textContent = "Save settings";
        })
        .catch(function (error) {
          submit.disabled = false;
          submit.textContent = "Save settings";
          showError(errorBox, error.message);
        });
    });
  }

  /* ---------------------------------------------------------- certificate */

  function initCertificate() {
    var params = new URLSearchParams(window.location.search);
    var id = (params.get("id") || "").trim();
    var card = byId("certificate");
    var errorBox = byId("cert-error");
    var actions = byId("cert-actions");

    if (!id) {
      showError(errorBox, "No certificate ID in the link.");
      return;
    }

    request("/certificates/" + encodeURIComponent(id))
      .then(function (cert) {
        byId("cert-name").textContent = cert.name;
        byId("cert-course").textContent = cert.course;
        byId("cert-id-out").textContent = cert.id;
        byId("cert-date-out").textContent = formatDate(cert.date);
        var link = verifyUrlFor(cert.id);
        var anchor = byId("cert-verify-link");
        anchor.href = link;
        anchor.textContent = link;
        renderQR(byId("cert-qr"), link);
        byId("open-verify").href = link;
        byId("copy-link").setAttribute("data-link", link);
        card.hidden = false;
        actions.hidden = false;
      })
      .catch(function (error) {
        showError(
          errorBox,
          error.status === 404
            ? "No certificate with ID " + id + " is in the registry."
            : "Could not load the certificate: " + error.message
        );
      });

    byId("print-btn").addEventListener("click", function () {
      window.print();
    });
    byId("copy-link").addEventListener("click", function () {
      copyText(this.getAttribute("data-link") || "", this);
    });
  }

  /* ------------------------------------------------------------------ run */

  var page = document.body.getAttribute("data-page");
  var issuerPage = page === "issue" || page === "registry" || page === "settings";

  if (issuerPage) {
    addLockButton();
    if (!getToken()) {
      showGate();
    } else {
      request("/auth")
        .then(function () {
          runPage(page);
        })
        .catch(function () {
          clearToken();
          showGate();
        });
    }
  } else {
    runPage(page);
  }

  function runPage(name) {
    if (name === "issue") initIssue();
    else if (name === "verify") initVerify();
    else if (name === "registry") initRegistry();
    else if (name === "settings") initSettings();
    else if (name === "certificate") initCertificate();
  }
})();
