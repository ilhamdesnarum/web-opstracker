import React, { useState, useEffect, useMemo, useDeferredValue } from 'react';
import Icon from './Icon';
import CustomerActionModal from './CustomerActionModal';
import { CustomerCoverageModal } from './CoverageModals';
import { supabase } from '../supabaseClient';
import {
  toProperCase,
  getGlobalStatusStr,
  getWoDispatchBadgeProps,
  cleanOdpStr,
  formatDateDisplay
} from '../utils';
import { getExpDateDisplay, buildCustomerWaLink } from '../utils/customerHelpers';

const getStatusBadgeColor = (statusStr) => {
  const s = String(statusStr || '').toUpperCase();
  if (s === 'PENDING' || s.includes('PENDING')) return 'bg-blue-100 text-blue-700 border-blue-200';
  if (s === 'KENDALA' || s.includes('KENDALA')) return 'bg-rose-100 text-rose-700 border-rose-200';
  if (s === 'SUSPEND') return 'bg-orange-100 text-orange-800 border-orange-200';
  if (s === 'READY TO DISMANTLE') return 'bg-amber-900/10 text-amber-800 border-amber-800/30';
  return 'bg-amber-100 text-amber-700 border-amber-200';
};

const MONTH_NAMES_ID = ['jan', 'feb', 'mar', 'apr', 'mei', 'jun', 'jul', 'agu', 'sep', 'okt', 'nov', 'des'];

const parseConfirmedTag = (rawText) => {
  const m = String(rawText || '').match(/\[Terkonfirmasi\s*[:•\-]\s*([^\]]+)\]/i);
  if (!m) return null;
  const raw = m[1].trim();
  const normalized = raw
    .replace(/\s*•\s*Jam\s*/gi, ' - ')
    .replace(/\s*•\s*/g, ' - ')
    .replace(/\b(\d{1,2}:\d{2})$/, '$1 WIB');

  const timeMatch = normalized.match(/(\d{1,2})[:.](\d{2})/);
  const timeVal = timeMatch ? `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}` : '23:59';

  const dateMatch = normalized.match(/(\d{1,2})\s+([a-zA-Z]{3})/);
  let scheduleYMD = '';
  if (dateMatch) {
    const dd = dateMatch[1].padStart(2, '0');
    const mIdx = MONTH_NAMES_ID.indexOf(dateMatch[2].toLowerCase());
    if (mIdx >= 0) {
      const now = new Date();
      let yyyy = now.getFullYear();
      if (mIdx < now.getMonth() - 6) yyyy += 1;
      else if (mIdx > now.getMonth() + 6) yyyy -= 1;
      scheduleYMD = `${yyyy}-${String(mIdx + 1).padStart(2, '0')}-${dd}`;
    }
  }

  return {
    label: normalized,
    scheduleYMD,
    timeVal,
    sortKey: `${scheduleYMD || '9999-99-99'} ${timeVal}`
  };
};

const stripConfirmTag = (str) =>
  String(str || '').replace(/\s*•?\s*\[Terkonfirmasi[^\]]*\]/gi, '').trim();

