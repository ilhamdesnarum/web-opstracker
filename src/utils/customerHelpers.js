// =========================================================================
// CUSTOMER HELPERS & STATUS FORMATTERS
// =========================================================================
import { getWoDismantleInfo } from '../utils.js';

function standardizeDate(dateStr) {
  if (!dateStr) return '';
  let str = String(dateStr).trim();
  if (!str || str === '-' || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') return '';

  // 1. Check GMT / Full Date Strings with timezone (e.g. "Wed May 20 2026 17:38:00 GMT+0700 (Western Indonesia Time)")
  if (str.includes('GMT') || str.includes('Western Indonesia Time') || /^[A-Za-z]{3}\s+[A-Za-z]{3}\s+\d{1,2}\s+\d{4}/.test(str)) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      try {
        return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);
      } catch (_e) { }
    }
  }

  // 2. Check ISO timestamp with timezone (T and Z or + offset)
  if (str.includes('T') && (str.endsWith('Z') || str.includes('+') || str.includes('-0') || str.includes('+0'))) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      try {
        return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);
      } catch (_e) { }
    }
  }

  // 3. Extract date part: split on comma, T, or space, and remove trailing punctuation
  let datePart = str.split(',')[0].trim().split(/[T ]/)[0].trim().replace(/[,;]+$/, '');

  // Check YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    return datePart;
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmy4 = datePart.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (dmy4) {
    const day = dmy4[1].padStart(2, '0');
    const month = dmy4[2].padStart(2, '0');
    const year = dmy4[3];
    return `${year}-${month}-${day}`;
  }

  // DD/MM/YY or DD-MM-YY or DD.MM.YY (2-digit year, e.g. 13-10-26 -> 2026-10-13)
  const dmy2 = datePart.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2})$/);
  if (dmy2) {
    const day = dmy2[1].padStart(2, '0');
    const month = dmy2[2].padStart(2, '0');
    const year = `20${dmy2[3]}`;
    return `${year}-${month}-${day}`;
  }

  // YYYY/MM/DD or YYYY.MM.DD
  const ymd4 = datePart.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})$/);
  if (ymd4) {
    const year = ymd4[1];
    const month = ymd4[2].padStart(2, '0');
    const day = ymd4[3].padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  // Fallback: try Date parsing
  try {
    const d = new Date(datePart);
    if (!isNaN(d.getTime()) && d.getFullYear() > 2000) {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);
    }
  } catch (_e) { }

  return datePart;
};

const formatDateDisplay = (dateStr) => {
  if (!dateStr) return '';
  const std = standardizeDate(dateStr);
  if (!std) return '';
  const parts = std.split('-');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return std;
};

