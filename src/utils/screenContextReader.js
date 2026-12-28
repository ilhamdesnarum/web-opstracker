// Pembaca konteks layar aktif OpsTracker secara aman & ringan.
// Hanya membaca elemen yang benar-benar terlihat di tab aktif dan modal terbuka,
// mengecualikan widget AI Chat sendiri, input password, dan nominal harga (Rp).

function isElementVisible(el) {
  if (!el || !(el instanceof Element)) return false;
  if (el.closest('[data-ops-ai-widget="true"]')) return false;
  if (el.closest('.hidden, [hidden], [aria-hidden="true"]')) return false;
  const style = window.getComputedStyle(el);
  if (!style || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function sanitizeScreenText(raw) {
  if (!raw) return '';
  return String(raw)
    // Masking nominal harga / rupiah agar aturan larangan data keuangan tetap terjaga
    .replace(/Harga\s*:\s*Rp\s*[\d.,]+(?:\s*\/\s*[\w]+)?/gi, 'Harga: [disembunyikan]')
    .replace(/\bRp\.?\s*[\d.,]+(?:\s*(?:rb|ribu|jt|juta|miliar))?/gi, '[nominal]')
    .replace(/\u00A0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function getControlLabel(el) {
  const aria = el.getAttribute('aria-label');
  if (aria) return aria.trim();
  const placeholder = el.getAttribute('placeholder');
  if (placeholder) return placeholder.trim();
  const id = el.getAttribute('id');
  if (id) {
    const lbl = document.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (lbl?.textContent) return lbl.textContent.trim();
  }
  const parentLabel = el.closest('label');
  if (parentLabel) {
    const clone = parentLabel.cloneNode(true);
    clone.querySelectorAll('input,select,textarea').forEach((n) => n.remove());
    const txt = clone.textContent?.trim();
    if (txt) return txt;
  }
  return el.getAttribute('name') || el.tagName.toLowerCase();
}

function extractActiveControls(rootEl) {
  const controls = [];
  const seen = new Set();

  rootEl.querySelectorAll('input, select').forEach((el) => {
    if (!isElementVisible(el)) return;
    const tag = el.tagName.toLowerCase();
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (['password', 'hidden', 'file', 'checkbox', 'radio'].includes(type)) return;

    let value = '';
    if (tag === 'select') {
      const opt = el.options?.[el.selectedIndex];
      value = (opt?.textContent || el.value || '').trim();
    } else {
      value = String(el.value || '').trim();
    }
    if (!value) return;

    const label = sanitizeScreenText(getControlLabel(el)).slice(0, 48);
    const cleanVal = sanitizeScreenText(value).slice(0, 80);
    const key = `${label}:${cleanVal}`;
    if (seen.has(key)) return;
    seen.add(key);
    controls.push({ field: label, value: cleanVal });
  });

  // Deteksi tombol filter/tab/kartu status yang sedang aktif (aria-pressed / ring / slate-900)
  const activeChips = [];
  rootEl.querySelectorAll('button').forEach((btn) => {
    if (!isElementVisible(btn)) return;
    const cls = String(btn.className || '');
    const isPressed = btn.getAttribute('aria-pressed') === 'true' || btn.getAttribute('aria-selected') === 'true';
    const looksActivePill =
      (cls.includes('bg-slate-900') || cls.includes('bg-slate-800') || cls.includes('ring-2')) &&
      !cls.includes('fixed');
    if (isPressed || looksActivePill) {
      const txt = sanitizeScreenText(btn.innerText || btn.textContent || '').replace(/\n+/g, ' ').slice(0, 60);
      if (txt && txt.length >= 2 && !activeChips.includes(txt)) {
        activeChips.push(txt);
      }
    }
  });

  return {
    inputs: controls.slice(0, 12),
    active_filters: activeChips.slice(0, 8),
  };
}

function extractVisibleTables(rootEl) {
  const tables = [];
  const tableEls = Array.from(rootEl.querySelectorAll('table')).filter(isElementVisible);

  for (const tbl of tableEls.slice(0, 3)) {
    const headers = Array.from(tbl.querySelectorAll('thead th'))
      .map((th) => sanitizeScreenText(th.innerText || th.textContent || '').replace(/\n+/g, ' '))
      .filter((h) => h && h.toUpperCase() !== 'AKSI');

    const rows = [];
    const bodyRows = Array.from(tbl.querySelectorAll('tbody tr')).filter(isElementVisible);
    for (const tr of bodyRows.slice(0, 18)) {
      const cells = Array.from(tr.querySelectorAll('td'))
        .map((td) => {
          // Abaikan kolom checkbox / tombol aksi murni
          if (td.querySelector('input[type="checkbox"]') && !td.innerText.trim()) return '';
          const txt = sanitizeScreenText(td.innerText || td.textContent || '')
            .replace(/\s*\n+\s*/g, ' | ')
            .slice(0, 140);
          return txt;
        })
        .filter(Boolean);
      if (cells.length > 0) {
        rows.push(cells.join(' ; '));
      }
    }

    if (headers.length > 0 || rows.length > 0) {
      tables.push({
        headers: headers.slice(0, 10),
        total_baris_terlihat: bodyRows.length,
        baris: rows,
      });
    }
  }

  return tables;
}

function extractCompactTextExcludingTables(rootEl, maxChars = 1800) {
  if (!rootEl) return '';
  const lines = [];
  const seen = new Set();

  // Ambil teks dari elemen ringkas (kartu KPI, judul, pagination, info bar, list card non-table)
  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest('[data-ops-ai-widget="true"], table, script, style, svg, noscript')) {
        return NodeFilter.FILTER_REJECT;
      }
      if (!isElementVisible(parent)) return NodeFilter.FILTER_REJECT;
      const txt = node.nodeValue?.trim();
      if (!txt) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let currentLine = '';
  let lastBlock = null;
  let totalLen = 0;

  while (walker.nextNode() && totalLen < maxChars) {
    const node = walker.currentNode;
    const parent = node.parentElement;
    const block = parent?.closest('div, p, li, h1, h2, h3, h4, section, article, button, header, footer') || parent;
    const piece = sanitizeScreenText(node.nodeValue || '');
    if (!piece) continue;

    if (block !== lastBlock) {
      if (currentLine) {
        const clean = currentLine.trim();
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          lines.push(clean);
          totalLen += clean.length + 1;
        }
      }
      currentLine = piece;
      lastBlock = block;
    } else {
      currentLine += ` ${piece}`;
    }
  }

  if (currentLine && totalLen < maxChars) {
    const clean = currentLine.trim();
    if (clean && !seen.has(clean)) lines.push(clean);
  }

  return lines.join('\n').slice(0, maxChars);
}

function detectOpenModal() {
  // Cari modal/dialog aktif yang dirender di atas halaman (bukan OpsAiChatWidget)
  const candidates = Array.from(
    document.querySelectorAll('[role="dialog"], .fixed.inset-0')
  ).filter((el) => {
    if (!isElementVisible(el)) return false;
    if (el.closest('[data-ops-ai-widget="true"]')) return false;
    const rect = el.getBoundingClientRect();
    return rect.width >= 260 && rect.height >= 160;
  });

  if (candidates.length === 0) return null;

  // Ambil modal paling atas (terakhir di DOM)
  const topModal = candidates[candidates.length - 1];
  const headingEl = topModal.querySelector('h1, h2, h3');
  const title = sanitizeScreenText(headingEl?.innerText || headingEl?.textContent || 'Modal Terbuka').slice(0, 120);
  const controls = extractActiveControls(topModal);
  const tables = extractVisibleTables(topModal);
  const bodyText = extractCompactTextExcludingTables(topModal, 1100);

  return {
    judul_modal: title,
    ...(controls.inputs.length > 0 ? { isian_atau_filter: controls.inputs } : {}),
    ...(tables.length > 0 ? { tabel_modal: tables } : {}),
    ringkasan_isi: bodyText,
  };
}

export function captureActiveScreenContext({ activeTab = '', baseContext = null } = {}) {
  const merged = {
    ...(baseContext && typeof baseContext === 'object' ? baseContext : {}),
  };

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return merged;
  }

  try {
    const mainEl = document.querySelector('main') || document.body;
    const headerTitleEl = mainEl.querySelector('header h1') || mainEl.querySelector('h1');
    const pageTitle = sanitizeScreenText(headerTitleEl?.innerText || headerTitleEl?.textContent || '').slice(0, 120);

    // Cari kontainer konten tab aktif (bukan header)
    const contentRoot = mainEl.querySelector('div.overflow-y-auto') || mainEl;
    const controls = extractActiveControls(contentRoot);
    const visibleTables = extractVisibleTables(contentRoot);
    const textBudget = visibleTables.length > 0 ? 1200 : 2200;
    const visibleSummaryText = extractCompactTextExcludingTables(contentRoot, textBudget);
    const openModal = detectOpenModal();

    merged.layar_aktif = {
      tab: activeTab || '',
      url_path: window.location.pathname || '/',
      judul_halaman: pageTitle || activeTab || '-',
      ...(controls.inputs.length > 0 ? { filter_dan_pencarian: controls.inputs } : {}),
      ...(controls.active_filters.length > 0 ? { tombol_filter_aktif: controls.active_filters } : {}),
      ...(visibleSummaryText ? { ringkasan_tampilan: visibleSummaryText } : {}),
      ...(visibleTables.length > 0 ? { tabel_terlihat: visibleTables } : {}),
      ...(openModal ? { modal_terbuka: openModal } : {}),
    };
  } catch {
    // Tetap kembalikan baseContext jika gagal membaca DOM
  }

  return merged;
}

