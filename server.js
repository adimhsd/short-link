import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const configPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({ projectId: firebaseConfig.projectId });

const adminAuth = getAuth(adminApp);
const adminDb = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);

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

const ADMIN_EMAILS = new Set(
  String(process.env.ADMIN_EMAILS || '')
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
);

function isAdminEmail(email) {
  const normalized = String(email || '').trim().toLowerCase();
  return normalized.length > 0 && ADMIN_EMAILS.has(normalized);
}

function isAdminToken(decoded) {
  return decoded?.email_verified === true && isAdminEmail(decoded?.email);
}

function isValidUid(uid) {
  return typeof uid === 'string' && uid.length > 0 && uid.length <= 128 && !uid.includes('/');
}

function toMillis(ts) {
  if (!ts) return null;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  return null;
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const PUBLIC_STATS_TTL_MS = 60 * 1000;
const PAGE_VIEW_COOLDOWN_MS = 5 * 1000;
const UNIQUE_COOLDOWN_MS = 10 * 60 * 1000;

let publicStatsCache = { data: null, expiresAt: 0 };
const visitRateMap = new Map();
const uniqueRateMap = new Map();

function getWibDateKey(date = new Date()) {
  return new Date(date.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

function getRecentWibDateKeys(days = 7) {
  const keys = [];
  const nowMs = Date.now();
  for (let i = days - 1; i >= 0; i -= 1) {
    keys.push(getWibDateKey(new Date(nowMs - i * 86400000)));
  }
  return keys;
}

function invalidatePublicStatsCache() {
  publicStatsCache = { data: null, expiresAt: 0 };
}

function allowRateEvent(map, key, cooldownMs) {
  const now = Date.now();
  if (map.size > 2000) {
    for (const [k, ts] of map.entries()) {
      if (now - ts > cooldownMs) map.delete(k);
    }
    if (map.size > 2000) map.clear();
  }
  const prev = map.get(key) || 0;
  if (now - prev < cooldownMs) return false;
  map.set(key, now);
  return true;
}

async function getPublicStats({ bypassCache = false } = {}) {
  const now = Date.now();
  if (!bypassCache && publicStatsCache.data && now < publicStatsCache.expiresAt) {
    return publicStatsCache.data;
  }

  const [metricsSnap, usersSnap, linksSnap] = await Promise.all([
    adminDb.collection('siteMetrics').doc('global').get(),
    adminDb.collection('users').get(),
    adminDb.collection('links').select('ownerId').get(),
  ]);

  const ownerSet = new Set();
  for (const docSnap of usersSnap.docs) {
    ownerSet.add(docSnap.id);
  }
  for (const docSnap of linksSnap.docs) {
    const ownerId = docSnap.data()?.ownerId;
    if (typeof ownerId === 'string' && ownerId.length > 0) {
      ownerSet.add(ownerId);
    }
  }

  const data = {
    uniqueVisitors: Number(metricsSnap.data()?.uniqueVisitors) || 0,
    registeredUsers: ownerSet.size,
  };
  publicStatsCache = { data, expiresAt: now + PUBLIC_STATS_TTL_MS };
  return data;
}

function serializeLinkDoc(slug, data, ownerMeta = null) {
  const ownerId = typeof data?.ownerId === 'string' ? data.ownerId : '';
  return {
    slug,
    targetUrl: typeof data?.targetUrl === 'string' ? data.targetUrl : '',
    title: typeof data?.title === 'string' ? data.title : '',
    ownerId,
    ownerEmail: ownerMeta ? ownerMeta.email || '' : '',
    ownerName: ownerMeta ? ownerMeta.displayName || '' : '',
    ownerSuspended: ownerMeta ? Boolean(ownerMeta.isSuspended) : false,
    isActive: Boolean(data?.isActive),
    clickCount: Number(data?.clickCount) || 0,
    lastClickedAtMs: toMillis(data?.lastClickedAt),
    expiresAtMs: toMillis(data?.expiresAt),
    createdAtMs: toMillis(data?.createdAt),
    updatedAtMs: toMillis(data?.updatedAt),
  };
}

async function deleteDocsInBatches(docs) {
  for (let i = 0; i < docs.length; i += 400) {
    const batch = adminDb.batch();
    const chunk = docs.slice(i, i + 400);
    for (const docSnap of chunk) {
      batch.delete(docSnap.ref);
    }
    await batch.commit();
  }
}

async function updateDocsInBatches(docs, patch) {
  for (let i = 0; i < docs.length; i += 400) {
    const batch = adminDb.batch();
    const chunk = docs.slice(i, i + 400);
    for (const docSnap of chunk) {
      batch.update(docSnap.ref, patch);
    }
    await batch.commit();
  }
}

function extractBearerToken(req) {
  const authHeader = req.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return '';
  return authHeader.slice(7).trim();
}

async function verifyRequestUser(req, res) {
  const idToken = extractBearerToken(req);
  if (!idToken) {
    res.status(401).json({ error: 'Autentikasi diperlukan.' });
    return null;
  }
  try {
    return await adminAuth.verifyIdToken(idToken);
  } catch {
    res.status(401).json({ error: 'Sesi masuk tidak valid atau kedaluwarsa.' });
    return null;
  }
}

async function requireAdmin(req, res, next) {
  res.set('Cache-Control', 'no-store');
  const decoded = await verifyRequestUser(req, res);
  if (!decoded) return;
  if (!isAdminToken(decoded)) {
    return res.status(403).json({ error: 'Akses ditolak. Hanya Super Admin yang diizinkan.' });
  }
  req.adminUser = decoded;
  next();
}

function escapeHtml(input) {
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseReferrer(rawReferer) {
  if (!rawReferer || typeof rawReferer !== 'string') return 'Direct';
  try {
    const parsed = new URL(rawReferer);
    const host = parsed.hostname.replace(/^www\./i, '').trim().slice(0, 120);
    return host || 'Direct';
  } catch {
    return 'Direct';
  }
}

function parseDevice(rawUserAgent) {
  const ua = typeof rawUserAgent === 'string' ? rawUserAgent.toLowerCase() : '';
  if (
    /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegrambot|discordbot|preview|curl|wget|python-requests/.test(
      ua
    )
  ) {
    return 'bot';
  }
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/.test(ua)) {
    return 'tablet';
  }
  if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile/.test(ua)) {
    return 'mobile';
  }
  return 'desktop';
}

function validateTargetUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length < 10 || rawUrl.length > 2048) {
    return null;
  }
  if (!rawUrl.startsWith('https://') && !rawUrl.startsWith('http://')) {
    return null;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function renderStatusPage({ status, badge, title, message, slug }) {
  const safeBadge = escapeHtml(badge);
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message);
  const safeSlug = slug ? escapeHtml(slug) : '';
  return `<!doctype html>
<html lang="id" data-theme="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex, nofollow" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <title>Short Link | ${safeTitle}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Ubuntu:wght@400;500;700&family=Ubuntu+Mono:wght@400;700&display=swap" rel="stylesheet" />
  <script>
    (function () {
      try {
        var saved = localStorage.getItem('adi_lp_theme') || 'dark';
        document.documentElement.setAttribute('data-theme', saved === 'light' ? 'light' : 'dark');
      } catch (e) {
        document.documentElement.setAttribute('data-theme', 'dark');
      }
    })();
  </script>
  <style>
    :root {
      color-scheme: light;
      --bg-base: #FAFAFA;
      --bg-card: #FFFFFF;
      --bg-tag: #F2F2F2;
      --text-primary: #111111;
      --text-muted: #5E5E5E;
      --border-subtle: #DCDCDC;
      --shadow-card: 0 2px 6px rgba(0, 0, 0, 0.06);
      --color-primary: #E95420;
      --color-primary-hover: #D44615;
      --badge-bg: ${status === 404 ? 'rgba(119, 33, 111, 0.14)' : 'rgba(233, 155, 0, 0.14)'};
      --badge-color: ${status === 404 ? '#77216F' : '#8A5A00'};
      --badge-border: ${status === 404 ? 'rgba(119, 33, 111, 0.35)' : 'rgba(233, 155, 0, 0.35)'};
    }
    [data-theme="dark"] {
      color-scheme: dark;
      --bg-base: #1E1E1E;
      --bg-card: #2C2C2C;
      --bg-tag: #242424;
      --text-primary: #F7F7F7;
      --text-muted: #B0B0B0;
      --border-subtle: #3D3D3D;
      --shadow-card: 0 2px 8px rgba(0, 0, 0, 0.35);
      --badge-bg: ${status === 404 ? 'rgba(119, 33, 111, 0.24)' : 'rgba(245, 194, 17, 0.14)'};
      --badge-color: ${status === 404 ? '#E49CE0' : '#F5C211'};
      --badge-border: ${status === 404 ? 'rgba(119, 33, 111, 0.45)' : 'rgba(245, 194, 17, 0.35)'};
    }
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      font-family: 'Ubuntu', -apple-system, BlinkMacSystemFont, sans-serif;
      background-color: var(--bg-base);
      background-image:
        radial-gradient(circle at 10% 10%, rgba(233, 84, 32, 0.08), transparent 35%),
        radial-gradient(circle at 90% 25%, rgba(119, 33, 111, 0.1), transparent 35%),
        radial-gradient(circle at 50% 85%, rgba(44, 0, 30, 0.08), transparent 40%);
      color: var(--text-primary);
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: var(--bg-card);
      border: 1px solid var(--border-subtle);
      border-radius: 12px;
      padding: 36px 28px;
      text-align: center;
      box-shadow: var(--shadow-card);
    }
    .badge {
      display: inline-block;
      padding: 5px 10px;
      border-radius: 6px;
      background: var(--badge-bg);
      color: var(--badge-color);
      border: 1px solid var(--badge-border);
      font-family: 'Ubuntu Mono', monospace;
      font-size: 0.76rem;
      font-weight: 700;
      letter-spacing: 0.02em;
      margin-bottom: 16px;
    }
    h1 {
      margin: 0 0 10px;
      font-size: 1.45rem;
      letter-spacing: -0.02em;
      line-height: 1.25;
    }
    p {
      margin: 0 0 20px;
      color: var(--text-muted);
      font-size: 0.94rem;
      line-height: 1.6;
    }
    .slug {
      display: inline-block;
      margin-bottom: 24px;
      padding: 6px 12px;
      border-radius: 8px;
      background: var(--bg-tag);
      border: 1px solid var(--border-subtle);
      font-family: 'Ubuntu Mono', monospace;
      font-size: 0.85rem;
      color: var(--color-primary);
    }
    a.btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 11px 20px;
      border-radius: 8px;
      background: var(--color-primary);
      color: #FFFFFF;
      text-decoration: none;
      font-weight: 700;
      font-size: 0.9rem;
      box-shadow: 0 6px 16px -4px rgba(233, 84, 32, 0.45);
      transition: background 150ms ease, transform 150ms ease;
    }
    a.btn:hover { background: var(--color-primary-hover); transform: translateY(-1px); }
  </style>
</head>
<body>
  <main class="card">
    <span class="badge">${safeBadge}</span>
    <h1>${safeTitle}</h1>
    <p>${safeMessage}</p>
    ${safeSlug ? `<div class="slug">/${safeSlug}</div><br />` : ''}
    <a class="btn" href="/">Kembali ke Short Link</a>
  </main>
</body>
</html>`;
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer-when-downgrade');
  next();
});

