// =========================================================================
// SERVICE: PROJECTHUB HP AKTUAL (Lintas Project Supabase Read-Only)
// =========================================================================
// Menarik dan menghitung angka HP Aktual dari laporan harian pemasangan ODP
// oleh subcon di Desnarum ProjectHub (1 Unit ODP Terpasang = 8 HP).
// =========================================================================

import { createClient } from '@supabase/supabase-js';
import { isStationMatch } from '../utils';

const PROJECTHUB_URL = 'https://tngdhjggjbnaoxkfxqej.supabase.co';
const PROJECTHUB_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRuZ2RoamdnamJuYW94a2Z4cWVqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQ4MTIwNDgsImV4cCI6MjEwMDM4ODA0OH0.c751j1b-kMaV9caikq8Pl1h9jUHPYW-jXKPINdcN6JM';

let projectHubClient = null;

function getProjectHubClient() {
  if (!projectHubClient) {
    projectHubClient = createClient(PROJECTHUB_URL, PROJECTHUB_ANON_KEY, {
      auth: {
        storageKey: 'projecthub_readonly_auth',
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
      },
      db: { schema: 'ProjectHub' }
    });
  }
  return projectHubClient;
}

const CACHE_TTL_MS = 2 * 60 * 1000; // 2 menit
let phCache = {
  timestamp: 0,
  projects: []
};

function safeJsonParse(val, fallback) {
  if (val === null || val === undefined) return fallback;
  if (typeof val !== 'string') return val;
  try {
    return JSON.parse(val);
  } catch (_e) {
    return fallback;
  }
}

