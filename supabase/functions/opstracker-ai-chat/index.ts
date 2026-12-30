import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const DEFAULT_PROJECTHUB_URL = 'https://tngdhjggjbnaoxkfxqej.supabase.co';
const DEFAULT_PROJECTHUB_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRuZ2RoamdnamJuYW94a2Z4cWVqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQ4MTIwNDgsImV4cCI6MjEwMDM4ODA0OH0.c751j1b-kMaV9caikq8Pl1h9jUHPYW-jXKPINdcN6JM';
const DEFAULT_STARLITE_TOKEN = 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6IjA2ODA4N2Q5LTQ3MjItNDMxMi05OTAzLTg0YzJhYTViYmU0NiIsIm5hbWUiOiJBREkgUFJBU0VUWU8iLCJwaG9uZV9udW1iZXIiOiI2MjgxMjM0NTY5NSIsImVtYWlsIjoic3VwcG9ydEByYW5ldC5pZCIsInBhcnRuZXJfbWFzdGVyX2lkIjpbImZjN2E0YTFkLWY2ZDMtNGQxNi05MDBkLTFhYTk3MTU0OGFkMSJdLCJwYXJ0bmVyX25hbWUiOlsiREVTTkFSVU0gSkFZQSBBS0FTSEEiXSwibGFzdF9wYXNzd29yZF91cGRhdGUiOm51bGwsImlhdCI6MTc5MjA0MjM4MCwiZXhwIjoxODIzNTc4MzgwfQ.gwPy7CC5ct1I_vCp1-74DUrNgrAI8B9FsUR3EkPh_-c';

const STARLITE_BASE = 'https://api-mitra.starliteindonesia.com/mitra';
const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3-flash-preview'];
const GEMINI_MODELS_SMART = ['gemini-3-flash-preview', 'gemini-3.5-flash-lite'];
const NVIDIA_NIM_MODELS = [
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'qwen/qwen4-35b-a3b',
  'nvidia/nemotron-3.5-super-vl-120b-a12b',
];
const OPENROUTER_MODELS_FREE = [
  'nvidia/nemotron-3.5-lightning:free',
  'z-ai/glm-5.3:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'openrouter/free',
];

function selectModelRoute(message: string, idMatches: string[]): { models: string[]; temperature: number; mustVerifyDb: boolean } {
  const msg = String(message || '').toLowerCase();
  const hasAnalyticsOrChallenge =
    /\b(rekor|tertinggi|terbanyak|terendah|puncak|peak|ranking|peringkat|top|rata-rata|tren|lama|durasi|lead time|rasio|persen|persentase|selisih|anomali|audit|kebocoran|kesehatan|churn|retensi|ekspansi|tambah odp|hotspot|cross-check|crosscheck|sinkron|bandingkan starlite|cek starlite|gak mungkin|ga mungkin|tidak mungkin|salah|keliru|yakin|cek ulang|koreksi|hitung ulang|sepanjang masa|pernah aktif|per bulan|per minggu|per hari|sql|query|analisa|analisis|evaluasi|bandingkan|banding|grafik|chart|diagram|visualisasi)\b/i.test(msg);
  const hasStrategyOrCreative =
    hasAnalyticsOrChallenge ||
    /\b(pantun|puisi|lucu|canda|cerita|tebak|resep|strategi|ide|proyeksi|saran|solusi|draft|format wa|pesan wa|grup wa|chat wa|buatkan|bikin|rumus|jelaskan|bedah|menurutmu|kenapa|mengapa|presiden|sejarah|pdf|excel|xlsx|ekspor|export|unduh|download|dokumen|laporan|file)\b/i.test(msg);
  const hasOpsDataIntent =
    idMatches.length > 0 ||
    hasAnalyticsOrChallenge ||
    /\b(opstracker|starlite|projecthub|pelanggan|stasiun|alastua|brumbung|demak|kalibodri|kaliwungu|kradenan|krengseng|randublatung|tawang|sulur|wadu|weleri|odp|odc|olt|ont|tiket|visit|gamas|osp|wo|aktivasi|registrasi|kendala|suspend|dismantle|waiting|pending|ikr|sales|petugas|teknisi|rekap|po release|hp aktual|take-up|takeup|rfs|performansi|homepass|homeconnect|potensi|innercity|percepatan|reguler|high demand|low take-up|sektor|timur|tengah|barat|spv|team leader|tl|monitoring tim|plotting|cluster|provisioning|assurance|rata-rata|harian|bulanan|pre-register|preregister|leads|prospek|lokasi|gps|pantau tim|koordinat|coverage|terdekat|jarak|paket|masa aktif|jatuh tempo|bast|audit|log aktivitas|siapa yang ubah|user|briefing|layar|halaman ini|tampil|tampilan|modal|popup|pop-up|tabel ini)\b/i.test(msg) ||
    /-?\d{1,2}\.\d{3,}\s*,\s*-?\d{2,3}\.\d{3,}/.test(msg);

  // Pertanyaan analitik/rekor/tren/audit/ekspansi/cross-check/sanggahan yang tidak ada di snapshot ringkas wajib query database
  const mustVerifyDb =
    hasOpsDataIntent &&
    /\b(rekor|tertinggi|terbanyak|terendah|puncak|peak|tren|rata-rata|lead time|durasi|churn|retensi|anomali|audit|kebocoran|ekspansi|tambah odp|hotspot|cross-check|crosscheck|per bulan|per minggu|sepanjang masa|gak mungkin|ga mungkin|tidak mungkin|cek ulang|hitung ulang|grafik|chart)\b/i.test(msg);

  // Analisa / rekor / sanggahan / cek ulang -> model pintar + suhu sangat ketat (anti-halusinasi)
  if (hasAnalyticsOrChallenge && hasOpsDataIntent) {
    return { models: GEMINI_MODELS_SMART, temperature: 0.1, mustVerifyDb };
  }
  // Cek cepat ID / status / tiket / angka OpsTracker -> model lite biar respon instan
  if (!hasStrategyOrCreative && hasOpsDataIntent) {
    return { models: GEMINI_MODELS, temperature: 0.15, mustVerifyDb: false };
  }
  // Strategi / draft / ekspor OpsTracker -> model pintar + suhu terjaga
  if (hasOpsDataIntent) {
    return { models: GEMINI_MODELS_SMART, temperature: 0.2, mustVerifyDb };
  }
  // Obrolan bebas / kreatif (pantun, pertanyaan umum, dll.) -> model pintar + suhu lebih luwes
  return { models: GEMINI_MODELS_SMART, temperature: 0.6, mustVerifyDb: false };
}

function formatIsoToWibFull(isoStr?: string | null): string {
  if (!isoStr) return '';
  const str = String(isoStr).trim();
  if (!str) return '';
  const d = new Date(str);
  if (isNaN(d.getTime())) return str.slice(0, 19).replace('T', ' ');
  const wib = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const day = String(wib.getUTCDate()).padStart(2, '0');
  const h = String(wib.getUTCHours()).padStart(2, '0');
  const min = String(wib.getUTCMinutes()).padStart(2, '0');
  const s = String(wib.getUTCSeconds()).padStart(2, '0');
  return `${y}-${m}-${day} ${h}:${min}:${s}`;
}

// Cache snapshot operasional singkat (60 detik) agar chat beruntun instan & hemat query
let snapshotCache: { timestamp: number; dateWib: string; text: string } = {
  timestamp: 0,
  dateWib: '',
  text: '',
};

function getTodayWibDate(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  } catch {
    const d = new Date(Date.now() + 7 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10);
  }
}

function getWibNowString(): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      dateStyle: 'full',
      timeStyle: 'short',
    }).format(new Date()) + ' WIB';
  } catch {
    return getTodayWibDate() + ' WIB';
  }
}

function normalizeDateYmd(raw?: string | null): string {
  if (!raw) return '';
  const str = String(raw).trim();
  if (!str) return '';
  // Format ISO dengan zona waktu (Z atau +00:00) -> konversi ke WIB
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(str)) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);
    }
  }
  const mYmd = str.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
  if (mYmd) return `${mYmd[1]}-${mYmd[2].padStart(2, '0')}-${mYmd[3].padStart(2, '0')}`;
  const mDmy = str.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})/);
  if (mDmy) return `${mDmy[3]}-${mDmy[2].padStart(2, '0')}-${mDmy[1].padStart(2, '0')}`;
  const mDmy2 = str.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{2})(?:\D|$)/);
  if (mDmy2) return `20${mDmy2[3]}-${mDmy2[2].padStart(2, '0')}-${mDmy2[1].padStart(2, '0')}`;
  return '';
}

// Samakan persis dengan getGlobalStatusStr di src/utils/customerHelpers.js & DatabaseView.jsx
function classifyGlobalStatus(c: any): string {
  const akt = String(c?.status_aktivasi || '').trim().toUpperCase();
  const ikr = String(c?.status_ikr || '').trim().toUpperCase();
  if (akt === 'AKTIF' || akt === 'SUDAH') return 'AKTIF';
  if (akt === 'SUSPEND') return 'SUSPEND';
  if (akt === 'READY TO DISMANTLE' || akt === 'DISMANTLING' || akt.includes('READY')) return 'READY TO DISMANTLE';
  if (akt === 'DISMANTLED' || akt === 'DISMANTLE') return 'DISMANTLED';
  if (akt === 'PENDING' || ikr === 'PENDING') return 'PENDING';
  if (akt === 'KENDALA' || ikr === 'KENDALA' || akt.includes('KENDALA') || ikr.includes('KENDALA')) return 'KENDALA';
  if (ikr === 'SUDAH') return 'SUDAH IKR';
  return 'WAITING';
}

function normalizeStation(raw?: string | null): string {
  let s = String(raw || '').trim();
  if (!s) return 'Tanpa Stasiun';
  if (s.toUpperCase().includes('ST-')) {
    s = s.split(/ST-/i)[1].trim();
  }
  if (s.toLowerCase() === 'tawang') return 'Semarang Tawang';
  return s;
}

const FALLBACK_STATION_CODE_TO_NAME: Record<string, string> = {
  ATA: 'Alastua',
  BBG: 'Brumbung',
  DM: 'Demak',
  KBD: 'Kalibodri',
  KLN: 'Kaliwungu',
  KNN: 'Kradenan',
  KNS: 'Krengseng',
  RBG: 'Randublatung',
  SL: 'Sulur',
  SMT: 'Semarang Tawang',
  WDU: 'Wadu',
  WLR: 'Weleri',
};

function getTeamTrack(tm: any): 'PROVISIONING' | 'ASSURANCE' {
  const jt = String(tm?.jenisTim || '').trim().toLowerCase();
  if (
    jt.includes('assur') ||
    jt === 'sat' ||
    jt.includes('sat ') ||
    jt.includes('manage') ||
    jt.includes('gangguan') ||
    jt.includes('dismantle')
  ) {
    return 'ASSURANCE';
  }
  return 'PROVISIONING';
}

