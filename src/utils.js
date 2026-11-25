// --- Kontrol Animasi Chart: Aktif HANYA saat pertama kali web dibuka (initial load), 
// setelah 2.5 detik otomatis dinonaktifkan agar ganti halaman / filter 100% instan dan bebas lag ---
let isInitialWebLoad = true;
if (typeof window !== 'undefined') {
  setTimeout(() => {
    isInitialWebLoad = false;
  }, 2500);
}

export const isInitialChartAnimationActive = () => isInitialWebLoad;

// --- Helper Function: Format ke Proper Case (Tiap awal kata kapital) ---
export const toProperCase = (str) => {
  if (!str) return '';
  return String(str).toLowerCase().replace(/\b\w/g, char => char.toUpperCase());
};

// --- Helper Function: Pencari Data Kendala Secara Global ---
export const extractKendalaData = (item) => {
  if (!item) return { issue: '', reporter: '', date: '' };
  let issue = item.issueKendala || item.issue_kendala || '';
  let reporter = item.reporterKendala || item.reporter_kendala || '';
  let date = item.tanggalKendala || item.tanggal_kendala || '';

  for (const key in item) {
    const lk = String(key).toLowerCase();
    if (lk.includes('issue') && !issue) issue = item[key];
    if (lk.includes('reporter') && lk.includes('kendala') && !reporter) reporter = item[key];
    if (lk.includes('tanggal') && lk.includes('kendala') && !date) date = item[key];
  }

  return { issue, reporter, date };
};

// --- Helper Function: Pencari Data Pending Secara Global ---
export const extractPendingData = (item) => {
  if (!item) return { note: '', reporter: '', date: '' };
  let note = item.catatanPending || item.catatan_pending || ((item.issueKendala && item.issueKendala !== item.alamat) ? item.issueKendala : '');
  let reporter = item.reporterPending || item.reporter_pending || '';
  let date = item.tanggalPending || item.tanggal_pending || '';

  for (const key in item) {
    const lk = String(key).toLowerCase();
    if (lk.includes('catatan') && lk.includes('pending') && !note) note = item[key];
    if (lk.includes('reporter') && lk.includes('pending') && !reporter) reporter = item[key];
    if (lk.includes('tanggal') && lk.includes('pending') && !date) date = item[key];
  }

  return { note, reporter, date };
};

// --- Helper Function: Pencari Status Pelanggan Global ---
export const getGlobalStatusStr = (item) => {
  const valAktivasi = String(item.aktivasi || item.statusAktivasi || '').trim().toUpperCase();
  const valIkr = String(item.ikr || item.statusIkr || '').trim().toUpperCase();
  
  if (valAktivasi === 'DISMANTLED' || valAktivasi === 'DISMANTLE') return "DISMANTLED";
  if (valAktivasi === 'READY TO DISMANTLE' || valAktivasi === 'DISMANTLING') return "READY TO DISMANTLE";
  if (valAktivasi === 'SUSPEND') return "SUSPEND";

  // Status PENDING jika aktivasi/ikr diset PENDING (Reschedule / Janji Pasang)
  if (valAktivasi === 'PENDING' || valIkr === 'PENDING') return "PENDING";

  // Status KENDALA mutlak hanya jika status aktivasi/ikr diset KENDALA
  if (valAktivasi === 'KENDALA' || valIkr === 'KENDALA' || valAktivasi.includes('KENDALA') || valIkr.includes('KENDALA')) return "KENDALA";

  if (valAktivasi === 'AKTIF' || valAktivasi === 'SUDAH') return "AKTIF";
  
  if (valIkr === 'BELUM' || valAktivasi === 'BELUM' || valAktivasi === 'WAITING' || valAktivasi === '') return "WAITING";
  if (item.tahapPembangunan) return String(item.tahapPembangunan).toUpperCase();
  return "WAITING";
};

