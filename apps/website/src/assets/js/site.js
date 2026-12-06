// WardYou — JS minimo do site (sem dependencias, sem cookies, sem rastreamento).
// Carregado com `defer`, por arquivo (a CSP nao permite script inline).
(function () {
  "use strict";
  document.documentElement.classList.remove("no-js");

  // --- menu mobile ---------------------------------------------------------
  var toggle = document.querySelector(".nav-toggle");
  var nav = document.getElementById("site-nav");
  if (toggle && nav) {
    var label = toggle.querySelector(".nav-toggle-label");
    var setOpen = function (open) {
      nav.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      if (label) label.textContent = open ? toggle.dataset.labelClose : toggle.dataset.labelOpen;
    };
    toggle.addEventListener("click", function () {
      setOpen(toggle.getAttribute("aria-expanded") !== "true");
    });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && toggle.getAttribute("aria-expanded") === "true") {
        setOpen(false);
        toggle.focus();
      }
    });
  }

  // --- seletor de idioma: fecha ao clicar fora / Esc ------------------------
  var switches = document.querySelectorAll("details.lang-switch");
  document.addEventListener("click", function (ev) {
    switches.forEach(function (d) {
      if (d.open && !d.contains(ev.target)) d.open = false;
    });
  });
  document.addEventListener("keydown", function (ev) {
    if (ev.key !== "Escape") return;
    switches.forEach(function (d) {
      if (d.open) {
        d.open = false;
        d.querySelector("summary").focus();
      }
    });
  });

  // --- formularios (contato e exclusao de conta) ----------------------------
  document.querySelectorAll("form[data-contact-form]").forEach(function (form) {
    var status = form.querySelector(".form-status");
    var button = form.querySelector('button[type="submit"]');
    var kind = form.dataset.contactForm;

    var show = function (msg, cls) {
      status.textContent = msg;
      status.className = "form-status" + (cls ? " " + cls : "");
    };

    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var fields = form.querySelectorAll("input, select, textarea");
      var firstBad = null;
      fields.forEach(function (el) {
        if (el.name === "website") return;
        var ok = el.checkValidity();
        el.setAttribute("aria-invalid", ok ? "false" : "true");
        if (!ok && !firstBad) firstBad = el;
      });
      if (firstBad) {
        show(form.dataset.msgInvalid, "is-error");
        firstBad.focus();
        return;
      }

      var v = function (name) {
        var el = form.elements[name];
        return el ? String(el.value || "").trim() : "";
      };
      var payload = {
        name: v("name"),
        email: v("email"),
        website: v("website"),
        consent: form.elements.consent.checked === true,
        lang: form.dataset.lang,
      };
      if (kind === "delete") {
        payload.topic = "privacy";
        payload.message =
          form.dataset.messagePrefix +
          "\n\nE-mail: " + payload.email +
          (v("details") ? "\n\n" + v("details") : "");
      } else {
        payload.topic = v("topic");
        payload.message = v("message");
      }

      button.disabled = true;
      show(form.dataset.msgSending, "");
      var controller = "AbortController" in window ? new AbortController() : null;
      var timer = controller ? setTimeout(function () { controller.abort(); }, 20000) : null;

      fetch(form.dataset.api.replace(/\/+$/, "") + "/api/v1/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller ? controller.signal : undefined,
      })
        .then(function (res) {
          if (res.status === 202 || res.ok) {
            form.reset();
            fields.forEach(function (el) { el.removeAttribute("aria-invalid"); });
            show(form.dataset.msgSuccess, "is-success");
          } else if (res.status === 429) {
            show(form.dataset.msgRate, "is-error");
          } else {
            show(form.dataset.msgError, "is-error");
          }
        })
        .catch(function () {
          show(form.dataset.msgError, "is-error");
        })
        .then(function () {
          if (timer) clearTimeout(timer);
          button.disabled = false;
        });
    });
  });

  // --- pagina /join: mostra o codigo do convite e monta o deep link ---------
  var joinBlocks = document.querySelectorAll("[data-join-lang]");
  if (joinBlocks.length) {
    var langs = (navigator.languages || [navigator.language || "pt"]).map(function (l) {
      return String(l).slice(0, 2).toLowerCase();
    });
    var pick = "pt";
    for (var i = 0; i < langs.length; i++) {
      if (document.querySelector('[data-join-lang="' + langs[i] + '"]')) { pick = langs[i]; break; }
    }
    var params = new URLSearchParams(location.search);
    var raw = (params.get("familyInvite") || params.get("code") || "").trim().toUpperCase();
    if (!raw) {
      var m = location.pathname.match(/\/join\/([A-Za-z0-9]+)\/?$/);
      if (m) raw = m[1].toUpperCase();
    }
    // Mesmo alfabeto da API (routes/join.ts): nada de refletir texto arbitrario.
    var code = /^[A-Z0-9]{4,16}$/.test(raw) ? raw : "";
    joinBlocks.forEach(function (b) {
      b.hidden = b.dataset.joinLang !== pick;
      if (code) {
        b.querySelector(".join-code").textContent = code;
        b.querySelector(".join-code-wrap").hidden = false;
        b.querySelector(".join-open").href = "wardyou://join/" + code;
      }
    });
  }
})();