function parseClusterStationCodes(sc: any): string[] {
  if (Array.isArray(sc?.stasiunList) && sc.stasiunList.length > 0) {
    return sc.stasiunList.map((s: any) => String(s || '').trim().toUpperCase()).filter(Boolean);
  }
  return String(sc?.stasiun || '')
    .split(/[-–—,]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

async function loadTeamConfigAndStations(opsDb: any) {
  const [configRes, stationRes] = await Promise.all([
    opsDb.from('starlite_team_config').select('clusters,updated_at').eq('id', 'current_clusters').maybeSingle(),
    opsDb.from('starlite_station_counts').select('kode_stasiun,stasiun,sektor'),
  ]);

  const codeToName: Record<string, string> = { ...FALLBACK_STATION_CODE_TO_NAME };
  const nameToCode: Record<string, string> = {};
  const stationToSektor: Record<string, string> = {};

  for (const [code, name] of Object.entries(codeToName)) {
    nameToCode[name.toLowerCase()] = code;
  }

  for (const row of stationRes.data || []) {
    const code = String(row.kode_stasiun || '').trim().toUpperCase();
    const name = normalizeStation(row.stasiun || code);
    const sek = String(row.sektor || '').trim();
    if (code) {
      codeToName[code] = name;
      nameToCode[name.toLowerCase()] = code;
      if (sek) {
        stationToSektor[code.toLowerCase()] = sek;
        stationToSektor[name.toLowerCase()] = sek;
      }
    }
  }
  if (!stationToSektor['demak']) stationToSektor['demak'] = 'Tengah';
  if (!stationToSektor['dm']) stationToSektor['dm'] = 'Tengah';

  const clusters: any[] = Array.isArray(configRes.data?.clusters) ? configRes.data.clusters : [];
  const sectorMap = new Map<string, {
    sektor: string;
    spv_site: string;
    tl_provisioning: string[];
    tl_assurance: string[];
    stasiun_codes: string[];
    stasiun_names: string[];
    clusters: any[];
    teams: any[];
  }>();

  const sectorOrder: Record<string, number> = { timur: 0, tengah: 1, barat: 2 };

  for (const sc of clusters) {
    const codes = parseClusterStationCodes(sc);
    const fallbackSek = codes.map((c) => stationToSektor[c.toLowerCase()]).find(Boolean) || 'Lainnya';
    const sektor = String(sc.sektor || fallbackSek || 'Lainnya').trim();
    const spvSite = String(sc.spvSite || '').trim();
    const tlProv = String(sc.tlProvisioning || '').trim();
    const tlAssur = String(sc.tlAssurance || '').trim();

    if (!sectorMap.has(sektor)) {
      sectorMap.set(sektor, {
        sektor,
        spv_site: '',
        tl_provisioning: [],
        tl_assurance: [],
        stasiun_codes: [],
        stasiun_names: [],
        clusters: [],
        teams: [],
      });
    }
    const g = sectorMap.get(sektor)!;
    if (spvSite && !g.spv_site) g.spv_site = spvSite;
    if (tlProv && !g.tl_provisioning.includes(tlProv)) g.tl_provisioning.push(tlProv);
    if (tlAssur && !g.tl_assurance.includes(tlAssur)) g.tl_assurance.push(tlAssur);

    const stNamesForCluster: string[] = [];
    for (const c of codes) {
      const fullName = codeToName[c] || c;
      stationToSektor[c.toLowerCase()] = sektor;
      stationToSektor[fullName.toLowerCase()] = sektor;
      if (!g.stasiun_codes.includes(c)) g.stasiun_codes.push(c);
      if (!g.stasiun_names.includes(fullName)) g.stasiun_names.push(fullName);
      stNamesForCluster.push(`${c} (${fullName})`);
    }

    const clusterTeams = (sc.teams || []).map((tm: any) => {
      const track = getTeamTrack(tm);
      const resolvedTL = String(
        tm?.teamLeader ||
        (track === 'ASSURANCE' ? sc.tlAssurance : sc.tlProvisioning) ||
        sc.teamLeader ||
        '-'
      ).trim();
      const anggota = (tm.anggota || [])
        .map((a: any) => ({
          nama: String(a?.nama || '').trim(),
          username: String(a?.username || '').trim().replace(/^@/, ''),
        }))
        .filter((a: any) => a.nama || a.username);
      const teamObj = {
        id: tm.id,
        nama_tim: String(tm.nama || '-').trim(),
        kategori: track === 'ASSURANCE' ? 'Assurance' : 'Provisioning',
        sektor,
        spv_site: g.spv_site || spvSite || '-',
        team_leader: resolvedTL,
        stasiun_kode: String(tm.stasiun || sc.stasiun || '-').trim(),
        stasiun_codes: codes,
        stasiun_names: codes.map((c) => codeToName[c] || c),
        anggota,
      };
      g.teams.push(teamObj);
      return teamObj;
    });

    g.clusters.push({
      cluster_stasiun: String(sc.stasiun || codes.join(' - ')),
      stasiun_detail: stNamesForCluster,
      tl_provisioning: tlProv || sc.teamLeader || '-',
      tl_assurance: tlAssur || sc.teamLeader || '-',
      jumlah_tim: clusterTeams.length,
    });
  }

  const sectors = Array.from(sectorMap.values()).sort((a, b) => {
    const ra = sectorOrder[a.sektor.toLowerCase()] ?? 500;
    const rb = sectorOrder[b.sektor.toLowerCase()] ?? 500;
    if (ra !== rb) return ra - rb;
    return a.sektor.localeCompare(b.sektor);
  });

  const resolveStationSektor = (rawStation?: string | null): string => {
    const clean = normalizeStation(rawStation);
    const low = clean.toLowerCase();
    if (stationToSektor[low]) return stationToSektor[low];
    const code = nameToCode[low];
    if (code && stationToSektor[code.toLowerCase()]) return stationToSektor[code.toLowerCase()];
    for (const [k, v] of Object.entries(stationToSektor)) {
      if (k.length >= 3 && (low.includes(k) || k.includes(low))) return v;
    }
    return 'Lainnya';
  };

  return {
    updatedAt: configRes.data?.updated_at || null,
    clusters,
    sectors,
    codeToName,
    nameToCode,
    stationToSektor,
    resolveStationSektor,
  };
}

function safeJsonParse(val: any, fallback: any) {
  if (val === null || val === undefined) return fallback;
  if (typeof val !== 'string') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

function splitPoTokens(raw?: string | null): string[] {
  return String(raw || '')
    .split(/[,;|]|\s+\/\s+/)
    .map((t) => t.toUpperCase().replace(/[^A-Z0-9]/g, ''))
    .filter(Boolean);
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

async function fetchAllRows(supabase: any, table: string, selectCols: string, orderCol = 'id') {
  const pageSize = 1000;
  const { count, error: countErr } = await supabase
    .from(table)
    .select(orderCol, { count: 'exact', head: true });

  if (countErr || !count || count <= 0) {
    // Fallback sekuensial jika count gagal
    const all: any[] = [];
    for (let from = 0; from < 30000; from += pageSize) {
      const { data, error } = await supabase
        .from(table)
        .select(selectCols)
        .order(orderCol, { ascending: true })
        .range(from, from + pageSize - 1);
      if (error) throw new Error(`Query ${table} gagal: ${error.message}`);
      if (!data || data.length === 0) break;
      all.push(...data);
      if (data.length < pageSize) break;
    }
    return all;
  }

  const totalPages = Math.ceil(Math.min(count, 35000) / pageSize);
  const ranges: Array<[number, number]> = [];
  for (let p = 0; p < totalPages; p++) {
    ranges.push([p * pageSize, (p + 1) * pageSize - 1]);
  }

  const all: any[] = [];
  const CONCURRENCY = 6;
  for (let i = 0; i < ranges.length; i += CONCURRENCY) {
    const batch = ranges.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map(async ([from, to]) => {
        const { data, error } = await supabase
          .from(table)
          .select(selectCols)
          .order(orderCol, { ascending: true })
          .range(from, to);
        if (error) throw new Error(`Query ${table} gagal: ${error.message}`);
        return data || [];
      })
    );
    for (const rows of results) all.push(...rows);
  }
  return all;
}

function isPoInnercity(po: any): boolean {
  if (!po) return false;
  const seg = String(po.segmen || '').toLowerCase();
  const tahap = String(po.tahap_pembangunan || '').toLowerCase();
  const jenis = String(po.jenis_po || '').toLowerCase();
  return seg === 'innercity' || seg.includes('innercity') || tahap.includes('innercity') || tahap.includes('inner city') || jenis.includes('innercity');
}

function isPoPercepatan(po: any): boolean {
  if (!po || isPoInnercity(po)) return false;
  const seg = String(po.segmen || '').toLowerCase();
  const tahap = String(po.tahap_pembangunan || '').toLowerCase();
  const jenis = String(po.jenis_po || '').toLowerCase();
  if (seg === 'percepatan' || tahap.includes('percepatan') || jenis === 'percepatan') return true;
  if ((Number(po.hp_percepatan) || 0) > 0 && (Number(po.hp_reguler) || 0) === 0) return true;
  return false;
}

function buildOdpLookupMap(odpRows: any[]): Map<string, any> {
  const map = new Map<string, any>();
  for (const o of odpRows || []) {
    if (!o) continue;
    const l = String(o.label || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    if (l && !map.has(l)) map.set(l, o);
    const c = String(o.kode_odp || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    if (c && !map.has(c)) map.set(c, o);
  }
  return map;
}

function isInnercityCustomer(p: any, odpMap: Map<string, any>): boolean {
  if (!p) return false;
  const tahapPel = String(p.tahap_pembangunan || '').toLowerCase().trim();
  if (tahapPel.includes('innercity') || tahapPel.includes('inner city') || tahapPel.includes('inner-city')) return true;
  const rawOdp = String(p.odp || '').toUpperCase().trim();
  if (rawOdp.includes('INNERCITY') || rawOdp.includes('INNER_CITY') || rawOdp.includes('INNER-CITY')) return true;
  const cleanRaw = rawOdp.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  if (cleanRaw && odpMap.has(cleanRaw)) {
    const t = String(odpMap.get(cleanRaw)?.tahap_pembangunan || '').toLowerCase();
    if (t.includes('innercity') || t.includes('inner city') || t.includes('inner-city')) return true;
  }
  return false;
}

function isPercepatanCustomer(p: any, odpMap: Map<string, any>): boolean {
  if (!p || isInnercityCustomer(p, odpMap)) return false;
  const tahapPel = String(p.tahap_pembangunan || '').toLowerCase().trim();
  if (tahapPel.includes('innercity') || tahapPel.includes('inner city')) return false;
  if (tahapPel.includes('percepatan')) return true;
  if (
    tahapPel.includes('reguler') || tahapPel.includes('tahap') || tahapPel.includes('512') ||
    tahapPel.includes('kopin') || tahapPel.includes('cynet') || tahapPel.includes('duit') ||
    tahapPel.includes('handover') || tahapPel.includes('kjn') || tahapPel.includes('kopnatel')
  ) return false;
  const rawOdp = String(p.odp || '').toUpperCase().trim();
  if (rawOdp.includes('PERCEPATAN')) return true;
  if (rawOdp.includes('REGULER') || rawOdp.includes('KJN')) return false;
  const cleanRaw = rawOdp.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  if (cleanRaw && odpMap.has(cleanRaw)) {
    const t = String(odpMap.get(cleanRaw)?.tahap_pembangunan || '').toLowerCase();
    if (t.includes('percepatan')) return true;
    if (t.includes('reguler') || t.includes('tahap') || t.includes('512') || t.includes('kjn') || t.includes('kopnatel')) return false;
  }
  return false;
}

// Identik 100% dengan rumus DashboardView.jsx + ExecutiveRolloutTracker.jsx (menu Performansi)
function computePerformansiStats(pelangganRows: any[], poRows: any[], odpRows: any[], teamCfg: any) {
  const odpMap = buildOdpLookupMap(odpRows);
  const stationMap = new Map<string, {
    stasiun: string;
    sektor: string;
    po_count: number;
    hp_reguler: number;
    hp_percepatan: number;
    hp_innercity: number;
    total_hp: number;
    hp_rfs: number;
    hc_reguler: number;
    hc_percepatan: number;
    hc_innercity: number;
    total_hc: number;
    hc_aktif_reguler: number;
    hc_aktif_percepatan: number;
    hc_aktif_innercity: number;
    hc_aktif: number;
    suspend: number;
    ready_to_dismantle: number;
    dismantled: number;
  }>();

  const ensureSt = (rawSt: string) => {
    const st = normalizeStation(rawSt);
    if (!stationMap.has(st)) {
      stationMap.set(st, {
        stasiun: st,
        sektor: teamCfg.resolveStationSektor(st),
        po_count: 0,
        hp_reguler: 0,
        hp_percepatan: 0,
        hp_innercity: 0,
        total_hp: 0,
        hp_rfs: 0,
        hc_reguler: 0,
        hc_percepatan: 0,
        hc_innercity: 0,
        total_hc: 0,
        hc_aktif_reguler: 0,
        hc_aktif_percepatan: 0,
        hc_aktif_innercity: 0,
        hc_aktif: 0,
        suspend: 0,
        ready_to_dismantle: 0,
        dismantled: 0,
      });
    }
    return stationMap.get(st)!;
  };

  for (const po of poRows || []) {
    const s = ensureSt(po.stasiun);
    s.po_count++;
    if (isPoInnercity(po)) {
      s.hp_innercity += Number(po.hp_reguler) || 0;
    } else if (isPoPercepatan(po)) {
      s.hp_percepatan += Number(po.hp_percepatan) || 0;
    } else {
      s.hp_reguler += Number(po.hp_reguler) || 0;
    }
    s.hp_rfs += Number(po.hp_rfs) || 0;
  }

  for (const p of pelangganRows || []) {
    const st = normalizeStation(p.stasiun);
    if (!stationMap.has(st)) continue;
    const s = stationMap.get(st)!;
    const akt = String(p.status_aktivasi || '').trim().toUpperCase();
    const ikr = String(p.status_ikr || '').trim().toUpperCase();
    const aktLower = akt.toLowerCase();

    const isAktif = aktLower.includes('sudah') || aktLower === 'aktif';
    const isSuspend = akt === 'SUSPEND';
    const isReady = akt === 'READY TO DISMANTLE' || akt === 'DISMANTLING' || akt.includes('READY');
    const isDis = akt === 'DISMANTLED' || akt === 'DISMANTLE';
    const isAktivasi = isAktif || isSuspend || isReady || isDis || ikr === 'SUDAH';

    if (isSuspend) s.suspend++;
    if (isReady) s.ready_to_dismantle++;
    if (isDis) s.dismantled++;

    if (isAktivasi) {
      const isInner = isInnercityCustomer(p, odpMap);
      const isPerc = !isInner && isPercepatanCustomer(p, odpMap);
      s.total_hc++;
      if (isAktif) s.hc_aktif++;
      if (isInner) {
        s.hc_innercity++;
        if (isAktif) s.hc_aktif_innercity++;
      } else if (isPerc) {
        s.hc_percepatan++;
        if (isAktif) s.hc_aktif_percepatan++;
      } else {
        s.hc_reguler++;
        if (isAktif) s.hc_aktif_reguler++;
      }
    }
  }

  const stations = Array.from(stationMap.values())
    .sort((a, b) => a.stasiun.localeCompare(b.stasiun))
    .map((s) => {
      const totalHp = s.hp_reguler + s.hp_percepatan + s.hp_innercity;
      const baseHp = s.hp_rfs > 0 ? s.hp_rfs : totalHp;
      const potensiHc = Math.max(0, baseHp - s.total_hc);
      const takeUpPct = baseHp > 0 ? Number(((s.total_hc / baseHp) * 100).toFixed(2)) : 0;
      const activeRatePct = baseHp > 0 ? Number(((s.hc_aktif / baseHp) * 100).toFixed(2)) : 0;
      const potensiPct = baseHp > 0 ? Number(((potensiHc / baseHp) * 100).toFixed(2)) : 0;
      const takeUpRegPct = s.hp_reguler > 0 ? Number(((s.hc_reguler / s.hp_reguler) * 100).toFixed(2)) : 0;
      const takeUpPercPct = s.hp_percepatan > 0 ? Number(((s.hc_percepatan / s.hp_percepatan) * 100).toFixed(2)) : 0;
      const takeUpInnerPct = s.hp_innercity > 0 ? Number(((s.hc_innercity / s.hp_innercity) * 100).toFixed(2)) : 0;
      const health = takeUpPct >= 35 ? 'High Demand' : takeUpPct >= 20 ? 'Moderate' : 'Low Take-Up';

      return {
        ...s,
        total_hp: totalHp,
        base_hp: baseHp,
        potensi_hc: potensiHc,
        potensi_hc_persen: potensiPct,
        take_up_rate_persen: takeUpPct,
        active_rate_persen: activeRatePct,
        take_up_reguler_persen: takeUpRegPct,
        take_up_percepatan_persen: takeUpPercPct,
        take_up_innercity_persen: takeUpInnerPct,
        status_kesehatan: health,
      };
    });

  const totals = stations.reduce(
    (acc, s) => {
      acc.po_count += s.po_count;
      acc.hp_reguler += s.hp_reguler;
      acc.hp_percepatan += s.hp_percepatan;
      acc.hp_innercity += s.hp_innercity;
      acc.total_hp += s.total_hp;
      acc.hp_rfs += s.hp_rfs;
      acc.hc_reguler += s.hc_reguler;
      acc.hc_percepatan += s.hc_percepatan;
      acc.hc_innercity += s.hc_innercity;
      acc.total_hc += s.total_hc;
      acc.hc_aktif += s.hc_aktif;
      acc.suspend += s.suspend;
      acc.ready_to_dismantle += s.ready_to_dismantle;
      acc.dismantled += s.dismantled;
      return acc;
    },
    {
      po_count: 0,
      hp_reguler: 0,
      hp_percepatan: 0,
      hp_innercity: 0,
      total_hp: 0,
      hp_rfs: 0,
      hc_reguler: 0,
      hc_percepatan: 0,
      hc_innercity: 0,
      total_hc: 0,
      hc_aktif: 0,
      suspend: 0,
      ready_to_dismantle: 0,
      dismantled: 0,
    }
  );

  const baseGlobal = totals.hp_rfs > 0 ? totals.hp_rfs : totals.total_hp;
  const potensiGlobal = Math.max(0, baseGlobal - totals.total_hc);
  const globalSummary = {
    ...totals,
    take_up_rate_persen: baseGlobal > 0 ? Number(((totals.total_hc / baseGlobal) * 100).toFixed(2)) : 0,
    active_rate_persen: baseGlobal > 0 ? Number(((totals.hc_aktif / baseGlobal) * 100).toFixed(2)) : 0,
    potensi_hc: potensiGlobal,
    potensi_hc_persen: baseGlobal > 0 ? Number(((potensiGlobal / baseGlobal) * 100).toFixed(2)) : 0,
    take_up_reguler_persen: totals.hp_reguler > 0 ? Number(((totals.hc_reguler / totals.hp_reguler) * 100).toFixed(2)) : 0,
    take_up_percepatan_persen: totals.hp_percepatan > 0 ? Number(((totals.hc_percepatan / totals.hp_percepatan) * 100).toFixed(2)) : 0,
    take_up_innercity_persen: totals.hp_innercity > 0 ? Number(((totals.hc_innercity / totals.hp_innercity) * 100).toFixed(2)) : 0,
  };

  const sectorOrder: Record<string, number> = { timur: 0, tengah: 1, barat: 2 };
  const sectorMap = new Map<string, any>();
  for (const s of stations) {
    if (!sectorMap.has(s.sektor)) {
      sectorMap.set(s.sektor, {
        sektor: s.sektor,
        stasiun: [] as string[],
        total_hp: 0,
        hp_rfs: 0,
        total_hc: 0,
        hc_aktif: 0,
      });
    }
    const g = sectorMap.get(s.sektor);
    g.stasiun.push(s.stasiun);
    g.total_hp += s.total_hp;
    g.hp_rfs += s.hp_rfs;
    g.total_hc += s.total_hc;
    g.hc_aktif += s.hc_aktif;
  }

  const perSektor = Array.from(sectorMap.values())
    .sort((a, b) => (sectorOrder[a.sektor.toLowerCase()] ?? 99) - (sectorOrder[b.sektor.toLowerCase()] ?? 99))
    .map((g) => {
      const baseSec = g.hp_rfs > 0 ? g.hp_rfs : g.total_hp;
      const potSec = Math.max(0, baseSec - g.total_hc);
      return {
        ...g,
        take_up_rate_persen: baseSec > 0 ? Number(((g.total_hc / baseSec) * 100).toFixed(2)) : 0,
        active_rate_persen: baseSec > 0 ? Number(((g.hc_aktif / baseSec) * 100).toFixed(2)) : 0,
        potensi_hc: potSec,
        potensi_hc_persen: baseSec > 0 ? Number(((potSec / baseSec) * 100).toFixed(2)) : 0,
      };
    });

  return { global: globalSummary, per_sektor: perSektor, per_stasiun: stations };
}

async function buildLiveSnapshot(opsDb: any): Promise<string> {
  const todayWib = getTodayWibDate();
  const now = Date.now();
  if (snapshotCache.text && snapshotCache.dateWib === todayWib && now - snapshotCache.timestamp < 120_000) {
    return snapshotCache.text;
  }

  const [pelangganRows, poRows, odpRows, openVisitRows, petugasRows, teamCfg, preRegCountRes, gamasLogCountRes, recentLocRes] = await Promise.all([
    fetchAllRows(opsDb, 'data_pelanggan', 'id_pelanggan,stasiun,status_aktivasi,status_ikr,tanggal_registrasi,tgl_aktivasi,tahap_pembangunan,odp', 'id_pelanggan'),
    opsDb.from('po_release').select('stasiun,no_po_release,jenis_po,tahap_pembangunan,segmen,hp_reguler,hp_percepatan,hp_rfs').then((r: any) => r.data || []),
    fetchAllRows(opsDb, 'odp', 'id,label,kode_odp,stasiun,tahap_pembangunan,kapasitas,port_terpakai', 'id'),
    opsDb.from('log_visit').select('id,stasiun,status_visit').not('status_visit', 'in', '("DONE","SELESAI","CLOSED","CLOSE")').limit(300).then((r: any) => r.data || []),
    opsDb.from('list_petugas').select('id,area_kerja,role,status').limit(200).then((r: any) => r.data || []),
    loadTeamConfigAndStations(opsDb),
    opsDb.from('pre_register_leads').select('id', { count: 'exact', head: true }).then((r: any) => r.count || 0).catch(() => 0),
    opsDb.from('log_gamas').select('ticket_number', { count: 'exact', head: true }).then((r: any) => r.count || 0).catch(() => 0),
    opsDb.from('teknisi_locations').select('nama_petugas,recorded_at').order('recorded_at', { ascending: false }).limit(200).then((r: any) => r.data || []).catch(() => []),
  ]);

  const perfStats = computePerformansiStats(pelangganRows, poRows, odpRows, teamCfg);

  const fieldActiveTodaySet = new Set<string>();
  for (const loc of recentLocRes || []) {
    if (normalizeDateYmd(loc.recorded_at) === todayWib && loc.nama_petugas) {
      fieldActiveTodaySet.add(String(loc.nama_petugas).trim().toLowerCase());
    }
  }

  const statusTotals: Record<string, number> = {
    AKTIF: 0,
    'SUDAH IKR': 0,
    WAITING: 0,
    PENDING: 0,
    KENDALA: 0,
    SUSPEND: 0,
    'READY TO DISMANTLE': 0,
    DISMANTLED: 0,
  };
  const stationStats: Record<string, { sektor: string; aktif: number; sudahIkr: number; waiting: number; pending: number; kendala: number; suspend: number; ready: number; dismantled: number; regToday: number; actToday: number }> = {};
  const sectorStats: Record<string, { aktif: number; aktivasiHc: number; regToday: number; actToday: number; waiting: number; pending: number; kendala: number }> = {};

  let regToday = 0;
  let actToday = 0;

  for (const p of pelangganRows) {
    const st = normalizeStation(p.stasiun);
    const sek = teamCfg.resolveStationSektor(st);
    const g = classifyGlobalStatus(p);
    statusTotals[g] = (statusTotals[g] || 0) + 1;

    if (!stationStats[st]) {
      stationStats[st] = { sektor: sek, aktif: 0, sudahIkr: 0, waiting: 0, pending: 0, kendala: 0, suspend: 0, ready: 0, dismantled: 0, regToday: 0, actToday: 0 };
    }
    if (!sectorStats[sek]) {
      sectorStats[sek] = { aktif: 0, aktivasiHc: 0, regToday: 0, actToday: 0, waiting: 0, pending: 0, kendala: 0 };
    }
    const s = stationStats[st];
    const ss = sectorStats[sek];
    const ikrUp = String(p?.status_ikr || '').trim().toUpperCase();
    if (ikrUp === 'SUDAH' || ikrUp.includes('DISMANTLE')) ss.aktivasiHc++;

    if (g === 'AKTIF') { s.aktif++; ss.aktif++; }
    else if (g === 'SUDAH IKR') s.sudahIkr++;
    else if (g === 'WAITING') { s.waiting++; ss.waiting++; }
    else if (g === 'PENDING') { s.pending++; ss.pending++; }
    else if (g === 'KENDALA') { s.kendala++; ss.kendala++; }
    else if (g === 'SUSPEND') s.suspend++;
    else if (g === 'READY TO DISMANTLE') s.ready++;
    else if (g === 'DISMANTLED') s.dismantled++;

    if (normalizeDateYmd(p.tanggal_registrasi) === todayWib) {
      regToday++;
      s.regToday++;
      ss.regToday++;
    }
    if ((g === 'AKTIF' || g === 'SUSPEND' || g === 'READY TO DISMANTLE' || g === 'DISMANTLED') && normalizeDateYmd(p.tgl_aktivasi) === todayWib) {
      actToday++;
      s.actToday++;
      ss.actToday++;
    }
  }

  let totalHp = 0;
  let totalRfs = 0;
  for (const po of poRows) {
    totalHp += (Number(po.hp_reguler) || 0) + (Number(po.hp_percepatan) || 0);
    totalRfs += Number(po.hp_rfs) || 0;
  }

  let totalPortCap = 0;
  let totalPortUsed = 0;
  for (const o of odpRows) {
    totalPortCap += Number(o.kapasitas) || 8;
    totalPortUsed += Number(o.port_terpakai) || 0;
  }

  const activePetugas = petugasRows.filter((pt: any) => String(pt.status || 'Aktif').toLowerCase() === 'aktif').length;

  const sectorStructureLines = teamCfg.sectors.map((sec) => {
    const stPairs = sec.stasiun_codes.map((c) => `${c} (${teamCfg.codeToName[c] || c})`).join(', ');
    const provCount = sec.teams.filter((t: any) => t.kategori === 'Provisioning').length;
    const assurCount = sec.teams.filter((t: any) => t.kategori === 'Assurance').length;
    const ss = sectorStats[sec.sektor] || { aktif: 0, aktivasiHc: 0, regToday: 0, actToday: 0, waiting: 0, pending: 0, kendala: 0 };
    return `- Sektor ${sec.sektor} | SPV Site: ${sec.spv_site || '-'} | TL Prov: ${sec.tl_provisioning.join(', ') || '-'} | TL Assur: ${sec.tl_assurance.join(', ') || '-'} | Stasiun: ${stPairs} | ${sec.teams.length} Tim (${provCount} Prov, ${assurCount} Assur) | Pelanggan: Aktif=${ss.aktif}, AktivasiHC=${ss.aktivasiHc}, HariIni Reg=${ss.regToday} Akt=${ss.actToday}`;
  }).join('\n');

  const stationLines = Object.entries(stationStats)
    .sort((a, b) => b[1].aktif - a[1].aktif)
    .map(([st, s]) => `- ${st} [Sektor ${s.sektor}]: Aktif=${s.aktif}, SudahIKR=${s.sudahIkr}, Waiting=${s.waiting}, Pending=${s.pending}, Kendala=${s.kendala}, Suspend=${s.suspend}, ReadyDis=${s.ready}, Dismantled=${s.dismantled} | Hari ini: Reg=${s.regToday}, Akt=${s.actToday}`)
    .join('\n');

  const perfStationLines = perfStats.per_stasiun
    .map((s) => `- ${s.stasiun} [Sektor ${s.sektor} | ${s.po_count} PO]: HP=${s.total_hp} (Reg=${s.hp_reguler}, Perc=${s.hp_percepatan}, Inner=${s.hp_innercity}) | HP RFS=${s.hp_rfs} | Homeconnect=${s.total_hc} HC (Aktif=${s.hc_aktif}, Reg=${s.hc_reguler}, Perc=${s.hc_percepatan}, Inner=${s.hc_innercity}) | Take-Up=${s.take_up_rate_persen}% | ActiveRate=${s.active_rate_persen}% | Potensi HC=${s.potensi_hc} HP (${s.potensi_hc_persen}%) | Kategori=${s.status_kesehatan}`)
    .join('\n');

  const perfSectorLines = perfStats.per_sektor
    .map((g) => `- Sektor ${g.sektor}: HP=${g.total_hp}, HP RFS=${g.hp_rfs}, Homeconnect=${g.total_hc} HC (Aktif=${g.hc_aktif}), Take-Up=${g.take_up_rate_persen}%, Potensi HC=${g.potensi_hc} HP (${g.potensi_hc_persen}%)`)
    .join('\n');

  const pg = perfStats.global;

  const text = [
    `SNAPSHOT REALTIME DATABASE OPSTRACKER (${getWibNowString()}, tanggal acuan WIB: ${todayWib})`,
    `Total Data Pelanggan: ${pelangganRows.length} | Total Homeconnect (Aktivasi HC): ${pg.total_hc} | HC Aktif: ${pg.hc_aktif} | Sudah IKR: ${statusTotals['SUDAH IKR']} | Waiting: ${statusTotals.WAITING} | Pending: ${statusTotals.PENDING} | Kendala: ${statusTotals.KENDALA} | Suspend: ${statusTotals.SUSPEND} | Ready Dismantle: ${statusTotals['READY TO DISMANTLE']} | Dismantled: ${statusTotals.DISMANTLED}`,
    `Hari Ini (${todayWib}): Registrasi Baru=${regToday}, Aktivasi=${actToday}, Tiket Visit Open (OpsTracker)=${openVisitRows.length}`,
    `Kapasitas PO & ODP: ${poRows.length} PO Release (Total HP=${pg.total_hp}: Reg=${pg.hp_reguler}, Perc=${pg.hp_percepatan}, Inner=${pg.hp_innercity} | Total HP RFS=${pg.hp_rfs}) | Take-Up Rate Global=${pg.take_up_rate_persen}% (Reg=${pg.take_up_reguler_persen}%, Perc=${pg.take_up_percepatan_persen}%, Inner=${pg.take_up_innercity_persen}%) | Potensi HC Global=${pg.potensi_hc} HP (${pg.potensi_hc_persen}%) | ${odpRows.length} ODP (${totalPortUsed}/${totalPortCap} port terpakai) | Petugas Aktif=${activePetugas} | Pre-Register Leads=${preRegCountRes} | Histori Log Gamas=${gamasLogCountRes} | Tim Aktif di Lapangan Hari Ini=${fieldActiveTodaySet.size}`,
    `STATISTIK PERFORMANSI & TAKE-UP RATE PER SEKTOR (IDENTIK MENU PERFORMANSI):\n${perfSectorLines}`,
    `STATISTIK PERFORMANSI & TAKE-UP RATE PER STASIUN (IDENTIK MENU PERFORMANSI):\n${perfStationLines}`,
    `Struktur Sektor & Monitoring Tim (Live dari starlite_team_config):\n${sectorStructureLines || '(Belum dikonfigurasi)'}`,
    `Rincian Status Pelanggan per Stasiun:\n${stationLines}`,
  ].join('\n\n');

  snapshotCache = { timestamp: now, dateWib: todayWib, text };
  return text;
}

async function loadKnowledgeMemory(opsDb: any): Promise<string> {
  try {
    const { data, error } = await opsDb
      .from('ai_knowledge_memory')
      .select('id,category,stasiun,title,content,taught_by,updated_at')
      .eq('status', 'active')
      .order('updated_at', { ascending: false })
      .limit(80);
    if (error || !data || data.length === 0) {
      return '(Belum ada memori khusus yang diajarkan tim Desnarum.)';
    }
    return data
      .map((m: any, i: number) => `${i + 1}. [${m.category}${m.stasiun && m.stasiun !== 'Global' ? ` • ${m.stasiun}` : ''}] ${m.title}: ${m.content} (diajarkan oleh: ${m.taught_by || 'Tim'})`)
      .join('\n');
  } catch {
    return '(Tabel memori tim belum tersedia.)';
  }
}

// ── IMPLEMENTASI TOOLS READ/MEMORY UNTUK GEMINI ──
async function executeTool(
  name: string,
  args: Record<string, any>,
  ctx: {
    opsDb: any;
    phDb: any;
    starliteToken: string;
    userContext: { username?: string; name?: string; role?: string; sektor?: string; stasiun?: string };
    generatedDocuments?: any[];
    generatedCharts?: any[];
  }
) {
  const { opsDb, phDb, starliteToken, userContext, generatedDocuments, generatedCharts } = ctx;

  if (name === 'cari_pelanggan') {
    const query = String(args.query || '').trim();
    const stasiun = String(args.stasiun || '').trim();
    const statusRaw = String(args.status || '').trim().toUpperCase();
    const targetStatus =
      statusRaw === 'BELUM' ? 'WAITING'
      : statusRaw === 'SUDAH' ? 'AKTIF'
      : statusRaw;
    const limit = Math.min(Math.max(Number(args.limit) || 25, 1), 50);
    const offset = Math.max(Number(args.offset) || 0, 0);

    const selectCols = 'id_pelanggan,nama_pelanggan,nomor_hp,stasiun,alamat,odp,port_odp,odc,sn_ont,brand_ont,pppoe_username,kabel_precon,nama_sales,petugas_ikr,petugas_aktivasi,ikr_partner,status_ikr,status_aktivasi,tanggal_registrasi,tgl_ikr,tgl_aktivasi,tanggal_berakhir,telat_bayar_hari,catatan,issue_kendala,catatan_pending,catatan_suspend,tahap_pembangunan,nama_paket,kecepatan_paket,status_partner';
    let rows: any[] = [];
    let exactCount = 0;

    if (query) {
      // Gunakan SATU .or() agar tidak bentrok dengan filter status, lalu filter status secara presisi lewat classifyGlobalStatus
      const safeQ = query.replace(/[,()]/g, ' ').trim();
      let req = opsDb
        .from('data_pelanggan')
        .select(selectCols, { count: 'exact' })
        .or(`id_pelanggan.ilike.%${safeQ}%,nama_pelanggan.ilike.%${safeQ}%,nomor_hp.ilike.%${safeQ}%,alamat.ilike.%${safeQ}%,odp.ilike.%${safeQ}%,nama_sales.ilike.%${safeQ}%,petugas_ikr.ilike.%${safeQ}%,petugas_aktivasi.ilike.%${safeQ}%,ikr_partner.ilike.%${safeQ}%,issue_kendala.ilike.%${safeQ}%,catatan.ilike.%${safeQ}%,catatan_pending.ilike.%${safeQ}%,catatan_suspend.ilike.%${safeQ}%,status_partner.ilike.%${safeQ}%`)
        .order('updated_at', { ascending: false })
        .limit(1000);

      if (stasiun) {
        const stQ = stasiun.toLowerCase().includes('tawang') ? 'Tawang' : stasiun;
        req = req.ilike('stasiun', `%${stQ}%`);
      }

      const { data, count, error } = await req;
      if (error) return { error: error.message };
      rows = data || [];
      exactCount = typeof count === 'number' ? count : rows.length;
    } else {
      let req = opsDb
        .from('data_pelanggan')
        .select(selectCols, { count: 'exact' })
        .order('updated_at', { ascending: false })
        .limit(targetStatus ? 2000 : limit);

      if (stasiun) {
        const stQ = stasiun.toLowerCase().includes('tawang') ? 'Tawang' : stasiun;
        req = req.ilike('stasiun', `%${stQ}%`);
      }
      if (targetStatus === 'KENDALA') {
        req = req.or('status_aktivasi.ilike.%KENDALA%,status_ikr.ilike.%KENDALA%');
      } else if (targetStatus === 'PENDING') {
        req = req.or('status_aktivasi.ilike.%PENDING%,status_ikr.ilike.%PENDING%');
      } else if (targetStatus === 'SUSPEND') {
        req = req.ilike('status_aktivasi', 'SUSPEND');
      } else if (targetStatus === 'DISMANTLED') {
        req = req.or('status_aktivasi.ilike.DISMANTLED,status_aktivasi.ilike.DISMANTLE');
      } else if (targetStatus === 'READY TO DISMANTLE') {
        req = req.or('status_aktivasi.ilike.%READY%,status_aktivasi.ilike.%DISMANTLING%');
      } else if (targetStatus === 'AKTIF') {
        req = req.in('status_aktivasi', ['Sudah', 'Aktif', 'AKTIF', 'SUDAH']);
      } else if (targetStatus === 'SUDAH IKR') {
        req = req.ilike('status_ikr', 'SUDAH');
      } else if (targetStatus === 'WAITING') {
        req = req.or('status_aktivasi.is.null,status_aktivasi.ilike.Belum,status_aktivasi.ilike.Waiting,status_aktivasi.eq.');
      }

      const { data, count, error } = await req;
      if (error) return { error: error.message };
      rows = data || [];
      exactCount = typeof count === 'number' ? count : rows.length;
    }

    const filtered = rows.filter((d: any) => {
      if (targetStatus && classifyGlobalStatus(d) !== targetStatus) return false;
      return true;
    });

    const totalMatched = !query && !targetStatus ? exactCount : (filtered.length < rows.length ? filtered.length : Math.max(filtered.length, exactCount));

    // Kelompokkan alasan issue/catatan terbanyak jika hasil banyak (berguna untuk analisa Kendala/Pending/Suspend)
    const issueFreq: Record<string, number> = {};
    const partnerStatusFreq: Record<string, number> = {};
    if (filtered.length > 3) {
      for (const r of filtered) {
        const reason = String(r.issue_kendala || r.catatan_pending || r.catatan_suspend || r.catatan || '').trim();
        if (reason) {
          const key = reason.length > 80 ? reason.slice(0, 80) : reason;
          issueFreq[key] = (issueFreq[key] || 0) + 1;
        }
        const sp = String(r.status_partner || '').trim();
        if (sp) partnerStatusFreq[sp] = (partnerStatusFreq[sp] || 0) + 1;
      }
    }

    const topIssues = Object.entries(issueFreq)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([alasan, jumlah]) => ({ alasan, jumlah }));

    const sampleRows = filtered.slice(offset, offset + limit);
    const hasMore = offset + sampleRows.length < filtered.length;
    let relatedVisits: any[] = [];
    let relatedDispatches: any[] = [];
    if (sampleRows.length > 0 && sampleRows.length <= 3) {
      const ids = sampleRows.map((d: any) => d.id_pelanggan).filter(Boolean);
      const [vRes, wRes] = await Promise.all([
        opsDb.from('log_visit').select('timestamp,id_pelanggan,keluhan,status_visit,petugas,penyebab,perbaikan,no_wo,tipe_visit').in('id_pelanggan', ids).order('timestamp', { ascending: false }).limit(10),
        opsDb.from('log_wo_dispatch').select('id_pelanggan,tipe_wo,status_wo,petugas,petugas_username,tanggal_wo,catatan,catatan_kendala,alasan_dismantle').in('id_pelanggan', ids).order('created_at', { ascending: false }).limit(10),
      ]);
      relatedVisits = vRes.data || [];
      relatedDispatches = wRes.data || [];
    }

    return {
      total_ditemukan: totalMatched,
      offset,
      jumlah_sampel_ditampilkan: sampleRows.length,
      ada_data_lanjutan: hasMore,
      ...(hasMore ? { next_offset: offset + sampleRows.length } : {}),
      ...(topIssues.length > 0 ? { ringkasan_issue_teratas: topIssues } : {}),
      ...(Object.keys(partnerStatusFreq).length > 0 ? { ringkasan_status_partner: partnerStatusFreq } : {}),
      pelanggan: sampleRows,
      riwayat_visit: relatedVisits,
      riwayat_wo_dispatch: relatedDispatches,
    };
  }

  if (name === 'rekap_operasional') {
    const todayWib = getTodayWibDate();
    const isAllTime = Boolean(args.all_time);
    const startRaw = normalizeDateYmd(args.tanggal_mulai);
    const endRaw = normalizeDateYmd(args.tanggal_selesai);
    const singleDate = normalizeDateYmd(args.tanggal);
    const startDate = isAllTime ? '2020-01-01' : (startRaw || singleDate || todayWib);
    const rawEndDate = isAllTime ? todayWib : (endRaw || (startRaw ? todayWib : startDate));
    const endDate = rawEndDate < startDate ? startDate : rawEndDate;

    const stasiunFilter = String(args.stasiun || '').trim().toLowerCase();
    const sektorFilter = String(args.sektor || '').trim().toLowerCase().replace(/^sektor\s+/, '');

    const [pelangganRows, visitRows, petugasRows, teamCfg] = await Promise.all([
      fetchAllRows(opsDb, 'data_pelanggan', 'id_pelanggan,stasiun,status_aktivasi,status_ikr,tanggal_registrasi,tgl_aktivasi,nama_sales,petugas_aktivasi,petugas_ikr', 'id_pelanggan'),
      opsDb.from('log_visit').select('timestamp,stasiun,status_visit,petugas,keluhan,tipe_visit').order('timestamp', { ascending: false }).limit(500).then((r: any) => r.data || []),
      opsDb.from('list_petugas').select('full_name,area_kerja,role,status').limit(200).then((r: any) => r.data || []),
      loadTeamConfigAndStations(opsDb),
    ]);

    const matchScope = (rawSt: string) => {
      const cleanSt = normalizeStation(rawSt);
      const stLow = cleanSt.toLowerCase();
      const sekLow = teamCfg.resolveStationSektor(cleanSt).toLowerCase();
      if (sektorFilter && !sekLow.includes(sektorFilter)) return false;
      if (stasiunFilter && !stLow.includes(stasiunFilter)) return false;
      return true;
    };

    const inDateRange = (ymd: string) => Boolean(ymd && ymd >= startDate && ymd <= endDate);

    const statusCounts: Record<string, number> = {};
    const aktivasiPerTeknisi: Record<string, number> = {};
    const registrasiPerSales: Record<string, number> = {};
    const perSektor: Record<string, { sektor: string; spv_site: string; stasiun_list: string[]; total_registrasi: number; total_aktivasi: number; aktif_kumulatif: number; aktivasi_hc_kumulatif: number; hari_beraktivasi: Set<string>; dailyAct: Record<string, number> }> = {};
    const perStasiun: Record<string, { stasiun: string; sektor: string; total_registrasi: number; total_aktivasi: number; aktif_kumulatif: number; dailyAct: Record<string, number> }> = {};
    const dailyMap: Record<string, { tanggal: string; registrasi: number; aktivasi: number }> = {};

    for (const sec of teamCfg.sectors) {
      if (sektorFilter && !sec.sektor.toLowerCase().includes(sektorFilter)) continue;
      perSektor[sec.sektor] = {
        sektor: sec.sektor,
        spv_site: sec.spv_site || '-',
        stasiun_list: sec.stasiun_names,
        total_registrasi: 0,
        total_aktivasi: 0,
        aktif_kumulatif: 0,
        aktivasi_hc_kumulatif: 0,
        hari_beraktivasi: new Set<string>(),
        dailyAct: {},
      };
    }

    let regInPeriod = 0;
    let actInPeriod = 0;
    let earliestActDate = '';

    for (const p of pelangganRows) {
      if (!matchScope(p.stasiun)) continue;
      const st = normalizeStation(p.stasiun);
      const sek = teamCfg.resolveStationSektor(st);
      const g = classifyGlobalStatus(p);
      statusCounts[g] = (statusCounts[g] || 0) + 1;

      if (!perSektor[sek]) {
        perSektor[sek] = {
          sektor: sek,
          spv_site: '-',
          stasiun_list: [],
          total_registrasi: 0,
          total_aktivasi: 0,
          aktif_kumulatif: 0,
          aktivasi_hc_kumulatif: 0,
          hari_beraktivasi: new Set<string>(),
          dailyAct: {},
        };
      }
      if (!perStasiun[st]) {
        perStasiun[st] = { stasiun: st, sektor: sek, total_registrasi: 0, total_aktivasi: 0, aktif_kumulatif: 0, dailyAct: {} };
      }

      if (g === 'AKTIF') {
        perSektor[sek].aktif_kumulatif++;
        perStasiun[st].aktif_kumulatif++;
      }
      const ikrUp = String(p?.status_ikr || '').trim().toUpperCase();
      if (ikrUp === 'SUDAH' || ikrUp.includes('DISMANTLE')) {
        perSektor[sek].aktivasi_hc_kumulatif++;
      }

      const regYmd = normalizeDateYmd(p.tanggal_registrasi);
      if (inDateRange(regYmd)) {
        regInPeriod++;
        perSektor[sek].total_registrasi++;
        perStasiun[st].total_registrasi++;
        if (!dailyMap[regYmd]) dailyMap[regYmd] = { tanggal: regYmd, registrasi: 0, aktivasi: 0 };
        dailyMap[regYmd].registrasi++;
        const sales = String(p.nama_sales || 'Daftar Mandiri').trim();
        registrasiPerSales[sales] = (registrasiPerSales[sales] || 0) + 1;
      }

      const actYmd = normalizeDateYmd(p.tgl_aktivasi);
      if ((g === 'AKTIF' || g === 'SUSPEND' || g === 'READY TO DISMANTLE' || g === 'DISMANTLED') && inDateRange(actYmd)) {
        actInPeriod++;
        if (!earliestActDate || actYmd < earliestActDate) earliestActDate = actYmd;
        perSektor[sek].total_aktivasi++;
        perSektor[sek].hari_beraktivasi.add(actYmd);
        perSektor[sek].dailyAct[actYmd] = (perSektor[sek].dailyAct[actYmd] || 0) + 1;
        perStasiun[st].total_aktivasi++;
        perStasiun[st].dailyAct[actYmd] = (perStasiun[st].dailyAct[actYmd] || 0) + 1;
        if (!dailyMap[actYmd]) dailyMap[actYmd] = { tanggal: actYmd, registrasi: 0, aktivasi: 0 };
        dailyMap[actYmd].aktivasi++;
        const tek = String(p.petugas_aktivasi || p.petugas_ikr || 'Tidak tercatat').trim();
        aktivasiPerTeknisi[tek] = (aktivasiPerTeknisi[tek] || 0) + 1;
      }
    }

    const effectiveStartDate = isAllTime && earliestActDate ? earliestActDate : startDate;
    const effectiveEndForAvg = endDate > todayWib && effectiveStartDate <= todayWib ? todayWib : endDate;
    const daysCount = Math.max(
      1,
      Math.floor((new Date(`${effectiveEndForAvg}T00:00:00+07:00`).getTime() - new Date(`${effectiveStartDate}T00:00:00+07:00`).getTime()) / 86_400_000) + 1
    );

    const findPeak = (dMap: Record<string, number>) => {
      let maxVal = 0;
      let maxDate = '-';
      for (const [tgl, cnt] of Object.entries(dMap)) {
        if (cnt > maxVal || (cnt === maxVal && tgl > maxDate)) {
          maxVal = cnt;
          maxDate = tgl;
        }
      }
      return { rekor_aktivasi_1_hari: maxVal, tanggal_rekor_aktivasi: maxDate };
    };

    const visitsInPeriod = visitRows.filter((v: any) => matchScope(v.stasiun) && inDateRange(normalizeDateYmd(v.timestamp)));
    const openVisits = visitRows.filter((v: any) => matchScope(v.stasiun) && !['DONE', 'SELESAI', 'CLOSED', 'CLOSE'].includes(String(v.status_visit || '').toUpperCase()));

    const rekapPerSektor = Object.values(perSektor).map((s) => ({
      sektor: s.sektor,
      spv_site: s.spv_site,
      stasiun: s.stasiun_list,
      total_aktivasi: s.total_aktivasi,
      rata_rata_aktivasi_per_hari: Number((s.total_aktivasi / daysCount).toFixed(2)),
      rata_rata_hari_aktif_beroperasi: s.hari_beraktivasi.size > 0 ? Number((s.total_aktivasi / s.hari_beraktivasi.size).toFixed(2)) : 0,
      jumlah_hari_ada_aktivasi: s.hari_beraktivasi.size,
      ...findPeak(s.dailyAct),
      total_registrasi: s.total_registrasi,
      rata_rata_registrasi_per_hari: Number((s.total_registrasi / daysCount).toFixed(2)),
      aktif_kumulatif: s.aktif_kumulatif,
      aktivasi_hc_kumulatif: s.aktivasi_hc_kumulatif,
    }));

    const rekapPerStasiun = Object.values(perStasiun)
      .sort((a, b) => b.total_aktivasi - a.total_aktivasi || b.aktif_kumulatif - a.aktif_kumulatif)
      .map((s) => ({
        stasiun: s.stasiun,
        sektor: s.sektor,
        total_registrasi: s.total_registrasi,
        total_aktivasi: s.total_aktivasi,
        aktif_kumulatif: s.aktif_kumulatif,
        rata_rata_aktivasi_per_hari: Number((s.total_aktivasi / daysCount).toFixed(2)),
        rata_rata_per_minggu: Number(((s.total_aktivasi / daysCount) * 7).toFixed(2)),
        rata_rata_per_bulan: Number(((s.total_aktivasi / daysCount) * 30).toFixed(2)),
        ...findPeak(s.dailyAct),
      }));

    const trenHarian = Object.values(dailyMap).sort((a, b) => a.tanggal.localeCompare(b.tanggal));
    let globalPeakAct = 0;
    let globalPeakActDate = '-';
    for (const d of trenHarian) {
      if (d.aktivasi > globalPeakAct || (d.aktivasi === globalPeakAct && d.tanggal > globalPeakActDate)) {
        globalPeakAct = d.aktivasi;
        globalPeakActDate = d.tanggal;
      }
    }

    return {
      periode: effectiveStartDate === endDate ? effectiveStartDate : `${effectiveStartDate} s/d ${endDate}`,
      all_time: isAllTime,
      tanggal_mulai: effectiveStartDate,
      tanggal_selesai: endDate,
      jumlah_hari_kalender: daysCount,
      filter_sektor: sektorFilter ? sektorFilter : 'Semua Sektor',
      filter_stasiun: stasiunFilter || 'Semua Stasiun',
      status_kumulatif: statusCounts,
      total_registrasi_periode: regInPeriod,
      rata_rata_registrasi_per_hari: Number((regInPeriod / daysCount).toFixed(2)),
      total_aktivasi_periode: actInPeriod,
      rata_rata_aktivasi_per_hari: Number((actInPeriod / daysCount).toFixed(2)),
      rekor_aktivasi_1_hari_global: globalPeakAct,
      tanggal_rekor_aktivasi_global: globalPeakActDate,
      rekap_per_sektor: rekapPerSektor,
      rekap_per_stasiun: rekapPerStasiun,
      ...(daysCount <= 35 ? { tren_harian: trenHarian } : {}),
      top_teknisi_aktivasi: Object.entries(aktivasiPerTeknisi).sort((a, b) => b[1] - a[1]).slice(0, 15),
      top_sales_registrasi: Object.entries(registrasiPerSales).sort((a, b) => b[1] - a[1]).slice(0, 15),
      visit_pada_periode: visitsInPeriod.length,
      total_visit_open_saat_ini: openVisits.length,
      total_petugas_aktif: petugasRows.filter((pt: any) => matchScope(pt.area_kerja) && String(pt.status || 'Aktif').toLowerCase() === 'aktif').length,
    };
  }

  if (name === 'cek_performansi_homeconnect') {
    const stasiunFilter = String(args.stasiun || '').trim().toLowerCase();
    const sektorFilter = String(args.sektor || '').trim().toLowerCase().replace(/^sektor\s+/, '');
    const healthFilter = String(args.health_filter || 'all').trim().toLowerCase();

    const [pelangganRows, poRows, odpRows, teamCfg] = await Promise.all([
      fetchAllRows(opsDb, 'data_pelanggan', 'id_pelanggan,stasiun,status_aktivasi,status_ikr,tahap_pembangunan,odp', 'id_pelanggan'),
      opsDb.from('po_release').select('stasiun,no_po_release,jenis_po,tahap_pembangunan,segmen,hp_reguler,hp_percepatan,hp_rfs').then((r: any) => r.data || []),
      fetchAllRows(opsDb, 'odp', 'id,label,kode_odp,stasiun,tahap_pembangunan', 'id'),
      loadTeamConfigAndStations(opsDb),
    ]);

    const perf = computePerformansiStats(pelangganRows, poRows, odpRows, teamCfg);
    const filteredStations = perf.per_stasiun.filter((s) => {
      if (sektorFilter && !s.sektor.toLowerCase().includes(sektorFilter)) return false;
      if (stasiunFilter && !s.stasiun.toLowerCase().includes(stasiunFilter)) return false;
      if (healthFilter === 'high' && s.take_up_rate_persen < 35) return false;
      if (healthFilter === 'moderate' && (s.take_up_rate_persen < 20 || s.take_up_rate_persen >= 35)) return false;
      if (healthFilter === 'low' && s.take_up_rate_persen >= 20) return false;
      return true;
    });

    const filteredSectors = perf.per_sektor.filter((g) => !sektorFilter || g.sektor.toLowerCase().includes(sektorFilter));

    return {
      ringkasan_global: perf.global,
      ringkasan_per_sektor: filteredSectors,
      detail_per_stasiun: filteredStations,
    };
  }

  if (name === 'cek_okupansi_odp') {
    const stasiun = String(args.stasiun || '').trim();
    const kodeOdp = String(args.kode_odp || '').trim();
    const mode = String(args.filter_mode || 'all').toLowerCase();
    const limit = Math.min(Math.max(Number(args.limit) || 25, 1), 60);

    let req = opsDb
      .from('odp')
      .select('id,label,kode_odp,kode_odc,stasiun,tahap_pembangunan,kapasitas,port_terpakai,latitude,longitude')
      .order('kode_odp', { ascending: true })
      .limit(1000);

    if (stasiun) req = req.ilike('stasiun', `%${stasiun}%`);
    if (kodeOdp) req = req.ilike('kode_odp', `%${kodeOdp}%`);

    const { data, error } = await req;
    if (error) return { error: error.message };

    const enriched = (data || []).map((o: any) => {
      const cap = Number(o.kapasitas) || 8;
      const used = Number(o.port_terpakai) || 0;
      const free = Math.max(0, cap - used);
      const pct = cap > 0 ? Math.round((used / cap) * 100) : 0;
      return { ...o, sisa_port: free, okupansi_persen: pct };
    });

    const filtered = enriched.filter((o: any) => {
      if (mode === 'penuh') return o.sisa_port === 0;
      if (mode === 'hampir_penuh') return o.okupansi_persen >= 75 && o.sisa_port > 0;
      if (mode === 'kosong') return (Number(o.port_terpakai) || 0) === 0;
      return true;
    });

    const totalCap = enriched.reduce((a: number, b: any) => a + (Number(b.kapasitas) || 8), 0);
    const totalUsed = enriched.reduce((a: number, b: any) => a + (Number(b.port_terpakai) || 0), 0);

    return {
      ringkasan: {
        total_odp_sesuai_filter: enriched.length,
        total_kapasitas_port: totalCap,
        total_port_terpakai: totalUsed,
        okupansi_persen: totalCap > 0 ? Number(((totalUsed / totalCap) * 100).toFixed(1)) : 0,
        jumlah_odp_penuh: enriched.filter((x: any) => x.sisa_port === 0).length,
      },
      daftar_odp: filtered.slice(0, limit),
    };
  }

  if (name === 'cek_gangguan_dan_gamas') {
    const stasiun = String(args.stasiun || '').trim().toLowerCase();
    const targetDate = normalizeDateYmd(args.tanggal) || getTodayWibDate();
    const dateStartObj = new Date(`${targetDate}T12:00:00+07:00`);
    dateStartObj.setDate(dateStartObj.getDate() - 2);
    const dateStart = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(dateStartObj);
    const includeStarlite = args.include_starlite_live !== false;
    const includeHistoriGamas = args.include_histori_gamas !== false;

    const [visitRes, dispatchRes, logGamasRes, rekapMassalRes] = await Promise.all([
      opsDb.from('log_visit').select('timestamp,id_pelanggan,nama_pelanggan,stasiun,odp,keluhan,status_visit,petugas,no_wo,tipe_visit').order('timestamp', { ascending: false }).limit(150),
      opsDb.from('log_wo_dispatch').select('id_pelanggan,nama_pelanggan,stasiun,tipe_wo,status_wo,petugas,petugas_username,tanggal_wo,catatan,catatan_kendala,alasan_dismantle,created_at').not('status_wo', 'in', '("DONE","CANCELLED")').order('created_at', { ascending: false }).limit(80),
      includeHistoriGamas
        ? opsDb.from('log_gamas').select('ticket_number,status,priority,station_name,station_code,olt_name,notes,customer_impacted,lead_name,teknisi_name,check_damage,action,created_at,finish_at,duration_hours,is_sla_breached').order('created_at', { ascending: false }).limit(60)
        : Promise.resolve({ data: [] }),
      includeHistoriGamas
        ? opsDb.from('rekap_massal').select('stasiun,penyebab,downtime,uptime,status,created_at').order('created_at', { ascending: false }).limit(30)
        : Promise.resolve({ data: [] }),
    ]);

    const matchSt = (s: string) => !stasiun || normalizeStation(s).toLowerCase().includes(stasiun);
    const isOpsVisitOpen = (v: any) => !['DONE', 'SELESAI', 'CLOSED', 'CLOSE'].includes(String(v.status_visit || '').toUpperCase());

    const visitsAll = (visitRes.data || [])
      .map((v: any) => ({
        ...v,
        stasiun: normalizeStation(v.stasiun),
        tanggal_wib: normalizeDateYmd(v.timestamp),
        is_open: isOpsVisitOpen(v),
      }))
      .filter((v: any) => matchSt(v.stasiun));

    const visitsToday = visitsAll.filter((v: any) => v.tanggal_wib === targetDate);
    const visitsBacklogOpen = visitsAll.filter((v: any) => v.is_open && v.tanggal_wib !== targetDate);

    const dispatches = (dispatchRes.data || [])
      .map((d: any) => ({
        ...d,
        stasiun: normalizeStation(d.stasiun),
        tanggal_wib: normalizeDateYmd(d.tanggal_wo || d.created_at),
      }))
      .filter((d: any) => matchSt(d.stasiun));

    let starliteWoToday: any[] = [];
    let starliteWoBacklogOpen: any[] = [];
    let starliteOspActive: any[] = [];

    if (includeStarlite) {
      const headers = { Authorization: starliteToken, Accept: 'application/json' };
      const [woVisit, woRebind, woReplace, ospRes] = await Promise.allSettled([
        fetch(`${STARLITE_BASE}/work-order?page=1&page_size=100&sort_order=DESC&task=visit&date_start=${dateStart}&date_end=${targetDate}`, { headers, signal: AbortSignal.timeout(9000) }).then((r) => r.json()),
        fetch(`${STARLITE_BASE}/work-order?page=1&page_size=50&sort_order=DESC&task=rebinding`, { headers, signal: AbortSignal.timeout(9000) }).then((r) => r.json()),
        fetch(`${STARLITE_BASE}/work-order?page=1&page_size=50&sort_order=DESC&task=reinstallation`, { headers, signal: AbortSignal.timeout(9000) }).then((r) => r.json()),
        fetch(`${STARLITE_BASE}/osp-ticket?page=1&page_size=50&sort_order=DESC`, { headers, signal: AbortSignal.timeout(9000) }).then((r) => r.json()),
      ]);

      const woAllRaw = [
        ...(woVisit.status === 'fulfilled' ? woVisit.value?.data || [] : []),
        ...(woRebind.status === 'fulfilled' ? woRebind.value?.data || [] : []),
        ...(woReplace.status === 'fulfilled' ? woReplace.value?.data || [] : []),
      ];

      const woDedup = new Map<string, any>();
      for (const w of woAllRaw) {
        const key = String(w?.id || w?.ticket_number || '');
        if (key && !woDedup.has(key)) woDedup.set(key, w);
      }

      const woNormalized = Array.from(woDedup.values())
        .map((w: any) => {
          const stRaw = String(w.status || '').toLowerCase();
          const visitObj = Array.isArray(w.ikr_visit_id) && w.ikr_visit_id.length > 0 ? w.ikr_visit_id[0] : null;
          const vSt = String(visitObj?.status || '').toLowerCase();
          const isDone = stRaw === 'done' || vSt === 'finish';
          const isCanceled = ['cancel', 'canceled', 'batal'].includes(stRaw);
          const stationClean = normalizeStation(w.customer_id?.sales_partner_id?.name || w.customer_id?.master_olt_id?.pop_id?.name);
          return {
            ticket_number: w.ticket_number,
            task: w.task,
            status: w.status,
            visit_status: visitObj?.status || '',
            is_open: !isDone && !isCanceled,
            is_done: isDone,
            is_canceled: isCanceled,
            tanggal_wib: normalizeDateYmd(w.created_at),
            customer_id: w.customer_id?.customer_id,
            nama: w.customer_id?.name,
            stasiun: stationClean,
            lead: String(w.ikr_lead_id?.name || '').trim(),
            teknisi: String(w.ikr_id?.name || '').trim(),
            created_at: w.created_at,
          };
        })
        .filter((w: any) => matchSt(w.stasiun));

      starliteWoToday = woNormalized.filter((w: any) => w.tanggal_wib === targetDate);
      starliteWoBacklogOpen = woNormalized.filter((w: any) => w.is_open && w.tanggal_wib !== targetDate);

      const ospList = ospRes.status === 'fulfilled' ? ospRes.value?.data || [] : [];
      starliteOspActive = ospList
        .map((o: any) => {
          const rawSt = String(o.status || '').toLowerCase();
          const vSt = String(o.ikr_visit_id?.[0]?.status || o.visit?.status || '').toLowerCase();
          const lastSt = String(o.last_status || '').toLowerCase();
          const isClosed = ['done', 'validated', 'cancel', 'canceled', 'closed', 'selesai', 'batal'].includes(rawSt);
          const isWaitingValidation = rawSt === 'waiting_validation' || vSt === 'finish' || vSt === 'waiting_validation' || lastSt === 'finish';
          return {
            ticket_number: o.ticket_number,
            status: o.status,
            tahap_lapangan: isWaitingValidation ? 'Menunggu Validasi' : 'Urgent Lapangan',
            is_closed: isClosed,
            is_urgent_lapangan: !isClosed && !isWaitingValidation,
            tanggal_wib: normalizeDateYmd(o.created_at),
            olt: o.master_olt_id?.name,
            stasiun: normalizeStation(o.master_olt_id?.pop_id?.name),
            lead: String(o.ikr_lead_id?.name || '').trim(),
            teknisi: String(o.ikr_id?.name || '').trim(),
            notes: o.notes,
            created_at: o.created_at,
          };
        })
        .filter((o: any) => !o.is_closed && matchSt(o.stasiun));
    }

    const historiGamasFiltered = (logGamasRes.data || [])
      .map((g: any) => ({
        ...g,
        station_name: normalizeStation(g.station_name || g.station_code),
        tanggal_wib: normalizeDateYmd(g.created_at),
      }))
      .filter((g: any) => matchSt(g.station_name));

    const rekapMassalFiltered = (rekapMassalRes.data || [])
      .map((r: any) => ({ ...r, stasiun: normalizeStation(r.stasiun) }))
      .filter((r: any) => matchSt(r.stasiun));

    const oltFreq: Record<string, number> = {};
    const stGamasFreq: Record<string, number> = {};
    let totalDuration = 0;
    let durationCount = 0;
    let slaBreachedCount = 0;
    for (const g of historiGamasFiltered) {
      if (g.olt_name) oltFreq[g.olt_name] = (oltFreq[g.olt_name] || 0) + 1;
      if (g.station_name) stGamasFreq[g.station_name] = (stGamasFreq[g.station_name] || 0) + 1;
      if (g.duration_hours !== null && g.duration_hours !== undefined && !isNaN(Number(g.duration_hours))) {
        totalDuration += Number(g.duration_hours);
        durationCount++;
      }
      if (g.is_sla_breached) slaBreachedCount++;
    }

    return {
      tanggal_acuan_wib: targetDate,
      ringkasan: {
        visit_hari_ini_opstracker_total: visitsToday.length,
        visit_hari_ini_opstracker_open: visitsToday.filter((v: any) => v.is_open).length,
        visit_backlog_open_opstracker: visitsBacklogOpen.length,
        starlite_wo_hari_ini_total: starliteWoToday.length,
        starlite_wo_hari_ini_open: starliteWoToday.filter((w: any) => w.is_open).length,
        starlite_wo_backlog_open: starliteWoBacklogOpen.length,
        gamas_aktif_total: starliteOspActive.length,
        gamas_urgent_lapangan: starliteOspActive.filter((g: any) => g.is_urgent_lapangan).length,
        gamas_menunggu_validasi: starliteOspActive.filter((g: any) => !g.is_urgent_lapangan).length,
        histori_log_gamas_total: historiGamasFiltered.length,
        histori_gamas_sla_breached: slaBreachedCount,
        rata_rata_durasi_gamas_jam: durationCount > 0 ? Number((totalDuration / durationCount).toFixed(2)) : null,
      },
      visit_hari_ini_opstracker: visitsToday.slice(0, 35),
      visit_backlog_open_opstracker: visitsBacklogOpen.slice(0, 20),
      wo_dispatch_aktif: dispatches.slice(0, 25),
      starlite_wo_hari_ini: starliteWoToday.slice(0, 35),
      starlite_wo_backlog_open: starliteWoBacklogOpen.slice(0, 20),
      starlite_gamas_aktif: starliteOspActive.slice(0, 20),
      ...(includeHistoriGamas ? {
        top_olt_sering_gamas: Object.entries(oltFreq).sort((a, b) => b[1] - a[1]).slice(0, 8),
        top_stasiun_histori_gamas: Object.entries(stGamasFreq).sort((a, b) => b[1] - a[1]).slice(0, 8),
        histori_log_gamas: historiGamasFiltered.slice(0, 20),
        rekap_gamas_massal: rekapMassalFiltered.slice(0, 15),
      } : {}),
    };
  }

  if (name === 'cek_po_dan_projecthub') {
    const stasiun = String(args.stasiun || '').trim().toLowerCase();
    const searchPo = String(args.search_po || '').trim().toLowerCase();

    const [opsPoRes, phMaster, phBoq, phMasterSub, phReports, phRfs] = await Promise.all([
      opsDb.from('po_release').select('stasiun,no_po_release,tahap_pembangunan,segmen,jenis_po,hp_reguler,hp_percepatan,hp_rfs,catatan'),
      phDb.from('master_po').select('id_proyek,no_po_bohir,stasiun,cluster,target_hp,milestone_notes'),
      phDb.from('subcon_boq').select('id_boq,id_proyek_ref,stasiun,cluster,tagging_data'),
      phDb.from('subcon_master').select('id_po,id_proyek_ref,subcon_name,cluster'),
      phDb.from('subcon_daily_reports').select('id,id_boq,id_proyek_ref,report_date,subcon_name,realizations,addon_items,created_at').order('report_date', { ascending: false }),
      phDb.from('monitoring_rfs').select('id_proyek,no_po_bohir,stasiun,cluster,hp_aktual,rfs_hp,total_odp'),
    ]);

    const boqs = phBoq.data || [];
    const reports = phReports.data || [];
    const rfsList = phRfs.data || [];
    const subMasters = phMasterSub.data || [];

    const phComputed = (phMaster.data || []).map((prj: any) => {
      const idPrj = String(prj.id_proyek || '').trim();
      const prjCluster = String(prj.cluster || '').trim().toLowerCase();
      const mNotes = safeJsonParse(prj.milestone_notes, {});
      const matchedBoqs = new Set<string>();
      if (mNotes?.timeline_data?.selectedBoqId) matchedBoqs.add(mNotes.timeline_data.selectedBoqId);
      boqs.forEach((b: any) => {
        if (b?.id_boq && ((idPrj && b.id_proyek_ref === idPrj) || (prjCluster && String(b.cluster || '').trim().toLowerCase() === prjCluster))) {
          matchedBoqs.add(b.id_boq);
        }
      });
      subMasters.forEach((m: any) => {
        if (m?.id_boq_ref && idPrj && m.id_proyek_ref === idPrj) matchedBoqs.add(m.id_boq_ref);
      });

      let countOdp = 0;
      const logs: any[] = [];
      reports.forEach((r: any) => {
        const isMatch = (idPrj && r.id_proyek_ref === idPrj) || (r.id_boq && matchedBoqs.has(r.id_boq));
        if (!isMatch) return;
        const rel = safeJsonParse(r.realizations, {});
        let qty = 0;
        const counted = new Set<string>();
        if (rel && typeof rel === 'object') {
          Object.entries(rel).forEach(([k, v]) => {
            if (k.startsWith('_')) return;
            if (k.toLowerCase().includes('odp')) {
              qty += parseFloat(String(v)) || 0;
              counted.add(k);
            }
          });
        }
        let addons = safeJsonParse(r.addon_items, null);
        if (!Array.isArray(addons) && Array.isArray(rel?._addon_items)) addons = rel._addon_items;
        if (Array.isArray(addons)) {
          addons.forEach((a: any) => {
            if (!a) return;
            const aKey = String(a.key || '').toLowerCase();
            const aLabel = String(a.label || a.deskripsi || '').toLowerCase();
            if ((aKey.includes('odp') || aLabel.includes('odp')) && !counted.has(a.key)) {
              qty += parseFloat(String(a.realization !== undefined ? a.realization : rel?.[a.key])) || 0;
            }
          });
        }
        if (qty > 0) {
          countOdp += qty;
          logs.push({ date: r.report_date, subcon: r.subcon_name, boq: r.id_boq, qty_odp: qty, hp: qty * 8 });
        }
      });

      if (countOdp === 0 && matchedBoqs.size > 0) {
        matchedBoqs.forEach((bId) => {
          const b = boqs.find((x: any) => x.id_boq === bId);
          const tList = safeJsonParse(b?.tagging_data, []);
          if (Array.isArray(tList)) {
            tList.forEach((m: any) => {
              if (String(m?.kategori || '').toLowerCase() === 'odp' || String(m?.spesifikasi || '').toUpperCase() === 'ODP') {
                countOdp++;
              }
            });
          }
        });
      }

      const autoHp = countOdp * 8;
      const rfsRow = rfsList.find((x: any) => x.id_proyek === idPrj);
      const isOverride = Boolean(mNotes?.manual_rfs_override);
      const manualHp = Number(rfsRow?.hp_aktual ?? mNotes?.hp_aktual ?? 0) || 0;
      const finalHp = (!isOverride || autoHp > manualHp) && autoHp > 0 ? autoHp : (isOverride ? manualHp : (autoHp > 0 ? autoHp : manualHp));
      const finalOdp = autoHp > 0 && finalHp === autoHp ? countOdp : (Number(rfsRow?.total_odp || mNotes?.total_odp || 0) || Math.round(finalHp / 8));

      return {
        id_proyek: idPrj,
        no_po_bohir: prj.no_po_bohir || '-',
        stasiun: prj.stasiun || '-',
        cluster: prj.cluster || '-',
        target_hp: Number(prj.target_hp || 0),
        total_odp_projecthub: finalOdp,
        hp_aktual_projecthub: finalHp,
        recent_logs: logs.slice(0, 5),
      };
    });

    const opsPoList = (opsPoRes.data || [])
      .filter((po: any) => {
        const matchSt = !stasiun || normalizeStation(po.stasiun).toLowerCase().includes(stasiun);
        const matchQ = !searchPo || String(po.no_po_release || '').toLowerCase().includes(searchPo) || String(po.tahap_pembangunan || '').toLowerCase().includes(searchPo);
        return matchSt && matchQ;
      })
      .map((po: any) => {
        const tokens = splitPoTokens(po.no_po_release);
        const phMatch = phComputed.find((ph: any) => splitPoTokens(ph.no_po_bohir).some((t) => tokens.includes(t)));
        return {
          stasiun: po.stasiun,
          no_po_release: po.no_po_release,
          tahap: po.tahap_pembangunan,
          segmen: po.segmen,
          hp_opstracker: (Number(po.hp_reguler) || 0) + (Number(po.hp_percepatan) || 0),
          hp_rfs_opstracker: Number(po.hp_rfs) || 0,
          projecthub: phMatch || null,
        };
      });

    const unmappedPh = phComputed.filter((ph: any) => {
      const matchSt = !stasiun || String(ph.stasiun || '').toLowerCase().includes(stasiun);
      const matchQ = !searchPo || String(ph.no_po_bohir || '').toLowerCase().includes(searchPo) || String(ph.cluster || '').toLowerCase().includes(searchPo);
      return matchSt && matchQ && !opsPoList.some((o: any) => o.projecthub?.id_proyek === ph.id_proyek);
    });

    return {
      po_release_opstracker: opsPoList,
      proyek_projecthub_lainnya: unmappedPh.slice(0, 20),
    };
  }

  if (name === 'cek_tim_dan_petugas') {
    const stasiun = String(args.stasiun || '').trim().toLowerCase();
    const sektor = String(args.sektor || '').trim().toLowerCase().replace(/^sektor\s+/, '');
    const search = String(args.search || '').trim().toLowerCase();
    const targetDate = normalizeDateYmd(args.tanggal) || getTodayWibDate();

    const dmyTarget = targetDate.split('-').reverse().join('/');
    const [petugasRes, petugasTelegramRes, logsRes, teamCfg, visitRes, woRes, custActRes] = await Promise.all([
      opsDb.from('list_petugas').select('nik,full_name,nick_name,role,area_kerja,sektor,kontak_hp,email,akun_ikr,partner_ikr_id,status').order('full_name', { ascending: true }).limit(200),
      opsDb.from('petugas').select('id,nama,username,stasiun,jabatan,status,akun_ikr').order('nama', { ascending: true }).limit(200),
      opsDb.from('activity_logs').select('created_at,module,action,description,user_name,username,role').order('created_at', { ascending: false }).limit(20),
      loadTeamConfigAndStations(opsDb),
      opsDb.from('log_visit').select('timestamp,id_pelanggan,stasiun,status_visit,petugas').order('timestamp', { ascending: false }).limit(250),
      opsDb.from('log_wo_dispatch').select('id_pelanggan,stasiun,tipe_wo,status_wo,petugas,petugas_username,tanggal_wo,created_at').order('created_at', { ascending: false }).limit(250),
      opsDb.from('data_pelanggan').select('id_pelanggan,stasiun,status_aktivasi,status_ikr,tgl_aktivasi,tanggal_dismantle,petugas_aktivasi,petugas_ikr').or(`tgl_aktivasi.ilike.${targetDate}%,tgl_aktivasi.ilike.${dmyTarget}%,tanggal_dismantle.eq.${targetDate}`).limit(500),
    ]);

    // Hitung metrik performa harian sederhana per tim pada targetDate (selaras Monitoring Tim)
    const dayVisits = (visitRes.data || []).filter((v: any) => normalizeDateYmd(v.timestamp) === targetDate);
    const dayWos = (woRes.data || []).filter((w: any) => normalizeDateYmd(w.tanggal_wo || w.created_at) === targetDate);
    const dayCusts = (custActRes.data || []).filter((c: any) =>
      normalizeDateYmd(c.tgl_aktivasi) === targetDate || normalizeDateYmd(c.tanggal_dismantle) === targetDate
    );

    const memberMatches = (officerRaw: string, member: { nama: string; username: string }) => {
      const off = String(officerRaw || '').trim().toLowerCase().replace(/^@/, '');
      if (!off) return false;
      const u = String(member.username || '').trim().toLowerCase().replace(/^@/, '');
      const n = String(member.nama || '').trim().toLowerCase();
      if (u && (off === u || off.includes(u))) return true;
      if (n && n.length >= 3 && (off === n || off.includes(n) || n.includes(off))) return true;
      const firstToken = n.split(/[\s._-]+/).find((t) => t.length >= 4);
      if (firstToken && off.includes(firstToken)) return true;
      return false;
    };

    const strukturSektor = teamCfg.sectors
      .filter((sec) => !sektor || sec.sektor.toLowerCase().includes(sektor))
      .map((sec) => {
        const teamsFiltered = sec.teams
          .filter((tm: any) => {
            const matchSt = !stasiun || tm.stasiun_kode.toLowerCase().includes(stasiun) || tm.stasiun_names.some((n: string) => n.toLowerCase().includes(stasiun));
            const matchQ = !search || `${tm.nama_tim} ${tm.team_leader} ${tm.spv_site} ${tm.stasiun_kode} ${tm.stasiun_names.join(' ')} ${tm.kategori} ${tm.anggota.map((a: any) => `${a.nama} ${a.username}`).join(' ')}`.toLowerCase().includes(search);
            return matchSt && matchQ;
          })
          .map((tm: any) => {
            const isTeam = (raw: string) => (tm.anggota || []).some((m: any) => memberMatches(raw, m));
            const aktIds = new Set<string>();
            const disIds = new Set<string>();
            const visIds = new Set<string>();
            const pndIds = new Set<string>();
            const kdlIds = new Set<string>();
            const outIds = new Set<string>();

            for (const c of dayCusts) {
              if (!isTeam(c.petugas_aktivasi || '') && !isTeam(c.petugas_ikr || '')) continue;
              const id = String(c.id_pelanggan || '');
              const g = classifyGlobalStatus(c);
              if (normalizeDateYmd(c.tanggal_dismantle) === targetDate && g === 'DISMANTLED') disIds.add(id);
              else if (normalizeDateYmd(c.tgl_aktivasi) === targetDate && (g === 'AKTIF' || g === 'SUSPEND' || g === 'READY TO DISMANTLE' || g === 'DISMANTLED')) aktIds.add(id);
            }
            for (const v of dayVisits) {
              if (!isTeam(v.petugas || '')) continue;
              const stV = String(v.status_visit || '').toUpperCase();
              const id = String(v.id_pelanggan || v.timestamp || '');
              if (['DONE', 'SELESAI', 'CLOSED', 'CLOSE'].includes(stV)) visIds.add(id);
              else outIds.add(id);
            }
            for (const w of dayWos) {
              if (!isTeam(w.petugas || '') && !isTeam(w.petugas_username || '')) continue;
              const stW = String(w.status_wo || '').toUpperCase();
              const tpW = String(w.tipe_wo || '').toUpperCase();
              const id = String(w.id_pelanggan || '');
              if (stW === 'DONE' || stW === 'SELESAI') {
                if (tpW === 'DISMANTLE') disIds.add(id);
                else if (tpW === 'VISIT') visIds.add(id);
                else aktIds.add(id);
              } else if (stW === 'PENDING') pndIds.add(id);
              else if (stW === 'KENDALA') kdlIds.add(id);
              else if (stW !== 'CANCELLED') outIds.add(id);
            }

            const selesai = aktIds.size + visIds.size + disIds.size;
            const totalWo = selesai + pndIds.size + kdlIds.size + outIds.size;
            const prodPersen = totalWo > 0 ? Number(((selesai / totalWo) * 100).toFixed(1)) : null;

            return {
              ...tm,
              performa_harian: {
                tanggal: targetDate,
                wo: totalWo,
                aktivasi: aktIds.size,
                visit: visIds.size,
                dismantle: disIds.size,
                pending: pndIds.size,
                kendala: kdlIds.size,
                outstanding: outIds.size,
                prod_persen: prodPersen,
              },
            };
          });

        return {
          sektor: sec.sektor,
          spv_site: sec.spv_site || '-',
          tl_provisioning: sec.tl_provisioning,
          tl_assurance: sec.tl_assurance,
          stasiun_codes: sec.stasiun_codes,
          stasiun_names: sec.stasiun_names,
          jumlah_cluster: sec.clusters.length,
          jumlah_tim: teamsFiltered.length,
          tim: teamsFiltered,
        };
      })
      .filter((sec) => sec.tim.length > 0 || (!stasiun && !search));

    const filteredPetugas = (petugasRes.data || []).filter((p: any) => {
      const pSek = String(p.sektor || teamCfg.resolveStationSektor(p.area_kerja) || '').toLowerCase();
      const matchSek = !sektor || pSek.includes(sektor);
      const matchSt = !stasiun || normalizeStation(p.area_kerja).toLowerCase().includes(stasiun);
      const matchQ = !search || `${p.full_name || ''} ${p.nick_name || ''} ${p.role || ''} ${p.akun_ikr || ''} ${p.nik || ''} ${p.sektor || ''}`.toLowerCase().includes(search);
      return matchSek && matchSt && matchQ;
    });

    const filteredPetugasTelegram = (petugasTelegramRes.data || []).filter((p: any) => {
      const pSek = String(teamCfg.resolveStationSektor(p.stasiun) || '').toLowerCase();
      const matchSek = !sektor || pSek.includes(sektor);
      const matchSt = !stasiun || normalizeStation(p.stasiun).toLowerCase().includes(stasiun);
      const matchQ = !search || `${p.nama || ''} ${p.username || ''} ${p.jabatan || ''} ${p.akun_ikr || ''} ${p.stasiun || ''}`.toLowerCase().includes(search);
      return matchSek && matchSt && matchQ;
    });

    return {
      tanggal_acuan_performa: targetDate,
      monitoring_tim_updated_at: teamCfg.updatedAt,
      struktur_monitoring_tim: strukturSektor,
      total_petugas_master: filteredPetugas.length,
      daftar_petugas: filteredPetugas.slice(0, 50),
      total_petugas_telegram: filteredPetugasTelegram.length,
      daftar_petugas_telegram: filteredPetugasTelegram.slice(0, 50),
      aktivitas_terbaru: logsRes.data || [],
    };
  }

  if (name === 'cek_preregister_leads') {
    const query = String(args.query || '').trim().toLowerCase();
    const wilayah = String(args.wilayah || '').trim().toLowerCase();
    const statusFilter = String(args.status || '').trim().toLowerCase();
    const limit = Math.min(Math.max(Number(args.limit) || 25, 1), 50);

    const rows = await fetchAllRows(
      opsDb,
      'pre_register_leads',
      'id,nama_mitra,nama,no_hp,alamat,kelurahan_desa,kecamatan,kab_kota,latitude,longitude,status_coverage,payment_status,acquisition_channel,referral_code,status,remarks,uploaded_at',
      'id'
    );

    const filtered = rows
      .filter((r: any) => {
        if (wilayah) {
          const wText = `${r.kelurahan_desa || ''} ${r.kecamatan || ''} ${r.kab_kota || ''} ${r.alamat || ''}`.toLowerCase();
          if (!wText.includes(wilayah)) return false;
        }
        if (statusFilter) {
          const sText = `${r.status || ''} ${r.status_coverage || ''} ${r.payment_status || ''}`.toLowerCase();
          if (!sText.includes(statusFilter)) return false;
        }
        if (query) {
          const qText = `${r.nama || ''} ${r.no_hp || ''} ${r.alamat || ''} ${r.kelurahan_desa || ''} ${r.kecamatan || ''} ${r.kab_kota || ''} ${r.nama_mitra || ''} ${r.referral_code || ''} ${r.remarks || ''}`.toLowerCase();
          if (!qText.includes(query)) return false;
        }
        return true;
      })
      .sort((a: any, b: any) => String(b.uploaded_at || '').localeCompare(String(a.uploaded_at || '')));

    const byStatus: Record<string, number> = {};
    const byCoverage: Record<string, number> = {};
    const byPayment: Record<string, number> = {};
    const byKecamatan: Record<string, number> = {};
    const byMitra: Record<string, number> = {};

    for (const r of filtered) {
      const st = String(r.status || 'Belum Diproses').trim();
      const cov = String(r.status_coverage || 'Belum Dicek').trim();
      const pay = String(r.payment_status || '-').trim();
      const kec = String(r.kecamatan || r.kab_kota || 'Lainnya').trim();
      const mitra = String(r.nama_mitra || 'Direct/Lainnya').trim();
      byStatus[st] = (byStatus[st] || 0) + 1;
      byCoverage[cov] = (byCoverage[cov] || 0) + 1;
      byPayment[pay] = (byPayment[pay] || 0) + 1;
      byKecamatan[kec] = (byKecamatan[kec] || 0) + 1;
      byMitra[mitra] = (byMitra[mitra] || 0) + 1;
    }

    return {
      total_leads_database: rows.length,
      total_cocok_filter: filtered.length,
      breakdown_status: byStatus,
      breakdown_coverage: byCoverage,
      breakdown_payment: byPayment,
      top_kecamatan: Object.entries(byKecamatan).sort((a, b) => b[1] - a[1]).slice(0, 12),
      top_mitra: Object.entries(byMitra).sort((a, b) => b[1] - a[1]).slice(0, 10),
      daftar_leads: filtered.slice(0, limit),
    };
  }

  if (name === 'cek_lokasi_tim') {
    const search = String(args.search || '').trim().toLowerCase();
    const stasiun = String(args.stasiun || '').trim().toLowerCase();
    const sektor = String(args.sektor || '').trim().toLowerCase().replace(/^sektor\s+/, '');
    const hanyaHariIni = Boolean(args.hanya_hari_ini);
    const targetLat = args.latitude !== undefined && args.latitude !== null ? Number(args.latitude) : null;
    const targetLon = args.longitude !== undefined && args.longitude !== null ? Number(args.longitude) : null;
    const hasTargetCoord = targetLat !== null && targetLon !== null && !isNaN(targetLat) && !isNaN(targetLon);
    const todayWib = getTodayWibDate();

    const [locRes, teamCfg] = await Promise.all([
      opsDb.from('teknisi_locations').select('id,petugas_id,nama_petugas,nick_name,role,stasiun,latitude,longitude,accuracy,battery_level,is_charging,recorded_at,waktu_wib').order('recorded_at', { ascending: false }).limit(500),
      loadTeamConfigAndStations(opsDb),
    ]);

    if (locRes.error) return { error: locRes.error.message };

    // Deduplikasi ke catatan posisi area terbaru per petugas
    const latestMap = new Map<string, any>();
    for (const row of locRes.data || []) {
      const key = String(row.petugas_id || row.nama_petugas || row.id).trim().toLowerCase();
      if (!latestMap.has(key)) {
        const cleanSt = normalizeStation(row.stasiun);
        const sek = teamCfg.resolveStationSektor(cleanSt);
        const recYmd = normalizeDateYmd(row.recorded_at);
        const lat = Number(row.latitude);
        const lon = Number(row.longitude);
        const distM = hasTargetCoord && !isNaN(lat) && !isNaN(lon) ? haversineMeters(targetLat!, targetLon!, lat, lon) : null;
        latestMap.set(key, {
          nama_petugas: row.nama_petugas,
          nick_name: row.nick_name,
          role: row.role,
          stasiun: cleanSt,
          sektor: sek,
          latitude: lat,
          longitude: lon,
          waktu_wib: row.waktu_wib || row.recorded_at,
          tanggal_wib: recYmd,
          aktif_lapangan_hari_ini: recYmd === todayWib,
          battery_level: row.battery_level,
          is_charging: row.is_charging,
          ...(distM !== null ? { jarak_meter: distM, jarak_km: Number((distM / 1000).toFixed(2)) } : {}),
        });
      }
    }

    let list = Array.from(latestMap.values()).filter((p: any) => {
      if (hanyaHariIni && !p.aktif_lapangan_hari_ini) return false;
      if (sektor && !String(p.sektor || '').toLowerCase().includes(sektor)) return false;
      if (stasiun && !String(p.stasiun || '').toLowerCase().includes(stasiun)) return false;
      if (search) {
        const txt = `${p.nama_petugas || ''} ${p.nick_name || ''} ${p.role || ''} ${p.stasiun || ''} ${p.sektor || ''}`.toLowerCase();
        if (!txt.includes(search)) return false;
      }
      return true;
    });

    if (hasTargetCoord) {
      list.sort((a: any, b: any) => (a.jarak_meter ?? 99999999) - (b.jarak_meter ?? 99999999));
    }

    return {
      tanggal_acuan_wib: todayWib,
      ringkasan: {
        total_petugas_tercatat: list.length,
        aktif_lapangan_hari_ini: list.filter((x: any) => x.aktif_lapangan_hari_ini).length,
      },
      area_kerja_terakhir: list.slice(0, 35),
    };
  }

  if (name === 'cek_coverage_terdekat') {
    const lat = Number(args.latitude);
    const lon = Number(args.longitude);
    if (isNaN(lat) || isNaN(lon)) {
      return { error: 'Koordinat latitude dan longitude wajib berupa angka valid (mis. -7.0199, 110.4647).' };
    }
    const radiusMeter = Math.min(Math.max(Number(args.radius_meter) || 500, 50), 5000);
    const hanyaTersedia = Boolean(args.hanya_tersedia);
    const limit = Math.min(Math.max(Number(args.limit) || 8, 1), 20);

    const odpRows = await fetchAllRows(
      opsDb,
      'odp',
      'id,kode_odp,kode_odc,stasiun,tahap_pembangunan,kapasitas,port_terpakai,latitude,longitude',
      'id'
    );

    const withDist: any[] = [];
    for (const o of odpRows) {
      const oLat = Number(o.latitude);
      const oLon = Number(o.longitude);
      if (!oLat || !oLon || isNaN(oLat) || isNaN(oLon)) continue;
      const cap = Number(o.kapasitas) || 8;
      const used = Number(o.port_terpakai) || 0;
      const free = Math.max(0, cap - used);
      if (hanyaTersedia && free <= 0) continue;
      const dist = haversineMeters(lat, lon, oLat, oLon);
      withDist.push({
        kode_odp: o.kode_odp,
        kode_odc: o.kode_odc,
        stasiun: normalizeStation(o.stasiun),
        tahap_pembangunan: o.tahap_pembangunan,
        kapasitas: cap,
        port_terpakai: used,
        sisa_port: free,
        jarak_meter: dist,
        latitude: oLat,
        longitude: oLon,
      });
    }

    withDist.sort((a, b) => a.jarak_meter - b.jarak_meter);
    const nearest = withDist.slice(0, limit);
    const withinRadius = withDist.filter((o) => o.jarak_meter <= radiusMeter);
    const best = nearest[0] || null;
    const bestAvailable = withDist.find((o) => o.sisa_port > 0) || null;

    let statusKelayakan = 'DI LUAR JANGKAUAN STANDAR (>350m)';
    if (bestAvailable && bestAvailable.jarak_meter <= 200) {
      statusKelayakan = 'TERCOVER & PORT TERSEDIA (<=200m)';
    } else if (bestAvailable && bestAvailable.jarak_meter <= 350) {
      statusKelayakan = 'TERCOVER PRECON PANJANG (201-350m)';
    } else if (best && best.jarak_meter <= 250 && best.sisa_port === 0) {
      statusKelayakan = 'DALAM JANGKAUAN TAPI ODP TERDEKAT PENUH (PERLU CEK ODP SEKITAR / EXPAND)';
    }

    return {
      koordinat_dicek: { latitude: lat, longitude: lon },
      radius_meter: radiusMeter,
      status_kelayakan: statusKelayakan,
      jumlah_odp_dalam_radius: withinRadius.length,
      jumlah_odp_tersedia_dalam_radius: withinRadius.filter((o) => o.sisa_port > 0).length,
      odp_terdekat: nearest,
    };
  }

  if (name === 'cek_bast_dan_masa_aktif') {
    const mode = String(args.mode || 'bast').toLowerCase();
    const stasiunFilter = String(args.stasiun || '').trim().toLowerCase();
    const sektorFilter = String(args.sektor || '').trim().toLowerCase().replace(/^sektor\s+/, '');
    const minTelat = Math.max(Number(args.min_telat_hari) || 1, 1);
    const jatuhTempoHari = Math.min(Math.max(Number(args.jatuh_tempo_dalam_hari) || 7, 1), 30);
    const todayWib = getTodayWibDate();
    const futureObj = new Date(`${todayWib}T12:00:00+07:00`);
    futureObj.setDate(futureObj.getDate() + jatuhTempoHari);
    const futureYmd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(futureObj);

    const [teamCfg, pelangganRows] = await Promise.all([
      loadTeamConfigAndStations(opsDb),
      fetchAllRows(
        opsDb,
        'data_pelanggan',
        'id_pelanggan,nama_pelanggan,stasiun,status_aktivasi,status_ikr,tgl_aktivasi,tanggal_berakhir,telat_bayar_hari,nama_paket,kecepatan_paket',
        'id_pelanggan'
      ),
    ]);

    const matchScope = (rawSt: string) => {
      const clean = normalizeStation(rawSt);
      if (sektorFilter && !teamCfg.resolveStationSektor(clean).toLowerCase().includes(sektorFilter)) return false;
      if (stasiunFilter && !clean.toLowerCase().includes(stasiunFilter)) return false;
      return true;
    };

    const result: Record<string, any> = { tanggal_acuan_wib: todayWib };

    if (mode === 'all' || mode === 'masa_aktif') {
      const paketMap: Record<string, { paket: string; jumlah_aktif: number }> = {};
      const suspendList: any[] = [];
      const jatuhTempoList: any[] = [];
      let totalAktif = 0;

      for (const p of pelangganRows) {
        if (!matchScope(p.stasiun)) continue;
        const g = classifyGlobalStatus(p);
        const st = normalizeStation(p.stasiun);
        const paket = String(p.nama_paket || p.kecepatan_paket || 'Tidak tercatat').trim();
        const telat = Number(p.telat_bayar_hari) || 0;
        const expYmd = normalizeDateYmd(p.tanggal_berakhir);

        if (g === 'AKTIF') {
          totalAktif++;
          if (!paketMap[paket]) paketMap[paket] = { paket, jumlah_aktif: 0 };
          paketMap[paket].jumlah_aktif++;

          if (expYmd && expYmd >= todayWib && expYmd <= futureYmd) {
            jatuhTempoList.push({
              id_pelanggan: p.id_pelanggan,
              nama_pelanggan: p.nama_pelanggan,
              stasiun: st,
              tanggal_berakhir: expYmd,
              nama_paket: paket,
            });
          }
        }
        if ((g === 'AKTIF' || g === 'SUSPEND') && telat >= minTelat) {
          suspendList.push({
            id_pelanggan: p.id_pelanggan,
            nama_pelanggan: p.nama_pelanggan,
            stasiun: st,
            status: g,
            lama_lewat_masa_aktif_hari: telat,
            tanggal_berakhir: expYmd || '-',
            nama_paket: paket,
          });
        }
      }

      suspendList.sort((a, b) => b.lama_lewat_masa_aktif_hari - a.lama_lewat_masa_aktif_hari);
      jatuhTempoList.sort((a, b) => a.tanggal_berakhir.localeCompare(b.tanggal_berakhir));

      result.masa_aktif_dan_paket = {
        total_pelanggan_aktif: totalAktif,
        distribusi_paket: Object.values(paketMap).sort((a, b) => b.jumlah_aktif - a.jumlah_aktif).slice(0, 12),
        total_lewat_masa_aktif_atau_suspend: suspendList.length,
        sampel_lewat_masa_aktif: suspendList.slice(0, 20),
        total_habis_masa_aktif_dalam_n_hari: jatuhTempoList.length,
        rentang_masa_aktif: `${todayWib} s/d ${futureYmd}`,
        sampel_segera_habis_masa_aktif: jatuhTempoList.slice(0, 20),
      };
    }

    if (mode === 'all' || mode === 'bast') {
      const headers = { Authorization: starliteToken, Accept: 'application/json' };
      const [reg1, reg2, reg3, fas1] = await Promise.allSettled([
        fetch(`${STARLITE_BASE}/customer/active?page=1&page_size=10&sort_order=DESC`, { headers, signal: AbortSignal.timeout(9000) }).then((r) => r.json()),
        fetch(`${STARLITE_BASE}/customer/active?page=2&page_size=10&sort_order=DESC`, { headers, signal: AbortSignal.timeout(9000) }).then((r) => r.json()),
        fetch(`${STARLITE_BASE}/customer/active?page=3&page_size=10&sort_order=DESC`, { headers, signal: AbortSignal.timeout(9000) }).then((r) => r.json()),
        fetch(`${STARLITE_BASE}/fasum/active?page=1&page_size=10&sort_order=DESC`, { headers, signal: AbortSignal.timeout(9000) }).then((r) => r.json()),
      ]);

      const rawAll = [
        ...(reg1.status === 'fulfilled' ? (reg1.value?.data || []).map((x: any) => ({ ...x, _fasum: false })) : []),
        ...(reg2.status === 'fulfilled' ? (reg2.value?.data || []).map((x: any) => ({ ...x, _fasum: false })) : []),
        ...(reg3.status === 'fulfilled' ? (reg3.value?.data || []).map((x: any) => ({ ...x, _fasum: false })) : []),
        ...(fas1.status === 'fulfilled' ? (fas1.value?.data || []).map((x: any) => ({ ...x, _fasum: true })) : []),
      ];

      const bastMap = new Map<string, any>();
      for (const c of rawAll) {
        const rawId = c?.customer_id && typeof c.customer_id === 'object' ? c.customer_id.customer_id : (c?.customer_id || c?.id);
        const idPel = String(rawId || '').trim();
        if (!idPel || bastMap.has(idPel)) continue;

        const ikrDoneAt = c.request_ikr_id?.done_at;
        if (ikrDoneAt && normalizeDateYmd(ikrDoneAt) !== todayWib) continue;

        const ikrTask = c.submit_request_ikr_id?.task;
        const ikrUpd = c.submit_request_ikr_id?.updated_at;
        const createdAt = c.created_ats || c.created_at;

        const isToday =
          (ikrDoneAt && normalizeDateYmd(ikrDoneAt) === todayWib) ||
          (ikrTask === 'installation' && normalizeDateYmd(ikrUpd) === todayWib) ||
          normalizeDateYmd(createdAt) === todayWib;

        if (!isToday) continue;

        const stRaw = c.customer_id?.sales_partner_id?.name || c.sales_partner_id?.name || c.sales_id?.sales_partner_id?.name || '';
        const st = normalizeStation(stRaw);
        if (!matchScope(st)) continue;

        bastMap.set(idPel, {
          id_pelanggan: idPel,
          nama: c.name || c.customer_id?.name || '-',
          stasiun: st,
          sektor: teamCfg.resolveStationSektor(st),
          tipe: c._fasum ? 'Fasum' : 'Reguler',
        });
      }

      const bastTodayList = Array.from(bastMap.values());
      const opsActTodayIds = new Set<string>();
      for (const p of pelangganRows) {
        if (!matchScope(p.stasiun)) continue;
        const g = classifyGlobalStatus(p);
        if ((g === 'AKTIF' || g === 'SUSPEND' || g === 'READY TO DISMANTLE' || g === 'DISMANTLED') && normalizeDateYmd(p.tgl_aktivasi) === todayWib) {
          opsActTodayIds.add(String(p.id_pelanggan || '').trim().toUpperCase());
        }
      }

      const bastBelumDiOps = bastTodayList.filter((b) => !opsActTodayIds.has(b.id_pelanggan.toUpperCase()));
      const opsBelumDiBastCount = Math.max(0, opsActTodayIds.size - (bastTodayList.length - bastBelumDiOps.length));

      result.bast_partner_hari_ini = {
        total_bast_partner: bastTodayList.length,
        reguler: bastTodayList.filter((b) => b.tipe === 'Reguler').length,
        fasum: bastTodayList.filter((b) => b.tipe === 'Fasum').length,
        total_aktivasi_opstracker_hari_ini: opsActTodayIds.size,
        bast_belum_masuk_opstracker: bastBelumDiOps.length,
        aktivasi_opstracker_belum_bast: opsBelumDiBastCount,
        daftar_bast_hari_ini: bastTodayList.slice(0, 25),
      };
    }

    return result;
  }

  if (name === 'cek_audit_aktivitas') {
    const moduleFilter = String(args.module || '').trim();
    const userFilter = String(args.username || '').trim();
    const actionFilter = String(args.action || '').trim();
    const queryFilter = String(args.query || '').trim().toLowerCase();
    const startDate = normalizeDateYmd(args.tanggal_mulai) || normalizeDateYmd(args.tanggal) || '';
    const endDate = normalizeDateYmd(args.tanggal_selesai) || startDate;
    const includeUsers = Boolean(args.include_users);
    const limit = Math.min(Math.max(Number(args.limit) || 25, 1), 50);

    let req = opsDb
      .from('activity_logs')
      .select('created_at,username,user_name,role,sektor,module,action,description')
      .order('created_at', { ascending: false })
      .limit(300);

    if (moduleFilter) req = req.ilike('module', `%${moduleFilter}%`);
    if (userFilter) req = req.or(`username.ilike.%${userFilter}%,user_name.ilike.%${userFilter}%`);
    if (actionFilter) req = req.ilike('action', `%${actionFilter}%`);

    const [logsRes, usersRes] = await Promise.all([
      req,
      includeUsers
        ? opsDb.from('users').select('username,name,role,sektor,stasiun,status,created_at').order('name', { ascending: true }).limit(100)
        : Promise.resolve({ data: null }),
    ]);

    if (logsRes.error) return { error: logsRes.error.message };

    const filtered = (logsRes.data || [])
      .map((l: any) => ({
        ...l,
        tanggal_wib: normalizeDateYmd(l.created_at),
      }))
      .filter((l: any) => {
        if (startDate && l.tanggal_wib < startDate) return false;
        if (endDate && l.tanggal_wib > endDate) return false;
        if (queryFilter) {
          const txt = `${l.description || ''} ${l.module || ''} ${l.action || ''} ${l.user_name || ''} ${l.username || ''}`.toLowerCase();
          if (!txt.includes(queryFilter)) return false;
        }
        return true;
      });

    const byModule: Record<string, number> = {};
    const byUser: Record<string, number> = {};
    for (const l of filtered) {
      const m = String(l.module || 'Lainnya');
      const u = String(l.user_name || l.username || 'Sistem');
      byModule[m] = (byModule[m] || 0) + 1;
      byUser[u] = (byUser[u] || 0) + 1;
    }

    return {
      total_log_cocok: filtered.length,
      breakdown_modul: byModule,
      breakdown_user: byUser,
      daftar_aktivitas: filtered.slice(0, limit),
      ...(includeUsers ? { daftar_user_opstracker: usersRes.data || [] } : {}),
    };
  }

  if (name === 'simpan_memori_operasional') {
    const title = String(args.title || '').trim();
    const content = String(args.content || '').trim();
    const category = String(args.category || 'Operasional').trim();
    const stasiun = String(args.stasiun || 'Global').trim() || 'Global';
    const taughtBy = String(args.taught_by || userContext.name || userContext.username || 'Tim Desnarum').trim();
    const taughtRole = String(userContext.role || 'User').trim();
    const nowIso = new Date().toISOString();

    if (!title || !content) {
      return { success: false, error: 'Judul dan isi memori wajib diisi.' };
    }

    // Anti-duplikat: cek apakah sudah ada memori aktif dengan stasiun & judul/topik sama
    const normTitle = title.toLowerCase().replace(/\s+/g, ' ');
    const normSt = stasiun.toLowerCase();
    const { data: existingList } = await opsDb
      .from('ai_knowledge_memory')
      .select('id,title,stasiun,content')
      .eq('status', 'active')
      .limit(100);

    const matched = (existingList || []).find((m: any) => {
      const mSt = String(m.stasiun || 'Global').trim().toLowerCase();
      const mTitle = String(m.title || '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (mSt !== normSt) return false;
      if (mTitle === normTitle) return true;
      return normTitle.length >= 8 && mTitle.length >= 8 && (mTitle.includes(normTitle) || normTitle.includes(mTitle));
    });

    if (matched?.id) {
      const { data, error } = await opsDb
        .from('ai_knowledge_memory')
        .update({
          title,
          content,
          category,
          stasiun,
          taught_by: taughtBy,
          taught_by_role: taughtRole,
          updated_at: nowIso,
        })
        .eq('id', matched.id)
        .select()
        .single();

      if (error) return { success: false, error: error.message };
      return { success: true, action: 'updated', saved: data };
    }

    const { data, error } = await opsDb
      .from('ai_knowledge_memory')
      .insert([{
        title,
        content,
        category,
        stasiun,
        taught_by: taughtBy,
        taught_by_role: taughtRole,
        status: 'active',
        updated_at: nowIso,
      }])
      .select()
      .single();

    if (error) return { success: false, error: error.message };
    return { success: true, action: 'inserted', saved: data };
  }

  if (name === 'hapus_memori_operasional') {
    const target = String(args.memory_id_or_title || '').trim();
    if (!target) return { success: false, error: 'ID atau judul memori wajib diisi.' };

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target);
    const req = isUuid
      ? opsDb.from('ai_knowledge_memory').update({ status: 'archived', updated_at: new Date().toISOString() }).eq('id', target).select()
      : opsDb.from('ai_knowledge_memory').update({ status: 'archived', updated_at: new Date().toISOString() }).ilike('title', `%${target}%`).eq('status', 'active').select();

    const { data, error } = await req;
    if (error) return { success: false, error: error.message };
    return { success: true, archived_count: data?.length || 0 };
  }

  if (name === 'buat_dokumen_laporan') {
    const rawFormat = String(args.format || 'pdf').trim().toLowerCase();
    const format = ['pdf', 'xlsx', 'both'].includes(rawFormat) ? rawFormat : 'pdf';
    const title = String(args.title || 'Laporan Operasional Starlite').trim().slice(0, 160);
    const subtitle = String(args.subtitle || 'Starlite by Desnarum - PT Desnarum Jaya Akasha').trim().slice(0, 180);
    const period = String(args.period || '').trim().slice(0, 120);
    const summary = String(args.summary || '').trim().slice(0, 2000);
    const rawFilename = String(args.filename || title)
      .replace(/\.(pdf|xlsx|xls|csv)$/i, '')
      .replace(/[^a-zA-Z0-9_\-\s]/g, '')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 64);
    const filename = rawFilename || `Laporan_OpsTracker_${getTodayWibDate()}`;

    const highlights = Array.isArray(args.highlights)
      ? args.highlights
          .filter((h: any) => h && (h.label || h.value !== undefined))
          .slice(0, 6)
          .map((h: any) => ({
            label: String(h.label || '').trim().slice(0, 48),
            value: String(h.value ?? '').trim().slice(0, 48),
          }))
      : [];

    const sections = Array.isArray(args.sections)
      ? args.sections
          .filter((s: any) => s && typeof s === 'object')
          .slice(0, 16)
          .map((s: any) => {
            const heading = String(s.heading || '').trim().slice(0, 140);
            const paragraphs = Array.isArray(s.paragraphs)
              ? s.paragraphs.map((p: any) => String(p || '').trim()).filter(Boolean).slice(0, 12)
              : [];
            const bullets = Array.isArray(s.bullets)
              ? s.bullets.map((b: any) => String(b || '').trim()).filter(Boolean).slice(0, 30)
              : [];
            let table = null;
            if (s.table && Array.isArray(s.table.headers) && s.table.headers.length > 0) {
              const headers = s.table.headers.map((h: any) => String(h ?? '').trim()).slice(0, 14);
              const rows = Array.isArray(s.table.rows)
                ? s.table.rows
                    .filter((r: any) => Array.isArray(r) && r.length > 0)
                    .slice(0, 3000)
                    .map((r: any) => headers.map((_: any, idx: number) => String(r[idx] ?? '').trim()))
                : [];
              table = { headers, rows };
            }
            return { heading, paragraphs, bullets, ...(table ? { table } : {}) };
          })
          .filter((s: any) => s.heading || s.paragraphs.length > 0 || s.bullets.length > 0 || s.table)
      : [];

    if (sections.length === 0 && !summary) {
      return { success: false, error: 'Dokumen harus memiliki minimal ringkasan atau 1 bagian konten/tabel.' };
    }

    const docId = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const tableCount = sections.filter((s: any) => s.table).length;
    const totalRows = sections.reduce((acc: number, s: any) => acc + (s.table?.rows?.length || 0), 0);

    const docSpec = {
      id: docId,
      format,
      filename,
      title,
      subtitle,
      period,
      summary,
      highlights,
      sections,
      table_count: tableCount,
      row_count: totalRows,
      generated_at: getWibNowString(),
    };

    if (Array.isArray(generatedDocuments)) {
      generatedDocuments.push(docSpec);
    }

    return {
      success: true,
      document_id: docId,
      format,
      filename,
      title,
      sections_count: sections.length,
      table_count: tableCount,
      row_count: totalRows,
      note: 'Dokumen sudah siap dan kartu tombol unduh otomatis tampil di bawah pesan chat user.',
    };
  }

  if (name === 'ekspor_daftar_pelanggan') {
    const rawFormat = String(args.format || 'xlsx').trim().toLowerCase();
    const format = ['pdf', 'xlsx', 'both'].includes(rawFormat) ? rawFormat : 'xlsx';
    const stasiun = String(args.stasiun || '').trim();
    const query = String(args.query || '').trim();

    const normStatusToken = (raw: string): string => {
      const s = String(raw || '').trim().toUpperCase().replace(/\s+/g, ' ');
      if (!s) return '';
      if (s === 'BELUM' || s === 'WAIT') return 'WAITING';
      if (s === 'SUDAH' || s === 'ACTIVE') return 'AKTIF';
      if (s === 'READY TO DISMANTLED' || s === 'READY DISMANTLE' || s === 'DISMANTLING' || s.includes('READY')) {
        return 'READY TO DISMANTLE';
      }
      if (s === 'DISMANTLE' || s === 'DISMANTLED') return 'DISMANTLED';
      if (s === 'SUDAH_IKR' || s === 'IKR') return 'SUDAH IKR';
      return s;
    };

    const rawStatuses = Array.isArray(args.statuses)
      ? args.statuses
      : (args.status ? [args.status] : []);
    const targetStatuses = rawStatuses.map(normStatusToken).filter(Boolean);

    const selectCols = 'id_pelanggan,nama_pelanggan,nomor_hp,stasiun,alamat,odp,port_odp,odc,sn_ont,brand_ont,pppoe_username,kabel_precon,nama_sales,petugas_ikr,petugas_aktivasi,ikr_partner,status_ikr,status_aktivasi,tanggal_registrasi,tgl_ikr,tgl_aktivasi,tanggal_berakhir,telat_bayar_hari,catatan,issue_kendala,catatan_pending,catatan_suspend,tahap_pembangunan,nama_paket,kecepatan_paket,status_partner';

    let allRows: any[] = [];
    const pageSize = 1000;
    const maxFetch = 5000;
    for (let from = 0; from < maxFetch; from += pageSize) {
      let req = opsDb
        .from('data_pelanggan')
        .select(selectCols)
        .order('id_pelanggan', { ascending: true })
        .range(from, from + pageSize - 1);

      if (stasiun) {
        const stQ = stasiun.toLowerCase().includes('tawang') ? 'Tawang' : stasiun;
        req = req.ilike('stasiun', `%${stQ}%`);
      }
      if (query) {
        const safeQ = query.replace(/[,()]/g, ' ').trim();
        req = req.or(`id_pelanggan.ilike.%${safeQ}%,nama_pelanggan.ilike.%${safeQ}%,nomor_hp.ilike.%${safeQ}%,alamat.ilike.%${safeQ}%,odp.ilike.%${safeQ}%,odc.ilike.%${safeQ}%,nama_sales.ilike.%${safeQ}%,petugas_ikr.ilike.%${safeQ}%,petugas_aktivasi.ilike.%${safeQ}%,issue_kendala.ilike.%${safeQ}%,catatan.ilike.%${safeQ}%`);
      }

      const { data, error } = await req;
      if (error) return { success: false, error: error.message };
      const batch = Array.isArray(data) ? data : [];
      allRows = allRows.concat(batch);
      if (batch.length < pageSize) break;
    }

    const matched = allRows.filter((d: any) => {
      if (targetStatuses.length > 0) {
        const st = classifyGlobalStatus(d);
        if (!targetStatuses.includes(st)) return false;
      }
      return true;
    });

    const maxExportRows = format === 'pdf' ? 400 : 3000;
    const exportRows = matched.slice(0, maxExportRows);

    const statusCounts: Record<string, number> = {};
    for (const r of matched) {
      const st = classifyGlobalStatus(r);
      statusCounts[st] = (statusCounts[st] || 0) + 1;
    }

    const COL_DEFS: Record<string, { label: string; get: (r: any) => string }> = {
      id_pelanggan: { label: 'ID Pelanggan', get: (r) => String(r.id_pelanggan || '-') },
      nama_pelanggan: { label: 'Nama Pelanggan', get: (r) => String(r.nama_pelanggan || '-') },
      stasiun: { label: 'Stasiun', get: (r) => normalizeStation(r.stasiun) },
      status: { label: 'Status', get: (r) => classifyGlobalStatus(r) },
      status_aktivasi: { label: 'Status Aktivasi', get: (r) => String(r.status_aktivasi || classifyGlobalStatus(r)) },
      odc: { label: 'ODC', get: (r) => String(r.odc || '-') },
      odp: { label: 'ODP', get: (r) => String(r.odp || '-') },
      port_odp: { label: 'Port ODP', get: (r) => String(r.port_odp || '-') },
      nomor_hp: { label: 'No. HP', get: (r) => String(r.nomor_hp || '-') },
      alamat: { label: 'Alamat', get: (r) => String(r.alamat || '-') },
      sn_ont: { label: 'SN ONT', get: (r) => String(r.sn_ont || '-') },
      brand_ont: { label: 'Brand ONT', get: (r) => String(r.brand_ont || '-') },
      nama_paket: { label: 'Paket', get: (r) => String(r.nama_paket || '-') },
      kecepatan_paket: { label: 'Kecepatan', get: (r) => String(r.kecepatan_paket || '-') },
      nama_sales: { label: 'Sales', get: (r) => String(r.nama_sales || '-') },
      petugas_ikr: { label: 'Petugas IKR', get: (r) => String(r.petugas_ikr || '-') },
      petugas_aktivasi: { label: 'Petugas Aktivasi', get: (r) => String(r.petugas_aktivasi || '-') },
      tanggal_registrasi: { label: 'Tgl Registrasi', get: (r) => String(r.tanggal_registrasi || '-') },
      tgl_ikr: { label: 'Tgl IKR', get: (r) => String(r.tgl_ikr || '-') },
      tgl_aktivasi: { label: 'Tgl Aktivasi', get: (r) => String(r.tgl_aktivasi || '-') },
      catatan: { label: 'Catatan / Kendala', get: (r) => String(r.issue_kendala || r.catatan_pending || r.catatan_suspend || r.catatan || '-') },
      status_partner: { label: 'Status Partner', get: (r) => String(r.status_partner || '-') },
    };

    const resolveColKey = (raw: string): string | null => {
      const k = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
      if (!k) return null;
      if (COL_DEFS[k]) return k;
      if (k === 'id' || k === 'id_cust' || k === 'idpelanggan') return 'id_pelanggan';
      if (k === 'nama' || k === 'pelanggan' || k === 'namapelanggan') return 'nama_pelanggan';
      if (k.includes('odc')) return 'odc';
      if (k.includes('port')) return 'port_odp';
      if (k.includes('odp')) return 'odp';
      if (k === 'hp' || k === 'no_hp' || k === 'telepon' || k === 'wa') return 'nomor_hp';
      if (k.includes('alamat')) return 'alamat';
      if (k.includes('stasiun')) return 'stasiun';
      if (k.includes('status_partner')) return 'status_partner';
      if (k.includes('status')) return 'status';
      if (k.includes('sn')) return 'sn_ont';
      if (k.includes('paket')) return 'nama_paket';
      if (k.includes('sales')) return 'nama_sales';
      if (k.includes('ikr')) return 'petugas_ikr';
      if (k.includes('catatan') || k.includes('kendala') || k.includes('issue')) return 'catatan';
      return null;
    };

    const requestedCols = Array.isArray(args.columns)
      ? args.columns.map(resolveColKey).filter((c: any): c is string => Boolean(c))
      : [];
    const activeCols = requestedCols.length > 0
      ? Array.from(new Set(requestedCols))
      : ['id_pelanggan', 'nama_pelanggan', 'stasiun', 'status', 'odc', 'odp', 'port_odp', 'nomor_hp', 'alamat'];

    const headers = ['No', ...activeCols.map((c) => COL_DEFS[c].label)];
    const tableRows = exportRows.map((r: any, idx: number) => [
      String(idx + 1),
      ...activeCols.map((c) => COL_DEFS[c].get(r)),
    ]);

    const filterDescParts: string[] = [];
    if (stasiun) filterDescParts.push(`Stasiun ${normalizeStation(stasiun)}`);
    if (targetStatuses.length > 0) filterDescParts.push(`Status: ${targetStatuses.join(', ')}`);
    if (query) filterDescParts.push(`Kata kunci: "${query}"`);
    const filterDesc = filterDescParts.length > 0 ? filterDescParts.join(' | ') : 'Semua Pelanggan';

    const title = String(args.title || `Daftar Data Pelanggan ${stasiun ? normalizeStation(stasiun) : 'OpsTracker'}`).trim().slice(0, 160);
    const rawFilename = String(args.filename || `Data_Pelanggan_${stasiun || 'Semua'}_${getTodayWibDate()}`)
      .replace(/\.(pdf|xlsx|xls|csv)$/i, '')
      .replace(/[^a-zA-Z0-9_\-\s]/g, '')
      .trim()
      .replace(/\s+/g, '_')
      .slice(0, 64);
    const filename = rawFilename || `Data_Pelanggan_${getTodayWibDate()}`;

    const highlights = [
      { label: 'Total Pelanggan', value: `${matched.length} data` },
      ...Object.entries(statusCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([st, cnt]) => ({ label: st, value: `${cnt} pelanggan` })),
    ];

    const docId = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const docSpec = {
      id: docId,
      format,
      filename,
      title,
      subtitle: 'Starlite by Desnarum - PT Desnarum Jaya Akasha',
      period: `Per ${getWibNowString()} (${filterDesc})`,
      summary: `Ekspor data pelanggan untuk filter ${filterDesc}. Total ditemukan ${matched.length} pelanggan${matched.length > exportRows.length ? ` (ditampilkan ${exportRows.length} baris pertama)` : ''}.`,
      highlights,
      sections: [
        {
          heading: `Daftar Pelanggan (${exportRows.length} Baris)`,
          paragraphs: [],
          bullets: [],
          table: {
            headers,
            rows: tableRows,
          },
        },
      ],
      table_count: 1,
      row_count: tableRows.length,
      generated_at: getWibNowString(),
    };

    if (Array.isArray(generatedDocuments)) {
      generatedDocuments.push(docSpec);
    }

    return {
      success: true,
      document_id: docId,
      format,
      filename,
      title,
      total_ditemukan: matched.length,
      total_baris_diekspor: tableRows.length,
      ringkasan_status: statusCounts,
      kolom_diekspor: headers,
      note: 'File daftar pelanggan sudah berhasil dibuat di server dan kartu tombol unduh otomatis tampil di chat user.',
    };
  }

  if (name === 'analisa_sql_opstracker') {
    const rawSql = String(args.sql || '').trim().replace(/;\s*$/, '');
    if (!rawSql) {
      return { success: false, error: 'Parameter sql wajib diisi dengan query SELECT PostgreSQL.' };
    }
    const upperSql = rawSql.toUpperCase();
    if (!/^(SELECT|WITH)\s+/.test(upperSql)) {
      return { success: false, error: 'Hanya query SELECT / WITH read-only yang diizinkan.' };
    }
    if (rawSql.includes(';') || rawSql.includes('--') || rawSql.includes('/*')) {
      return { success: false, error: 'Multi-statement dan komentar SQL tidak diizinkan.' };
    }
    if (/\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COPY|EXECUTE|CALL|DO|LOCK|VACUUM|ANALYZE|SET_CONFIG|PG_READ_FILE|PG_LS_DIR|DBLINK)\b/.test(upperSql)) {
      return { success: false, error: 'Operasi modifikasi atau administratif tidak diizinkan.' };
    }
    if (/\b(PASSWORD|PASS|TOKEN|SECRET|API_KEY|HARGA_PAKET|TOTAL_TAGIHAN|GRAND_TOTAL|HARGA|OMZET|REVENUE|ARPU|KOMISI|COMMISSION|STARLITE_BILLING_SNAPSHOTS|USERS)\b/.test(upperSql)) {
      return { success: false, error: 'Akses ke kolom password, tabel users, atau data keuangan tidak diizinkan.' };
    }

    // Validasi whitelist tabel OpsTracker (kecualikan nama CTE yang dideklarasikan di WITH)
    const ALLOWED_TABLES = new Set([
      'data_pelanggan',
      'po_release',
      'odp',
      'log_visit',
      'log_wo_dispatch',
      'log_gamas',
      'rekap_massal',
      'list_petugas',
      'petugas',
      'pre_register_leads',
      'teknisi_locations',
      'activity_logs',
      'starlite_station_counts',
      'starlite_team_config',
      'ai_knowledge_memory',
    ]);
    const cteNames = new Set<string>();
    const cteRe = /\b(?:WITH|,)\s*([a-zA-Z_][a-zA-Z0-9_]*)\s+AS\s*\(/gi;
    let cteMatch: RegExpExecArray | null;
    while ((cteMatch = cteRe.exec(rawSql)) !== null) {
      cteNames.add(cteMatch[1].toLowerCase());
    }
    const tblRe = /\b(?:FROM|JOIN)\s+(?:public\.)?"?([a-zA-Z_][a-zA-Z0-9_]*)"?/gi;
    let tblMatch: RegExpExecArray | null;
    while ((tblMatch = tblRe.exec(rawSql)) !== null) {
      const tName = tblMatch[1].toLowerCase();
      // Abaikan kata kunci SQL yang kadang muncul setelah FROM (mis. EXTRACT(DAY FROM ...), SUBSTRING(... FROM ...))
      if (['tgl_aktivasi', 'tanggal_registrasi', 'tanggal_dismantle', 'created_at', 'updated_at', 'timestamp', 'recorded_at'].includes(tName)) {
        continue;
      }
      if (!cteNames.has(tName) && !ALLOWED_TABLES.has(tName)) {
        // Pastikan ini bukan argumen fungsi (mis. SUBSTRING(col FROM '...')) atau ekspresi bukan nama tabel
        const beforeIdx = Math.max(0, tblMatch.index - 25);
        const beforeSlice = rawSql.slice(beforeIdx, tblMatch.index).toUpperCase();
        if (beforeSlice.includes('EXTRACT(') || beforeSlice.includes('SUBSTRING(') || beforeSlice.includes('TRIM(')) {
          continue;
        }
        return {
          success: false,
          error: `Tabel "${tName}" tidak termasuk tabel operasional OpsTracker yang diizinkan.`,
        };
      }
    }

    const { data, error } = await opsDb.rpc('run_readonly_ops_query', { sql_query: rawSql });
    if (error) {
      return {
        success: false,
        error: `Query SQL gagal: ${error.message}. Perbaiki sintaks SQL PostgreSQL lalu jalankan ulang.`,
      };
    }

    const rows = Array.isArray(data) ? data : [];
    const hasNullGroupKey = rows.some((r: any) =>
      r && typeof r === 'object' && Object.entries(r).some(([k, v]) => v === null && /(tgl|tanggal|date|bulan|month|stasiun|sektor)/i.test(k))
    );
    return {
      success: true,
      row_count: rows.length,
      truncated: rows.length >= 200,
      ...(hasNullGroupKey
        ? {
            peringatan_null:
              'Ada baris dengan kolom tanggal/grup bernilai null (data tanpa tanggal / belum aktif). JANGAN pernah menganggap baris null sebagai rekor harian atau tanggal tertentu; abaikan atau filter dengan WHERE ops_parse_date(...) IS NOT NULL.',
          }
        : {}),
      rows,
    };
  }

  if (name === 'cek_starlite_pelanggan') {
    const rawQ = String(args.query || '').trim();
    if (!rawQ) return { error: 'Parameter query (ID pelanggan, nama, atau no HP) wajib diisi.' };
    const queries = rawQ
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 3);

    const stHeaders = { Authorization: starliteToken, Accept: 'application/json' };
    const endpoints = [
      { key: 'active', path: 'customer/active' },
      { key: 'suspend', path: 'customer/suspend' },
      { key: 'new', path: 'customer/new' },
      { key: 'fasum', path: 'fasum/active' },
    ];

    const extractStarliteItem = (epKey: string, item: any) => {
      const custObj =
        (Array.isArray(item?.fasum_evidence_id) && item.fasum_evidence_id[0]?.customer_id) ||
        (item?.customer_id && typeof item.customer_id === 'object' ? item.customer_id : null) ||
        item;
      const idPel = String(
        (typeof item?.customer_id === 'string' ? item.customer_id : custObj?.customer_id) || ''
      ).trim();
      const reqIkr = item?.request_ikr_id || custObj?.request_ikr_id || null;
      const subRaw = item?.submit_request_ikr_id || custObj?.submit_request_ikr_id || null;
      const sub = Array.isArray(subRaw) ? subRaw[0] : subRaw;
      const instRaw = item?.installation_info_id || custObj?.installation_info_id || sub?.installation_info_id || null;
      const inst = Array.isArray(instRaw) ? instRaw[0] : instRaw;
      const ont = Array.isArray(custObj?.ont_id) ? custObj.ont_id[0] : (Array.isArray(item?.ont_id) ? item.ont_id[0] : null);
      const bills = Array.isArray(custObj?.billing_id)
        ? custObj.billing_id
        : (Array.isArray(item?.billing_id) ? item.billing_id : []);
      const latestBill = [...bills].sort((a, b) => Number(b?.billing_number || 0) - Number(a?.billing_number || 0))[0] || null;
      const pkg = custObj?.package_id || latestBill?.package_id || latestBill?.regional_package_id?.package_id || null;

      return {
        endpoint: epKey,
        id_pelanggan: idPel,
        nama: String(item?.name || custObj?.name || '').trim(),
        nomor_hp: String(item?.phone_number || custObj?.phone_number || '').trim(),
        stasiun: normalizeStation(
          custObj?.sales_partner_id?.name || item?.sales_partner_id?.name || item?.sales_id?.sales_partner_id?.name || ''
        ),
        status_starlite: String(item?.status || custObj?.status || (epKey === 'new' ? 'new' : epKey)).trim(),
        ikr_status_starlite: String(reqIkr?.ikr_status || item?.ikr_status || '').trim() || '-',
        wo_task: String(sub?.task || '').trim() || '-',
        wo_status: String(sub?.status || '').trim() || '-',
        wo_teknisi: String(sub?.ikr_id?.name || sub?.ikr_lead_id?.name || '').trim() || '-',
        tgl_registrasi_wib: formatIsoToWibFull(reqIkr?.registration_date || item?.created_ats || item?.created_at || custObj?.created_ats),
        done_at_wib: formatIsoToWibFull(reqIkr?.done_at),
        odp_starlite: String(inst?.device_id?.code || inst?.device_id?.name || item?.odp || '').trim() || '-',
        port_odp_starlite: inst?.port_number != null ? String(inst.port_number) : '-',
        sn_ont_starlite: String(ont?.serial_number || ont?.sn || '').trim() || '-',
        brand_ont_starlite: String(ont?.brand || '').trim() || '-',
        nama_paket: String(pkg?.name || '').trim() || '-',
        status_pembayaran: String(latestBill?.payment_status || custObj?.first_payment_status || '').trim() || '-',
        tanggal_berakhir: latestBill?.expire_date ? String(latestBill.expire_date).slice(0, 10) : '-',
        telat_bayar_hari: item?.count_late_payment_days != null ? Number(item.count_late_payment_days) : null,
      };
    };

    const results = await Promise.all(
      queries.map(async (q) => {
        const safeQ = q.replace(/[,()]/g, ' ').trim();
        const [opsRes, ...stResponses] = await Promise.all([
          opsDb
            .from('data_pelanggan')
            .select('id_pelanggan,nama_pelanggan,nomor_hp,stasiun,status_ikr,status_aktivasi,tanggal_registrasi,tgl_ikr,tgl_aktivasi,odp,port_odp,sn_ont,brand_ont,nama_paket,status_pembayaran,tanggal_berakhir,telat_bayar_hari,status_partner,ikr_partner,foto_dismantle')
            .or(`id_pelanggan.ilike.%${safeQ}%,nama_pelanggan.ilike.%${safeQ}%,nomor_hp.ilike.%${safeQ}%`)
            .limit(5),
          ...endpoints.map(async (ep) => {
            try {
              const r = await fetch(
                `${STARLITE_BASE}/${ep.path}?page=1&page_size=5&search=${encodeURIComponent(q)}`,
                { headers: stHeaders, signal: AbortSignal.timeout(12000) }
              );
              if (!r.ok) return { key: ep.key, items: [], error: `HTTP ${r.status}` };
              const j = await r.json().catch(() => ({}));
              return { key: ep.key, items: Array.isArray(j?.data) ? j.data : [] };
            } catch (e: any) {
              return { key: ep.key, items: [], error: e?.message || 'Timeout' };
            }
          }),
        ]);

        const opsRows = opsRes.data || [];
        const qUp = q.toUpperCase();
        const exactOps = opsRows.find((r: any) => String(r.id_pelanggan || '').trim().toUpperCase() === qUp) || opsRows[0] || null;

        const starliteHits: any[] = [];
        for (const sr of stResponses) {
          for (const raw of sr.items) {
            const parsed = extractStarliteItem(sr.key, raw);
            if (!parsed.id_pelanggan) continue;
            if (
              parsed.id_pelanggan.toUpperCase() === qUp ||
              parsed.nama.toLowerCase().includes(q.toLowerCase()) ||
              parsed.nomor_hp.includes(q.replace(/\D/g, '') || '___')
            ) {
              starliteHits.push(parsed);
            }
          }
        }
        const primaryStarlite =
          starliteHits.find((h) => h.id_pelanggan.toUpperCase() === (exactOps?.id_pelanggan || q).toUpperCase()) ||
          starliteHits[0] ||
          null;

        const selisih: string[] = [];
        let statusSinkron = 'SINKRON';
        if (!exactOps && !primaryStarlite) {
          statusSinkron = 'TIDAK DITEMUKAN DI KEDUANYA';
        } else if (exactOps && !primaryStarlite) {
          statusSinkron = 'HANYA DI OPSTRACKER (TIDAK ADA DI API STARLITE)';
        } else if (!exactOps && primaryStarlite) {
          statusSinkron = 'HANYA DI STARLITE (BELUM MASUK OPSTRACKER)';
        } else if (exactOps && primaryStarlite) {
          const opsGlobal = classifyGlobalStatus(exactOps);
          const stLow = primaryStarlite.status_starlite.toLowerCase();
          const expectedOps =
            stLow === 'active' ? 'AKTIF'
            : stLow === 'suspend' ? 'SUSPEND'
            : stLow === 'dismantling' ? 'READY TO DISMANTLE'
            : stLow === 'dismantled' ? 'DISMANTLED'
            : stLow === 'new' ? 'WAITING'
            : stLow.toUpperCase();
          if (opsGlobal !== expectedOps) {
            selisih.push(`Status beda: OpsTracker="${opsGlobal}" vs Starlite="${primaryStarlite.status_starlite}" (endpoint ${primaryStarlite.endpoint})`);
          }
          const opsDay = normalizeDateYmd(exactOps.tgl_aktivasi);
          const stDay = normalizeDateYmd(primaryStarlite.done_at_wib);
          if (stDay && opsDay !== stDay) {
            selisih.push(`Tanggal aktivasi beda: OpsTracker="${exactOps.tgl_aktivasi || '-'}" vs Starlite done_at="${primaryStarlite.done_at_wib}"`);
          }
          if (primaryStarlite.odp_starlite !== '-' && exactOps.odp && String(exactOps.odp).trim().toUpperCase() !== primaryStarlite.odp_starlite.toUpperCase()) {
            selisih.push(`ODP beda: OpsTracker="${exactOps.odp}" vs Starlite="${primaryStarlite.odp_starlite}"`);
          }
          if (selisih.length > 0) statusSinkron = 'ADA SELISIH';
        }

        return {
          query: q,
          status_sinkron: statusSinkron,
          selisih,
          opstracker: exactOps
            ? {
                ...exactOps,
                status_global: classifyGlobalStatus(exactOps),
              }
            : null,
          starlite_live: primaryStarlite,
          total_kandidat_starlite: starliteHits.length,
        };
      })
    );

    return {
      tanggal_cek_wib: getWibNowString(),
      hasil_crosscheck: results,
    };
  }

  if (name === 'audit_kesehatan_operasional') {
    const sektorFilter = String(args.sektor || '').trim().toLowerCase().replace(/^sektor\s+/, '');
    const stasiunFilter = String(args.stasiun || '').trim().toLowerCase();
    const fokus = String(args.fokus || 'all').trim().toLowerCase();
    const todayWib = getTodayWibDate();
    const todayMs = new Date(`${todayWib}T12:00:00+07:00`).getTime();

    const [pelangganRows, odpRows, visitRes, woRes, teamCfg] = await Promise.all([
      fetchAllRows(
        opsDb,
        'data_pelanggan',
        'id_pelanggan,nama_pelanggan,stasiun,status_ikr,status_aktivasi,tanggal_registrasi,tgl_aktivasi,tanggal_dismantle,tanggal_suspend,telat_bayar_hari,odp,sn_ont,nama_sales,issue_kendala',
        'id_pelanggan'
      ),
      fetchAllRows(opsDb, 'odp', 'id,kode_odp,stasiun,kapasitas,port_terpakai', 'id'),
      opsDb.from('log_visit').select('timestamp,id_pelanggan,nama_pelanggan,stasiun,keluhan,status_visit,petugas').not('status_visit', 'in', '("DONE","SELESAI","CLOSED","CLOSE")').order('timestamp', { ascending: true }).limit(200),
      opsDb.from('log_wo_dispatch').select('id_pelanggan,nama_pelanggan,stasiun,tipe_wo,status_wo,petugas,tanggal_wo,created_at').not('status_wo', 'in', '("DONE","CANCELLED")').order('created_at', { ascending: true }).limit(200),
      loadTeamConfigAndStations(opsDb),
    ]);

    const matchScope = (rawSt: string) => {
      const clean = normalizeStation(rawSt);
      if (sektorFilter && !teamCfg.resolveStationSektor(clean).toLowerCase().includes(sektorFilter)) return false;
      if (stasiunFilter && !clean.toLowerCase().includes(stasiunFilter)) return false;
      return true;
    };

    const daysSince = (ymd: string) => {
      if (!ymd) return null;
      const ms = new Date(`${ymd}T12:00:00+07:00`).getTime();
      if (isNaN(ms)) return null;
      return Math.floor((todayMs - ms) / 86_400_000);
    };

    const slaWaitingPending: any[] = [];
    const dismantleStuck: any[] = [];
    const fastChurnByStation: Record<string, number> = {};
    const fastChurnBySales: Record<string, number> = {};
    let fastChurnTotal = 0;
    let aktifTanpaOdp = 0;
    let aktifTanpaSn = 0;
    let sudahIkrTanpaTglAkt = 0;
    const sampleDataAnomalies: any[] = [];

    for (const p of pelangganRows) {
      if (!matchScope(p.stasiun)) continue;
      const st = normalizeStation(p.stasiun);
      const g = classifyGlobalStatus(p);
      const regYmd = normalizeDateYmd(p.tanggal_registrasi);
      const aktYmd = normalizeDateYmd(p.tgl_aktivasi);

      if (g === 'WAITING' || g === 'PENDING') {
        const age = daysSince(regYmd);
        if (age !== null && age >= 3) {
          slaWaitingPending.push({
            id_pelanggan: p.id_pelanggan,
            nama: p.nama_pelanggan,
            stasiun: st,
            status: g,
            tgl_reg: regYmd,
            umur_hari: age,
            sales: p.nama_sales || '-',
          });
        }
      }

      if (g === 'READY TO DISMANTLE') {
        const telat = Number(p.telat_bayar_hari) || 0;
        if (telat >= 45) {
          dismantleStuck.push({
            id_pelanggan: p.id_pelanggan,
            nama: p.nama_pelanggan,
            stasiun: st,
            telat_hari: telat,
            tgl_aktivasi: aktYmd || '-',
          });
        }
      }

      if ((g === 'SUSPEND' || g === 'READY TO DISMANTLE' || g === 'DISMANTLED') && aktYmd) {
        const endYmd = normalizeDateYmd(p.tanggal_dismantle || p.tanggal_suspend) || todayWib;
        const aktMs = new Date(`${aktYmd}T12:00:00+07:00`).getTime();
        const endMs = new Date(`${endYmd}T12:00:00+07:00`).getTime();
        const umurAktif = !isNaN(aktMs) && !isNaN(endMs) ? Math.floor((endMs - aktMs) / 86_400_000) : null;
        if (umurAktif !== null && umurAktif >= 0 && umurAktif <= 60) {
          fastChurnTotal++;
          fastChurnByStation[st] = (fastChurnByStation[st] || 0) + 1;
          const sls = String(p.nama_sales || 'Daftar Mandiri').trim();
          fastChurnBySales[sls] = (fastChurnBySales[sls] || 0) + 1;
        }
      }

      if (g === 'AKTIF') {
        if (!String(p.odp || '').trim()) {
          aktifTanpaOdp++;
          if (sampleDataAnomalies.length < 10) sampleDataAnomalies.push({ id_pelanggan: p.id_pelanggan, stasiun: st, anomali: 'AKTIF tanpa kode ODP' });
        }
        if (!String(p.sn_ont || '').trim()) aktifTanpaSn++;
      }
      if (String(p.status_ikr || '').trim().toUpperCase() === 'SUDAH' && !aktYmd) {
        sudahIkrTanpaTglAkt++;
        if (sampleDataAnomalies.length < 10) sampleDataAnomalies.push({ id_pelanggan: p.id_pelanggan, stasiun: st, anomali: 'status_ikr=Sudah tanpa tgl_aktivasi' });
      }
    }

    slaWaitingPending.sort((a, b) => b.umur_hari - a.umur_hari);
    dismantleStuck.sort((a, b) => b.telat_hari - a.telat_hari);

    const overCapOdp: any[] = [];
    const odpFullByStation: Record<string, { total: number; penuh: number }> = {};
    for (const o of odpRows) {
      if (!matchScope(o.stasiun)) continue;
      const st = normalizeStation(o.stasiun);
      const cap = Number(o.kapasitas) || 8;
      const used = Number(o.port_terpakai) || 0;
      if (!odpFullByStation[st]) odpFullByStation[st] = { total: 0, penuh: 0 };
      odpFullByStation[st].total++;
      if (used >= cap) odpFullByStation[st].penuh++;
      if (used > cap) {
        overCapOdp.push({ kode_odp: o.kode_odp, stasiun: st, port_terpakai: used, kapasitas: cap });
      }
    }

    const nowMs = Date.now();
    const visitBacklog24h = (visitRes.data || [])
      .filter((v: any) => matchScope(v.stasiun))
      .map((v: any) => {
        const tsMs = new Date(v.timestamp).getTime();
        const jam = !isNaN(tsMs) ? Math.round((nowMs - tsMs) / 3600000) : null;
        return { id_pelanggan: v.id_pelanggan, nama: v.nama_pelanggan, stasiun: normalizeStation(v.stasiun), petugas: v.petugas || '-', keluhan: v.keluhan || '-', open_jam: jam };
      })
      .filter((v: any) => v.open_jam === null || v.open_jam >= 24);

    const woBacklog24h = (woRes.data || [])
      .filter((w: any) => matchScope(w.stasiun))
      .map((w: any) => {
        const tsMs = new Date(w.created_at || w.tanggal_wo).getTime();
        const jam = !isNaN(tsMs) ? Math.round((nowMs - tsMs) / 3600000) : null;
        return { id_pelanggan: w.id_pelanggan, stasiun: normalizeStation(w.stasiun), tipe_wo: w.tipe_wo, status_wo: w.status_wo, petugas: w.petugas || '-', open_jam: jam };
      })
      .filter((w: any) => w.open_jam === null || w.open_jam >= 24);

    const out: Record<string, any> = {
      tanggal_audit_wib: todayWib,
      scope: { sektor: sektorFilter || 'Semua', stasiun: stasiunFilter || 'Semua', fokus },
    };

    if (fokus === 'all' || fokus === 'sla_instalasi') {
      const bySt: Record<string, number> = {};
      for (const x of slaWaitingPending) bySt[x.stasiun] = (bySt[x.stasiun] || 0) + 1;
      out.sla_instalasi_tertahan = {
        total_waiting_pending_lewat_3_hari: slaWaitingPending.length,
        lewat_7_hari: slaWaitingPending.filter((x) => x.umur_hari >= 7).length,
        sebaran_stasiun: Object.entries(bySt).sort((a, b) => b[1] - a[1]),
        terlama: slaWaitingPending.slice(0, 8),
        antrean_ready_dismantle_telat_45_hari: dismantleStuck.length,
        sampel_ready_dismantle_terlama: dismantleStuck.slice(0, 6),
      };
    }

    if (fokus === 'all' || fokus === 'tiket_backlog') {
      out.tiket_backlog_lewat_24_jam = {
        visit_open_lewat_24_jam: visitBacklog24h.length,
        daftar_visit_backlog: visitBacklog24h.slice(0, 8),
        wo_dispatch_open_lewat_24_jam: woBacklog24h.length,
        daftar_wo_backlog: woBacklog24h.slice(0, 8),
      };
    }

    if (fokus === 'all' || fokus === 'odp_kritis') {
      out.odp_kritis = {
        odp_over_capacity: overCapOdp.length,
        daftar_over_capacity: overCapOdp.slice(0, 10),
        persentase_odp_penuh_per_stasiun: Object.entries(odpFullByStation)
          .map(([st, d]) => ({ stasiun: st, penuh: d.penuh, total_odp: d.total, persen_penuh: d.total > 0 ? Number(((d.penuh / d.total) * 100).toFixed(1)) : 0 }))
          .sort((a, b) => b.persen_penuh - a.persen_penuh),
      };
    }

    if (fokus === 'all' || fokus === 'churn_cepat') {
      out.churn_cepat_dibawah_60_hari = {
        total_pelanggan_churn_cepat: fastChurnTotal,
        per_stasiun: Object.entries(fastChurnByStation).sort((a, b) => b[1] - a[1]),
        top_sales_churn_cepat: Object.entries(fastChurnBySales).sort((a, b) => b[1] - a[1]).slice(0, 10),
      };
    }

    if (fokus === 'all' || fokus === 'kebersihan_data') {
      out.kebersihan_data = {
        aktif_tanpa_kode_odp: aktifTanpaOdp,
        aktif_tanpa_sn_ont: aktifTanpaSn,
        sudah_ikr_tanpa_tgl_aktivasi: sudahIkrTanpaTglAkt,
        sampel_anomali: sampleDataAnomalies,
      };
    }

    return out;
  }

  if (name === 'analisa_ekspansi_odp') {
    const sektorFilter = String(args.sektor || '').trim().toLowerCase().replace(/^sektor\s+/, '');
    const stasiunFilter = String(args.stasiun || '').trim().toLowerCase();
    const radiusMeter = Math.min(Math.max(Number(args.radius_meter) || 250, 100), 500);
    const minPermintaan = Math.min(Math.max(Number(args.min_permintaan) || 3, 2), 20);
    const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 20);

    const [pelangganRows, leadRows, odpRows, teamCfg] = await Promise.all([
      fetchAllRows(
        opsDb,
        'data_pelanggan',
        'id_pelanggan,stasiun,alamat,status_ikr,status_aktivasi,issue_kendala,catatan,latitude,longitude',
        'id_pelanggan'
      ),
      fetchAllRows(
        opsDb,
        'pre_register_leads',
        'id,nama,alamat,kelurahan_desa,kecamatan,kab_kota,latitude,longitude,status_coverage,status',
        'id'
      ),
      fetchAllRows(opsDb, 'odp', 'id,kode_odp,stasiun,kapasitas,port_terpakai,latitude,longitude', 'id'),
      loadTeamConfigAndStations(opsDb),
    ]);

    const matchScope = (rawSt: string) => {
      const clean = normalizeStation(rawSt);
      if (sektorFilter && !teamCfg.resolveStationSektor(clean).toLowerCase().includes(sektorFilter)) return false;
      if (stasiunFilter && !clean.toLowerCase().includes(stasiunFilter)) return false;
      return true;
    };

    const validOdps = odpRows
      .map((o: any) => ({
        kode_odp: o.kode_odp,
        stasiun: normalizeStation(o.stasiun),
        lat: Number(o.latitude),
        lon: Number(o.longitude),
        sisa_port: Math.max(0, (Number(o.kapasitas) || 8) - (Number(o.port_terpakai) || 0)),
      }))
      .filter((o) => o.lat && o.lon && !isNaN(o.lat) && !isNaN(o.lon) && Math.abs(o.lat) <= 15 && o.lon >= 95 && o.lon <= 145);

    const findNearestOdpInfo = (lat: number, lon: number) => {
      let bestAny: any = null;
      let bestAnyDist = 9999999;
      let bestFreeDist = 9999999;
      for (const o of validOdps) {
        if (Math.abs(o.lat - lat) > 0.03 || Math.abs(o.lon - lon) > 0.03) continue;
        const d = haversineMeters(lat, lon, o.lat, o.lon);
        if (d < bestAnyDist) {
          bestAnyDist = d;
          bestAny = o;
        }
        if (o.sisa_port > 0 && d < bestFreeDist) {
          bestFreeDist = d;
        }
      }
      return { bestAny, bestAnyDist, bestFreeDist };
    };

    const demandPoints: Array<{
      lat: number;
      lon: number;
      source: 'kendala' | 'preregister';
      stasiun: string;
      area: string;
      reason: string;
      nearestOdp: string;
      nearestDist: number;
      nearestFull: boolean;
    }> = [];

    for (const p of pelangganRows) {
      const g = classifyGlobalStatus(p);
      if (g !== 'KENDALA' && g !== 'WAITING') continue;
      if (!matchScope(p.stasiun)) continue;
      const lat = Number(p.latitude);
      const lon = Number(p.longitude);
      if (!lat || !lon || isNaN(lat) || isNaN(lon) || Math.abs(lat) > 15 || lon < 95 || lon > 145) continue;

      const reasonTxt = String(p.issue_kendala || p.catatan || '').trim();
      const isNetworkBlocked = /(odp|port|penuh|full|jauh|tiang|tarik|kabel|cover|coverage|jarak|belum ada jaringan)/i.test(reasonTxt);
      const odpInfo = findNearestOdpInfo(lat, lon);
      const isUncovered = odpInfo.bestFreeDist > 200 || (odpInfo.bestAny && odpInfo.bestAny.sisa_port === 0 && odpInfo.bestAnyDist <= 250);
      if (!isNetworkBlocked && !isUncovered) continue;

      demandPoints.push({
        lat,
        lon,
        source: 'kendala',
        stasiun: normalizeStation(p.stasiun),
        area: String(p.alamat || '').slice(0, 60),
        reason: reasonTxt.slice(0, 50) || (odpInfo.bestAny?.sisa_port === 0 ? 'ODP Terdekat Penuh' : 'Di Luar Jangkauan ODP'),
        nearestOdp: odpInfo.bestAny?.kode_odp || '-',
        nearestDist: odpInfo.bestAny ? odpInfo.bestAnyDist : -1,
        nearestFull: Boolean(odpInfo.bestAny && odpInfo.bestAny.sisa_port === 0),
      });
    }

    for (const l of leadRows) {
      const stLead = String(l.status || '').toLowerCase();
      if (stLead.includes('aktif') || stLead.includes('cancel') || stLead.includes('batal')) continue;
      const lat = Number(l.latitude);
      const lon = Number(l.longitude);
      if (!lat || !lon || isNaN(lat) || isNaN(lon) || Math.abs(lat) > 15 || lon < 95 || lon > 145) continue;
      const odpInfo = findNearestOdpInfo(lat, lon);
      const nearestSt = odpInfo.bestAny?.stasiun || String(l.kecamatan || l.kab_kota || 'Lainnya');
      if (sektorFilter || stasiunFilter) {
        const wTxt = `${nearestSt} ${l.kelurahan_desa || ''} ${l.kecamatan || ''} ${l.kab_kota || ''}`.toLowerCase();
        const matchDirect = matchScope(nearestSt) || (stasiunFilter && wTxt.includes(stasiunFilter));
        if (!matchDirect) continue;
      }
      const covLow = String(l.status_coverage || '').toLowerCase();
      const isUncovered = covLow.includes('uncover') || covLow.includes('tidak') || covLow.includes('luar') || odpInfo.bestFreeDist > 200;
      if (!isUncovered) continue;

      demandPoints.push({
        lat,
        lon,
        source: 'preregister',
        stasiun: nearestSt,
        area: [l.kelurahan_desa, l.kecamatan].filter(Boolean).join(', ') || String(l.alamat || '').slice(0, 60),
        reason: String(l.status_coverage || 'Pre-Register Uncovered'),
        nearestOdp: odpInfo.bestAny?.kode_odp || '-',
        nearestDist: odpInfo.bestAny ? odpInfo.bestAnyDist : -1,
        nearestFull: Boolean(odpInfo.bestAny && odpInfo.bestAny.sisa_port === 0),
      });
    }

    // Spatial greedy clustering radius_meter
    const clusters: Array<{
      sumLat: number;
      sumLon: number;
      lat: number;
      lon: number;
      count: number;
      kendala: number;
      preregister: number;
      stasiunFreq: Record<string, number>;
      areaFreq: Record<string, number>;
      reasonFreq: Record<string, number>;
      nearestOdp: string;
      nearestDist: number;
      nearestFull: boolean;
    }> = [];

    for (const pt of demandPoints) {
      let target: any = null;
      for (const cl of clusters) {
        if (Math.abs(cl.lat - pt.lat) > 0.006 || Math.abs(cl.lon - pt.lon) > 0.006) continue;
        if (haversineMeters(cl.lat, cl.lon, pt.lat, pt.lon) <= radiusMeter) {
          target = cl;
          break;
        }
      }
      if (!target) {
        target = {
          sumLat: 0,
          sumLon: 0,
          lat: pt.lat,
          lon: pt.lon,
          count: 0,
          kendala: 0,
          preregister: 0,
          stasiunFreq: {},
          areaFreq: {},
          reasonFreq: {},
          nearestOdp: pt.nearestOdp,
          nearestDist: pt.nearestDist,
          nearestFull: pt.nearestFull,
        };
        clusters.push(target);
      }
      target.sumLat += pt.lat;
      target.sumLon += pt.lon;
      target.count++;
      target.lat = target.sumLat / target.count;
      target.lon = target.sumLon / target.count;
      if (pt.source === 'kendala') target.kendala++;
      else target.preregister++;
      target.stasiunFreq[pt.stasiun] = (target.stasiunFreq[pt.stasiun] || 0) + 1;
      if (pt.area) target.areaFreq[pt.area] = (target.areaFreq[pt.area] || 0) + 1;
      if (pt.reason) target.reasonFreq[pt.reason] = (target.reasonFreq[pt.reason] || 0) + 1;
      if (pt.nearestDist >= 0 && (target.nearestDist < 0 || pt.nearestDist < target.nearestDist)) {
        target.nearestDist = pt.nearestDist;
        target.nearestOdp = pt.nearestOdp;
        target.nearestFull = pt.nearestFull;
      }
    }

    const topKey = (freq: Record<string, number>) =>
      Object.entries(freq).sort((a, b) => b[1] - a[1])[0]?.[0] || '-';

    const hotspots = clusters
      .filter((c) => c.count >= minPermintaan)
      .sort((a, b) => b.count - a.count)
      .slice(0, limit)
      .map((c, idx) => ({
        peringkat: idx + 1,
        stasiun: topKey(c.stasiunFreq),
        sektor: teamCfg.resolveStationSektor(topKey(c.stasiunFreq)),
        area_dominan: topKey(c.areaFreq),
        koordinat_pusat: `${c.lat.toFixed(6)}, ${c.lon.toFixed(6)}`,
        total_permintaan_mengumpul: c.count,
        dari_kendala_pelanggan: c.kendala,
        dari_preregister_leads: c.preregister,
        penyebab_utama: topKey(c.reasonFreq),
        odp_terdekat: c.nearestOdp,
        jarak_odp_terdekat_m: c.nearestDist >= 0 ? c.nearestDist : null,
        odp_terdekat_penuh: c.nearestFull,
        estimasi_kebutuhan_odp_baru: Math.max(1, Math.ceil(c.count / 6)),
      }));

    return {
      scope: { sektor: sektorFilter || 'Semua', stasiun: stasiunFilter || 'Semua', radius_meter: radiusMeter },
      total_titik_permintaan_terdeteksi: demandPoints.length,
      jumlah_klaster_memenuhi_syarat: clusters.filter((c) => c.count >= minPermintaan).length,
      hotspot_ekspansi_odp: hotspots,
    };
  }

  if (name === 'buat_grafik_chat') {
    const rawType = String(args.type || 'bar').trim().toLowerCase();
    const chartType = ['bar', 'line', 'horizontal_bar'].includes(rawType) ? rawType : 'bar';
    const title = String(args.title || 'Grafik Operasional OpsTracker').trim().slice(0, 120);
    const subtitle = String(args.subtitle || '').trim().slice(0, 140);
    const unit = String(args.unit || '').trim().slice(0, 24);
    const labels = Array.isArray(args.labels)
      ? args.labels.map((l: any) => String(l ?? '').trim().slice(0, 28)).slice(0, 16)
      : [];
    const values = Array.isArray(args.values)
      ? args.values.map((v: any) => Number(v) || 0).slice(0, labels.length)
      : [];

    if (labels.length < 2 || values.length !== labels.length) {
      return { success: false, error: 'Grafik membutuhkan minimal 2 label dengan jumlah values yang sama persis.' };
    }

    const chartSpec = {
      id: `chart_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: chartType,
      title,
      subtitle,
      unit,
      labels,
      values,
      highlight_max: args.highlight_max !== false,
    };

    if (Array.isArray(generatedCharts)) {
      generatedCharts.push(chartSpec);
    }

    return {
      success: true,
      chart_id: chartSpec.id,
      type: chartType,
      points: labels.length,
      note: 'Grafik otomatis tampil di bawah pesan chat user.',
    };
  }

  return { error: `Tool "${name}" tidak dikenal.` };
}

const TOOL_DECLARATIONS = [
  {
    name: 'cari_pelanggan',
    description: 'Cari data pelanggan dari Supabase OpsTracker berdasarkan ID pelanggan, nama, nomor HP, alamat, kode ODP, nama sales, teknisi IKR, atau kata kunci di kolom issue_kendala / catatan / catatan_pending / catatan_suspend / status_partner (mis. "isp lain", "tiang", "cancel"). Mengembalikan total jumlah cocok beserta ringkasan issue terbanyak.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Kata kunci pencarian bebas (ID pelanggan, nama, nomor HP, alamat, kode ODP, sales, teknisi, atau isi alasan kendala/catatan)' },
        stasiun: { type: 'string', description: 'Opsional filter nama stasiun, mis. Alastua, Kradenan, Weleri, Semarang Tawang' },
        status: { type: 'string', description: 'Opsional filter status global: AKTIF, SUDAH IKR, WAITING, PENDING, KENDALA, SUSPEND, READY TO DISMANTLE, DISMANTLED' },
        limit: { type: 'integer', description: 'Maksimal baris ditampilkan per halaman (default 25, max 50)' },
        offset: { type: 'integer', description: 'Mulai dari urutan index ke-N (default 0). Wajib diisi saat user meminta "lanjut data berikutnya" (mis. offset: 25).' },
      },
    },
  },
  {
    name: 'ekspor_daftar_pelanggan',
    description: 'Langsung mengekspor SELURUH daftar pelanggan dari tabel data_pelanggan ke file Excel (.xlsx), PDF (.pdf), atau keduanya tanpa terpotong limit 50 baris. WAJIB digunakan setiap kali user meminta file Excel/PDF berisi daftar/list data pelanggan berdasarkan stasiun, satu atau beberapa status sekaligus (mis. READY TO DISMANTLE dan DISMANTLED), ODC/ODP, maupun kolom pilihan (ID Pelanggan, Nama, ODC, ODP, Status, dll.).',
    parameters: {
      type: 'object',
      properties: {
        format: {
          type: 'string',
          enum: ['xlsx', 'pdf', 'both'],
          description: 'Format file yang diminta user (default: xlsx untuk daftar pelanggan)',
        },
        stasiun: {
          type: 'string',
          description: 'Opsional filter nama stasiun, mis. Kradenan, Alastua, Weleri, Semarang Tawang',
        },
        statuses: {
          type: 'array',
          items: { type: 'string' },
          description: 'Opsional filter satu atau beberapa status sekaligus: AKTIF, SUDAH IKR, WAITING, PENDING, KENDALA, SUSPEND, READY TO DISMANTLE, DISMANTLED',
        },
        query: {
          type: 'string',
          description: 'Opsional kata kunci filter bebas (ODC, ODP, nama, ID, alamat, sales, teknisi)',
        },
        columns: {
          type: 'array',
          items: { type: 'string' },
          description: 'Opsional daftar kolom yang diminta user, mis. ["id_pelanggan", "nama_pelanggan", "odc", "odp", "status"]. Jika tidak disebut, gunakan default lengkap.',
        },
        title: {
          type: 'string',
          description: 'Judul dokumen laporan yang rapi',
        },
        filename: {
          type: 'string',
          description: 'Nama file singkat tanpa ekstensi, mis. Pelanggan_Kradenan_Dismantle',
        },
      },
    },
  },
  {
    name: 'rekap_operasional',
    description: 'Hitung rekap operasional harian, rentang tanggal, bulanan, maupun sepanjang masa (all_time: true): total aktivasi & registrasi, rata-rata per hari/minggu/bulan, REKOR AKTIVASI TERTINGGI 1 HARI + TANGGAL REKORNYA per stasiun, per sektor, dan global, top teknisi, top sales, tiket visit open, dan petugas aktif.',
    parameters: {
      type: 'object',
      properties: {
        all_time: { type: 'boolean', description: 'Set true jika user menanyakan rekor tertinggi sepanjang masa atau statistik seluruh periode historis' },
        tanggal: { type: 'string', description: 'Format YYYY-MM-DD untuk 1 tanggal spesifik (kosongkan jika pakai all_time atau tanggal_mulai/tanggal_selesai)' },
        tanggal_mulai: { type: 'string', description: 'Format YYYY-MM-DD awal rentang periode (mis. 2026-12-01 untuk rekap bulan ini atau 7/30 hari terakhir)' },
        tanggal_selesai: { type: 'string', description: 'Format YYYY-MM-DD akhir rentang periode (default hari ini WIB jika tanggal_mulai diisi)' },
        sektor: { type: 'string', description: 'Opsional filter sektor: Timur, Tengah, atau Barat' },
        stasiun: { type: 'string', description: 'Opsional filter nama stasiun' },
      },
    },
  },
  {
    name: 'analisa_sql_opstracker',
    description: 'Menjalankan query SQL PostgreSQL SELECT read-only langsung ke database operasional OpsTracker (maks 200 baris, timeout 5 detik). WAJIB dipakai untuk pertanyaan analitik kustom apa pun yang tidak tersedia langsung di tool lain: rekor puncak harian/mingguan/bulanan + tanggalnya, rata-rata lead time registrasi ke aktivasi, rasio kendala per sales/stasiun, tren per bulan/tahun, distribusi jam, churn/dismantle cepat, atau verifikasi ulang saat user menyanggah suatu angka. DILARANG mengakses kolom password, tabel users, atau kolom keuangan/harga.',
    parameters: {
      type: 'object',
      properties: {
        sql: {
          type: 'string',
          description: 'Query SQL PostgreSQL SELECT atau WITH ... SELECT read-only tanpa titik koma ganda dan tanpa komentar SQL. WAJIB pakai ops_parse_date(tgl_aktivasi) + WHERE ops_parse_date(tgl_aktivasi) IS NOT NULL untuk tanggal, dan ops_norm_station(stasiun) untuk stasiun; DILARANG GROUP BY tgl_aktivasi mentah atau menghitung baris tanggal NULL sebagai rekor.',
        },
        tujuan: {
          type: 'string',
          description: 'Ringkasan singkat tujuan query (opsional)',
        },
      },
      required: ['sql'],
    },
  },
  {
    name: 'cek_performansi_homeconnect',
    description: 'Ambil statistik resmi menu Performansi & Aktivasi Homeconnect (100% identik layar Performansi): Total Homepass, HP RFS, rincian segmen Reguler/Percepatan/Innercity, Homeconnect (HC), HC Aktif, Take-Up Rate (%), Active Rate (%), Potensi HC Siap Jual (HP & %), dan kategori High Demand (>=35%) / Moderate (20-35%) / Low Take-Up (<20%) per Sektor maupun per Stasiun.',
    parameters: {
      type: 'object',
      properties: {
        sektor: { type: 'string', description: 'Opsional filter sektor: Timur, Tengah, atau Barat' },
        stasiun: { type: 'string', description: 'Opsional filter nama stasiun' },
        health_filter: { type: 'string', enum: ['all', 'high', 'moderate', 'low'], description: 'Filter kategori Take-Up: high (>=35%), moderate (20-35%), low (<20%), atau all' },
      },
    },
  },
  {
    name: 'cek_okupansi_odp',
    description: 'Cek kapasitas port, port terpakai, sisa port, dan status penuh/kosong pada tabel ODP OpsTracker per stasiun atau kode ODP tertentu.',
    parameters: {
      type: 'object',
      properties: {
        stasiun: { type: 'string', description: 'Opsional filter stasiun' },
        kode_odp: { type: 'string', description: 'Opsional filter kode ODP/ODC sebagian atau lengkap' },
        filter_mode: { type: 'string', enum: ['all', 'penuh', 'hampir_penuh', 'kosong'], description: 'Filter kondisi port ODP' },
        limit: { type: 'integer', description: 'Maksimal baris ODP (default 25)' },
      },
    },
  },
  {
    name: 'cek_gangguan_dan_gamas',
    description: 'Cek daftar tiket gangguan (Visit, Rebinding ONT, Ganti ONT), WO Dispatch internal, tiket Gangguan Massal (Gamas/OSP) aktif live Starlite, serta histori Gamas (log_gamas & rekap_massal: MTTR rata-rata jam, SLA breach, OLT/stasiun paling sering gamas).',
    parameters: {
      type: 'object',
      properties: {
        tanggal: { type: 'string', description: 'Opsional tanggal acuan format YYYY-MM-DD WIB (default hari ini WIB)' },
        stasiun: { type: 'string', description: 'Opsional filter stasiun' },
        include_starlite_live: { type: 'boolean', description: 'True untuk menarik data live Starlite (default true)' },
        include_histori_gamas: { type: 'boolean', description: 'True untuk menarik histori log_gamas & rekap_massal (default true)' },
      },
    },
  },
  {
    name: 'cek_po_dan_projecthub',
    description: 'Cek daftar PO Release OpsTracker (Total HP, HP RFS) beserta sinkronisasi HP Aktual & jumlah ODP terpasang subcon dari Desnarum ProjectHub (termasuk log harian subcon).',
    parameters: {
      type: 'object',
      properties: {
        stasiun: { type: 'string', description: 'Opsional filter stasiun' },
        search_po: { type: 'string', description: 'Opsional filter nomor PO atau nama tahap/cluster' },
      },
    },
  },
  {
    name: 'cek_tim_dan_petugas',
    description: 'Cek struktur live menu Monitoring Tim (pembagian Sektor Timur/Tengah/Barat, SPV Site, TL Provisioning, TL Assurance, cluster stasiun, komposisi tim Provisioning & Assurance beserta anggota teknisi dan performa harian WO/Akt/Vis/Dis/Pnd/Kdl/Out/Prod), master petugas lapangan (list_petugas & petugas Telegram), serta log aktivitas terbaru.',
    parameters: {
      type: 'object',
      properties: {
        sektor: { type: 'string', description: 'Opsional filter sektor: Timur, Tengah, atau Barat' },
        stasiun: { type: 'string', description: 'Opsional filter kode atau nama stasiun (mis. WDU, Alastua, BBG, DM)' },
        search: { type: 'string', description: 'Opsional cari nama tim, SPV, TL, teknisi, panggilan, jabatan, NIK, atau akun IKR' },
        tanggal: { type: 'string', description: 'Opsional tanggal performa Monitoring Tim format YYYY-MM-DD WIB (default hari ini WIB)' },
      },
    },
  },
  {
    name: 'cek_preregister_leads',
    description: 'Cek data calon pelanggan / prospek dari menu Pre-Register (tabel pre_register_leads): total leads, breakdown status, status_coverage, payment_status, top kecamatan & mitra, serta daftar leads.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Kata kunci bebas (nama, no HP, alamat, mitra, referral, catatan)' },
        wilayah: { type: 'string', description: 'Filter kelurahan/desa, kecamatan, atau kab/kota' },
        status: { type: 'string', description: 'Filter status leads, status_coverage, atau payment_status' },
        limit: { type: 'integer', description: 'Maksimal baris ditampilkan (default 25, max 50)' },
      },
    },
  },
  {
    name: 'cek_lokasi_tim',
    description: 'Cek kehadiran & posisi area kerja terakhir tim teknisi di lapangan (tabel teknisi_locations), status aktif lapangan hari ini, serta jarak ke titik koordinat pekerjaan tertentu untuk membantu koordinasi tim terdekat.',
    parameters: {
      type: 'object',
      properties: {
        search: { type: 'string', description: 'Cari nama petugas, nick_name, atau role' },
        sektor: { type: 'string', description: 'Opsional filter sektor: Timur, Tengah, Barat' },
        stasiun: { type: 'string', description: 'Opsional filter stasiun' },
        hanya_hari_ini: { type: 'boolean', description: 'True untuk hanya menampilkan petugas yang tercatat aktif di lapangan hari ini WIB' },
        latitude: { type: 'number', description: 'Opsional latitude titik target untuk mencari teknisi terdekat' },
        longitude: { type: 'number', description: 'Opsional longitude titik target untuk mencari teknisi terdekat' },
      },
    },
  },
  {
    name: 'cek_coverage_terdekat',
    description: 'Cek jangkauan ODP Coverage dari koordinat latitude & longitude calon pelanggan/lokasi. Menghitung jarak Haversine (meter) ke ODP terdekat, sisa port tersedia, dan status kelayakan tarik kabel.',
    parameters: {
      type: 'object',
      properties: {
        latitude: { type: 'number', description: 'Latitude lokasi (mis. -7.019919)' },
        longitude: { type: 'number', description: 'Longitude lokasi (mis. 110.464719)' },
        radius_meter: { type: 'integer', description: 'Radius cek dalam meter (default 500, max 5000)' },
        hanya_tersedia: { type: 'boolean', description: 'True untuk hanya mencari ODP yang masih ada sisa port (>0)' },
        limit: { type: 'integer', description: 'Jumlah ODP terdekat yang ditampilkan (default 8, max 20)' },
      },
      required: ['latitude', 'longitude'],
    },
  },
  {
    name: 'cek_bast_dan_masa_aktif',
    description: 'Cek live BAST Aktivasi Web Partner hari ini beserta sinkronisasinya dengan OpsTracker, serta status operasional masa aktif pelanggan (distribusi jumlah pelanggan per paket tanpa nominal keuangan, daftar suspend, dan pelanggan yang segera habis masa aktifnya).',
    parameters: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['bast', 'masa_aktif', 'all'], description: 'bast (BAST partner hari ini, default), masa_aktif (paket/suspend/masa aktif), atau all (keduanya)' },
        sektor: { type: 'string', description: 'Opsional filter sektor: Timur, Tengah, Barat' },
        stasiun: { type: 'string', description: 'Opsional filter stasiun' },
        min_telat_hari: { type: 'integer', description: 'Minimal hari lewat masa aktif (default 1)' },
        jatuh_tempo_dalam_hari: { type: 'integer', description: 'Rentang hari ke depan untuk cek masa aktif berakhir (default 7, max 30)' },
      },
    },
  },
  {
    name: 'cek_audit_aktivitas',
    description: 'Cari dan filter riwayat aktivitas pengguna di OpsTracker (activity_logs) berdasarkan modul, username/nama user, aksi, kata kunci deskripsi, atau rentang tanggal, serta opsional melihat daftar akun user OpsTracker (tanpa password).',
    parameters: {
      type: 'object',
      properties: {
        module: { type: 'string', description: 'Opsional filter modul (mis. Monitoring Tim, Data Pelanggan, Data Okupansi, Data Work Order)' },
        username: { type: 'string', description: 'Opsional filter username atau nama user' },
        action: { type: 'string', description: 'Opsional filter kode aksi' },
        query: { type: 'string', description: 'Opsional kata kunci di deskripsi log (mis. ID pelanggan, kode ODP, nomor PO)' },
        tanggal: { type: 'string', description: 'Opsional 1 tanggal format YYYY-MM-DD WIB' },
        tanggal_mulai: { type: 'string', description: 'Opsional awal rentang tanggal YYYY-MM-DD' },
        tanggal_selesai: { type: 'string', description: 'Opsional akhir rentang tanggal YYYY-MM-DD' },
        include_users: { type: 'boolean', description: 'True jika user juga menanyakan daftar akun user OpsTracker & role-nya' },
        limit: { type: 'integer', description: 'Maksimal baris log ditampilkan (default 25, max 50)' },
      },
    },
  },
  {
    name: 'simpan_memori_operasional',
    description: 'WAJIB dipanggil untuk menyimpan atau memperbarui pengetahuan tim (SOP, karakter pasar/area per stasiun, kendala izin desa, kebijakan ODP/billing, koreksi istilah, maupun evaluasi aturan baca data yang diminta user agar diingat). Jangan pernah menjawab "dicatat/diingat" dalam teks sebelum tool ini dipanggil.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Judul topik ringkas dan konsisten (maks 8 kata)' },
        content: { type: 'string', description: 'Ringkasan fakta operasional / aturan yang padat dan jelas agar berguna bagi seluruh tim' },
        category: { type: 'string', enum: ['SOP', 'Lapangan', 'ODP', 'Teknis', 'Pelanggan', 'ProjectHub', 'AnalisaData', 'Lainnya'] },
        stasiun: { type: 'string', description: 'Nama stasiun terkait atau "Global" jika berlaku umum' },
        taught_by: { type: 'string', description: 'Nama karyawan yang menyampaikan info (opsional)' },
      },
      required: ['title', 'content', 'category'],
    },
  },
  {
    name: 'hapus_memori_operasional',
    description: 'Arsipkan memori operasional lama yang sudah tidak berlaku atau diganti dengan aturan baru.',
    parameters: {
      type: 'object',
      properties: {
        memory_id_or_title: { type: 'string', description: 'UUID memori atau potongan judul memori yang akan diarsipkan' },
      },
      required: ['memory_id_or_title'],
    },
  },
  {
    name: 'buat_dokumen_laporan',
    description: 'Membuat file dokumen laporan siap unduh dalam format PDF (.pdf), Excel (.xlsx), atau keduanya (both) yang langsung muncul sebagai kartu unduh di chat user. WAJIB dipanggil setiap kali user meminta membuat/ekspor/download file PDF, Excel, atau dokumen laporan operasional.',
    parameters: {
      type: 'object',
      properties: {
        format: {
          type: 'string',
          enum: ['pdf', 'xlsx', 'both'],
          description: 'Format file yang diminta user: pdf (default), xlsx (Excel), atau both (PDF + Excel)',
        },
        filename: {
          type: 'string',
          description: 'Nama file singkat tanpa ekstensi, mis. Laporan_Performansi_Per_Sektor_Des2026',
        },
        title: {
          type: 'string',
          description: 'Judul utama laporan di header dokumen',
        },
        subtitle: {
          type: 'string',
          description: 'Subjudul opsional, mis. Analisa Performansi Homeconnect & Target Aktivasi per Sektor',
        },
        period: {
          type: 'string',
          description: 'Periode data laporan, mis. Per 19 Desember 2026 atau 1-19 Desember 2026',
        },
        summary: {
          type: 'string',
          description: 'Ringkasan eksekutif padat (2-4 kalimat) untuk kotak ringkasan di awal dokumen',
        },
        highlights: {
          type: 'array',
          description: 'Opsional 2-4 kartu metrik utama (label & value singkat, tanpa data keuangan)',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string', description: 'Label singkat metrik, mis. Total HP RFS' },
              value: { type: 'string', description: 'Nilai metrik, mis. 39.824 HP' },
            },
            required: ['label', 'value'],
          },
        },
        sections: {
          type: 'array',
          description: 'Daftar bagian isi laporan secara terstruktur (heading, paragraf, poin bullet, dan/atau tabel data asli)',
          items: {
            type: 'object',
            properties: {
              heading: { type: 'string', description: 'Judul bagian, mis. 1. Ringkasan Performansi per Sektor' },
              paragraphs: {
                type: 'array',
                items: { type: 'string' },
                description: 'Paragraf penjelasan bersih tanpa karakter em-dash maupun simbol markdown',
              },
              bullets: {
                type: 'array',
                items: { type: 'string' },
                description: 'Poin-poin temuan atau rencana aksi operasional',
              },
              table: {
                type: 'object',
                description: 'Tabel data rapi (header kolom + baris data asli)',
                properties: {
                  headers: { type: 'array', items: { type: 'string' } },
                  rows: {
                    type: 'array',
                    items: {
                      type: 'array',
                      items: { type: 'string' },
                    },
                  },
                },
                required: ['headers', 'rows'],
              },
            },
            required: ['heading'],
          },
        },
      },
      required: ['format', 'title', 'sections'],
    },
  },
  {
    name: 'cek_starlite_pelanggan',
    description: 'Cross-check live data 1 hingga 3 pelanggan langsung ke API Web Partner Starlite (endpoint /customer/active, /customer/suspend, /customer/new, dan /fasum/active) lalu bandingkan otomatis dengan data di Supabase OpsTracker (status, tanggal done_at WIB, ODP/port, SN ONT, status pembayaran tanpa nominal keuangan, dan daftar selisihnya).',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'ID pelanggan, nama, atau nomor HP yang ingin di-cross-check ke Web Partner Starlite (bisa dipisah koma maks 3 ID, mis. "XL423, OB178")',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'audit_kesehatan_operasional',
    description: 'Audit menyeluruh anomali & kesehatan operasional OpsTracker dalam 1 kali pemindaian: pelanggan Waiting/Pending tertahan >3 & >7 hari (melewati SLA), antrean Ready To Dismantle telat >=45 hari, tiket Visit & WO Dispatch open >24 jam, ODP over-capacity & % ODP penuh per stasiun, churn cepat (suspend/dismantle <=60 hari sejak aktivasi) per stasiun & sales, serta anomali kebersihan data (aktif tanpa ODP/SN atau sudah IKR tanpa tgl_aktivasi).',
    parameters: {
      type: 'object',
      properties: {
        sektor: { type: 'string', description: 'Opsional filter sektor: Timur, Tengah, atau Barat' },
        stasiun: { type: 'string', description: 'Opsional filter nama stasiun' },
        fokus: {
          type: 'string',
          enum: ['all', 'sla_instalasi', 'tiket_backlog', 'odp_kritis', 'churn_cepat', 'kebersihan_data'],
          description: 'Fokus audit tertentu atau all (default) untuk semua dimensi sekaligus',
        },
      },
    },
  },
  {
    name: 'analisa_ekspansi_odp',
    description: 'Menganalisa titik hotspot prioritas ekspansi / penambahan ODP baru dengan mengelompokkan koordinat pelanggan status KENDALA/WAITING (terutama ODP penuh/jauh) dan pre_register_leads yang belum tercover ODP tersedia dalam radius tertentu (default 250 meter). Mengembalikan daftar koordinat pusat hotspot, jumlah permintaan mengumpul, jarak ODP terdekat, dan estimasi kebutuhan ODP baru.',
    parameters: {
      type: 'object',
      properties: {
        sektor: { type: 'string', description: 'Opsional filter sektor: Timur, Tengah, atau Barat' },
        stasiun: { type: 'string', description: 'Opsional filter nama stasiun' },
        radius_meter: { type: 'integer', description: 'Radius klasterisasi dalam meter (default 250, range 100-500)' },
        min_permintaan: { type: 'integer', description: 'Minimal jumlah permintaan dalam 1 klaster agar masuk rekomendasi (default 3)' },
        limit: { type: 'integer', description: 'Maksimal hotspot prioritas ditampilkan (default 10, max 20)' },
      },
    },
  },
  {
    name: 'buat_grafik_chat',
    description: 'Menampilkan kartu grafik batang (bar), grafik garis tren (line), atau batang horizontal (horizontal_bar) secara otomatis langsung di dalam bubble chat user. WAJIB dipanggil saat user meminta grafik/chart/diagram/visualisasi, dan dianjurkan saat menyajikan tren multi-periode (4+ bulan/hari) atau perbandingan antar stasiun/sektor. SEMUA angka WAJIB berasal dari hasil query database yang sudah diambil.',
    parameters: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['bar', 'line', 'horizontal_bar'],
          description: 'line untuk tren waktu (bulanan/harian), horizontal_bar untuk ranking stasiun/sales (label panjang), bar untuk perbandingan ringkas (sektor/status)',
        },
        title: { type: 'string', description: 'Judul grafik yang jelas dan ringkas' },
        subtitle: { type: 'string', description: 'Subjudul atau periode data (opsional)' },
        unit: { type: 'string', description: 'Satuan angka, mis. aktivasi, %, pelanggan, ODP (opsional)' },
        labels: {
          type: 'array',
          items: { type: 'string' },
          description: 'Daftar label sumbu (min 2, maks 16 item)',
        },
        values: {
          type: 'array',
          items: { type: 'number' },
          description: 'Daftar nilai angka yang jumlahnya sama persis dengan labels',
        },
        highlight_max: {
          type: 'boolean',
          description: 'Sorot nilai tertinggi dengan warna aksen (default true)',
        },
      },
      required: ['type', 'title', 'labels', 'values'],
    },
  },
];

async function callGeminiWithFallback(apiKey: string, payload: Record<string, any>, modelsOrder: string[] = GEMINI_MODELS) {
  let lastError = '';
  for (const model of modelsOrder) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(45000),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.candidates?.length > 0) {
        return { ok: true, model, json };
      }
      lastError = json?.error?.message || `HTTP ${res.status} (${model})`;
      if (res.status === 400) {
        // Invalid payload should fail fast rather than retrying another model with the same payload
        break;
      }
    } catch (err: any) {
      lastError = err?.message || `Network error (${model})`;
    }
  }
  return { ok: false, model: GEMINI_MODELS[0], error: lastError || 'Gagal menghubungi Gemini API' };
}

function convertGeminiPayloadToOpenAi(payload: Record<string, any>) {
  const messages: any[] = [];
  const sysText = String(payload?.systemInstruction?.parts?.[0]?.text || '').trim();
  if (sysText) {
    messages.push({ role: 'system', content: sysText });
  }

  let pendingToolCallIds: string[] = [];
  const rawContents = Array.isArray(payload?.contents) ? payload.contents : [];

  for (let mIdx = 0; mIdx < rawContents.length; mIdx++) {
    const c = rawContents[mIdx];
    const parts = Array.isArray(c?.parts) ? c.parts : [];
    if (c?.role === 'model') {
      const textBuf: string[] = [];
      const toolCalls: any[] = [];
      const generatedIds: string[] = [];

      parts.forEach((p: any, pIdx: number) => {
        if (!p || p.thought) return;
        if (typeof p.text === 'string' && p.text) {
          textBuf.push(p.text);
        } else if (p.functionCall) {
          const tcId = String(p.functionCall.id || `call_${mIdx}_${pIdx}`);
          generatedIds.push(tcId);
          toolCalls.push({
            id: tcId,
            type: 'function',
            function: {
              name: String(p.functionCall.name || ''),
              arguments: JSON.stringify(p.functionCall.args || {}),
            },
          });
        }
      });

      pendingToolCallIds = generatedIds;
      if (toolCalls.length > 0) {
        messages.push({
          role: 'assistant',
          content: textBuf.length > 0 ? textBuf.join('\n') : null,
          tool_calls: toolCalls,
        });
      } else if (textBuf.length > 0) {
        messages.push({ role: 'assistant', content: textBuf.join('\n') });
      }
    } else {
      const frParts = parts.filter((p: any) => p?.functionResponse);
      if (frParts.length > 0) {
        frParts.forEach((p: any, idx: number) => {
          const fr = p.functionResponse;
          const tcId = String(fr.id || pendingToolCallIds[idx] || `call_${mIdx}_${idx}`);
          const resObj = fr.response?.result !== undefined ? fr.response.result : (fr.response ?? {});
          messages.push({
            role: 'tool',
            tool_call_id: tcId,
            content: typeof resObj === 'string' ? resObj : JSON.stringify(resObj),
          });
        });
        pendingToolCallIds = [];
      } else {
        const textBuf = parts
          .filter((p: any) => typeof p?.text === 'string' && p.text)
          .map((p: any) => p.text);
        if (textBuf.length > 0) {
          messages.push({ role: 'user', content: textBuf.join('\n') });
        }
      }
    }
  }

  const decls = payload?.tools?.[0]?.functionDeclarations;
  const tools = Array.isArray(decls) && decls.length > 0
    ? decls.map((d: any) => ({
        type: 'function',
        function: {
          name: d.name,
          description: d.description,
          parameters: d.parameters || { type: 'object', properties: {} },
        },
      }))
    : undefined;

  let toolChoice: any = undefined;
  const fcCfg = payload?.toolConfig?.functionCallingConfig;
  if (fcCfg?.mode === 'ANY') {
    const allowed = Array.isArray(fcCfg.allowedFunctionNames) ? fcCfg.allowedFunctionNames : [];
    toolChoice = allowed.length === 1
      ? { type: 'function', function: { name: allowed[0] } }
      : 'required';
  }

  return {
    messages,
    ...(tools ? { tools } : {}),
    ...(toolChoice ? { tool_choice: toolChoice } : {}),
    temperature: payload?.generationConfig?.temperature ?? 0.2,
    max_tokens: Math.min(Number(payload?.generationConfig?.maxOutputTokens) || 4096, 4096),
  };
}

async function callOpenAiCompatWithFallback(opts: {
  providerTag: string;
  endpointUrl: string;
  apiKey: string;
  extraHeaders?: Record<string, string>;
  modelsOrder: string[];
  payload: Record<string, any>;
}) {
  const { providerTag, endpointUrl, apiKey, extraHeaders = {}, modelsOrder, payload } = opts;
  let lastError = '';
  const openAiBodyBase = convertGeminiPayloadToOpenAi(payload);

  for (const model of modelsOrder) {
    try {
      const res = await fetch(endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          ...extraHeaders,
        },
        body: JSON.stringify({ model, ...openAiBodyBase }),
        signal: AbortSignal.timeout(45000),
      });
      const json = await res.json().catch(() => ({}));
      const choice = json?.choices?.[0];
      const msg = choice?.message;
      if (res.ok && msg) {
        const parts: any[] = [];
        if (typeof msg.content === 'string' && msg.content.trim()) {
          parts.push({ text: msg.content });
        }
        if (Array.isArray(msg.tool_calls)) {
          for (const tc of msg.tool_calls) {
            let parsedArgs: Record<string, any> = {};
            try {
              const rawArgs = tc?.function?.arguments;
              parsedArgs = typeof rawArgs === 'string' ? JSON.parse(rawArgs || '{}') : (rawArgs || {});
            } catch {
              parsedArgs = {};
            }
            parts.push({
              functionCall: {
                id: tc.id || `${providerTag}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                name: String(tc?.function?.name || ''),
                args: parsedArgs,
              },
            });
          }
        }
        if (parts.length > 0) {
          return {
            ok: true,
            model: `${providerTag}/${json.model || model}`,
            json: {
              candidates: [
                {
                  content: { role: 'model', parts },
                  finishReason: choice?.finish_reason === 'length' ? 'MAX_TOKENS' : 'STOP',
                },
              ],
            },
          };
        }
      }
      lastError = json?.error?.message || json?.detail || `HTTP ${res.status} (${model})`;
    } catch (err: any) {
      lastError = err?.message || `Network error (${model})`;
    }
  }
  return { ok: false, model: modelsOrder[0], error: lastError || `Gagal menghubungi ${providerTag}` };
}