// --- Helper Function: Deteksi Informasi WO Dismantle (Perangkat Sedang Diambil) ---
export const getWoDismantleInfo = (item) => {
  if (!item) return null;
  const rawAkt = String(item.aktivasi || item.statusAktivasi || item.status_aktivasi || '').trim().toUpperCase();
  const rawWo = String(item.woDismantle || item.wo_dismantle || '').trim();
  const r = String(item.reasonDismantle || item.reason_dismantle || '').trim();

  const hasWo = rawAkt === 'DISMANTLING' || Boolean(rawWo) || r.includes('[WO DISMANTLE]') || r.includes('WO:');
  if (!hasWo) return null;

  const targetStr = rawWo || r;
  let teknisi = '';
  const techMatch = targetStr.match(/Teknisi:\s*([^|()]+)/i);
  if (techMatch && techMatch[1]) {
    teknisi = techMatch[1].trim();
  }

  let ticket = '';
  const ticketMatch = targetStr.match(/Tiket:\s*([^|()]+)/i);
  if (ticketMatch && ticketMatch[1]) {
    ticket = ticketMatch[1].trim();
  }

  return {
    hasWo: true,
    teknisi: teknisi || item.petugasAktivasi || item.petugasIkr || 'Teknisi IKR',
    ticket: ticket,
    rawReason: rawWo || r
  };
};

// --- Helper Function: Tentukan apakah PO masuk ke Segmen Innercity ---
export const isPoInnercity = (po) => {
  if (!po) return false;
  const seg = String(po.segmen || '').toLowerCase();
  const tahap = String(po.tahapPembangunan || po.tahap_pembangunan || '').toLowerCase();
  const jenis = String(po.jenisPo || po.jenis_po || '').toLowerCase();
  return seg === 'innercity' || seg.includes('innercity') || tahap.includes('innercity') || tahap.includes('inner city') || jenis.includes('innercity');
};

// --- Helper Function: Tentukan apakah PO masuk ke Segmen Percepatan atau Reguler ---
export const isPoPercepatan = (po) => {
  if (!po) return false;
  if (isPoInnercity(po)) return false;
  const seg = String(po.segmen || '').toLowerCase();
  const tahap = String(po.tahapPembangunan || po.tahap_pembangunan || '').toLowerCase();
  const jenis = String(po.jenisPo || po.jenis_po || '').toLowerCase();

  if (seg === 'percepatan' || tahap.includes('percepatan') || jenis === 'percepatan') return true;
  if (Number(po.hpPercepatan || po.hp_percepatan || 0) > 0 && Number(po.hpReguler || po.hp_reguler || 0) === 0) return true;
  return false;
};

// --- Helper Function: Tentukan apakah pelanggan masuk ke Segmen Innercity ---
export const isInnercityCustomer = (pelanggan, odpData = []) => {
  if (!pelanggan) return false;
  const tahapPel = String(pelanggan.tahapPembangunan || pelanggan.tahap_pembangunan || '').toLowerCase().trim();
  if (tahapPel.includes('innercity') || tahapPel.includes('inner city') || tahapPel.includes('inner-city')) return true;

  const rawOdp = String(pelanggan.odpAktual || pelanggan.odp || pelanggan.kodeOdp || pelanggan.label || '').toUpperCase().trim();
  if (rawOdp.includes('INNERCITY') || rawOdp.includes('INNER_CITY') || rawOdp.includes('INNER-CITY')) return true;

  if (odpData && (odpData.length > 0 || odpData.size > 0)) {
    const cleanRaw = rawOdp.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    if (cleanRaw) {
      const odpMap = odpData instanceof Map ? odpData : buildOdpLookupMap(odpData);
      const matched = odpMap.get(cleanRaw);
      if (matched) {
        const tahap = String(matched.tahapPembangunan || matched.tahap_pembangunan || '').toLowerCase();
        if (tahap.includes('innercity') || tahap.includes('inner city') || tahap.includes('inner-city')) return true;
      }
    }
  }

  return false;
};

// --- Cache global untuk ODP Lookup Map agar tidak perlu re-indexing berulang kali ---
let _cachedOdpArrayRef = null;
let _cachedOdpMap = null;

export const buildOdpLookupMap = (odpData = []) => {
  if (odpData instanceof Map) return odpData;
  if (!Array.isArray(odpData) || odpData.length === 0) return new Map();
  if (odpData === _cachedOdpArrayRef && _cachedOdpMap) return _cachedOdpMap;

  const map = new Map();
  for (let i = 0; i < odpData.length; i++) {
    const o = odpData[i];
    if (!o) continue;
    const l = o.label || o.nama_odp || o.namaOdp;
    if (l) {
      const k1 = String(l).replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      if (k1 && !map.has(k1)) map.set(k1, o);
    }
    const c = o.kodeOdp || o.kode_odp;
    if (c) {
      const k2 = String(c).replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      if (k2 && !map.has(k2)) map.set(k2, o);
    }
  }
  _cachedOdpArrayRef = odpData;
  _cachedOdpMap = map;
  return map;
};

