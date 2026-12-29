/* Nong Xiangzhi LipoSow — demand order and inquiry portal
   Just fill in the following 4 values ​​and it will start working (you can go online even if you don’t fill it in, but the form will prompt you to use the contact page instead) */
window.LIPO_CONFIG = {
  email: '', // Example: service@liposow.com
  line: 'https://line.me/ti/p/g-FTLSqJAR', // Existing LINE official account on the site
  phone: '', // Example: 0912345678
  endpoint: '' // Selection: Cloudflare Worker / Formspree POST URL
};

(function () {
  var C = window.LIPO_CONFIG || {};
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* Display LINE / phone button according to settings */
  $$('[data-line]').forEach(function (a) {
    if (!C.line) { a.setAttribute('hidden', ''); return; }
    a.href = C.line;
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener');
    a.removeAttribute('hidden');
  });
  $$('[data-tel]').forEach(function (a) {
    if (!C.phone) { a.setAttribute('hidden', ''); return; }
    a.href = 'tel:' + C.phone.replace(/[^\d+]/g, '');
    a.removeAttribute('hidden');
  });

  function collect(form) {
    var out = [];
    $$('input, select, textarea', form).forEach(function (el) {
      if (!el.name || el.type === 'submit') return;
      var v = (el.value || '').trim();
      if (!v) return;
      var label = el.getAttribute('data-label') || el.name;
      out.push(label + '：' + v);
    });
    return out.join('\n');
  }

  function note(form, msg, ok) {
    var n = form.querySelector('.form-note');
    if (!n) return;
    n.textContent = msg;
    n.style.color = ok ? 'var(--green-700)' : 'var(--amber-700)';
    n.style.fontWeight = '600';
  }

  function needConfig(form) {
    note(form, 'Online delivery has not been enabled yet: please click \"LINE Inquiry\" below, or leave a message on the \"Contact Us\" page.', false);
    if (window.console) console.info('[lead.js] has not set email or endpoint, the form will not be sent.');
  }

  /* Call the contact form in site.js */
  window.LipoLead = {
    submit: function (form) {
      if (!C.email && !C.endpoint) { needConfig(form); return; }
      send(form, 'website contact form');
    },
    handle: function (e, form) {
      e.preventDefault();
      this.submit(form);
    }
  };

  function send(form, title) {
    var body = collect(form);
    if (C.endpoint) {
      note(form, 'Transmitting...', true);
      fetch(C.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title, body: body, page: location.href })
      }).then(function (r) {
        if (r.ok) { form.reset(); note(form, 'Sent, we will reply within 1 to 2 working days.', true); }
        else { note(form, 'Failed to send, please use Email or LINE to contact us instead.', false); }
      }).catch(function () {
        note(form, 'Failed to send, please use Email or LINE to contact instead.', false);
      });
      return;
    }
    var subject = encodeURIComponent('[Nong Xiangzhi]' + title);
    var mail = 'mailto:' + C.email + '?subject=' + subject + '&body=' + encodeURIComponent(body + '\n\n— from ' + location.href);
    window.location.href = mail;
    note(form, 'The email software has been opened, click \"Send\" to complete; if there is no response, please send it directly' + C.email, true);
  }

  $$('form[data-lead]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!C.email && !C.endpoint) { needConfig(form); return; }
      send(form, form.getAttribute('data-lead') || 'Demand order');
    });
  });
})();
