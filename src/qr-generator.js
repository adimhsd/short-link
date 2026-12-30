import QRCode from 'qrcode';

function escapeWifiField(val) {
  return String(val || '').replace(/([\\;,:])/g, '\\$1');
}

function normalizePhoneDigits(raw) {
  let digits = String(raw || '').replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
  return digits.replace(/\D/g, '');
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal memuat gambar logo.'));
    img.src = src;
  });
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function createQrGeneratorController({
  showToast,
  setInlineError,
  copyToClipboard,
  onRequestShorten,
}) {
  const qrState = {
    type: 'url',
    payload: '',
    logoDataUrl: '',
    logoName: '',
    renderSeq: 0,
  };

  // DOM refs
  const typeTabs = Array.from(document.querySelectorAll('[data-qr-type]'));
  const typePanels = Array.from(document.querySelectorAll('[data-qr-panel]'));

  const inputUrl = document.getElementById('qrgen-url');
  const btnShorten = document.getElementById('btn-qrgen-shorten');
  const inputText = document.getElementById('qrgen-text');
  const inputWaPhone = document.getElementById('qrgen-wa-phone');
  const inputWaMsg = document.getElementById('qrgen-wa-msg');
  const inputWifiSsid = document.getElementById('qrgen-wifi-ssid');
  const inputWifiEnc = document.getElementById('qrgen-wifi-enc');
  const wifiPassGroup = document.getElementById('qrgen-wifi-pass-group');
  const inputWifiPass = document.getElementById('qrgen-wifi-pass');
  const inputWifiHidden = document.getElementById('qrgen-wifi-hidden');
  const inputEmailTo = document.getElementById('qrgen-email-to');
  const inputEmailSubject = document.getElementById('qrgen-email-subject');
  const inputEmailBody = document.getElementById('qrgen-email-body');
  const inputTel = document.getElementById('qrgen-tel');

  const swatchBtns = Array.from(document.querySelectorAll('[data-qr-preset]'));
  const inputFg = document.getElementById('qrgen-fg');
  const fgHex = document.getElementById('qrgen-fg-hex');
  const inputBg = document.getElementById('qrgen-bg');
  const bgHex = document.getElementById('qrgen-bg-hex');
  const selectSize = document.getElementById('qrgen-size');
  const selectMargin = document.getElementById('qrgen-margin');
  const selectEcl = document.getElementById('qrgen-ecl');

  const logoInput = document.getElementById('qrgen-logo-input');
  const logoNameEl = document.getElementById('qrgen-logo-name');
  const btnLogoRemove = document.getElementById('btn-qrgen-logo-remove');
  const btnReset = document.getElementById('btn-qrgen-reset');

  const canvas = document.getElementById('qrgen-canvas');
  const placeholder = document.getElementById('qrgen-placeholder');
  const payloadPreview = document.getElementById('qrgen-payload-preview');
  const errorEl = document.getElementById('qrgen-error');

  const btnDownloadPng = document.getElementById('btn-qrgen-download-png');
  const btnDownloadSvg = document.getElementById('btn-qrgen-download-svg');
  const btnCopyImg = document.getElementById('btn-qrgen-copy-img');
  const btnCopyText = document.getElementById('btn-qrgen-copy-text');

  function getOptions() {
    return {
      fg: (inputFg?.value || '#111111').toUpperCase(),
      bg: (inputBg?.value || '#FFFFFF').toUpperCase(),
      size: Number(selectSize?.value) || 1024,
      margin: Number(selectMargin?.value) || 2,
      ecl: selectEcl?.value || 'M',
    };
  }

  function buildPayload() {
    switch (qrState.type) {
      case 'url': {
        const raw = (inputUrl?.value || '').trim();
        if (!raw) return '';
        if (/^https?:\/\//i.test(raw)) return raw;
        return `https://${raw}`;
      }
      case 'text': {
        return (inputText?.value || '').trim();
      }
      case 'whatsapp': {
        const digits = normalizePhoneDigits(inputWaPhone?.value || '');
        if (!digits) return '';
        const msg = (inputWaMsg?.value || '').trim();
        return msg
          ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`
          : `https://wa.me/${digits}`;
      }
      case 'wifi': {
        const ssid = (inputWifiSsid?.value || '').trim();
        if (!ssid) return '';
        const enc = inputWifiEnc?.value || 'WPA';
        const pass = enc === 'nopass' ? '' : inputWifiPass?.value || '';
        const hidden = inputWifiHidden?.checked ? 'true' : 'false';
        return `WIFI:T:${enc};S:${escapeWifiField(ssid)};P:${escapeWifiField(pass)};H:${hidden};;`;
      }
      case 'email': {
        const to = (inputEmailTo?.value || '').trim();
        if (!to) return '';
        const params = new URLSearchParams();
        const subject = (inputEmailSubject?.value || '').trim();
        const body = (inputEmailBody?.value || '').trim();
        if (subject) params.set('subject', subject);
        if (body) params.set('body', body);
        const query = params.toString();
        return query ? `mailto:${to}?${query}` : `mailto:${to}`;
      }
      case 'tel': {
        const raw = (inputTel?.value || '').trim().replace(/[^\d+]/g, '');
        return raw ? `tel:${raw}` : '';
      }
      default:
        return '';
    }
  }

  function setActionButtonsDisabled(disabled) {
    [btnDownloadPng, btnDownloadSvg, btnCopyImg, btnCopyText].forEach((btn) => {
      if (btn) btn.disabled = disabled;
    });
  }

  function syncSwatchHighlight() {
    const fg = (inputFg?.value || '#111111').toUpperCase();
    const bg = (inputBg?.value || '#FFFFFF').toUpperCase();
    swatchBtns.forEach((btn) => {
      const [pFg, pBg] = String(btn.dataset.qrPreset || '').toUpperCase().split('|');
      btn.classList.toggle('active', pFg === fg && pBg === bg);
    });
  }

  async function renderToCanvas(targetCanvas, payload, sizePx) {
    const opts = getOptions();
    await QRCode.toCanvas(targetCanvas, payload, {
      width: sizePx,
      margin: opts.margin,
      errorCorrectionLevel: opts.ecl,
      color: {
        dark: opts.fg,
        light: opts.bg,
      },
    });
    targetCanvas.style.width = '';
    targetCanvas.style.height = '';

    if (qrState.logoDataUrl) {
      const ctx = targetCanvas.getContext('2d');
      const img = await loadImage(qrState.logoDataUrl);
      const boxSize = Math.round(sizePx * 0.22);
      const pad = Math.round(boxSize * 0.14);
      const x = Math.round((sizePx - boxSize) / 2);
      const y = Math.round((sizePx - boxSize) / 2);
      const radius = Math.round(boxSize * 0.2);

      ctx.save();
      drawRoundedRect(ctx, x - pad, y - pad, boxSize + pad * 2, boxSize + pad * 2, radius + 4);
      ctx.fillStyle = opts.bg;
      ctx.fill();
      ctx.restore();

      ctx.save();
      drawRoundedRect(ctx, x, y, boxSize, boxSize, radius);
      ctx.clip();
      const aspect = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1;
      let dw = boxSize;
      let dh = boxSize;
      let dx = x;
      let dy = y;
      if (aspect > 1) {
        dh = boxSize / aspect;
        dy = y + (boxSize - dh) / 2;
      } else if (aspect < 1) {
        dw = boxSize * aspect;
        dx = x + (boxSize - dw) / 2;
      }
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.restore();
    }
  }

  async function updatePreview() {
    const seq = (qrState.renderSeq += 1);
    const payload = buildPayload();
    qrState.payload = payload;
    setInlineError(errorEl, '');

    if (!payload) {
      if (canvas) canvas.classList.add('hidden');
      if (placeholder) placeholder.classList.remove('hidden');
      if (payloadPreview) payloadPreview.classList.add('hidden');
      setActionButtonsDisabled(true);
      return;
    }

    try {
      await renderToCanvas(canvas, payload, 512);
      if (seq !== qrState.renderSeq) return;
      if (canvas) canvas.classList.remove('hidden');
      if (placeholder) placeholder.classList.add('hidden');
      if (payloadPreview) {
        payloadPreview.textContent = payload;
        payloadPreview.classList.remove('hidden');
      }
      setActionButtonsDisabled(false);
    } catch {
      if (seq !== qrState.renderSeq) return;
      if (canvas) canvas.classList.add('hidden');
      if (placeholder) placeholder.classList.remove('hidden');
      if (payloadPreview) payloadPreview.classList.add('hidden');
      setActionButtonsDisabled(true);
      setInlineError(errorEl, 'Data terlalu panjang atau format tidak dapat dibuat menjadi kode QR.');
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
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function downloadPng() {
    if (!qrState.payload) return;
    const opts = getOptions();
    const outCanvas = document.createElement('canvas');
    try {
      await renderToCanvas(outCanvas, qrState.payload, opts.size);
      const blob = await new Promise((resolve) => outCanvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('no blob');
      downloadBlob(blob, `short-link-qr-${qrState.type}-${opts.size}px.png`);
      showToast('Kode QR PNG berhasil diunduh.');
    } catch {
      showToast('Gagal membuat file PNG.', true);
    }
  }

  async function downloadSvg() {
    if (!qrState.payload) return;
    const opts = getOptions();
    try {
      let svg = await QRCode.toString(qrState.payload, {
        type: 'svg',
        margin: opts.margin,
        errorCorrectionLevel: opts.ecl,
        width: opts.size,
        color: {
          dark: opts.fg,
          light: opts.bg,
        },
      });

      if (qrState.logoDataUrl) {
        const vbMatch = svg.match(/viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/);
        const vbSize = vbMatch ? Number(vbMatch[1]) : 100;
        const box = +(vbSize * 0.22).toFixed(2);
        const pad = +(box * 0.14).toFixed(2);
        const pos = +((vbSize - box) / 2).toFixed(2);
        const bgPos = +(pos - pad).toFixed(2);
        const bgSize = +(box + pad * 2).toFixed(2);
        const radius = +(box * 0.2).toFixed(2);
        const safeHref = qrState.logoDataUrl.replace(/"/g, '&quot;');
        const overlay = `<rect x="${bgPos}" y="${bgPos}" width="${bgSize}" height="${bgSize}" rx="${radius}" fill="${opts.bg}"/><image href="${safeHref}" x="${pos}" y="${pos}" width="${box}" height="${box}" preserveAspectRatio="xMidYMid meet"/>`;
        svg = svg.replace('</svg>', `${overlay}</svg>`);
      }

      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      downloadBlob(blob, `short-link-qr-${qrState.type}.svg`);
      showToast('Kode QR SVG berhasil diunduh.');
    } catch {
      showToast('Gagal membuat file SVG.', true);
    }
  }

  async function copyImage() {
    if (!qrState.payload) return;
    if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
      showToast('Browser ini belum mendukung salin gambar langsung. Gunakan tombol Unduh PNG.', true);
      return;
    }
    try {
      const outCanvas = document.createElement('canvas');
      await renderToCanvas(outCanvas, qrState.payload, 1024);
      const blob = await new Promise((resolve) => outCanvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('no blob');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('Gambar kode QR berhasil disalin.');
    } catch {
      showToast('Gagal menyalin gambar. Gunakan tombol Unduh PNG.', true);
    }
  }

  function setType(nextType) {
    qrState.type = nextType;
    typeTabs.forEach((t) => {
      const active = t.dataset.qrType === nextType;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    typePanels.forEach((p) => {
      p.classList.toggle('hidden', p.dataset.qrPanel !== nextType);
    });
    updatePreview();
  }

  function resetAll() {
    [inputUrl, inputText, inputWaPhone, inputWaMsg, inputWifiSsid, inputWifiPass, inputEmailTo, inputEmailSubject, inputEmailBody, inputTel].forEach((el) => {
      if (el) el.value = '';
    });
    if (inputWifiEnc) inputWifiEnc.value = 'WPA';
    if (wifiPassGroup) wifiPassGroup.classList.remove('hidden');
    if (inputWifiHidden) inputWifiHidden.checked = false;
    if (inputFg) inputFg.value = '#111111';
    if (fgHex) fgHex.textContent = '#111111';
    if (inputBg) inputBg.value = '#FFFFFF';
    if (bgHex) bgHex.textContent = '#FFFFFF';
    if (selectSize) selectSize.value = '1024';
    if (selectMargin) selectMargin.value = '2';
    if (selectEcl) selectEcl.value = 'M';
    qrState.logoDataUrl = '';
    qrState.logoName = '';
    if (logoInput) logoInput.value = '';
    if (logoNameEl) logoNameEl.textContent = 'Belum ada logo';
    if (btnLogoRemove) btnLogoRemove.classList.add('hidden');
    syncSwatchHighlight();
    updatePreview();
  }

  // Event wiring
  typeTabs.forEach((tab) => {
    tab.addEventListener('click', () => setType(tab.dataset.qrType));
  });

  if (btnShorten) {
    btnShorten.addEventListener('click', () => {
      const raw = (inputUrl?.value || '').trim();
      if (onRequestShorten) onRequestShorten(raw);
    });
  }

  if (inputWifiEnc && wifiPassGroup) {
    inputWifiEnc.addEventListener('change', () => {
      wifiPassGroup.classList.toggle('hidden', inputWifiEnc.value === 'nopass');
      updatePreview();
    });
  }

  [
    inputUrl,
    inputText,
    inputWaPhone,
    inputWaMsg,
    inputWifiSsid,
    inputWifiPass,
    inputWifiHidden,
    inputEmailTo,
    inputEmailSubject,
    inputEmailBody,
    inputTel,
    selectSize,
    selectMargin,
    selectEcl,
  ].forEach((el) => {
    if (!el) return;
    el.addEventListener(el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input', updatePreview);
  });

  if (inputFg) {
    inputFg.addEventListener('input', () => {
      if (fgHex) fgHex.textContent = inputFg.value.toUpperCase();
      syncSwatchHighlight();
      updatePreview();
    });
  }

  if (inputBg) {
    inputBg.addEventListener('input', () => {
      if (bgHex) bgHex.textContent = inputBg.value.toUpperCase();
      syncSwatchHighlight();
      updatePreview();
    });
  }

  swatchBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const [fg, bg] = String(btn.dataset.qrPreset || '').split('|');
      if (fg && inputFg) {
        inputFg.value = fg;
        if (fgHex) fgHex.textContent = fg.toUpperCase();
      }
      if (bg && inputBg) {
        inputBg.value = bg;
        if (bgHex) bgHex.textContent = bg.toUpperCase();
      }
      syncSwatchHighlight();
      updatePreview();
    });
  });

  if (logoInput) {
    logoInput.addEventListener('change', () => {
      const file = logoInput.files?.[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) {
        showToast('Ukuran logo maksimal 2 MB.', true);
        logoInput.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        qrState.logoDataUrl = typeof reader.result === 'string' ? reader.result : '';
        qrState.logoName = file.name;
        if (logoNameEl) logoNameEl.textContent = file.name;
        if (btnLogoRemove) btnLogoRemove.classList.remove('hidden');
        if (selectEcl && selectEcl.value !== 'H') {
          selectEcl.value = 'H';
          showToast('Koreksi error dinaikkan ke level H agar logo mudah dipindai.');
        }
        updatePreview();
      };
      reader.onerror = () => {
        showToast('Gagal membaca file logo.', true);
      };
      reader.readAsDataURL(file);
    });
  }

  if (btnLogoRemove) {
    btnLogoRemove.addEventListener('click', () => {
      qrState.logoDataUrl = '';
      qrState.logoName = '';
      if (logoInput) logoInput.value = '';
      if (logoNameEl) logoNameEl.textContent = 'Belum ada logo';
      btnLogoRemove.classList.add('hidden');
      updatePreview();
    });
  }

  if (btnReset) btnReset.addEventListener('click', resetAll);
  if (btnDownloadPng) btnDownloadPng.addEventListener('click', downloadPng);
  if (btnDownloadSvg) btnDownloadSvg.addEventListener('click', downloadSvg);
  if (btnCopyImg) btnCopyImg.addEventListener('click', copyImage);
  if (btnCopyText) {
    btnCopyText.addEventListener('click', () => {
      if (qrState.payload) copyToClipboard(qrState.payload, 'Isi kode QR berhasil disalin.');
    });
  }

  return {
    updatePreview,
  };
}
