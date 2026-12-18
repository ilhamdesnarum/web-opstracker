// =========================================================================
// SERVICE: BAST PARTNER STARLITE (Aktivasi Web Partner Hari Ini)
// =========================================================================
// Menarik data BAST (pelanggan aktif baru hari ini) langsung dari API Partner
// untuk dikomparasikan dengan Report Petugas Lapangan di OpsTracker.
// =========================================================================

import { toProperCase, standardizeDate } from '../utils.js';

const DEFAULT_PARTNER_TOKEN = "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6IjA2ODA4N2Q5LTQ3MjItNDMxMi05OTAzLTg0YzJhYTViYmU0NiIsIm5hbWUiOiJBREkgUFJBU0VUWU8iLCJwaG9uZV9udW1iZXIiOiI2MjgxMjM0NTY5NSIsImVtYWlsIjoic3VwcG9ydEByYW5ldC5pZCIsInBhcnRuZXJfbWFzdGVyX2lkIjpbImZjN2E0YTFkLWY2ZDMtNGQxNi05MDBkLTFhYTk3MTU0OGFkMSJdLCJwYXJ0bmVyX25hbWUiOlsiREVTTkFSVU0gSkFZQSBBS0FTSEEiXSwibGFzdF9wYXNzd29yZF91cGRhdGUiOm51bGwsImlhdCI6MTc4NTkzNjM1NCwiZXhwIjoxODE3NDcyMzU0fQ.AIeceSlBn_Xe4CRtLZ8IIUqWwn2T3fZOjc-Ybq_gKsM";

export function getTodayWibDateString() {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  } catch (_e) {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
}

export function formatToWibDate(dateInput) {
  if (!dateInput) return null;
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);
}

export function formatToWibTime(dateInput) {
  if (!dateInput) return "00:00";
  const s = String(dateInput).trim();

  // If ISO string with T
  if (s.includes('T')) {
    const d = new Date(s);
    if (!isNaN(d.getTime())) {
      return new Intl.DateTimeFormat('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Jakarta'
      }).format(d).replace('.', ':');
    }
  }

  // Check HH:mm or HH.mm anywhere in string (e.g. "13-10-26, 10.58" or "10:20:00")
  const timeMatch = s.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/);
  if (timeMatch) {
    return `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`;
  }

  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Jakarta'
    }).format(d).replace('.', ':');
  }

  return "00:00";
}

export function cleanStationName(raw) {
  if (!raw) return 'Tanpa Stasiun';
  let s = String(raw).trim();
  if (s.includes('ST-')) {
    s = s.split('ST-')[1].trim();
  }
  let proper = toProperCase(s);
  if (proper.toLowerCase() === 'tawang') proper = 'Semarang Tawang';
  return proper;
}

// In-memory cache & sessionStorage cache to prevent empty flash on F5 and spamming partner API
const BAST_SESSION_STORAGE_KEY = 'opstracker_bast_live_cache';
let bastMemoryCache = {
  date: null,
  timestamp: 0,
  data: []
};
const inFlightBastRequests = new Map();

export function getCachedBastToday(targetDate = null) {
  const todayWib = targetDate || getTodayWibDateString();
  const now = Date.now();
  if (bastMemoryCache.date === todayWib && Array.isArray(bastMemoryCache.data) && bastMemoryCache.data.length > 0) {
    return {
      data: bastMemoryCache.data,
      lastSync: bastMemoryCache.timestamp ? new Date(bastMemoryCache.timestamp) : null
    };
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(BAST_SESSION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.date === todayWib && Array.isArray(parsed?.data) && parsed.data.length > 0 && (now - Number(parsed.timestamp || 0) < 15 * 60 * 1000)) {
          bastMemoryCache = {
            date: parsed.date,
            timestamp: Number(parsed.timestamp || now),
            data: parsed.data
          };
          return {
            data: parsed.data,
            lastSync: new Date(bastMemoryCache.timestamp)
          };
        }
      }
    }
  } catch (_e) {}
  return { data: [], lastSync: null };
}

