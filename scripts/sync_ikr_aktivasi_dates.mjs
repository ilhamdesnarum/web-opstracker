// =========================================================================
// SCRIPT PELURUSAN TANGGAL IKR & AKTIVASI DARI API PARTNER STARLITE -> SUPABASE
// =========================================================================
// Menarik tanggal resmi `request_ikr_id.done_at` (konversi UTC -> WIB
// format seragam `YYYY-MM-DD HH:MM:SS`) dari 3 endpoint Starlite:
//   1. /mitra/customer/active   (Pelanggan Aktif - seluruh 11 stasiun)
//   2. /mitra/customer/suspend  (Pelanggan Jatuh Tempo: Isolir, Ready/Dismantling, Dismantled)
//   3. /mitra/fasum/active      (Pelanggan Fasum Aktif)
//
// HANYA memperbarui kolom `tgl_ikr` dan `tgl_aktivasi` pada pelanggan yang
// sudah ada di tabel `data_pelanggan` Supabase (tidak menyentuh status_aktivasi,
// foto_dismantle, catatan, ODP, maupun kolom lainnya).
// =========================================================================

try {
  process.loadEnvFile();
} catch (_e) {
  // .env opsional
}

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://jtmferyskpbnacluyafs.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
const FALLBACK_PARTNER_TOKEN =
  'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6IjA2ODA4N2Q5LTQ3MjItNDMxMi05OTAzLTg0YzJhYTViYmU0NiIsIm5hbWUiOiJBREkgUFJBU0VUWU8iLCJwaG9uZV9udW1iZXIiOiI2MjgxMjM0NTY5NSIsImVtYWlsIjoic3VwcG9ydEByYW5ldC5pZCIsInBhcnRuZXJfbWFzdGVyX2lkIjpbImZjN2E0YTFkLWY2ZDMtNGQxNi05MDBkLTFhYTk3MTU0OGFkMSJdLCJwYXJ0bmVyX25hbWUiOlsiREVTTkFSVU0gSkFZQSBBS0FTSEEiXSwibGFzdF9wYXNzd29yZF91cGRhdGUiOm51bGwsImlhdCI6MTc5MjA0MjM4MCwiZXhwIjoxODIzNTc4MzgwfQ.gwPy7CC5ct1I_vCp1-74DUrNgrAI8B9FsUR3EkPh_-c';

const PARTNER_STATION_IDS = {
  Wadu: '22e3ea03b120584cc7f5f1fc72571f12',
  Randublatung: 'a3371976f338ec30d563cf5ff1bb5ad0',
  Sulur: '2573f4a2019695eae43dc3ab424fbfcd',
  Kradenan: '35f1e173a7ed98c3d1fce9353e1e9d91',
  Brumbung: 'a03dd0e8d8f2e878e58c684fbaa64483',
  Alastua: 'e4029158beceeec4420c71ced1ebca9b',
  Tawang: '972f9a002e04a16e6c423df80e80969c',
  Kaliwungu: '035f51aa3d54e5e284dd202a04b932c4',
  Kalibodri: 'd027f79d3c452111efc3949dec89a18f',
  Weleri: 'f94232b09359b914871ee59b276711f9',
  Krengseng: '6e574c1aea5332ef76ef425d07739588',
};

const STARLITE_BASE = 'https://api-mitra.starliteindonesia.com/mitra';
const DRY_RUN = process.argv.includes('--dry-run');
const CONCURRENCY = Number(process.env.SYNC_CONCURRENCY || 6);
const stationsArg = (process.argv.find(a => a.startsWith('--stations=')) || '').split('=')[1] || '';
const skipActive = process.argv.includes('--skip-active');
const skipSuspend = process.argv.includes('--skip-suspend');
const skipFasum = process.argv.includes('--skip-fasum');

if (!SUPABASE_KEY) {
  console.error('ERROR: SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY tidak ditemukan.');
  process.exit(1);
}

function formatUtcToWib(isoString) {
  if (!isoString) return '';
  const str = String(isoString).trim();
  if (!str) return '';
  const d = new Date(str);
  if (isNaN(d.getTime())) return '';
  const wib = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const day = String(wib.getUTCDate()).padStart(2, '0');
  const h = String(wib.getUTCHours()).padStart(2, '0');
  const min = String(wib.getUTCMinutes()).padStart(2, '0');
  const s = String(wib.getUTCSeconds()).padStart(2, '0');
  return `${y}-${m}-${day} ${h}:${min}:${s}`;
}

