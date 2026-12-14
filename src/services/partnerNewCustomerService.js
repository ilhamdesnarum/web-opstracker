// =========================================================================
// SERVICE: SINKRONISASI CEPAT PELANGGAN BARU (API PARTNER -> SUPABASE)
// =========================================================================
// Hanya menarik pelanggan baru (endpoint /mitra/customer/new), TANPA update status
// lama (suspend/dismantle) agar proses selesai dalam hitungan detik.
// - 11 Stasiun dijalankan secara paralel
// - Maksimal 3 halaman per stasiun (30 data)
// - Sort: DESC (terbaru lebih dulu)
// - Early Exit: Begitu menemukan data yang sudah ada di database, langsung
//   stop paging stasiun tersebut.
// =========================================================================

import { logActivity } from './activityLogService.js';

const DEFAULT_PARTNER_TOKEN = "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6IjA2ODA4N2Q5LTQ3MjItNDMxMi05OTAzLTg0YzJhYTViYmU0NiIsIm5hbWUiOiJBREkgUFJBU0VUWU8iLCJwaG9uZV9udW1iZXIiOiI2MjgxMjM0NTY5NSIsImVtYWlsIjoic3VwcG9ydEByYW5ldC5pZCIsInBhcnRuZXJfbWFzdGVyX2lkIjpbImZjN2E0YTFkLWY2ZDMtNGQxNi05MDBkLTFhYTk3MTU0OGFkMSJdLCJwYXJ0bmVyX25hbWUiOlsiREVTTkFSVU0gSkFZQSBBS0FTSEEiXSwibGFzdF9wYXNzd29yZF91cGRhdGUiOm51bGwsImlhdCI6MTc4NTkzNjM1NCwiZXhwIjoxODE3NDcyMzU0fQ.AIeceSlBn_Xe4CRtLZ8IIUqWwn2T3fZOjc-Ybq_gKsM";

const SUPABASE_URL = "https://jtmferyskpbnacluyafs.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imp0bWZlcnlza3BibmFjbHV5YWZzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODcxMTkxNjksImV4cCI6MjEwMjY5NTE2OX0.QCtYEUipE1wBBQ7hy1wbNu2L7T7P5v4pKqkVEu221Jw";

export const PARTNER_STATION_IDS = {
  "Wadu": "22e3ea03b120584cc7f5f1fc72571f12",
  "Randublatung": "a3371976f338ec30d563cf5ff1bb5ad0",
  "Sulur": "2573f4a2019695eae43dc3ab424fbfcd",
  "Kradenan": "35f1e173a7ed98c3d1fce9353e1e9d91",
  "Brumbung": "a03dd0e8d8f2e878e58c684fbaa64483",
  "Alastua": "e4029158beceeec4420c71ced1ebca9b",
  "Tawang": "972f9a002e04a16e6c423df80e80969c",
  "Kaliwungu": "035f51aa3d54e5e284dd202a04b932c4",
  "Kalibodri": "d027f79d3c452111efc3949dec89a18f",
  "Weleri": "f94232b09359b914871ee59b276711f9",
  "Krengseng": "6e574c1aea5332ef76ef425d07739588"
};

function formatKeWIB(isoString) {
  if (!isoString) return "";
  try {
    const str = String(isoString).trim();
    if (str.endsWith("Z") || str.includes("+") || (str.includes("T") && !str.includes(" "))) {
      const d = new Date(str);
      if (!isNaN(d.getTime())) {
        const wibTime = new Date(d.getTime() + 7 * 60 * 60 * 1000);
        const y = wibTime.getUTCFullYear();
        const m = String(wibTime.getUTCMonth() + 1).padStart(2, "0");
        const day = String(wibTime.getUTCDate()).padStart(2, "0");
        const h = String(wibTime.getUTCHours()).padStart(2, "0");
        const min = String(wibTime.getUTCMinutes()).padStart(2, "0");
        const s = String(wibTime.getUTCSeconds()).padStart(2, "0");
        return `${y}-${m}-${day} ${h}:${min}:${s}`;
      }
    }
    return str.substring(0, 19).replace("T", " ");
  } catch (_e) {
    return String(isoString).substring(0, 19).replace("T", " ");
  }
}