/**
 * Fetch BAST customers activated on web partner today
 * @param {string} targetDate - Date in YYYY-MM-DD format (defaults to WIB today)
 * @param {boolean} forceRefresh - If true, bypasses the in-memory cache
 */
export async function fetchPartnerBastToday(targetDate, forceRefresh = false) {
  const todayWib = getTodayWibDateString();
  const dateToFetch = targetDate || todayWib;

  // Hanya fetch live dari Partner API jika tanggal yang diminta adalah HARI INI
  const isTargetToday = dateToFetch === todayWib;

  const now = Date.now();
  // Gunakan cache jika masih valid (< 20 detik) dan tanggal sama
  if (!forceRefresh && bastMemoryCache.date === dateToFetch && (now - bastMemoryCache.timestamp < 20000) && bastMemoryCache.data.length > 0) {
    return {
      success: true,
      count: bastMemoryCache.data.length,
      data: bastMemoryCache.data,
      isLive: true,
      isComplete: true,
      lastSync: new Date(bastMemoryCache.timestamp)
    };
  }

  // Jika bukan hari ini, kembalikan kosong / tandai bukan live API
  if (!isTargetToday) {
    return {
      success: true,
      count: 0,
      data: [],
      isLive: false,
      isComplete: true,
      message: 'Live Partner API hanya menyediakan BAST hari ini'
    };
  }

  // Coalesce panggilan bersamaan (mis. App.jsx + DashboardView saat F5) menjadi 1 request
  if (inFlightBastRequests.has(dateToFetch)) {
    return inFlightBastRequests.get(dateToFetch);
  }

  const token = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_STARLITE_PARTNER_TOKEN)
    ? import.meta.env.VITE_STARLITE_PARTNER_TOKEN
    : DEFAULT_PARTNER_TOKEN;

  const partnerBaseUrl = (typeof window !== 'undefined' && (
    window.location.hostname === 'localhost' || 
    window.location.hostname === '127.0.0.1' || 
    (typeof import.meta !== 'undefined' && import.meta.env?.DEV)
  ))
    ? '/api-mitra/mitra'
    : 'https://api-mitra.starliteindonesia.com/mitra';

  const fetchJsonWithRetry = async (url, maxRetries = 1) => {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);
      try {
        const res = await fetch(url, {
          headers: {
            'Authorization': token,
            'Accept': 'application/json'
          },
          signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (res.ok) {
          const json = await res.json();
          return { ok: true, data: Array.isArray(json?.data) ? json.data : [] };
        }
        if (attempt === maxRetries) return { ok: false, data: [] };
      } catch (_err) {
        clearTimeout(timeoutId);
        if (attempt === maxRetries) return { ok: false, data: [] };
      }
      await new Promise(r => setTimeout(r, 500));
    }
    return { ok: false, data: [] };
  };

  const runPromise = (async () => {
    try {
      // 1. Ambil Pelanggan Reguler Aktif (halaman 1 sampai 5 secara paralel -> cover hingga 50 aktivasi terbaru)
      const pages = [1, 2, 3, 4, 5];
      const regPromises = pages.map(async (page) => {
        const res = await fetchJsonWithRetry(`${partnerBaseUrl}/customer/active?page=${page}&page_size=10&sort_order=DESC`, 1);
        return {
          ok: res.ok,
          rows: res.data.map(item => ({ ...item, is_fasum: false }))
        };
      });

      // 2. Ambil Fasum Aktif (halaman 1 dan 2 secara paralel)
      const fasumPages = [1, 2];
      const fasumPromises = fasumPages.map(async (page) => {
        const res = await fetchJsonWithRetry(`${partnerBaseUrl}/fasum/active?page=${page}&page_size=10&sort_order=DESC`, 1);
        return {
          ok: res.ok,
          rows: res.data.map(item => ({ ...item, is_fasum: true, source: 'fasum' }))
        };
      });

      const [regResults, fasumResults] = await Promise.all([
        Promise.all(regPromises),
        Promise.all(fasumPromises)
      ]);

      const succeededRegPages = regResults.filter(r => r.ok).length;
      const failedRegPages = regResults.length - succeededRegPages;

      // Jika seluruh endpoint reguler gagal/timeout saat F5, jangan timpa cache atau state BAST dengan []
      if (succeededRegPages === 0) {
        return {
          success: false,
          count: 0,
          data: [],
          isLive: false,
          isComplete: false,
          error: 'API Partner sedang sibuk/timeout saat memuat BAST.'
        };
      }

      const allCustomers = [
        ...regResults.flatMap(r => r.rows),
        ...fasumResults.flatMap(r => r.rows)
      ];

      const uniqueMap = new Map();

      for (const c of allCustomers) {
        if (!c) continue;
        const rawId = c.customer_id && typeof c.customer_id === 'object' ? c.customer_id.customer_id : (c.customer_id || c.id);
        const idPelanggan = String(rawId || '').trim();
        if (!idPelanggan || uniqueMap.has(idPelanggan)) continue;

        const ikrDoneAt = c.request_ikr_id?.done_at;
        const ikrTask = c.submit_request_ikr_id?.task;
        const ikrUpdated = c.submit_request_ikr_id?.updated_at;
        const createdAts = c.created_ats || c.created_at;

        // Jika IKR pelanggan ini sudah pernah selesai di tanggal lampau (sebelum hari ini),
        // lewati karena ini pelanggan lama (misal tiket visit/gangguan) dan bukan BAST baru hari ini
        if (ikrDoneAt && formatToWibDate(ikrDoneAt) !== dateToFetch) {
          continue;
        }

        // Tentukan timestamp BAST / Aktivasi terbaik pada targetDate
        let bestTimestamp = null;
        if (ikrDoneAt && formatToWibDate(ikrDoneAt) === dateToFetch) {
          bestTimestamp = ikrDoneAt;
        } else if (ikrTask === 'installation' && formatToWibDate(ikrUpdated) === dateToFetch) {
          bestTimestamp = ikrUpdated;
        } else if (formatToWibDate(createdAts) === dateToFetch) {
          bestTimestamp = createdAts;
        } else if (Array.isArray(c.billing_id)) {
          const todayBilling = c.billing_id.find(b => b.payment_date === dateToFetch || formatToWibDate(b.created_at) === dateToFetch);
          if (todayBilling) bestTimestamp = todayBilling.payment_date || todayBilling.created_at;
        }

        if (bestTimestamp) {
          const rawStation = c.customer_id?.sales_partner_id?.name || c.sales_partner_id?.name || c.sales_id?.sales_partner_id?.name || '';
          const station = cleanStationName(rawStation);
          const nama = c.name || c.customer_id?.name || 'Tanpa Nama';
          const jam = formatToWibTime(bestTimestamp);
          const isFasum = Boolean(c.is_fasum || c.source === 'fasum' || c.fasum_status || (nama && nama.toUpperCase().includes('(FASUM)')));

          uniqueMap.set(idPelanggan, {
            idPelanggan,
            namaPelanggan: nama,
            stasiun: station,
            jam,
            rawTimestamp: bestTimestamp,
            isFasum,
            rawPartnerData: c
          });
        }
      }

      const items = Array.from(uniqueMap.values());

      // Jika hasil kosong padahal ada halaman gagal, jangan racuni cache dengan []
      if (items.length === 0 && failedRegPages > 0) {
        return {
          success: false,
          count: 0,
          data: [],
          isLive: false,
          isComplete: false,
          error: 'Sebagian halaman BAST Partner gagal dimuat.'
        };
      }

      // Simpan ke memory cache dan sessionStorage hanya jika sukses valid
      bastMemoryCache = {
        date: dateToFetch,
        timestamp: Date.now(),
        data: items
      };
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem(BAST_SESSION_STORAGE_KEY, JSON.stringify(bastMemoryCache));
        }
      } catch (_e) {}

      return {
        success: true,
        count: items.length,
        data: items,
        isLive: true,
        isComplete: failedRegPages === 0,
        lastSync: new Date()
      };
    } catch (err) {
      console.warn("⚠️ Gagal mengambil live BAST Partner API:", err);
      return {
        success: false,
        count: 0,
        data: [],
        isComplete: false,
        error: err?.message || 'Gagal memuat'
      };
    } finally {
      inFlightBastRequests.delete(dateToFetch);
    }
  })();

  inFlightBastRequests.set(dateToFetch, runPromise);
  return runPromise;
}