// --- Helper Function: Tentukan apakah pelanggan masuk ke Segmen Percepatan atau Reguler ---
export const isPercepatanCustomer = (pelanggan, odpData = []) => {
  if (!pelanggan) return false;

  // Jika pelanggan termasuk segmen Innercity, maka bukan Percepatan!
  if (isInnercityCustomer(pelanggan, odpData)) return false;

  const tahapPel = String(pelanggan.tahapPembangunan || pelanggan.tahap_pembangunan || '').toLowerCase().trim();
  if (tahapPel.includes('innercity') || tahapPel.includes('inner city')) return false;
  if (tahapPel.includes('percepatan')) return true;
  if (tahapPel.includes('reguler') || tahapPel.includes('tahap') || tahapPel.includes('512') || tahapPel.includes('kopin') || tahapPel.includes('cynet') || tahapPel.includes('duit') || tahapPel.includes('handover') || tahapPel.includes('kjn') || tahapPel.includes('kopnatel')) return false;

  const rawOdp = String(pelanggan.odpAktual || pelanggan.odp || pelanggan.kodeOdp || pelanggan.label || '').toUpperCase().trim();
  if (rawOdp.includes('PERCEPATAN')) return true;
  if (rawOdp.includes('REGULER') || rawOdp.includes('KJN')) return false;

  // Cek ODP Data jika tersedia via O(1) Map lookup
  if (odpData && (odpData.length > 0 || odpData.size > 0)) {
    const cleanRaw = rawOdp.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    if (cleanRaw) {
      const odpMap = odpData instanceof Map ? odpData : buildOdpLookupMap(odpData);
      const matched = odpMap.get(cleanRaw);
      if (matched) {
        const tahap = String(matched.tahapPembangunan || matched.tahap_pembangunan || '').toLowerCase();
        if (tahap.includes('percepatan')) return true;
        if (tahap.includes('reguler') || tahap.includes('tahap') || tahap.includes('512') || tahap.includes('kjn') || tahap.includes('kopin') || tahap.includes('duit') || tahap.includes('cynet') || tahap.includes('kopnatel')) return false;
      }
    }
  }

  // Pola spesifik stasiun
  const st = String(pelanggan.stasiun || '').toLowerCase().trim();
  if (st === 'alastua') return true; // Seluruh PO Alastua adalah Percepatan
  if (st === 'sulur' || st === 'weleri') return false; // Seluruh PO Sulur & Weleri adalah Reguler
  if (st === 'kalibodri') {
    if (rawOdp.includes('KJN') || rawOdp.startsWith('W3_KBD') || rawOdp.startsWith('W4_KBD')) return false;
    if (rawOdp.startsWith('W5_KBD')) return true;
  }

  if (rawOdp.startsWith('W2_') || (rawOdp.startsWith('W3_') && !rawOdp.includes('KBD')) || rawOdp.startsWith('W4_ATA')) return true;
  if (rawOdp.startsWith('W1_') || rawOdp.startsWith('W5_KLN')) return false;

  return false;
};

// --- Helper Function: Hitung TTR (Time To Resolve) ---
export const calculateTTR = (openTimeStr, closeTimeStr) => {
  if (!openTimeStr || !closeTimeStr) return null;

  const parseTime = (str) => {
    if (!str) return null;
    const s = String(str).trim();
    if (!s || s === '-') return null;

    const dmyMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
    if (dmyMatch) {
      const d = parseInt(dmyMatch[1], 10);
      const m = parseInt(dmyMatch[2], 10) - 1;
      const y = parseInt(dmyMatch[3], 10);
      const hh = parseInt(dmyMatch[4] || '0', 10);
      const mm = parseInt(dmyMatch[5] || '0', 10);
      const ss = parseInt(dmyMatch[6] || '0', 10);
      return new Date(y, m, d, hh, mm, ss).getTime();
    }

    const ymdMatch = s.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
    if (ymdMatch) {
      const y = parseInt(ymdMatch[1], 10);
      const m = parseInt(ymdMatch[2], 10) - 1;
      const d = parseInt(ymdMatch[3], 10);
      const hh = parseInt(ymdMatch[4] || '0', 10);
      const mm = parseInt(ymdMatch[5] || '0', 10);
      const ss = parseInt(ymdMatch[6] || '0', 10);
      return new Date(y, m, d, hh, mm, ss).getTime();
    }

    const parsed = Date.parse(s);
    return isNaN(parsed) ? null : parsed;
  };

  const tOpen = parseTime(openTimeStr);
  const tClose = parseTime(closeTimeStr);

  if (!tOpen || !tClose || tClose < tOpen) return null;

  const diffMs = tClose - tOpen;
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHours = Math.floor(diffMin / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffDays > 0) {
    const remHours = diffHours % 24;
    return `${diffDays}h ${remHours}j`;
  }
  if (diffHours > 0) {
    const remMin = diffMin % 60;
    return remMin > 0 ? `${diffHours}j ${remMin}m` : `${diffHours} Jam`;
  }
  if (diffMin > 0) {
    return `${diffMin} Menit`;
  }
  return `${diffSec} Detik`;
};