app.use(express.json({ limit: '32kb' }));

app.get('/api/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.get('/api/stats/public', async (_req, res) => {
  res.set('Cache-Control', 'public, max-age=30');
  try {
    const stats = await getPublicStats();
    return res.status(200).json(stats);
  } catch (err) {
    console.error('Public stats fetch failed:', err?.message || err);
    return res.status(500).json({ error: 'Gagal memuat statistik situs.' });
  }
});

app.post('/api/analytics/visit', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const rawPath = String(body.path || '/').trim();

  // Never record bot/crawler visits or admin panel views
  if (parseDevice(req.get('user-agent')) === 'bot' || rawPath.startsWith('/admin')) {
    try {
      const stats = await getPublicStats();
      return res.status(200).json({ ...stats, counted: false });
    } catch (err) {
      console.error('Visit bot fallback stats failed:', err?.message || err);
      return res.status(200).json({ uniqueVisitors: 0, registeredUsers: 0, counted: false });
    }
  }

  const rateKey = String(req.ip || 'unknown').slice(0, 80);
  const canCountPageView = allowRateEvent(visitRateMap, rateKey, PAGE_VIEW_COOLDOWN_MS);

  if (!canCountPageView) {
    try {
      const stats = await getPublicStats();
      return res.status(200).json({ ...stats, counted: false });
    } catch {
      return res.status(200).json({ uniqueVisitors: 0, registeredUsers: 0, counted: false });
    }
  }

  const wantsNewVisitor = Boolean(body.isNewVisitor);
  const wantsDailyUnique = Boolean(body.isNewDailyVisitor);
  const canCountUnique =
    (wantsNewVisitor || wantsDailyUnique) && allowRateEvent(uniqueRateMap, rateKey, UNIQUE_COOLDOWN_MS);
  const countNewVisitor = wantsNewVisitor && canCountUnique;
  const countDailyUnique = wantsDailyUnique && canCountUnique;
  const todayKey = getWibDateKey();

  try {
    const globalUpdate = {
      totalPageViews: FieldValue.increment(1),
      lastVisitAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (countNewVisitor) {
      globalUpdate.uniqueVisitors = FieldValue.increment(1);
    }

    const dailyUpdate = {
      date: todayKey,
      pageViews: FieldValue.increment(1),
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (countDailyUnique) {
      dailyUpdate.uniqueVisitors = FieldValue.increment(1);
    }

    const results = await Promise.allSettled([
      adminDb.collection('siteMetrics').doc('global').set(globalUpdate, { merge: true }),
      adminDb.collection('dailyMetrics').doc(todayKey).set(dailyUpdate, { merge: true }),
    ]);

    for (const r of results) {
      if (r.status === 'rejected') {
        console.error('Visit counter write failed:', r.reason?.message || r.reason);
      }
    }

    if (countNewVisitor) {
      invalidatePublicStatsCache();
    }

    const stats = await getPublicStats({ bypassCache: countNewVisitor });
    return res.status(200).json({ ...stats, counted: true });
  } catch (err) {
    console.error('Visit tracking failed:', err?.message || err);
    return res.status(500).json({ error: 'Gagal mencatat kunjungan.' });
  }
});

app.post('/api/session/sync', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const decoded = await verifyRequestUser(req, res);
  if (!decoded) return;

  const uid = decoded.uid;
  if (!isValidUid(uid)) {
    return res.status(400).json({ error: 'ID pengguna tidak valid.' });
  }

  const email = String(decoded.email || '').trim().toLowerCase().slice(0, 320);
  const displayName = String(decoded.name || '').trim().slice(0, 120);
  const photoURL = String(decoded.picture || '').trim().slice(0, 500);
  const isAdmin = isAdminToken(decoded);

  try {
    const userRef = adminDb.collection('users').doc(uid);
    const snap = await userRef.get();

    let isSuspended = false;
    let suspendedReason = '';

    if (!snap.exists) {
      const todayKey = getWibDateKey();
      await Promise.all([
        userRef.set({
          uid,
          email,
          displayName,
          photoURL,
          isSuspended: false,
          suspendedReason: '',
          suspendedAt: null,
          suspendedBy: '',
          createdAt: FieldValue.serverTimestamp(),
          lastLoginAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        }),
        adminDb.collection('dailyMetrics').doc(todayKey).set(
          {
            date: todayKey,
            newUsers: FieldValue.increment(1),
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true }
        ),
      ]);
      invalidatePublicStatsCache();
    } else {
      const existing = snap.data() || {};
      const existingSuspended = Boolean(existing.isSuspended);
      isSuspended = isAdmin ? false : existingSuspended;
      suspendedReason = isSuspended ? String(existing.suspendedReason || '').slice(0, 200) : '';

      const updateData = {
        uid,
        email,
        displayName,
        photoURL,
        lastLoginAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (isAdmin && existingSuspended) {
        updateData.isSuspended = false;
        updateData.suspendedReason = '';
        updateData.suspendedAt = null;
        updateData.suspendedBy = '';
      }
      await userRef.set(updateData, { merge: true });
    }

    return res.status(200).json({
      uid,
      email,
      isAdmin,
      isSuspended,
      suspendedReason,
    });
  } catch (err) {
    console.error('Session sync failed:', err?.message || err);
    return res.status(500).json({ error: 'Gagal menyinkronkan sesi pengguna.' });
  }
});

app.get('/api/slugs/:slug/availability', async (req, res) => {
  const decoded = await verifyRequestUser(req, res);
  if (!decoded) return;

  try {
    if (!isAdminToken(decoded) && isValidUid(decoded.uid)) {
      const userSnap = await adminDb.collection('users').doc(decoded.uid).get();
      if (userSnap.exists && userSnap.data()?.isSuspended === true) {
        return res.status(403).json({ error: 'Akun Anda sedang ditangguhkan oleh administrator.' });
      }
    }
  } catch (err) {
    console.error('User suspension check failed:', err?.message || err);
    return res.status(500).json({ error: 'Gagal memverifikasi status akun.' });
  }

  const normalizedSlug = String(req.params.slug || '').trim().toLowerCase();
  const isValid = SLUG_REGEX.test(normalizedSlug);
  const isReserved = RESERVED_SLUGS.has(normalizedSlug);

  if (!isValid || isReserved) {
    return res.status(200).json({
      slug: normalizedSlug,
      available: false,
      reserved: isReserved,
      valid: isValid,
    });
  }

  try {
    const snap = await adminDb.collection('links').doc(normalizedSlug).get();
    return res.status(200).json({
      slug: normalizedSlug,
      available: !snap.exists,
      reserved: false,
      valid: true,
    });
  } catch (err) {
    console.error('Slug availability check failed:', err?.message || err);
    return res.status(500).json({ error: 'Gagal memeriksa ketersediaan tautan.' });
  }
});

// Super Admin API routes
app.get('/api/admin/overview', requireAdmin, async (req, res) => {
  try {
    const dateKeys = getRecentWibDateKeys(7);
    const dailyRefs = dateKeys.map((k) => adminDb.collection('dailyMetrics').doc(k));

    const [usersSnap, linksSnap, globalMetricsSnap, dailySnaps] = await Promise.all([
      adminDb.collection('users').get(),
      adminDb.collection('links').get(),
      adminDb.collection('siteMetrics').doc('global').get(),
      adminDb.getAll(...dailyRefs),
    ]);

    const now = Date.now();
    const userMap = new Map();

    for (const docSnap of usersSnap.docs) {
      const d = docSnap.data() || {};
      const uid = docSnap.id;
      const email = String(d.email || '').trim().toLowerCase();
      userMap.set(uid, {
        uid,
        email,
        displayName: String(d.displayName || ''),
        photoURL: String(d.photoURL || ''),
        isSuspended: Boolean(d.isSuspended),
        suspendedReason: String(d.suspendedReason || ''),
        suspendedAtMs: toMillis(d.suspendedAt),
        suspendedBy: String(d.suspendedBy || ''),
        createdAtMs: toMillis(d.createdAt),
        lastLoginAtMs: toMillis(d.lastLoginAt),
        updatedAtMs: toMillis(d.updatedAt),
        synced: true,
        isAdmin: isAdminEmail(email),
        isSelf: uid === req.adminUser.uid,
        linkCount: 0,
        activeLinkCount: 0,
        totalClicks: 0,
      });
    }

    const links = [];
    let totalClicks = 0;
    let activeLinks = 0;
    let inactiveLinks = 0;
    let expiredLinks = 0;

    for (const docSnap of linksSnap.docs) {
      const d = docSnap.data() || {};
      const slug = docSnap.id;
      const ownerId = typeof d.ownerId === 'string' ? d.ownerId : '';
      const clickCount = Number(d.clickCount) || 0;
      const expiresAtMs = toMillis(d.expiresAt);
      const isExpired = Boolean(expiresAtMs && expiresAtMs <= now);
      const isActive = Boolean(d.isActive);

      totalClicks += clickCount;
      if (!isActive) {
        inactiveLinks += 1;
      } else if (isExpired) {
        expiredLinks += 1;
      } else {
        activeLinks += 1;
      }

      if (ownerId) {
        if (!userMap.has(ownerId)) {
          userMap.set(ownerId, {
            uid: ownerId,
            email: '',
            displayName: '',
            photoURL: '',
            isSuspended: false,
            suspendedReason: '',
            suspendedAtMs: null,
            suspendedBy: '',
            createdAtMs: null,
            lastLoginAtMs: null,
            updatedAtMs: null,
            synced: false,
            isAdmin: false,
            isSelf: ownerId === req.adminUser.uid,
            linkCount: 0,
            activeLinkCount: 0,
            totalClicks: 0,
          });
        }
        const ownerRecord = userMap.get(ownerId);
        ownerRecord.linkCount += 1;
        if (isActive && !isExpired) ownerRecord.activeLinkCount += 1;
        ownerRecord.totalClicks += clickCount;
      }

      const ownerMeta = ownerId ? userMap.get(ownerId) : null;
      links.push(serializeLinkDoc(slug, d, ownerMeta));
    }

    const users = Array.from(userMap.values()).sort((a, b) => {
      const aTime = a.lastLoginAtMs || a.createdAtMs || 0;
      const bTime = b.lastLoginAtMs || b.createdAtMs || 0;
      return bTime - aTime;
    });

    links.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));

    let suspendedUsers = 0;
    for (const u of users) {
      if (u.isSuspended) suspendedUsers += 1;
    }

    const globalMetrics = globalMetricsSnap.exists ? globalMetricsSnap.data() || {} : {};
    const dailyVisits = dateKeys.map((key, idx) => {
      const snap = dailySnaps[idx];
      const d = snap && snap.exists ? snap.data() || {} : {};
      return {
        date: key,
        uniqueVisitors: Number(d.uniqueVisitors) || 0,
        pageViews: Number(d.pageViews) || 0,
        newUsers: Number(d.newUsers) || 0,
      };
    });
    const todayEntry = dailyVisits[dailyVisits.length - 1] || {
      date: dateKeys[dateKeys.length - 1],
      uniqueVisitors: 0,
      pageViews: 0,
      newUsers: 0,
    };

    return res.status(200).json({
      stats: {
        totalUsers: users.length,
        activeUsers: users.length - suspendedUsers,
        suspendedUsers,
        totalLinks: links.length,
        activeLinks,
        inactiveLinks,
        expiredLinks,
        totalClicks,
        uniqueVisitors: Number(globalMetrics.uniqueVisitors) || 0,
        totalPageViews: Number(globalMetrics.totalPageViews) || 0,
        todayVisitors: todayEntry.uniqueVisitors,
        todayPageViews: todayEntry.pageViews,
        todayNewUsers: todayEntry.newUsers,
        lastVisitAtMs: toMillis(globalMetrics.lastVisitAt),
      },
      dailyVisits,
      users,
      links,
      fetchedAtMs: now,
    });
  } catch (err) {
    console.error('Admin overview failed:', err?.message || err);
    return res.status(500).json({ error: 'Gagal memuat data dashboard admin.' });
  }
});

