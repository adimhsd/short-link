import './styles.css';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import QRCode from 'qrcode';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  normalizeLocalhost,
  OperationType,
} from './firebase.js';
import { createAdminController } from './admin.js';
import { createQrGeneratorController } from './qr-generator.js';

const standaloneUrl = normalizeLocalhost();

if (standaloneUrl) {
  function isAdminPath() {
    return window.location.pathname === '/admin' || window.location.pathname === '/admin/';
  }

  function isQrPath() {
    return window.location.pathname === '/qr' || window.location.pathname === '/qr/';
  }

  function detectRoute() {
    if (isAdminPath()) return 'admin';
    if (isQrPath()) return 'qr';
    return 'home';
  }

  const SLUG_REGEX = /^[a-z0-9][a-z0-9_-]{1,38}[a-z0-9]$/;
  const RESERVED_SLUGS = new Set([
    'api',
    'assets',
    'app',
    'health',
    'static',
    'favicon',
    'robots',
    'sitemap',
    '404',
    'expired',
    'disabled',
    'login',
    'logout',
    'admin',
  ]);
  const POPUP_ERROR_CODES = new Set([
    'auth/popup-blocked',
    'auth/popup-closed-by-user',
    'auth/cancelled-popup-request',
    'auth/unauthorized-domain',
  ]);
  const SLUG_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';

  const state = {
    route: detectRoute(),
    user: null,
    authResolved: false,
    sessionSynced: false,
    isAdmin: false,
    links: [],
    clickEvents: [],
    filter: 'all',
    search: '',
    activeQrLink: null,
    activeQrSvg: '',
    activeEditSlug: null,
    activeDeleteSlug: null,
    editMode: 'user',
    deleteMode: 'user',
    lastCreatedLink: null,
    unsubLinks: null,
    unsubEvents: null,
  };

  // DOM refs
  const brandLink = document.querySelector('.brand');
  const appSwitcherTabs = Array.from(document.querySelectorAll('.app-switcher-tab[data-app-route]'));
  const btnSignIn = document.getElementById('btn-signin');
  const accountMenuWrap = document.getElementById('account-menu-wrap');
  const btnAccountMenu = document.getElementById('btn-account-menu');
  const accountDropdown = document.getElementById('account-dropdown');
  const navAvatarImg = document.getElementById('nav-avatar-img');
  const navAvatarFallback = document.getElementById('nav-avatar-fallback');
  const menuAvatarImg = document.getElementById('menu-avatar-img');
  const menuAvatarFallback = document.getElementById('menu-avatar-fallback');
  const menuUserName = document.getElementById('menu-user-name');
  const menuUserEmail = document.getElementById('menu-user-email');
  const menuUserStats = document.getElementById('menu-user-stats');
  const btnNavAdmin = document.getElementById('btn-nav-admin');
  const navAdminLabel = document.getElementById('nav-admin-label');
  const btnLogout = document.getElementById('btn-logout');
  const suspendedNotice = document.getElementById('suspended-notice');
  const suspendedNoticeText = document.getElementById('suspended-notice-text');
  const btnDismissSuspended = document.getElementById('btn-dismiss-suspended');
  const authNotice = document.getElementById('auth-notice');
  const authNoticeTitle = document.getElementById('auth-notice-title');
  const authNoticeText = document.getElementById('auth-notice-text');
  const standaloneLinkEl = document.getElementById('standalone-signin-link');

  const shortenForm = document.getElementById('shorten-form');
  const inputTargetUrl = document.getElementById('input-target-url');
  const inputSlug = document.getElementById('input-slug');
  const domainPrefix = document.getElementById('domain-prefix');
  const btnRandomSlug = document.getElementById('btn-random-slug');
  const inputTitle = document.getElementById('input-title');
  const inputExpires = document.getElementById('input-expires');
  const formError = document.getElementById('form-error');
  const composerNote = document.getElementById('composer-note');
  const btnSubmitLink = document.getElementById('btn-submit-link');
  const submitLabel = document.getElementById('submit-label');

  const resultCard = document.getElementById('result-card');
  const resultShortUrl = document.getElementById('result-short-url');
  const resultTargetUrl = document.getElementById('result-target-url');
  const btnResultCopy = document.getElementById('btn-result-copy');
  const btnResultQr = document.getElementById('btn-result-qr');
  const btnResultOpen = document.getElementById('btn-result-open');

  const summaryStrip = document.getElementById('summary-strip');
  const statTotalLinks = document.getElementById('stat-total-links');
  const statTotalClicks = document.getElementById('stat-total-clicks');
  const statActiveLinks = document.getElementById('stat-active-links');
  const toolbar = document.getElementById('toolbar');
  const inputSearch = document.getElementById('input-search');
  const filterTabs = Array.from(document.querySelectorAll('#toolbar .filter-tab'));
  const linksError = document.getElementById('links-error');
  const linksList = document.getElementById('links-list');
  const emptySignedOut = document.getElementById('empty-signed-out');
  const emptySignedIn = document.getElementById('empty-signed-in');
  const emptyFiltered = document.getElementById('empty-filtered');
  const btnEmptySignin = document.getElementById('btn-empty-signin');
  const btnResetFilter = document.getElementById('btn-reset-filter');

  const modalQr = document.getElementById('modal-qr');
  const qrPreview = document.getElementById('qr-preview');
  const qrUrlLabel = document.getElementById('qr-url-label');
  const btnQrCopy = document.getElementById('btn-qr-copy');
  const btnQrDownloadSvg = document.getElementById('btn-qr-download-svg');
  const btnQrDownloadPng = document.getElementById('btn-qr-download-png');

  const modalAnalytics = document.getElementById('modal-analytics');
  const analyticsSubtitle = document.getElementById('analytics-subtitle');
  const analyticsTotalClicks = document.getElementById('analytics-total-clicks');
  const analyticsLastClicked = document.getElementById('analytics-last-clicked');
  const analyticsStatusBadge = document.getElementById('analytics-status-badge');
  const analyticsDevices = document.getElementById('analytics-devices');
  const analyticsReferrers = document.getElementById('analytics-referrers');
  const analyticsTimeline = document.getElementById('analytics-timeline');

  const modalEdit = document.getElementById('modal-edit');
  const editForm = document.getElementById('edit-form');
  const editSlugDisplay = document.getElementById('edit-slug-display');
  const editTargetUrl = document.getElementById('edit-target-url');
  const editTitle = document.getElementById('edit-title');
  const editExpires = document.getElementById('edit-expires');
  const editActive = document.getElementById('edit-active');
  const editError = document.getElementById('edit-error');
  const btnClearEditExpires = document.getElementById('btn-clear-edit-expires');
  const btnSaveEdit = document.getElementById('btn-save-edit');

  const modalDelete = document.getElementById('modal-delete');
  const deleteSlugLabel = document.getElementById('delete-slug-label');
  const deleteError = document.getElementById('delete-error');
  const btnConfirmDelete = document.getElementById('btn-confirm-delete');

  const toastContainer = document.getElementById('toast-container');
  const footerStats = document.getElementById('footer-stats');
  const footerVisitors = document.getElementById('footer-visitors');
  const footerUsers = document.getElementById('footer-users');
  const themeToggleBtn = document.getElementById('theme-toggle-btn');
  const themeIcon = document.getElementById('theme-icon');
  const metaThemeColor = document.getElementById('meta-theme-color');

  function updateFooterStats(stats) {
    if (!footerStats || !stats) return;
    if (typeof stats.uniqueVisitors !== 'number' && typeof stats.registeredUsers !== 'number') {
      return;
    }
    if (footerVisitors) {
      footerVisitors.textContent = Number(stats.uniqueVisitors || 0).toLocaleString('id-ID');
    }
    if (footerUsers) {
      footerUsers.textContent = Number(stats.registeredUsers || 0).toLocaleString('id-ID');
    }
    footerStats.classList.remove('hidden');
  }

  async function fetchPublicStats() {
    try {
      const res = await fetch('/api/stats/public');
      if (!res.ok) return;
      const data = await res.json();
      updateFooterStats(data);
    } catch {
      // ignore transient network errors for footer stats
    }
  }

  async function trackPublicVisitAndLoadStats() {
    if (state.route === 'admin') {
      await fetchPublicStats();
      return;
    }

    const todayWib = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
    let isNewVisitor = true;
    let isNewDailyVisitor = true;
    try {
      isNewVisitor = localStorage.getItem('shortlink_visitor_ever') !== '1';
      isNewDailyVisitor = localStorage.getItem('shortlink_visitor_day') !== todayWib;
    } catch {
      isNewVisitor = false;
      isNewDailyVisitor = false;
    }

    try {
      const res = await fetch('/api/analytics/visit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          isNewVisitor,
          isNewDailyVisitor,
          path: window.location.pathname,
        }),
        cache: 'no-store',
      });
      if (!res.ok) {
        await fetchPublicStats();
        return;
      }
      const data = await res.json();
      try {
        if (isNewVisitor) localStorage.setItem('shortlink_visitor_ever', '1');
        if (isNewDailyVisitor) localStorage.setItem('shortlink_visitor_day', todayWib);
      } catch {
        // ignore storage errors
      }
      updateFooterStats(data);
    } catch {
      await fetchPublicStats();
    }
  }

  function applyTheme(theme) {
    const resolved = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', resolved);
    if (metaThemeColor) {
      metaThemeColor.setAttribute(
        'content',
        resolved === 'light' ? '#FAFAFA' : '#1E1E1E'
      );
    }
    if (resolved === 'light') {
      if (themeIcon) themeIcon.textContent = '🌙';
      if (themeToggleBtn) {
        themeToggleBtn.setAttribute('aria-label', 'Ganti ke mode gelap');
        themeToggleBtn.setAttribute('title', 'Ganti ke mode gelap');
      }
    } else {
      if (themeIcon) themeIcon.textContent = '☀️';
      if (themeToggleBtn) {
        themeToggleBtn.setAttribute('aria-label', 'Ganti ke mode terang');
        themeToggleBtn.setAttribute('title', 'Ganti ke mode terang');
      }
    }
  }

  function toggleTheme() {
    const current =
      document.documentElement.getAttribute('data-theme') === 'light'
        ? 'light'
        : 'dark';
    const next = current === 'light' ? 'dark' : 'light';
    try {
      localStorage.setItem('adi_lp_theme', next);
    } catch {
      // ignore storage errors
    }
    applyTheme(next);
  }

  let savedTheme = 'dark';
  try {
    savedTheme = localStorage.getItem('adi_lp_theme') || 'dark';
  } catch {
    savedTheme = 'dark';
  }
  applyTheme(savedTheme);
  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', toggleTheme);
  }

  // Set dynamic origin prefix and standalone sign-in link
  domainPrefix.textContent = `${window.location.host}/`;
  standaloneLinkEl.href = standaloneUrl.toString();

  const isEmbedded = window.self !== window.top;
  if (isEmbedded) {
    showAuthNotice(
      'Pratinjau tersemat terdeteksi',
      'Jika jendela masuk Google tidak muncul di dalam pratinjau ini, buka halaman di tab browser baru.'
    );
  }

  function showAuthNotice(title, text) {
    authNoticeTitle.textContent = title;
    authNoticeText.textContent = text;
    standaloneLinkEl.href = standaloneUrl.toString();
    authNotice.classList.remove('hidden');
  }

  function hideAuthNotice() {
    if (!isEmbedded) {
      authNotice.classList.add('hidden');
    }
  }

  function showToast(message, isError = false) {
    const el = document.createElement('div');
    el.className = isError ? 'toast toast-error' : 'toast';
    el.textContent = message;
    toastContainer.appendChild(el);
    window.setTimeout(() => {
      el.remove();
    }, 2800);
  }

  function setInlineError(el, message) {
    if (!message) {
      el.textContent = '';
      el.classList.add('hidden');
      return;
    }
    el.textContent = message;
    el.classList.remove('hidden');
  }

  function shortUrlFor(slug) {
    return `${window.location.origin}/${slug}`;
  }

  function displayShortUrl(slug) {
    return `${window.location.host}/${slug}`;
  }

  function generateRandomSlug(length = 6) {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    let slug = '';
    for (let i = 0; i < length; i += 1) {
      slug += SLUG_CHARS[bytes[i] % SLUG_CHARS.length];
    }
    return RESERVED_SLUGS.has(slug) ? generateRandomSlug(length + 1) : slug;
  }

  function normalizeTargetUrl(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) {
      return { url: '', error: 'Masukkan URL tujuan terlebih dahulu.' };
    }
    const candidate = /^https?:\/\//i.test(trimmed)
      ? trimmed.replace(/^https?:\/\//i, (m) => m.toLowerCase())
      : `https://${trimmed}`;
    if (candidate.length < 10 || candidate.length > 2048) {
      return { url: '', error: 'Panjang URL tujuan harus antara 10 hingga 2048 karakter.' };
    }
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { url: '', error: 'Gunakan protokol http:// atau https:// yang valid.' };
      }
      if (!parsed.hostname || !parsed.hostname.includes('.')) {
        return { url: '', error: 'Alamat domain pada URL tujuan tampak belum lengkap.' };
      }
      return { url: candidate, error: '' };
    } catch {
      return { url: '', error: 'Format URL tujuan tidak valid.' };
    }
  }

  function validateSlug(raw) {
    const slug = String(raw || '').trim().toLowerCase();
    if (!slug) return { slug: '', valid: true, error: '' };
    if (!SLUG_REGEX.test(slug)) {
      return {
        slug,
        valid: false,
        error: 'Kode singkat harus 3–40 karakter (huruf kecil, angka, - atau _, diawali dan diakhiri huruf/angka).',
      };
    }
    if (RESERVED_SLUGS.has(slug)) {
      return {
        slug,
        valid: false,
        error: `Kode "${slug}" dicadangkan sistem. Silakan pilih kode lain.`,
      };
    }
    return { slug, valid: true, error: '' };
  }

  function parseExpiryDate(dateStr) {
    if (!dateStr) return null;
    const parts = dateStr.split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
    const endOfDay = new Date(parts[0], parts[1] - 1, parts[2], 23, 59, 59, 999);
    return Timestamp.fromDate(endOfDay);
  }

  function toDateObj(ts) {
    if (!ts) return null;
    if (typeof ts.toDate === 'function') return ts.toDate();
    if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) return new Date(ts);
    return null;
  }

  function toDateInputValue(ts) {
    const d = toDateObj(ts);
    if (!d) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function timestampMillis(ts) {
    if (!ts) return 0;
    if (typeof ts.toMillis === 'function') return ts.toMillis();
    if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) return ts;
    return 0;
  }

  function formatDateShort(ts) {
    const d = toDateObj(ts);
    if (!d) return '—';
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(d);
  }

  function formatDateTime(ts) {
    const d = toDateObj(ts);
    if (!d) return 'Belum ada';
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  }

  function isLinkExpired(link) {
    const ms = timestampMillis(link.expiresAt);
    return ms > 0 && ms <= Date.now();
  }

  function getLinkStatus(link) {
    if (!link.isActive) return { key: 'inactive', label: 'Nonaktif', cls: 'status-inactive' };
    if (isLinkExpired(link)) return { key: 'expired', label: 'Kedaluwarsa', cls: 'status-expired' };
    return { key: 'active', label: 'Aktif', cls: 'status-active' };
  }

  function fallbackTitle(url) {
    try {
      return new URL(url).hostname.replace(/^www\./i, '');
    } catch {
      return 'Tautan';
    }
  }

  async function copyToClipboard(text, successMsg = 'Tautan berhasil disalin.') {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(successMsg);
    } catch {
      showToast('Gagal menyalin tautan.', true);
    }
  }

  function getFilterLabel(filter) {
    if (filter === 'active') return 'Tautan Aktif';
    if (filter === 'inactive') return 'Tautan Nonaktif';
    return '';
  }

  function updateActiveSection(sectionLabel, titleLabel) {
    const resolved = titleLabel || sectionLabel;
    document.title = resolved ? `Short Link | ${resolved}` : 'Short Link';
  }

  let adminCtrl = null;

  function getAllModals() {
    const base = [modalQr, modalAnalytics, modalEdit, modalDelete];
    return adminCtrl ? [...base, ...adminCtrl.modals] : base;
  }

  function restoreActiveFilterLabel() {
    if (state.route === 'admin') {
      updateActiveSection('Admin', 'Dashboard Admin');
      return;
    }
    if (state.route === 'qr') {
      updateActiveSection('QR Generator', 'QR Generator');
      return;
    }
    const label = getFilterLabel(state.filter);
    const title =
      state.filter === 'all'
        ? 'Pemendek Tautan Gratis, Custom Link & Kode QR'
        : label;
    updateActiveSection(label, title);
  }

  function closeAccountDropdown() {
    if (!accountDropdown || !btnAccountMenu) return;
    accountDropdown.classList.add('hidden');
    btnAccountMenu.setAttribute('aria-expanded', 'false');
  }

  function toggleAccountDropdown() {
    if (!accountDropdown || !btnAccountMenu) return;
    const isHidden = accountDropdown.classList.contains('hidden');
    if (isHidden) {
      accountDropdown.classList.remove('hidden');
      btnAccountMenu.setAttribute('aria-expanded', 'true');
    } else {
      closeAccountDropdown();
    }
  }

  function syncAppSwitcher(route) {
    appSwitcherTabs.forEach((tab) => {
      if (tab.dataset.appRoute === route) {
        tab.setAttribute('aria-current', 'page');
      } else {
        tab.removeAttribute('aria-current');
      }
    });
  }

  function navigateTo(route, { push = true } = {}) {
    const target = route === 'admin' ? 'admin' : route === 'qr' ? 'qr' : 'home';
    state.route = target;
    document.documentElement.setAttribute('data-route', target);
    if (navAdminLabel) {
      navAdminLabel.textContent = target === 'admin' ? 'Beranda Saya' : 'Dashboard Admin';
    }
    syncAppSwitcher(target);
    if (push) {
      const targetPath = target === 'admin' ? '/admin' : target === 'qr' ? '/qr' : '/';
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ route: target }, '', targetPath);
      }
    }
    closeAccountDropdown();
    restoreActiveFilterLabel();
    if (target === 'admin' && adminCtrl) {
      adminCtrl.renderGate();
      if (state.user && state.isAdmin) {
        adminCtrl.loadOverview();
      }
    }
  }

  function openModal(modal, sectionLabel = null) {
    closeAccountDropdown();
    modal.classList.remove('hidden');
    if (sectionLabel) {
      updateActiveSection(sectionLabel, sectionLabel);
    }
  }

  function closeModal(modal) {
    if (!modal) return;
    modal.classList.add('hidden');
    const anyOpen = getAllModals().some((m) => m && !m.classList.contains('hidden'));
    if (!anyOpen) {
      restoreActiveFilterLabel();
    }
  }

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.closeModal);
      if (target) closeModal(target);
    });
  });

  [modalQr, modalAnalytics, modalEdit, modalDelete].forEach((modal) => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal(modal);
    });
  });

  document.addEventListener('click', (e) => {
    if (accountMenuWrap && !accountMenuWrap.contains(e.target)) {
      closeAccountDropdown();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAccountDropdown();
      getAllModals().forEach((m) => closeModal(m));
    }
  });

  async function signInWithGoogle() {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      hideAuthNotice();
      return cred.user;
    } catch (err) {
      const code = err?.code || '';
      if (POPUP_ERROR_CODES.has(code)) {
        showAuthNotice(
          'Masuk melalui browser langsung',
          'Jendela masuk Google tertutup atau diblokir. Klik tombol di samping untuk melanjutkan di tab browser baru.'
        );
      } else {
        showToast('Gagal masuk dengan Google. Silakan coba lagi.', true);
      }
      return null;
    }
  }

  function syncAvatarElement(imgEl, fallbackEl, photoURL, initial) {
    if (fallbackEl) fallbackEl.textContent = initial;
    if (!imgEl || !fallbackEl) return;

    if (!photoURL) {
      imgEl.classList.add('hidden');
      imgEl.removeAttribute('src');
      delete imgEl.dataset.src;
      fallbackEl.classList.remove('hidden');
      return;
    }

    imgEl.onerror = () => {
      imgEl.classList.add('hidden');
      fallbackEl.classList.remove('hidden');
    };
    if (imgEl.dataset.src !== photoURL) {
      imgEl.dataset.src = photoURL;
      imgEl.src = photoURL;
    }
    imgEl.classList.remove('hidden');
    fallbackEl.classList.add('hidden');
  }

  function saveAuthUiHint(user, isAdmin = false) {
    document.documentElement.setAttribute('data-admin-hint', user && isAdmin ? 'yes' : 'no');
    try {
      if (!user) {
        localStorage.removeItem('shortlink_auth_ui');
        return;
      }
      localStorage.setItem(
        'shortlink_auth_ui',
        JSON.stringify({
          signedIn: true,
          isAdmin: Boolean(isAdmin),
          displayName: user.displayName || '',
          email: user.email || '',
          photoURL: user.photoURL || '',
        })
      );
    } catch {
      // ignore storage errors
    }
  }

  function renderAuthArea(user) {
    closeAccountDropdown();
    saveAuthUiHint(user, user ? state.isAdmin : false);
    document.documentElement.setAttribute('data-auth-hint', user ? 'in' : 'out');

    if (!user) {
      syncAvatarElement(navAvatarImg, navAvatarFallback, '', 'U');
      syncAvatarElement(menuAvatarImg, menuAvatarFallback, '', 'U');
      if (menuUserName) menuUserName.textContent = 'Pengguna';
      if (menuUserEmail) menuUserEmail.textContent = '';
      if (menuUserStats) menuUserStats.textContent = '0 tautan · 0 klik';
      composerNote.textContent =
        'Login dengan akun Google akan diminta saat Anda menyimpan tautan pertama.';
      return;
    }

    const displayName = user.displayName || user.email || 'Pengguna';
    const initial = (displayName.trim().slice(0, 1) || 'U').toUpperCase();
    syncAvatarElement(navAvatarImg, navAvatarFallback, user.photoURL || '', initial);
    syncAvatarElement(menuAvatarImg, menuAvatarFallback, user.photoURL || '', initial);
    if (menuUserName) menuUserName.textContent = displayName;
    if (menuUserEmail) menuUserEmail.textContent = user.email || '';
    composerNote.textContent = `Masuk sebagai ${user.email || user.displayName}.`;
  }

  function clearListeners() {
    if (state.unsubLinks) {
      state.unsubLinks();
      state.unsubLinks = null;
    }
    if (state.unsubEvents) {
      state.unsubEvents();
      state.unsubEvents = null;
    }
  }

  function renderLinks() {
    if (!state.user) {
      summaryStrip.classList.add('hidden');
      toolbar.classList.add('hidden');
      linksList.textContent = '';
      if (state.authResolved) {
        emptySignedOut.classList.remove('hidden');
      }
      emptySignedIn.classList.add('hidden');
      emptyFiltered.classList.add('hidden');
      return;
    }

    emptySignedOut.classList.add('hidden');

    const totalLinks = state.links.length;
    const totalClicks = state.links.reduce((acc, item) => acc + (Number(item.clickCount) || 0), 0);
    const activeLinks = state.links.filter(
      (item) => item.isActive && !isLinkExpired(item)
    ).length;

    statTotalLinks.textContent = totalLinks.toLocaleString('id-ID');
    statTotalClicks.textContent = totalClicks.toLocaleString('id-ID');
    statActiveLinks.textContent = activeLinks.toLocaleString('id-ID');
    if (menuUserStats) {
      menuUserStats.textContent = `${totalLinks.toLocaleString('id-ID')} tautan · ${totalClicks.toLocaleString('id-ID')} klik`;
    }

    if (totalLinks === 0) {
      summaryStrip.classList.add('hidden');
      toolbar.classList.add('hidden');
      linksList.textContent = '';
      emptySignedIn.classList.remove('hidden');
      emptyFiltered.classList.add('hidden');
      return;
    }

    summaryStrip.classList.remove('hidden');
    toolbar.classList.remove('hidden');
    emptySignedIn.classList.add('hidden');

    const q = state.search.trim().toLowerCase();
    const filtered = state.links.filter((link) => {
      if (state.filter === 'active' && (!link.isActive || isLinkExpired(link))) return false;
      if (state.filter === 'inactive' && link.isActive && !isLinkExpired(link)) return false;
      if (!q) return true;
      return (
        String(link.slug || '').toLowerCase().includes(q) ||
        String(link.title || '').toLowerCase().includes(q) ||
        String(link.targetUrl || '').toLowerCase().includes(q)
      );
    });

    linksList.textContent = '';
    if (filtered.length === 0) {
      emptyFiltered.classList.remove('hidden');
      return;
    }
    emptyFiltered.classList.add('hidden');

    for (const link of filtered) {
      const status = getLinkStatus(link);
      const card = document.createElement('article');
      card.className = 'link-card';

      const top = document.createElement('div');
      top.className = 'link-card-top';

      const info = document.createElement('div');
      info.className = 'link-info';

      const titleRow = document.createElement('div');
      titleRow.className = 'link-title-row';

      const h3 = document.createElement('h3');
      h3.className = 'link-title';
      h3.textContent = link.title || fallbackTitle(link.targetUrl);
      titleRow.appendChild(h3);

      const badge = document.createElement('span');
      badge.className = `status-badge ${status.cls}`;
      badge.textContent = status.label;
      titleRow.appendChild(badge);

      const shortRow = document.createElement('div');
      shortRow.className = 'short-url-row';

      const shortAnchor = document.createElement('a');
      shortAnchor.className = 'short-url-link';
      shortAnchor.href = shortUrlFor(link.slug);
      shortAnchor.target = '_blank';
      shortAnchor.rel = 'noopener noreferrer';
      shortAnchor.textContent = displayShortUrl(link.slug);
      shortRow.appendChild(shortAnchor);

      const targetP = document.createElement('p');
      targetP.className = 'target-url-text';
      targetP.title = link.targetUrl;
      targetP.textContent = link.targetUrl;

      info.appendChild(titleRow);
      info.appendChild(shortRow);
      info.appendChild(targetP);

      const metrics = document.createElement('div');
      metrics.className = 'link-metrics';
      const clickPill = document.createElement('span');
      clickPill.className = 'click-pill';
      const clickNum = document.createElement('strong');
      clickNum.textContent = (Number(link.clickCount) || 0).toLocaleString('id-ID');
      clickPill.appendChild(clickNum);
      clickPill.appendChild(document.createTextNode(' klik'));
      metrics.appendChild(clickPill);

      top.appendChild(info);
      top.appendChild(metrics);

      const bottom = document.createElement('div');
      bottom.className = 'link-card-bottom';

      const dates = document.createElement('div');
      dates.className = 'link-meta-dates';
      const createdSpan = document.createElement('span');
      createdSpan.textContent = `Dibuat ${formatDateShort(link.createdAt)}`;
      dates.appendChild(createdSpan);
      if (link.expiresAt) {
        const expSpan = document.createElement('span');
        expSpan.textContent = `Berakhir ${formatDateShort(link.expiresAt)}`;
        dates.appendChild(expSpan);
      }

      const actions = document.createElement('div');
      actions.className = 'link-actions';

      actions.appendChild(
        makeActionButton(
          'Salin',
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
          () => copyToClipboard(shortUrlFor(link.slug))
        )
      );
      actions.appendChild(
        makeActionButton(
          'QR',
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM18 14h3M14 18v3"/></svg>',
          () => openQrModal(link)
        )
      );
      actions.appendChild(
        makeActionButton(
          'Analitik',
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
          () => openAnalyticsModal(link)
        )
      );
      actions.appendChild(
        makeActionButton(
          'Edit',
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
          () => openEditModal(link)
        )
      );
      actions.appendChild(
        makeActionButton(
          link.isActive ? 'Nonaktifkan' : 'Aktifkan',
          link.isActive
            ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="9" y1="9" x2="15" y2="15"/><line x1="15" y1="9" x2="9" y2="15"/></svg>'
            : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="9 12 11 14 15 10"/></svg>',
          () => toggleLinkActive(link)
        )
      );
      actions.appendChild(
        makeActionButton(
          'Hapus',
          '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
          () => openDeleteModal(link),
          true
        )
      );

      bottom.appendChild(dates);
      bottom.appendChild(actions);

      card.appendChild(top);
      card.appendChild(bottom);
      linksList.appendChild(card);
    }
  }

  function makeActionButton(label, iconSvg, onClick, isDanger = false) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = isDanger ? 'action-btn action-btn-danger' : 'action-btn';
    btn.innerHTML = `${iconSvg}<span></span>`;
    btn.querySelector('span').textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  }

  async function checkSlugAvailability(slug, user) {
    const idToken = await user.getIdToken();
    const res = await fetch(`/api/slugs/${encodeURIComponent(slug)}/availability`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) {
      const payload = await res.json().catch(() => ({}));
      throw new Error(payload.error || 'Gagal memeriksa ketersediaan kode.');
    }
    return res.json();
  }

  async function createShortLink(e) {
    e.preventDefault();
    setInlineError(formError, '');

    const { url: targetUrl, error: urlErr } = normalizeTargetUrl(inputTargetUrl.value);
    if (urlErr) {
      setInlineError(formError, urlErr);
      inputTargetUrl.focus();
      return;
    }

    const customSlugInput = inputSlug.value.trim().toLowerCase();
    const slugCheck = validateSlug(customSlugInput);
    if (!slugCheck.valid) {
      setInlineError(formError, slugCheck.error);
      inputSlug.focus();
      return;
    }

    const title = inputTitle.value.trim().slice(0, 120);
    const expiresAt = parseExpiryDate(inputExpires.value);

    btnSubmitLink.disabled = true;
    submitLabel.textContent = 'Menyimpan...';

    try {
      let currentUser = auth.currentUser;
      if (!currentUser) {
        currentUser = await signInWithGoogle();
        if (!currentUser) return;
      }

      let finalSlug = slugCheck.slug;
      if (finalSlug) {
        const availability = await checkSlugAvailability(finalSlug, currentUser);
        if (!availability.available) {
          setInlineError(
            formError,
            availability.reserved
              ? `Kode "${finalSlug}" dicadangkan sistem. Silakan pilih kode lain.`
              : `Kode "${finalSlug}" sudah digunakan. Silakan pilih kode lain.`
          );
          inputSlug.focus();
          return;
        }
      } else {
        for (let attempt = 0; attempt < 5; attempt += 1) {
          const candidate = generateRandomSlug(attempt < 3 ? 6 : 7);
          const availability = await checkSlugAvailability(candidate, currentUser);
          if (availability.available) {
            finalSlug = candidate;
            break;
          }
        }
        if (!finalSlug) {
          setInlineError(formError, 'Gagal menghasilkan kode singkat unik. Coba lagi.');
          return;
        }
      }

      const linkRef = doc(db, 'links', finalSlug);
      try {
        await setDoc(linkRef, {
          slug: finalSlug,
          targetUrl,
          title,
          ownerId: currentUser.uid,
          isActive: true,
          clickCount: 0,
          lastClickedAt: null,
          expiresAt,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (writeErr) {
        handleFirestoreError(writeErr, OperationType.CREATE, `links/${finalSlug}`);
      }

      const createdLink = {
        slug: finalSlug,
        targetUrl,
        title,
        isActive: true,
        clickCount: 0,
      };
      state.lastCreatedLink = createdLink;
      const fullShort = shortUrlFor(finalSlug);
      resultShortUrl.href = fullShort;
      resultShortUrl.textContent = displayShortUrl(finalSlug);
      resultTargetUrl.textContent = targetUrl;
      btnResultOpen.href = fullShort;
      resultCard.classList.remove('hidden');

      inputTargetUrl.value = '';
      inputSlug.value = '';
      inputTitle.value = '';
      inputExpires.value = '';
      showToast('Tautan singkat berhasil dibuat!');
    } catch (err) {
      console.error(err);
      setInlineError(
        formError,
        'Tidak dapat menyimpan tautan. Pastikan kode belum dipakai dan coba lagi.'
      );
    } finally {
      btnSubmitLink.disabled = false;
      submitLabel.textContent = 'Perpendek Tautan';
    }
  }

  async function toggleLinkActive(link) {
    try {
      const ref = doc(db, 'links', link.slug);
      await updateDoc(ref, {
        isActive: !link.isActive,
        updatedAt: serverTimestamp(),
      });
      showToast(link.isActive ? 'Tautan dinonaktifkan.' : 'Tautan diaktifkan kembali.');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `links/${link.slug}`);
      } catch {
        showToast('Gagal memperbarui status tautan.', true);
      }
    }
  }

  async function openQrModal(link) {
    state.activeQrLink = link;
    const url = shortUrlFor(link.slug);
    qrUrlLabel.textContent = url;
    try {
      const svg = await QRCode.toString(url, {
        type: 'svg',
        margin: 1,
        color: {
          dark: '#111111',
          light: '#FFFFFF',
        },
      });
      state.activeQrSvg = svg;
      qrPreview.innerHTML = svg;
      openModal(modalQr, 'Kode QR');
    } catch {
      showToast('Gagal membuat kode QR.', true);
    }
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  btnQrCopy.addEventListener('click', () => {
    if (state.activeQrLink) copyToClipboard(shortUrlFor(state.activeQrLink.slug));
  });

  btnQrDownloadSvg.addEventListener('click', () => {
    if (!state.activeQrLink || !state.activeQrSvg) return;
    const blob = new Blob([state.activeQrSvg], { type: 'image/svg+xml;charset=utf-8' });
    downloadBlob(blob, `short-link-${state.activeQrLink.slug}.svg`);
  });

  btnQrDownloadPng.addEventListener('click', async () => {
    if (!state.activeQrLink) return;
    try {
      const dataUrl = await QRCode.toDataURL(shortUrlFor(state.activeQrLink.slug), {
        width: 1024,
        margin: 2,
        color: { dark: '#111111', light: '#FFFFFF' },
      });
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      downloadBlob(blob, `short-link-${state.activeQrLink.slug}.png`);
    } catch {
      showToast('Gagal mengunduh PNG.', true);
    }
  });

  function renderBarList(container, items, total) {
    container.textContent = '';
    if (items.length === 0) {
      const p = document.createElement('p');
      p.className = 'muted-empty';
      p.textContent = 'Belum ada data klik.';
      container.appendChild(p);
      return;
    }

    for (const [label, count] of items) {
      const pct = total > 0 ? Math.round((count / total) * 100) : 0;
      const item = document.createElement('div');
      item.className = 'bar-item';

      const row = document.createElement('div');
      row.className = 'bar-label-row';
      const labelEl = document.createElement('span');
      labelEl.className = 'bar-label';
      labelEl.textContent = label;
      const countEl = document.createElement('span');
      countEl.className = 'bar-count';
      countEl.textContent = `${count} (${pct}%)`;
      row.appendChild(labelEl);
      row.appendChild(countEl);

      const track = document.createElement('div');
      track.className = 'bar-track';
      const fill = document.createElement('div');
      fill.className = 'bar-fill';
      fill.style.width = `${Math.max(4, pct)}%`;
      track.appendChild(fill);

      item.appendChild(row);
      item.appendChild(track);
      container.appendChild(item);
    }
  }

  function openAnalyticsModal(link, customEvents = null) {
    const status = getLinkStatus(link);
    analyticsSubtitle.textContent = displayShortUrl(link.slug);
    analyticsTotalClicks.textContent = (Number(link.clickCount) || 0).toLocaleString('id-ID');
    analyticsLastClicked.textContent = formatDateTime(link.lastClickedAt);
    analyticsStatusBadge.className = `status-badge ${status.cls}`;
    analyticsStatusBadge.textContent = status.label;

    const sourceEvents = Array.isArray(customEvents)
      ? customEvents
      : state.clickEvents.filter((ev) => ev.slug === link.slug);
    const events = [...sourceEvents].sort(
      (a, b) => timestampMillis(b.clickedAt) - timestampMillis(a.clickedAt)
    );

    const deviceMap = new Map();
    const refMap = new Map();
    const deviceLabels = {
      mobile: 'Seluler',
      desktop: 'Desktop',
      tablet: 'Tablet',
      bot: 'Bot / Pratinjau',
    };

    for (const ev of events) {
      const devKey = deviceLabels[ev.device] || 'Desktop';
      deviceMap.set(devKey, (deviceMap.get(devKey) || 0) + 1);
      const refKey = ev.referrer || 'Direct';
      refMap.set(refKey, (refMap.get(refKey) || 0) + 1);
    }

    const deviceItems = Array.from(deviceMap.entries()).sort((a, b) => b[1] - a[1]);
    const refItems = Array.from(refMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);

    renderBarList(analyticsDevices, deviceItems, events.length);
    renderBarList(analyticsReferrers, refItems, events.length);

    analyticsTimeline.textContent = '';
    const recent = events.slice(0, 15);
    if (recent.length === 0) {
      const p = document.createElement('p');
      p.className = 'muted-empty';
      p.textContent = 'Belum ada riwayat klik untuk tautan ini.';
      analyticsTimeline.appendChild(p);
    } else {
      for (const ev of recent) {
        const row = document.createElement('div');
        row.className = 'timeline-row';

        const left = document.createElement('div');
        left.className = 'timeline-left';
        const tag = document.createElement('span');
        tag.className = 'device-tag';
        tag.textContent = deviceLabels[ev.device] || 'Desktop';
        const refEl = document.createElement('span');
        refEl.className = 'timeline-ref';
        refEl.textContent = ev.referrer || 'Direct';
        left.appendChild(tag);
        left.appendChild(refEl);

        const timeEl = document.createElement('span');
        timeEl.className = 'timeline-time';
        timeEl.textContent = formatDateTime(ev.clickedAt);

        row.appendChild(left);
        row.appendChild(timeEl);
        analyticsTimeline.appendChild(row);
      }
    }

    openModal(modalAnalytics, 'Analitik');
  }

  function openEditModal(link, mode = 'user') {
    state.editMode = mode;
    state.activeEditSlug = link.slug;
    editSlugDisplay.value = displayShortUrl(link.slug);
    editTargetUrl.value = link.targetUrl;
    editTitle.value = link.title || '';
    editExpires.value = toDateInputValue(link.expiresAt);
    editActive.checked = Boolean(link.isActive);
    setInlineError(editError, '');
    openModal(modalEdit, 'Edit Tautan');
  }

  function openDeleteModal(link, mode = 'user') {
    state.deleteMode = mode;
    state.activeDeleteSlug = link.slug;
    deleteSlugLabel.textContent = `/${link.slug}`;
    setInlineError(deleteError, '');
    openModal(modalDelete, 'Hapus Tautan');
  }

  adminCtrl = createAdminController({
    state,
    getAuthToken: async () => (state.user ? state.user.getIdToken() : ''),
    signInWithGoogle,
    navigateTo,
    openModal,
    closeModal,
    openQrModal,
    openAnalyticsModal,
    openEditModal,
    openDeleteModal,
    copyToClipboard,
    showToast,
    setInlineError,
    shortUrlFor,
    displayShortUrl,
    formatDateShort,
    formatDateTime,
    getLinkStatus,
    isLinkExpired,
    fallbackTitle,
  });

  adminCtrl.modals.forEach((modal) => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal(modal);
    });
  });

  btnClearEditExpires.addEventListener('click', () => {
    editExpires.value = '';
  });

  editForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.activeEditSlug) return;
    setInlineError(editError, '');

    const { url: targetUrl, error: urlErr } = normalizeTargetUrl(editTargetUrl.value);
    if (urlErr) {
      setInlineError(editError, urlErr);
      editTargetUrl.focus();
      return;
    }

    btnSaveEdit.disabled = true;
    btnSaveEdit.textContent = 'Menyimpan...';
    const slug = state.activeEditSlug;
    const isAdminEdit = state.editMode === 'admin';
    try {
      if (isAdminEdit) {
        const parsedExpiry = parseExpiryDate(editExpires.value);
        await adminCtrl.saveEditedLink(slug, {
          targetUrl,
          title: editTitle.value.trim().slice(0, 120),
          isActive: Boolean(editActive.checked),
          expiresAtMs: parsedExpiry ? parsedExpiry.toMillis() : null,
        });
        closeModal(modalEdit);
        showToast('Tautan berhasil diperbarui oleh admin.');
      } else {
        await updateDoc(doc(db, 'links', slug), {
          targetUrl,
          title: editTitle.value.trim().slice(0, 120),
          isActive: Boolean(editActive.checked),
          expiresAt: parseExpiryDate(editExpires.value),
          updatedAt: serverTimestamp(),
        });
        closeModal(modalEdit);
        showToast('Perubahan tautan tersimpan.');
      }
    } catch (err) {
      if (isAdminEdit) {
        setInlineError(editError, err.message || 'Gagal menyimpan perubahan. Silakan coba lagi.');
      } else {
        try {
          handleFirestoreError(err, OperationType.UPDATE, `links/${slug}`);
        } catch {
          setInlineError(editError, 'Gagal menyimpan perubahan. Silakan coba lagi.');
        }
      }
    } finally {
      btnSaveEdit.disabled = false;
      btnSaveEdit.textContent = 'Simpan Perubahan';
    }
  });

  btnConfirmDelete.addEventListener('click', async () => {
    if (!state.activeDeleteSlug) return;
    setInlineError(deleteError, '');
    btnConfirmDelete.disabled = true;
    const slug = state.activeDeleteSlug;
    const isAdminDelete = state.deleteMode === 'admin';
    try {
      if (isAdminDelete) {
        await adminCtrl.deleteLink(slug);
        if (state.lastCreatedLink?.slug === slug) {
          resultCard.classList.add('hidden');
          state.lastCreatedLink = null;
        }
        closeModal(modalDelete);
        showToast('Tautan berhasil dihapus oleh admin.');
      } else {
        await deleteDoc(doc(db, 'links', slug));
        if (state.lastCreatedLink?.slug === slug) {
          resultCard.classList.add('hidden');
          state.lastCreatedLink = null;
        }
        closeModal(modalDelete);
        showToast('Tautan berhasil dihapus.');
      }
    } catch (err) {
      if (isAdminDelete) {
        setInlineError(deleteError, err.message || 'Gagal menghapus tautan. Silakan coba lagi.');
      } else {
        try {
          handleFirestoreError(err, OperationType.DELETE, `links/${slug}`);
        } catch {
          setInlineError(deleteError, 'Gagal menghapus tautan. Silakan coba lagi.');
        }
      }
    } finally {
      btnConfirmDelete.disabled = false;
    }
  });

  // Event wiring
  shortenForm.addEventListener('submit', createShortLink);
  btnRandomSlug.addEventListener('click', () => {
    inputSlug.value = generateRandomSlug(6);
    setInlineError(formError, '');
  });
  btnEmptySignin.addEventListener('click', () => signInWithGoogle());
  btnResultCopy.addEventListener('click', () => {
    if (state.lastCreatedLink) copyToClipboard(shortUrlFor(state.lastCreatedLink.slug));
  });
  btnResultQr.addEventListener('click', () => {
    if (state.lastCreatedLink) openQrModal(state.lastCreatedLink);
  });
  inputSearch.addEventListener('input', () => {
    state.search = inputSearch.value;
    renderLinks();
  });
  filterTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      state.filter = tab.dataset.filter;
      filterTabs.forEach((t) => {
        const active = t === tab;
        t.classList.toggle('active', active);
        t.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      restoreActiveFilterLabel();
      renderLinks();
    });
  });
  btnResetFilter.addEventListener('click', () => {
    state.search = '';
    state.filter = 'all';
    inputSearch.value = '';
    filterTabs.forEach((t) => {
      const active = t.dataset.filter === 'all';
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    restoreActiveFilterLabel();
    renderLinks();
  });

  createQrGeneratorController({
    showToast,
    setInlineError,
    copyToClipboard,
    onRequestShorten: (rawUrl) => {
      navigateTo('home');
      if (rawUrl && inputTargetUrl) {
        inputTargetUrl.value = rawUrl;
        inputTargetUrl.focus();
        showToast('URL disalin ke formulir pemendek tautan.');
      }
    },
  });

  if (brandLink) {
    brandLink.addEventListener('click', (e) => {
      if (state.route !== 'home') {
        e.preventDefault();
        navigateTo('home');
      }
    });
  }

  appSwitcherTabs.forEach((tab) => {
    tab.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      navigateTo(tab.dataset.appRoute);
    });
  });

  if (btnNavAdmin) {
    btnNavAdmin.addEventListener('click', () => {
      navigateTo(state.route === 'admin' ? 'home' : 'admin');
    });
  }

  if (btnDismissSuspended && suspendedNotice) {
    btnDismissSuspended.addEventListener('click', () => {
      suspendedNotice.classList.add('hidden');
    });
  }

  window.addEventListener('popstate', () => {
    navigateTo(detectRoute(), { push: false });
  });

  syncAppSwitcher(state.route);
  if (state.route === 'admin') {
    restoreActiveFilterLabel();
    adminCtrl.renderGate();
  } else if (state.route === 'qr') {
    restoreActiveFilterLabel();
  }

  // Persistent auth & account menu wiring
  if (btnSignIn) {
    btnSignIn.addEventListener('click', () => signInWithGoogle());
  }
  if (btnAccountMenu) {
    btnAccountMenu.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleAccountDropdown();
    });
  }
  if (btnLogout) {
    btnLogout.addEventListener('click', async () => {
      closeAccountDropdown();
      state.isAdmin = false;
      state.sessionSynced = false;
      saveAuthUiHint(null, false);
      document.documentElement.setAttribute('data-auth-hint', 'out');
      document.documentElement.setAttribute('data-admin-hint', 'no');
      adminCtrl.reset();
      await signOut(auth);
      resultCard.classList.add('hidden');
      adminCtrl.renderGate();
      showToast('Anda telah logout.');
    });
  }

  function startUserListeners(user) {
    const linksQuery = query(
      collection(db, 'links'),
      where('ownerId', '==', user.uid),
      limit(100)
    );
    state.unsubLinks = onSnapshot(
      linksQuery,
      (snap) => {
        const items = snap.docs.map((d) => d.data());
        items.sort((a, b) => timestampMillis(b.createdAt) - timestampMillis(a.createdAt));
        state.links = items;
        renderLinks();
      },
      (err) => {
        setInlineError(linksError, 'Gagal memuat daftar tautan Anda.');
        handleFirestoreError(err, OperationType.LIST, 'links');
      }
    );

    const eventsQuery = query(
      collection(db, 'clickEvents'),
      where('ownerId', '==', user.uid),
      limit(200)
    );
    state.unsubEvents = onSnapshot(
      eventsQuery,
      (snap) => {
        const items = snap.docs.map((d) => d.data());
        items.sort((a, b) => timestampMillis(b.clickedAt) - timestampMillis(a.clickedAt));
        state.clickEvents = items;
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'clickEvents');
      }
    );
  }

  async function syncUserSession(user) {
    let data = null;
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/session/sync', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: 'no-store',
      });
      if (res.ok) {
        data = await res.json();
      }
    } catch {
      data = null;
    }

    if (state.user?.uid !== user.uid) return;

    if (data && data.isSuspended === true) {
      clearListeners();
      state.isAdmin = false;
      state.sessionSynced = true;
      state.links = [];
      state.clickEvents = [];
      saveAuthUiHint(null, false);
      document.documentElement.setAttribute('data-auth-hint', 'out');
      document.documentElement.setAttribute('data-admin-hint', 'no');
      if (suspendedNoticeText) {
        suspendedNoticeText.textContent =
          data.suspendedReason ||
          'Akun Anda sedang ditangguhkan oleh administrator. Hubungi administrator jika Anda merasa ini keliru.';
      }
      if (suspendedNotice) suspendedNotice.classList.remove('hidden');
      resultCard.classList.add('hidden');
      if (state.route === 'admin') {
        navigateTo('home');
      }
      await signOut(auth);
      return;
    }

    if (suspendedNotice) suspendedNotice.classList.add('hidden');
    state.isAdmin = Boolean(data?.isAdmin);
    state.sessionSynced = true;
    saveAuthUiHint(user, state.isAdmin);
    adminCtrl.renderGate();

    if (state.route === 'admin' && state.isAdmin) {
      adminCtrl.loadOverview();
    }

    fetchPublicStats();
    startUserListeners(user);
  }

  onAuthStateChanged(auth, (user) => {
    clearListeners();
    state.authResolved = true;
    state.user = user;
    state.links = [];
    state.clickEvents = [];
    setInlineError(linksError, '');

    if (!user) {
      state.isAdmin = false;
      state.sessionSynced = false;
      document.documentElement.setAttribute('data-admin-hint', 'no');
      renderAuthArea(null);
      renderLinks();
      adminCtrl.reset();
      adminCtrl.renderGate();
      return;
    }

    state.sessionSynced = false;
    renderAuthArea(user);
    renderLinks();
    adminCtrl.renderGate();
    syncUserSession(user);
  });

  // Load footer stats and record a privacy-friendly public visit (no raw IP stored)
  trackPublicVisitAndLoadStats();

  // PWA Service Worker registration
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((err) => {
        console.warn('Service worker registration skipped:', err?.message || err);
      });
    });
  }

  // PWA Install Prompt banner
  const pwaBanner = document.getElementById('pwa-install-banner');
  const btnPwaInstall = document.getElementById('btn-pwa-install');
  const btnPwaDismiss = document.getElementById('btn-pwa-dismiss');
  let deferredInstallPrompt = null;

  function isStandaloneMode() {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true
    );
  }

  function wasPwaDismissed() {
    try {
      return sessionStorage.getItem('pwa_banner_dismissed') === '1';
    } catch {
      return false;
    }
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    if (isStandaloneMode() || wasPwaDismissed()) return;
    deferredInstallPrompt = e;
    if (pwaBanner) pwaBanner.classList.remove('hidden');
  });

  if (btnPwaInstall) {
    btnPwaInstall.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      btnPwaInstall.disabled = true;
      try {
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
      } finally {
        deferredInstallPrompt = null;
        btnPwaInstall.disabled = false;
        if (pwaBanner) pwaBanner.classList.add('hidden');
      }
    });
  }

  if (btnPwaDismiss) {
    btnPwaDismiss.addEventListener('click', () => {
      try {
        sessionStorage.setItem('pwa_banner_dismissed', '1');
      } catch {
        // ignore storage errors
      }
      if (pwaBanner) pwaBanner.classList.add('hidden');
    });
  }

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    if (pwaBanner) pwaBanner.classList.add('hidden');
    showToast('Short Link berhasil dipasang!');
  });
}
