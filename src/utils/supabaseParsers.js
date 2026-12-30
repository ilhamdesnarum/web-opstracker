import { standardizeDate } from './customerHelpers.js';

const parseSupabaseDocument = (fields) => {
  return {
    idPelanggan: fields.id_pelanggan || "",
    namaPelanggan: fields.nama_pelanggan || "",
    nomorHp: fields.nomor_hp || "",
    alamat: fields.alamat || fields.alamat_pelanggan || fields.alamat_pemasangan || "",
    stasiun: (fields.stasiun === "Tawang" || fields.stasiun === "TAWANG") ? "Semarang Tawang" : (fields.stasiun || ""),
    tahapPembangunan: fields.tahap_pembangunan || fields.tahap || "",
    odc: fields.odc || "",
    odpAktual: fields.odp || fields.odp_aktual || fields.kode_odp || "",
    portOdp: fields.port_odp || "",
    latitude: fields.latitude || "",
    longitude: fields.longitude || "",
    ikr: fields.status_ikr || fields.ikr || "Belum",
    aktivasi: fields.status_aktivasi || fields.aktivasi || "Belum",
    tanggalRegistrasi: fields.tgl_registrasi || fields.tanggal_registrasi || "",
    catatan: fields.catatan || "",
    catatanPending: fields.catatan_pending || fields.catatanPending || ((String(fields.status_aktivasi || fields.aktivasi || '').trim().toUpperCase() === 'PENDING' || String(fields.status_ikr || fields.ikr || '').trim().toUpperCase() === 'PENDING') ? (fields.issue_kendala || "") : ""),
    reporterPending: fields.reporter_pending || fields.reporterPending || "",
    tanggalPending: fields.tanggal_pending || fields.tanggalPending || "",
    catatanWaiting: fields.catatan_waiting || fields.catatanWaiting || (String(fields.status_aktivasi || fields.aktivasi || '').trim().toUpperCase() === 'WAITING' ? (fields.catatan || "") : ""),
    catatanSuspend: fields.catatan_suspend || fields.catatanSuspend || fields.catatan_remind || fields.catatanRemind || (String(fields.status_aktivasi || fields.aktivasi || '').trim().toUpperCase() === 'SUSPEND' && fields.issue_kendala && /remind|bayar|tagih|tunggak/i.test(fields.issue_kendala) ? fields.issue_kendala : ""),
    reporterSuspend: fields.reporter_suspend || fields.reporterSuspend || "",
    tanggalSuspend: fields.tanggal_suspend || fields.tanggalSuspend || "",
    issueKendala: fields.issue_kendala || "",
    tglAktivasi: fields.tgl_aktivasi || fields.tanggal_aktivasi || fields.timestamp_aktivasi || "",
    tglIkr: fields.tgl_ikr || fields.tanggal_ikr || "",
    timestampAktivasi: fields.timestamp_aktivasi || fields.tgl_aktivasi || fields.tanggal_aktivasi || "",
    tanggalKendala: fields.tanggal_kendala || "",
    petugasAktivasi: fields.petugas_aktivasi || "",
    petugasIkr: fields.petugas_ikr || "",
    petugasEmail: fields.petugas_email || "",
    petugasNik: fields.petugas_nik || "",
    reporterKendala: fields.reporter_kendala || "",
    kabelPrecon: fields.pemakaian_precon || fields.kabel_precon || fields.precon || "",
    snOnt: fields.sn_ont || fields.sn || "",
    fotoRumahPelanggan: fields.foto_rumah_pelanggan || "",
    fotoOntTerpasang: fields.foto_ont_terpasang || "",
    tanggalBerakhir: fields.tanggal_berakhir || "",
    telatBayarHari: fields.telat_bayar_hari !== undefined && fields.telat_bayar_hari !== null ? Number(fields.telat_bayar_hari) : null,
    namaPaket: fields.nama_paket || "",
    hargaPaket: fields.harga_paket !== undefined && fields.harga_paket !== null ? Number(fields.harga_paket) : null,
    kecepatanPaket: fields.kecepatan_paket || "",
    masaBerlaku: fields.masa_berlaku !== undefined && fields.masa_berlaku !== null ? Number(fields.masa_berlaku) : null,
    tglBayar: fields.tgl_bayar || "",
    tglTerbit: fields.tgl_terbit || "",
    tglJatuhTempo: fields.tgl_jatuh_tempo || "",
    pembayaranKe: fields.pembayaran_ke !== undefined && fields.pembayaran_ke !== null ? Number(fields.pembayaran_ke) : null,
    statusPembayaran: fields.status_pembayaran || "",
    noInvoice: fields.no_invoice || "",
    totalTagihan: fields.total_tagihan !== undefined && fields.total_tagihan !== null ? Number(fields.total_tagihan) : null,
    leadSales: fields.lead_sales || "",
    brandOnt: fields.brand_ont || "",
    pppoeUsername: fields.pppoe_username || "",
    namaSales: (fields.nama_sales && fields.nama_sales.trim()) ? fields.nama_sales.trim() : (fields.sales && fields.sales.trim() ? fields.sales.trim() : ""),
    ikrPartner: (fields.ikr_partner && String(fields.ikr_partner).trim()) ? String(fields.ikr_partner).trim() : (fields.nama_ikr_partner && String(fields.nama_ikr_partner).trim() ? String(fields.nama_ikr_partner).trim() : (fields.ikrPartner || "")),
    updatedAt: fields.updated_at || fields.updatedAt || "",
    createdAt: fields.created_at || fields.createdAt || "",
    tanggalDismantle: fields.tanggal_dismantle || fields.tgl_dismantle || "",
    woDismantle: fields.wo_dismantle || fields.woDismantle || (String(fields.reason_dismantle || '').includes('[WO DISMANTLE]') ? fields.reason_dismantle : ""),
    reasonDismantle: (fields.reason_dismantle || "").replace(/\[WO DISMANTLE\][^\n]*/g, "").trim(),
    fotoDismantle: fields.foto_dismantle || "",
    statusPartner: fields.status_partner || fields.statusPartner || "",
    historyPenggantianOnt: Array.isArray(fields.history_penggantian_ont)
      ? fields.history_penggantian_ont
      : (typeof fields.history_penggantian_ont === 'string' && fields.history_penggantian_ont.trim().startsWith('[')
          ? (() => { try { return JSON.parse(fields.history_penggantian_ont); } catch { return []; } })()
          : (Array.isArray(fields.historyPenggantianOnt) ? fields.historyPenggantianOnt : [])),
    history_penggantian_ont: fields.history_penggantian_ont || []
  };
};