// --- Helper Function: Ambil Tanggal Dismantle Pelanggan (WIB YYYY-MM-DD) ---
export const getCustomerDismantleDate = (item) => {
  if (!item) return '';
  const customDate = item.tanggalDismantle || item.tanggal_dismantle || item.tglDismantle || item.tgl_dismantle;
  if (customDate) {
    let cleaned = String(customDate).trim().split(/[T ]/)[0];
    if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) return cleaned;
    const dmyMatch = cleaned.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmyMatch) return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
    return cleaned;
  }
  // Hanya kembalikan tanggal jika tanggal_dismantle memang ada di database.
  // JANGAN fallback ke updated_at/created_at agar data dismantle lama yang tanggalnya kosong tidak muncul di hari ini.
  return '';
};

// --- Helper Function: Standardize date to YYYY-MM-DD (with cache) ---
const standardizeDateCache = new Map();

export const standardizeDate = (dateStr) => {
  if (!dateStr) return '';
  const cached = standardizeDateCache.get(dateStr);
  if (cached !== undefined) return cached;

  let str = String(dateStr).trim();
  if (!str || str === '-' || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') {
    if (standardizeDateCache.size > 10000) standardizeDateCache.clear();
    standardizeDateCache.set(dateStr, '');
    return '';
  }

  // 1. Check ISO timestamp with timezone (T and Z or + offset)
  if (str.includes('T') && (str.endsWith('Z') || str.includes('+') || str.includes('-0') || str.includes('+0'))) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      try {
        const res = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);
        if (standardizeDateCache.size > 10000) standardizeDateCache.clear();
        standardizeDateCache.set(dateStr, res);
        return res;
      } catch (_e) {}
    }
  }

  // 2. Extract date part: split on comma, T, or space, and remove trailing punctuation
  let datePart = str.split(',')[0].trim().split(/[T ]/)[0].trim().replace(/[,;]+$/, '');

  // Check YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    if (standardizeDateCache.size > 10000) standardizeDateCache.clear();
    standardizeDateCache.set(dateStr, datePart);
    return datePart;
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmy4 = datePart.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (dmy4) {
    const day = dmy4[1].padStart(2, '0');
    const month = dmy4[2].padStart(2, '0');
    const year = dmy4[3];
    const res = `${year}-${month}-${day}`;
    if (standardizeDateCache.size > 10000) standardizeDateCache.clear();
    standardizeDateCache.set(dateStr, res);
    return res;
  }

  // DD/MM/YY or DD-MM-YY or DD.MM.YY (2-digit year, e.g. 13-10-26 -> 2026-10-13)
  const dmy2 = datePart.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2})$/);
  if (dmy2) {
    const day = dmy2[1].padStart(2, '0');
    const month = dmy2[2].padStart(2, '0');
    const year = `20${dmy2[3]}`;
    const res = `${year}-${month}-${day}`;
    if (standardizeDateCache.size > 10000) standardizeDateCache.clear();
    standardizeDateCache.set(dateStr, res);
    return res;
  }

  // YYYY/MM/DD or YYYY.MM.DD
  const ymd4 = datePart.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/);
  if (ymd4) {
    const year = ymd4[1];
    const month = ymd4[2].padStart(2, '0');
    const day = ymd4[3].padStart(2, '0');
    const res = `${year}-${month}-${day}`;
    if (standardizeDateCache.size > 10000) standardizeDateCache.clear();
    standardizeDateCache.set(dateStr, res);
    return res;
  }

  // Fallback: try Date parsing
  try {
    const d = new Date(datePart);
    if (!isNaN(d.getTime()) && d.getFullYear() > 2000) {
      const res = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);
      if (standardizeDateCache.size > 10000) standardizeDateCache.clear();
      standardizeDateCache.set(dateStr, res);
      return res;
    }
  } catch (_e) {}

  if (standardizeDateCache.size > 10000) standardizeDateCache.clear();
  standardizeDateCache.set(dateStr, datePart);
  return datePart;
};