function extractCoordinates(c) {
  let lat = "";
  let lng = "";

  if (c.customer_id && typeof c.customer_id === 'object') {
    if (c.customer_id.latitude !== undefined && c.customer_id.latitude !== null && c.customer_id.latitude !== "") {
      lat = String(c.customer_id.latitude).trim().replace(",", ".");
    }
    if (c.customer_id.longitude !== undefined && c.customer_id.longitude !== null && c.customer_id.longitude !== "") {
      lng = String(c.customer_id.longitude).trim().replace(",", ".");
    }
    if (!lat && c.customer_id.lat) lat = String(c.customer_id.lat).trim().replace(",", ".");
    if (!lng && (c.customer_id.lng || c.customer_id.long)) lng = String(c.customer_id.lng || c.customer_id.long).trim().replace(",", ".");
  }

  if (!lat && c.latitude !== undefined && c.latitude !== null && c.latitude !== "") {
    lat = String(c.latitude).trim().replace(",", ".");
  }
  if (!lng && c.longitude !== undefined && c.longitude !== null && c.longitude !== "") {
    lng = String(c.longitude).trim().replace(",", ".");
  }
  if (!lat && c.lat !== undefined && c.lat !== null && c.lat !== "") {
    lat = String(c.lat).trim().replace(",", ".");
  }
  if (!lng && (c.lng !== undefined || c.long !== undefined)) {
    lng = String(c.lng || c.long).trim().replace(",", ".");
  }

  if ((!lat || !lng) && c.sales_visit_id && typeof c.sales_visit_id === 'object') {
    if (!lat && (c.sales_visit_id.latitude || c.sales_visit_id.lat)) {
      lat = String(c.sales_visit_id.latitude || c.sales_visit_id.lat).trim().replace(",", ".");
    }
    if (!lng && (c.sales_visit_id.longitude || c.sales_visit_id.lng || c.sales_visit_id.long)) {
      lng = String(c.sales_visit_id.longitude || c.sales_visit_id.lng || c.sales_visit_id.long).trim().replace(",", ".");
    }
  }

  if ((!lat || !lng) && c.installation_info_id) {
    const instList = Array.isArray(c.installation_info_id) ? c.installation_info_id : [c.installation_info_id];
    for (const inst of instList) {
      if (!inst) continue;
      if (!lat && (inst.latitude || inst.lat)) lat = String(inst.latitude || inst.lat).trim().replace(",", ".");
      if (!lng && (inst.longitude || inst.lng || inst.long)) lng = String(inst.longitude || inst.lng || inst.long).trim().replace(",", ".");
      if (lat && lng) break;
    }
  }

  return { lat, lng };
}

function extractOdpInfo(c) {
  let odp = "";
  let portOdp = "";

  if (c.installation_info_id) {
    const instList = Array.isArray(c.installation_info_id) ? c.installation_info_id : [c.installation_info_id];
    if (instList.length > 0 && instList[0]) {
      const inst = instList[0];
      portOdp = (inst.port_number !== undefined && inst.port_number !== null) ? String(inst.port_number) : (inst.port ? String(inst.port) : "");
      if (inst.device_id) {
        odp = inst.device_id.code || inst.device_id.name || "";
      }
    }
  }

  if (!odp) {
    odp = c.odp || c.odp_name || c.odp_code || c.fat || c.fat_code || c.fat_name || (c.customer_id && typeof c.customer_id === 'object' ? (c.customer_id.odp || c.customer_id.fat_code || c.customer_id.fat_name) : "") || "";
  }
  if (!portOdp) {
    portOdp = c.port_odp || c.port || c.fat_port || c.odp_port || (c.customer_id && typeof c.customer_id === 'object' ? (c.customer_id.port_odp || c.customer_id.port) : "") || "";
  }

  return { odp, portOdp };
}

function extractRegDate(c) {
  // 1. Prioritaskan created_ats / created_at akun pelanggan di Web Partner (Timestamp resmi UTC -> dikonversi +7 jam ke WIB)
  const createdAtUtc = c.created_ats || c.created_at || (c.customer_id && typeof c.customer_id === 'object' && (c.customer_id.created_ats || c.customer_id.created_at));
  if (createdAtUtc) return formatKeWIB(createdAtUtc);

  // 2. Field registration_date dari Web Partner Starlite
  // CATATAN: Backend Starlite menyimpan registration_date dengan double-subtraction timezone (-14 jam dari waktu nyata WIB).
  // Menambahkan +14 jam mengembalikan waktu registrasi ke jam WIB yang sebenarnya.
  const rawReg = c.registration_date || (c.customer_id && typeof c.customer_id === 'object' && c.customer_id.registration_date) || (c.request_ikr_id && c.request_ikr_id.registration_date);
  if (rawReg) {
    try {
      const str = String(rawReg).trim();
      const d = new Date(str);
      if (!isNaN(d.getTime())) {
        const wibTime = new Date(d.getTime() + 14 * 60 * 60 * 1000);
        const y = wibTime.getUTCFullYear();
        const m = String(wibTime.getUTCMonth() + 1).padStart(2, "0");
        const day = String(wibTime.getUTCDate()).padStart(2, "0");
        const h = String(wibTime.getUTCHours()).padStart(2, "0");
        const min = String(wibTime.getUTCMinutes()).padStart(2, "0");
        const s = String(wibTime.getUTCSeconds()).padStart(2, "0");
        return `${y}-${m}-${day} ${h}:${min}:${s}`;
      }
    } catch (_e) {}
    return formatKeWIB(rawReg);
  }

  return "";
}

function extractSnOnt(c) {
  if (c.ont_id && Array.isArray(c.ont_id) && c.ont_id.length > 0) {
    return c.ont_id[0].sn || c.ont_id[0].serial_number || "";
  }
  return c.sn_ont || c.sn || "";
}

