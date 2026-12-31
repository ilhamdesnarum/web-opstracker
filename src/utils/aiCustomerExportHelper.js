import { getGlobalStatusStr, standardizeDate } from './customerHelpers';

const KNOWN_STATIONS = [
  { key: 'alastua', label: 'Alastua', aliases: ['alastua', 'ata'] },
  { key: 'brumbung', label: 'Brumbung', aliases: ['brumbung', 'bbg'] },
  { key: 'demak', label: 'Demak', aliases: ['demak'] },
  { key: 'kalibodri', label: 'Kalibodri', aliases: ['kalibodri', 'kbd'] },
  { key: 'kaliwungu', label: 'Kaliwungu', aliases: ['kaliwungu', 'kln'] },
  { key: 'kradenan', label: 'Kradenan', aliases: ['kradenan', 'knn'] },
  { key: 'krengseng', label: 'Krengseng', aliases: ['krengseng', 'kns'] },
  { key: 'randublatung', label: 'Randublatung', aliases: ['randublatung', 'rbg'] },
  { key: 'semarang tawang', label: 'Semarang Tawang', aliases: ['semarang tawang', 'tawang', 'smt'] },
  { key: 'sulur', label: 'Sulur', aliases: ['sulur'] },
  { key: 'wadu', label: 'Wadu', aliases: ['wadu', 'wdu'] },
  { key: 'weleri', label: 'Weleri', aliases: ['weleri', 'wlr'] },
];

const normalizeStationName = (raw) => {
  let s = String(raw || '').trim();
  if (!s) return '-';
  if (s.toUpperCase().includes('ST-')) {
    s = s.split(/ST-/i)[1].trim();
  }
  if (s.toLowerCase() === 'tawang') return 'Semarang Tawang';
  return s;
};

const detectFormat = (msg) => {
  const hasExcel = /\b(excel|xlsx|xls|spreadsheet)\b/i.test(msg);
  const hasPdf = /\bpdf\b/i.test(msg);
  if (hasExcel && hasPdf) return 'both';
  if (hasPdf) return 'pdf';
  if (hasExcel) return 'xlsx';
  return null;
};

const detectStationFilter = (msg) => {
  const low = msg.toLowerCase();
  for (const st of KNOWN_STATIONS) {
    for (const alias of st.aliases) {
      const re = new RegExp(`\\b${alias}\\b`, 'i');
      if (re.test(low)) return st.label;
    }
  }
  return '';
};

const detectStatusFilters = (msg) => {
  const low = msg.toLowerCase();
  const found = new Set();

  // Cek "ready to dismantle(d)" terlebih dahulu sebelum "dismantle(d)"
  const hasReadyDismantle = /\bready\s*(to\s*)?dismantl(?:e|ed|ing)?\b|\bdismantling\b/i.test(low);
  if (hasReadyDismantle) found.add('READY TO DISMANTLE');

  // Hapus frasa "ready to dismantle..." sementara untuk mendeteksi status "dismantled" terpisah
  const withoutReady = low.replace(/\bready\s*(to\s*)?dismantl(?:e|ed|ing)?\b/gi, ' ');
  if (/\bdismantl(?:e|ed)\b/i.test(withoutReady)) {
    found.add('DISMANTLED');
  }

  if (/\baktif\b|\bactive\b/i.test(low)) found.add('AKTIF');
  if (/\bsuspend\b|\bisolir\b/i.test(low)) found.add('SUSPEND');
  if (/\bkendala\b/i.test(low)) found.add('KENDALA');
  if (/\bpending\b/i.test(low)) found.add('PENDING');
  if (/\bwaiting\b|\bantri(?:an)?\b/i.test(low)) found.add('WAITING');
  if (/\bsudah\s*ikr\b/i.test(low)) found.add('SUDAH IKR');

  return Array.from(found);
};