export default function WorkOrderView({
  pelangganData = [],
  woDispatchData = [],
  odpData = [],
  petugasList = [],
  isLoading = false,
  onRefresh,
  onGoToCoverage,
  onLocalPelangganUpdate,
  onLocalWoDispatchAdd,
  onLocalWoDispatchDelete,
  currentUser
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearch = useDeferredValue(searchTerm);
  const [stationFilter, setStationFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('SCHEDULE_ASC'); // 'SCHEDULE_ASC' | 'SCHEDULE_DESC' | 'UNASSIGNED_FIRST' | 'REG_ASC' | 'REG_DESC'
  const [quickFilter, setQuickFilter] = useState('ALL'); // 'ALL' | 'UNASSIGNED' | 'ASSIGNED' | 'TODAY' | 'TOMORROW' | 'UPCOMING' | 'PAST'
  const [actionModal, setActionModal] = useState({ isOpen: false, type: null, data: null, initialTask: null });
  const [selectedCustomerForCoverage, setSelectedCustomerForCoverage] = useState(null);
  const [copiedId, setCopiedId] = useState('');
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [waitingActivityMap, setWaitingActivityMap] = useState(() => new Map());
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 15;

  useEffect(() => {
    setCurrentPage(1);
  }, [deferredSearch, stationFilter, sortBy, quickFilter]);

  useEffect(() => {
    let cancelled = false;
    const loadWaitingActivity = async () => {
      try {
        const { data, error } = await supabase
          .from('activity_logs')
          .select('created_at,username,user_name,action,metadata')
          .in('action', ['UPDATE_PELANGGAN', 'TAMBAH_PELANGGAN'])
          .order('created_at', { ascending: false })
          .limit(500);
        if (cancelled || error || !Array.isArray(data)) return;
        const map = new Map();
        for (const row of data) {
          const idPel = String(row?.metadata?.idPelanggan || '').trim().toUpperCase();
          if (!idPel || map.has(idPel)) continue;
          const actorName = String(row.user_name || row.username || '').trim();
          if (actorName || row.created_at) {
            map.set(idPel, { user: actorName || '-', date: row.created_at || '' });
          }
        }
        setWaitingActivityMap(map);
      } catch (_e) {}
    };
    loadWaitingActivity();
    return () => { cancelled = true; };
  }, [pelangganData]);

  const todayYMD = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);

  const tomorrowYMD = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);

  const activeWoMap = useMemo(() => {
    const map = new Map();
    (woDispatchData || []).forEach(w => {
      const id = String(w.id_pelanggan || w.idPelanggan || '').trim().toUpperCase();
      const status = String(w.status_wo || w.statusWo || 'DISPATCHED').toUpperCase();
      if (id && status !== 'DONE' && status !== 'CANCELLED') {
        const u = w.petugas_username || w.petugas || '';
        const uname = u ? (u.startsWith('@') ? u : `@${u}`) : '';
        map.set(id, {
          id: w.id,
          petugas: w.petugas,
          username: uname,
          tanggal: w.tanggal_wo || w.tanggalWo,
          tipe: w.tipe_wo || w.tipeWo,
          status,
          alasanDismantle: w.alasan_dismantle,
          catatan: w.catatan
        });
      }
    });
    return map;
  }, [woDispatchData]);

  // Kumpulkan seluruh pelanggan yang belum selesai dan sudah terkonfirmasi jadwalnya
  const confirmedItems = useMemo(() => {
    const list = [];
    (pelangganData || []).forEach(item => {
      const statusStr = String(getGlobalStatusStr(item) || '').toUpperCase();
      if (statusStr === 'AKTIF' || statusStr === 'DONE' || statusStr === 'DISMANTLED') return;

      const idUpper = String(item.idPelanggan || '').trim().toUpperCase();
      const activeDispatch = item.activeWo || (idUpper ? activeWoMap.get(idUpper) : null);

      const dispatchNote = activeDispatch?.catatan || activeDispatch?.catatan_kendala || '';
      const customerNote = item.catatanWaiting || (item.catatan && item.catatan !== item.alamat ? item.catatan : '');
      const parsed = parseConfirmedTag(dispatchNote) || parseConfirmedTag(customerNote);

      if (!parsed) return;

      const cleanNote = stripConfirmTag(customerNote) || stripConfirmTag(item.catatanPending || item.issueKendala || '');
      const rawTech = activeDispatch ? String(activeDispatch.petugas || activeDispatch.username || '').trim() : '';
      const techLabel = rawTech ? (rawTech.includes(' ') ? rawTech.replace(/^@/, '') : rawTech) : '';

      let scheduleTag = '';
      let daysDiff = null;
      if (parsed.scheduleYMD) {
        const [sy, sm, sd] = parsed.scheduleYMD.split('-').map(Number);
        const [ty, tm, td] = todayYMD.split('-').map(Number);
        const schedUtc = Date.UTC(sy, sm - 1, sd);
        const todayUtc = Date.UTC(ty, tm - 1, td);
        daysDiff = Math.round((schedUtc - todayUtc) / 86400000);
        if (daysDiff === 0) scheduleTag = 'TODAY';
        else if (daysDiff === 1) scheduleTag = 'TOMORROW';
        else if (daysDiff > 1) scheduleTag = 'UPCOMING';
        else if (daysDiff < 0) scheduleTag = 'PAST';
      }

      list.push({
        item,
        statusStr,
        activeDispatch,
        isAssigned: Boolean(activeDispatch),
        techLabel,
        confirmed: parsed,
        scheduleTag,
        daysDiff,
        cleanNote
      });
    });

    list.sort((a, b) => a.confirmed.sortKey.localeCompare(b.confirmed.sortKey));
    return list;
  }, [pelangganData, activeWoMap, todayYMD, tomorrowYMD]);

  const stations = useMemo(() => {
    const set = new Set();
    confirmedItems.forEach(entry => {
      const st = toProperCase(entry.item.stasiun);
      if (st) set.add(st);
    });
    return Array.from(set).sort();
  }, [confirmedItems]);

  const stats = useMemo(() => {
    let unassigned = 0;
    let assigned = 0;
    let today = 0;
    let tomorrow = 0;
    let upcoming = 0;
    let past = 0;
    confirmedItems.forEach(e => {
      if (e.isAssigned) assigned++;
      else unassigned++;
      if (e.scheduleTag === 'TODAY') today++;
      else if (e.scheduleTag === 'TOMORROW') tomorrow++;
      else if (e.scheduleTag === 'UPCOMING') upcoming++;
      else if (e.scheduleTag === 'PAST') past++;
    });
    return { total: confirmedItems.length, unassigned, assigned, today, tomorrow, upcoming, past };
  }, [confirmedItems]);

  const filteredItems = useMemo(() => {
    const q = (deferredSearch || '').trim().toLowerCase();
    const list = confirmedItems.filter(entry => {
      if (stationFilter !== 'ALL' && toProperCase(entry.item.stasiun) !== stationFilter) return false;
      if (quickFilter === 'UNASSIGNED' && entry.isAssigned) return false;
      if (quickFilter === 'ASSIGNED' && !entry.isAssigned) return false;
      if (quickFilter === 'TODAY' && entry.scheduleTag !== 'TODAY') return false;
      if (quickFilter === 'TOMORROW' && entry.scheduleTag !== 'TOMORROW') return false;
      if (quickFilter === 'UPCOMING' && entry.scheduleTag !== 'UPCOMING') return false;
      if (quickFilter === 'PAST' && entry.scheduleTag !== 'PAST') return false;

      if (q) {
        const hay = [
          entry.item.idPelanggan,
          entry.item.namaPelanggan,
          entry.item.alamat,
          entry.item.stasiun,
          entry.item.nomorHp,
          entry.techLabel,
          entry.confirmed.label,
          entry.cleanNote
        ].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const getRegTime = (it) => {
      const raw = it.tanggalRegistrasi || it.createdAt || '';
      const t = Date.parse(raw);
      return Number.isNaN(t) ? 0 : t;
    };

    return [...list].sort((a, b) => {
      if (sortBy === 'SCHEDULE_DESC') {
        return b.confirmed.sortKey.localeCompare(a.confirmed.sortKey);
      }
      if (sortBy === 'UNASSIGNED_FIRST') {
        if (a.isAssigned !== b.isAssigned) return a.isAssigned ? 1 : -1;
        return a.confirmed.sortKey.localeCompare(b.confirmed.sortKey);
      }
      if (sortBy === 'REG_ASC') {
        return getRegTime(a.item) - getRegTime(b.item);
      }
      if (sortBy === 'REG_DESC') {
        return getRegTime(b.item) - getRegTime(a.item);
      }
      return a.confirmed.sortKey.localeCompare(b.confirmed.sortKey);
    });
  }, [confirmedItems, stationFilter, quickFilter, deferredSearch, sortBy]);

  const handleCopy = (text, key) => {
    if (!text) return;
    navigator.clipboard.writeText(String(text));
    setCopiedId(key);
    setTimeout(() => setCopiedId(prev => prev === key ? '' : prev), 1500);
  };

  const handleCopySummary = () => {
    if (filteredItems.length === 0) return;
    const now = new Date();
    const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const stamp = `${String(now.getDate()).padStart(2, '0')} ${monthLabels[now.getMonth()]} ${now.getFullYear()}, ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} WIB`;
    const filterLabelMap = {
      ALL: '',
      UNASSIGNED: 'Belum Ditugaskan',
      ASSIGNED: 'Sudah Ditugaskan',
      TODAY: 'Jadwal Hari Ini',
      TOMORROW: 'Jadwal Besok',
      UPCOMING: 'Jadwal Mendatang',
      PAST: 'Lewat Jadwal'
    };
    const unassignedCount = filteredItems.filter(e => !e.isAssigned).length;
    const assignedCount = filteredItems.length - unassignedCount;
    const scopeParts = [
      stationFilter === 'ALL' ? 'Semua Stasiun' : `Stasiun ${stationFilter}`,
      filterLabelMap[quickFilter] || null,
      `${filteredItems.length} WO (${assignedCount} Ditugaskan, ${unassignedCount} Belum Ditugaskan)`
    ].filter(Boolean);

    const lines = [
      '*REKAP WORK ORDER TERKONFIRMASI*',
      scopeParts.join(' · '),
      `Diperbarui: ${stamp}`,
      ''
    ];

    // Kelompokkan per stasiun dengan tetap menjaga urutan filter aktif
    const groupedByStation = new Map();
    filteredItems.forEach(entry => {
      const stName = toProperCase(entry.item.stasiun) || 'Lainnya';
      if (!groupedByStation.has(stName)) groupedByStation.set(stName, []);
      groupedByStation.get(stName).push(entry);
    });

    let globalIdx = 1;
    groupedByStation.forEach((entries, stName) => {
      lines.push(`*STASIUN ${stName.toUpperCase()} (${entries.length} WO)*`);
      lines.push('');

      entries.forEach(({ item, isAssigned, techLabel, confirmed, cleanNote }) => {
        const custName = String(item.namaPelanggan || 'Tanpa Nama').trim();
        const techText = isAssigned ? techLabel : 'Belum Ditugaskan';
        lines.push(`${globalIdx}. *${String(item.idPelanggan || '-').trim()} — ${custName}*`);
        lines.push(`   • *Stasiun:* ${stName}`);
        if (item.nomorHp) lines.push(`   • *WhatsApp:* ${String(item.nomorHp).trim()}`);
        if (item.alamat) lines.push(`   • *Alamat:* ${String(item.alamat).trim()}`);
        if (item.latitude && item.longitude) {
          lines.push(`   • *Maps:* https://maps.google.com/?q=${String(item.latitude).trim()},${String(item.longitude).trim()}`);
        }
        lines.push(`   • *Jadwal:* ${confirmed.label}`);
        lines.push(`   • *Teknisi:* ${techText}`);
        if (cleanNote) lines.push(`   • *Catatan:* ${cleanNote}`);
        lines.push('');
        globalIdx++;
      });
    });

    navigator.clipboard.writeText(lines.join('\n').trim());
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  const renderCopyBtn = (text, key, label = 'Salin') => {
    if (!text || text === '-') return null;
    const isCopied = copiedId === key;
    return (
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); handleCopy(text, key); }}
        className={`inline-flex items-center justify-center p-0.5 rounded transition-colors shrink-0 cursor-pointer ${isCopied ? 'text-emerald-600' : 'text-slate-300 hover:text-blue-600'}`}
        title={isCopied ? 'Tersalin!' : `${label}: ${text}`}
      >
        <Icon name={isCopied ? 'check' : 'copy'} size={11} />
      </button>
    );
  };

  // Pre-index ODP & port terpakai untuk indikator status coverage cepat (selaras dengan Data Pelanggan)
  const parsedOdpsForCoverage = useMemo(() => {
    if (!Array.isArray(odpData) || odpData.length === 0) return [];
    const activeCustMap = {};
    const odpWithCustSet = new Set();
    (pelangganData || []).forEach(c => {
      const ikr = String(c.ikr || c.statusIkr || '').toLowerCase();
      const akt = String(c.aktivasi || c.statusAktivasi || '').toLowerCase();
      if (ikr === 'sudah' || akt === 'sudah' || akt === 'aktif') {
        const rawOdp = String(c.odpAktual || c.odp || '').trim();
        if (!rawOdp || rawOdp === '-') return;
        const kClean = cleanOdpStr(rawOdp);
        if (kClean) odpWithCustSet.add(kClean);
        const keys = new Set([kClean, cleanOdpStr(rawOdp.split(/\s+/)[0])].filter(Boolean));
        keys.forEach(k => { activeCustMap[k] = (activeCustMap[k] || 0) + 1; });
      }
    });

    const list = [];
    for (let i = 0; i < odpData.length; i++) {
      const o = odpData[i];
      let lat = parseFloat(String(o.latitude || '').trim().replace(',', '.'));
      let lng = parseFloat(String(o.longitude || '').trim().replace(',', '.'));
      if (lat > 0 && lng < 0) { const t = lat; lat = lng; lng = t; }
      if (isNaN(lat) || isNaN(lng) || (lat === 0 && lng === 0) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
      const cap = Number(o.kapasitas) || 8;
      const kodeOdp = o.kodeOdp || o.kode_odp || o['Kode ODP'] || o.label || '';
      const kClean = cleanOdpStr(kodeOdp);
      const used = odpWithCustSet.has(kClean) ? (activeCustMap[kClean] || 0) : (Number(o.portTerpakai ?? o.port_terpakai) || 0);
      list.push({
        kodeOdp,
        lat,
        lng,
        cap,
        used,
        available: Math.max(0, cap - used),
        isFull: cap > 0 && used >= cap
      });
    }
    return list;
  }, [odpData, pelangganData]);

  const coverageStatusById = useMemo(() => {
    const map = new Map();
    if (parsedOdpsForCoverage.length === 0 || filteredItems.length === 0) return map;
    const R = 6371e3;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const calcDist = (lat1, lon1, lat2, lon2) => {
      const dLat = toRad(lat2 - lat1);
      const dLon = toRad(lon2 - lon1);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };

    for (let idx = 0; idx < filteredItems.length; idx++) {
      const item = filteredItems[idx].item;
      const key = item.idPelanggan || idx;
      let lat = parseFloat(String(item.latitude || '').trim().replace(',', '.'));
      let lng = parseFloat(String(item.longitude || '').trim().replace(',', '.'));
      if (lat > 0 && lng < 0) { const t = lat; lat = lng; lng = t; }
      if (isNaN(lat) || isNaN(lng) || (lat === 0 && lng === 0) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;

      let minDist = Infinity;
      let closestOdp = null;
      let minAvailDist = Infinity;
      let closestAvailOdp = null;

      for (let i = 0; i < parsedOdpsForCoverage.length; i++) {
        const odp = parsedOdpsForCoverage[i];
        const dist = calcDist(lat, lng, odp.lat, odp.lng);
        if (dist < minDist) {
          minDist = dist;
          closestOdp = { ...odp, distance: Math.round(dist) };
        }
        if (!odp.isFull && dist < minAvailDist) {
          minAvailDist = dist;
          closestAvailOdp = { ...odp, distance: Math.round(dist) };
        }
      }

      const primary = (closestAvailOdp && closestAvailOdp.distance <= 150) ? closestAvailOdp : closestOdp;
      if (primary && primary.distance <= 150) {
        if (!primary.isFull) {
          map.set(key, {
            icon: 'check-circle',
            colorClass: 'text-emerald-600',
            bgClass: 'bg-emerald-50 border-emerald-200',
            title: `Tercover (${primary.distance}m — ${primary.kodeOdp}, sisa ${primary.available}/${primary.cap} port)`
          });
        } else {
          map.set(key, {
            icon: 'alert-triangle',
            colorClass: 'text-amber-500',
            bgClass: 'bg-amber-50 border-amber-200',
            title: `Port Penuh (${primary.distance}m — ${primary.kodeOdp}, ${primary.used}/${primary.cap})`
          });
        }
      } else {
        map.set(key, {
          icon: 'x-circle',
          colorClass: 'text-rose-500',
          bgClass: 'bg-rose-50 border-rose-200',
          title: primary ? `Luar Jangkauan (${primary.distance}m — terdekat ${primary.kodeOdp})` : 'Di Luar Jangkauan (> 150m)'
        });
      }
    }
    return map;
  }, [filteredItems, parsedOdpsForCoverage]);

  const kpiCards = [
    {
      id: 'ALL',
      label: 'TERKONFIRMASI',
      count: stats.total,
      icon: 'clipboard-check',
      iconBg: 'bg-blue-50 text-blue-600',
      activeBg: 'bg-blue-600 border-blue-600 text-white shadow-sm'
    },
    {
      id: 'UNASSIGNED',
      label: 'BELUM DITUGASKAN',
      count: stats.unassigned,
      icon: 'clock',
      iconBg: 'bg-amber-50 text-amber-600',
      activeBg: 'bg-amber-600 border-amber-600 text-white shadow-sm'
    },
    {
      id: 'ASSIGNED',
      label: 'SUDAH DITUGASKAN',
      count: stats.assigned,
      icon: 'user-check',
      iconBg: 'bg-emerald-50 text-emerald-600',
      activeBg: 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
    },
    {
      id: 'TODAY',
      label: 'HARI INI',
      count: stats.today,
      icon: 'calendar',
      iconBg: 'bg-indigo-50 text-indigo-600',
      activeBg: 'bg-indigo-600 border-indigo-600 text-white shadow-sm'
    },
    {
      id: 'TOMORROW',
      label: 'BESOK',
      count: stats.tomorrow,
      icon: 'calendar-clock',
      iconBg: 'bg-sky-50 text-sky-600',
      activeBg: 'bg-sky-600 border-sky-600 text-white shadow-sm'
    },
    {
      id: 'UPCOMING',
      label: 'MENDATANG',
      count: stats.upcoming,
      icon: 'calendar-days',
      iconBg: 'bg-violet-50 text-violet-600',
      activeBg: 'bg-violet-600 border-violet-600 text-white shadow-sm'
    },
    {
      id: 'PAST',
      label: 'LEWAT JADWAL',
      count: stats.past,
      icon: 'alert-triangle',
      iconBg: 'bg-rose-50 text-rose-600',
      activeBg: 'bg-rose-600 border-rose-600 text-white shadow-sm'
    }
  ];

  const isPageLoading = isLoading && (!pelangganData || pelangganData.length === 0);

  return (
    <div className="w-full h-full flex flex-col page-enter relative min-h-0 md:px-2 pb-2">
      {/* KPI SUMMARY CARDS (IDENTIK DENGAN DATA PELANGGAN - 7 CARD) */}
      <div className="flex overflow-x-auto no-scrollbar sm:grid sm:grid-cols-4 lg:grid-cols-7 gap-2 sm:gap-3.5 mb-2 sm:mb-4 shrink-0">
        {isPageLoading ? (
          Array.from({ length: 7 }).map((_, i) => (
            <div
              key={i}
              className="shrink-0 min-w-[116px] sm:min-w-0 sm:w-full px-2.5 sm:px-4 py-2 sm:py-3 min-h-[52px] sm:min-h-0 rounded-xl sm:rounded-2xl border border-slate-200/80 bg-white flex flex-col justify-between animate-pulse"
            >
              <div className="flex items-center justify-between mb-1 sm:mb-1.5">
                <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-md sm:rounded-lg bg-slate-200/70"></div>
                <div className="h-4 sm:h-6 w-8 sm:w-10 bg-slate-200/80 rounded-md"></div>
              </div>
              <div className="h-2 sm:h-2.5 w-14 sm:w-20 bg-slate-200/60 rounded mt-1"></div>
            </div>
          ))
        ) : kpiCards.map(card => {
          const isActive = quickFilter === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => setQuickFilter(isActive && card.id !== 'ALL' ? 'ALL' : card.id)}
              className={`shrink-0 min-w-[116px] sm:min-w-0 sm:w-full text-left px-2.5 sm:px-4 py-2 sm:py-3 min-h-[52px] sm:min-h-0 rounded-xl sm:rounded-2xl border transition-all cursor-pointer active:scale-[0.98] flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 ${
                isActive
                  ? card.activeBg
                  : 'bg-white border-slate-200/80 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5 mb-1.5">
                <div className={`w-6 h-6 sm:w-8 sm:h-8 rounded-md sm:rounded-lg flex items-center justify-center shrink-0 ${isActive ? 'bg-white/20 text-white' : card.iconBg}`}>
                  <Icon name={card.icon} size={13} className="sm:w-[15px] sm:h-[15px]" />
                </div>
                <span className={`text-base sm:text-xl font-bold tabular-nums ${isActive ? 'text-white' : 'text-slate-800'}`}>
                  {card.count}
                </span>
              </div>
              <span className={`text-[9px] sm:text-[10px] font-bold uppercase tracking-wider truncate ${isActive ? 'text-white/90' : 'text-slate-400'}`}>
                {card.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* TOOLBAR CARD (IDENTIK DENGAN DATA PELANGGAN) */}
      <div className="bg-white p-2.5 sm:p-4 rounded-lg sm:rounded-xl border border-slate-200/80 flex flex-col md:flex-row gap-2.5 sm:gap-4 justify-between items-center relative z-30 mb-2.5 sm:mb-4 shrink-0">
        <div className="relative w-full md:w-96 flex-1">
          <Icon name="search" className="absolute left-2.5 sm:left-3 top-1/2 transform -translate-y-1/2 text-slate-400 sm:w-[18px] sm:h-[18px] pointer-events-none" size={14} />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari ID Pelanggan, Nama, Alamat, Stasiun, atau Teknisi..."
            className="w-full pl-8 sm:pl-10 pr-3 sm:pr-4 py-1.5 sm:py-2.5 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-all text-xs sm:text-sm text-slate-700 placeholder:text-slate-400"
          />
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full md:w-auto sm:justify-end shrink-0">
          <select
            value={stationFilter}
            onChange={(e) => setStationFilter(e.target.value)}
            className="w-full sm:w-auto px-2.5 sm:px-4 py-1.5 sm:py-2.5 bg-white border border-slate-200 rounded-lg text-xs sm:text-sm font-semibold text-slate-600 focus:outline-none focus:border-blue-500 cursor-pointer hover:bg-slate-50 transition-colors"
          >
            <option value="ALL">Semua Stasiun ({stations.length})</option>
            {stations.map(st => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>

          <div className="relative w-full sm:w-auto inline-flex items-center">
            <Icon name="arrow-up-down" size={14} className="absolute left-2.5 sm:left-3 text-slate-400 pointer-events-none" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Urutkan Work Order"
              className="w-full sm:w-auto pl-8 pr-3 sm:pr-4 py-1.5 sm:py-2.5 bg-white border border-slate-200 rounded-lg text-xs sm:text-sm font-semibold text-slate-600 focus:outline-none focus:border-blue-500 cursor-pointer hover:bg-slate-50 transition-colors"
            >
              <option value="SCHEDULE_ASC">Jadwal Terdekat</option>
              <option value="SCHEDULE_DESC">Jadwal Terjauh</option>
              <option value="UNASSIGNED_FIRST">Belum Ditugaskan</option>
              <option value="REG_ASC">Tgl Reg Terlama</option>
              <option value="REG_DESC">Tgl Reg Terbaru</option>
            </select>
          </div>

          <button
            type="button"
            onClick={handleCopySummary}
            disabled={filteredItems.length === 0}
            className={`col-span-2 sm:col-span-1 w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-1.5 sm:py-2.5 rounded-lg text-xs sm:text-sm font-semibold border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed sm:order-first ${
              copiedSummary
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
            }`}
            title="Salin ringkasan daftar WO terkonfirmasi sesuai filter aktif"
          >
            <Icon name={copiedSummary ? 'check' : 'clipboard-copy'} size={14} />
            <span>{copiedSummary ? `Tersalin (${filteredItems.length})` : 'Salin Ringkasan'}</span>
          </button>
        </div>
      </div>

      {/* TABLE CONTAINER CARD (IDENTIK DENGAN DATA PELANGGAN) */}
      <div className="bg-white rounded-lg sm:rounded-xl border border-slate-200/80 flex flex-col flex-1 min-h-0 overflow-hidden">
        {/* TABLE / EMPTY STATE / SKELETON LOADING */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar">
          {isPageLoading ? (
            <>
              {/* DESKTOP SKELETON */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm text-left relative border-separate border-spacing-0">
                  <thead className="sticky top-0 z-20 bg-slate-50 text-slate-500 font-bold">
                    <tr className="[&>th]:border-b [&>th]:border-slate-200">
                      <th className="px-4 py-3.5 min-w-[185px] max-w-[230px] text-left text-xs uppercase tracking-wider font-bold whitespace-nowrap">Informasi Pelanggan</th>
                      <th className="px-4 py-3.5 min-w-[200px] max-w-[270px] text-left text-xs uppercase tracking-wider font-bold whitespace-nowrap">Alamat Pelanggan</th>
                      <th className="px-4 py-3.5 min-w-[195px] max-w-[240px] text-left text-xs uppercase tracking-wider font-bold whitespace-nowrap">Tagihan &amp; Paket</th>
                      <th className="px-4 py-3.5 min-w-[145px] max-w-[190px] text-left text-xs uppercase tracking-wider font-bold whitespace-nowrap">Sales &amp; IKR</th>
                      <th className="px-4 py-3.5 min-w-[200px] max-w-[260px] text-left text-xs uppercase tracking-wider font-bold whitespace-nowrap">STATUS</th>
                      <th className="px-3 py-3.5 w-32 text-center text-xs uppercase tracking-wider font-bold shrink-0 whitespace-nowrap">AKSI</th>
                    </tr>
                  </thead>
                  <tbody className="[&>tr>td]:border-b [&>tr>td]:border-slate-100 [&>tr:last-child>td]:border-b-0">
                    {Array.from({ length: 8 }).map((_, idx) => (
                      <tr key={idx} className="animate-pulse">
                        <td className="px-4 py-3 min-w-[185px]">
                          <div className="space-y-1.5">
                            <div className="h-3.5 w-16 bg-slate-200 rounded"></div>
                            <div className="h-4 w-32 bg-slate-200 rounded"></div>
                            <div className="h-3 w-24 bg-slate-100 rounded"></div>
                          </div>
                        </td>
                        <td className="px-4 py-3 min-w-[200px] max-w-[270px]">
                          <div className="space-y-1.5">
                            <div className="h-3.5 w-48 bg-slate-200 rounded"></div>
                            <div className="h-3 w-36 bg-slate-100 rounded"></div>
                          </div>
                        </td>
                        <td className="px-4 py-3 min-w-[175px]">
                          <div className="space-y-1.5">
                            <div className="h-3.5 w-28 bg-slate-200 rounded"></div>
                            <div className="h-3 w-24 bg-slate-100 rounded"></div>
                          </div>
                        </td>
                        <td className="px-4 py-3 min-w-[145px]">
                          <div className="space-y-1.5">
                            <div className="h-3.5 w-20 bg-slate-200 rounded"></div>
                            <div className="h-3 w-24 bg-slate-100 rounded"></div>
                          </div>
                        </td>
                        <td className="px-4 py-3 min-w-[200px] max-w-[260px]">
                          <div className="flex items-center gap-2">
                            <div className="h-5 w-16 bg-slate-200 rounded-full"></div>
                            <div className="h-4 w-14 bg-slate-100 rounded-md"></div>
                          </div>
                          <div className="h-5 w-40 bg-slate-100 rounded-md mt-2"></div>
                        </td>
                        <td className="px-3 py-3 text-center w-28">
                          <div className="flex justify-center gap-1.5">
                            <div className="w-7 h-7 bg-slate-100 rounded-lg"></div>
                            <div className="w-7 h-7 bg-slate-100 rounded-lg"></div>
                            <div className="w-7 h-7 bg-slate-100 rounded-lg"></div>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* MOBILE SKELETON */}
              <div className="md:hidden divide-y divide-slate-100">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <div key={idx} className="p-3.5 space-y-2.5 animate-pulse">
                    <div className="flex justify-between items-center">
                      <div className="h-4 w-28 bg-slate-200 rounded"></div>
                      <div className="h-3 w-16 bg-slate-100 rounded"></div>
                    </div>
                    <div className="h-3 w-full bg-slate-100 rounded"></div>
                    <div className="flex gap-2">
                      <div className="h-5 w-36 bg-slate-200 rounded-md"></div>
                      <div className="h-5 w-24 bg-slate-100 rounded-md"></div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : filteredItems.length === 0 ? (
            <div className="py-20 px-4 text-center flex flex-col items-center justify-center text-slate-400">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 text-slate-400 flex items-center justify-center mb-3">
                <Icon name="clipboard-check" size={22} />
              </div>
              <p className="text-sm font-bold text-slate-700">Belum ada Work Order terkonfirmasi</p>
              <p className="text-xs text-slate-400 mt-1 max-w-md">
                Tandai konfirmasi jadwal pemasangan pada pelanggan berstatus Waiting/Pending atau melalui penugasan WO agar muncul di daftar siap eksekusi ini.
              </p>
            </div>
          ) : (
            <>
              {/* DESKTOP TABLE (IDENTIK DENGAN DATA PELANGGAN) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm text-left relative border-separate border-spacing-0">
                  <thead className="sticky top-0 z-20 bg-slate-50 text-slate-500 font-bold">
                    <tr className="[&>th]:border-b [&>th]:border-slate-200">
                      <th className="px-4 py-3.5 min-w-[185px] max-w-[230px] text-left text-xs uppercase tracking-wider font-bold whitespace-nowrap">Informasi Pelanggan</th>
                      <th className="px-4 py-3.5 min-w-[200px] max-w-[270px] text-left text-xs uppercase tracking-wider font-bold whitespace-nowrap">Alamat Pelanggan</th>
                      <th className="px-4 py-3.5 min-w-[195px] max-w-[240px] text-left text-xs uppercase tracking-wider font-bold whitespace-nowrap">Tagihan &amp; Paket</th>
                      <th className="px-4 py-3.5 min-w-[145px] max-w-[190px] text-left text-xs uppercase tracking-wider font-bold whitespace-nowrap">Sales &amp; IKR</th>
                      <th className="px-4 py-3.5 min-w-[200px] max-w-[260px] text-left text-xs uppercase tracking-wider font-bold whitespace-nowrap">STATUS</th>
                      <th className="px-3 py-3.5 w-32 text-center text-xs uppercase tracking-wider font-bold shrink-0 whitespace-nowrap">AKSI</th>
                    </tr>
                  </thead>
                  <tbody className="[&>tr>td]:border-b [&>tr>td]:border-slate-100 [&>tr:last-child>td]:border-b-0">
                    {filteredItems.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE).map(({ item, statusStr, activeDispatch, isAssigned, techLabel, confirmed, scheduleTag, daysDiff, cleanNote }, idx) => {
                      const statusColor = getStatusBadgeColor(statusStr);
                      const badgeProps = activeDispatch ? getWoDispatchBadgeProps(activeDispatch, item) : null;
                      const waUrl = buildCustomerWaLink(item, statusStr, currentUser, confirmed?.label || '');
                      const tglReg = formatDateDisplay(item.tanggalRegistrasi || item.createdAt || '');
                      const hasCoords = Boolean(item.latitude && item.longitude);
                      const latLongStr = hasCoords ? `${String(item.latitude).trim()}, ${String(item.longitude).trim()}` : '';
                      const covBadge = coverageStatusById.get(item.idPelanggan || idx);

                      const sp = String(item.statusPartner || '').trim();
                      const spLower = sp.toLowerCase();
                      const isDibatalkan = spLower === 'cancel' || spLower === 'dibatalkan';
                      const payStatLower = String(item.statusPembayaran || '').toLowerCase();
                      const waitingLabel = (sp && !isDibatalkan)
                        ? sp
                        : ((payStatLower.includes('menunggu pembayaran') || payStatLower === 'waiting-first-payment')
                            ? 'Menunggu Pembayaran Pertama'
                            : '');
                      const waitingBadgeClass = spLower.includes('proses wo')
                        ? 'bg-[#158028] text-white border-transparent'
                        : (spLower.includes('penugasan')
                            ? 'bg-[#8657f1] text-white border-transparent'
                            : 'bg-[#0070d2] text-white border-transparent');

                      const actLog = waitingActivityMap.get(String(item.idPelanggan || '').trim().toUpperCase());
                      const metaUser = statusStr === 'PENDING'
                        ? (item.reporterPending || item.reporter_pending || actLog?.user || '-')
                        : statusStr === 'KENDALA'
                          ? (item.reporterKendala || item.reporter_kendala || actLog?.user || '-')
                          : (actLog?.user || item.petugasIkr || item.petugasAktivasi || item.reporterPending || item.reporterKendala || '-');
                      const metaDate = formatDateDisplay(actLog?.date || item.updatedAt || item.createdAt || '');

                      return (
                        <tr key={item.idPelanggan || idx} className="hover:bg-slate-50 transition-colors">
                          {/* 1. INFORMASI PELANGGAN */}
                          <td className="px-4 py-3 min-w-[185px] max-w-[230px] align-top">
                            <div className="flex flex-col gap-0.5">
                              <div className="flex items-center gap-1">
                                <span className="font-mono font-bold text-slate-700 text-xs" title={item.idPelanggan}>{item.idPelanggan || '-'}</span>
                                {renderCopyBtn(item.idPelanggan, `id-${item.idPelanggan || idx}`, 'Salin ID')}
                              </div>
                              <div className="flex items-center gap-1 min-w-0">
                                <span className="font-bold text-slate-800 text-xs sm:text-[13px] truncate" title={item.namaPelanggan}>{item.namaPelanggan || 'Tanpa Nama'}</span>
                                {renderCopyBtn(item.namaPelanggan, `nama-${item.idPelanggan || idx}`, 'Salin Nama')}
                              </div>
                              <div className="flex items-center gap-1 min-w-0">
                                {waUrl ? (
                                  <a href={waUrl} target="_blank" rel="noreferrer" className="text-[11px] text-emerald-700 hover:text-emerald-800 hover:underline font-medium truncate tabular-nums">
                                    {item.nomorHp}
                                  </a>
                                ) : (
                                  <span className="text-[11px] text-slate-400">-</span>
                                )}
                                {renderCopyBtn(item.nomorHp, `hp-${item.idPelanggan || idx}`, 'Salin No. HP')}
                              </div>
                              <div className="text-[10px] text-slate-400 mt-0.5 leading-tight tabular-nums">
                                <span>Tgl Reg: </span>
                                <span className="text-slate-600 font-medium">{tglReg || '-'}</span>
                              </div>
                            </div>
                          </td>

                          {/* 2. ALAMAT PELANGGAN */}
                          <td className="px-4 py-3 min-w-[200px] max-w-[270px] align-top">
                            <div className="flex flex-col gap-1">
                              <div className="flex items-start gap-1">
                                <span className="text-[11px] text-slate-600 leading-snug line-clamp-2 break-words flex-1" title={item.alamat}>
                                  {item.alamat || '-'}
                                </span>
                                {renderCopyBtn(item.alamat, `alamat-${item.idPelanggan || idx}`, 'Salin Alamat')}
                              </div>
                              <div className="flex items-center gap-1 min-w-0 text-[10.5px] leading-tight">
                                {hasCoords ? (
                                  <>
                                    <span className="font-mono text-slate-600 truncate tabular-nums" title={latLongStr}>{latLongStr}</span>
                                    {renderCopyBtn(latLongStr, `latlng-${item.idPelanggan || idx}`, 'Salin Koordinat')}
                                  </>
                                ) : (
                                  <span className="text-slate-400">-</span>
                                )}
                              </div>
                              <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-0.5">
                                {hasCoords ? (
                                  <a href={`https://maps.google.com/?q=${item.latitude},${item.longitude}`} target="_blank" rel="noreferrer" className="inline-flex items-center text-[11px] text-blue-600 hover:text-blue-700 font-semibold transition-colors">
                                    <Icon name="map-pin" size={11} className="mr-1 shrink-0" /> Maps
                                  </a>
                                ) : (
                                  <span className="inline-flex items-center text-[11px] text-slate-400">
                                    <Icon name="map-pin" size={11} className="mr-1 shrink-0" /> Maps: -
                                  </span>
                                )}

                                <div className="inline-flex items-center gap-1.5 w-fit">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedCustomerForCoverage(item)}
                                    className={`flex items-center text-[11px] font-semibold transition-colors cursor-pointer w-fit ${hasCoords
                                      ? 'text-blue-600 hover:text-blue-800'
                                      : 'text-slate-400 hover:text-slate-600'
                                    }`}
                                    title={hasCoords ? 'Cek Coverage ODP Terdekat' : 'Koordinat belum diisi'}
                                  >
                                    <Icon name="radar" size={11} className={`mr-1 shrink-0 ${hasCoords ? 'text-blue-500' : 'text-slate-400'}`} />
                                    <span>Cek Coverage</span>
                                  </button>
                                  {covBadge && (
                                    <span
                                      className={`inline-flex items-center justify-center w-4 h-4 rounded-full border ${covBadge.bgClass} ${covBadge.colorClass} cursor-help`}
                                      title={covBadge.title}
                                    >
                                      <Icon name={covBadge.icon} size={10} />
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* 3. TAGIHAN & PAKET */}
                          <td className="px-4 py-3 min-w-[195px] max-w-[240px] align-top">
                            <div className="flex flex-col gap-0.5 text-[11px] leading-snug">
                              <div className="truncate" title={item.namaPaket || '-'}>
                                <span className="text-slate-400">Paket: </span>
                                <span className="font-semibold text-slate-700">{item.namaPaket || '-'}</span>
                              </div>
                              {(item.hargaPaket !== null && item.hargaPaket !== undefined) && (
                                <div>
                                  <span className="text-slate-400">Harga: </span>
                                  <span className="font-medium text-slate-700 tabular-nums">Rp {Number(item.hargaPaket).toLocaleString('id-ID')}</span>
                                  {item.masaBerlaku ? <span className="text-slate-400"> / {item.masaBerlaku}h</span> : null}
                                </div>
                              )}
                              {item.tglBayar && (
                                <div>
                                  <span className="text-slate-400">Bayar Terakhir: </span>
                                  <span className="text-slate-700 font-medium tabular-nums">{formatDateDisplay(item.tglBayar)}</span>
                                </div>
                              )}
                              <div>
                                <span className="text-slate-400">Berakhir: </span>
                                <span className={`font-medium tabular-nums ${Number(item.telatBayarHari) > 0 ? 'text-rose-600 font-semibold' : 'text-slate-700'}`}>
                                  {getExpDateDisplay(item) || formatDateDisplay(item.tanggalBerakhir) || '-'}
                                </span>
                              </div>
                              {isDibatalkan ? (
                                <div className="mt-1">
                                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold border bg-[#e02424] text-white border-transparent">
                                    Dibatalkan
                                  </span>
                                </div>
                              ) : waitingLabel ? (
                                <div className="mt-1">
                                  <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap ${waitingBadgeClass}`}>
                                    {waitingLabel}
                                  </span>
                                </div>
                              ) : null}
                            </div>
                          </td>

                          {/* 4. SALES & IKR */}
                          <td className="px-4 py-3 min-w-[165px] max-w-[230px] align-top">
                            <div className="flex flex-col gap-0.5 text-[11px] leading-snug">
                              <div className="truncate" title={item.stasiun}>
                                <span className="text-slate-400">Stasiun: </span>
                                <span className="font-semibold text-slate-800">{toProperCase(item.stasiun) || '-'}</span>
                              </div>
                              <div className="truncate" title={item.namaSales || 'Daftar Mandiri'}>
                                <span className="text-slate-400">Sales: </span>
                                <span className={item.namaSales === 'Daftar Mandiri' || item.namaSales === '-' || !item.namaSales ? 'text-slate-500 italic' : 'text-slate-700 font-medium'}>
                                  {(item.namaSales === '-' || item.namaSales === 'Daftar Mandiri') ? 'Daftar Mandiri' : (item.namaSales || '-')}
                                </span>
                              </div>
                              <div className="mt-0.5 flex items-center gap-1 flex-wrap">
                                <span className="text-slate-400">IKR:</span>
                                {isAssigned && badgeProps ? (
                                  <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border ${badgeProps.badgeClass}`} title={badgeProps.title}>
                                    WO: {techLabel}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80">
                                    Belum Ditugaskan
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>

                          {/* 5. STATUS */}
                          <td className="px-4 py-3 min-w-[210px] max-w-[270px] align-top">
                            <div className="flex flex-col items-start gap-1.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${statusColor}`}>
                                  {statusStr === 'READY TO DISMANTLE' ? 'DISMANTLE' : statusStr}
                                </span>
                                {scheduleTag === 'TODAY' && (
                                  <span className="text-[10px] font-bold text-indigo-600">Hari Ini</span>
                                )}
                                {scheduleTag === 'TOMORROW' && (
                                  <span className="text-[10px] font-bold text-blue-600">Besok</span>
                                )}
                                {scheduleTag === 'UPCOMING' && (
                                  <span className="text-[10px] font-bold text-violet-600">
                                    {daysDiff ? `${daysDiff} Hari Lagi` : 'Mendatang'}
                                  </span>
                                )}
                                {scheduleTag === 'PAST' && (
                                  <span className="text-[10px] font-bold text-rose-600">
                                    {daysDiff ? `Lewat ${Math.abs(daysDiff)} Hari` : 'Lewat Jadwal'}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-col gap-0.5 text-[11px] leading-snug w-full">
                                {cleanNote && (
                                  <div className="line-clamp-2 break-words text-slate-700" title={cleanNote}>
                                    <span className="text-slate-400">Catatan: </span>
                                    <span className="font-medium">{cleanNote}</span>
                                  </div>
                                )}
                                {(metaUser || metaDate) && (
                                  <div className="flex items-center flex-wrap gap-x-3 gap-y-0.5 text-[11px] leading-snug">
                                    {metaUser && (
                                      <span className="truncate max-w-[140px]" title={`Updated: ${metaUser}`}>
                                        <span className="text-slate-400">Updated: </span>
                                        <span className="text-slate-600 font-medium">{metaUser}</span>
                                      </span>
                                    )}
                                    {metaDate && (
                                      <span className="shrink-0 tabular-nums" title={`Tgl: ${metaDate}`}>
                                        <span className="text-slate-400">Tgl: </span>
                                        <span className="text-slate-600 font-medium">{metaDate}</span>
                                      </span>
                                    )}
                                  </div>
                                )}
                                <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200/80 w-fit" title={`Jadwal terkonfirmasi: ${confirmed.label}`}>
                                  <Icon name="check" size={10} className="text-emerald-600 shrink-0" />
                                  <span><strong className="font-bold">Terkonfirmasi:</strong> <span className="font-medium">{confirmed.label}</span></span>
                                </span>
                              </div>
                            </div>
                          </td>

                          {/* 6. AKSI */}
                          <td className="px-3 py-3 text-center w-32 shrink-0 whitespace-nowrap align-middle">
                            <div className="inline-flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => setActionModal({ isOpen: true, type: 'confirm', data: { ...item, activeWo: activeDispatch } })}
                                className="w-7 h-7 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center transition-colors cursor-pointer shadow-2xs"
                                title="Ubah / Hapus Konfirmasi Jadwal"
                              >
                                <Icon name="calendar-check" size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setActionModal({
                                  isOpen: true,
                                  type: 'log',
                                  data: { ...item, activeWo: activeDispatch },
                                  initialTask: activeDispatch?.tipe ? String(activeDispatch.tipe).toLowerCase() : 'aktivasi'
                                })}
                                className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                                  isAssigned
                                    ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-600'
                                    : 'bg-amber-50 hover:bg-amber-100 text-amber-600'
                                }`}
                                title={isAssigned ? 'Kelola Penugasan WO' : 'Tugaskan WO ke Teknisi'}
                              >
                                <Icon name="zap" size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setActionModal({ isOpen: true, type: 'edit', data: { ...item, activeWo: activeDispatch } })}
                                className="w-7 h-7 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-600 flex items-center justify-center transition-colors cursor-pointer"
                                title="Edit Data Pelanggan"
                              >
                                <Icon name="edit-3" size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setActionModal({ isOpen: true, type: 'detail', data: { ...item, activeWo: activeDispatch } })}
                                className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition-colors cursor-pointer"
                                title="Lihat Detail Pelanggan"
                              >
                                <Icon name="chevron-right" size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* MOBILE CARD LIST (SELARAS DENGAN DATA PELANGGAN) */}
              <div className="md:hidden flex flex-col gap-2 p-2 bg-slate-50">
                {filteredItems.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE).map(({ item, statusStr, activeDispatch, isAssigned, techLabel, confirmed, scheduleTag, daysDiff, cleanNote, metaUser }, idx) => {
                  const statusColor = getStatusBadgeColor(statusStr);
                  const badgeProps = activeDispatch ? getWoDispatchBadgeProps(activeDispatch, item) : null;
                  const waLink = buildCustomerWaLink(item.nomorHp);
                  const covBadge = coverageStatusById.get(item.idPelanggan || idx);

                  const isKendala = statusStr === 'KENDALA' || statusStr.includes('KENDALA');
                  const isPending = statusStr === 'PENDING' || statusStr.includes('PENDING');
                  const boxStyle = isKendala
                    ? 'text-rose-900 bg-rose-50 border-rose-200'
                    : isPending
                      ? 'text-blue-900 bg-blue-50 border-blue-200'
                      : 'text-amber-950 bg-amber-50 border-amber-200';
                  const dividerStyle = isKendala
                    ? 'border-rose-200/70 text-rose-700'
                    : isPending
                      ? 'border-blue-200/70 text-blue-700'
                      : 'border-amber-200/70 text-amber-800';
                  const iconColor = isKendala ? 'text-rose-600' : isPending ? 'text-blue-600' : 'text-amber-600';

                  return (
                    <div key={item.idPelanggan || idx} className="p-2.5 rounded-xl border border-slate-200/80 bg-white flex flex-col gap-2 shadow-2xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="text-xs font-black text-slate-800 truncate leading-tight">{item.namaPelanggan || 'Tanpa Nama'}</h4>
                          <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                            <span className="text-[9px] font-mono font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded leading-none">{item.idPelanggan || '-'}</span>
                            <span className="text-[9px] uppercase font-bold text-slate-400 leading-none">{toProperCase(item.stasiun) || '-'}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 justify-end">
                          <span className={`px-2 py-0.5 rounded-full text-[8px] font-bold uppercase tracking-wider border ${statusColor}`}>
                            {statusStr === 'READY TO DISMANTLE' ? 'DISMANTLE' : statusStr}
                          </span>
                        </div>
                      </div>

                      <div className="text-[10px] text-slate-500 leading-snug line-clamp-2 break-words w-full" title={item.alamat}>
                        {item.alamat || 'Alamat tidak tersedia'}
                      </div>

                      {/* STATUS & JADWAL BOX */}
                      <div className={`flex flex-col gap-1 text-[9px] font-medium border p-2 rounded-md shadow-2xs ${boxStyle}`}>
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="flex items-start gap-1.5 min-w-0 flex-1">
                            <Icon name={isKendala ? 'alert-circle' : isPending ? 'hourglass' : 'clock'} size={10} className={`${iconColor} shrink-0 mt-0.5`} />
                            <span className="flex-1 min-w-0 whitespace-normal leading-tight italic pr-1">
                              {cleanNote || `Terkonfirmasi: ${confirmed.label}`}
                            </span>
                          </div>
                          {scheduleTag === 'TODAY' ? (
                            <span className="shrink-0 px-1.5 py-0.5 rounded text-[8px] font-bold bg-indigo-100 text-indigo-700 border border-indigo-200">
                              Hari Ini
                            </span>
                          ) : scheduleTag === 'TOMORROW' ? (
                            <span className="shrink-0 px-1.5 py-0.5 rounded text-[8px] font-bold bg-blue-100 text-blue-700 border border-blue-200">
                              Besok
                            </span>
                          ) : scheduleTag === 'PAST' ? (
                            <span className="shrink-0 px-1.5 py-0.5 rounded text-[8px] font-bold bg-rose-100 text-rose-700 border border-rose-200">
                              {daysDiff ? `Lewat ${Math.abs(daysDiff)}h` : 'Lewat'}
                            </span>
                          ) : null}
                        </div>
                        <div className={`flex items-center justify-between gap-2 pt-1 border-t text-[8.5px] font-medium not-italic ${dividerStyle}`}>
                          <span className="flex items-center gap-1 truncate max-w-[140px]">
                            <Icon name="user" size={9} className="shrink-0 opacity-80" />
                            <span className="truncate">{isAssigned ? `WO: ${techLabel}` : (metaUser || 'Belum Ditugaskan')}</span>
                          </span>
                          <span className="flex items-center gap-1 shrink-0 font-bold text-emerald-700">
                            <Icon name="calendar-check" size={9} className="text-emerald-600 shrink-0" />
                            <span>{confirmed.label}</span>
                          </span>
                        </div>
                      </div>

                      {isAssigned && badgeProps && (
                        <div className="flex flex-wrap items-center gap-1">
                          <span className={`inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-md w-fit border ${badgeProps.badgeClass}`}>
                            WO: {techLabel}
                          </span>
                        </div>
                      )}

                      {/* ACTION ROW (IDENTIK DENGAN DATA PELANGGAN) */}
                      <div className="flex items-center justify-between pt-2 border-t border-slate-50">
                        <div className="flex items-center gap-1.5">
                          {waLink ? (
                            <a href={waLink} target="_blank" rel="noreferrer" className="flex items-center text-[10px] text-emerald-600 font-semibold bg-emerald-50 px-1.5 py-1 rounded transition-colors hover:bg-emerald-100">
                              <Icon name="phone" size={10} className="mr-1" /> WA
                            </a>
                          ) : (
                            <span className="text-[10px] text-slate-400 bg-slate-50 px-1.5 py-1 rounded flex items-center"><Icon name="phone" size={10} className="mr-1" /> -</span>
                          )}

                          {item.latitude && item.longitude ? (
                            <a href={`https://maps.google.com/?q=${item.latitude},${item.longitude}`} target="_blank" rel="noreferrer" className="flex items-center text-[10px] text-blue-600 font-semibold bg-blue-50 px-1.5 py-1 rounded transition-colors hover:bg-blue-100">
                              <Icon name="map-pin" size={10} className="mr-1" /> Peta
                            </a>
                          ) : (
                            <span className="text-[10px] text-slate-400 bg-slate-50 px-1.5 py-1 rounded flex items-center"><Icon name="map-pin" size={10} className="mr-1" /> -</span>
                          )}

                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedCustomerForCoverage(item)}
                              className={`flex items-center text-[10px] font-semibold px-1.5 py-1 rounded transition-colors cursor-pointer ${
                                item.latitude && item.longitude
                                  ? 'text-blue-600 bg-blue-50 hover:bg-blue-100'
                                  : 'text-slate-400 bg-slate-50 hover:bg-slate-100'
                              }`}
                              title={item.latitude && item.longitude ? 'Cek Coverage ODP Terdekat' : 'Koordinat belum diisi'}
                            >
                              <Icon name="radar" size={10} className="mr-1" /> Coverage
                            </button>
                            {covBadge && (
                              <span
                                className={`inline-flex items-center justify-center p-1 rounded border ${covBadge.bgClass} ${covBadge.colorClass}`}
                                title={covBadge.title}
                              >
                                <Icon name={covBadge.icon} size={10} />
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setActionModal({ isOpen: true, type: 'detail', data: { ...item, activeWo: activeDispatch } })}
                            className="p-1.5 bg-slate-100 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors flex items-center justify-center cursor-pointer"
                            title="Detail Profil"
                          >
                            <Icon name="eye" size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setActionModal({ isOpen: true, type: 'edit', data: { ...item, activeWo: activeDispatch } })}
                            className="p-1.5 bg-slate-100 text-slate-600 hover:text-amber-600 hover:bg-amber-50 rounded transition-colors flex items-center justify-center cursor-pointer"
                            title="Edit Data"
                          >
                            <Icon name="edit" size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setActionModal({
                              isOpen: true,
                              type: 'log',
                              data: { ...item, activeWo: activeDispatch },
                              initialTask: activeDispatch?.tipe ? String(activeDispatch.tipe).toLowerCase() : 'aktivasi'
                            })}
                            className={`p-1.5 rounded transition-colors flex items-center justify-center cursor-pointer ${
                              isAssigned ? 'bg-slate-100 text-slate-700 hover:bg-slate-200' : 'bg-emerald-600 text-white hover:bg-emerald-700'
                            }`}
                            title={isAssigned ? 'Kelola WO' : 'Tugaskan WO'}
                          >
                            <Icon name="zap" size={12} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* FOOTER PAGINATION (SELARAS DENGAN DATA PELANGGAN) */}
        {(() => {
          const totalPages = Math.ceil(filteredItems.length / ITEMS_PER_PAGE);
          const safePage = Math.min(currentPage, Math.max(1, totalPages));
          const startIdx = (safePage - 1) * ITEMS_PER_PAGE;
          const endIdx = startIdx + ITEMS_PER_PAGE;

          return (
            <div className="shrink-0 mt-auto px-3 sm:px-4 py-2.5 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-start gap-2 sm:gap-2.5 text-xs text-slate-500">
              <div className="flex items-center gap-1.5 sm:order-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                  disabled={safePage <= 1}
                  className="px-3 sm:px-3.5 py-1.5 border border-slate-200 bg-white font-bold rounded-md hover:bg-slate-50 shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
                >
                  Prev
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                  disabled={safePage >= totalPages || totalPages === 0}
                  className="px-3 sm:px-3.5 py-1.5 border border-slate-200 bg-white font-bold rounded-md hover:bg-slate-50 shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
                >
                  Next
                </button>
              </div>
              <span className="bg-white px-2.5 sm:px-3 py-1.5 rounded-md border border-slate-200 shadow-2xs text-slate-600 tabular-nums text-[11px] sm:text-xs sm:order-1">
                <strong className="text-slate-800">{filteredItems.length > 0 ? startIdx + 1 : 0}-{Math.min(endIdx, filteredItems.length)}</strong> / <strong className="text-slate-800">{filteredItems.length.toLocaleString('id-ID')}</strong>
                <span className="hidden sm:inline mx-2 text-slate-300">|</span>
                <span className="hidden sm:inline">Hal <strong className="text-slate-800">{safePage}</strong> / {totalPages || 1}</span>
              </span>
            </div>
          );
        })()}
      </div>

      {/* MODAL PENUGASAN WO / EDIT PELANGGAN / DETAIL */}
      {actionModal.isOpen && actionModal.type && (
        <CustomerActionModal
          isOpen={actionModal.isOpen}
          type={actionModal.type}
          data={actionModal.data}
          initialTask={actionModal.initialTask}
          odpData={odpData}
          petugasList={petugasList}
          woDispatchData={woDispatchData}
          currentUser={currentUser}
          onGoToCoverage={onGoToCoverage}
          onClose={(shouldRefresh) => {
            setActionModal({ isOpen: false, type: null, data: null, initialTask: null });
            if (shouldRefresh === true && onRefresh) onRefresh();
          }}
          onLocalPelangganUpdate={onLocalPelangganUpdate}
          onLocalWoDispatchAdd={onLocalWoDispatchAdd}
          onLocalWoDispatchDelete={onLocalWoDispatchDelete}
        />
      )}
      {/* MODAL CEK COVERAGE ODP TERDEKAT (SAMA DENGAN DATA PELANGGAN) */}
      {selectedCustomerForCoverage && (
        <CustomerCoverageModal
          customer={selectedCustomerForCoverage}
          odpData={odpData}
          onClose={() => setSelectedCustomerForCoverage(null)}
        />
      )}
    </div>
  );
}