function extractCustomerId(item) {
  if (!item) return '';
  if (Array.isArray(item.fasum_evidence_id) && item.fasum_evidence_id[0]?.customer_id) {
    const fc = item.fasum_evidence_id[0].customer_id;
    const fid = typeof fc === 'object' ? fc.customer_id : fc;
    if (fid) return String(fid).trim();
  }
  const c = item.customer_id;
  if (typeof c === 'string') return c.trim();
  if (c && typeof c === 'object' && c.customer_id) return String(c.customer_id).trim();
  return '';
}

function extractOfficialDoneAtWib(item) {
  if (!item) return { date: '', source: '' };
  const reqIkr = item.request_ikr_id || item.customer_id?.request_ikr_id || null;
  if (reqIkr?.done_at) {
    const wib = formatUtcToWib(reqIkr.done_at);
    if (wib) return { date: wib, source: 'request_ikr_id.done_at' };
  }

  const subRaw = item.submit_request_ikr_id || item.customer_id?.submit_request_ikr_id || null;
  const sub = Array.isArray(subRaw) ? subRaw[0] : subRaw;
  if (sub && String(sub.task || '').toLowerCase() === 'installation' && String(sub.status || '').toLowerCase() === 'done' && sub.updated_at) {
    const wib = formatUtcToWib(sub.updated_at);
    if (wib) return { date: wib, source: 'submit_request_ikr_id.updated_at' };
  }

  const bills = Array.isArray(item.billing_id)
    ? item.billing_id
    : (Array.isArray(item.customer_id?.billing_id) ? item.customer_id.billing_id : []);
  const initialBill = bills.find(b => b && b.payment_date && (b.type === 'initial' || Number(b.billing_number) === 1));
  if (initialBill?.payment_date) {
    const raw = String(initialBill.payment_date).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      return { date: `${raw} 00:00:00`, source: 'billing_initial.payment_date' };
    }
    const wib = formatUtcToWib(raw);
    if (wib) return { date: wib, source: 'billing_initial.payment_date' };
  }

  return { date: '', source: '' };
}

async function resolveValidHeaders() {
  const candidates = [];
  const envTok = (process.env.STARLITE_PARTNER_TOKEN || process.env.VITE_STARLITE_PARTNER_TOKEN || '').trim();
  if (envTok) candidates.push(envTok.startsWith('Bearer ') ? envTok : `Bearer ${envTok}`);
  candidates.push(FALLBACK_PARTNER_TOKEN);

  for (const tok of candidates) {
    const hdrs = {
      Authorization: tok,
      Accept: 'application/json',
      ...(process.env.STARLITE_PARTNER_COOKIE ? { Cookie: process.env.STARLITE_PARTNER_COOKIE } : {}),
    };
    try {
      const res = await fetch(`${STARLITE_BASE}/customer/active?page=1&page_size=1`, {
        headers: hdrs,
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) return hdrs;
    } catch (_e) {}
  }
  throw new Error('Semua token Starlite API gagal autentikasi.');
}

async function fetchJsonRetry(url, headers, maxRetries = 4) {
  let lastErr = '';
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch(url, { headers, signal: controller.signal });
      if (res.ok) {
        const json = await res.json();
        clearTimeout(timer);
        return json;
      }
      clearTimeout(timer);
      lastErr = `HTTP ${res.status}`;
      if (res.status === 400 || res.status === 404) break;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err?.name === 'AbortError' ? 'Timeout 25s' : (err?.message || 'Network/Timeout');
    }
    if (attempt < maxRetries) {
      await new Promise(r => setTimeout(r, (attempt + 1) * 1500));
    }
  }
  throw new Error(`${lastErr} pada ${url}`);
}

async function runPool(items, concurrency, workerFn) {
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const current = items[idx++];
      await workerFn(current);
    }
  });
  await Promise.all(workers);
}