const COL_DEFS = {
  idPelanggan: { label: 'ID Pelanggan', get: (c) => String(c.idPelanggan || c.id_pelanggan || '-') },
  namaPelanggan: { label: 'Nama Pelanggan', get: (c) => String(c.namaPelanggan || c.nama_pelanggan || '-') },
  stasiun: { label: 'Stasiun', get: (c) => normalizeStationName(c.stasiun) },
  status: { label: 'Status', get: (c) => getGlobalStatusStr(c) },
  odc: {
    label: 'ODC',
    get: (c, ctx) => {
      const resolved = ctx?.resolveKodeOdc ? ctx.resolveKodeOdc(c) : '';
      return resolved || String(c.odc || '-');
    },
  },
  odp: { label: 'ODP', get: (c) => String(c.odpAktual || c.kodeOdp || c.odp || '-') },
  portOdp: { label: 'Port ODP', get: (c) => String(c.portOdp || c.port_odp || '-') },
  nomorHp: { label: 'No. HP', get: (c) => String(c.nomorHp || c.nomor_hp || '-') },
  alamat: { label: 'Alamat', get: (c) => String(c.alamat || '-') },
  snOnt: { label: 'SN ONT', get: (c) => String(c.snOnt || c.sn_ont || '-') },
  namaPaket: { label: 'Paket', get: (c) => String(c.namaPaket || c.nama_paket || '-') },
  namaSales: { label: 'Sales', get: (c) => String(c.namaSales || c.nama_sales || '-') },
  petugasIkr: { label: 'Petugas IKR', get: (c) => String(c.petugasIkr || c.petugas_ikr || '-') },
  tglAktivasi: { label: 'Tgl Aktivasi', get: (c) => String(c.tglAktivasi || c.tgl_aktivasi || '-') },
  catatan: {
    label: 'Catatan / Kendala',
    get: (c) => String(c.issueKendala || c.issue_kendala || c.catatanPending || c.catatanSuspend || c.catatan || '-'),
  },
};

const detectRequestedColumns = (msg, statuses) => {
  const low = msg.toLowerCase();
  const cols = [];

  if (/\bid\s*pelanggan\b|\bid\s*cust\b|\bid\b/i.test(low)) cols.push('idPelanggan');
  if (/\bnama\b|\bpelanggan\b/i.test(low) && !/\bnama\s*sales\b/i.test(low)) {
    if (!cols.includes('namaPelanggan')) cols.push('namaPelanggan');
  }
  if (/\bstasiun\b/i.test(low) && /\bkolom\b|\bdata\b|\bsertakan\b|\bdengan\b/i.test(low)) {
    // hanya masukkan jika user menyebut kolom secara eksplisit (mis. bukan sekadar "di stasiun kradenan")
    if (/\bstasiun(?:nya)?\s*(?:,|\bdan\b)/i.test(low)) cols.push('stasiun');
  }
  if (/\bstatus(?:nya)?\b/i.test(low) && (statuses.length > 1 || /\bkolom\s*status\b/i.test(low))) {
    cols.push('status');
  }
  if (/\bodc\b/i.test(low)) cols.push('odc');
  if (/\bodp\b/i.test(low)) cols.push('odp');
  if (/\bport\b/i.test(low)) cols.push('portOdp');
  if (/\b(?:no\.?\s*hp|nomor\s*hp|hp|wa|telepon|telp|kontak)\b/i.test(low)) cols.push('nomorHp');
  if (/\balamat\b/i.test(low)) cols.push('alamat');
  if (/\bsn\b|\bsn\s*ont\b/i.test(low)) cols.push('snOnt');
  if (/\bpaket\b/i.test(low)) cols.push('namaPaket');
  if (/\bsales\b/i.test(low)) cols.push('namaSales');
  if (/\b(?:petugas|teknisi)\b/i.test(low)) cols.push('petugasIkr');
  if (/\b(?:tgl|tanggal)\s*aktivasi\b/i.test(low)) cols.push('tglAktivasi');
  if (/\b(?:catatan|alasan|keterangan|issue)\b/i.test(low)) cols.push('catatan');

  // Cek apakah user secara eksplisit menyebutkan daftar kolom (mis. "dengan data ID pelanggan, Nama, ODC dan ODP nya")
  const explicitFieldHint = /\b(odc|odp|port|sn|alamat|no\.?\s*hp|nomor\s*hp|paket|sales)\b/i.test(low);
  if (explicitFieldHint && cols.length >= 2) {
    // Jika user filter > 1 status (mis. ready to dismantle dan dismantled), sertakan kolom Status agar bisa dibedakan
    if (statuses.length > 1 && !cols.includes('status')) {
      const insertAt = cols.includes('namaPelanggan') ? cols.indexOf('namaPelanggan') + 1 : cols.length;
      cols.splice(insertAt, 0, 'status');
    }
    return Array.from(new Set(cols));
  }

  return ['idPelanggan', 'namaPelanggan', 'stasiun', 'status', 'odc', 'odp', 'portOdp', 'nomorHp', 'alamat'];
};