app.get('/api/admin/links/:slug/analytics', requireAdmin, async (req, res) => {
  const slug = String(req.params.slug || '').trim().toLowerCase();
  if (!SLUG_REGEX.test(slug)) {
    return res.status(400).json({ error: 'Format kode singkat tidak valid.' });
  }

  try {
    const linkRef = adminDb.collection('links').doc(slug);
    const [linkSnap, eventsSnap] = await Promise.all([
      linkRef.get(),
      adminDb.collection('clickEvents').where('slug', '==', slug).limit(200).get(),
    ]);

    if (!linkSnap.exists) {
      return res.status(404).json({ error: 'Tautan tidak ditemukan.' });
    }

    const linkData = linkSnap.data() || {};
    let ownerMeta = null;
    if (typeof linkData.ownerId === 'string' && isValidUid(linkData.ownerId)) {
      const ownerSnap = await adminDb.collection('users').doc(linkData.ownerId).get();
      if (ownerSnap.exists) ownerMeta = ownerSnap.data() || null;
    }

    const events = eventsSnap.docs
      .map((docSnap) => {
        const d = docSnap.data() || {};
        return {
          id: docSnap.id,
          slug: String(d.slug || slug),
          referrer: String(d.referrer || 'Direct'),
          device: String(d.device || 'desktop'),
          clickedAtMs: toMillis(d.clickedAt),
        };
      })
      .sort((a, b) => (b.clickedAtMs || 0) - (a.clickedAtMs || 0));

    return res.status(200).json({
      link: serializeLinkDoc(slug, linkData, ownerMeta),
      events,
    });
  } catch (err) {
    console.error('Admin link analytics failed:', err?.message || err);
    return res.status(500).json({ error: 'Gagal memuat analitik tautan.' });
  }
});

