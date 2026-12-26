import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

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
  <title>${safeTitle} — Short Link</title>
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

app.get('/api/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.get('/api/slugs/:slug/availability', async (req, res) => {
  const authHeader = req.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Autentikasi diperlukan.' });
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    return res.status(401).json({ error: 'Token tidak valid.' });
  }

  try {
    await adminAuth.verifyIdToken(idToken);
  } catch {
    return res.status(401).json({ error: 'Sesi masuk tidak valid atau kedaluwarsa.' });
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