// --- Helper Function: Format standardized date to DD-MM-YYYY ---
export const formatDateDisplay = (dateStr) => {
  if (!dateStr) return '';
  const std = standardizeDate(dateStr);
  if (!std) return '';
  const parts = std.split('-');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return std;
};

// --- Helper Function: Konfigurasi Tombol & Tugas WO (Visit, Aktivasi, Dismantle) berdasarkan Status Pelanggan ---
export const getWoActionProps = (itemOrStatus) => {
  const s = typeof itemOrStatus === 'object' && itemOrStatus !== null
    ? getGlobalStatusStr(itemOrStatus)
    : String(itemOrStatus || '').toUpperCase().trim();

  if (s.includes('READY TO DISMANTLE') || s.includes('DISMANTL') || s.includes('SUSPEND')) {
    return {
      task: 'dismantle',
      icon: 'package-minus',
      title: 'Kirim WO Dismantle / Penarikan',
      btnClass: 'bg-orange-50 text-orange-600 hover:bg-orange-100 hover:text-orange-700'
    };
  }
  if (s.includes('WAITING') || s.includes('PENDING') || s.includes('KENDALA') || s.includes('BELUM')) {
    return {
      task: 'aktivasi',
      icon: 'zap',
      title: 'Kirim WO Aktivasi / IKR',
      btnClass: 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100 hover:text-emerald-700'
    };
  }
  // Default: AKTIF / SUDAH / Gangguan
  return {
    task: 'visit',
    icon: 'wrench',
    title: 'Kirim WO Visit / Gangguan',
    btnClass: 'bg-rose-50 text-rose-600 hover:bg-rose-100 hover:text-rose-700'
  };
};

// --- Helper Function: Konfigurasi Badge WO Harian (Icon, Style, Label) sesuai Jenis WO ---
export const getWoDispatchBadgeProps = (activeDispatch, itemOrStatus = '') => {
  if (!activeDispatch) return null;

  const rawTipe = String(activeDispatch.tipe || activeDispatch.tipe_wo || '').toUpperCase().trim();
  const rawStatus = typeof itemOrStatus === 'object' && itemOrStatus !== null
    ? getGlobalStatusStr(itemOrStatus)
    : String(itemOrStatus || '').toUpperCase().trim();

  // 1. Tipe DISMANTLE
  if (
    rawTipe.includes('DISMANTLE') ||
    rawStatus.includes('READY TO DISMANTLE') ||
    rawStatus.includes('DISMANTL') ||
    rawStatus.includes('SUSPEND')
  ) {
    return {
      tipe: 'DISMANTLE',
      icon: 'package-minus',
      label: 'WO Dismantle',
      badgeClass: 'bg-orange-50 text-orange-800 border-orange-300',
      iconClass: 'text-orange-600',
      title: `Penugasan Harian Dismantle: ${activeDispatch.petugas || ''}`
    };
  }

  // 2. Tipe VISIT / GANGGUAN
  if (
    rawTipe.includes('VISIT') ||
    rawStatus === 'AKTIF' ||
    rawStatus.includes('AKTIF') ||
    rawStatus === 'DONE'
  ) {
    return {
      tipe: 'VISIT',
      icon: 'wrench',
      label: 'WO Visit',
      badgeClass: 'bg-rose-50 text-rose-800 border-rose-300',
      iconClass: 'text-rose-600',
      title: `Penugasan Harian Visit / Perbaikan: ${activeDispatch.petugas || ''}`
    };
  }

  // 3. Tipe AKTIVASI / IKR (Default)
  return {
    tipe: 'AKTIVASI',
    icon: 'zap',
    label: 'WO Aktivasi',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
    iconClass: 'text-amber-600',
    title: `Penugasan Harian Aktivasi / IKR: ${activeDispatch.petugas || ''}`
  };
};

