export function createAdminController({
  state,
  getAuthToken,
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
}) {
  const adminState = {
    loaded: false,
    loading: false,
    tab: 'users',
    stats: null,
    dailyVisits: [],
    users: [],
    links: [],
    userSearch: '',
    userFilter: 'all',
    linkSearch: '',
    linkFilter: 'all',
    ownerFilterUid: '',
    pendingStatusUser: null,
    pendingDeleteUser: null,
  };

  // DOM refs
  const adminGateLoading = document.getElementById('admin-gate-loading');
  const adminGateSignin = document.getElementById('admin-gate-signin');
  const adminGateDenied = document.getElementById('admin-gate-denied');
  const adminPanel = document.getElementById('admin-panel');
  const btnAdminSignin = document.getElementById('btn-admin-signin');
  const btnAdminRefresh = document.getElementById('btn-admin-refresh');
  const adminError = document.getElementById('admin-error');

  const statVisitors = document.getElementById('admin-stat-visitors');
  const statVisitorsSub = document.getElementById('admin-stat-visitors-sub');
  const statTodayVisits = document.getElementById('admin-stat-today-visits');
  const statTodayVisitsSub = document.getElementById('admin-stat-today-visits-sub');
  const statUsers = document.getElementById('admin-stat-users');
  const statUsersSub = document.getElementById('admin-stat-users-sub');
  const statLinks = document.getElementById('admin-stat-links');
  const statLinksSub = document.getElementById('admin-stat-links-sub');
  const statClicks = document.getElementById('admin-stat-clicks');
  const statClicksSub = document.getElementById('admin-stat-clicks-sub');
  const statActive = document.getElementById('admin-stat-active');
  const statActiveSub = document.getElementById('admin-stat-active-sub');

  const tabButtons = Array.from(document.querySelectorAll('[data-admin-tab]'));
  const tabUsersCount = document.getElementById('admin-tab-users-count');
  const tabLinksCount = document.getElementById('admin-tab-links-count');
  const panelUsers = document.getElementById('admin-panel-users');
  const panelLinks = document.getElementById('admin-panel-links');
  const panelTraffic = document.getElementById('admin-panel-traffic');
  const trafficLastVisit = document.getElementById('admin-traffic-last-visit');
  const trafficBars = document.getElementById('admin-traffic-bars');

  const usersSearch = document.getElementById('admin-users-search');
  const userFilterBtns = Array.from(document.querySelectorAll('[data-admin-user-filter]'));
  const usersList = document.getElementById('admin-users-list');
  const usersEmpty = document.getElementById('admin-users-empty');

  const ownerFilterBar = document.getElementById('admin-owner-filter-bar');
  const ownerFilterLabel = document.getElementById('admin-owner-filter-label');
  const btnClearOwnerFilter = document.getElementById('btn-clear-owner-filter');
  const linksSearch = document.getElementById('admin-links-search');
  const linkFilterBtns = Array.from(document.querySelectorAll('[data-admin-link-filter]'));
  const linksList = document.getElementById('admin-links-list');
  const linksEmpty = document.getElementById('admin-links-empty');

  // Admin moderation modals
  const modalUserStatus = document.getElementById('modal-admin-user-status');
  const statusModalTitle = document.getElementById('admin-status-modal-title');
  const statusUserLabel = document.getElementById('admin-status-user-label');
  const statusReasonGroup = document.getElementById('admin-status-reason-group');
  const suspendReasonInput = document.getElementById('admin-suspend-reason');
  const statusCascadeLinks = document.getElementById('admin-status-cascade-links');
  const statusCascadeLabel = document.getElementById('admin-status-cascade-label');
  const statusError = document.getElementById('admin-status-error');
  const btnConfirmStatus = document.getElementById('btn-confirm-admin-status');

  const modalDeleteUser = document.getElementById('modal-admin-delete-user');
  const deleteUserLabel = document.getElementById('admin-delete-user-label');
  const deleteUserStats = document.getElementById('admin-delete-user-stats');
  const deleteBlockReentry = document.getElementById('admin-delete-block-reentry');
  const deleteReasonGroup = document.getElementById('admin-delete-reason-group');
  const deleteReasonInput = document.getElementById('admin-delete-reason');
  const deleteError = document.getElementById('admin-delete-error');
  const btnConfirmDeleteUser = document.getElementById('btn-confirm-admin-delete-user');

  function makeSvg(paths, viewBox = '0 0 24 24') {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (const def of paths) {
      const el = document.createElementNS(ns, def.tag);
      for (const [k, v] of Object.entries(def.attrs)) {
        el.setAttribute(k, v);
      }
      svg.appendChild(el);
    }
    return svg;
  }

  function makeActionBtn(label, svgPaths, cls = '') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = cls ? `action-btn ${cls}` : 'action-btn';
    btn.appendChild(makeSvg(svgPaths));
    const span = document.createElement('span');
    span.textContent = label;
    btn.appendChild(span);
    return btn;
  }

  function userDisplayTitle(user) {
    if (!user) return 'Pengguna';
    if (user.displayName) return user.displayName;
    if (user.email) return user.email;
    return `Pengguna ${String(user.uid || '').slice(0, 8)}`;
  }

  async function adminFetch(path, options = {}) {
    const token = await getAuthToken();
    if (!token) {
      throw new Error('Sesi masuk tidak tersedia. Silakan login kembali.');
    }
    const headers = {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    };
    const res = await fetch(path, {
      method: options.method || 'GET',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      cache: 'no-store',
    });
    let payload = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
    if (!res.ok) {
      throw new Error(payload?.error || `Permintaan gagal (${res.status}).`);
    }
    return payload;
  }

  function formatDayShort(dateKey) {
    if (!dateKey || typeof dateKey !== 'string') return '—';
    const [y, m, d] = dateKey.split('-').map(Number);
    if (!y || !m || !d) return dateKey;
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      timeZone: 'Asia/Jakarta',
    }).format(dt);
  }

  function renderTraffic() {
    if (!trafficBars) return;
    const s = adminState.stats;
    if (trafficLastVisit) {
      trafficLastVisit.textContent = s?.lastVisitAtMs
        ? `Kunjungan terakhir: ${formatDateTime(s.lastVisitAtMs)}`
        : 'Kunjungan terakhir: Belum ada';
    }

    const items = Array.isArray(adminState.dailyVisits) ? adminState.dailyVisits : [];
    trafficBars.textContent = '';

    if (items.length === 0) {
      const p = document.createElement('p');
      p.className = 'muted-empty';
      p.textContent = 'Belum ada data kunjungan tercatat.';
      trafficBars.appendChild(p);
      return;
    }

    const maxViews = Math.max(1, ...items.map((d) => Number(d.pageViews) || 0));
    const fmt = (n) => Number(n || 0).toLocaleString('id-ID');

    items.forEach((day, idx) => {
      const isToday = idx === items.length - 1;
      const views = Number(day.pageViews) || 0;
      const unique = Number(day.uniqueVisitors) || 0;
      const newUsers = Number(day.newUsers) || 0;
      const pct = views > 0 ? Math.max(4, Math.round((views / maxViews) * 100)) : 0;

      const row = document.createElement('div');
      row.className = 'bar-item';

      const labelRow = document.createElement('div');
      labelRow.className = 'bar-label-row';

      const label = document.createElement('span');
      label.className = 'bar-label';
      label.textContent = isToday
        ? `${formatDayShort(day.date)} (Hari ini)`
        : formatDayShort(day.date);

      const metaWrap = document.createElement('span');
      metaWrap.className = 'traffic-day-meta';

      if (newUsers > 0) {
        const badge = document.createElement('span');
        badge.className = 'traffic-new-users';
        badge.textContent = `+${fmt(newUsers)} user`;
        metaWrap.appendChild(badge);
      }

      const count = document.createElement('span');
      count.className = 'bar-count';
      count.textContent = `${fmt(unique)} unik · ${fmt(views)} kunjungan`;
      metaWrap.appendChild(count);

      labelRow.append(label, metaWrap);

      const track = document.createElement('div');
      track.className = 'bar-track';
      const fill = document.createElement('div');
      fill.className = 'bar-fill';
      fill.style.width = `${pct}%`;
      track.appendChild(fill);

      row.append(labelRow, track);
      trafficBars.appendChild(row);
    });
  }

  function renderStats() {
    const s = adminState.stats || {
      totalUsers: adminState.users.length,
      activeUsers: adminState.users.filter((u) => !u.isSuspended).length,
      suspendedUsers: adminState.users.filter((u) => u.isSuspended).length,
      totalLinks: adminState.links.length,
      activeLinks: adminState.links.filter((l) => l.isActive && !isLinkExpired({ expiresAt: l.expiresAtMs })).length,
      inactiveLinks: adminState.links.filter((l) => !l.isActive).length,
      expiredLinks: adminState.links.filter((l) => l.isActive && isLinkExpired({ expiresAt: l.expiresAtMs })).length,
      totalClicks: adminState.links.reduce((acc, l) => acc + (Number(l.clickCount) || 0), 0),
      uniqueVisitors: 0,
      totalPageViews: 0,
      todayVisitors: 0,
      todayPageViews: 0,
      todayNewUsers: 0,
    };

    const fmt = (n) => Number(n || 0).toLocaleString('id-ID');
    if (statVisitors) statVisitors.textContent = fmt(s.uniqueVisitors);
    if (statVisitorsSub) statVisitorsSub.textContent = `${fmt(s.todayVisitors)} hari ini · ${fmt(s.totalPageViews)} kunjungan`;
    if (statTodayVisits) statTodayVisits.textContent = fmt(s.todayPageViews);
    if (statTodayVisitsSub) statTodayVisitsSub.textContent = `${fmt(s.todayVisitors)} unik · ${fmt(s.todayNewUsers)} user baru`;
    if (statUsers) statUsers.textContent = fmt(s.totalUsers);
    if (statUsersSub) statUsersSub.textContent = `${fmt(s.activeUsers)} aktif · ${fmt(s.suspendedUsers)} ditangguhkan`;
    if (statLinks) statLinks.textContent = fmt(s.totalLinks);
    if (statLinksSub) statLinksSub.textContent = `${fmt(s.inactiveLinks)} nonaktif · ${fmt(s.expiredLinks)} kedaluwarsa`;
    if (statClicks) statClicks.textContent = fmt(s.totalClicks);
    if (statClicksSub) statClicksSub.textContent = 'Akumulasi seluruh tautan';
    if (statActive) statActive.textContent = fmt(s.activeLinks);
    if (statActiveSub) statActiveSub.textContent = 'Siap diakses pengunjung';
    if (tabUsersCount) tabUsersCount.textContent = fmt(adminState.users.length);
    if (tabLinksCount) tabLinksCount.textContent = fmt(adminState.links.length);
  }

  function renderGate() {
    if (!adminGateLoading || !adminGateSignin || !adminGateDenied || !adminPanel) return;

    adminGateLoading.classList.add('hidden');
    adminGateSignin.classList.add('hidden');
    adminGateDenied.classList.add('hidden');
    adminPanel.classList.add('hidden');

    if (!state.authResolved) {
      adminGateLoading.classList.remove('hidden');
      return;
    }

    if (!state.user) {
      adminGateSignin.classList.remove('hidden');
      return;
    }

    if (!state.sessionSynced) {
      adminGateLoading.classList.remove('hidden');
      return;
    }

    if (!state.isAdmin) {
      adminGateDenied.classList.remove('hidden');
      return;
    }

    adminPanel.classList.remove('hidden');
  }

  function setTab(tab) {
    adminState.tab = tab === 'links' ? 'links' : tab === 'traffic' ? 'traffic' : 'users';
    tabButtons.forEach((btn) => {
      const active = btn.dataset.adminTab === adminState.tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    if (panelUsers) panelUsers.classList.toggle('hidden', adminState.tab !== 'users');
    if (panelLinks) panelLinks.classList.toggle('hidden', adminState.tab !== 'links');
    if (panelTraffic) panelTraffic.classList.toggle('hidden', adminState.tab !== 'traffic');
  }

  function openUserStatusModal(user) {
    adminState.pendingStatusUser = user;
    const suspending = !user.isSuspended;
    const title = suspending ? 'Tangguhkan pengguna ini?' : 'Aktifkan kembali pengguna ini?';
    if (statusModalTitle) statusModalTitle.textContent = title;
    if (statusUserLabel) {
      const label = user.email ? `${userDisplayTitle(user)} (${user.email})` : userDisplayTitle(user);
      statusUserLabel.textContent = suspending
        ? `Akun ${label} tidak akan bisa login atau membuat/mengubah tautan hingga diaktifkan kembali.`
        : `Akun ${label} akan kembali diizinkan login dan mengelola tautannya.`;
    }
    if (statusReasonGroup) statusReasonGroup.classList.toggle('hidden', !suspending);
    if (suspendReasonInput) suspendReasonInput.value = suspending ? user.suspendedReason || '' : '';
    if (statusCascadeLinks) statusCascadeLinks.checked = suspending;
    if (statusCascadeLabel) {
      statusCascadeLabel.textContent = suspending
        ? 'Sekaligus nonaktifkan semua tautan aktif milik pengguna ini'
        : 'Sekaligus aktifkan kembali semua tautan nonaktif milik pengguna ini';
    }
    if (btnConfirmStatus) {
      btnConfirmStatus.textContent = suspending ? 'Tangguhkan Akun' : 'Aktifkan Akun';
      btnConfirmStatus.className = suspending ? 'btn btn-danger' : 'btn btn-primary';
    }
    setInlineError(statusError, '');
    openModal(modalUserStatus, suspending ? 'Moderasi' : 'Moderasi');
  }

  function openDeleteUserModal(user) {
    adminState.pendingDeleteUser = user;
    const label = user.email ? `${userDisplayTitle(user)} (${user.email})` : userDisplayTitle(user);
    if (deleteUserLabel) deleteUserLabel.textContent = label;
    if (deleteUserStats) {
      deleteUserStats.textContent = `Akan menghapus permanen ${user.linkCount || 0} tautan (${(user.totalClicks || 0).toLocaleString('id-ID')} klik) beserta seluruh riwayat klik milik pengguna ini.`;
    }
    if (deleteBlockReentry) deleteBlockReentry.checked = false;
    if (deleteReasonGroup) deleteReasonGroup.classList.add('hidden');
    if (deleteReasonInput) deleteReasonInput.value = '';
    setInlineError(deleteError, '');
    openModal(modalDeleteUser, 'Moderasi');
  }

  function renderUsers() {
    if (!usersList || !usersEmpty) return;
    const q = adminState.userSearch.trim().toLowerCase();

    const filtered = adminState.users.filter((u) => {
      if (adminState.userFilter === 'active' && u.isSuspended) return false;
      if (adminState.userFilter === 'suspended' && !u.isSuspended) return false;
      if (adminState.userFilter === 'admin' && !u.isAdmin) return false;
      if (!q) return true;
      return (
        String(u.displayName || '').toLowerCase().includes(q) ||
        String(u.email || '').toLowerCase().includes(q) ||
        String(u.uid || '').toLowerCase().includes(q)
      );
    });

    usersList.textContent = '';
    usersEmpty.classList.toggle('hidden', filtered.length > 0);

    for (const user of filtered) {
      const card = document.createElement('article');
      card.className = 'admin-user-card';

      const main = document.createElement('div');
      main.className = 'admin-user-main';

      const avatar = document.createElement('div');
      avatar.className = 'admin-user-avatar';
      const initial = (userDisplayTitle(user).trim().slice(0, 1) || 'U').toUpperCase();
      if (user.photoURL) {
        const img = document.createElement('img');
        img.src = user.photoURL;
        img.alt = userDisplayTitle(user);
        img.referrerPolicy = 'no-referrer';
        img.onerror = () => {
          img.remove();
          avatar.textContent = initial;
        };
        avatar.appendChild(img);
      } else {
        avatar.textContent = initial;
      }

      const identity = document.createElement('div');
      identity.className = 'admin-user-identity';

      const nameRow = document.createElement('div');
      nameRow.className = 'admin-user-name-row';

      const nameEl = document.createElement('h3');
      nameEl.className = 'admin-user-name';
      nameEl.textContent = userDisplayTitle(user);
      nameRow.appendChild(nameEl);

      if (user.isAdmin) {
        const adminBadge = document.createElement('span');
        adminBadge.className = 'status-badge badge-admin';
        adminBadge.textContent = user.isSelf ? 'Super Admin · Anda' : 'Super Admin';
        nameRow.appendChild(adminBadge);
      }

      const statusBadge = document.createElement('span');
      statusBadge.className = user.isSuspended
        ? 'status-badge status-suspended'
        : 'status-badge status-active';
      statusBadge.textContent = user.isSuspended ? 'Ditangguhkan' : 'Aktif';
      nameRow.appendChild(statusBadge);

      if (!user.synced) {
        const legacyBadge = document.createElement('span');
        legacyBadge.className = 'status-badge badge-unsynced';
        legacyBadge.textContent = 'Belum Sinkron';
        nameRow.appendChild(legacyBadge);
      }

      identity.appendChild(nameRow);

      const emailEl = document.createElement('p');
      emailEl.className = 'admin-user-email';
      emailEl.textContent = user.email || 'Email tersedia setelah pengguna login kembali';
      identity.appendChild(emailEl);

      const uidEl = document.createElement('p');
      uidEl.className = 'admin-user-uid';
      uidEl.textContent = `UID: ${user.uid}`;
      identity.appendChild(uidEl);

      if (user.isSuspended && user.suspendedReason) {
        const reasonEl = document.createElement('p');
        reasonEl.className = 'admin-user-reason';
        reasonEl.textContent = `Alasan: ${user.suspendedReason}`;
        identity.appendChild(reasonEl);
      }

      main.append(avatar, identity);

      const footer = document.createElement('div');
      footer.className = 'admin-user-footer';

      const meta = document.createElement('div');
      meta.className = 'admin-user-meta';

      const linksCount = document.createElement('span');
      linksCount.textContent = `${user.linkCount || 0} tautan (${user.activeLinkCount || 0} aktif)`;
      const clicksCount = document.createElement('span');
      clicksCount.textContent = `${(user.totalClicks || 0).toLocaleString('id-ID')} klik`;
      const joined = document.createElement('span');
      joined.textContent = `Daftar: ${formatDateShort(user.createdAtMs)}`;
      const lastLogin = document.createElement('span');
      lastLogin.textContent = `Login terakhir: ${user.lastLoginAtMs ? formatDateTime(user.lastLoginAtMs) : '—'}`;
      meta.append(linksCount, clicksCount, joined, lastLogin);

      const actions = document.createElement('div');
      actions.className = 'admin-user-actions';

      const btnViewLinks = makeActionBtn('Lihat Tautan', [
        { tag: 'path', attrs: { d: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' } },
        { tag: 'path', attrs: { d: 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' } },
      ]);
      btnViewLinks.addEventListener('click', () => {
        adminState.ownerFilterUid = user.uid;
        adminState.linkFilter = 'all';
        linkFilterBtns.forEach((b) => {
          const active = b.dataset.adminLinkFilter === 'all';
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        setTab('links');
        renderLinks();
      });
      actions.appendChild(btnViewLinks);

      if (user.isAdmin) {
        const pill = document.createElement('span');
        pill.className = 'admin-protected-pill';
        pill.textContent = user.isSelf ? 'Akun Anda' : 'Dilindungi';
        actions.appendChild(pill);
      } else {
        const btnToggle = makeActionBtn(
          user.isSuspended ? 'Aktifkan' : 'Tangguhkan',
          user.isSuspended
            ? [{ tag: 'polyline', attrs: { points: '20 6 9 17 4 12' } }]
            : [
                { tag: 'circle', attrs: { cx: '12', cy: '12', r: '10' } },
                { tag: 'line', attrs: { x1: '4.93', y1: '4.93', x2: '19.07', y2: '19.07' } },
              ],
          user.isSuspended ? 'action-btn-success' : 'action-btn-warn'
        );
        btnToggle.addEventListener('click', () => openUserStatusModal(user));

        const btnDelete = makeActionBtn(
          'Hapus',
          [
            { tag: 'polyline', attrs: { points: '3 6 5 6 21 6' } },
            { tag: 'path', attrs: { d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' } },
            { tag: 'path', attrs: { d: 'M10 11v6' } },
            { tag: 'path', attrs: { d: 'M14 11v6' } },
          ],
          'action-btn-danger'
        );
        btnDelete.addEventListener('click', () => openDeleteUserModal(user));

        actions.append(btnToggle, btnDelete);
      }

      footer.append(meta, actions);
      card.append(main, footer);
      usersList.appendChild(card);
    }
  }

  function renderLinks() {
    if (!linksList || !linksEmpty) return;

    if (ownerFilterBar && ownerFilterLabel) {
      if (adminState.ownerFilterUid) {
        const owner = adminState.users.find((u) => u.uid === adminState.ownerFilterUid);
        const ownerText = owner
          ? owner.email || owner.displayName || owner.uid
          : adminState.ownerFilterUid;
        ownerFilterLabel.textContent = `Filter pemilik: ${ownerText}`;
        ownerFilterBar.classList.remove('hidden');
      } else {
        ownerFilterBar.classList.add('hidden');
      }
    }

    const q = adminState.linkSearch.trim().toLowerCase();
    const filtered = adminState.links.filter((link) => {
      if (adminState.ownerFilterUid && link.ownerId !== adminState.ownerFilterUid) {
        return false;
      }
      const status = getLinkStatus({
        isActive: link.isActive,
        expiresAt: link.expiresAtMs,
      });
      if (adminState.linkFilter !== 'all' && status.key !== adminState.linkFilter) {
        return false;
      }
      if (!q) return true;
      return (
        String(link.slug || '').toLowerCase().includes(q) ||
        String(link.title || '').toLowerCase().includes(q) ||
        String(link.targetUrl || '').toLowerCase().includes(q) ||
        String(link.ownerEmail || '').toLowerCase().includes(q) ||
        String(link.ownerName || '').toLowerCase().includes(q) ||
        String(link.ownerId || '').toLowerCase().includes(q)
      );
    });

    linksList.textContent = '';
    linksEmpty.classList.toggle('hidden', filtered.length > 0);

    for (const link of filtered) {
      const status = getLinkStatus({
        isActive: link.isActive,
        expiresAt: link.expiresAtMs,
      });

      const card = document.createElement('article');
      card.className = 'link-card';

      const top = document.createElement('div');
      top.className = 'link-card-top';

      const info = document.createElement('div');
      info.className = 'link-info';

      const titleRow = document.createElement('div');
      titleRow.className = 'link-title-row';

      const titleEl = document.createElement('h3');
      titleEl.className = 'link-title';
      titleEl.textContent = link.title || fallbackTitle(link.targetUrl);

      const badge = document.createElement('span');
      badge.className = `status-badge ${status.cls}`;
      badge.textContent = status.label;

      const ownerChip = document.createElement('button');
      ownerChip.type = 'button';
      ownerChip.className = link.ownerSuspended ? 'link-owner-chip is-suspended' : 'link-owner-chip';
      ownerChip.title = 'Filter tautan milik pengguna ini';
      ownerChip.textContent = link.ownerEmail || link.ownerName || `UID ${String(link.ownerId || '').slice(0, 8)}`;
      ownerChip.addEventListener('click', () => {
        adminState.ownerFilterUid = link.ownerId;
        renderLinks();
      });

      titleRow.append(titleEl, badge, ownerChip);

      const shortRow = document.createElement('div');
      shortRow.className = 'short-url-row';

      const shortLink = document.createElement('a');
      shortLink.className = 'short-url-link';
      shortLink.href = shortUrlFor(link.slug);
      shortLink.target = '_blank';
      shortLink.rel = 'noopener noreferrer';
      shortLink.textContent = displayShortUrl(link.slug);
      shortRow.appendChild(shortLink);

      const targetEl = document.createElement('p');
      targetEl.className = 'target-url-text';
      targetEl.title = link.targetUrl;
      targetEl.textContent = link.targetUrl;

      info.append(titleRow, shortRow, targetEl);

      const metrics = document.createElement('div');
      metrics.className = 'link-metrics';
      const pill = document.createElement('div');
      pill.className = 'click-pill';
      const clickNum = document.createElement('strong');
      clickNum.textContent = (Number(link.clickCount) || 0).toLocaleString('id-ID');
      const clickText = document.createElement('span');
      clickText.textContent = 'klik';
      pill.append(clickNum, clickText);
      metrics.appendChild(pill);

      top.append(info, metrics);

      const bottom = document.createElement('div');
      bottom.className = 'link-card-bottom';

      const dates = document.createElement('div');
      dates.className = 'link-meta-dates';
      const created = document.createElement('span');
      created.textContent = `Dibuat ${formatDateShort(link.createdAtMs)}`;
      dates.appendChild(created);
      if (link.expiresAtMs) {
        const exp = document.createElement('span');
        exp.textContent = `Kedaluwarsa ${formatDateShort(link.expiresAtMs)}`;
        dates.appendChild(exp);
      }

      const actions = document.createElement('div');
      actions.className = 'link-actions';

      const btnCopy = makeActionBtn('Salin', [
        { tag: 'rect', attrs: { x: '9', y: '9', width: '13', height: '13', rx: '2', ry: '2' } },
        { tag: 'path', attrs: { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' } },
      ]);
      btnCopy.addEventListener('click', () => copyToClipboard(shortUrlFor(link.slug)));

      const btnQr = makeActionBtn('QR', [
        { tag: 'rect', attrs: { x: '3', y: '3', width: '7', height: '7' } },
        { tag: 'rect', attrs: { x: '14', y: '3', width: '7', height: '7' } },
        { tag: 'rect', attrs: { x: '3', y: '14', width: '7', height: '7' } },
        { tag: 'rect', attrs: { x: '14', y: '14', width: '7', height: '7' } },
      ]);
      btnQr.addEventListener('click', () => openQrModal(link));

      const btnAnalytics = makeActionBtn('Analitik', [
        { tag: 'line', attrs: { x1: '18', y1: '20', x2: '18', y2: '10' } },
        { tag: 'line', attrs: { x1: '12', y1: '20', x2: '12', y2: '4' } },
        { tag: 'line', attrs: { x1: '6', y1: '20', x2: '6', y2: '14' } },
      ]);
      btnAnalytics.addEventListener('click', async () => {
        try {
          const data = await adminFetch(`/api/admin/links/${encodeURIComponent(link.slug)}/analytics`);
          const normalizedLink = {
            ...data.link,
            lastClickedAt: data.link.lastClickedAtMs,
            expiresAt: data.link.expiresAtMs,
            createdAt: data.link.createdAtMs,
          };
          const normalizedEvents = (data.events || []).map((ev) => ({
            ...ev,
            clickedAt: ev.clickedAtMs,
          }));
          openAnalyticsModal(normalizedLink, normalizedEvents);
        } catch (err) {
          showToast(err.message || 'Gagal memuat analitik tautan.', true);
        }
      });

      const btnToggle = makeActionBtn(
        link.isActive ? 'Nonaktifkan' : 'Aktifkan',
        link.isActive
          ? [
              { tag: 'rect', attrs: { x: '6', y: '4', width: '4', height: '16' } },
              { tag: 'rect', attrs: { x: '14', y: '4', width: '4', height: '16' } },
            ]
          : [{ tag: 'polygon', attrs: { points: '5 3 19 12 5 21 5 3' } }],
        link.isActive ? 'action-btn-warn' : 'action-btn-success'
      );
      btnToggle.addEventListener('click', async () => {
        btnToggle.disabled = true;
        try {
          await adminFetch(`/api/admin/links/${encodeURIComponent(link.slug)}`, {
            method: 'PATCH',
            body: { isActive: !link.isActive },
          });
          showToast(link.isActive ? 'Tautan dinonaktifkan oleh admin.' : 'Tautan diaktifkan kembali.');
          await loadOverview({ silent: true });
        } catch (err) {
          showToast(err.message || 'Gagal memperbarui status tautan.', true);
          btnToggle.disabled = false;
        }
      });

      const btnEdit = makeActionBtn('Edit', [
        { tag: 'path', attrs: { d: 'M12 20h9' } },
        { tag: 'path', attrs: { d: 'M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z' } },
      ]);
      btnEdit.addEventListener('click', () => {
        openEditModal(
          {
            ...link,
            expiresAt: link.expiresAtMs,
          },
          'admin'
        );
      });

      const btnDelete = makeActionBtn(
        'Hapus',
        [
          { tag: 'polyline', attrs: { points: '3 6 5 6 21 6' } },
          { tag: 'path', attrs: { d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' } },
          { tag: 'path', attrs: { d: 'M10 11v6' } },
          { tag: 'path', attrs: { d: 'M14 11v6' } },
        ],
        'action-btn-danger'
      );
      btnDelete.addEventListener('click', () => openDeleteModal(link, 'admin'));

      actions.append(btnCopy, btnQr, btnAnalytics, btnToggle, btnEdit, btnDelete);
      bottom.append(dates, actions);
      card.append(top, bottom);
      linksList.appendChild(card);
    }
  }

  async function loadOverview({ silent = false } = {}) {
    if (!state.user || !state.isAdmin || adminState.loading) return;
    adminState.loading = true;
    setInlineError(adminError, '');
    if (btnAdminRefresh && !silent) btnAdminRefresh.disabled = true;

    try {
      const data = await adminFetch('/api/admin/overview');
      adminState.stats = data.stats || null;
      adminState.dailyVisits = Array.isArray(data.dailyVisits) ? data.dailyVisits : [];
      adminState.users = Array.isArray(data.users) ? data.users : [];
      adminState.links = Array.isArray(data.links) ? data.links : [];
      adminState.loaded = true;
      renderStats();
      renderTraffic();
      renderUsers();
      renderLinks();
    } catch (err) {
      setInlineError(adminError, err.message || 'Gagal memuat data dashboard admin.');
    } finally {
      adminState.loading = false;
      if (btnAdminRefresh) btnAdminRefresh.disabled = false;
    }
  }

  async function saveEditedLink(slug, payload) {
    await adminFetch(`/api/admin/links/${encodeURIComponent(slug)}`, {
      method: 'PATCH',
      body: payload,
    });
    await loadOverview({ silent: true });
  }

  async function deleteLink(slug) {
    await adminFetch(`/api/admin/links/${encodeURIComponent(slug)}`, {
      method: 'DELETE',
    });
    await loadOverview({ silent: true });
  }

  function reset() {
    adminState.loaded = false;
    adminState.stats = null;
    adminState.dailyVisits = [];
    adminState.users = [];
    adminState.links = [];
    adminState.ownerFilterUid = '';
    renderStats();
    renderTraffic();
    renderUsers();
    renderLinks();
  }

  // Event listeners
  if (btnAdminSignin) {
    btnAdminSignin.addEventListener('click', () => signInWithGoogle());
  }

  if (btnAdminRefresh) {
    btnAdminRefresh.addEventListener('click', () => loadOverview());
  }

  document.querySelectorAll('[data-nav-home]').forEach((btn) => {
    btn.addEventListener('click', () => navigateTo('home'));
  });

  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => setTab(btn.dataset.adminTab));
  });

  if (usersSearch) {
    usersSearch.addEventListener('input', () => {
      adminState.userSearch = usersSearch.value;
      renderUsers();
    });
  }

  userFilterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      adminState.userFilter = btn.dataset.adminUserFilter;
      userFilterBtns.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      renderUsers();
    });
  });

  if (linksSearch) {
    linksSearch.addEventListener('input', () => {
      adminState.linkSearch = linksSearch.value;
      renderLinks();
    });
  }

  linkFilterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      adminState.linkFilter = btn.dataset.adminLinkFilter;
      linkFilterBtns.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      renderLinks();
    });
  });

  if (btnClearOwnerFilter) {
    btnClearOwnerFilter.addEventListener('click', () => {
      adminState.ownerFilterUid = '';
      renderLinks();
    });
  }

  if (deleteBlockReentry && deleteReasonGroup) {
    deleteBlockReentry.addEventListener('change', () => {
      deleteReasonGroup.classList.toggle('hidden', !deleteBlockReentry.checked);
    });
  }

  if (btnConfirmStatus) {
    btnConfirmStatus.addEventListener('click', async () => {
      const target = adminState.pendingStatusUser;
      if (!target) return;
      const suspending = !target.isSuspended;
      btnConfirmStatus.disabled = true;
      setInlineError(statusError, '');

      try {
        const res = await adminFetch(`/api/admin/users/${encodeURIComponent(target.uid)}/status`, {
          method: 'PATCH',
          body: {
            isSuspended: suspending,
            reason: suspending ? (suspendReasonInput?.value || '').trim() : '',
            disableLinks: suspending ? Boolean(statusCascadeLinks?.checked) : false,
            reactivateLinks: !suspending ? Boolean(statusCascadeLinks?.checked) : false,
          },
        });
        closeModal(modalUserStatus);
        adminState.pendingStatusUser = null;
        const extra = res.affectedLinks > 0 ? ` (${res.affectedLinks} tautan diperbarui)` : '';
        showToast(
          suspending
            ? `Pengguna ditangguhkan${extra}.`
            : `Pengguna diaktifkan kembali${extra}.`
        );
        await loadOverview({ silent: true });
      } catch (err) {
        setInlineError(statusError, err.message || 'Gagal memperbarui status pengguna.');
      } finally {
        btnConfirmStatus.disabled = false;
      }
    });
  }

  if (btnConfirmDeleteUser) {
    btnConfirmDeleteUser.addEventListener('click', async () => {
      const target = adminState.pendingDeleteUser;
      if (!target) return;
      btnConfirmDeleteUser.disabled = true;
      setInlineError(deleteError, '');

      try {
        const blockReentry = Boolean(deleteBlockReentry?.checked);
        const res = await adminFetch(`/api/admin/users/${encodeURIComponent(target.uid)}`, {
          method: 'DELETE',
          body: {
            blockReentry,
            reason: blockReentry ? (deleteReasonInput?.value || '').trim() : '',
          },
        });
        closeModal(modalDeleteUser);
        adminState.pendingDeleteUser = null;
        if (adminState.ownerFilterUid === target.uid) {
          adminState.ownerFilterUid = '';
        }
        showToast(
          res.blocked
            ? `Data dihapus (${res.deletedLinksCount} tautan) dan akun diblokir.`
            : `Pengguna dan ${res.deletedLinksCount} tautan berhasil dihapus.`
        );
        await loadOverview({ silent: true });
      } catch (err) {
        setInlineError(deleteError, err.message || 'Gagal menghapus pengguna.');
      } finally {
        btnConfirmDeleteUser.disabled = false;
      }
    });
  }

  return {
    renderGate,
    loadOverview,
    saveEditedLink,
    deleteLink,
    reset,
    modals: [modalUserStatus, modalDeleteUser].filter(Boolean),
  };
}