export function tryBuildAnomalyExport(message, pelangganData = [], odpData = [], history = []) {
  const msg = String(message || '').trim();
  if (!msg || !Array.isArray(pelangganData) || pelangganData.length === 0) return null;

  const lastAssistantMsg = [...(history || [])]
    .reverse()
    .find((m) => m && m.role === 'assistant' && typeof m.content === 'string')?.content || '';

  const combinedCtx = `${msg}\n${lastAssistantMsg}`;
  const hasExportVerb = /\b(kirim|kirimkan|buat|buatkan|bikin|bikinkan|ekspor|export|unduh|download|cetak|file|dokumen|rekap|semua\s*data)\b/i.test(msg);
  const hasAnomalyIntent =
    /\b(anomali|kebersihan\s*data|tanpa\s*tanggal\s*aktivasi|tanpa\s*tgl\s*aktivasi|tanpa\s*tanggal\s*ikr|tanpa\s*tgl\s*ikr|tanpa\s*odp|tanpa\s*sn\s*ont)\b/i.test(combinedCtx);

  if (!hasExportVerb || !hasAnomalyIntent) return null;

  const format = detectFormat(msg) || detectFormat(lastAssistantMsg) || 'xlsx';
  const stationFilter = detectStationFilter(msg);

  const wantNoTglAkt = /\btanpa\s*(?:tanggal|tgl)\s*aktivasi\b/i.test(msg);
  const wantNoTglIkr = /\btanpa\s*(?:tanggal|tgl)\s*ikr\b/i.test(msg);
  const wantNoOdpSn = /\btanpa\s*odp|\btanpa\s*sn/i.test(msg);
  const includeAll = (!wantNoTglAkt && !wantNoTglIkr && !wantNoOdpSn) || (wantNoTglAkt && wantNoTglIkr && wantNoOdpSn);

  const scoped = stationFilter
    ? pelangganData.filter((c) => normalizeStationName(c.stasiun).toLowerCase().includes(stationFilter.toLowerCase()))
    : pelangganData;

  const isBlankVal = (v) => {
    const s = String(v || '').trim();
    return !s || s === '-' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined';
  };

  const noTglAktRows = [];
  const noTglIkrRows = [];
  const noOdpSnRows = [];

  for (const c of scoped) {
    const ikrUp = String(c.ikr || c.statusIkr || c.status_ikr || '').trim().toUpperCase();
    const aktUp = String(c.aktivasi || c.statusAktivasi || c.status_aktivasi || '').trim().toUpperCase();
    const gStatus = getGlobalStatusStr(c);
    const isSudahIkr = ikrUp === 'SUDAH' || ['AKTIF', 'SUSPEND', 'READY TO DISMANTLE', 'DISMANTLED'].includes(gStatus);

    const stdAkt = standardizeDate(c.tglAktivasi || c.timestampAktivasi || '');
    const stdIkr = standardizeDate(c.tglIkr || '');

    // 1. Sudah IKR / Sudah Aktif-Suspend-Dismantle tetapi Tanggal Aktivasi kosong
    if (isSudahIkr && !stdAkt && ['AKTIF', 'SUSPEND', 'READY TO DISMANTLE', 'DISMANTLED', 'SUDAH IKR'].includes(gStatus)) {
      noTglAktRows.push(c);
    }
    // 2. Sudah IKR tetapi Tanggal IKR kosong
    if (ikrUp === 'SUDAH' && !stdIkr) {
      noTglIkrRows.push(c);
    }
    // 3. Pelanggan Aktif tanpa ODP atau tanpa SN ONT
    if (gStatus === 'AKTIF' && (isBlankVal(c.odpAktual || c.kodeOdp || c.odp) || isBlankVal(c.snOnt || c.sn_ont))) {
      noOdpSnRows.push(c);
    }
  }

  const headers = ['No', 'ID Pelanggan', 'Nama Pelanggan', 'Stasiun', 'Status IKR', 'Status Aktivasi', 'Tgl IKR', 'Tgl Aktivasi', 'ODP', 'SN ONT'];
  const mapRow = (c, idx) => [
    String(idx + 1),
    String(c.idPelanggan || c.id_pelanggan || '-'),
    String(c.namaPelanggan || c.nama_pelanggan || '-'),
    normalizeStationName(c.stasiun),
    String(c.ikr || c.statusIkr || '-'),
    String(c.aktivasi || c.statusAktivasi || getGlobalStatusStr(c) || '-'),
    standardizeDate(c.tglIkr || '') || String(c.tglIkr || '-').trim() || '-',
    standardizeDate(c.tglAktivasi || c.timestampAktivasi || '') || '-',
    String(c.odpAktual || c.kodeOdp || c.odp || '-').replace(/[\u200B-\u200F\uFEFF]/g, '').trim() || '-',
    String(c.snOnt || c.sn_ont || '-'),
  ];

  const maxPerSection = format === 'pdf' ? 250 : 5000;
  const sections = [];

  if ((includeAll || wantNoTglAkt) && noTglAktRows.length > 0) {
    sections.push({
      heading: `1. Sudah IKR Tanpa Tgl Aktivasi (${noTglAktRows.length})`,
      paragraphs: [],
      bullets: [],
      table: { headers, rows: noTglAktRows.slice(0, maxPerSection).map(mapRow) },
    });
  }
  if ((includeAll || wantNoTglIkr) && noTglIkrRows.length > 0) {
    sections.push({
      heading: `2. Sudah IKR Tanpa Tgl IKR (${noTglIkrRows.length})`,
      paragraphs: [],
      bullets: [],
      table: { headers, rows: noTglIkrRows.slice(0, maxPerSection).map(mapRow) },
    });
  }
  if ((includeAll || wantNoOdpSn) && noOdpSnRows.length > 0) {
    sections.push({
      heading: `3. Aktif Tanpa ODP atau SN ONT (${noOdpSnRows.length})`,
      paragraphs: [],
      bullets: [],
      table: { headers, rows: noOdpSnRows.slice(0, maxPerSection).map(mapRow) },
    });
  }

  const totalRows = sections.reduce((acc, s) => acc + (s.table?.rows?.length || 0), 0);
  if (sections.length === 0) {
    return {
      reply: `Tidak ditemukan anomali data pelanggan${stationFilter ? ` di Stasiun ${stationFilter}` : ''}.`,
      documents: [],
      toolsUsed: ['ekspor_audit_anomali'],
    };
  }

  const nowStr = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date()) + ' WIB';
  const dateTag = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());

  const docSpec = {
    id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    format,
    filename: `Audit_Anomali_Pelanggan${stationFilter ? `_${stationFilter.replace(/\s+/g, '_')}` : ''}_${dateTag}`.slice(0, 64),
    title: `Laporan Lengkap Audit Anomali Data Pelanggan${stationFilter ? ` - ${stationFilter}` : ''}`,
    subtitle: 'Starlite by Desnarum - PT Desnarum Jaya Akasha',
    period: `Per ${nowStr}`,
    summary: `Ekspor lengkap seluruh data anomali pelanggan${stationFilter ? ` di Stasiun ${stationFilter}` : ''}: Sudah IKR Tanpa Tgl Aktivasi (${noTglAktRows.length}), Sudah IKR Tanpa Tgl IKR (${noTglIkrRows.length}), dan Pelanggan Aktif Tanpa ODP/SN ONT (${noOdpSnRows.length}).`,
    highlights: [
      { label: 'Tanpa Tgl Aktivasi', value: `${noTglAktRows.length} pelanggan` },
      { label: 'Tanpa Tgl IKR', value: `${noTglIkrRows.length} pelanggan` },
      { label: 'Tanpa ODP/SN ONT', value: `${noOdpSnRows.length} pelanggan` },
      { label: 'Total Baris Diekspor', value: `${totalRows} baris` },
    ],
    sections,
    table_count: sections.length,
    row_count: totalRows,
    generated_at: nowStr,
  };

  return {
    reply: `Siap! File ${format === 'pdf' ? 'PDF' : format === 'both' ? 'Excel & PDF' : 'Excel'} berisi **seluruh ${totalRows} data anomali** sudah dibuat lengkap per sheet:\n\n- **Sudah IKR Tanpa Tgl Aktivasi:** ${noTglAktRows.length} pelanggan\n- **Sudah IKR Tanpa Tgl IKR:** ${noTglIkrRows.length} pelanggan\n- **Aktif Tanpa ODP / SN ONT:** ${noOdpSnRows.length} pelanggan\n\nSilakan klik tombol unduh di bawah ini.`,
    documents: [docSpec],
    toolsUsed: ['ekspor_audit_anomali'],
  };
}