export function normalizePoToken(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function splitPoTokens(raw) {
  return String(raw || '')
    .split(/[,;|]|\s+\/\s+/)
    .map(t => normalizePoToken(t))
    .filter(Boolean);
}

/**
 * Hitung HP Aktual (ODP) untuk 1 proyek ProjectHub sesuai logika calcProjectAutoRfsAndHpAktual.
 * @param {Object} prj - Baris dari ProjectHub.master_po
 * @param {Object} sources - { subconBoq, subconMaster, dailyReports, monitoringRfs }
 */
export function computeHpAktualForProject(prj, sources) {
  const idPrj = String(prj?.id_proyek || '').trim();
  const prjCluster = String(prj?.cluster || prj?.nama_proyek || '').trim().toLowerCase();
  const prjNoPo = String(prj?.no_po_bohir || prj?.no_po || prj?.id_po || '').trim();
  const mNotes = safeJsonParse(prj?.milestone_notes, {});
  const prjBoqId = String(prj?.id_boq || prj?.id_boq_ref || mNotes?.timeline_data?.selectedBoqId || '').trim();

  // 1. Kumpulkan seluruh id_boq terkait proyek ini
  const matchedBoqIds = new Set();
  if (prjBoqId) matchedBoqIds.add(prjBoqId);

  (sources.subconBoq || []).forEach(b => {
    if (!b?.id_boq) return;
    if (idPrj && String(b.id_proyek_ref || '').trim() === idPrj) matchedBoqIds.add(b.id_boq);
    else if (prjNoPo && (b.id_po === prjNoPo || b.no_po === prjNoPo)) matchedBoqIds.add(b.id_boq);
    else if (prjCluster && String(b.cluster || '').trim().toLowerCase() === prjCluster) matchedBoqIds.add(b.id_boq);
  });

  (sources.subconMaster || []).forEach(m => {
    const boqRef = m?.id_boq_ref || m?.id_boq;
    if (!boqRef) return;
    if (idPrj && String(m.id_proyek_ref || '').trim() === idPrj) matchedBoqIds.add(boqRef);
    else if (prjNoPo && (m.id_po === prjNoPo || m.no_po === prjNoPo)) matchedBoqIds.add(boqRef);
    else if (prjCluster && String(m.cluster || '').trim().toLowerCase() === prjCluster) matchedBoqIds.add(boqRef);
  });

  // 2. Hitung ODP terpasang dari subcon_daily_reports
  let countOdpInstalled = 0;
  const odpLogs = [];

  (sources.dailyReports || []).forEach(r => {
    const rIdPrj = String(r.id_proyek_ref || '').trim();
    const rBoq = String(r.id_boq || '').trim();
    const rCluster = String(r.cluster || '').trim().toLowerCase();
    const rPo = String(r.id_po || r.no_po || '').trim();

    const isMatch =
      (idPrj && rIdPrj === idPrj) ||
      (rBoq && matchedBoqIds.has(rBoq)) ||
      (prjCluster && rCluster === prjCluster) ||
      (prjNoPo && rPo === prjNoPo);

    if (!isMatch) return;

    const rel = safeJsonParse(r.realizations, {});
    let qtyOdp = 0;
    const countedKeys = new Set();

    if (rel && typeof rel === 'object' && !Array.isArray(rel)) {
      Object.entries(rel).forEach(([k, v]) => {
        if (k.startsWith('_')) return;
        const kLow = k.toLowerCase();
        if (kLow === 'f_odp' || kLow.includes('odp')) {
          qtyOdp += parseFloat(v) || 0;
          countedKeys.add(k);
        }
      });
    }

    let addons = safeJsonParse(r.addon_items, null);
    if (!Array.isArray(addons) && Array.isArray(rel?._addon_items)) {
      addons = rel._addon_items;
    }
    if (Array.isArray(addons)) {
      addons.forEach(a => {
        if (!a) return;
        const aKey = String(a.key || '').toLowerCase();
        const aLabel = String(a.label || a.deskripsi || '').toLowerCase();
        if ((aKey.includes('odp') || aLabel.includes('odp')) && !countedKeys.has(a.key)) {
          const val = parseFloat(a.realization !== undefined ? a.realization : rel?.[a.key]) || 0;
          qtyOdp += val;
        }
      });
    }

    if (qtyOdp > 0) {
      countOdpInstalled += qtyOdp;
      odpLogs.push({
        id: r.id,
        id_boq: r.id_boq || '-',
        report_date: r.report_date || (r.created_at ? String(r.created_at).split('T')[0] : '-'),
        subcon: r.subcon_name || '-',
        qty_odp: qtyOdp,
        hp_aktual: qtyOdp * 8
      });
    }
  });

  // 3. Fallback ke tagging_data BOQ jika daily reports kosong
  let sourceMode = odpLogs.length > 0 ? 'daily_reports' : 'none';
  if (countOdpInstalled === 0 && matchedBoqIds.size > 0) {
    matchedBoqIds.forEach(boqId => {
      const b = (sources.subconBoq || []).find(item => item.id_boq === boqId);
      const tList = safeJsonParse(b?.tagging_data, []);
      if (Array.isArray(tList)) {
        tList.forEach(m => {
          const kat = String(m?.kategori || '').trim().toLowerCase();
          const spec = String(m?.spesifikasi || '').trim().toUpperCase();
          if (kat === 'odp' || spec === 'ODP') countOdpInstalled++;
        });
      }
    });
    if (countOdpInstalled > 0) sourceMode = 'tagging_data';
  }

  const autoHpAktual = countOdpInstalled * 8;

  // 4. Cek manual override dari monitoring_rfs / master_po
  const rfsRow = (sources.monitoringRfs || []).find(row => row.id_proyek === idPrj);
  const isManualOverride = Boolean(rfsRow?.manual_rfs_override || prj?.manual_rfs_override || mNotes?.manual_rfs_override);
  const manualHpAktual = Number(rfsRow?.hp_aktual ?? prj?.hp_aktual ?? mNotes?.hp_aktual ?? 0) || 0;

  const isAutoAktual = (!isManualOverride || autoHpAktual > manualHpAktual) && autoHpAktual > 0;
  const hpAktualFinal = isAutoAktual
    ? autoHpAktual
    : (isManualOverride ? manualHpAktual : (autoHpAktual > 0 ? autoHpAktual : manualHpAktual));

  if (!isAutoAktual && hpAktualFinal > 0) {
    sourceMode = 'manual_override';
  }

  const effectiveTotalOdp = isAutoAktual
    ? countOdpInstalled
    : (Number(rfsRow?.total_odp || mNotes?.total_odp || 0) || Math.round(hpAktualFinal / 8));

  return {
    id_proyek: idPrj,
    no_po_bohir: prjNoPo || '-',
    stasiun: String(prj?.stasiun || '').trim(),
    cluster: String(prj?.cluster || prj?.nama_proyek || '').trim(),
    target_hp: Number(prj?.target_hp || mNotes?.target_hp || 0) || 0,
    total_odp: effectiveTotalOdp,
    odp_from_reports: countOdpInstalled,
    hp_aktual: hpAktualFinal,
    auto_hp_aktual: autoHpAktual,
    manual_hp_aktual: manualHpAktual,
    is_auto_aktual: isAutoAktual,
    is_manual_override: isManualOverride,
    source_mode: sourceMode,
    matched_boqs: Array.from(matchedBoqIds),
    odp_logs: odpLogs
  };
}

/**
 * Ambil seluruh proyek ProjectHub beserta perhitungan HP Aktual terpasang subcon.
 */
export async function fetchProjectHubProjects(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && phCache.projects.length > 0 && (now - phCache.timestamp < CACHE_TTL_MS)) {
    return {
      success: true,
      projects: phCache.projects,
      fetchedAt: new Date(phCache.timestamp),
      fromCache: true
    };
  }

  const db = getProjectHubClient();

  const [poRes, boqRes, subMasterRes, reportsRes, rfsRes] = await Promise.all([
    db.from('master_po').select('id_proyek, no_po_bohir, stasiun, cluster, target_hp, milestone_notes'),
    db.from('subcon_boq').select('id_boq, id_proyek_ref, stasiun, cluster, tagging_data'),
    db.from('subcon_master').select('id_po, id_proyek_ref, subcon_name, cluster'),
    db.from('subcon_daily_reports').select('id, id_boq, id_proyek_ref, report_date, subcon_name, realizations, addon_items, report_notes, created_at').order('report_date', { ascending: false }),
    db.from('monitoring_rfs').select('id_proyek, no_po_bohir, stasiun, cluster, hp_aktual, rfs_hp, total_odp')
  ]);

  if (poRes.error) {
    throw new Error(`ProjectHub master_po error: ${poRes.error.message}`);
  }

  const sources = {
    masterPo: poRes.data || [],
    subconBoq: boqRes.data || [],
    subconMaster: subMasterRes.data || [],
    dailyReports: reportsRes.data || [],
    monitoringRfs: rfsRes.data || []
  };

  const projects = sources.masterPo.map(prj => computeHpAktualForProject(prj, sources));
  phCache = {
    timestamp: Date.now(),
    projects
  };

  return {
    success: true,
    projects,
    fetchedAt: new Date(phCache.timestamp),
    fromCache: false
  };
}

