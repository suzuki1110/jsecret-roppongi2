// common.js - ヘッダー / オーバーレイメニュー / FAQアコーディオン / 固定CTA
(function () {
  'use strict';

  document.documentElement.classList.remove('no-js');

  var header = document.querySelector('.site-header');
  var menuToggle = document.querySelector('.menu-toggle');
  var overlayMenu = document.querySelector('.overlay-menu');
  var overlayClose = document.querySelector('.overlay-close');
  var isHome = document.body.classList.contains('home');

  // --- ヘッダーの背景切り替え（HOMEのみ透明→実体化） ---
  function updateHeaderState() {
    if (!header || !isHome) return;
    if (window.scrollY > window.innerHeight * 0.7) {
      header.classList.add('is-solid');
    } else {
      header.classList.remove('is-solid');
    }
  }
  if (isHome) {
    window.addEventListener('scroll', updateHeaderState, { passive: true });
    updateHeaderState();
  }

  // --- オーバーレイメニュー開閉 ---
  function openMenu() {
    if (!overlayMenu || !menuToggle) return;
    overlayMenu.classList.add('is-open');
    overlayMenu.setAttribute('aria-hidden', 'false');
    menuToggle.setAttribute('aria-expanded', 'true');
    menuToggle.setAttribute('aria-label', 'メニューを閉じる');
    document.body.style.overflow = 'hidden';
    var firstLink = overlayMenu.querySelector('a');
    if (firstLink) firstLink.focus();
  }
  function closeMenu() {
    if (!overlayMenu || !menuToggle) return;
    overlayMenu.classList.remove('is-open');
    overlayMenu.setAttribute('aria-hidden', 'true');
    menuToggle.setAttribute('aria-expanded', 'false');
    menuToggle.setAttribute('aria-label', 'メニューを開く');
    document.body.style.overflow = '';
    menuToggle.focus();
  }
  if (menuToggle && overlayMenu) {
    overlayMenu.id = overlayMenu.id || 'site-menu';
    overlayMenu.setAttribute('aria-hidden', 'true');
    menuToggle.setAttribute('aria-controls', overlayMenu.id);
    menuToggle.addEventListener('click', function () {
      var isOpen = overlayMenu.classList.contains('is-open');
      if (isOpen) { closeMenu(); } else { openMenu(); }
    });
    if (overlayClose) overlayClose.addEventListener('click', closeMenu);
    document.addEventListener('keydown', function (e) {
      if (!overlayMenu.classList.contains('is-open')) return;
      if (e.key === 'Escape') { closeMenu(); return; }
      // メニューが開いている間は、Tab キーの移動をメニューの中だけにする
      if (e.key === 'Tab') {
        var f = overlayMenu.querySelectorAll('a, button');
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
    // メニュー内リンクをクリックしたら閉じる
    overlayMenu.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', closeMenu);
    });
  }

  // --- FAQアコーディオン ---
  document.querySelectorAll('.faq-item').forEach(function (item) {
    var q = item.querySelector('.faq-q');
    if (!q) return;
    q.addEventListener('click', function () {
      var isOpen = item.getAttribute('data-open') === 'true';
      item.setAttribute('data-open', isOpen ? 'false' : 'true');
      q.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
    });
  });

})();
// --- メニューとフッターに「3つのなぜ」を追加（HTML側に無い場合のみ） ---
(function () {
  'use strict';
  var groups = [
    { sel: '.overlay-menu nav', html: '<span class="en">WHY J.secret</span>3つのなぜ' },
    { sel: '.site-footer .flinks', html: '3つのなぜ' }
  ];
  groups.forEach(function (g) {
    var box = document.querySelector(g.sel);
    if (!box || box.querySelector('a[href$="why.html"]')) return;
    var concept = box.querySelector('a[href$="concept.html"]');
    if (!concept) return;
    var a = document.createElement('a');
    a.href = concept.getAttribute('href').replace('concept.html', 'why.html');
    a.innerHTML = g.html;
    concept.insertAdjacentElement('afterend', a);
  });
})();