// --- Helper Function: Menerjemahkan Pesan Error Database PostgreSQL / Supabase ke Bahasa Awam ---
export const formatHumanErrorMessage = (err, defaultMsg = 'Terjadi kesalahan pada sistem') => {
  if (!err) return defaultMsg;
  const rawMsg = String(err.message || err.error_description || err || '').trim();

  // 1. DUPLICATE KEY / UNIQUE CONSTRAINT (Error 23505)
  if (rawMsg.includes('duplicate key') || rawMsg.includes('violates unique constraint') || rawMsg.includes('23505')) {
    if (rawMsg.includes('odp_pkey') || rawMsg.includes('"odp_pkey"')) {
      return 'Gagal mengupload data: Terdapat data ODP atau ID yang sudah terdaftar di database (terjadi duplikasi data).';
    }
    if (rawMsg.includes('kode_odp') || rawMsg.includes('label')) {
      return 'Gagal menyimpan: Nama/Kode ODP tersebut sudah terdaftar di sistem.';
    }
    if (rawMsg.includes('users_username') || rawMsg.includes('username')) {
      return 'Gagal menyimpan: Username sudah digunakan oleh pengguna lain.';
    }
    if (rawMsg.includes('id_pelanggan')) {
      return 'Gagal menyimpan: ID Pelanggan tersebut sudah terdaftar di sistem.';
    }
    return 'Gagal menyimpan: Data tersebut sudah ada di database (terjadi duplikasi data).';
  }

  // 2. NOT-NULL CONSTRAINT (Error 23502)
  if (rawMsg.includes('violates not-null constraint') || rawMsg.includes('null value in column') || rawMsg.includes('23502')) {
    const colMatch = rawMsg.match(/column "([^"]+)"/);
    const colName = colMatch ? colMatch[1] : '';
    const friendlyCol = colName === 'id' ? 'ID' :
      colName === 'kode_odp' ? 'Kode ODP' :
      colName === 'stasiun' ? 'Stasiun' :
      colName === 'username' ? 'Username' :
      colName === 'password' ? 'Password' : colName;
    return `Gagal menyimpan: Ada data wajib${friendlyCol ? ` (${friendlyCol})` : ''} yang belum diisi. Mohon lengkapi terlebih dahulu.`;
  }

  // 3. FOREIGN KEY CONSTRAINT (Error 23503)
  if (rawMsg.includes('violates foreign key constraint') || rawMsg.includes('23503')) {
    return 'Gagal memproses: Data relasi atau referensi terkait tidak ditemukan di database.';
  }

  // 4. JARINGAN & KONEKSI
  if (rawMsg.includes('Failed to fetch') || rawMsg.includes('NetworkError') || rawMsg.includes('ENOTFOUND') || rawMsg.includes('timeout') || rawMsg.includes('fetch failed')) {
    return 'Koneksi ke server database terputus atau internet tidak stabil. Silakan periksa koneksi internet Anda dan coba lagi.';
  }

  // 5. SESI & HAK AKSES
  if (rawMsg.includes('JWT') || rawMsg.includes('token') || rawMsg.includes('unauthorized') || rawMsg.includes('permission denied') || rawMsg.includes('row-level security')) {
    return 'Sesi akun Anda telah berakhir atau tidak memiliki izin akses untuk operasi ini. Silakan muat ulang halaman atau login kembali.';
  }

  // Jika pesan sudah berbentuk kalimat ramah (diawali kata Gagal, Silakan, Mohon, dll)
  if (/^(gagal|silakan|mohon|tidak|harap)\b/i.test(rawMsg)) {
    return rawMsg;
  }

  return `${defaultMsg}: ${rawMsg}`;
};

// Helper pembersih karakter tersembunyi / unicode dan penyeragaman format 3-digit pada kode ODP/ODC
const cleanOdpCache = new Map();
export const cleanOdpStr = (str) => {
  if (!str) return '';
  const cached = cleanOdpCache.get(str);
  if (cached !== undefined) return cached;

  let clean = String(str)
    .replace(/[\u200B-\u200D\uFEFF\u200E\u200F]/g, '')
    .trim()
    .toUpperCase();

  // Standarisasi nomor ODC/ODP 1 atau 2 digit menjadi 3 digit (contoh: _96_L1 -> _096_L1, _6_L1 -> _006_L1, _96 -> _096)
  clean = clean.replace(/_\s*(\d{1,2})\s*(_L\d+|_P\d+|_|$)/gi, (match, num, suffix) => {
    return '_' + num.padStart(3, '0') + suffix;
  });

  if (cleanOdpCache.size < 5000) {
    cleanOdpCache.set(str, clean);
  }

  return clean;
};