const getExpDateDisplay = (item) => {
  if (!item) return '';
  if (item.tanggalBerakhir) {
    const formatted = formatDateDisplay(item.tanggalBerakhir);
    if (formatted) return formatted;
  }
  // Fallback: Jika tanggal berakhir belum tercatat tetapi ada telat bayar hari, hitung tanggal jatuh tempo mundur dari hari ini
  if (item.telatBayarHari !== null && item.telatBayarHari !== undefined && !isNaN(Number(item.telatBayarHari)) && Number(item.telatBayarHari) > 0) {
    const d = new Date();
    d.setDate(d.getDate() - Number(item.telatBayarHari));
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}-${month}-${year}`;
  }
  return '';
};

const toProperCase = (str) => {
  if (!str) return '';
  return String(str).toLowerCase().replace(/\b\w/g, char => char.toUpperCase());
};

const extractKendalaData = (item) => {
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

const extractPendingData = (item) => {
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

const cleanDbDate = (val) => {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m1 = s.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})$/);
  if (m1) return `${m1[3]}-${m1[2].padStart(2, '0')}-${m1[1].padStart(2, '0')}`;
  const m2 = s.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{2})$/);
  if (m2) return `20${m2[3]}-${m2[2].padStart(2, '0')}-${m2[1].padStart(2, '0')}`;
  return null;
};

const extractSuspendData = (item) => {
  if (!item) return { note: '', reporter: '', date: '' };
  let note = item.catatanSuspend || item.catatan_suspend || item.catatan_remind || item.catatanRemind || '';
  // Hanya ambil dari issue_kendala jika murni teks reminder pembayaran (bukan catatan perbaikan/kendala teknis)
  if (!note && item.issueKendala && /remind|bayar|tagih|tunggak/i.test(item.issueKendala)) {
    note = item.issueKendala;
  }
  let reporter = item.reporterSuspend || item.reporter_suspend || '';
  let date = item.tanggalSuspend || item.tanggal_suspend || item.tanggalRemind || item.tanggal_remind || '';

  for (const key in item) {
    const lk = String(key).toLowerCase();
    if (lk.includes('catatan') && lk.includes('suspend') && !note) note = item[key];
    if (lk.includes('reporter') && lk.includes('suspend') && !reporter) reporter = item[key];
    if (lk.includes('tanggal') && (lk.includes('suspend') || lk.includes('remind')) && !date) date = item[key];
  }

  // Ekstrak tanggal langsung jika tertulis di dalam teks catatan (contoh: "Done remind 07/11/2026...")
  if (!date && note) {
    const match = String(note).match(/(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})/);
    if (match) {
      date = match[1];
    }
  }
  if (date) {
    const cd = cleanDbDate(date);
    if (cd) date = cd;
  }

  // Sanitasi reporter: Petugas follow up reminder suspend BUKAN nama sales atau stasiun
  const salesLower = String(item.namaSales || item.nama_sales || '').trim().toLowerCase();
  const repLower = String(reporter || '').trim().toLowerCase();
  if (
    !note ||
    note === 'Belum ada catatan reminder' ||
    (salesLower && (repLower === salesLower || repLower === `cs ${salesLower}`)) ||
    repLower.startsWith('cs ') ||
    repLower.startsWith('desa ') ||
    repLower.startsWith('bumdes ')
  ) {
    reporter = '';
  }

  return { note, reporter, date };
};

const extractDismantleData = (item) => {
  if (!item) return { reason: '', reporter: '', date: '' };
  const r = String(item.reasonDismantle || item.reason_dismantle || '').replace(/\[WO DISMANTLE\][^\n]*/g, '').trim();
  const k = String(item.issueKendala || item.issue_kendala || '').trim();
  const isMeaningful = (txt) => txt && txt !== '.' && txt !== '-' && txt !== ',' && txt !== 'ya' && txt !== 'yo' && !txt.toLowerCase().includes('dismantle');
  const reason = isMeaningful(r)
    ? r
    : isMeaningful(k)
      ? k
      : (r && r !== '.' && r !== ',')
        ? (r.toLowerCase() === 'ya' || r.toLowerCase() === 'yo' ? `Alasan: ${r}` : r)
        : (isMeaningful(k) ? k : '');

  const woInfo = getWoDismantleInfo(item);
  const reporter = woInfo?.teknisi
    || item.petugasAktivasi
    || item.petugasIkr
    || item.reporterKendala
    || item.reporter_kendala
    || item.reporterPending
    || item.reporter_pending
    || '-';

  const date = item.tanggalDismantle || item.tanggal_dismantle || item.tglDismantle || '';

  return { reason, reporter, date };
};

// --- Helper Function: Pencari Status Pelanggan Global ---
const getGlobalStatusStr = (item) => {
  const valAktivasi = String(item.aktivasi || item.statusAktivasi || '').trim().toUpperCase();
  const valIkr = String(item.ikr || item.statusIkr || '').trim().toUpperCase();

  if (valAktivasi === 'AKTIF' || valAktivasi === 'SUDAH') return "AKTIF";
  if (valAktivasi === 'SUSPEND') return "SUSPEND";
  if (valAktivasi === 'READY TO DISMANTLE' || valAktivasi === 'DISMANTLING') return "READY TO DISMANTLE";
  if (valAktivasi === 'DISMANTLED' || valAktivasi === 'DISMANTLE') return "DISMANTLED";

  // Status PENDING jika aktivasi/ikr diset PENDING (Reschedule / Janji Pasang)
  if (valAktivasi === 'PENDING' || valIkr === 'PENDING') return "PENDING";

  // Status KENDALA mutlak hanya jika status aktivasi/ikr diset KENDALA
  if (valAktivasi === 'KENDALA' || valIkr === 'KENDALA' || valAktivasi.includes('KENDALA') || valIkr.includes('KENDALA')) {
    return "KENDALA";
  }

  if (valIkr === 'SUDAH') return "SUDAH IKR";
  if (valIkr === 'BELUM' || valAktivasi === 'BELUM' || valAktivasi === 'WAITING' || valAktivasi === '') return "WAITING";
  return "WAITING";
};

const buildCustomerWaLink = (item, statusStr = '', currentUser = null, confirmedLabel = '') => {
  const rawHp = String(item?.nomorHp || item?.nomor_hp || '').replace(/\D/g, '');
  if (!rawHp) return '';
  const waPhone = rawHp.startsWith('0') ? `62${rawHp.slice(1)}` : rawHp;

  const hour = new Date().getHours();
  const greeting = hour >= 4 && hour < 11
    ? 'Selamat Pagi'
    : hour >= 11 && hour < 15
      ? 'Selamat Siang'
      : hour >= 15 && hour < 18
        ? 'Selamat Sore'
        : 'Selamat Malam';

  const rawCustName = String(item?.namaPelanggan || '').trim();
  const custName = rawCustName ? toProperCase(rawCustName) : 'Pelanggan';
  const custId = String(item?.idPelanggan || '').trim() || '-';
  const rawSender = String(currentUser?.nama || currentUser?.name || currentUser?.full_name || currentUser?.username || '').trim();
  const intro = (rawSender && rawSender.toLowerCase() !== 'superuser')
    ? `Perkenalkan, saya ${toProperCase(rawSender)} dari tim Starlite.`
    : 'Perkenalkan, kami dari tim Starlite.';

  const s = String(statusStr || getGlobalStatusStr(item || {})).toUpperCase();
  let body = '';

  if (confirmedLabel && (s === 'WAITING' || s === 'PENDING')) {
    body = `Kami ingin mengonfirmasi kembali jadwal pemasangan layanan internet Starlite (ID Pelanggan: ${custId}) pada ${confirmedLabel}. Mohon kesediaannya menginformasikan apakah Bapak/Ibu berada di lokasi pada jadwal tersebut agar tim teknisi kami dapat hadir tepat waktu. Terima kasih.`;
  } else if (s === 'WAITING') {
    body = `Kami ingin mengonfirmasi jadwal pemasangan layanan internet Starlite (ID Pelanggan: ${custId}). Mohon informasinya, hari dan jam berapa Bapak/Ibu berkenan dan berada di lokasi untuk proses pemasangan agar dapat segera kami jadwalkan. Terima kasih.`;
  } else if (s === 'PENDING') {
    body = `Menindaklanjuti penjadwalan ulang pemasangan layanan internet Starlite (ID Pelanggan: ${custId}). Mohon informasinya, hari dan jam berapa Bapak/Ibu berkenan dan berada di lokasi agar pemasangan dapat segera kami jadwalkan kembali. Terima kasih.`;
  } else if (s.includes('KENDALA')) {
    body = `Terkait pemasangan layanan internet Starlite (ID Pelanggan: ${custId}), kami ingin berkoordinasi mengenai kendala di lokasi sebelumnya agar dapat segera kami tindak lanjuti. Mohon kesediaannya untuk kami konfirmasi lebih lanjut. Terima kasih.`;
  } else if (s === 'SUSPEND' || s.includes('DISMANTLE')) {
    body = `Kami ingin menginformasikan terkait status layanan internet Starlite (ID Pelanggan: ${custId}) yang saat ini sedang isolir/nonaktif sementara. Mohon informasinya apakah layanan masih berkenan dilanjutkan atau ada kendala dalam proses pembayaran. Terima kasih.`;
  } else if (s.includes('AKTIF') || s === 'DONE') {
    body = `Kami ingin menyapa Bapak/Ibu terkait layanan internet Starlite (ID Pelanggan: ${custId}). Apakah koneksi internet saat ini berjalan lancar atau ada kendala yang perlu kami bantu? Terima kasih.`;
  } else {
    body = `Kami ingin mengonfirmasi terkait layanan internet Starlite (ID Pelanggan: ${custId}). Terima kasih.`;
  }

  const text = `${greeting} Bapak/Ibu ${custName}, ${intro} ${body}`;
  return `https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`;
};

export {
  standardizeDate,
  formatDateDisplay,
  getExpDateDisplay,
  toProperCase,
  extractKendalaData,
  extractPendingData,
  cleanDbDate,
  extractSuspendData,
  extractDismantleData,
  getGlobalStatusStr,
  buildCustomerWaLink
};