function extractActiveDates(c) {
  let tglAktivasi = "";
  if (c.billing_id && Array.isArray(c.billing_id) && c.billing_id.length > 0) {
    const paidB = c.billing_id.find(x => x.payment_date);
    if (paidB) tglAktivasi = formatKeWIB(paidB.payment_date);
  }
  if (!tglAktivasi && c.request_ikr_id && c.request_ikr_id.updated_at) {
    tglAktivasi = formatKeWIB(c.request_ikr_id.updated_at);
  }
  if (!tglAktivasi && c.created_ats) {
    tglAktivasi = formatKeWIB(c.created_ats);
  }

  let tanggalBerakhir = "";
  if (c.user_ppoe_id && c.user_ppoe_id.yinet_info) {
    try {
      const yinet = typeof c.user_ppoe_id.yinet_info === "string" ? JSON.parse(c.user_ppoe_id.yinet_info) : c.user_ppoe_id.yinet_info;
      if (yinet?.expired_date) tanggalBerakhir = formatKeWIB(yinet.expired_date);
    } catch (_e) {}
  }
  if (!tanggalBerakhir && c.billing_id && Array.isArray(c.billing_id) && c.billing_id.length > 0) {
    const b = c.billing_id.find(x => x.expire_date || x.due_date);
    if (b) tanggalBerakhir = formatKeWIB(b.expire_date || b.due_date);
  }

  const telatBayarHari = (c.count_late_payment_days !== undefined && c.count_late_payment_days !== null && c.count_late_payment_days !== "")
    ? Number(c.count_late_payment_days)
    : null;

  return { tglAktivasi, tanggalBerakhir, telatBayarHari };
}