// Helper untuk parse dokumen ODP dari Supabase ke camelCase React
const parseSupabaseOdpDocument = (fields) => {
  const kOdp = fields.kode_odp || fields['Kode ODP'] || fields.kodeOdp || "";
  const kOdc = fields.kode_odc || fields['Kode ODC'] || fields.kodeOdc || "";
  return {
    id: fields.id || null,
    label: fields.label || fields.Label || "",
    latitude: fields.latitude || fields.Latitude || "",
    longitude: fields.longitude || fields.Longitude || "",
    portTerpakai: fields.port_terpakai || fields['Port Terpakai'] || 0,
    tahapPembangunan: fields.tahap_pembangunan || fields['Tahap Pembangunan'] || "",
    kapasitas: fields.kapasitas || fields.Kapasitas || 8,
    kodeOdp: kOdp,
    kode_odp: kOdp,
    kodeOdc: kOdc,
    kode_odc: kOdc,
    stasiun: fields.stasiun || fields.Stasiun || ""
  };
};

// Helper untuk parse dokumen Log Visit dari Supabase ke camelCase React
const parseSupabaseVisitDocument = (fields) => {
  const rawNoWo = fields.no_wo || fields.noWo || "";
  const rawTipeVisit = fields.tipe_visit || fields.tipeVisit || (rawNoWo ? "WO_VISIT" : "PROAKTIF");
  return {
    id: fields.id,
    timestamp: fields.timestamp || "",
    idPelanggan: fields.id_pelanggan || "",
    namaPelanggan: fields.nama_pelanggan || "",
    stasiun: (String(fields.stasiun || '').trim().toLowerCase() === "tawang" || String(fields.stasiun || '').trim().toLowerCase() === "semarang tawang") ? "Semarang Tawang" : (fields.stasiun || ""),
    keluhan: fields.keluhan || "",
    catatan: fields.catatan || "",
    status: fields.status_visit || fields.status || "OPEN",
    odpAktual: fields.odp || fields.odp_aktual || "",
    portOdp: fields.port || fields.port_odp || "",
    snOnt: fields.sn_ont || "",
    nomorHp: fields.nomor_hp || fields.kontak || "",
    latitude: fields.latitude || "",
    longitude: fields.longitude || "",
    penyebab: fields.penyebab || "",
    perbaikan: fields.perbaikan || "",
    tindakan: fields.perbaikan || fields.tindakan || "",
    material: fields.used_materials || fields.material || "",
    usedMaterials: fields.used_materials || fields.material || "",
    petugas: fields.petugas || "",
    assignedBy: fields.assigned_by || fields.assignedBy || "",
    evidence: fields.evidence || "",
    fotoEvidence: fields.foto_evidence || fields.fotoEvidence || fields.evidence_laporan || "",
    waktuClose: fields.waktu_close || "",
    noWo: rawNoWo,
    no_wo: rawNoWo,
    tipeVisit: rawTipeVisit,
    tipe_visit: rawTipeVisit
  };
};