// Helper pencocokan nama stasiun (termasuk alias Tawang / Semarang Tawang)
export const isStationMatch = (stationA, stationB) => {
  const a = String(stationA || '').trim().toLowerCase();
  const b = String(stationB || '').trim().toLowerCase();
  if (!a || !b) return false;
  if (a === b) return true;
  if ((a === 'semarang tawang' && b === 'tawang') || (a === 'tawang' && b === 'semarang tawang')) return true;
  return false;
};

// Helper normalisasi nama stasiun menjadi nama resmi stasiun (khususnya Tawang -> Semarang Tawang)
export const normalizeStationName = (raw) => {
  if (!raw) return '';
  const s = String(raw).trim();
  const lower = s.toLowerCase();
  if (lower === 'tawang' || lower === 'semarang tawang' || lower.includes('tawang')) {
    return 'Semarang Tawang';
  }
  return toProperCase(s);
};

// Helper normalisasi nama tahap pembangunan (dash, non-breaking space, trim, lowercase)
export const normalizeTahapStr = (str) => {
  return String(str || '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u00A0\s]+/g, ' ')
    .trim()
    .toLowerCase();
};

/**
 * Kompresi gambar client-side sebelum upload ke Supabase Storage.
 * Mengubah foto kamera berukuran besar (5MB-15MB) menjadi JPEG ringan (~150KB-350KB)
 * dengan resolusi optimal (max 1600px) tanpa degradasi visual yang tampak.
 *
 * @param {File|Blob} file - File foto dari input file atau dropzone
 * @param {Object} options - Opsi kompresi (maxWidth, maxHeight, quality)
 * @returns {Promise<File|Blob>} File hasil kompresi
 */
export async function compressImage(file, options = {}) {
  const { maxWidth = 1600, maxHeight = 1600, quality = 0.82 } = options;
  if (!file || !file.type || !file.type.startsWith('image/')) return file;
  // Jangan kompres SVG atau GIF animasi
  if (file.type === 'image/svg+xml' || file.type === 'image/gif') return file;

  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(file);
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => resolve(file);
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxWidth || height > maxHeight) {
          if (width > height) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(file);

        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob || blob.size >= file.size) {
              resolve(file);
            } else {
              const fileName = file.name ? file.name.replace(/\.[^.]+$/, '.jpg') : 'evidence.jpg';
              const compressedFile = new File([blob], fileName, {
                type: 'image/jpeg',
                lastModified: Date.now()
              });
              resolve(compressedFile);
            }
          },
          'image/jpeg',
          quality
        );
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Mengekstrak ID file Google Drive dari berbagai format tautan Drive
 * @param {string} url
 * @returns {string|null} ID file Google Drive atau null jika bukan link Drive
 */
export const extractGoogleDriveFileId = (url) => {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  const match = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) ||
                trimmed.match(/\/d\/([a-zA-Z0-9_-]+)/) ||
                trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  return match && match[1] ? match[1] : null;
};

/**
 * Mengonversi URL gambar, khususnya Google Drive share link, menjadi URL stream gambar langsung
 * yang dapat dirender di tag <img src="..." /> tanpa terhalang viewer HTML Google atau CORS.
 * @param {string} url
 * @returns {string} URL langsung untuk <img src />
 */
export const formatDirectImageUrl = (url) => {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return trimmed;
  }
  const fileId = extractGoogleDriveFileId(trimmed);
  if (fileId) {
    // lh3.googleusercontent.com/d/{id} adalah Google User Content direct stream CDN
    return `https://lh3.googleusercontent.com/d/${fileId}`;
  }
  return trimmed;
};

/**
 * URL alternatif untuk Google Drive thumbnail resolusi tinggi (hingga 1600px)
 * Digunakan sebagai fallback jika endpoint utama membutuhkan stream ulang.
 * @param {string} url
 * @returns {string} URL thumbnail Google Drive atau URL asli
 */
export const getGoogleDriveThumbnailUrl = (url) => {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  const fileId = extractGoogleDriveFileId(trimmed);
  if (fileId) {
    return `https://drive.google.com/thumbnail?id=${fileId}&sz=w1600`;
  }
  return trimmed;
};