function extractPartnerBillingAndDevice(item) {
  if (!item) return {};
  const c = (item.customer_id && typeof item.customer_id === 'object') ? item.customer_id : item;

  let latestBill = null;
  if (Array.isArray(c.billing_id) && c.billing_id.length > 0) {
    const validBills = c.billing_id.filter(Boolean);
    validBills.sort((a, b) => {
      const numDiff = Number(b.billing_number || 0) - Number(a.billing_number || 0);
      if (numDiff !== 0) return numDiff;
      return String(b.billing_date || b.expire_date || '').localeCompare(String(a.billing_date || a.expire_date || ''));
    });
    latestBill = validBills[0] || null;
  }

  // Untuk pelanggan baru (/customer/new), bila billing_id ke-2 adalah type='initial' (amount 0),
  // cari billing reguler (amount > 0) untuk info harga & transaksi QRIS jika billing terbaru amount-nya 0.
  const settledBill = Array.isArray(c.billing_id)
    ? (c.billing_id.find(b => b && Number(b.amount) > 0) || latestBill)
    : latestBill;

  const regPkg = c.regional_package_id || latestBill?.regional_package_id || settledBill?.regional_package_id || null;
  const pkg = latestBill?.package_id || regPkg?.package_id || null;
  const tx = Array.isArray(settledBill?.transaction_id) && settledBill.transaction_id.length > 0
    ? settledBill.transaction_id[0]
    : (Array.isArray(latestBill?.transaction_id) && latestBill.transaction_id.length > 0 ? latestBill.transaction_id[0] : null);

  const rawHarga = regPkg?.price ?? settledBill?.amount ?? latestBill?.amount;
  const rawTotal = latestBill?.grand_total ?? settledBill?.grand_total ?? tx?.grand_total ?? rawHarga;
  const rawDuration = regPkg?.duration;
  const rawBillingNum = latestBill?.billing_number;

  const ontFirst = Array.isArray(c.ont_id) && c.ont_id.length > 0 ? c.ont_id[0] : null;
  const ikrVisitFirst = Array.isArray(item.submit_request_ikr_id) && item.submit_request_ikr_id[0]?.ikr_visit_id?.[0]
    ? item.submit_request_ikr_id[0].ikr_visit_id[0]
    : null;
  const leadSales = c.sales_id && typeof c.sales_id === 'object' && c.sales_id.parent_id && typeof c.sales_id.parent_id === 'object'
    ? String(c.sales_id.parent_id.name || '').trim() || null
    : null;

  const rawBayarDate = latestBill?.payment_date || tx?.settlement_date || null;
  const isWaitingFirstPay = item.ikr_status === 'waiting-first-payment' || String(c.first_payment_status || '').toLowerCase() === 'belum bayar';
  const rawGatewayPayStat = latestBill?.payment_status || tx?.payment_status || '';
  const isAlreadySettled = String(rawGatewayPayStat).toLowerCase() === 'settle' || c.first_payment_status === 'Sudah bayar';
  const rawPayStatus = isAlreadySettled
    ? 'settle'
    : (isWaitingFirstPay ? 'Menunggu Pembayaran Pertama' : (rawGatewayPayStat || null));

  const ikrStat = String(item.ikr_status || '').toLowerCase();
  const subReq = Array.isArray(item.submit_request_ikr_id) && item.submit_request_ikr_id.length > 0 ? item.submit_request_ikr_id[0] : null;
  const subStat = String(subReq?.status || '').toLowerCase();
  let partnerStage = null;
  if (isWaitingFirstPay) {
    partnerStage = 'Menunggu Pembayaran Pertama';
  } else if (ikrStat === 'process-activate-internet' || subStat === 'on-progress' || subStat === 'assigned') {
    partnerStage = 'Proses WO IKR';
  } else if (ikrStat === 'process-installation' && (subStat === 'pending' || subReq)) {
    partnerStage = 'Penugasan IKR';
  } else if (ikrStat.includes('waiting') || String(c.status || '').toLowerCase().includes('waiting')) {
    partnerStage = 'Menunggu Jadwal Pemasangan';
  }
  const assignedIkrName = subReq?.ikr_id?.name || item.ikr_id?.name || c.ikr_id?.name || '';
  const leadIkrName = subReq?.ikr_lead_id?.name || item.ikr_lead_id?.name || c.ikr_lead_id?.name || '';
  const resolvedIkrDisplay = assignedIkrName
    ? String(assignedIkrName).trim()
    : (leadIkrName ? `Lead: ${String(leadIkrName).trim()}` : null);

  const out = {};
  if (partnerStage) out.status_partner = partnerStage;
  out.ikr_partner = resolvedIkrDisplay;
  if (pkg?.name) out.nama_paket = String(pkg.name).trim();
  if (rawHarga !== undefined && rawHarga !== null && rawHarga !== '') out.harga_paket = Number(rawHarga);
  if (regPkg?.speed_up_to) out.kecepatan_paket = String(regPkg.speed_up_to).trim();
  if (rawDuration !== undefined && rawDuration !== null && rawDuration !== '') out.masa_berlaku = Number(rawDuration);
  if (rawBayarDate) out.tgl_bayar = String(rawBayarDate).slice(0, 10);
  if (latestBill?.billing_date) out.tgl_terbit = String(latestBill.billing_date).slice(0, 10);
  if (latestBill?.due_date) out.tgl_jatuh_tempo = String(latestBill.due_date).slice(0, 10);
  if (latestBill?.expire_date) out.expire_date_bill = String(latestBill.expire_date).slice(0, 10);
  if (rawBillingNum !== undefined && rawBillingNum !== null && rawBillingNum !== '') out.pembayaran_ke = Number(rawBillingNum);
  if (rawPayStatus) out.status_pembayaran = String(rawPayStatus).trim();
  if (settledBill?.billing_invoice || latestBill?.billing_invoice) out.no_invoice = String(settledBill?.billing_invoice || latestBill?.billing_invoice).trim();
  if (rawTotal !== undefined && rawTotal !== null && rawTotal !== '') out.total_tagihan = Number(rawTotal);
  if (leadSales) out.lead_sales = leadSales;
  if (ontFirst?.brand || ikrVisitFirst?.brand_ont) out.brand_ont = String(ontFirst?.brand || ikrVisitFirst?.brand_ont).trim();
  if (ontFirst?.serial_number || ikrVisitFirst?.sn_ont) out.sn_ont_extra = String(ontFirst?.serial_number || ikrVisitFirst?.sn_ont).trim();
  if (c.user_ppoe_id?.username) out.pppoe_username = String(c.user_ppoe_id.username).trim();
  return out;
}

function extractSalesName(c) {
  if (!c) return "Daftar Mandiri";
  let s = null;

  if (c.sales_id && typeof c.sales_id === 'object' && c.sales_id.name) {
    s = c.sales_id.name;
  } else if (typeof c.sales_id === 'string' && c.sales_id.trim()) {
    s = c.sales_id;
  }

  if (!s && c.customer_id && typeof c.customer_id === 'object') {
    if (c.customer_id.sales_id && typeof c.customer_id.sales_id === 'object' && c.customer_id.sales_id.name) {
      s = c.customer_id.sales_id.name;
    } else if (typeof c.customer_id.sales_id === 'string' && c.customer_id.sales_id.trim()) {
      s = c.customer_id.sales_id;
    } else if (c.customer_id.sales_visit_id && typeof c.customer_id.sales_visit_id === 'object') {
      const cvs = c.customer_id.sales_visit_id.sales_id;
      s = typeof cvs === 'object' ? cvs?.name : cvs;
    }
  }

  if (!s && c.sales_visit_id && typeof c.sales_visit_id === 'object') {
    const vs = c.sales_visit_id.sales_id;
    s = typeof vs === 'object' ? vs?.name : vs;
  }

  if (!s) return "Daftar Mandiri";
  const cleaned = String(s).trim();
  if (cleaned.toLowerCase() === 'daftar mandiri' || cleaned === '-' || cleaned === '') return "Daftar Mandiri";
  return cleaned;
}