/**
 * Komparasikan data BAST Web Partner dengan Laporan Petugas Lapangan
 */
export function compareBastWithFieldReports(bastList, pelangganData, targetDate) {
  const normalizedTargetDate = targetDate || getTodayWibDateString();

  // 1. Ambil seluruh aktivasi lapangan pada tanggal tersebut
  const fieldActivations = (pelangganData || []).filter(p => {
    const isAktif = String(p.status_aktivasi || p.aktivasi || p.statusAktivasi || '').toLowerCase().includes('sudah') ||
                    String(p.status_aktivasi || p.aktivasi || p.statusAktivasi || '').toLowerCase() === 'aktif';
    const rawTgl = p.tglAktivasi || p.timestampAktivasi || (isAktif ? (p.tanggalRegistrasi || p.createdAt) : '');
    const tAkt = standardizeDate(rawTgl);
    return tAkt === normalizedTargetDate && isAktif;
  });

  const fieldMap = new Map();
  fieldActivations.forEach(p => {
    const id = String(p.idPelanggan || p.id_pelanggan || '').trim().toUpperCase();
    if (id) fieldMap.set(id, p);
  });

  const bastMap = new Map();
  (bastList || []).forEach(b => {
    const id = String(b.idPelanggan || '').trim().toUpperCase();
    if (id) bastMap.set(id, b);
  });

  // Pelanggan di BAST Web Partner yang belum ada laporan petugas
  const bastOnly = [];
  (bastList || []).forEach(b => {
    const id = String(b.idPelanggan || '').trim().toUpperCase();
    if (!fieldMap.has(id)) {
      bastOnly.push(b);
    }
  });

  // Pelanggan di Laporan Lapangan yang belum aktif / belum BAST di Web Partner
  const fieldOnly = [];
  fieldActivations.forEach(p => {
    const id = String(p.idPelanggan || p.id_pelanggan || '').trim().toUpperCase();
    if (!bastMap.has(id)) {
      fieldOnly.push(p);
    }
  });

  // Pelanggan yang sinkron (ada di BAST dan ada di Laporan Lapangan)
  const matched = [];
  (bastList || []).forEach(b => {
    const id = String(b.idPelanggan || '').trim().toUpperCase();
    if (fieldMap.has(id)) {
      matched.push({
        bast: b,
        field: fieldMap.get(id)
      });
    }
  });

  return {
    totalBast: bastList ? bastList.length : 0,
    totalField: fieldActivations.length,
    selisih: (bastList ? bastList.length : 0) - fieldActivations.length,
    matched,
    bastOnly,
    fieldOnly
  };
}