app.patch('/api/admin/links/:slug', requireAdmin, async (req, res) => {
  const slug = String(req.params.slug || '').trim().toLowerCase();
  if (!SLUG_REGEX.test(slug)) {
    return res.status(400).json({ error: 'Format kode singkat tidak valid.' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const patch = {};

  if (body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') {
      return res.status(400).json({ error: 'Nilai status aktif harus boolean.' });
    }
    patch.isActive = body.isActive;
  }

  if (body.targetUrl !== undefined) {
    const safeUrl = validateTargetUrl(String(body.targetUrl || '').trim());
    if (!safeUrl) {
      return res.status(400).json({ error: 'URL tujuan tidak valid (gunakan http:// atau https://).' });
    }
    patch.targetUrl = safeUrl;
  }

  if (body.title !== undefined) {
    if (typeof body.title !== 'string') {
      return res.status(400).json({ error: 'Label tautan harus berupa teks.' });
    }
    const cleanTitle = body.title.trim();
    if (cleanTitle.length > 120) {
      return res.status(400).json({ error: 'Label tautan maksimal 120 karakter.' });
    }
    patch.title = cleanTitle;
  }

  if (body.expiresAtMs !== undefined) {
    if (body.expiresAtMs === null) {
      patch.expiresAt = null;
    } else if (typeof body.expiresAtMs === 'number' && Number.isFinite(body.expiresAtMs) && body.expiresAtMs > 0) {
      patch.expiresAt = Timestamp.fromMillis(body.expiresAtMs);
    } else {
      return res.status(400).json({ error: 'Tanggal kedaluwarsa tidak valid.' });
    }
  }

  if (Object.keys(patch).length === 0) {
    return res.status(400).json({ error: 'Tidak ada perubahan yang dikirim.' });
  }

  patch.updatedAt = FieldValue.serverTimestamp();

  try {
    const linkRef = adminDb.collection('links').doc(slug);
    const snap = await linkRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Tautan tidak ditemukan.' });
    }

    await linkRef.update(patch);
    const updatedSnap = await linkRef.get();
    const updatedData = updatedSnap.data() || {};

    let ownerMeta = null;
    if (typeof updatedData.ownerId === 'string' && isValidUid(updatedData.ownerId)) {
      const ownerSnap = await adminDb.collection('users').doc(updatedData.ownerId).get();
      if (ownerSnap.exists) ownerMeta = ownerSnap.data() || null;
    }

    return res.status(200).json({
      link: serializeLinkDoc(slug, updatedData, ownerMeta),
    });
  } catch (err) {
    console.error('Admin link update failed:', err?.message || err);
    return res.status(500).json({ error: 'Gagal memperbarui tautan.' });
  }
});

app.delete('/api/admin/links/:slug', requireAdmin, async (req, res) => {
  const slug = String(req.params.slug || '').trim().toLowerCase();
  if (!SLUG_REGEX.test(slug)) {
    return res.status(400).json({ error: 'Format kode singkat tidak valid.' });
  }

  try {
    const linkRef = adminDb.collection('links').doc(slug);
    const linkSnap = await linkRef.get();
    if (!linkSnap.exists) {
      return res.status(404).json({ error: 'Tautan tidak ditemukan.' });
    }

    const eventsSnap = await adminDb.collection('clickEvents').where('slug', '==', slug).get();
    await deleteDocsInBatches([linkSnap, ...eventsSnap.docs]);

    return res.status(200).json({
      deleted: true,
      slug,
      deletedEventsCount: eventsSnap.size,
    });
  } catch (err) {
    console.error('Admin link delete failed:', err?.message || err);
    return res.status(500).json({ error: 'Gagal menghapus tautan.' });
  }
});

app.patch('/api/admin/users/:uid/status', requireAdmin, async (req, res) => {
  const uid = String(req.params.uid || '').trim();
  if (!isValidUid(uid)) {
    return res.status(400).json({ error: 'ID pengguna tidak valid.' });
  }
  if (uid === req.adminUser.uid) {
    return res.status(400).json({ error: 'Anda tidak dapat menangguhkan akun Anda sendiri.' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (typeof body.isSuspended !== 'boolean') {
    return res.status(400).json({ error: 'Nilai status penangguhan harus boolean.' });
  }

  const cleanReason = String(body.reason || '').trim().slice(0, 200);
  const disableLinks = Boolean(body.disableLinks);
  const reactivateLinks = Boolean(body.reactivateLinks);

  try {
    const userRef = adminDb.collection('users').doc(uid);
    const userSnap = await userRef.get();
    const existing = userSnap.exists ? userSnap.data() || {} : null;

    if (existing && isAdminEmail(existing.email)) {
      return res.status(400).json({ error: 'Akun Super Admin lain tidak dapat ditangguhkan.' });
    }

    const statusPayload = {
      uid,
      isSuspended: body.isSuspended,
      suspendedReason: body.isSuspended ? cleanReason : '',
      suspendedAt: body.isSuspended ? FieldValue.serverTimestamp() : null,
      suspendedBy: body.isSuspended ? String(req.adminUser.email || '').toLowerCase().slice(0, 320) : '',
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (!existing) {
      statusPayload.email = '';
      statusPayload.displayName = '';
      statusPayload.photoURL = '';
      statusPayload.createdAt = FieldValue.serverTimestamp();
      statusPayload.lastLoginAt = null;
    }

    await userRef.set(statusPayload, { merge: true });

    let affectedLinks = 0;
    if (body.isSuspended && disableLinks) {
      const linksSnap = await adminDb.collection('links').where('ownerId', '==', uid).get();
      const activeDocs = linksSnap.docs.filter((d) => d.data()?.isActive === true);
      if (activeDocs.length > 0) {
        await updateDocsInBatches(activeDocs, {
          isActive: false,
          updatedAt: FieldValue.serverTimestamp(),
        });
        affectedLinks = activeDocs.length;
      }
    } else if (!body.isSuspended && reactivateLinks) {
      const linksSnap = await adminDb.collection('links').where('ownerId', '==', uid).get();
      const inactiveDocs = linksSnap.docs.filter((d) => d.data()?.isActive === false);
      if (inactiveDocs.length > 0) {
        await updateDocsInBatches(inactiveDocs, {
          isActive: true,
          updatedAt: FieldValue.serverTimestamp(),
        });
        affectedLinks = inactiveDocs.length;
      }
    }

    return res.status(200).json({
      uid,
      isSuspended: body.isSuspended,
      affectedLinks,
    });
  } catch (err) {
    console.error('Admin user status update failed:', err?.message || err);
    return res.status(500).json({ error: 'Gagal memperbarui status pengguna.' });
  }
});

app.delete('/api/admin/users/:uid', requireAdmin, async (req, res) => {
  const uid = String(req.params.uid || '').trim();
  if (!isValidUid(uid)) {
    return res.status(400).json({ error: 'ID pengguna tidak valid.' });
  }
  if (uid === req.adminUser.uid) {
    return res.status(400).json({ error: 'Anda tidak dapat menghapus akun Anda sendiri.' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const blockReentry = Boolean(body.blockReentry);
  const cleanReason = String(body.reason || '').trim().slice(0, 200);

  try {
    const userRef = adminDb.collection('users').doc(uid);
    const userSnap = await userRef.get();
    const existing = userSnap.exists ? userSnap.data() || {} : null;

    if (existing && isAdminEmail(existing.email)) {
      return res.status(400).json({ error: 'Akun Super Admin lain tidak dapat dihapus.' });
    }

    const [linksSnap, eventsSnap] = await Promise.all([
      adminDb.collection('links').where('ownerId', '==', uid).get(),
      adminDb.collection('clickEvents').where('ownerId', '==', uid).get(),
    ]);

    await deleteDocsInBatches([...linksSnap.docs, ...eventsSnap.docs]);

    if (blockReentry) {
      const blockPayload = {
        uid,
        isSuspended: true,
        suspendedReason: cleanReason || 'Akun dihapus dan diblokir oleh administrator.',
        suspendedAt: FieldValue.serverTimestamp(),
        suspendedBy: String(req.adminUser.email || '').toLowerCase().slice(0, 320),
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (!existing) {
        blockPayload.email = '';
        blockPayload.displayName = '';
        blockPayload.photoURL = '';
        blockPayload.createdAt = FieldValue.serverTimestamp();
        blockPayload.lastLoginAt = null;
      }
      await userRef.set(blockPayload, { merge: true });
    } else {
      if (userSnap.exists) {
        await userRef.delete();
      }
      try {
        await adminAuth.deleteUser(uid);
      } catch {
        // Cloud Run Starter Tier service account may lack firebaseauth.admin; ignore gracefully.
      }
    }

    invalidatePublicStatsCache();

    return res.status(200).json({
      deleted: true,
      uid,
      deletedLinksCount: linksSnap.size,
      deletedEventsCount: eventsSnap.size,
      blocked: blockReentry,
    });
  } catch (err) {
    console.error('Admin user delete failed:', err?.message || err);
    return res.status(500).json({ error: 'Gagal menghapus pengguna dan datanya.' });
  }
});

const distDir = path.join(__dirname, 'dist');

app.get('/sw.js', (_req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Service-Worker-Allowed', '/');
  res.sendFile(path.join(distDir, 'sw.js'));
});

app.get('/manifest.webmanifest', (_req, res) => {
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(path.join(distDir, 'manifest.webmanifest'));
});

app.use(express.static(distDir, { index: false }));

app.get('/', (req, res) => {
  const hostHeader = String(req.hostname || '').toLowerCase();
  if (hostHeader.endsWith('.run.app')) {
    res.setHeader('X-Robots-Tag', 'noindex, follow');
  }
  res.sendFile(path.join(distDir, 'index.html'));
});

app.get(['/admin', '/admin/'], (_req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(distDir, 'index.html'));
});

app.get(['/qr', '/qr/'], (req, res) => {
  const hostHeader = String(req.hostname || '').toLowerCase();
  if (hostHeader.endsWith('.run.app')) {
    res.setHeader('X-Robots-Tag', 'noindex, follow');
  }
  res.sendFile(path.join(distDir, 'index.html'));
});

app.get('/:slug', async (req, res) => {
  const slug = String(req.params.slug || '').trim().toLowerCase();

  if (!SLUG_REGEX.test(slug) || RESERVED_SLUGS.has(slug)) {
    return res.status(404).type('html').send(
      renderStatusPage({
        status: 404,
        badge: '404 · Tidak Ditemukan',
        title: 'Tautan tidak ditemukan',
        message: 'Alamat singkat yang Anda buka tidak tersedia atau formatnya tidak valid.',
        slug,
      })
    );
  }

  try {
    const linkRef = adminDb.collection('links').doc(slug);
    const snap = await linkRef.get();

    if (!snap.exists) {
      return res.status(404).type('html').send(
        renderStatusPage({
          status: 404,
          badge: '404 · Tidak Ditemukan',
          title: 'Tautan tidak ditemukan',
          message: 'Tautan singkat ini belum pernah dibuat atau sudah dihapus oleh pemiliknya.',
          slug,
        })
      );
    }

    const data = snap.data() || {};

    if (!data.isActive) {
      return res.status(410).type('html').send(
        renderStatusPage({
          status: 410,
          badge: '410 · Nonaktif',
          title: 'Tautan sedang dinonaktifkan',
          message: 'Pemilik tautan telah menonaktifkan sementara pengalihan untuk alamat ini.',
          slug,
        })
      );
    }

    if (
      data.expiresAt &&
      typeof data.expiresAt.toMillis === 'function' &&
      data.expiresAt.toMillis() <= Date.now()
    ) {
      return res.status(410).type('html').send(
        renderStatusPage({
          status: 410,
          badge: '410 · Kedaluwarsa',
          title: 'Tautan sudah kedaluwarsa',
          message: 'Masa aktif tautan singkat ini telah berakhir sehingga tidak dapat dibuka lagi.',
          slug,
        })
      );
    }

    const safeTargetUrl = validateTargetUrl(data.targetUrl);
    if (!safeTargetUrl) {
      return res.status(404).type('html').send(
        renderStatusPage({
          status: 404,
          badge: '404 · Tidak Valid',
          title: 'Tujuan tautan tidak valid',
          message: 'Alamat tujuan untuk tautan singkat ini tidak dapat dialihkan dengan aman.',
          slug,
        })
      );
    }

    const referrer = parseReferrer(req.get('referer'));
    const device = parseDevice(req.get('user-agent'));

    const writes = [
      linkRef.update({
        clickCount: FieldValue.increment(1),
        lastClickedAt: FieldValue.serverTimestamp(),
      }),
    ];

    if (typeof data.ownerId === 'string' && data.ownerId.length > 0 && data.ownerId.length <= 128) {
      writes.push(
        adminDb.collection('clickEvents').add({
          slug,
          ownerId: data.ownerId,
          referrer,
          device,
          clickedAt: FieldValue.serverTimestamp(),
        })
      );
    }

    const results = await Promise.allSettled(writes);
    for (const r of results) {
      if (r.status === 'rejected') {
        console.error('Click analytics write failed:', r.reason?.message || r.reason);
      }
    }

    res.set('Cache-Control', 'no-store');
    return res.redirect(302, safeTargetUrl);
  } catch (err) {
    console.error('Redirect lookup failed:', err?.message || err);
    return res.status(500).type('html').send(
      renderStatusPage({
        status: 500,
        badge: '500 · Gangguan Sementara',
        title: 'Terjadi gangguan sementara',
        message: 'Kami belum dapat memproses tautan ini sekarang. Silakan coba beberapa saat lagi.',
        slug,
      })
    );
  }
});

app.use((_req, res) => {
  res.status(404).type('html').send(
    renderStatusPage({
      status: 404,
      badge: '404 · Tidak Ditemukan',
      title: 'Halaman tidak ditemukan',
      message: 'Alamat yang Anda buka tidak tersedia di Short Link.',
      slug: '',
    })
  );
});

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(port, host, () => {
  console.log(`Short Link listening at http://localhost:${port}`);
});