/**
 * Sinkronisasi Cepat Pelanggan Baru & Pelanggan Baru yang Sudah Aktif dari API Partner Starlite
 * - Pintu 1: /mitra/customer/new (pendaftaran baru)
 * - Pintu 2: /mitra/customer/active (pelanggan baru yang langsung aktif dan pindah dari /customer/new)
 * @param {Object} options
 * @param {Array} options.pelangganList - Data pelanggan yang sudah ada di memori
 * @param {number} options.maxPagesPerStation - Batas halaman per stasiun untuk /customer/new (default 3)
 * @param {number} options.maxActivePagesPerStation - Batas halaman per stasiun untuk /customer/active (default 2)
 * @param {Function} options.onProgress - Callback teks status
 */
export async function syncNewCustomersFast({
  pelangganList = [],
  maxPagesPerStation = 3,
  maxActivePagesPerStation = 2,
  onProgress = null
} = {}) {
  const token = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_STARLITE_PARTNER_TOKEN)
    ? import.meta.env.VITE_STARLITE_PARTNER_TOKEN
    : DEFAULT_PARTNER_TOKEN;

  const authHeader = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
  const headers = {
    'Authorization': authHeader,
    'Accept': 'application/json'
  };

  const partnerBaseUrl = (typeof window !== 'undefined' && (
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1' ||
    (typeof import.meta !== 'undefined' && import.meta.env?.DEV)
  ))
    ? '/api-mitra/mitra'
    : 'https://api-mitra.starliteindonesia.com/mitra';

  // Himpunan ID pelanggan yang sudah ada di memori/database (lookup O(1))
  const existingSet = new Set(
    (pelangganList || []).map(p => String(p.idPelanggan || p.id_pelanggan || '').trim().toUpperCase())
  );

  // Map status awal pelanggan untuk mendeteksi update dari 'Belum' menjadi 'Sudah'
  const existingStatusMap = new Map();
  (pelangganList || []).forEach(p => {
    const id = String(p.idPelanggan || p.id_pelanggan || '').trim().toUpperCase();
    if (id) {
      existingStatusMap.set(id, {
        status_aktivasi: String(p.status_aktivasi || p.aktivasi || '').trim().toUpperCase(),
        status_ikr: String(p.status_ikr || p.ikr || '').trim().toUpperCase(),
        status_partner: String(p.statusPartner || p.status_partner || '').trim(),
        status_pembayaran: String(p.statusPembayaran || p.status_pembayaran || '').trim(),
        nama_paket: String(p.namaPaket || p.nama_paket || '').trim()
      });
    }
  });

  const newCustomersToInsert = [];
  const customersToUpdateStatus = [];
  const waitingStageUpdates = [];
  let newActiveCount = 0;
  const pageSize = 10;

  try {
    if (onProgress) onProgress('Memeriksa pendaftaran pelanggan baru & aktivasi terbaru di 11 stasiun...');

    // Jalankan 11 stasiun secara paralel untuk efisiensi waktu maksimal
    const stationTasks = Object.entries(PARTNER_STATION_IDS).map(async ([stationName, partnerId]) => {
      // ── SCAN 1: PELANGGAN BARU (/customer/new) ──
      let newPage = 1;
      let stopNewPaging = false;

      while (newPage <= maxPagesPerStation && !stopNewPaging) {
        const url = `${partnerBaseUrl}/customer/new?page=${newPage}&page_size=${pageSize}&sort_order=DESC&sales_partner_id=${partnerId}`;

        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 12000);
          const res = await fetch(url, { headers, signal: controller.signal });
          clearTimeout(timeoutId);

          if (!res.ok) {
            stopNewPaging = true;
            break;
          }

          const json = await res.json();
          const items = json?.data || [];
          if (items.length === 0) {
            stopNewPaging = true;
            break;
          }

          let encounteredExistingOnThisPage = false;

          for (const item of items) {
            const rawId = item.customer_id && typeof item.customer_id === 'string'
              ? item.customer_id
              : (item.customer_id ? item.customer_id.customer_id : '');
            const idPelanggan = String(rawId || '').trim();
            if (!idPelanggan) continue;

            const idUpper = idPelanggan.toUpperCase();

            if (existingSet.has(idUpper)) {
              encounteredExistingOnThisPage = true;
              const prev = existingStatusMap.get(idUpper);
              const isPreAct = prev && (prev.status_aktivasi === 'BELUM' || prev.status_aktivasi === 'WAITING' || prev.status_aktivasi === 'PENDING' || prev.status_aktivasi === '');
              if (isPreAct) {
                const { expire_date_bill: _expW, sn_ont_extra: snOntW, ...billingDeviceW } = extractPartnerBillingAndDevice(item);
                const newStage = String(billingDeviceW.status_partner || '').trim();
                const newPayStat = String(billingDeviceW.status_pembayaran || '').trim();
                const prevIsCancel = prev.status_partner.toLowerCase() === 'cancel' || prev.status_partner.toLowerCase() === 'dibatalkan';
                const stageChanged = newStage && !prevIsCancel && newStage !== prev.status_partner;
                const payStatChanged = newPayStat && !prevIsCancel && newPayStat !== prev.status_pembayaran;
                const pkgNewlyFilled = Boolean(billingDeviceW.nama_paket) && !prev.nama_paket;
                if (stageChanged || payStatChanged || pkgNewlyFilled) {
                  waitingStageUpdates.push({
                    id_pelanggan: idPelanggan,
                    ...billingDeviceW,
                    ...(snOntW ? { sn_ont: snOntW } : {})
                  });
                  existingStatusMap.set(idUpper, {
                    ...prev,
                    status_partner: newStage || prev.status_partner,
                    status_pembayaran: newPayStat || prev.status_pembayaran,
                    nama_paket: billingDeviceW.nama_paket || prev.nama_paket
                  });
                }
              }
            } else {
              const nama = item.name || (item.customer_id ? item.customer_id.name : "");
              const telepon = item.phone_number || (item.customer_id ? item.customer_id.phone_number : "");
              const alamat = item.address || (item.customer_id ? item.customer_id.address : "");
              const patokan = item.notes || "";
              const { lat, lng } = extractCoordinates(item);
              const { odp, portOdp } = extractOdpInfo(item);
              const tglRegistrasi = extractRegDate(item);
              const namaSales = extractSalesName(item);
              const { expire_date_bill: _expBillNew, sn_ont_extra: snOntExtraNew, ...billingDeviceNew } = extractPartnerBillingAndDevice(item);

              const newRow = {
                id_pelanggan: idPelanggan,
                nama_pelanggan: nama,
                nomor_hp: telepon,
                alamat: alamat,
                catatan: patokan,
                stasiun: stationName,
                status_ikr: 'Belum',
                status_aktivasi: 'Belum',
                odp: odp,
                port_odp: portOdp,
                nama_sales: namaSales,
                tanggal_registrasi: tglRegistrasi,
                ...billingDeviceNew,
                ...(snOntExtraNew ? { sn_ont: snOntExtraNew } : {}),
                ...(lat ? { latitude: lat } : {}),
                ...(lng ? { longitude: lng } : {}),
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
              };

              newCustomersToInsert.push(newRow);
              existingSet.add(idUpper);
            }
          }

          if (items.length < pageSize) {
            stopNewPaging = true;
          } else {
            newPage++;
          }
        } catch (_err) {
          stopNewPaging = true;
          break;
        }
      }

      // ── SCAN 2: PELANGGAN BARU YANG SUDAH AKTIF (/customer/active) ──
      // Menjangkau pelanggan yang baru saja dipasang dan langsung aktif (sehingga sudah keluar dari /customer/new)
      let activePage = 1;
      let stopActivePaging = false;

      while (activePage <= maxActivePagesPerStation && !stopActivePaging) {
        const urlActive = `${partnerBaseUrl}/customer/active?page=${activePage}&page_size=${pageSize}&sales_partner_id=${partnerId}`;

        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 12000);
          const res = await fetch(urlActive, { headers, signal: controller.signal });
          clearTimeout(timeoutId);

          if (!res.ok) {
            stopActivePaging = true;
            break;
          }

          const json = await res.json();
          const items = json?.data || [];
          if (items.length === 0) {
            stopActivePaging = true;
            break;
          }

          let allOnPageAlreadyActive = true;

          for (const item of items) {
            const rawId = item.customer_id && typeof item.customer_id === 'string'
              ? item.customer_id
              : (item.customer_id ? item.customer_id.customer_id : '');
            const idPelanggan = String(rawId || '').trim();
            if (!idPelanggan) continue;

            const idUpper = idPelanggan.toUpperCase();

            if (!existingSet.has(idUpper)) {
              // KASUS UTAMA: Pelanggan baru yang langsung aktif dan tidak sempat ditarik di /customer/new!
              allOnPageAlreadyActive = false;
              const nama = item.name || (item.customer_id ? item.customer_id.name : "");
              const telepon = item.phone_number || (item.customer_id ? item.customer_id.phone_number : "");
              const alamat = item.address || (item.customer_id ? item.customer_id.address : "");
              const patokan = item.notes || "";
              const { lat, lng } = extractCoordinates(item);
              const { odp, portOdp } = extractOdpInfo(item);
              const tglRegistrasi = extractRegDate(item);
              const namaSales = extractSalesName(item);
              const { tglAktivasi, tanggalBerakhir, telatBayarHari } = extractActiveDates(item);
              const snOnt = extractSnOnt(item);
              const { expire_date_bill: expBillAkt, sn_ont_extra: snOntExtraAkt, ...billingDeviceAkt } = extractPartnerBillingAndDevice(item);

              const newRow = {
                id_pelanggan: idPelanggan,
                nama_pelanggan: nama,
                nomor_hp: telepon,
                alamat: alamat,
                catatan: patokan,
                stasiun: stationName,
                status_ikr: 'Sudah',
                status_aktivasi: 'Sudah',
                odp: odp,
                port_odp: portOdp,
                nama_sales: namaSales,
                tanggal_registrasi: tglRegistrasi,
                tgl_ikr: tglAktivasi || tglRegistrasi || null,
                tgl_aktivasi: tglAktivasi || tglRegistrasi || null,
                tanggal_berakhir: tanggalBerakhir || expBillAkt || null,
                telat_bayar_hari: telatBayarHari,
                sn_ont: snOnt || snOntExtraAkt || null,
                ...billingDeviceAkt,
                ...(lat ? { latitude: lat } : {}),
                ...(lng ? { longitude: lng } : {}),
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
              };

              newCustomersToInsert.push(newRow);
              existingSet.add(idUpper);
              newActiveCount++;
            } else {
              // Jika sudah ada di database, periksa apakah sebelumnya masih berstatus 'Belum'
              const prevStatus = existingStatusMap.get(idUpper);
              const isAlreadyAktif = prevStatus && (
                prevStatus.status_aktivasi === 'AKTIF' ||
                prevStatus.status_aktivasi === 'SUDAH' ||
                prevStatus.status_aktivasi === 'SUSPEND' ||
                prevStatus.status_aktivasi.includes('DISMANTLE')
              );

              if (!isAlreadyAktif) {
                allOnPageAlreadyActive = false;
                const { tglAktivasi, tanggalBerakhir, telatBayarHari } = extractActiveDates(item);
                const snOnt = extractSnOnt(item);
                const { expire_date_bill: expBillUpd, sn_ont_extra: snOntExtraUpd, ...billingDeviceUpd } = extractPartnerBillingAndDevice(item);

                customersToUpdateStatus.push({
                  id_pelanggan: idPelanggan,
                  status_ikr: 'Sudah',
                  status_aktivasi: 'Sudah',
                  tgl_aktivasi: tglAktivasi,
                  tanggal_berakhir: tanggalBerakhir || expBillUpd || null,
                  telat_bayar_hari: telatBayarHari,
                  sn_ont: snOnt || snOntExtraUpd || null,
                  billingDevice: billingDeviceUpd
                });
                existingStatusMap.set(idUpper, { status_aktivasi: 'SUDAH', status_ikr: 'SUDAH' });
              }
            }
          }

          // EARLY EXIT AKTIF: Jika seluruh pelanggan di halaman ini sudah tercatat dan berstatus aktif,
          // halaman berikutnya pasti adalah pelanggan lama yang sudah pernah disinkronkan.
          if (allOnPageAlreadyActive || items.length < pageSize) {
            stopActivePaging = true;
          } else {
            activePage++;
          }
        } catch (_errActive) {
          stopActivePaging = true;
          break;
        }
      }
    });

    await Promise.all(stationTasks);

    // 1. Simpan seluruh pelanggan baru ke database Supabase
    if (newCustomersToInsert.length > 0) {
      if (onProgress) onProgress(`Menyimpan ${newCustomersToInsert.length} pelanggan baru ke Supabase...`);

      const CHUNK_SIZE = 50;
      for (let i = 0; i < newCustomersToInsert.length; i += CHUNK_SIZE) {
        const chunk = newCustomersToInsert.slice(i, i + CHUNK_SIZE);
        // PostgREST mensyaratkan semua objek dalam 1 batch array memiliki key yang identik (hindari HTTP 400 PGRST102)
        const allKeys = Array.from(new Set(chunk.flatMap(obj => Object.keys(obj))));
        const normalizedChunk = chunk.map(obj => {
          const row = {};
          allKeys.forEach(k => { row[k] = obj[k] !== undefined ? obj[k] : null; });
          return row;
        });
        try {
          await fetch(`${SUPABASE_URL}/rest/v1/data_pelanggan`, {
            method: 'POST',
            headers: {
              'apikey': SUPABASE_KEY,
              'Authorization': `Bearer ${SUPABASE_KEY}`,
              'Content-Type': 'application/json',
              'Prefer': 'resolution=merge-duplicates'
            },
            body: JSON.stringify(normalizedChunk)
          });
        } catch (saveErr) {
          console.warn('[FAST NEW SYNC] Gagal simpan batch new:', saveErr);
        }
      }
    }

    // Audit Trail Log untuk pelanggan baru
    if (newCustomersToInsert.length > 0) {
      try {
        logActivity({
          module: 'Data Pelanggan',
          action: 'SYNC_PARTNER_NEW',
          description: `Sinkronisasi Web Partner: Menambahkan ${newCustomersToInsert.length} pelanggan baru${newActiveCount > 0 ? ` (${newActiveCount} sudah aktif)` : ''}`,
          metadata: {
            totalBaru: newCustomersToInsert.length,
            sudahAktif: newActiveCount,
            sampelPelanggan: newCustomersToInsert.slice(0, 20).map(c => ({
              id: c.id_pelanggan,
              nama: c.nama_pelanggan,
              stasiun: c.stasiun,
              statusAktivasi: c.status_aktivasi
            })),
            sumber: 'API Partner Starlite (/mitra/customer/new)'
          }
        });
      } catch (logErr) {
        console.warn('Gagal mencatat log sync new customers:', logErr);
      }
    }

    // 2. Perbarui pelanggan lama yang statusnya berubah menjadi aktif
    if (waitingStageUpdates.length > 0) {
      const PATCH_BATCH = 20;
      for (let i = 0; i < waitingStageUpdates.length; i += PATCH_BATCH) {
        const batch = waitingStageUpdates.slice(i, i + PATCH_BATCH);
        await Promise.all(batch.map(async (w) => {
          const { id_pelanggan, ...fields } = w;
          try {
            await fetch(`${SUPABASE_URL}/rest/v1/data_pelanggan?id_pelanggan=eq.${encodeURIComponent(id_pelanggan)}`, {
              method: 'PATCH',
              headers: {
                'apikey': SUPABASE_KEY,
                'Authorization': `Bearer ${SUPABASE_KEY}`,
                'Content-Type': 'application/json',
                'Prefer': 'return=minimal'
              },
              body: JSON.stringify({ ...fields, updated_at: new Date().toISOString() })
            });
          } catch (_e) {}
        }));
      }
    }

    if (customersToUpdateStatus.length > 0) {
      if (onProgress) onProgress(`Memperbarui status ${customersToUpdateStatus.length} pelanggan yang baru aktif...`);

      for (const u of customersToUpdateStatus) {
        try {
          const patchPayload = {
            status_ikr: 'Sudah',
            status_aktivasi: 'Sudah',
            updated_at: new Date().toISOString()
          };
          if (u.tgl_aktivasi) {
            patchPayload.tgl_aktivasi = u.tgl_aktivasi;
            patchPayload.tgl_ikr = u.tgl_aktivasi;
          }
          if (u.tanggal_berakhir) patchPayload.tanggal_berakhir = u.tanggal_berakhir;
          if (u.telat_bayar_hari !== null && u.telat_bayar_hari !== undefined) patchPayload.telat_bayar_hari = u.telat_bayar_hari;
          if (u.sn_ont) patchPayload.sn_ont = u.sn_ont;
          if (u.billingDevice && typeof u.billingDevice === 'object') {
            Object.assign(patchPayload, u.billingDevice);
          }

          await fetch(`${SUPABASE_URL}/rest/v1/data_pelanggan?id_pelanggan=eq.${encodeURIComponent(u.id_pelanggan)}`, {
            method: 'PATCH',
            headers: {
              'apikey': SUPABASE_KEY,
              'Authorization': `Bearer ${SUPABASE_KEY}`,
              'Content-Type': 'application/json',
              'Prefer': 'return=minimal'
            },
            body: JSON.stringify(patchPayload)
          });
        } catch (patchErr) {
          console.warn('[FAST SYNC] Gagal patch status aktif:', u.id_pelanggan, patchErr);
        }
      }

      // Audit Trail Log untuk pelanggan yang statusnya berubah menjadi aktif
      try {
        logActivity({
          module: 'Data Pelanggan',
          action: 'SYNC_PARTNER_AKTIF',
          description: `Sinkronisasi Web Partner: Memperbarui status ${customersToUpdateStatus.length} pelanggan menjadi AKTIF`,
          metadata: {
            totalDiupdate: customersToUpdateStatus.length,
            daftarPelanggan: customersToUpdateStatus.map(u => ({
              id: u.id_pelanggan,
              nama: u.nama_pelanggan,
              statusSebelumnya: 'Belum',
              statusBaru: 'Sudah (Aktif)',
              tglAktivasi: u.tgl_aktivasi || null
            })),
            sumber: 'API Partner Starlite (/mitra/customer/new)'
          }
        });
      } catch (logErr) {
        console.warn('Gagal mencatat log sync aktif:', logErr);
      }
    }

    return {
      success: true,
      newCount: newCustomersToInsert.length,
      newActiveCount: newActiveCount,
      updatedActiveCount: customersToUpdateStatus.length,
      updatedWaitingStageCount: waitingStageUpdates.length,
      newCustomers: newCustomersToInsert,
      updatedActiveCustomers: customersToUpdateStatus,
      message: (newCustomersToInsert.length > 0 || customersToUpdateStatus.length > 0)
        ? `${newCustomersToInsert.length} pelanggan baru berhasil ditarik${newActiveCount > 0 ? ` (${newActiveCount} sudah aktif)` : ''}${customersToUpdateStatus.length > 0 ? ` & ${customersToUpdateStatus.length} status aktivasi diperbarui.` : '.'}`
        : 'Tidak ada pelanggan baru (seluruh data pendaftaran & aktivasi sudah up-to-date).'
    };
  } catch (err) {
    console.error('[FAST NEW SYNC ERROR]:', err);
    return {
      success: false,
      newCount: 0,
      newActiveCount: 0,
      updatedActiveCount: 0,
      newCustomers: [],
      updatedActiveCustomers: [],
      error: err.message
    };
  }
}