// Helper untuk parse dokumen PO Release dari Supabase ke camelCase React
const parseSupabasePoRelease = (fields) => {
  const hpReg = Number(fields.hp_reguler || 0);
  const hpPerc = Number(fields.hp_percepatan || 0);
  const totHp = Number(fields.hp_terbangun || (hpReg + hpPerc) || 0);
  const totAkt = Number(fields.total_aktivasi_hc || 0);
  const perf = totHp > 0 ? parseFloat(((totAkt / totHp) * 100).toFixed(2)) : (Number(fields.performa_hc) || 0);

  return {
    id: fields.id,
    stasiun: fields.stasiun || '',
    noPoRelease: fields.no_po_release || '',
    jenisPo: fields.jenis_po || 'Direct',
    tahapPembangunan: fields.tahap_pembangunan || '',
    segmen: fields.segmen || (
      String(fields.tahap_pembangunan || '').toLowerCase().includes('innercity') || String(fields.tahap_pembangunan || '').toLowerCase().includes('inner city')
        ? 'Innercity'
        : (String(fields.tahap_pembangunan || '').toLowerCase().includes('percepatan') ? 'Percepatan' : 'Reguler')
    ),
    hpReguler: hpReg,
    hpPercepatan: hpPerc,
    hpTerbangun: totHp,
    hpRfs: Number(fields.hp_rfs || 0),
    totalAktivasiHc: totAkt,
    hcAktif: Number(fields.hc_aktif || 0),
    suspend: Number(fields.suspend || 0),
    readyToDismantle: Number(fields.ready_to_dismantle || 0),
    dismantled: Number(fields.dismantled || 0),
    performaHc: perf,
    catatan: fields.catatan || ''
  };
};

// Helper untuk parse dokumen Petugas dari Supabase ke camelCase React
const parseSupabasePetugasDocument = (fields) => {
  return {
    id: fields.id,
    chatId: fields.chat_id || '',
    username: fields.username || fields.nick_name || '',
    nama: fields.nama || fields.full_name || '',
    stasiun: fields.stasiun || fields.area_kerja || '',
    jabatan: fields.jabatan || fields.role || 'Teknisi',
    status: fields.status || 'Aktif',
    akunIkr: fields.akun_ikr || '',
    fullName: fields.full_name || fields.nama || '',
    nickName: fields.nick_name || '',
    sektor: fields.sektor || '',
    kontakHp: fields.kontak_hp || '',
    email: fields.email || ''
  };
};