export const STARLITE_OBS_BASE_URL = 'https://codify.obs.ap-southeast-4.myhuaweicloud.com/IJE-FTTH_09122024/devel/assets/';

export function buildStarliteAssetUrl(path) {
  if (!path) return null;
  const clean = String(path).trim();
  if (!clean) return null;
  if (/^https?:\/\//i.test(clean)) return clean;
  return `${STARLITE_OBS_BASE_URL}${clean.replace(/^\/+/, '')}`;
}

function parseIkrNameArray(raw) {
  if (!raw) return '';
  if (Array.isArray(raw)) return raw.map(s => String(s || '').trim()).filter(Boolean).join(', ');
  const str = String(raw).trim();
  if (str.startsWith('[')) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) return parsed.map(s => String(s || '').trim()).filter(Boolean).join(', ');
    } catch (_e) {}
  }
  return str;
}

/**
 * Mengambil informasi lengkap BAST (foto dokumentasi Huawei Cloud OBS, ODP, Port, Precon, SN ONT, OPM, Nama IKR)
 * dari API Partner Starlite berdasarkan ID Pelanggan (mis. WB759, A0039).
 */
export async function fetchCustomerBastDetail(customerId) {
  const cleanId = String(customerId || '').trim();
  if (!cleanId) {
    return { success: false, error: 'ID Pelanggan tidak valid.' };
  }

  const token = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_STARLITE_PARTNER_TOKEN)
    ? import.meta.env.VITE_STARLITE_PARTNER_TOKEN
    : DEFAULT_PARTNER_TOKEN;
  const authHeader = token.startsWith('Bearer ') ? token : `Bearer ${token}`;

  const isLocal = typeof window !== 'undefined' && (
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    (typeof import.meta !== 'undefined' && import.meta.env?.DEV)
  );
  const baseUrl = isLocal ? '/api-mitra/mitra' : 'https://api-mitra.starliteindonesia.com/mitra';
  const headers = { 'Authorization': authHeader, 'Accept': 'application/json' };
  const targetUpper = cleanId.toUpperCase();

  const findExactCustomer = (list) => {
    if (!Array.isArray(list)) return null;
    return list.find(item => {
      const cid = String(item?.customer_id?.customer_id || item?.customer_id || '').trim().toUpperCase();
      return cid === targetUpper;
    }) || null;
  };

  try {
    let matchedItem = null;
    let sourceEndpoint = 'active';

    // 1. Cari di /customer/active -> fallback /customer/suspend -> fallback /customer/new
    const searchEndpoints = [
      { key: 'active', url: `${baseUrl}/customer/active?page=1&page_size=10&search=${encodeURIComponent(cleanId)}` },
      { key: 'suspend', url: `${baseUrl}/customer/suspend?page=1&page_size=10&search=${encodeURIComponent(cleanId)}` },
      { key: 'new', url: `${baseUrl}/customer/new?page=1&page_size=10&search=${encodeURIComponent(cleanId)}` }
    ];

    for (const ep of searchEndpoints) {
      const res = await fetch(ep.url, { headers, signal: AbortSignal.timeout(12000) });
      if (!res.ok) continue;
      const json = await res.json().catch(() => ({}));
      const found = findExactCustomer(json?.data);
      if (found) {
        matchedItem = found;
        sourceEndpoint = ep.key;
        break;
      }
    }

    if (!matchedItem) {
      return { success: false, error: `Data pelanggan ${cleanId} tidak ditemukan di Portal Mitra Starlite.` };
    }

    // 2. Ambil detail lengkap via /customer/active/{uuid} jika tersedia agar submit_request_ikr_id & opm_id lengkap
    let detailObj = matchedItem;
    const uuid = matchedItem.id || matchedItem.customer_id?.id;
    if (uuid && (sourceEndpoint === 'active' || sourceEndpoint === 'suspend')) {
      try {
        const detailRes = await fetch(`${baseUrl}/customer/active/${encodeURIComponent(uuid)}`, {
          headers,
          signal: AbortSignal.timeout(12000)
        });
        if (detailRes.ok) {
          const detailJson = await detailRes.json().catch(() => ({}));
          if (detailJson?.data && typeof detailJson.data === 'object') {
            detailObj = detailJson.data;
          }
        }
      } catch (_e) {
        // Tetap gunakan matchedItem dari hasil pencarian jika endpoint detail gagal
      }
    }

    const reqIkr = detailObj.request_ikr_id || {};
    const installInfo = Array.isArray(detailObj.installation_info_id) && detailObj.installation_info_id.length > 0
      ? detailObj.installation_info_id[0]
      : null;
    const ontInfo = Array.isArray(detailObj.ont_id) && detailObj.ont_id.length > 0
      ? detailObj.ont_id[0]
      : null;
    const submitList = Array.isArray(detailObj.submit_request_ikr_id) ? detailObj.submit_request_ikr_id : [];

    // Ambil WO instalasi terbaru dari submit_request_ikr_id
    const installWo = submitList.find(w => String(w?.task || '').toLowerCase() === 'installation') || submitList[0] || null;
    const visitInfo = Array.isArray(installWo?.ikr_visit_id) && installWo.ikr_visit_id.length > 0
      ? installWo.ikr_visit_id[0]
      : null;

    // Kumpulkan semua data OPM dari seluruh submit_request_ikr_id
    const opmEntries = [];
    for (const wo of submitList) {
      if (Array.isArray(wo?.opm_id)) {
        for (const opm of wo.opm_id) {
          if (opm) opmEntries.push(opm);
        }
      }
    }

    const ikrName = String(
      installWo?.ikr_id?.name ||
      parseIkrNameArray(reqIkr.ikr_name) ||
      ''
    ).trim();

    const photos = [];
    const pushPhoto = (key, label, path, caption = '', badge = '') => {
      const url = buildStarliteAssetUrl(path);
      if (url) {
        photos.push({ key, label, url, caption: String(caption || '').trim(), badge });
      }
    };

    pushPhoto('homepass', 'Foto Rumah', reqIkr.ikr_homepass_url, reqIkr.ikr_homepass_latlong);
    pushPhoto('odppass', 'Foto ODP', reqIkr.ikr_odppass_url, reqIkr.ikr_odppass_latlong);
    pushPhoto('inside_odp', 'Foto Dalam ODP', reqIkr.inside_odp_url, reqIkr.inside_odppass_latlong || reqIkr.inside_odp_latlong);

    opmEntries.forEach((opm, idx) => {
      const opmType = String(opm.type || '').toUpperCase();
      const opmLabel = opmType === 'ODP' ? 'Foto OPM ODP' : opmType === 'ONT' ? 'Foto OPM ONT' : `Foto OPM ${opmType || idx + 1}`;
      const opmVal = opm.value ? `${opm.value} dBm` : '';
      pushPhoto(`opm_${idx}`, opmLabel, opm.url, opm.description, opmVal);
    });

    pushPhoto('modempass', 'Foto ONT', reqIkr.ikr_modempass_url || visitInfo?.ont_photo_url, reqIkr.ikr_modempass_latlong);
    pushPhoto('speedtest', 'Foto Speedtest', reqIkr.ikr_speedtest_url, reqIkr.ikr_speedtest_latlong);
    pushPhoto('sign', 'Tanda Tangan', visitInfo?.sign_photo_url, '');

    return {
      success: true,
      data: {
        uuid,
        customerId: detailObj.customer_id || cleanId,
        customerName: detailObj.name || '',
        status: detailObj.status || '',
        ikrName,
        leadName: String(installWo?.ikr_lead_id?.name || '').trim(),
        odp: installInfo?.device_id?.code || '',
        port: installInfo?.port_number != null ? String(installInfo.port_number) : '',
        precon: installInfo?.precon_cable_length ? `${installInfo.precon_cable_length}m` : '',
        brandOnt: ontInfo?.brand || visitInfo?.brand_ont || '',
        snOnt: ontInfo?.serial_number || visitInfo?.sn_ont || '',
        doneAt: reqIkr.done_at || visitInfo?.done_at || null,
        opmSummary: opmEntries
          .filter(o => o.value)
          .map(o => `${String(o.type || 'OPM').toUpperCase()}: ${o.value} dBm`)
          .join(' • '),
        photos
      }
    };
  } catch (err) {
    return {
      success: false,
      error: err?.message || 'Gagal memuat data BAST dari API Starlite.'
    };
  }
}
