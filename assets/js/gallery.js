// gallery.js - カテゴリー絞り込み + 写真の拡大表示（キーボード・スワイプ・スマホ対応）
(function () {
  'use strict';

  // ---- カテゴリー絞り込み ----
  var buttons = Array.prototype.slice.call(document.querySelectorAll('.filter-btn'));
  var items = Array.prototype.slice.call(document.querySelectorAll('.gallery-grid figure[data-cat]'));

  buttons.forEach(function (btn) {
    btn.setAttribute('aria-pressed', btn.classList.contains('is-active') ? 'true' : 'false');
    btn.addEventListener('click', function () {
      buttons.forEach(function (b) {
        b.classList.remove('is-active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('is-active');
      btn.setAttribute('aria-pressed', 'true');
      var f = btn.getAttribute('data-filter');
      items.forEach(function (it) {
        it.hidden = !(f === 'all' || it.getAttribute('data-cat') === f);
      });
    });
  });

  // ---- 拡大表示 ----
  var lightbox = document.querySelector('.lightbox');
  if (!lightbox) return;
  var lbImg = lightbox.querySelector('img');
  var lbCap = lightbox.querySelector('figcaption');
  var lbClose = lightbox.querySelector('.lightbox-close');
  var lbPrev = lightbox.querySelector('.lightbox-prev');
  var lbNext = lightbox.querySelector('.lightbox-next');
  var triggers = Array.prototype.slice.call(document.querySelectorAll('.lightbox-trigger'));
  var list = [];      // 現在見えている写真（絞り込みを反映）
  var index = 0;
  var opener = null;  // 閉じたときにフォーカスを戻す要素
  var scrollY = 0;

  function visibleTriggers() {
    return triggers.filter(function (a) { return !a.closest('[hidden]'); });
  }

  function fullSrc(a) { return a.getAttribute('data-full') || a.getAttribute('href'); }

  // 前後の写真を先に読み込んでおき、切り替えを速くする
  function preload(i) {
    if (!list.length) return;
    var a = list[(i + list.length) % list.length];
    var img = new Image();
    img.src = fullSrc(a);
  }

  function render() {
    var a = list[index];
    var thumb = a.querySelector('img');
    var src = fullSrc(a);
    lightbox.classList.add('is-loading');
    lbImg.onload = lbImg.onerror = function () { lightbox.classList.remove('is-loading'); };
    lbImg.alt = thumb ? thumb.alt : '';
    lbImg.src = src;
    if (lbImg.complete && lbImg.naturalWidth) lightbox.classList.remove('is-loading');
    preload(index + 1);
    preload(index - 1);
    lbCap.textContent = a.getAttribute('data-caption') || '';
    var many = list.length > 1;
    if (lbPrev) lbPrev.hidden = !many;
    if (lbNext) lbNext.hidden = !many;
  }

  function open(a) {
    list = visibleTriggers();
    index = Math.max(0, list.indexOf(a));
    opener = a;
    render();
    // 背景のスクロールを止める（iOS Safari でも位置がずれないよう固定方式）
    scrollY = window.scrollY;
    document.body.style.position = 'fixed';
    document.body.style.top = (-scrollY) + 'px';
    document.body.style.left = '0';
    document.body.style.right = '0';
    lightbox.classList.add('is-open');
    lightbox.setAttribute('aria-hidden', 'false');
    lbClose.focus();
  }

  function close() {
    if (!lightbox.classList.contains('is-open')) return;
    lightbox.classList.remove('is-open');
    lightbox.setAttribute('aria-hidden', 'true');
    document.body.style.position = '';
    document.body.style.top = '';
    document.body.style.left = '';
    document.body.style.right = '';
    // ページ全体のなめらかスクロール設定の影響を受けず、元の位置へ一瞬で戻す
    var root = document.documentElement, prev = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    window.scrollTo(0, scrollY);
    root.style.scrollBehavior = prev;
    lbImg.removeAttribute('src');
    if (opener) opener.focus();
  }

  function step(d) {
    if (list.length < 2) return;
    index = (index + d + list.length) % list.length;
    render();
  }

  triggers.forEach(function (a) {
    a.setAttribute('aria-haspopup', 'dialog');
    a.addEventListener('click', function (e) {
      e.preventDefault();
      open(a);
    });
  });

  lbClose.addEventListener('click', close);
  if (lbPrev) lbPrev.addEventListener('click', function () { step(-1); });
  if (lbNext) lbNext.addEventListener('click', function () { step(1); });

  // 写真の外側（暗い部分）をクリック・タップで閉じる
  lightbox.addEventListener('click', function (e) {
    if (e.target === lightbox || e.target.tagName === 'FIGURE') close();
  });

  // キーボード：Esc で閉じる、←→ で前後、Tab は拡大表示の中だけを移動
  document.addEventListener('keydown', function (e) {
    if (!lightbox.classList.contains('is-open')) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); step(1); return; }
    if (e.key === 'Tab') {
      var f = Array.prototype.slice.call(lightbox.querySelectorAll('button')).filter(function (b) { return !b.hidden; });
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  // スマホ：左右スワイプで前後の写真
  var startX = null;
  lightbox.addEventListener('touchstart', function (e) { startX = e.changedTouches[0].clientX; }, { passive: true });
  lightbox.addEventListener('touchend', function (e) {
    if (startX === null) return;
    var dx = e.changedTouches[0].clientX - startX;
    if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
    startX = null;
  }, { passive: true });
})();
