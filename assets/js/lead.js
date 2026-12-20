/* 農翔誌 LipoSow — 需求單與詢價入口
   把下面 4 個值填好就會開始運作（沒填也能上線，只是表單會提示改用聯絡頁） */
window.LIPO_CONFIG = {
  email: '',        // 例：service@liposow.com
  line: 'https://line.me/ti/p/g-FTLSqJAR',   // 站上既有的 LINE 官方帳號
  phone: '',        // 例：0912345678
  endpoint: ''      // 選用：Cloudflare Worker / Formspree 的 POST 網址
};

(function () {
  var C = window.LIPO_CONFIG || {};
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* 依設定顯示 LINE / 電話按鈕 */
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
    note(form, '線上收件還沒開通：請點下方「LINE 詢問」，或到「聯絡我們」頁留言。', false);
    if (window.console) console.info('[lead.js] 尚未設定 email 或 endpoint，表單不會寄送。');
  }

  /* 給 site.js 的聯絡表單呼叫 */
  window.LipoLead = {
    submit: function (form) {
      if (!C.email && !C.endpoint) { needConfig(form); return; }
      send(form, '網站聯絡表單');
    },
    handle: function (e, form) {
      e.preventDefault();
      this.submit(form);
    }
  };

  function send(form, title) {
    var body = collect(form);
    if (C.endpoint) {
      note(form, '傳送中…', true);
      fetch(C.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title, body: body, page: location.href })
      }).then(function (r) {
        if (r.ok) { form.reset(); note(form, '已送出，我們會在 1～2 個工作天內回覆。', true); }
        else { note(form, '送出失敗，請改用 Email 或 LINE 聯絡。', false); }
      }).catch(function () {
        note(form, '送出失敗，請改用 Email 或 LINE 聯絡。', false);
      });
      return;
    }
    var subject = encodeURIComponent('【農翔誌】' + title);
    var mail = 'mailto:' + C.email + '?subject=' + subject + '&body=' + encodeURIComponent(body + '\n\n— 來自 ' + location.href);
    window.location.href = mail;
    note(form, '已開啟郵件軟體，按「傳送」才算完成；沒反應請直接寄 ' + C.email, true);
  }

  $$('form[data-lead]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!C.email && !C.endpoint) { needConfig(form); return; }
      send(form, form.getAttribute('data-lead') || '需求單');
    });
  });
})();