async function fetchAllPagesForUrl(label, baseUrlNoPage, headers, resultsMap, sourceTag) {
  const first = await fetchJsonRetry(`${baseUrlNoPage}&page=1&page_size=10`, headers);
  const totalCount = Number(first?.count || 0);
  const firstItems = Array.isArray(first?.data) ? first.data : [];
  const pageSize = firstItems.length || 10;
  const totalPages = totalCount > 0 ? Math.ceil(totalCount / pageSize) : (firstItems.length > 0 ? 1 : 0);

  let foundCount = 0;
  let withDoneAt = 0;
  let failedPages = 0;

  const ingest = (items) => {
    for (const item of items) {
      const id = extractCustomerId(item);
      if (!id) continue;
      foundCount++;
      const { date, source } = extractOfficialDoneAtWib(item);
      if (date) {
        withDoneAt++;
        const idUp = id.toUpperCase();
        const prev = resultsMap.get(idUp);
        // Prioritaskan request_ikr_id.done_at dibanding fallback lain
        if (!prev || (prev.source !== 'request_ikr_id.done_at' && source === 'request_ikr_id.done_at')) {
          resultsMap.set(idUp, { id_pelanggan: id, date, source, endpoint: sourceTag });
        }
      }
    }
  };

  ingest(firstItems);

  if (totalPages > 1) {
    const pages = [];
    for (let p = 2; p <= totalPages; p++) pages.push(p);

    let donePages = 1;
    await runPool(pages, CONCURRENCY, async (p) => {
      try {
        const json = await fetchJsonRetry(`${baseUrlNoPage}&page=${p}&page_size=10`, headers);
        ingest(Array.isArray(json?.data) ? json.data : []);
      } catch (err) {
        failedPages++;
        console.warn(`   [WARN] ${label} hal ${p} gagal: ${err.message}`);
      }
      donePages++;
      if (donePages % 50 === 0 || donePages === totalPages) {
        console.log(`   ${label}: ${donePages}/${totalPages} hal (terambil ${foundCount}, ada done_at ${withDoneAt})`);
      }
    });
  } else {
    console.log(`   ${label}: ${totalPages}/${totalPages} hal (terambil ${foundCount}, ada done_at ${withDoneAt})`);
  }

  return { totalCount, totalPages, foundCount, withDoneAt, failedPages };
}

async function fetchAllExistingSupabase() {
  const existingMap = new Map();
  const pageSize = 1000;
  let from = 0;
  while (true) {
    const url = `${SUPABASE_URL}/rest/v1/data_pelanggan?select=id_pelanggan,tgl_ikr,tgl_aktivasi,status_ikr,status_aktivasi&order=id_pelanggan.asc&offset=${from}&limit=${pageSize}`;
    const res = await fetch(url, {
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
      },
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error(`Supabase fetch gagal HTTP ${res.status}: ${await res.text()}`);
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) break;
    for (const r of rows) {
      if (r?.id_pelanggan) {
        existingMap.set(String(r.id_pelanggan).trim().toUpperCase(), r);
      }
    }
    if (rows.length < pageSize) break;
    from += pageSize;
  }
  return existingMap;
}

async function upsertBatch(rows) {
  const url = `${SUPABASE_URL}/rest/v1/data_pelanggan?on_conflict=id_pelanggan`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify(rows),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) {
    throw new Error(`Supabase upsert gagal HTTP ${res.status}: ${await res.text()}`);
  }
}