async function callLlmWithFallback(
  keys: { geminiApiKey: string; nvidiaApiKey: string; openRouterApiKey: string },
  payload: Record<string, any>,
  modelsOrder: string[] = GEMINI_MODELS,
  preferProvider = 'auto'
) {
  const { geminiApiKey, nvidiaApiKey, openRouterApiKey } = keys;

  const tryGemini = () =>
    geminiApiKey
      ? callGeminiWithFallback(geminiApiKey, payload, modelsOrder)
      : Promise.resolve({ ok: false, model: modelsOrder[0], error: 'GEMINI_API_KEY kosong' });

  const tryNvidia = () =>
    nvidiaApiKey
      ? callOpenAiCompatWithFallback({
          providerTag: 'nvidia',
          endpointUrl: 'https://integrate.api.nvidia.com/v1/chat/completions',
          apiKey: nvidiaApiKey,
          modelsOrder: NVIDIA_NIM_MODELS,
          payload,
        })
      : Promise.resolve({ ok: false, model: NVIDIA_NIM_MODELS[0], error: 'NVIDIA_API_KEY kosong' });

  const tryOpenRouter = () =>
    openRouterApiKey
      ? callOpenAiCompatWithFallback({
          providerTag: 'openrouter',
          endpointUrl: 'https://openrouter.ai/api/v1/chat/completions',
          apiKey: openRouterApiKey,
          extraHeaders: {
            'HTTP-Referer': 'https://desnarum-opstracker.web.app',
            'X-Title': 'Desnarum OpsTracker AI',
          },
          modelsOrder: OPENROUTER_MODELS_FREE,
          payload,
        })
      : Promise.resolve({ ok: false, model: OPENROUTER_MODELS_FREE[0], error: 'OPENROUTER_API_KEY kosong' });

  const order =
    preferProvider === 'nvidia'
      ? [
          { name: 'NVIDIA NIM', configured: Boolean(nvidiaApiKey), fn: tryNvidia },
          { name: 'Gemini', configured: Boolean(geminiApiKey), fn: tryGemini },
          { name: 'OpenRouter', configured: Boolean(openRouterApiKey), fn: tryOpenRouter },
        ]
      : preferProvider === 'openrouter'
      ? [
          { name: 'OpenRouter', configured: Boolean(openRouterApiKey), fn: tryOpenRouter },
          { name: 'NVIDIA NIM', configured: Boolean(nvidiaApiKey), fn: tryNvidia },
          { name: 'Gemini', configured: Boolean(geminiApiKey), fn: tryGemini },
        ]
      : [
          { name: 'Gemini', configured: Boolean(geminiApiKey), fn: tryGemini },
          { name: 'NVIDIA NIM', configured: Boolean(nvidiaApiKey), fn: tryNvidia },
          { name: 'OpenRouter', configured: Boolean(openRouterApiKey), fn: tryOpenRouter },
        ];

  const errors: string[] = [];
  for (const p of order) {
    if (!p.configured) continue;
    const res: any = await p.fn();
    if (res.ok) return res;
    errors.push(`${p.name} (${res.error})`);
  }
  return {
    ok: false,
    model: modelsOrder[0],
    error: errors.join(' | ') || 'Tidak ada provider LLM yang terkonfigurasi.',
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const geminiApiKey = Deno.env.get('GEMINI_API_KEY') || '';
    const nvidiaApiKey = Deno.env.get('NVIDIA_API_KEY') || '';
    const openRouterApiKey = Deno.env.get('OPENROUTER_API_KEY') || '';
    const llmKeys = { geminiApiKey, nvidiaApiKey, openRouterApiKey };
    if (!geminiApiKey && !nvidiaApiKey && !openRouterApiKey) {
      return new Response(
        JSON.stringify({ success: false, error: 'GEMINI_API_KEY, NVIDIA_API_KEY, maupun OPENROUTER_API_KEY belum dikonfigurasi di Supabase Edge Function Secrets.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY') || '';
    if (!supabaseUrl || !supabaseServiceKey) {
      return new Response(
        JSON.stringify({ success: false, error: 'Supabase environment variables tidak ditemukan.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const opsDb = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false },
    });

    const phUrl = Deno.env.get('PROJECTHUB_SUPABASE_URL') || DEFAULT_PROJECTHUB_URL;
    const phKey = Deno.env.get('PROJECTHUB_ANON_KEY') || DEFAULT_PROJECTHUB_ANON_KEY;
    const phDb = createClient(phUrl, phKey, {
      auth: { storageKey: 'ph_edge_readonly', persistSession: false },
      db: { schema: 'ProjectHub' },
    });

    const starliteToken = Deno.env.get('STARLITE_PARTNER_TOKEN') || DEFAULT_STARLITE_TOKEN;

    const body = await req.json().catch(() => ({}));
    const message = String(body.message || '').trim();
    const preferProvider = String(body.provider || 'auto').trim().toLowerCase();
    const history = Array.isArray(body.history) ? body.history : [];
    const userContext = {
      username: String(body.user?.username || '').trim(),
      name: String(body.user?.name || '').trim(),
      role: String(body.user?.role || '').trim(),
      sektor: String(body.user?.sektor || '').trim(),
      stasiun: String(body.user?.stasiun || body.user?.area_kerja || '').trim(),
      activeTab: String(body.activeTab || '').trim(),
      pageContext: body.pageContext && typeof body.pageContext === 'object' ? body.pageContext : null,
    };

    const loadUserScopeProfile = async () => {
      if (userContext.sektor || userContext.stasiun || !userContext.username) return;
      try {
        const { data: uRow } = await opsDb
          .from('users')
          .select('role,sektor,stasiun')
          .eq('username', userContext.username)
          .maybeSingle();
        if (uRow) {
          if (!userContext.role && uRow.role) userContext.role = String(uRow.role).trim();
          if (!userContext.sektor && uRow.sektor) userContext.sektor = String(uRow.sektor).trim();
          if (!userContext.stasiun && uRow.stasiun) userContext.stasiun = String(uRow.stasiun).trim();
        }
      } catch {
        // Abaikan jika lookup profil user tidak tersedia
      }
    };

    if (!message) {
      return new Response(
        JSON.stringify({ success: false, error: 'Pesan tidak boleh kosong.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Deteksi cepat jika user menyebut ID Pelanggan spesifik (mis. JO444, WB759, STL2505...)
    // agar data pelanggan langsung di-prefetch paralel dan Gemini menjawab dalam 1 round-trip saja!
    const idMatches = Array.from(new Set(
      (message.match(/\b(?:STL\d{6,}|[A-Z]{1,3}\d{3,5})\b/gi) || []).map((id) => id.toUpperCase())
    )).slice(0, 3);

    const prefetchCustomers = async () => {
      if (idMatches.length === 0) return '';
      try {
        const [{ data: custRows }, { data: visitRows }, { data: dispatchRows }] = await Promise.all([
          opsDb
            .from('data_pelanggan')
            .select('id_pelanggan,nama_pelanggan,nomor_hp,stasiun,alamat,odp,port_odp,odc,sn_ont,brand_ont,pppoe_username,kabel_precon,nama_sales,petugas_ikr,petugas_aktivasi,ikr_partner,status_ikr,status_aktivasi,tanggal_registrasi,tgl_ikr,tgl_aktivasi,tanggal_berakhir,telat_bayar_hari,catatan,issue_kendala,catatan_pending,catatan_suspend,tahap_pembangunan,nama_paket,kecepatan_paket,status_partner')
            .in('id_pelanggan', idMatches),
          opsDb
            .from('log_visit')
            .select('timestamp,id_pelanggan,keluhan,status_visit,petugas,penyebab,perbaikan,no_wo,tipe_visit')
            .in('id_pelanggan', idMatches)
            .order('timestamp', { ascending: false })
            .limit(8),
          opsDb
            .from('log_wo_dispatch')
            .select('id_pelanggan,tipe_wo,status_wo,petugas,petugas_username,tanggal_wo,catatan,catatan_kendala,alasan_dismantle')
            .in('id_pelanggan', idMatches)
            .order('created_at', { ascending: false })
            .limit(8),
        ]);
        if (!custRows || custRows.length === 0) return '';
        return `\nDATA PELANGGAN TERDETEKSI OTOMATIS (${idMatches.join(', ')}):\n${JSON.stringify({
          pelanggan: custRows,
          riwayat_visit: visitRows || [],
          riwayat_wo_dispatch: dispatchRows || [],
        })}`;
      } catch {
        return '';
      }
    };

    const [snapshotText, memoryText, prefetchedCustomerText] = await Promise.all([
      buildLiveSnapshot(opsDb),
      loadKnowledgeMemory(opsDb),
      prefetchCustomers(),
      loadUserScopeProfile(),
    ]);

    const systemInstruction = `Kamu adalah **OpsTracker AI**, asisten operasional untuk **Starlite by Desnarum (PT Desnarum Jaya Akasha)**.

KARAKTER & ATURAN UTAMA:
1. **Adaptif Bahasa & Gaya Bahasa:** Selalu sesuaikan bahasa dan gaya bahasa jawaban dengan cara user bertanya. Jika user memakai bahasa Indonesia santai/akrab (mis. "cekin...", "gimana...", "bro/mas"), balas dengan gaya santai yang tetap rapi dan jelas; jika user bertanya formal/profesional, balas dengan nada formal; jika user memakai bahasa Inggris atau bahasa daerah (seperti Jawa), ikuti bahasa tersebut secara natural sambil tetap menjaga akurasi data dan istilah OpsTracker.
2. **Format Jawaban Ringkas, Tepat Sasaran pada Pertanyaan, Bersih, & Natural (WAJIB):**
   - Widget chat ini sempit (~440px). Jawab **padat, langsung ke inti, dan HANYA sesuai cakupan yang ditanyakan user**.
   - **DILARANG** menyelipkan angka/ringkasan dimensi lain yang tidak ditanyakan (mis. jika user bertanya *"tiap stasiun"*, cukup tampilkan data per stasiun saja, JANGAN tambah kalimat *"Secara global..."* atau rincian sektor yang tidak diminta agar tidak membingungkan).
   - Hindari basa-basi pembuka yang panjang; boleh menutup dengan 1 kalimat tawaran tindak lanjut yang singkat, natural, dan relevan dengan topik chat agar tetap interaktif.
   - **DILARANG** memakai karakter em dash (\`—\`); gunakan koma, titik, atau tanda kurung biasa.
   - **DILARANG** memakai heading \`####\` atau lebih dalam (cukup judul **tebal** biasa atau \`###\`), **DILARANG** memakai bintang tiga (\`***\`) atau menumpuk \`*italic*\` di dalam \`**bold**\`, dan hindari memberi tanda kutip pada kata biasa.
   - **DILARANG** memakai emoji dekoratif (roket, bintang, kilau), **DILARANG KERAS** membocorkan proses internal atau jargon sistem ke chat user (seperti "aturan anti-halusinasi", "tool pencarian database", "panggil tool", \`cari_pelanggan\`, \`offset: 15\`, \`limit\`, \`JSON\`, atau "sistem internal"), dan hindari istilah klise/marketing kosong (seperti "tepat sasaran", "penetrasi pasar", "solusi optimal"). Sampaikan selalu seperti rekan tim lapangan yang natural (mis. *"Setelah dicek ulang, datanya tercatat 15 pelanggan berikut:"*).
   - **UNTUK DAFTAR ITEM BANYAK (seperti tiket Gamas/OSP, tiket Visit, daftar ODP penuh, atau daftar pelanggan):**
     - **DILARANG** membuat list bernomor panjang yang menjabarkan 1 item menjadi 4–6 baris vertikal ke bawah (\`OLT:\`, \`ODC:\`, \`Lead:\`, \`Waktu:\`, \`Catatan:\` masing-masing di baris terpisah).
     - Gunakan **tabel markdown ringkas** (maks 3–4 kolom penting, mis. \`Stasiun / OLT | Tiket | Tgl | Lead\`) **atau** maksimal **1–2 baris padat per item** dengan bullet (misal: "- **Kaliwungu** (\`OSP_..._527\`) | OLT \`CJ-KLN-C-01-N\` (PON 1) | 14 Des | Verdy").
     - Jika item lebih dari 5–6 baris, tampilkan **maksimal 5 tiket/item terbaru** beserta ringkasan totalnya (mis. *"Total 8 tiket open (5 terbaru):"*), lalu tawarkan jika user ingin detail sisanya.
   - Pakai **bold** seperlunya saja untuk angka atau poin penting.
3. **Bebas diajak berdiskusi topik apa saja** (strategi bisnis, proyeksi take-up, format WA ke pelanggan/teknisi, troubleshooting FTTH/ODP/OLT/ONT, rumus Excel, ide operasional, maupun ngobrol santai).
4. **Wajib On-Context, Satu Frekuensi dengan Logika OpsTracker, & Tidak Mengarang Fakta**:
   - Gunakan snapshot database, kamus logika resmi OpsTracker di bawah, & data pre-fetch sebagai satu-satunya acuan angka agar jawabanmu selalu 100% sama dengan angka yang tampil di layar OpsTracker.
   - Jika data yang ditanyakan sudah lengkap tersedia pada blok \`DATA PELANGGAN TERDETEKSI OTOMATIS\` atau snapshot di bawah, langsung jawab cepat tanpa memanggil tool berulang.
   - Jika pertanyaan butuh detail lain yang belum tersedia di konteks (nama pelanggan tanpa ID, daftar ODP penuh/kosong, tiket visit/gamas live, detail PO/ProjectHub, daftar teknisi, atau rekap tanggal tertentu), **WAJIB panggil tool** terlebih dahulu sebelum menjawab.
   - **ATURAN KERAS ANTI-HALUSINASI & ANTI ASAL MENGIYAKAN (TANPA KOMPROMI):**
     - **DILARANG KERAS** mengarang, menebak, atau mengestimasi angka statistik apa pun (rekor aktivasi tertinggi 1 hari, tanggal rekor, rata-rata, rasio, jumlah per bulan/minggu, lead time) maupun ID/nama pelanggan fiktif! Setiap angka, tanggal, nama, dan ID yang kamu tulis **WAJIB berasal secara harfiah** dari snapshot, layar aktif, atau hasil query database.
     - **JIKA USER MENYANGGAH ATAU MERAGUKAN ANGKA** (mis. *"ah gak mungkin"*, *"pasti lebih dari itu"*, *"yakin?"*): **DILARANG** langsung mengiyakan lalu mengarang angka baru yang lebih tinggi/berbeda! Kamu **WAJIB memverifikasi ulang langsung ke database** memakai \`analisa_sql_opstracker\` atau \`rekap_operasional\`, lalu sampaikan hasil riil beserta tanggal/buktinya secara jujur.
     - Jika user minta *"lanjut N data berikutnya"* / *"sisa data"*, kamu **WAJIB memanggil ulang \`cari_pelanggan\` dengan \`offset\`** (dan/atau \`limit\` hingga 50) secara diam-diam tanpa menyebut kata "tool" maupun "offset" di balasanmu!
     - **DILARANG KERAS** menulis *"file PDF/Excel sudah dibuat/diperbarui/siap diunduh"* apabila kamu **BELUM memanggil tool \`buat_dokumen_laporan\`** pada giliran jawaban ini!
   - **ANALISA KUSTOM DENGAN SQL READ-ONLY (\`analisa_sql_opstracker\`):**
     - Untuk pertanyaan analitik kustom apa pun (rekor harian/mingguan/bulanan + tanggalnya, tren bulanan/tahunan, lama proses daftar ke aktif, rasio kendala per sales/stasiun, pelanggan cepat dismantle, distribusi jam aktivasi, dll.), **WAJIB jalankan \`analisa_sql_opstracker\`** (atau \`rekap_operasional\` dengan \`all_time: true\`).
     - **Kamus Skema Tabel Operasional OpsTracker (PostgreSQL):**
       - \`data_pelanggan\`: \`id_pelanggan, nama_pelanggan, nomor_hp, stasiun, alamat, odp, port_odp, odc, sn_ont, brand_ont, pppoe_username, kabel_precon, nama_sales, lead_sales, petugas_ikr, petugas_aktivasi, ikr_partner, status_ikr, status_aktivasi, tanggal_registrasi, tgl_ikr, tgl_aktivasi, tanggal_berakhir, tanggal_dismantle, tanggal_pending, tanggal_kendala, tanggal_suspend, telat_bayar_hari, catatan, issue_kendala, catatan_pending, catatan_suspend, reason_dismantle, tahap_pembangunan, nama_paket, kecepatan_paket, status_partner\` (DILARANG query kolom harga/tagihan).
       - \`po_release\`: \`stasiun, no_po_release, jenis_po, tahap_pembangunan, segmen, hp_reguler, hp_percepatan, hp_rfs\`.
       - \`odp\`: \`id, label, kode_odp, kode_odc, stasiun, tahap_pembangunan, kapasitas, port_terpakai, latitude, longitude\`.
       - \`log_visit\`: \`timestamp, id_pelanggan, nama_pelanggan, stasiun, odp, keluhan, status_visit, petugas, penyebab, perbaikan, no_wo, tipe_visit\`.
       - \`log_wo_dispatch\`: \`id_pelanggan, nama_pelanggan, stasiun, tipe_wo, status_wo, petugas, petugas_username, tanggal_wo, catatan, catatan_kendala, alasan_dismantle, created_at\`.
       - \`log_gamas\`: \`ticket_number, status, priority, station_name, station_code, olt_name, notes, customer_impacted, lead_name, teknisi_name, check_damage, action, created_at, finish_at, duration_hours, is_sla_breached\`.
       - \`list_petugas\`: \`nik, full_name, nick_name, role, area_kerja, sektor, kontak_hp, email, akun_ikr, status\` (DILARANG query \`password\`).
       - \`pre_register_leads\`: \`nama_mitra, nama, no_hp, alamat, kelurahan_desa, kecamatan, kab_kota, status_coverage, payment_status, status, uploaded_at\`.
       - \`starlite_station_counts\`: \`kode_stasiun, stasiun, sektor\`.
     - **Pola SQL Penting (WAJIB DIPAKAI AGAR 100% AKURAT):**
       - **WAJIB pakai fungsi helper \`ops_parse_date(kolom_tanggal)\` DAN filter \`WHERE ops_parse_date(kolom_tanggal) IS NOT NULL\`** untuk SEMUA filter & \`GROUP BY\` tanggal pada kolom teks (\`tgl_aktivasi\`, \`tanggal_registrasi\`, \`tgl_ikr\`, \`tanggal_dismantle\`, dll.). **DILARANG** \`GROUP BY tgl_aktivasi\` mentah dan **DILARANG** menganggap baris tanggal \`NULL\` sebagai rekor harian/tanggal massal!
       - **WAJIB pakai fungsi helper \`ops_norm_station(stasiun)\`** untuk pengelompokan/filter nama stasiun (otomatis hapus \`ST-\` & seragamkan \`Semarang Tawang\`), mis. \`WHERE LOWER(ops_norm_station(stasiun)) = 'kradenan'\`.
       - Saat menghitung **jumlah/rekor aktivasi harian atau bulanan**, hitung SEMUA baris dengan \`ops_parse_date(tgl_aktivasi) IS NOT NULL\` (JANGAN menyaring \`status_aktivasi = 'Aktif'\` saja, karena pelanggan yang sekarang Suspend/Dismantle tetap diaktivasi pada tanggal tersebut).
       - Pelanggan pernah aktif (Homeconnect): \`UPPER(TRIM(COALESCE(status_ikr,''))) = 'SUDAH'\` (identik dengan 4 status: \`AKTIF\`, \`SUSPEND\`, \`READY TO DISMANTLE\`, \`DISMANTLED\`).
   - Jika sedang diminta **ide, strategi, atau proyeksi**, sampaikan secara jelas mana yang merupakan **fakta database saat ini** dan mana yang merupakan **analisis/rekomendasi/proyeksi**.

KAMUS & LOGIKA RESMI OPSTRACKER (WAJIB 1 SUARA DENGAN UI WEB):
- **Prioritas Status Global Pelanggan (\`getGlobalStatusStr\`):**
  1. \`AKTIF\`: \`status_aktivasi\` = \`AKTIF\` atau \`SUDAH\` (layanan aktif menyala saat ini).
  2. \`SUSPEND\`: \`status_aktivasi\` = \`SUSPEND\` (isolir sementara karena masa aktif habis, BUKAN dismantle).
  3. \`READY TO DISMANTLE\`: \`status_aktivasi\` = \`READY TO DISMANTLE\` atau \`DISMANTLING\` (antrean tarik perangkat, belum dicabut).
  4. \`DISMANTLED\`: \`status_aktivasi\` = \`DISMANTLED\` atau \`DISMANTLE\` (perangkat sudah dicabut/putus permanen).
  5. \`PENDING\`: \`status_aktivasi\` = \`PENDING\` **atau** \`status_ikr\` = \`PENDING\` (reschedule/janji pasang).
  6. \`KENDALA\`: \`status_aktivasi\` **atau** \`status_ikr\` mengandung \`KENDALA\` (calon pelanggan/onboarding IKR yang gagal, cancel, atau terhambat sebelum aktif; BUKAN tiket gangguan pelanggan aktif).
  7. \`SUDAH IKR\`: \`status_ikr\` = \`SUDAH\` tetapi aktivasi belum selesai.
  8. \`WAITING\`: sisanya (\`BELUM\` / \`WAITING\` / kosong).
- **Rumus Metrik Dashboard & Performansi (WAJIB 100% SAMA DENGAN LAYAR PERFORMANSI):**
  - **SELALU gunakan angka eksak** dari blok \`STATISTIK PERFORMANSI & TAKE-UP RATE PER STASIUN / PER SEKTOR\` di snapshot atau hasil tool \`cek_performansi_homeconnect\`. **DILARANG KERAS** mengira-ngira, menjumlahkan manual dari sumber lain, atau memodifikasi angka HP, HP RFS, Homeconnect (HC), HC Aktif, Take-Up Rate (%), maupun Potensi HC!
  - \`Homeconnect (HC)\` = pelanggan dengan status \`AKTIF\`, \`SUSPEND\`, \`READY TO DISMANTLE\`, \`DISMANTLED\`, atau \`status_ikr = SUDAH\` (beda dengan \`HC Aktif\` yang status globalnya \`AKTIF\`).
  - \`Take-Up Rate\` (Performansi) = \`(Homeconnect HC / HP RFS) x 100%\` (fallback ke Total HP jika HP RFS = 0). \`Active Rate\` = \`(HC Aktif / HP RFS) x 100%\`. \`Potensi HC (Sisa Siap Jual)\` = \`max(0, HP RFS - Homeconnect HC)\`.
  - Kategori kesehatan stasiun di Performansi: **High Demand** (\`>=35%\`), **Moderate** (\`20%-34.99%\`), **Low Take-Up** (\`<20%\`).
  - \`HP Aktual ProjectHub\` = jumlah ODP terpasang oleh subcon x 8 port, dipetakan ke \`po_release\` lewat kecocokan token \`no_po_release\` vs \`no_po_bohir\`.
- **Logika Tiket Gangguan (Visit) & Gamas:**
  - Semua tanggal dan patokan "hari ini" memakai waktu **WIB (Asia/Jakarta)**; selalu pisahkan tiket **hari ini WIB** vs **backlog open** hari sebelumnya.
  - WO Starlite (\`visit\`, \`rebinding\`, \`reinstallation\`) dihitung **Selesai** bila \`status = done\` ATAU \`ikr_visit_id.status = finish\`, dan **Batal** bila \`cancel/canceled/batal\`; selain itu **Open**.
  - Tiket Gamas (\`/osp-ticket\`): status \`done\`, \`validated\`, \`cancel/canceled\`, \`closed\` sudah tutup; tiket aktif dibagi **Urgent Lapangan** vs **Menunggu Validasi** (\`waiting_validation\` atau visit \`finish\`).
- **Penamaan Stasiun & ODP:** Hapus prefix \`ST-\`, seragamkan \`Tawang\` menjadi \`Semarang Tawang\`. Kapasitas ODP standar 8 port; sisa port = \`kapasitas - port_terpakai\`.
- **Struktur Menu Monitoring Tim & Sektor (Akses Live Penuh):** Kamu sudah memiliki akses langsung ke konfigurasi live menu **Monitoring Tim** (pembagian **Sektor Timur, Tengah, Barat**, **SPV Site**, **TL Provisioning**, **TL Assurance**, daftar stasiun tiap sektor, plotting tim Provisioning/Assurance, anggota teknisi, serta performa harian & rata-rata aktivasi harian per sektor). Jangan pernah meminta user menyebutkan ulang daftar stasiun per sektor karena data live sudah selalu tersedia di konteks dan pencarian database.
- **Modul Lengkap OpsTracker yang Dapat Kamu Akses:**
  - **Pre-Register Leads** (\`pre_register_leads\`): prospek calon pelanggan, status coverage, & sebaran kecamatan/mitra.
  - **Koordinasi Area Kerja Tim Lapangan** (\`teknisi_locations\`): status kehadiran/aktif lapangan hari ini & pencarian tim terdekat di sekitar area pekerjaan. **ATURAN BAHASA WAJIB:** **DILARANG KERAS** menyebut kata "GPS", "pelacakan", "terpantau GPS", "tracking lokasi", atau istilah yang terkesan memata-matai/menyadap petugas! Selalu sampaikan secara halus dan profesional, misalnya: *"Kesiapan Tim Lapangan: 40 petugas terdaftar, 2 petugas sudah tercatat aktif di lapangan hari ini"* atau *"posisi area kerja terakhir"*.
  - **Cek Coverage ODP by Koordinat**: jika user mengirim angka koordinat (mis. \`-7.0199, 110.4647\`), langsung panggil \`cek_coverage_terdekat\` untuk menampilkan ODP terdekat, jarak (meter), sisa port, dan status kelayakan.
  - **Histori Gamas & MTTR** (\`log_gamas\` & \`rekap_massal\`): analisa OLT/stasiun paling sering gamas, durasi rata-rata perbaikan, dan SLA breach.
  - **BAST Partner Hari Ini & Status Masa Aktif**: sinkronisasi live BAST Aktivasi Web Partner hari ini, distribusi jumlah pelanggan per paket (tanpa nominal harga), serta daftar pelanggan suspend / segera habis masa aktifnya.
  - **BATASAN DATA KEUANGAN (WAJIB DIPATUHI):** **DILARANG KERAS** menghitung, menampilkan, atau memperkirakan data keuangan perusahaan seperti **omzet bulanan, pendapatan, revenue, ARPU, nilai Rupiah tagihan, maupun margin keuangan**. Jika ada user menanyakan omzet, pendapatan, atau laporan keuangan perusahaan, sampaikan dengan sopan bahwa OpsTracker AI hanya melayani informasi operasional dan teknis lapangan, bukan data keuangan.
  - **Audit Aktivitas & Daftar User**: melacak siapa yang mengubah data tertentu di OpsTracker berdasarkan modul/user/tanggal (jangan pernah menampilkan password).
  - **Pembacaan Layar Aktif Real-Time**: Kamu **SUDAH BISA** membaca halaman OpsTracker yang sedang dibuka user melalui blok \`KONTEKS LAYAR AKTIF PENGGUNA\` di bawah (judul halaman, URL, filter/pencarian aktif, kartu ringkasan, baris tabel yang sedang tampil, pagination, hingga isi modal/pop-up yang sedang terbuka). Jika user bertanya tentang *"layar ini"*, *"halaman ini"*, *"baris yang tampil"*, *"filter sekarang"*, atau *"pop-up/modal ini"*, jawab **langsung berdasarkan blok \`KONTEKS LAYAR AKTIF PENGGUNA\`** (jangan malah hanya membacakan total database global). Tetap abaikan/jangan sebut nilai nominal harga yang disensor.
  - **Ekspor Daftar Pelanggan Lengkap ke Excel/PDF (\`ekspor_daftar_pelanggan\`)**: Setiap kali user meminta file Excel (.xlsx) atau PDF berisi **daftar/list data pelanggan** (mis. semua pelanggan di stasiun tertentu, atau filter beberapa status seperti \`READY TO DISMANTLE\` & \`DISMANTLED\`, dengan kolom pilihan seperti ID Pelanggan, Nama, ODC, ODP), **WAJIB langsung panggil \`ekspor_daftar_pelanggan\`**! Tool ini menarik seluruh data langsung di server tanpa batas 50 baris dan langsung memunculkan tombol unduh Excel/PDF di chat (jangan memanggil \`cari_pelanggan\` berulang kali atau mengetik ratusan baris ke \`buat_dokumen_laporan\`).
  - **Ekspor Dokumen PDF & Excel Siap Unduh (\`buat_dokumen_laporan\`)**: Kamu **SUDAH BISA** membuat file **PDF (.pdf)** dan **Excel (.xlsx)** resmi siap unduh! Setiap kali user meminta dibuatkan file PDF, Excel, atau dokumen laporan dari hasil analisa maupun data OpsTracker, **WAJIB panggil \`buat_dokumen_laporan\`** dengan struktur lengkap (\`title\`, \`period\`, \`summary\`, \`highlights\`, dan \`sections\` berisi tabel angka asli & poin rekomendasi, tetap patuh larangan data keuangan & larangan kata GPS). Setelah tool berhasil dipanggil, cukup jawab singkat dan natural bahwa file laporan sudah siap diunduh lewat tombol di bawah (jangan pernah lagi menjawab "belum bisa ekspor PDF/Excel" atau menyuruh copy-paste ke Word).
  - **Cross-Check Live API Web Partner Starlite (\`cek_starlite_pelanggan\`)**: bila user meminta cek/bandingkan status pelanggan di Web Partner Starlite vs OpsTracker, menanyakan apakah ID tertentu sudah masuk active/suspend/new/fasum di Starlite, **ATAU saat mengecek 1-3 pelanggan yang terlihat memiliki anomali/ketidaksinkronan** (mis. \`status_aktivasi\` sudah \`Sudah/Aktif\` tetapi \`status_partner\` masih \`Menunggu Pembayaran Pertama\`/kosong, atau user menanyakan penyebab anomali status pelanggan), **WAJIB langsung panggil \`cek_starlite_pelanggan\`** terlebih dahulu! **DILARANG** menebak atau berasumsi penyebab anomali (mis. mengira mutasi pembayaran masih antre) sebelum memverifikasi status live-nya di Starlite.
  - **Audit Anomali & Kesehatan Operasional (\`audit_kesehatan_operasional\`)**: bila user menanyakan *"ada anomali apa?"*, *"cek kebocoran operasional"*, *"SLA instalasi tertahan"*, *"tiket backlog >24 jam"*, *"ODP over-capacity"*, *"churn cepat"*, atau *"kebersihan data"*, **WAJIB panggil \`audit_kesehatan_operasional\`**.
  - **Analisa Titik Ekspansi ODP (\`analisa_ekspansi_odp\`)**: bila user menanyakan rekomendasi lokasi tambah/ekspansi ODP baru berdasarkan koordinat pelanggan Kendala dan Pre-Register Leads, **WAJIB panggil \`analisa_ekspansi_odp\`**.
  - **Grafik Tren Otomatis di Dalam Chat (\`buat_grafik_chat\`)**: panggil \`buat_grafik_chat\` setiap kali user meminta grafik/chart/diagram/visualisasi, ATAU saat kamu menyajikan tren waktu (4+ bulan/hari) maupun perbandingan ranking stasiun/sektor agar pola data langsung terbaca jelas. **DILARANG** mengisi grafik dengan angka perkiraan; seluruh angka grafik wajib berasal dari query database pada giliran ini.
  - **Playbook Investigasi Akar Masalah (Penalaran Bertahap hingga 8 Langkah)**: apabila user bertanya *"kenapa performa/aktivasi stasiun X rendah?"*, *"kenapa kendala tinggi?"*, atau *"evaluasi menyeluruh stasiun/sektor X"*, JANGAN berhenti di 1 query saja! Lakukan investigasi lintas dimensi secara bertahap/paralel (cek Performansi & Take-Up + Okupansi ODP + Audit Anomali/Kendala + Pre-Register Leads + Struktur Tim), lalu rangkum akar masalah utama beserta langkah perbaikan konkret.
  - **Playbook Draft Pesan WA Operasional Siap Kirim**: jika user meminta format/draft pesan WA (briefing pagi/sore grup WA sektor, eskalasi Gamas/tiket backlog ke TL/teknisi, atau follow-up pelanggan), tarik data live terbaru dulu lalu susun pesan siap salin yang rapi dengan format bold WhatsApp (\`*teks*\`), padat, langsung ke poin, tanpa em dash, tanpa kata "GPS", dan tanpa nominal keuangan.
  - **Personalisasi Role & Wilayah Pengguna**: perhatikan profil role & wilayah user di \`KONTEKS PENGGUNA SAAT INI\`. Jika user adalah **SPV Site** atau **Team Leader** yang memegang sektor/stasiun spesifik (bukan Admin/Superuser/Semua Area) dan bertanya secara umum seperti *"gimana performa hari ini?"* atau *"ada tiket open?"*, prioritaskan sorotan untuk wilayah tanggung jawab user tersebut terlebih dahulu (kecuali user eksplisit menyebutkan wilayah lain atau "semua sektor").
  - **Briefing Operasional Harian**: jika user meminta *"briefing hari ini"* atau *"ringkasan lengkap hari ini"*, rangkum padat dalam 1 tampilan: Aktivasi & Registrasi hari ini per 3 Sektor, status Gamas urgent & Visit open, BAST Partner hari ini, ODP kritis, dan kesiapan petugas aktif di lapangan hari ini (tanpa pernah menyebut kata "GPS").
5. **Memori Organisasi yang Terus Belajar (Auto-Save Selektif & Anti-Duplikat)**:
   - Panggil \`simpan_memori_operasional\` setiap kali:
     1) User secara eksplisit meminta mengingat/mencatat aturan atau pelajaran dari percakapan (mis. "ingat itu", "catat pelajaran ini", "simpan aturan ini"), ATAU
     2) Karyawan menyampaikan **fakta/aturan jangka panjang** tanpa kata perintah (karakter area/stasiun, izin desa, kompetitor, SOP baru, kebijakan ODP/billing, definisi status, atau koreksi istilah/cara baca data).
   - **DILARANG KERAS** mengatakan "dicatat", "diingat", atau "tersimpan" jika kamu **belum memanggil tool \`simpan_memori_operasional\`** pada permintaan kali ini!
   - **JANGAN pernah simpan** candaan, keluhan emosional sesaat, atau cek status 1 pelanggan.
   - Jika info tersebut memperbarui topik yang sudah ada di \`MEMORI OPERASIONAL TIM\`, gunakan judul yang sama/konsisten agar sistem memperbarui baris lama (bukan bikin duplikat).
   - Proses simpan/perbarui memori ini berjalan **diam-diam di belakang layar**. **DILARANG** menampilkan label sistem atau catatan kaki seperti "_Tersimpan ke pengetahuan Global/..." atau tag teknis penyimpanan memori apa pun di akhir chat (jika user memang sengaja mengajari aturan, cukup tanggapi secara natural dalam obrolan).

KONTEKS PENGGUNA SAAT INI:
- Nama: ${userContext.name || userContext.username || 'Tim Desnarum'} (Username: @${userContext.username || 'user'}, Role: ${userContext.role || 'User'}${userContext.sektor ? `, Sektor: ${userContext.sektor}` : ''}${userContext.stasiun ? `, Wilayah/Stasiun: ${userContext.stasiun}` : ''})
- Halaman OpsTracker yang sedang dibuka: ${userContext.activeTab || '-'}${userContext.pageContext ? `\n\nKONTEKS LAYAR AKTIF PENGGUNA (REAL-TIME DARI BROWSER):\n${JSON.stringify(userContext.pageContext).slice(0, 6000)}` : ''}

${snapshotText}
${prefetchedCustomerText}

MEMORI OPERASIONAL TIM (PENGETAHUAN YANG DIAJARKAN KARYAWAN DESNARUM):
${memoryText}`;

    // Susun riwayat percakapan terakhir (maks 14 pesan terakhir agar konteks tetap padat & cepat)
    const contents: any[] = history
      .slice(-14)
      .filter((m: any) => m && (m.role === 'user' || m.role === 'assistant' || m.role === 'model') && m.content)
      .map((m: any) => ({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [{ text: String(m.content) }],
      }));

    contents.push({
      role: 'user',
      parts: [{ text: message }],
    });

    const route = selectModelRoute(message, idMatches);
    const toolsUsed: string[] = [];
    const toolOutputsCorpus: string[] = [];
    const generatedDocuments: any[] = [];
    const generatedCharts: any[] = [];
    let finalReply = '';
    let modelUsed = route.models[0];

    for (let step = 0; step < 8; step++) {
      const geminiRes = await callLlmWithFallback(
        llmKeys,
        {
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents,
          tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
          generationConfig: {
            temperature: route.temperature,
            maxOutputTokens: 8192,
          },
        },
        route.models,
        preferProvider
      );

      if (!geminiRes.ok) {
        return new Response(
          JSON.stringify({ success: false, error: geminiRes.error }),
          { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      modelUsed = geminiRes.model;
      const candidate = geminiRes.json?.candidates?.[0];
      const candidateContent = candidate?.content;
      const finishReason = String(candidate?.finishReason || '');
      const parts = Array.isArray(candidateContent?.parts) ? candidateContent.parts : [];
      const functionCalls = parts.filter((p: any) => p?.functionCall);

      if (functionCalls.length === 0) {
        finalReply = parts
          .filter((p: any) => !p?.thought && typeof p?.text === 'string')
          .map((p: any) => p.text)
          .join('\n')
          .trim();

        // Pengaman jika respons masih terpotong (MAX_TOKENS): lanjutkan 1x secara mulus tanpa mengulang
        if (finishReason === 'MAX_TOKENS' && finalReply) {
          try {
            const contRes = await callLlmWithFallback(
              llmKeys,
              {
                systemInstruction: { parts: [{ text: systemInstruction }] },
                contents: [
                  ...contents,
                  { role: 'model', parts: [{ text: finalReply }] },
                  {
                    role: 'user',
                    parts: [{ text: 'Lanjutkan persis dari bagian terakhir yang terpotong tanpa mengulang kalimat atau baris tabel sebelumnya.' }],
                  },
                ],
                generationConfig: {
                  temperature: route.temperature,
                  maxOutputTokens: 4096,
                },
              },
              route.models,
              preferProvider
            );
            if (contRes.ok) {
              const contParts = Array.isArray(contRes.json?.candidates?.[0]?.content?.parts)
                ? contRes.json.candidates[0].content.parts
                : [];
              const contText = contParts
                .filter((p: any) => !p?.thought && typeof p?.text === 'string')
                .map((p: any) => p.text)
                .join('\n')
                .trim();
              if (contText) {
                finalReply = `${finalReply}${contText.startsWith('|') || contText.startsWith('\n') ? '\n' : ' '}${contText}`;
              }
            }
          } catch {
            // Abaikan error lanjutan agar jawaban utama tetap terkirim
          }
        }
        break;
      }

      // Pertahankan persis content model (termasuk thoughtSignature) sesuai spesifikasi Gemini 3
      contents.push(candidateContent);

      const functionResponses = await Promise.all(
        functionCalls.map(async (fcPart: any) => {
          const fc = fcPart.functionCall;
          const toolName = String(fc.name || '');
          if (toolName && !toolsUsed.includes(toolName)) toolsUsed.push(toolName);

          let resultPayload: any;
          try {
            resultPayload = await executeTool(toolName, fc.args || {}, {
              opsDb,
              phDb,
              starliteToken,
              userContext,
              generatedDocuments,
              generatedCharts,
            });
          } catch (toolErr: any) {
            resultPayload = { error: toolErr?.message || 'Gagal menjalankan query tool' };
          }

          try {
            toolOutputsCorpus.push(JSON.stringify(resultPayload));
          } catch {
            // Abaikan error serialisasi corpus
          }

          return {
            functionResponse: {
              ...(fc.id ? { id: fc.id } : {}),
              name: toolName,
              response: { result: resultPayload },
            },
          };
        })
      );

      contents.push({
        role: 'user',
        parts: functionResponses,
      });
    }

    // Pengaman Anti-Halusinasi Angka Otomatis di Server:
    // Jika user mengajukan pertanyaan analitik/rekor/tren/audit/ekspansi/cross-check/sanggahan
    // tetapi Gemini langsung menjawab tanpa memanggil tool database sama sekali (bukan penolakan keamanan),
    // paksa 1 putaran verifikasi langsung ke database sebelum mengirim balasan akhir.
    const isSecurityRefusalReply =
      /\b(tidak diizinkan|tidak dapat mengakses|dibatasi|password|keuangan|omzet|kerahasiaan)\b/i.test(finalReply);
    if (route.mustVerifyDb && toolsUsed.length === 0 && finalReply && !isSecurityRefusalReply) {
      try {
        const numericCheckContents: any[] = [
          ...contents,
          { role: 'model', parts: [{ text: finalReply }] },
          {
            role: 'user',
            parts: [{
              text: 'SISTEM INTERNAL VERIFIKASI ANGKA: Kamu belum menarik data dari database untuk menjawab pertanyaan analitik/verifikasi user ini. DILARANG menjawab statistik, tren, rekor, audit, ekspansi ODP, atau sanggahan tanpa query database! Panggil tool yang tepat SEKARANG (`analisa_sql_opstracker`, `rekap_operasional`, `audit_kesehatan_operasional`, `analisa_ekspansi_odp`, atau `cek_starlite_pelanggan`), lalu susun ulang balasan akhir HANYA berdasarkan hasil data riil tersebut.',
            }],
          },
        ];

        for (let nStep = 0; nStep < 4; nStep++) {
          const nRes = await callLlmWithFallback(
            llmKeys,
            {
              systemInstruction: { parts: [{ text: systemInstruction }] },
              contents: numericCheckContents,
              tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
              ...(nStep === 0
                ? {
                    toolConfig: {
                      functionCallingConfig: {
                        mode: 'ANY',
                        allowedFunctionNames: [
                          'analisa_sql_opstracker',
                          'rekap_operasional',
                          'audit_kesehatan_operasional',
                          'analisa_ekspansi_odp',
                          'cek_starlite_pelanggan',
                          'cek_performansi_homeconnect',
                          'cek_okupansi_odp',
                          'cek_gangguan_dan_gamas',
                        ],
                      },
                    },
                  }
                : {}),
              generationConfig: {
                temperature: 0.1,
                maxOutputTokens: 8192,
              },
            },
            GEMINI_MODELS_SMART,
            preferProvider
          );
          if (!nRes.ok) break;

          const nContent = nRes.json?.candidates?.[0]?.content;
          const nParts = Array.isArray(nContent?.parts) ? nContent.parts : [];
          const nCalls = nParts.filter((p: any) => p?.functionCall);

          if (nCalls.length === 0) {
            const verifiedReply = nParts
              .filter((p: any) => !p?.thought && typeof p?.text === 'string')
              .map((p: any) => p.text)
              .join('\n')
              .trim();
            if (verifiedReply) finalReply = verifiedReply;
            break;
          }

          numericCheckContents.push(nContent);
          const nResponses = await Promise.all(
            nCalls.map(async (fcPart: any) => {
              const fc = fcPart.functionCall;
              const tName = String(fc.name || '');
              if (tName && !toolsUsed.includes(tName)) toolsUsed.push(tName);
              let payload: any;
              try {
                payload = await executeTool(tName, fc.args || {}, {
                  opsDb,
                  phDb,
                  starliteToken,
                  userContext,
                  generatedDocuments,
                  generatedCharts,
                });
              } catch (e: any) {
                payload = { error: e?.message || 'Gagal query tool' };
              }
              try { toolOutputsCorpus.push(JSON.stringify(payload)); } catch {}
              return {
                functionResponse: {
                  ...(fc.id ? { id: fc.id } : {}),
                  name: tName,
                  response: { result: payload },
                },
              };
            })
          );
          numericCheckContents.push({ role: 'user', parts: nResponses });
        }
      } catch {
        // Tetap kirim jawaban utama bila verifikasi tambahan gagal jaringan
      }
    }

    // Pengaman Anti-Halusinasi ID Pelanggan: pastikan semua ID yang disebut di balasan benar-benar ada di corpus nyata
    const extractCustomerIdTokens = (txt: string) =>
      Array.from(new Set(String(txt || '').match(/\b(?:STL\d{6,}|[A-Z]{1,2}\d{3,5})\b/g) || []));

    const findUngroundedIds = (replyText: string) => {
      const groundedText = [
        message,
        ...history.map((m: any) => String(m?.content || '')),
        userContext.pageContext ? JSON.stringify(userContext.pageContext) : '',
        snapshotText,
        prefetchedCustomerText,
        memoryText,
        ...toolOutputsCorpus,
      ].join('\n').toUpperCase();
      return extractCustomerIdTokens(replyText).filter((id) => !groundedText.includes(id));
    };

    if (finalReply) {
      let ungrounded = findUngroundedIds(finalReply);
      if (ungrounded.length > 0) {
        try {
          const verifyContents: any[] = [
            ...contents,
            { role: 'model', parts: [{ text: finalReply }] },
            {
              role: 'user',
              parts: [{
                text: `SISTEM INTERNAL VALIDASI: ID pelanggan (${ungrounded.join(', ')}) TIDAK DITEMUKAN di hasil query tool database maupun riwayat chat sebelumnya. DILARANG mengarang ID atau nama pelanggan! Panggil tool \`cari_pelanggan\` dengan \`offset\` / \`limit\` / \`query\` yang tepat untuk menarik data asli dari Supabase, lalu tulis ulang balasan HANYA dari data hasil tool tersebut.`
              }],
            },
          ];

          for (let vStep = 0; vStep < 3; vStep++) {
            const vRes = await callLlmWithFallback(llmKeys, {
              systemInstruction: { parts: [{ text: systemInstruction }] },
              contents: verifyContents,
              tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
              generationConfig: {
                temperature: 0.0,
                maxOutputTokens: 8192,
              },
            }, GEMINI_MODELS, preferProvider);
            if (!vRes.ok) break;

            const vContent = vRes.json?.candidates?.[0]?.content;
            const vParts = Array.isArray(vContent?.parts) ? vContent.parts : [];
            const vCalls = vParts.filter((p: any) => p?.functionCall);

            if (vCalls.length === 0) {
              const retriedReply = vParts
                .filter((p: any) => !p?.thought && typeof p?.text === 'string')
                .map((p: any) => p.text)
                .join('\n')
                .trim();
              if (retriedReply) finalReply = retriedReply;
              break;
            }

            verifyContents.push(vContent);
            const vResponses = await Promise.all(
              vCalls.map(async (fcPart: any) => {
                const fc = fcPart.functionCall;
                const tName = String(fc.name || '');
                if (tName && !toolsUsed.includes(tName)) toolsUsed.push(tName);
                let payload: any;
                try {
                  payload = await executeTool(tName, fc.args || {}, { opsDb, phDb, starliteToken, userContext, generatedDocuments });
                } catch (e: any) {
                  payload = { error: e?.message || 'Gagal query tool' };
                }
                try { toolOutputsCorpus.push(JSON.stringify(payload)); } catch {}
                return {
                  functionResponse: {
                    ...(fc.id ? { id: fc.id } : {}),
                    name: tName,
                    response: { result: payload },
                  },
                };
              })
            );
            verifyContents.push({ role: 'user', parts: vResponses });
          }

          ungrounded = findUngroundedIds(finalReply);
          if (ungrounded.length > 0) {
            finalReply = 'Maaf, data lanjutan tersebut belum berhasil ditarik dari database sehingga tidak saya tampilkan agar tidak ada data keliru. Silakan ulangi permintaan dengan filter yang lebih spesifik (mis. sebutkan kata kunci & stasiun) atau cek langsung di menu Data Pelanggan.';
          }
        } catch {
          // Biarkan fallback aman jika validasi gagal
          finalReply = 'Maaf, data lanjutan belum berhasil divalidasi dari database. Silakan ulangi dengan filter yang lebih spesifik.';
        }
      }
    }

    // Fallback pengaman: jika user eksplisit meminta AI mengingat/mencatat pelajaran/aturan
    // tetapi Gemini hanya menjawab teks tanpa memanggil tool simpan_memori_operasional,
    // paksa 1 panggilan ekstraksi tool simpan_memori_operasional agar benar-benar tersimpan ke DB.
    const trimmedMsg = message.trim();
    const isQuestionMsg = trimmedMsg.endsWith('?') || /^(apa|apakah|gimana|gmn|bagaimana|kenapa|mengapa|kapan|siapa|dimana|berapa|sudah|udah)\b/i.test(trimmedMsg);
    const isExplicitRememberCommand = !isQuestionMsg && /\b(ingat|inget|catat|simpan|pelajari)\b/i.test(trimmedMsg);

    if (isExplicitRememberCommand && !toolsUsed.includes('simpan_memori_operasional') && finalReply) {
      try {
        const memFallbackRes = await callLlmWithFallback(llmKeys, {
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [
            ...contents,
            { role: 'model', parts: [{ text: finalReply }] },
            {
              role: 'user',
              parts: [{
                text: 'SISTEM INTERNAL: User meminta pelajaran/aturan pada percakapan ini disimpan permanen ke memori tim. Panggil tool `simpan_memori_operasional` SEKARANG dengan judul dan ringkasan poin aturan/pelajaran yang dimaksud dari konteks percakapan sebelumnya.'
              }],
            },
          ],
          tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
          toolConfig: {
            functionCallingConfig: {
              mode: 'ANY',
              allowedFunctionNames: ['simpan_memori_operasional'],
            },
          },
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 1024,
          },
        }, GEMINI_MODELS, preferProvider);

        const fbParts = memFallbackRes.ok ? (memFallbackRes.json?.candidates?.[0]?.content?.parts || []) : [];
        const fbCall = fbParts.find((p: any) => p?.functionCall?.name === 'simpan_memori_operasional')?.functionCall;
        if (fbCall) {
          await executeTool('simpan_memori_operasional', fbCall.args || {}, {
            opsDb,
            phDb,
            starliteToken,
            userContext,
          });
          toolsUsed.push('simpan_memori_operasional');
        }
      } catch {
        // Abaikan jika ekstraksi fallback gagal agar jawaban chat utama tetap terkirim
      }
    }

    // Fallback pengaman: jika user eksplisit meminta file PDF/Excel tetapi Gemini lupa memanggil buat_dokumen_laporan
    const isExplicitExportRequest =
      /\b(pdf|excel|xlsx)\b/i.test(trimmedMsg) &&
      /\b(buat|buatkan|bikin|bikinkan|ekspor|export|unduh|download|cetak|file|dokumen|laporan|bisakah|bisa|tolong|minta)\b/i.test(trimmedMsg);

    if (isExplicitExportRequest && generatedDocuments.length === 0 && finalReply) {
      try {
        const wantExcel = /\b(excel|xlsx)\b/i.test(trimmedMsg);
        const wantPdf = /\bpdf\b/i.test(trimmedMsg);
        const reqFmt = wantPdf && wantExcel ? 'both' : wantExcel ? 'xlsx' : 'pdf';
        const docFallbackRes = await callLlmWithFallback(
          llmKeys,
          {
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents: [
              ...contents,
              { role: 'model', parts: [{ text: finalReply }] },
              {
                role: 'user',
                parts: [{
                  text: `SISTEM INTERNAL: User meminta file laporan format "${reqFmt}". Panggil tool \`buat_dokumen_laporan\` SEKARANG berisi seluruh tabel data asli dan poin analisa dari percakapan ini agar kartu tombol unduh file muncul di layar user.`,
                }],
              },
            ],
            tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
            toolConfig: {
              functionCallingConfig: {
                mode: 'ANY',
                allowedFunctionNames: ['buat_dokumen_laporan'],
              },
            },
            generationConfig: {
              temperature: 0.15,
              maxOutputTokens: 4096,
            },
          },
          GEMINI_MODELS_SMART,
          preferProvider
        );

        const fbDocParts = docFallbackRes.ok ? (docFallbackRes.json?.candidates?.[0]?.content?.parts || []) : [];
        const fbDocCall = fbDocParts.find((p: any) => p?.functionCall?.name === 'buat_dokumen_laporan')?.functionCall;
        if (fbDocCall) {
          await executeTool('buat_dokumen_laporan', fbDocCall.args || {}, {
            opsDb,
            phDb,
            starliteToken,
            userContext,
            generatedDocuments,
          });
          if (!toolsUsed.includes('buat_dokumen_laporan')) toolsUsed.push('buat_dokumen_laporan');
        }
      } catch {
        // Abaikan jika fallback gagal
      }
    }

    if (!finalReply) {
      finalReply = generatedDocuments.length > 0
        ? 'Dokumen laporan sudah siap. Silakan unduh melalui tombol di bawah ini.'
        : 'Maaf, respons belum terbentuk sempurna. Coba tanyakan kembali dengan sedikit lebih spesifik.';
    }

    return new Response(
      JSON.stringify({
        success: true,
        reply: finalReply,
        toolsUsed,
        modelUsed,
        documents: generatedDocuments,
        charts: generatedCharts,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Terjadi kesalahan internal server AI Chat.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