// Helper untuk membersihkan duplikasi data visit
const deduplicateVisitData = (items) => {
  if (!items || !Array.isArray(items)) return [];
  const map = new Map();
  items.forEach(item => {
    if (!item) return;
    const itemIsDone = ['DONE', 'SELESAI', 'CLOSED', 'CLOSE'].includes(String(item.status || item.status_visit || '').toUpperCase());
    const key = (item.id ? `id_${item.id}` : '') || `${item.idPelanggan || item.id_pelanggan}_${item.timestamp || ''}`;

    if (!map.has(key)) {
      map.set(key, item);
    } else {
      const existing = map.get(key);
      const existingIsDone = ['DONE', 'SELESAI', 'CLOSED', 'CLOSE'].includes(String(existing.status || existing.status_visit || '').toUpperCase());
      if (itemIsDone && !existingIsDone) {
        map.set(key, { ...existing, ...item });
      } else {
        map.set(key, { ...item, ...existing });
      }
    }
  });

  // Secondary consolidation: eliminasi duplikasi double-submit (timestamp sangat dekat / OPEN di hari yang sama)
  const parseVisitTimeMs = (ts) => {
    if (!ts) return null;
    const parts = String(ts).match(/(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/);
    if (parts) {
      return new Date(parts[3], parts[2] - 1, parts[1], parts[4], parts[5], parts[6] || 0).getTime();
    }
    const d = new Date(ts);
    return !isNaN(d.getTime()) ? d.getTime() : null;
  };

  const secondList = [];
  for (const item of map.values()) {
    const custId = String(item.idPelanggan || item.id_pelanggan || '').trim().toUpperCase();
    const itemNoWo = String(item.noWo || item.no_wo || '').trim().toUpperCase();
    const itemEv = String(item.evidence || '').trim();
    const itemTime = parseVisitTimeMs(item.timestamp);
    const itemDate = typeof standardizeDate === 'function' ? standardizeDate(item.timestamp) : String(item.timestamp || '').slice(0, 10);
    const itemIsDone = ['DONE', 'SELESAI', 'CLOSED', 'CLOSE'].includes(String(item.status || item.status_visit || '').toUpperCase());

    let matchedIdx = -1;
    matchedIdx = secondList.findIndex(existing => {
      const existCust = String(existing.idPelanggan || existing.id_pelanggan || '').trim().toUpperCase();
      const existNoWo = String(existing.noWo || existing.no_wo || '').trim().toUpperCase();
      const existEv = String(existing.evidence || '').trim();
      const existTime = parseVisitTimeMs(existing.timestamp);
      const existDate = typeof standardizeDate === 'function' ? standardizeDate(existing.timestamp) : String(existing.timestamp || '').slice(0, 10);
      const existIsDone = ['DONE', 'SELESAI', 'CLOSED', 'CLOSE'].includes(String(existing.status || existing.status_visit || '').toUpperCase());

      // PROTEKTOR 1: Nomor WO yang sama (100% tiket dari WO partner yang sama)
      if (itemNoWo && existNoWo && itemNoWo === existNoWo) {
        return true;
      }

      // Jika ID pelanggan tidak cocok, jangan gabung
      if (!custId || custId !== existCust) return false;

      // PROTEKTOR 2: Evidence foto Drive yang persis sama (100% submit ulang laporan lapangan)
      if (itemEv && existEv && itemEv === existEv) {
        return true;
      }

      // PROTEKTOR 3: Timestamp selisih sangat kecil (< 15 menit / 900.000 ms), duplikasi submit form
      if (itemTime && existTime && Math.abs(itemTime - existTime) < 900000) {
        return true;
      }

      // PROTEKTOR 4: Pada hari yang sama keduanya berstatus OPEN, gabungkan menjadi 1 tiket aktif
      if (itemDate && existDate && itemDate === existDate && !itemIsDone && !existIsDone) {
        return true;
      }

      // PROTEKTOR 5: Pada hari yang sama untuk pelanggan yang sama, teknisi dan tindakan perbaikannya identik
      if (itemDate && existDate && itemDate === existDate) {
        const itemP = String(item.petugas || '').trim().toLowerCase();
        const existP = String(existing.petugas || '').trim().toLowerCase();
        const itemT = String(item.tindakan || item.perbaikan || '').trim().toLowerCase();
        const existT = String(existing.tindakan || existing.perbaikan || '').trim().toLowerCase();
        if (itemP && existP && itemP === existP && itemT && existT && itemT === existT) {
          return true;
        }
      }

      return false;
    });

    if (matchedIdx === -1) {
      secondList.push(item);
    } else {
      const existing = secondList[matchedIdx];
      const existingIsDone = ['DONE', 'SELESAI', 'CLOSED', 'CLOSE'].includes(String(existing.status || existing.status_visit || '').toUpperCase());
      const existTime = parseVisitTimeMs(existing.timestamp);

      // Merge data dan ambil field yang lebih lengkap (misal nomorHp yang tidak kosong)
      const existingHp = existing.nomorHp || existing.nomor_hp || '';
      const itemHp = item.nomorHp || item.nomor_hp || '';
      const chosenHp = existingHp.length >= itemHp.length ? existingHp : itemHp;

      // Utamakan yang lebih baru untuk status dan perbaikan
      const isItemNewer = Boolean(itemTime && existTime && itemTime >= existTime);
      const primary = isItemNewer ? item : existing;
      const secondary = isItemNewer ? existing : item;

      secondList[matchedIdx] = {
        ...secondary,
        ...primary,
        id: primary.id || secondary.id,
        nomorHp: chosenHp,
        nomor_hp: chosenHp,
        noWo: primary.noWo || primary.no_wo || secondary.noWo || secondary.no_wo || '',
        no_wo: primary.noWo || primary.no_wo || secondary.noWo || secondary.no_wo || '',
        tipeVisit: primary.tipeVisit || primary.tipe_visit || secondary.tipeVisit || secondary.tipe_visit || 'PROAKTIF',
        tipe_visit: primary.tipeVisit || primary.tipe_visit || secondary.tipeVisit || secondary.tipe_visit || 'PROAKTIF',
        catatan: (primary.catatan && primary.catatan !== '-') ? primary.catatan : (secondary.catatan || ''),
        status: (existingIsDone || itemIsDone) ? 'DONE' : 'OPEN',
        status_visit: (existingIsDone || itemIsDone) ? 'DONE' : 'OPEN',
        tindakan: primary.tindakan || primary.perbaikan || secondary.tindakan || secondary.perbaikan || '',
        perbaikan: primary.perbaikan || primary.tindakan || secondary.perbaikan || secondary.tindakan || '',
        material: primary.material || secondary.material || primary.usedMaterials || secondary.usedMaterials || '',
        usedMaterials: primary.material || secondary.material || primary.usedMaterials || secondary.usedMaterials || '',
        penyebab: primary.penyebab || secondary.penyebab || '',
        petugas: primary.petugas || secondary.petugas || '',
        evidence: primary.evidence || secondary.evidence || '',
        waktuClose: primary.waktuClose || secondary.waktuClose || ''
      };
    }
  }

  return secondList;
};

// Helper untuk menghitung durasi penanganan gangguan (Time To Resolve / TTR)
const calculateTTR = (openTimeStr, closeTimeStr) => {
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


export {
  parseSupabaseDocument,
  parseSupabaseOdpDocument,
  parseSupabaseVisitDocument,
  parseSupabasePoRelease,
  parseSupabasePetugasDocument,
  deduplicateVisitData,
  calculateTTR
};
