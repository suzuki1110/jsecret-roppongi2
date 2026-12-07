// contact-form.js - 予約・お問い合わせフォーム（入力チェック・迷惑送信対策・Google Apps Script への送信）
// 送信先はフォームの data-endpoint 属性に設定する。空の間は送信せず、LINE・電話を案内する（デモ動作）。
(function () {
  'use strict';

  var form = document.getElementById('reserve-form');
  if (!form) return;

  var LINE_URL = 'https://lin.ee/gGjYXl0';
  var TEL = '03-6277-8313';          // 電話番号は顧客確認待ち（Issue #2 B1）
  var MIN_ELAPSED_MS = 3000;         // ページ表示から3秒未満の送信は機械による送信とみなす
  var TIMEOUT_MS = 15000;

  var statusBox = form.querySelector('.form-status');
  var submitBtn = form.querySelector('button[type="submit"]');
  var startedAt = Date.now();
  var sending = false;

  form.noValidate = true; // 入力チェックはこのスクリプトで行い、日本語のメッセージを出す

  // ---- 入力チェック ----
  var rules = [
    { name: 'name', label: 'お名前', required: true, max: 50 },
    { name: 'organization', label: '会社名・団体名', max: 100 },
    { name: 'email', label: 'メールアドレス', required: true, max: 254, test: function (v) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
      }, msg: 'メールアドレスの形式で入力してください' },
    { name: 'tel', label: '電話番号', required: true, max: 20, test: function (v) {
        var d = v.replace(/[^\d]/g, '');
        return /^[\d\-\s()+]+$/.test(v) && d.length >= 10 && d.length <= 11;
      }, msg: '電話番号を数字（10〜11桁）で入力してください' },
    { name: 'time', label: '利用希望時間', max: 50 },
    { name: 'people', label: '利用人数', max: 10 },
    { name: 'message', label: 'お問い合わせ内容', required: true, max: 2000 }
  ];

  function field(name) { return form.elements[name]; }

  function setError(el, message) {
    var row = el.closest('.form-row');
    var err = row && row.querySelector('.field-error');
    if (message) {
      el.setAttribute('aria-invalid', 'true');
      if (!err && row) {
        err = document.createElement('span');
        err.className = 'field-error';
        err.id = el.id + '-error';
        row.appendChild(err);
      }
      if (err) { err.textContent = message; el.setAttribute('aria-describedby', err.id); }
    } else {
      el.removeAttribute('aria-invalid');
      el.removeAttribute('aria-describedby');
      if (err) err.remove();
    }
  }

  function validate() {
    var firstInvalid = null;
    rules.forEach(function (r) {
      var el = field(r.name);
      if (!el) return;
      var v = (el.value || '').trim();
      var message = '';
      if (r.required && !v) message = r.label + 'を入力してください';
      else if (v && r.max && v.length > r.max) message = r.label + 'は' + r.max + '文字以内で入力してください';
      else if (v && r.test && !r.test(v)) message = r.msg;
      setError(el, message);
      if (message && !firstInvalid) firstInvalid = el;
    });
    var agree = field('agree');
    if (agree) {
      var msg = agree.checked ? '' : 'プライバシーポリシーへの同意が必要です';
      setError(agree, msg);
      if (msg && !firstInvalid) firstInvalid = agree;
    }
    return firstInvalid;
  }

  // 入力し直したら、その欄のエラー表示を消す
  form.addEventListener('input', function (e) {
    if (e.target.getAttribute('aria-invalid') === 'true') setError(e.target, '');
  });
  form.addEventListener('change', function (e) {
    if (e.target.name === 'agree' && e.target.checked) setError(e.target, '');
  });

  // ---- 結果表示 ----
  function contactLinks() {
    return '<div class="btn-group">' +
      '<a class="btn btn-primary" href="' + LINE_URL + '" target="_blank" rel="noopener">LINEで相談する</a>' +
      '<a class="btn btn-outline" href="tel:' + TEL.replace(/-/g, '') + '">電話する ' + TEL + '</a>' +
      '</div>';
  }

  function showStatus(type, html) {
    statusBox.className = 'form-status is-' + type;
    statusBox.innerHTML = html;
    statusBox.hidden = false;
    statusBox.setAttribute('tabindex', '-1');
    statusBox.focus();
  }

  function payload() {
    var get = function (n) { var el = field(n); return el ? String(el.value || '').trim() : ''; };
    var course = field('course');
    return {
      name: get('name'),
      organization: get('organization'),
      email: get('email'),
      tel: get('tel'),
      date: get('date'),
      time: get('time'),
      people: get('people'),
      course: course && course.selectedIndex > 0 ? course.options[course.selectedIndex].text : '',
      purpose: get('purpose'),
      viewing: field('viewing') && field('viewing').value === 'yes' ? '希望する' : '希望しない',
      message: get('message'),
      agree: !!(field('agree') && field('agree').checked),
      website: get('website'),                 // 迷惑送信対策（人は空のまま）
      elapsed_ms: Date.now() - startedAt,
      page: location.href.split('#')[0]
    };
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (sending) return;

    var invalid = validate();
    if (invalid) {
      showStatus('error', '入力内容をご確認ください。');
      invalid.focus();
      return;
    }

    // 送信先が未設定の間は送信しない
    var endpoint = (form.getAttribute('data-endpoint') || '').trim();
    if (!endpoint) {
      showStatus('notice', '現在、フォームからの送信は準備中です。お手数ですが、LINEまたはお電話でご相談ください。' + contactLinks());
      return;
    }

    var data = payload();

    // 機械による送信は、送らずに完了表示だけ出す
    if (data.website) { form.reset(); showStatus('success', 'お問い合わせを受け付けました。'); return; }
    if (data.elapsed_ms < MIN_ELAPSED_MS) {
      showStatus('error', '送信が早すぎます。数秒おいてから、もう一度送信してください。');
      return;
    }

    sending = true;
    submitBtn.disabled = true;
    var originalLabel = submitBtn.textContent;
    submitBtn.textContent = '送信しています…';

    var controller = 'AbortController' in window ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, TIMEOUT_MS) : null;

    // text/plain で送ると、Google Apps Script へも追加の確認通信なしで送れる
    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(data),
      signal: controller ? controller.signal : undefined
    })
      .then(function (res) { return res.json(); })
      .then(function (json) {
        if (!json || json.ok !== true) throw new Error((json && json.error) || 'failed');
        form.reset();
        startedAt = Date.now();
        showStatus('success',
          '送信が完了しました。ありがとうございます。<br>' +
          'こちらは仮のお申し込みです。空き状況を確認のうえ、店舗からご連絡した時点でご予約確定となります。');
      })
      .catch(function () {
        // 入力内容は消さずに残し、別の連絡方法を案内する
        showStatus('error', '送信できませんでした。通信環境をご確認のうえ再度お試しいただくか、LINEまたはお電話でご相談ください。' + contactLinks());
      })
      .then(function () {
        if (timer) clearTimeout(timer);
        sending = false;
        submitBtn.disabled = false;
        submitBtn.textContent = originalLabel;
      });
  });
})();