export function tryBuildCustomerListExport(message, pelangganData = [], pageContext = null, odpData = [], history = []) {
  const msg = String(message || '').trim();
  if (!msg || !Array.isArray(pelangganData) || pelangganData.length === 0) return null;

  let effectiveMsg = msg;
  let format = detectFormat(msg);
  let hasExportVerb = /\b(kirim|kirimkan|buat|buatkan|bikin|bikinkan|ekspor|export|unduh|download|cetak|file|dokumen|rekap)\b/i.test(msg);
  let hasCustomerListIntent = /\b(pelanggan|customer|cust|list|daftar)\b/i.test(msg);

  const lastAssistantMsg = [...(history || [])]
    .reverse()
    .find((m) => m && m.role === 'assistant' && typeof m.content === 'string')?.content || '';
  const isShortAffirmative = /^(iya+|ya+|yaa+|boleh+|ok+e*|siap+|gas+|lanjut+|silakan+|mau+|tolong+|kirim+|buatkan+|yep|yes)[\s.!]*$/i.test(msg);
  const assistantOfferedExport = /\b(excel|xlsx|pdf|file)\b/i.test(lastAssistantMsg) && /\?/.test(lastAssistantMsg);

  const isFollowUpExport =
    /\b(kirim\s*ulang|buat\s*ulang|ulang(?:i|in)?|urut(?:kan|in)?|di\s*urut(?:kan)?|sort|tambahkan|sertakan)\b/i.test(msg) ||
    (isShortAffirmative && assistantOfferedExport);

  // Jika pesan berupa follow-up ("kirim ulang ya..." atau "bolehh" setelah AI menawarkan file Excel),
  // gabungkan konteks filter dari pesan ekspor pelanggan sebelumnya di history (atau dari tawaran AI terakhir).
  if (isFollowUpExport && (!format || !hasCustomerListIntent)) {
    const prevUserMsgs = (history || [])
      .filter((m) => m && m.role === 'user' && typeof m.content === 'string')
      .map((m) => m.content.trim())
      .reverse();
    const prevExportMsg = prevUserMsgs.find((pm) => {
      const pFmt = detectFormat(pm);
      const pVerb = /\b(kirim|kirimkan|buat|buatkan|bikin|bikinkan|ekspor|export|unduh|download|cetak|file|dokumen|rekap)\b/i.test(pm);
      const pCust = /\b(pelanggan|customer|cust|list|daftar)\b/i.test(pm);
      return Boolean(pFmt && pVerb && pCust);
    });
    if (prevExportMsg) {
      effectiveMsg = `${prevExportMsg} ${msg}`;
      format = format || detectFormat(prevExportMsg);
      hasExportVerb = true;
      hasCustomerListIntent = true;
    } else if (assistantOfferedExport) {
      const recentContext = [...prevUserMsgs.slice(0, 3).reverse(), lastAssistantMsg].join(' ');
      effectiveMsg = `${recentContext} ${msg}`;
      format = format || detectFormat(lastAssistantMsg) || 'xlsx';
      hasExportVerb = true;
      hasCustomerListIntent = true;
    }
  }

  if (!format) return null;
  const isNonCustomerTopic = /\b(gamas|tiket\s*visit|pre-?register|leads|okupansi|performansi|take-?up|log\s*aktivitas|user)\b/i.test(effectiveMsg);

  if (!hasExportVerb || !hasCustomerListIntent || isNonCustomerTopic) return null;

  const cleanCodeStr = (val) => String(val || '').replace(/[\u200B-\u200F\u202A-\u202E\uFEFF\s]+/g, '').trim();

  // Lookup kode ODC panjang (mis. W1_KNN_CJ.DKT_018) dari tabel odp (kode_odp -> kode_odc)
  const odpToKodeOdc = new Map();
  (odpData || []).forEach((o) => {
    if (!o) return;
    const kodeOdc = cleanCodeStr(o.kodeOdc || o.kode_odc || '');
    if (!kodeOdc) return;
    const k1 = cleanCodeStr(o.kodeOdp || o.kode_odp || '').toUpperCase();
    const k2 = cleanCodeStr(o.label || '').toUpperCase();
    if (k1 && !odpToKodeOdc.has(k1)) odpToKodeOdc.set(k1, kodeOdc);
    if (k2 && !odpToKodeOdc.has(k2)) odpToKodeOdc.set(k2, kodeOdc);
  });

  const resolveKodeOdc = (c) => {
    const rawOdp = cleanCodeStr(c.odpAktual || c.kodeOdp || c.odp || '');
    if (rawOdp) {
      const upper = rawOdp.toUpperCase();
      if (odpToKodeOdc.has(upper)) return odpToKodeOdc.get(upper);
      // Fallback jika kode ODP berakhiran _L1/_L2/_L3/_L4 (mis. W1_KNN_CJ.DKT_018_L3 -> W1_KNN_CJ.DKT_018)
      const stripped = rawOdp.replace(/_L\d+$/i, '').trim();
      if (stripped && stripped !== rawOdp && /^[A-Z0-9._-]+$/i.test(stripped)) return stripped;
    }
    return String(c.odc || '').trim();
  };

  const stationFilter = detectStationFilter(effectiveMsg);
  const statuses = detectStatusFilters(effectiveMsg);

  // Deteksi filter kode ODC spesifik jika disebut (mis. "ODC 20" atau "ODC 13")
  const odcMatch = effectiveMsg.match(/\bodc\s*([a-z0-9_-]+)/i);
  const odcFilter = odcMatch && !['dan', 'atau', 'serta', 'dengan', 'nya', 'odp', 'yg', 'yang', 'sudah', 'di', 'diurutkan'].includes(odcMatch[1].toLowerCase())
    ? odcMatch[1].trim()
    : '';

  // Deteksi filter kode ODP spesifik jika disebut (mis. "W1_KNN_CJ.DKT_020_L3")
  const odpMatch = effectiveMsg.match(/\b(W\d+_[A-Z0-9._-]+)\b/i);
  const odpFilter = odpMatch ? odpMatch[1].trim() : '';

  const filtered = pelangganData.filter((c) => {
    if (stationFilter) {
      const stNorm = normalizeStationName(c.stasiun).toLowerCase();
      if (!stNorm.includes(stationFilter.toLowerCase())) return false;
    }
    if (statuses.length > 0) {
      const gStatus = getGlobalStatusStr(c);
      if (!statuses.includes(gStatus)) return false;
    }
    if (odcFilter) {
      const cOdc = `${c.odc || ''} ${resolveKodeOdc(c)}`.toLowerCase();
      if (!cOdc.includes(odcFilter.toLowerCase())) return false;
    }
    if (odpFilter) {
      const cOdp = String(c.odpAktual || c.kodeOdp || c.odp || '').toLowerCase();
      if (!cOdp.includes(odpFilter.toLowerCase())) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    return {
      reply: `Tidak ditemukan data pelanggan yang cocok dengan filter tersebut (${[
        stationFilter ? `Stasiun ${stationFilter}` : '',
        statuses.length > 0 ? `Status: ${statuses.join(', ')}` : '',
        odcFilter ? `ODC: ${odcFilter}` : '',
        odpFilter ? `ODP: ${odpFilter}` : '',
      ].filter(Boolean).join(', ') || 'Semua Data'}).`,
      documents: [],
      toolsUsed: ['ekspor_daftar_pelanggan'],
    };
  }

  const maxRows = format === 'pdf' ? 400 : 5000;
  const colCtx = { resolveKodeOdc };

  // Pengurutan (jika user meminta diurutkan berdasarkan ODC / ODP / Status / Nama)
  const wantsSort = /\b(urut(?:kan|in)?|di\s*urut(?:kan)?|sort)\b/i.test(effectiveMsg);
  const sortedList = [...filtered];
  if (wantsSort) {
    const sortByStatus = /\bstatus\b/i.test(msg) && !/\bodc\b/i.test(msg);
    const sortByNama = /\bnama\b/i.test(msg) && !/\bodc\b/i.test(msg);
    sortedList.sort((a, b) => {
      if (sortByNama) {
        return String(a.namaPelanggan || '').localeCompare(String(b.namaPelanggan || ''), 'id');
      }
      if (sortByStatus) {
        const sCmp = getGlobalStatusStr(a).localeCompare(getGlobalStatusStr(b), 'id');
        if (sCmp !== 0) return sCmp;
      }
      const odcA = COL_DEFS.odc.get(a, colCtx);
      const odcB = COL_DEFS.odc.get(b, colCtx);
      const emptyA = !odcA || odcA === '-';
      const emptyB = !odcB || odcB === '-';
      if (emptyA !== emptyB) return emptyA ? 1 : -1;
      const odcCmp = odcA.localeCompare(odcB, 'id', { numeric: true });
      if (odcCmp !== 0) return odcCmp;
      const odpA = COL_DEFS.odp.get(a, colCtx);
      const odpB = COL_DEFS.odp.get(b, colCtx);
      const odpCmp = odpA.localeCompare(odpB, 'id', { numeric: true });
      if (odpCmp !== 0) return odpCmp;
      return String(a.idPelanggan || '').localeCompare(String(b.idPelanggan || ''), 'id');
    });
  }

  const exportRows = sortedList.slice(0, maxRows);
  const activeCols = detectRequestedColumns(effectiveMsg, statuses);
  const headers = ['No', ...activeCols.map((k) => COL_DEFS[k].label)];
  const rows = exportRows.map((c, idx) => [
    String(idx + 1),
    ...activeCols.map((k) => COL_DEFS[k].get(c, colCtx)),
  ]);

  const statusCounts = {};
  for (const c of filtered) {
    const st = getGlobalStatusStr(c);
    statusCounts[st] = (statusCounts[st] || 0) + 1;
  }

  const filterParts = [];
  if (stationFilter) filterParts.push(`Stasiun ${stationFilter}`);
  if (statuses.length > 0) filterParts.push(`Status: ${statuses.join(', ')}`);
  if (odcFilter) filterParts.push(`ODC: ${odcFilter}`);
  if (odpFilter) filterParts.push(`ODP: ${odpFilter}`);
  const filterDesc = filterParts.length > 0 ? filterParts.join(' | ') : 'Semua Pelanggan';

  const nowStr = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date()) + ' WIB';

  const dateTag = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  const stSlug = stationFilter ? stationFilter.replace(/\s+/g, '_') : 'Semua';
  const statusSlug = statuses.length > 0 ? `_${statuses.map((s) => s.replace(/\s+/g, '_')).join('_').slice(0, 28)}` : '';
  const filename = `Pelanggan_${stSlug}${statusSlug}_${dateTag}`.slice(0, 64);
  const title = `Daftar Data Pelanggan ${stationFilter || 'OpsTracker'}${statuses.length > 0 ? ` (${statuses.join(' & ')})` : ''}`;

  const highlights = [
    { label: 'Total Pelanggan', value: `${filtered.length} data` },
    ...Object.entries(statusCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([st, cnt]) => ({ label: st, value: `${cnt} pelanggan` })),
  ];

  const docSpec = {
    id: `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    format,
    filename,
    title,
    subtitle: 'Starlite by Desnarum - PT Desnarum Jaya Akasha',
    period: `Per ${nowStr} (${filterDesc})`,
    summary: `Ekspor daftar pelanggan untuk ${filterDesc}. Total ditemukan ${filtered.length} pelanggan${filtered.length > exportRows.length ? ` (ditampilkan ${exportRows.length} baris pertama)` : ''}.`,
    highlights,
    sections: [
      {
        heading: `Daftar Pelanggan (${exportRows.length} Baris)`,
        paragraphs: [],
        bullets: [],
        table: {
          headers,
          rows,
        },
      },
    ],
    table_count: 1,
    row_count: rows.length,
    generated_at: nowStr,
  };

  const breakdownText = Object.entries(statusCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([st, cnt]) => `**${st}**: ${cnt}`)
    .join(', ');

  return {
    reply: `Siap! File ${format === 'pdf' ? 'PDF' : format === 'both' ? 'Excel & PDF' : 'Excel'} berisi **${rows.length} data pelanggan** (${filterDesc}) sudah disiapkan.\n\nRingkasan status: ${breakdownText}.\n\nSilakan klik tombol unduh di bawah ini.`,
    documents: [docSpec],
    toolsUsed: ['ekspor_daftar_pelanggan'],
  };
}