/**
 * Cocokkan 1 PO OpsTracker (po_release) terhadap daftar proyek ProjectHub.
 */
export function matchOpsPoToProjectHub(opsPo, phProjects = []) {
  if (!opsPo || !Array.isArray(phProjects) || phProjects.length === 0) return null;

  const opsTokens = splitPoTokens(opsPo.noPoRelease || opsPo.no_po_release || '');
  const opsStasiun = String(opsPo.stasiun || '').trim();
  const opsTahap = String(opsPo.tahapPembangunan || opsPo.tahap_pembangunan || '').trim().toLowerCase();

  // 1. Prioritas utama: cocokan Nomor PO (mendukung format '/' atau '.' dan multi-PO)
  if (opsTokens.length > 0) {
    const candidates = [];
    for (const ph of phProjects) {
      const phTokens = splitPoTokens(ph.no_po_bohir);
      if (phTokens.some(t => opsTokens.includes(t))) {
        candidates.push(ph);
      }
    }
    if (candidates.length === 1) return candidates[0];
    if (candidates.length > 1) {
      const stMatched = candidates.find(c => opsStasiun && isStationMatch(c.stasiun, opsStasiun));
      return stMatched || candidates[0];
    }
  }

  // 2. Fallback: cocokan Stasiun + Segmen & Angka HP dalam nama cluster (mis. Percepatan 512 -> Percepatan Wadu 512HP)
  if (opsStasiun && opsTahap) {
    const numMatch = opsTahap.match(/\d{3,5}/);
    const opsHpNum = numMatch ? numMatch[0] : '';
    const isPerc = opsTahap.includes('percepatan');
    const isInner = opsTahap.includes('innercity') || opsTahap.includes('inner city');
    const isReg = opsTahap.includes('reguler');

    if (opsHpNum) {
      const found = phProjects.find(ph => {
        if (!isStationMatch(ph.stasiun, opsStasiun)) return false;
        const cl = String(ph.cluster || '').toLowerCase();
        const sameNum = String(ph.target_hp || '') === opsHpNum || cl.includes(`${opsHpNum}hp`) || cl.includes(` ${opsHpNum}`);
        if (!sameNum) return false;
        if (isPerc) return cl.includes('percepatan');
        if (isInner) return cl.includes('innercity') || cl.includes('inner city') || cl.includes('reguler');
        if (isReg) return cl.includes('reguler');
        return true;
      });
      if (found) return found;
    }
  }

  return null;
}

/**
 * Bangun peta lookup key PO OpsTracker -> hasil HP Aktual ProjectHub.
 */
export function buildProjectHubPoMap(opsPoList = [], phProjects = []) {
  const byPoKey = {};
  if (!Array.isArray(opsPoList) || !Array.isArray(phProjects) || phProjects.length === 0) {
    return byPoKey;
  }

  opsPoList.forEach(po => {
    const poKey = po.id || po.noPoRelease || `${po.stasiun || ''}_${po.tahapPembangunan || ''}_${po.noPoRelease || ''}`;
    const matched = matchOpsPoToProjectHub(po, phProjects);
    if (matched) {
      byPoKey[poKey] = matched;
      const poNum = String(po.noPoRelease || po.no_po_release || '').trim();
      if (poNum) byPoKey[poNum] = matched;
    }
  });

  return byPoKey;
}