async function main() {
  const t0 = Date.now();
  console.log('=================================================================');
  console.log(`PELURUSAN tgl_ikr & tgl_aktivasi DARI STARLITE API${DRY_RUN ? ' [DRY RUN]' : ''}`);
  console.log('=================================================================');

  const [headers, existingMap] = await Promise.all([
    resolveValidHeaders(),
    fetchAllExistingSupabase(),
  ]);
  console.log(`Database Supabase dimuat: ${existingMap.size} pelanggan eksisting.\n`);

  const apiDateMap = new Map();
  let totalFailedPages = 0;

  // Helper flush bertahap per stasiun / endpoint agar langsung tersimpan ke Supabase
  const normDay = (val) => {
    const s = String(val || '').trim();
    const m1 = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (m1) return `${m1[1]}-${m1[2].padStart(2, '0')}-${m1[3].padStart(2, '0')}`;
    const m2 = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
    if (m2) return `${m2[3]}-${m2[2].padStart(2, '0')}-${m2[1].padStart(2, '0')}`;
    const m3 = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2})(?:\D|$)/);
    if (m3) return `20${m3[3]}-${m3[2].padStart(2, '0')}-${m3[1].padStart(2, '0')}`;
    return '';
  };

  let matchedExisting = 0;
  let alreadyExact = 0;
  let filledFromEmpty = 0;
  let dateDayChanged = 0;
  let formatOrTimeFixed = 0;
  let totalSaved = 0;
  const processedIds = new Set();
  const sampleDayChanges = [];

  const flushBatchToSupabase = async (label, batchMap) => {
    const updates = [];
    const nowIso = new Date().toISOString();
    for (const [idUp, apiRec] of batchMap.entries()) {
      if (processedIds.has(idUp)) continue;
      const ex = existingMap.get(idUp);
      if (!ex) continue;
      processedIds.add(idUp);
      matchedExisting++;

      const exAkt = String(ex.tgl_aktivasi || '').trim();
      const exIkr = String(ex.tgl_ikr || '').trim();
      const target = apiRec.date;

      if (exAkt === target && exIkr === target) {
        alreadyExact++;
        continue;
      }

      const oldDay = normDay(exAkt);
      const newDay = target.slice(0, 10);
      if (!oldDay) {
        filledFromEmpty++;
      } else if (oldDay !== newDay) {
        dateDayChanged++;
        if (sampleDayChanges.length < 15) {
          sampleDayChanges.push({ id: ex.id_pelanggan, oldAkt: exAkt, newAkt: target, endpoint: apiRec.endpoint });
        }
      } else {
        formatOrTimeFixed++;
      }

      updates.push({
        id_pelanggan: ex.id_pelanggan,
        tgl_ikr: target,
        tgl_aktivasi: target,
        updated_at: nowIso,
      });
    }

    if (!DRY_RUN && updates.length > 0) {
      const BATCH = 400;
      for (let i = 0; i < updates.length; i += BATCH) {
        await upsertBatch(updates.slice(i, i + BATCH));
      }
      totalSaved += updates.length;
      console.log(`   [SAVED] ${label}: ${updates.length} baris diperbarui di Supabase (kumulatif tersimpan: ${totalSaved})`);
    } else if (updates.length > 0) {
      totalSaved += updates.length;
    }
  };

  // 1. Pelanggan Aktif per stasiun (simpan langsung tiap stasiun selesai)
  if (!skipActive) {
    const stationEntries = stationsArg
      ? Object.entries(PARTNER_STATION_IDS).filter(([name]) =>
          stationsArg.split(',').map(s => s.trim().toLowerCase()).includes(name.toLowerCase())
        )
      : Object.entries(PARTNER_STATION_IDS);
    console.log(`[1/3] Menarik /mitra/customer/active (${stationEntries.map(([n]) => n).join(', ')})...`);
    for (const [stName, partnerId] of stationEntries) {
      const stMap = new Map();
      const stat = await fetchAllPagesForUrl(
        `Active/${stName}`,
        `${STARLITE_BASE}/customer/active?sales_partner_id=${partnerId}`,
        headers,
        stMap,
        'active'
      );
      totalFailedPages += stat.failedPages;
      for (const [k, v] of stMap.entries()) apiDateMap.set(k, v);
      await flushBatchToSupabase(`Active/${stName}`, stMap);
    }
  }

  // 2. Pelanggan Jatuh Tempo (Isolir, Ready to Dismantle, Dismantling, Dismantled)
  if (!skipSuspend) {
    console.log('\n[2/3] Menarik /mitra/customer/suspend (Isolir & Dismantle)...');
    const suspMap = new Map();
    const suspStat = await fetchAllPagesForUrl(
      'Suspend/JatuhTempo',
      `${STARLITE_BASE}/customer/suspend?sort_order=DESC`,
      headers,
      suspMap,
      'suspend'
    );
    totalFailedPages += suspStat.failedPages;
    for (const [k, v] of suspMap.entries()) apiDateMap.set(k, v);
    await flushBatchToSupabase('Suspend/JatuhTempo', suspMap);
  }

  // 3. Pelanggan Fasum Aktif
  if (!skipFasum) {
    console.log('\n[3/3] Menarik /mitra/fasum/active...');
    const fasumMap = new Map();
    const fasumStat = await fetchAllPagesForUrl(
      'Fasum/Active',
      `${STARLITE_BASE}/fasum/active?sort_order=DESC`,
      headers,
      fasumMap,
      'fasum'
    );
    totalFailedPages += fasumStat.failedPages;
    for (const [k, v] of fasumMap.entries()) apiDateMap.set(k, v);
    await flushBatchToSupabase('Fasum/Active', fasumMap);
  }

  console.log(`\nTotal unik pelanggan dengan tanggal resmi dari Starlite API: ${apiDateMap.size}`);
  console.log(`Total halaman gagal (jika ada): ${totalFailedPages}`);

  console.log('\n--- RINGKASAN PERBANDINGAN ---');
  console.log(`Cocok dengan data_pelanggan Supabase : ${matchedExisting}`);
  console.log(`Sudah persis sama (YYYY-MM-DD HH:MM) : ${alreadyExact}`);
  console.log(`Diperbarui total                     : ${totalSaved}`);
  console.log(`  - Diisi dari kosong/null           : ${filledFromEmpty}`);
  console.log(`  - Tanggal hari berubah (dikoreksi) : ${dateDayChanged}`);
  console.log(`  - Format/jam diseragamkan          : ${formatOrTimeFixed}`);

  if (sampleDayChanges.length > 0) {
    console.log('\nContoh koreksi tanggal hari (maks 15):');
    for (const s of sampleDayChanges) {
      console.log(`  - ${s.id} [${s.endpoint}]: "${s.oldAkt}" -> "${s.newAkt}"`);
    }
  }

  const durSec = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\nTotal durasi: ${durSec} detik.`);
}

main().catch((err) => {
  console.error('FATAL ERROR:', err);
  process.exit(1);
});

