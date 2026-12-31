import React, { useState, useMemo, useEffect } from 'react';
import ReactDOM from 'react-dom';
import { ResponsiveContainer, BarChart, XAxis, YAxis, Tooltip, Bar } from 'recharts';
import Icon from './Icon';
import { StatCard, TrainChart } from './StatCard';
import { ExecutiveRolloutTracker } from './ExecutiveRolloutTracker';
import { PoReleaseModal } from './PoReleaseModal';
import BastPartnerModal from './BastPartnerModal';
import MobileBottomSheet from './MobileBottomSheet';
import { toProperCase, normalizeStationName, standardizeDate, buildOdpLookupMap, isInnercityCustomer, isPercepatanCustomer, isPoInnercity, isPoPercepatan, getCustomerDismantleDate, isInitialChartAnimationActive, calculateTTR } from '../utils';
import { getTodayWibDateString, fetchPartnerBastToday, formatToWibTime } from '../services/partnerBastService';
import { getGlobalStatusStr, extractKendalaData, extractPendingData, extractDismantleData } from '../utils/customerHelpers';
import { deduplicateVisitData } from '../utils/supabaseParsers';

const buildStationCounts = (list) => {
  const counts = {};
  (list || []).forEach(item => {
    const st = normalizeStationName(item.stasiun || '') || 'Lainnya';
    counts[st] = (counts[st] || 0) + 1;
  });
  return Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};

const StationCounterPills = ({ counts, selectedStation, onSelectStation }) => {
  if (!counts || counts.length === 0) return null;

  return (
    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 custom-scrollbar text-[10px]">
      {counts.map(([station, count]) => {
        const isActive = selectedStation === station;
        return (
          <button
            key={station}
            type="button"
            onClick={() => onSelectStation(isActive ? '' : station)}
            title={isActive ? 'Tampilkan semua stasiun' : `Filter stasiun ${station}`}
            className={`px-2 py-1 font-bold rounded-lg whitespace-nowrap border transition-colors cursor-pointer ${
              isActive
                ? 'bg-slate-700 text-white border-slate-700'
                : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200/70'
            }`}
          >
            {station}: <span className={isActive ? 'text-white' : 'text-slate-900'}>{count}</span>
          </button>
        );
      })}
    </div>
  );
};

const ModalSearchAndStationBar = ({ searchValue, onSearchChange, placeholder = 'Cari ID, Nama Pelanggan, atau Stasiun...', counts, selectedStation, onSelectStation }) => (
  <div className="px-3 py-2 sm:p-4 bg-white border-b border-slate-100 flex flex-col sm:flex-row gap-1.5 sm:gap-3 items-stretch sm:items-center justify-between shrink-0">
    <div className="relative flex-1">
      <Icon name="search" size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        type="text"
        placeholder={placeholder}
        value={searchValue}
        onChange={(e) => onSearchChange(e.target.value)}
        className="w-full pl-8 pr-3 py-1.5 sm:py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 outline-none focus:border-blue-500 focus:bg-white transition-all"
      />
    </div>
    <StationCounterPills
      counts={counts}
      selectedStation={selectedStation}
      onSelectStation={onSelectStation}
    />
  </div>
);

// --- CUSTOM YAXIS TICK & TOOLTIP UNTUK GRAFIK PETUGAS ---
const CustomYAxisTick = ({ x, y, payload }) => {
  if (!payload || !payload.value) return null;
  const [name, station] = payload.value.split('|');
  return (
    <g transform={`translate(${x},${y})`}>
      <text x={-10} y={-4} textAnchor="end" fill="#334155" fontSize={11} fontWeight="600">{name}</text>
      <text x={-10} y={10} textAnchor="end" fill="#94a3b8" fontSize={9}>{toProperCase(station)}</text>
    </g>
  );
};

const CustomTooltipPetugas = ({ active, payload, label }) => {
  if (active && payload && payload.length > 0 && label) {
    const [name, station] = label.split('|');
    return (
      <div className="bg-white p-3 rounded-lg shadow-xl border border-slate-100">
        <p className="font-bold text-slate-800 text-sm">{name}</p>
        <p className="text-[10px] text-slate-400 mb-2 uppercase tracking-wider font-semibold">{toProperCase(station)}</p>
        {payload.map((entry, index) => (
          <p key={index} className="text-xs font-bold" style={{ color: entry.fill }}>
            {entry.name}: {entry.value}
          </p>
        ))}
      </div>
    );
  }
  return null;
};

function DashboardSkeleton() {
  return (
    <div className="w-full space-y-3 sm:space-y-4 lg:space-y-6 page-enter pb-16 lg:pb-8 animate-pulse">
      <div className="hidden lg:flex justify-end mb-2">
        <div className="bg-slate-200 h-10 w-48 rounded-xl"></div>
      </div>
      <div className="lg:hidden bg-gradient-to-br from-blue-700 to-[#1e3a8a] rounded-xl p-4 h-24 relative overflow-hidden flex flex-col justify-between">
        <div className="h-4 w-48 bg-white/20 rounded mb-2"></div>
        <div className="h-3 w-32 bg-white/10 rounded"></div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3 lg:gap-4">
        {[1, 2, 3, 4, 5, 6].map(i => (
          <div key={i} className="bg-white p-3.5 sm:p-5 rounded-xl border border-slate-200/80 flex items-center justify-between">
            <div className="space-y-2 flex-1 mr-2">
              <div className="h-3 w-20 sm:w-24 bg-slate-200 rounded"></div>
              <div className="h-6 sm:h-8 w-12 sm:w-16 bg-slate-300 rounded-md"></div>
            </div>
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-slate-100 shrink-0"></div>
          </div>
        ))}
      </div>
      <div className="bg-white p-3.5 sm:p-4 lg:p-5 rounded-xl border border-slate-200/80 space-y-4">
        <div className="flex justify-between items-center border-b border-slate-50 pb-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-200"></div>
            <div className="space-y-1.5">
              <div className="h-4 w-44 bg-slate-200 rounded"></div>
              <div className="h-3 w-28 bg-slate-100 rounded"></div>
            </div>
          </div>
          <div className="h-7 w-20 bg-slate-200 rounded-lg"></div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="h-10 bg-slate-100 rounded-lg flex items-center justify-between px-3">
              <div className="h-3 w-16 bg-slate-200 rounded"></div>
              <div className="h-4 w-6 bg-slate-200 rounded"></div>
            </div>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4 lg:gap-6">
        <div className="bg-white p-4 sm:p-6 rounded-xl border border-slate-200/80 space-y-4 h-80">
          <div className="h-4 w-52 bg-slate-200 rounded"></div>
          <div className="space-y-3 pt-2">
            {[1, 2, 3, 4, 5].map(j => (
              <div key={j} className="h-8 bg-slate-100 rounded-lg"></div>
            ))}
          </div>
        </div>
        <div className="bg-white p-4 sm:p-6 rounded-xl border border-slate-200/80 space-y-4 h-80">
          <div className="h-4 w-48 bg-slate-200 rounded"></div>
          <div className="flex gap-2">
            <div className="h-6 w-20 bg-slate-200 rounded-full"></div>
            <div className="h-6 w-16 bg-slate-100 rounded-full"></div>
            <div className="h-6 w-20 bg-slate-100 rounded-full"></div>
          </div>
          <div className="space-y-3 pt-2">
            {[1, 2, 3, 4].map(k => (
              <div key={k} className="h-8 bg-slate-100 rounded-lg"></div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function DashboardView({
  data,
  isSyncing,
  onRefresh,
  onRefreshSilent,
  viewMode = 'dashboard',
  partnerBastData: parentBastData = [],
  isBastLoading: parentBastLoading = false,
  bastLastSync: parentBastLastSync = null,
  onRefreshBast,
  selectedDate: controlledDate,
  onDateChange
}) {
  const safeStationData = data.stationData || [];

  const [internalSelectedDate, setInternalSelectedDate] = useState(() => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  });
  const selectedDate = controlledDate ?? internalSelectedDate;
  const setSelectedDate = onDateChange ?? setInternalSelectedDate;

  const formattedDate = useMemo(() => {
    if (!selectedDate) return '';
    const d = new Date(selectedDate);
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  }, [selectedDate]);

  // --- LIVE BAST PARTNER STARLITE (AKTIVASI WEB PARTNER) ---
  const [partnerBastData, setPartnerBastData] = useState(parentBastData || []);
  const [isBastLoading, setIsBastLoading] = useState(false);
  const [bastLastSync, setBastLastSync] = useState(parentBastLastSync);
  const [showBastModal, setShowBastModal] = useState(false);
  const [bastInitialFilter, setBastInitialFilter] = useState('ALL');

  const todayWib = useMemo(() => getTodayWibDateString(), []);
  const isSelectedToday = selectedDate === todayWib;

  // Sinkronisasi data saat parentBastData berubah dari auto-sync App
  useEffect(() => {
    if (parentBastData && parentBastData.length > 0) {
      setPartnerBastData(parentBastData);
    }
  }, [parentBastData]);

  useEffect(() => {
    if (parentBastLastSync) {
      setBastLastSync(parentBastLastSync);
    }
  }, [parentBastLastSync]);

  const loadPartnerBast = async (force = false, silent = false) => {
    if (!isSelectedToday) return;
    if (onRefreshBast) {
      const res = await onRefreshBast(force, silent);
      if (res && res.success && Array.isArray(res.data) && (res.data.length > 0 || res.isComplete)) {
        setPartnerBastData(res.data);
        setBastLastSync(res.lastSync || new Date());
      }
      return res;
    }
    if (!silent) setIsBastLoading(true);
    try {
      const res = await fetchPartnerBastToday(todayWib, force);
      if (res && res.success && Array.isArray(res.data) && (res.data.length > 0 || res.isComplete)) {
        setPartnerBastData(res.data);
        setBastLastSync(res.lastSync || new Date());
        return res;
      }
    } catch (err) {
      console.warn("Gagal load BAST partner:", err);
    } finally {
      if (!silent) setIsBastLoading(false);
    }
  };

  useEffect(() => {
    if (isSelectedToday) {
      loadPartnerBast(false, (partnerBastData || []).length > 0);

      // Auto-sync BAST setiap 60 detik secara senyap (dijeda saat tab browser tidak aktif)
      const bastInterval = setInterval(() => {
        if (!document.hidden) {
          loadPartnerBast(true, true);
        }
      }, 60000);

      return () => clearInterval(bastInterval);
    }
  }, [selectedDate, isSelectedToday]);

  // =========================================================================
  // --- OPTIMIZED PRE-INDEXED DASHBOARD PIPELINE (O(1) ODP & Fast Lookups) ---
  // =========================================================================

  // 1. ODP lookup map dimemoize sekali saat data.odpData berubah
  const odpLookupMap = useMemo(() => buildOdpLookupMap(data.odpData), [data.odpData]);

  // Helper ekstraksi jam string cepat
  const extractTimeString = (str) => {
    if (!str) return '00:00';
    const tsStr = String(str);
    const timeMatch = tsStr.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/);
    if (timeMatch) {
      return `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`;
    }
    if (tsStr.includes('T')) {
      return tsStr.split('T')[1].substring(0, 5);
    }
    return '00:00';
  };

  const defaultStations = useMemo(() => [
    'Brumbung', 'Wadu', 'Kradenan', 'Sulur', 'Randublatung', 'Alastua', 'Krengseng', 'Weleri', 'Kaliwungu', 'Kalibodri', 'Semarang Tawang'
  ], []);

  const normalizeSt = (name) => {
    let s = String(name || '').trim().toLowerCase();
    if (s === 'tawang') return 'semarang tawang';
    return s;
  };

  const { baseStations, stationLookup, stationMap } = useMemo(() => {
    const hasSheetData = safeStationData && safeStationData.length > 0;
    let base = safeStationData;
    if (!hasSheetData) {
      const stationNamesSet = new Set();
      (data.pelangganData || []).forEach(p => {
        let rawSt = String(p.stasiun || '').trim();
        if (rawSt) {
          if (rawSt.toLowerCase() === 'tawang') rawSt = 'Semarang Tawang';
          stationNamesSet.add(rawSt);
        }
      });
      const combined = Array.from(new Set([...Array.from(stationNamesSet), ...defaultStations]));
      base = combined.map(st => ({ stasiun: st }));
    }

    const lookup = (base || []).map(station => {
      const rawSt = String(station.stasiun || '').trim();
      const stKey = normalizeSt(rawSt);
      return { station, rawSt, stKey };
    });

    const map = new Map();
    lookup.forEach(item => {
      map.set(item.stKey, item.stKey);
    });

    return { baseStations: base, stationLookup: lookup, stationMap: map };
  }, [safeStationData, data.pelangganData, defaultStations]);

  const findMatchedStKey = (rawName) => {
    if (!rawName) return null;
    const s = normalizeSt(rawName);
    const direct = stationMap.get(s);
    if (direct) return direct;
    const partial = stationLookup.find(item => item.stKey.includes(s) || s.includes(item.stKey));
    return partial ? partial.stKey : null;
  };

  // 2. Pre-indexing PelangganData: Single pass menghitung flag status, tanggal terstandar & segmentasi
  const indexedPelangganDashboard = useMemo(() => {
    const list = data.pelangganData || [];
    const len = list.length;
    const result = new Array(len);

    for (let i = 0; i < len; i++) {
      const p = list[i];
      const akt = String(p.status_aktivasi || p.aktivasi || p.statusAktivasi || '').trim().toUpperCase();
      const ikr = String(p.status_ikr || p.ikr || p.statusIkr || '').trim().toUpperCase();
      const aktLower = akt.toLowerCase();
      const ikrLower = ikr.toLowerCase();

      const _isAktif = aktLower.includes('sudah') || aktLower === 'aktif';
      const _isSuspend = akt === 'SUSPEND';
      const _isReady = akt === 'READY TO DISMANTLE' || akt === 'DISMANTLING' || akt.includes('READY');
      const _isDis = akt === 'DISMANTLED' || akt === 'DISMANTLE';
      const _isAktivasi = _isAktif || _isSuspend || _isReady || _isDis || ikr === 'SUDAH';
      const _isIkr = ikrLower.includes('sudah');
      const _isTotalPelangganAktif = _isAktivasi;

      const _isInner = isInnercityCustomer(p, odpLookupMap);
      const _isPerc = !_isInner && isPercepatanCustomer(p, odpLookupMap);

      const rawAkt = p.tglAktivasi || p.timestampAktivasi || (_isAktif ? (p.tanggalRegistrasi || p.createdAt) : '');
      const _tAkt = standardizeDate(rawAkt);
      const _tIkr = standardizeDate(p.tglIkr);
      const _tReg = standardizeDate(p.tanggalRegistrasi);
      const _tRegHistory = standardizeDate(p.tanggalRegistrasi || p.created_at || p.createdAt || '');
      const _tDis = getCustomerDismantleDate(p);

      const rawSt = String(p.stasiun || '').trim();
      const _stNormalized = normalizeSt(rawSt);
      const _stKey = findMatchedStKey(rawSt);

      // Evaluasi Kendala
      const isAktifOrDone = _isAktif || _isDis;
      const hasActiveIssue = Boolean(p.issueKendala || p.issue_kendala) && !isAktifOrDone;
      const isGlobalKendala = getGlobalStatusStr(p) === 'KENDALA' ||
        akt === 'KENDALA' ||
        ikr === 'KENDALA' ||
        hasActiveIssue;

      let _isKendalaValid = false;
      let _cleanIssue = '';
      let _cleanReporter = '-';
      let _tKendala = '';

      if (isGlobalKendala) {
        const { issue, reporter } = extractKendalaData(p);
        const rep = String(reporter || p.reporterKendala || p.reporter_kendala || '').trim().toLowerCase();
        if (rep !== 'sistem' && rep !== 'system') {
          const rawDate = p.tanggalKendala || p.tanggal_kendala || p.timestampKendala || p.waktuLapor;
          if (rawDate) {
            _tKendala = standardizeDate(rawDate);
            if (_tKendala) {
              _isKendalaValid = true;
              _cleanIssue = issue && !String(issue).includes("GMT+") && !String(issue).includes("Waktu Indonesia")
                ? issue
                : (p.catatan || p.keluhan || p.issueKendala || p.issue_kendala || 'Kendala lapangan');
              _cleanReporter = String(reporter || p.reporterKendala || p.reporter_kendala || '').trim() || '-';
            }
          }
        }
      }

      // Evaluasi Pending
      const isGlobalPending = !isGlobalKendala && !isAktifOrDone && (
        getGlobalStatusStr(p) === 'PENDING' ||
        akt === 'PENDING' ||
        ikr === 'PENDING'
      );

      let _isPendingValid = false;
      let _cleanPendingNote = '';
      let _cleanPendingReporter = '-';
      let _tPending = '';

      if (isGlobalPending) {
        const { note, reporter, date } = extractPendingData(p);
        const rawDate = date || p.tanggalPending || p.tanggal_pending || p.timestampPending || p.waktuLapor;
        if (rawDate) {
          _tPending = standardizeDate(rawDate);
          if (_tPending) {
            _isPendingValid = true;
            _cleanPendingNote = String(note || '').replace(/^pending\s*[:\-]\s*/i, '').trim() || 'Menunggu jadwal pasang';
            _cleanPendingReporter = String(reporter || '').trim() || '-';
          }
        }
      }

      const _isNonIkrStatus = ['suspend', 'dismantle', 'kendala', 'pending', 'belum'].some(st =>
        ikrLower.includes(st) || aktLower.includes(st)
      );

      const _idUpper = String(p.idPelanggan || p.id_pelanggan || '').trim().toUpperCase();

      result[i] = {
        raw: p,
        _idUpper,
        _stNormalized,
        _stKey,
        _stLower: rawSt.toLowerCase(),
        _isAktif,
        _isSuspend,
        _isReady,
        _isDis,
        _isAktivasi,
        _isIkr,
        _isTotalPelangganAktif,
        _isInner,
        _isPerc,
        _tAkt,
        _tIkr,
        _tReg,
        _tRegHistory,
        _tDis,
        _isKendalaValid,
        _cleanIssue,
        _cleanReporter,
        _tKendala,
        _isPendingValid,
        _cleanPendingNote,
        _cleanPendingReporter,
        _tPending,
        _isNonIkrStatus,
        _timeAkt: extractTimeString(p.timestampAktivasi || p.tglAktivasi),
        _timeReg: extractTimeString(p.tanggalRegistrasi || p.created_at || p.createdAt)
      };
    }

    return result;
  }, [data.pelangganData, odpLookupMap, stationMap, stationLookup]);

  // 3. STATS HARIAN: Satu pass cepat menghitung aktivasi dan IKR pada selectedDate
  const dailyStats = useMemo(() => {
    let aktivasi = 0;
    let ikr = 0;

    for (let i = 0; i < indexedPelangganDashboard.length; i++) {
      const row = indexedPelangganDashboard[i];
      if (row._tAkt === selectedDate && row._isAktif) aktivasi++;
      if (row._tIkr === selectedDate && row._isIkr) ikr++;
    }

    return { aktivasi, ikr };
  }, [indexedPelangganDashboard, selectedDate]);

  // Total BAST: jika hari ini dan data partner tersedia, gunakan data partner API.
  // Jika hari lain atau API belum siap, gunakan fallback dari dailyStats.aktivasi (O(1)).
  const bastDisplayCount = useMemo(() => {
    if (isSelectedToday && partnerBastData.length > 0) {
      return partnerBastData.length;
    }
    return dailyStats.aktivasi;
  }, [isSelectedToday, partnerBastData.length, dailyStats.aktivasi]);

  // Total Pelanggan Aktif Kumulatif
  const totalPelangganAktif = useMemo(() => {
    let count = 0;
    for (let i = 0; i < indexedPelangganDashboard.length; i++) {
      if (indexedPelangganDashboard[i]._isTotalPelangganAktif) count++;
    }
    return count;
  }, [indexedPelangganDashboard]);

  // Kendala Candidates (Pre-filtered sehingga filter harian sangat cepat)
  const kendalaCandidates = useMemo(() => {
    return indexedPelangganDashboard.filter(p => p._isKendalaValid);
  }, [indexedPelangganDashboard]);

  const kendalaList = useMemo(() => {
    return kendalaCandidates
      .filter(item => item._tKendala === selectedDate)
      .map(item => ({
        ...item.raw,
        extractedIssue: item._cleanIssue,
        extractedReporter: item._cleanReporter
      }));
  }, [kendalaCandidates, selectedDate]);

  const totalKendalaHarian = kendalaList.length;

  // Pending Candidates (Pre-filtered sehingga filter harian sangat cepat)
  const pendingCandidates = useMemo(() => {
    return indexedPelangganDashboard.filter(p => p._isPendingValid);
  }, [indexedPelangganDashboard]);

  const pendingList = useMemo(() => {
    return pendingCandidates
      .filter(item => item._tPending === selectedDate)
      .map(item => ({
        ...item.raw,
        extractedPendingNote: item._cleanPendingNote,
        extractedPendingReporter: item._cleanPendingReporter
      }));
  }, [pendingCandidates, selectedDate]);

  const totalPendingHarian = pendingList.length;

  // Visit / Gangguan Harian
  const visitList = useMemo(() => {
    const raw = (data.visitData || []).filter(item => {
      const itemDate = standardizeDate(item.timestamp);
      return itemDate === selectedDate;
    });
    return deduplicateVisitData(raw);
  }, [data.visitData, selectedDate]);

  const totalVisitHarian = visitList.length;

  // Komparasi BAST Partner vs Report Petugas
  const bastComparison = useMemo(() => {
    const reportedIdSet = new Set();
    const allActiveIdSet = new Set();
    const reportedCustomers = [];

    for (let i = 0; i < indexedPelangganDashboard.length; i++) {
      const p = indexedPelangganDashboard[i];
      if (!p._isAktif) continue;
      if (p._idUpper) allActiveIdSet.add(p._idUpper);
      if (p._tAkt === selectedDate) {
        if (p._idUpper) {
          reportedIdSet.add(p._idUpper);
          reportedCustomers.push(p.raw);
        }
      }
    }

    const totalReported = reportedIdSet.size || dailyStats.aktivasi || 0;
    const totalBast = bastDisplayCount;

    const activeBastList = isSelectedToday && partnerBastData.length > 0 ? partnerBastData : [];
    const bastIdSet = new Set(activeBastList.map(b => String(b.idPelanggan || '').trim().toUpperCase()));

    let unreportedList = [];
    let crossDateList = [];
    if (activeBastList.length > 0) {
      unreportedList = activeBastList.filter(b => {
        const bId = String(b.idPelanggan || '').trim().toUpperCase();
        return !allActiveIdSet.has(bId);
      });
      crossDateList = activeBastList.filter(b => {
        const bId = String(b.idPelanggan || '').trim().toUpperCase();
        return allActiveIdSet.has(bId) && !reportedIdSet.has(bId);
      });
    }

    let unbastList = [];
    if (activeBastList.length > 0) {
      unbastList = reportedCustomers.filter(p => {
        const pId = String(p.idPelanggan || p.id_pelanggan || '').trim().toUpperCase();
        return !bastIdSet.has(pId);
      });
    }

    const unreportedCount = unreportedList.length;
    const crossDateCount = crossDateList.length;
    const unbastCount = unbastList.length;
    const hasDiscrepancy = activeBastList.length > 0
      ? (unreportedCount > 0 || unbastCount > 0 || crossDateCount > 0 || totalBast !== totalReported)
      : (totalBast !== totalReported && totalBast > 0 && totalReported > 0);
    const isCrossDateOnly = unreportedCount === 0 && unbastCount === 0 && crossDateCount > 0;

    const diff = Math.abs(totalBast - totalReported);

    return {
      hasBastData: activeBastList.length > 0,
      totalBast,
      totalReported,
      unreportedList,
      unreportedCount,
      crossDateCount,
      isCrossDateOnly,
      unbastList,
      unbastCount,
      hasDiscrepancy,
      diff
    };
  }, [indexedPelangganDashboard, selectedDate, dailyStats.aktivasi, bastDisplayCount, isSelectedToday, partnerBastData]);

  // Group PO by station
  const poByStation = useMemo(() => {
    const map = {};
    (data.detailPoData || []).forEach(po => {
      const matchedKey = findMatchedStKey(po.stasiun);
      if (!matchedKey) return;
      if (!map[matchedKey]) map[matchedKey] = [];
      map[matchedKey].push(po);
    });
    return map;
  }, [data.detailPoData, stationMap, stationLookup]);

  // Base cumulative station metrics (tidak bergantung pada selectedDate)
  const baseStationData = useMemo(() => {
    const metricsByStation = {};

    for (let i = 0; i < indexedPelangganDashboard.length; i++) {
      const p = indexedPelangganDashboard[i];
      const matchedKey = p._stKey;
      if (!matchedKey) continue;

      if (!metricsByStation[matchedKey]) {
        metricsByStation[matchedKey] = {
          liveAktReg: 0,
          liveAktPerc: 0,
          liveAktInner: 0,
          liveHcAktReg: 0,
          liveHcAktPerc: 0,
          liveHcAktInner: 0,
          liveTotAkt: 0,
          liveTotHcAkt: 0,
          liveSuspend: 0,
          liveReady: 0,
          liveDismantled: 0,
          liveSuspendReg: 0,
          liveSuspendPerc: 0,
          liveSuspendInner: 0,
          liveReadyReg: 0,
          liveReadyPerc: 0,
          liveReadyInner: 0,
          liveDismantledReg: 0,
          liveDismantledPerc: 0,
          liveDismantledInner: 0,
        };
      }
      const m = metricsByStation[matchedKey];

      if (p._isSuspend) {
        m.liveSuspend++;
        if (p._isInner) m.liveSuspendInner = (m.liveSuspendInner || 0) + 1;
        else if (p._isPerc) m.liveSuspendPerc++;
        else m.liveSuspendReg++;
      }
      if (p._isReady) {
        m.liveReady++;
        if (p._isInner) m.liveReadyInner = (m.liveReadyInner || 0) + 1;
        else if (p._isPerc) m.liveReadyPerc++;
        else m.liveReadyReg++;
      }
      if (p._isDis) {
        m.liveDismantled++;
        if (p._isInner) m.liveDismantledInner = (m.liveDismantledInner || 0) + 1;
        else if (p._isPerc) m.liveDismantledPerc++;
        else m.liveDismantledReg++;
      }

      if (p._isAktivasi) {
        m.liveTotAkt++;
        if (p._isAktif) m.liveTotHcAkt++;

        if (p._isInner) {
          m.liveAktInner = (m.liveAktInner || 0) + 1;
          if (p._isAktif) m.liveHcAktInner = (m.liveHcAktInner || 0) + 1;
        } else if (p._isPerc) {
          m.liveAktPerc++;
          if (p._isAktif) m.liveHcAktPerc++;
        } else {
          m.liveAktReg++;
          if (p._isAktif) m.liveHcAktReg++;
        }
      }
    }

    return stationLookup.map(({ station, rawSt, stKey }) => {
      const poForStation = poByStation[stKey] || [];

      let poHpReg = 0;
      let poHpPerc = 0;
      let poHpInner = 0;
      poForStation.forEach(po => {
        if (isPoInnercity(po)) {
          poHpInner += Number(po.hpReguler || po.hp_reguler || po.hpInnercity || 0);
        } else if (isPoPercepatan(po)) {
          poHpPerc += Number(po.hpPercepatan || po.hp_percepatan || 0);
        } else {
          poHpReg += Number(po.hpReguler || po.hp_reguler || 0);
        }
      });
      const totalHpStation = poHpReg + poHpPerc + poHpInner;

      const m = metricsByStation[stKey] || {
        liveAktReg: 0,
        liveAktPerc: 0,
        liveAktInner: 0,
        liveHcAktReg: 0,
        liveHcAktPerc: 0,
        liveHcAktInner: 0,
        liveTotAkt: 0,
        liveTotHcAkt: 0,
        liveSuspend: 0,
        liveReady: 0,
        liveDismantled: 0,
        liveSuspendReg: 0,
        liveSuspendPerc: 0,
        liveSuspendInner: 0,
        liveReadyReg: 0,
        liveReadyPerc: 0,
        liveReadyInner: 0,
        liveDismantledReg: 0,
        liveDismantledPerc: 0,
        liveDismantledInner: 0,
      };

      let liveAktReg = m.liveAktReg || 0;
      let liveAktPerc = m.liveAktPerc || 0;
      let liveAktInner = m.liveAktInner || 0;
      let liveHcAktReg = m.liveHcAktReg || 0;
      let liveHcAktPerc = m.liveHcAktPerc || 0;
      let liveHcAktInner = m.liveHcAktInner || 0;
      let liveTotAkt = m.liveTotAkt || 0;
      let liveTotHcAkt = m.liveTotHcAkt || 0;
      let liveSuspend = m.liveSuspend || 0;
      let liveReady = m.liveReady || 0;
      let liveDismantled = m.liveDismantled || 0;
      let liveSuspendReg = m.liveSuspendReg || 0;
      let liveSuspendPerc = m.liveSuspendPerc || 0;
      let liveSuspendInner = m.liveSuspendInner || 0;
      let liveReadyReg = m.liveReadyReg || 0;
      let liveReadyPerc = m.liveReadyPerc || 0;
      let liveReadyInner = m.liveReadyInner || 0;
      let liveDismantledReg = m.liveDismantledReg || 0;
      let liveDismantledPerc = m.liveDismantledPerc || 0;
      let liveDismantledInner = m.liveDismantledInner || 0;

      // Fallback ke PO release table jika pelangganData belum selesai load di latar belakang
      if (liveTotAkt === 0 && poForStation.length > 0) {
        let fbTotAkt = 0, fbHcAkt = 0, fbSusp = 0, fbReady = 0, fbDism = 0;
        let fbAktReg = 0, fbAktPerc = 0, fbAktInner = 0;
        let fbHcAktReg = 0, fbHcAktPerc = 0, fbHcAktInner = 0;
        let fbSuspReg = 0, fbSuspPerc = 0, fbSuspInner = 0;
        let fbReadyReg = 0, fbReadyPerc = 0, fbReadyInner = 0;
        let fbDismReg = 0, fbDismPerc = 0, fbDismInner = 0;
        poForStation.forEach(po => {
          const tAkt = Number(po.totalAktivasiHc || 0);
          const hAkt = Number(po.hcAktif || 0);
          const susp = Number(po.suspend || 0);
          const rdy = Number(po.readyToDismantle || 0);
          const dism = Number(po.dismantled || 0);
          fbTotAkt += tAkt;
          fbHcAkt += hAkt;
          fbSusp += susp;
          fbReady += rdy;
          fbDism += dism;
          if (isPoInnercity(po)) {
            fbAktInner += tAkt;
            fbHcAktInner += hAkt;
            fbSuspInner += susp;
            fbReadyInner += rdy;
            fbDismInner += dism;
          } else if (isPoPercepatan(po)) {
            fbAktPerc += tAkt;
            fbHcAktPerc += hAkt;
            fbSuspPerc += susp;
            fbReadyPerc += rdy;
            fbDismPerc += dism;
          } else {
            fbAktReg += tAkt;
            fbHcAktReg += hAkt;
            fbSuspReg += susp;
            fbReadyReg += rdy;
            fbDismReg += dism;
          }
        });
        if (fbTotAkt > 0) {
          liveTotAkt = fbTotAkt;
          liveTotHcAkt = fbHcAkt;
          liveSuspend = fbSusp;
          liveReady = fbReady;
          liveDismantled = fbDism;
          liveAktReg = fbAktReg;
          liveAktPerc = fbAktPerc;
          liveAktInner = fbAktInner;
          liveHcAktReg = fbHcAktReg;
          liveHcAktPerc = fbHcAktPerc;
          liveHcAktInner = fbHcAktInner;
          liveSuspendReg = fbSuspReg;
          liveSuspendPerc = fbSuspPerc;
          liveSuspendInner = fbSuspInner;
          liveReadyReg = fbReadyReg;
          liveReadyPerc = fbReadyPerc;
          liveReadyInner = fbReadyInner;
          liveDismantledReg = fbDismReg;
          liveDismantledPerc = fbDismPerc;
          liveDismantledInner = fbDismInner;
        }
      }

      const perfStation = totalHpStation > 0 ? parseFloat(((liveTotAkt / totalHpStation) * 100).toFixed(2)) : 0;

      return {
        ...station,
        stKey,
        stasiun: rawSt,
        hpReguler: poHpReg,
        hpPercepatan: poHpPerc,
        hpInnercity: poHpInner,
        hpTerbangun: totalHpStation,
        aktivasiReguler: liveAktReg,
        aktivasiPercepatan: liveAktPerc,
        aktivasiInnercity: liveAktInner,
        hcAktifReguler: liveHcAktReg,
        hcAktifPercepatan: liveHcAktPerc,
        hcAktifInnercity: liveHcAktInner,
        totalAktivasiHc: liveTotAkt,
        hcAktif: liveTotHcAkt,
        suspend: liveSuspend,
        readyToDismantle: liveReady,
        dismantled: liveDismantled,
        suspendReguler: liveSuspendReg,
        suspendPercepatan: liveSuspendPerc,
        suspendInnercity: liveSuspendInner,
        readyReguler: liveReadyReg,
        readyPercepatan: liveReadyPerc,
        readyInnercity: liveReadyInner,
        dismantledReguler: liveDismantledReg,
        dismantledPercepatan: liveDismantledPerc,
        dismantledInnercity: liveDismantledInner,
        performaHc: perfStation,
        hpPercepatanVal: poHpPerc,
        hpInnercityVal: poHpInner,
      };
    });
  }, [stationLookup, poByStation, indexedPelangganDashboard]);

  // Hitungan aktivasi hari ini per stasiun (cepat & reaktif terhadap selectedDate)
  const dailyStationAktCount = useMemo(() => {
    const map = {};
    for (let i = 0; i < indexedPelangganDashboard.length; i++) {
      const p = indexedPelangganDashboard[i];
      if (p._tAkt === selectedDate && p._isAktif && p._stKey) {
        map[p._stKey] = (map[p._stKey] || 0) + 1;
      }
    }
    return map;
  }, [indexedPelangganDashboard, selectedDate]);

  // Dynamic station data dengan aktivasi hari ini terpasang
  const dynamicStationData = useMemo(() => {
    return baseStationData.map(st => ({
      ...st,
      aktifHariIniVal: Number(dailyStationAktCount[st.stKey] || 0)
    }));
  }, [baseStationData, dailyStationAktCount]);

  const totalAktivasiHarian = useMemo(() => {
    const fromChart = dynamicStationData.reduce((acc, curr) => acc + (Number(curr.aktifHariIniVal) || 0), 0);
    return Math.max(fromChart, dailyStats.aktivasi);
  }, [dynamicStationData, dailyStats.aktivasi]);

  // --- HITUNG DYNAMIC TOTAL SUMMARY UNTUK BARIS BAWAH TABEL ---
  const totals = useMemo(() => {
    let totalHpReguler = 0;
    let totalHpPercepatan = 0;
    let totalHpInnercity = 0;
    let totalAktivasiReguler = 0;
    let totalAktivasiPercepatan = 0;
    let totalAktivasiInnercity = 0;
    let totalHcAktifReguler = 0;
    let totalHcAktifPercepatan = 0;
    let totalHcAktifInnercity = 0;
    let totalAktifHariIni = 0;
    let totalAktivasiHc = 0;
    let totalDismantledPo = 0;

    dynamicStationData.forEach(row => {
      const hpReg = Number(row.hpReguler || 0);
      const hpPerc = Number(row.hpPercepatan || row.hpPercepatanVal || 0);
      const hpInner = Number(row.hpInnercity || row.hpInnercityVal || 0);

      const aktReg = Number(row.aktivasiReguler || 0);
      const aktPerc = Number(row.aktivasiPercepatan || 0);
      const aktInner = Number(row.aktivasiInnercity || 0);

      const hcAktReg = Number(row.hcAktifReguler || 0);
      const hcAktPerc = Number(row.hcAktifPercepatan || 0);
      const hcAktInner = Number(row.hcAktifInnercity || 0);

      const totAkt = row.totalAktivasiHc !== undefined ? Number(row.totalAktivasiHc) : (aktReg + aktPerc + aktInner);
      const aktToday = Number(row.aktifHariIniVal || 0);

      totalHpReguler += hpReg;
      totalHpPercepatan += hpPerc;
      totalHpInnercity += hpInner;
      totalAktivasiReguler += aktReg;
      totalAktivasiPercepatan += aktPerc;
      totalAktivasiInnercity += aktInner;
      totalHcAktifReguler += hcAktReg;
      totalHcAktifPercepatan += hcAktPerc;
      totalHcAktifInnercity += hcAktInner;
      totalAktifHariIni += aktToday;
      totalAktivasiHc += totAkt;
      totalDismantledPo += Number(row.dismantled || 0);
    });

    const totalHpTerbangun = totalHpReguler + totalHpPercepatan + totalHpInnercity;
    const totalHcAktif = totalHcAktifReguler + totalHcAktifPercepatan + totalHcAktifInnercity;
    const totalPerforma = totalHpTerbangun > 0
      ? ((totalAktivasiHc / totalHpTerbangun) * 100).toFixed(2)
      : "0.00";
    const performaReguler = totalHpReguler > 0
      ? ((totalAktivasiReguler / totalHpReguler) * 100).toFixed(2)
      : "0.00";
    const performaPercepatan = totalHpPercepatan > 0
      ? ((totalAktivasiPercepatan / totalHpPercepatan) * 100).toFixed(2)
      : "0.00";
    const performaInnercity = totalHpInnercity > 0
      ? ((totalAktivasiInnercity / totalHpInnercity) * 100).toFixed(2)
      : "0.00";

    return {
      hpReguler: totalHpReguler,
      hpPercepatan: totalHpPercepatan,
      hpInnercity: totalHpInnercity,
      hpTerbangun: totalHpTerbangun,
      aktivasiReguler: totalAktivasiReguler,
      aktivasiPercepatan: totalAktivasiPercepatan,
      aktivasiInnercity: totalAktivasiInnercity,
      hcAktifReguler: totalHcAktifReguler,
      hcAktifPercepatan: totalHcAktifPercepatan,
      hcAktifInnercity: totalHcAktifInnercity,
      aktifHariIni: totalAktifHariIni,
      totalAktivasiHc: totalAktivasiHc,
      hcAktif: totalHcAktif,
      dismantled: totalDismantledPo,
      performaHc: totalPerforma,
      performaReguler: performaReguler,
      performaPercepatan: performaPercepatan,
      performaInnercity: performaInnercity
    };
  }, [dynamicStationData]);

  // --- LIST & TOTAL DISMANTLED (HARIAN & KUMULATIF) ---
  const dismantledCandidates = useMemo(() => {
    return indexedPelangganDashboard.filter(p => p._isDis);
  }, [indexedPelangganDashboard]);

  const dismantledList = useMemo(() => {
    return dismantledCandidates.map(p => p.raw);
  }, [dismantledCandidates]);

  const dismantledDailyList = useMemo(() => {
    return dismantledCandidates
      .filter(p => p._tDis === selectedDate)
      .map(p => p.raw);
  }, [dismantledCandidates, selectedDate]);

  const totalDismantledHarian = useMemo(() => {
    return dismantledDailyList.length;
  }, [dismantledDailyList]);

  const totalDismantledKumulatif = useMemo(() => {
    const countPelanggan = dismantledList.length;
    const countFromPo = (data.detailPoData || []).reduce((acc, po) => acc + Number(po.dismantled || 0), 0);
    const countFromStations = (dynamicStationData || []).reduce((acc, curr) => acc + Number(curr.dismantled || 0), 0);
    return Math.max(countPelanggan, countFromPo, countFromStations);
  }, [dismantledList.length, data.detailPoData, dynamicStationData]);

  const totalDismantled = totalDismantledHarian;

  const dismantledPerStasiun = useMemo(() => {
    const map = {};
    dismantledDailyList.forEach(item => {
      let st = toProperCase(item.stasiun || 'Tanpa Stasiun');
      if (st === 'Tawang') st = 'Semarang Tawang';
      if (st) map[st] = (map[st] || 0) + 1;
    });
    return Object.entries(map)
      .filter(([_, count]) => count > 0)
      .sort((a, b) => b[1] - a[1]);
  }, [dismantledDailyList]);

  // =========================================================================
  // --- STATS REGISTRASI HARIAN PER STASIUN ---
  // =========================================================================
  const registrasiPerStasiun = useMemo(() => {
    const stats = {};
    const stationList = safeStationData.length > 0 ? safeStationData : defaultStations.map(s => ({ stasiun: s }));

    stationList.forEach(st => {
      let s = String(st.stasiun || '').trim().toLowerCase();
      if (s === 'tawang') s = 'semarang tawang';
      if (s) stats[s] = 0;
    });

    // Menggunakan index yang sudah dipre-compute
    for (let i = 0; i < indexedPelangganDashboard.length; i++) {
      const p = indexedPelangganDashboard[i];
      if (p._tReg === selectedDate) {
        const st = p._stNormalized;
        if (stats[st] !== undefined) {
          stats[st] += 1;
        } else if (st) {
          stats[st] = 1;
        }
      }
    }

    return Object.keys(stats).sort().map(key => ({
      stasiun: key,
      total: stats[key]
    }));
  }, [indexedPelangganDashboard, safeStationData, defaultStations, selectedDate]);

  const totalRegistrasiHarian = registrasiPerStasiun.reduce((acc, curr) => acc + curr.total, 0);

  // --- STATE MODAL ---
  const [showDiscrepancyModal, setShowDiscrepancyModal] = useState(false);
  const [showKendalaModal, setShowKendalaModal] = useState(false);
  const [selectedKendalaStation, setSelectedKendalaStation] = useState('');
  const [kendalaSearchTerm, setKendalaSearchTerm] = useState('');
  const [showPendingModal, setShowPendingModal] = useState(false);
  const [selectedPendingStation, setSelectedPendingStation] = useState('');
  const [pendingSearchTerm, setPendingSearchTerm] = useState('');
  const [showVisitModal, setShowVisitModal] = useState(false);
  const [selectedVisitStation, setSelectedVisitStation] = useState('');
  const [visitSearchTerm, setVisitSearchTerm] = useState('');
  const [showDismantledModal, setShowDismantledModal] = useState(false);
  const [dismantledSearchTerm, setDismantledSearchTerm] = useState('');
  const [selectedRegStation, setSelectedRegStation] = useState(null);
  const [selectedPoStation, setSelectedPoStation] = useState(null);

  useEffect(() => {
    // Kunci scroll layar ketika salah satu modal terbuka
    if (showDiscrepancyModal || showKendalaModal || showPendingModal || showVisitModal || showDismantledModal || selectedRegStation || selectedPoStation || showBastModal) document.body.style.overflow = 'hidden';
    else document.body.style.overflow = 'auto';
    return () => { document.body.style.overflow = 'auto'; };
  }, [showDiscrepancyModal, showKendalaModal, showPendingModal, showVisitModal, showDismantledModal, selectedRegStation, selectedPoStation, showBastModal]);

  useEffect(() => {
    if (!showKendalaModal) {
      setSelectedKendalaStation('');
      setKendalaSearchTerm('');
    }
  }, [showKendalaModal]);

  useEffect(() => {
    if (!showPendingModal) {
      setSelectedPendingStation('');
      setPendingSearchTerm('');
    }
  }, [showPendingModal]);

  useEffect(() => {
    if (!showVisitModal) {
      setSelectedVisitStation('');
      setVisitSearchTerm('');
    }
  }, [showVisitModal]);

  const kendalaStationCounts = useMemo(() => buildStationCounts(kendalaList), [kendalaList]);
  const filteredKendalaList = useMemo(() => {
    const term = kendalaSearchTerm.trim().toLowerCase();
    return kendalaList.filter(item => {
      if (selectedKendalaStation && (normalizeStationName(item.stasiun || '') || 'Lainnya') !== selectedKendalaStation) return false;
      if (!term) return true;
      return (
        String(item.idPelanggan || '').toLowerCase().includes(term) ||
        String(item.namaPelanggan || '').toLowerCase().includes(term) ||
        String(item.stasiun || '').toLowerCase().includes(term)
      );
    });
  }, [kendalaList, selectedKendalaStation, kendalaSearchTerm]);

  const pendingStationCounts = useMemo(() => buildStationCounts(pendingList), [pendingList]);
  const filteredPendingList = useMemo(() => {
    const term = pendingSearchTerm.trim().toLowerCase();
    return pendingList.filter(item => {
      if (selectedPendingStation && (normalizeStationName(item.stasiun || '') || 'Lainnya') !== selectedPendingStation) return false;
      if (!term) return true;
      return (
        String(item.idPelanggan || '').toLowerCase().includes(term) ||
        String(item.namaPelanggan || '').toLowerCase().includes(term) ||
        String(item.stasiun || '').toLowerCase().includes(term)
      );
    });
  }, [pendingList, selectedPendingStation, pendingSearchTerm]);

  const visitStationCounts = useMemo(() => buildStationCounts(visitList), [visitList]);
  const filteredVisitList = useMemo(() => {
    const term = visitSearchTerm.trim().toLowerCase();
    return visitList.filter(item => {
      if (selectedVisitStation && (normalizeStationName(item.stasiun || '') || 'Lainnya') !== selectedVisitStation) return false;
      if (!term) return true;
      return (
        String(item.idPelanggan || '').toLowerCase().includes(term) ||
        String(item.namaPelanggan || '').toLowerCase().includes(term) ||
        String(item.stasiun || '').toLowerCase().includes(term)
      );
    });
  }, [visitList, selectedVisitStation, visitSearchTerm]);

  const activeDismantledList = dismantledDailyList;

  const dismantlePetugasMap = useMemo(() => {
    const map = new Map();
    (data.woDispatchData || []).forEach(w => {
      if (!w) return;
      const tipe = String(w.tipe_wo || w.tipeWo || '').toUpperCase();
      if (!tipe.includes('DISMANTLE')) return;
      const id = String(w.id_pelanggan || w.idPelanggan || '').trim().toUpperCase();
      if (!id) return;
      const rawPetugas = String(w.petugas || w.petugas_username || '').replace(/^@+/, '').trim();
      if (!rawPetugas || rawPetugas === '-') return;
      const isDone = String(w.status_wo || '').toUpperCase() === 'DONE';
      const existing = map.get(id);
      if (!existing || (isDone && !existing.isDone)) {
        map.set(id, { name: rawPetugas, isDone });
      }
    });
    return map;
  }, [data.woDispatchData]);

  const getDismantlePetugas = (cust) => {
    const idUpper = String(cust?.idPelanggan || '').trim().toUpperCase();
    const fromDispatch = idUpper ? dismantlePetugasMap.get(idUpper)?.name : '';
    if (fromDispatch) return fromDispatch;
    const woStr = String(cust?.woDismantle || '');
    const m = woStr.match(/Teknisi:\s*([^|\n]+)/i);
    if (m && m[1] && m[1].trim() !== '-') return m[1].trim();
    return String(cust?.petugasDismantle || '').replace(/^@+/, '').trim();
  };

  const filteredDismantledList = useMemo(() => {
    if (!dismantledSearchTerm.trim()) return activeDismantledList;
    const term = dismantledSearchTerm.toLowerCase();
    return activeDismantledList.filter(c => {
      const id = String(c.idPelanggan || '').toLowerCase();
      const nama = String(c.namaPelanggan || '').toLowerCase();
      const st = String(c.stasiun || '').toLowerCase();
      const odp = String(c.odpAktual || c.odp || '').toLowerCase();
      const ptg = getDismantlePetugas(c).toLowerCase();
      return id.includes(term) || nama.includes(term) || st.includes(term) || odp.includes(term) || ptg.includes(term);
    });
  }, [activeDismantledList, dismantledSearchTerm, dismantlePetugasMap]);

  // --- LIST DAFTAR REGISTRASI UNTUK POP-UP (DIFILTER BERDASARKAN STASIUN YANG DIKLIK) ---
  const registrasiList = useMemo(() => {
    if (!selectedRegStation) return [];
    let selSt = String(selectedRegStation || '').trim().toLowerCase();
    if (selSt === 'tawang') selSt = 'semarang tawang';

    const result = [];
    for (let i = 0; i < indexedPelangganDashboard.length; i++) {
      const p = indexedPelangganDashboard[i];
      if (p._tReg === selectedDate && p._stNormalized === selSt) {
        result.push(p.raw);
      }
    }
    return result;
  }, [indexedPelangganDashboard, selectedDate, selectedRegStation]);

  // --- LIST DAFTAR DETAIL PO UNTUK POP-UP PER STASIUN ---
  const detailPoList = useMemo(() => {
    if (!selectedPoStation) return [];
    let targetSt = String(selectedPoStation).toLowerCase().trim();
    if (targetSt === 'tawang') targetSt = 'semarang tawang';
    return (data.detailPoData || []).filter(po => {
      let poSt = String(po.stasiun || '').toLowerCase().trim();
      if (poSt === 'tawang') poSt = 'semarang tawang';
      return poSt === targetSt || poSt.includes(targetSt) || targetSt.includes(poSt);
    });
  }, [data.detailPoData, selectedPoStation]);

  // --- LOGIKA SELISIH (Dengan Early Skip O(1) untuk 99.9% Baris) ---
  const discrepancyList = useMemo(() => {
    const result = [];
    for (let i = 0; i < indexedPelangganDashboard.length; i++) {
      const row = indexedPelangganDashboard[i];
      const isIkrSelected = row._isIkr && row._tIkr === selectedDate;
      const isAktSelected = row._isAktif && row._tAkt === selectedDate;

      // Early exit: jika IKR dan AKT bukan pada tanggal yang dipilih, lewati langsung
      if (!isIkrSelected && !isAktSelected) continue;

      if (row._isNonIkrStatus && !row._isAktif) continue;

      if (isIkrSelected && !isAktSelected) {
        result.push({ ...row.raw, discrepancyType: 'BELUM REPORT AKTIVASI' });
      } else if (isAktSelected && !isIkrSelected) {
        result.push({ ...row.raw, discrepancyType: 'AKTIVASI KENDALA KEMARIN' });
      }
    }
    return result;
  }, [indexedPelangganDashboard, selectedDate]);

  // --- FILTER RIWAYAT ---
  const [historyTab, setHistoryTab] = useState('aktivasi'); // 'aktivasi' | 'registrasi'
  const [historyFilter, setHistoryFilter] = useState('');
  const [isHistoryDropdownOpen, setIsHistoryDropdownOpen] = useState(false);

  const uniqueHistoryStations = useMemo(() => {
    const list = stationLookup.map(item => toProperCase(item.rawSt)).filter(Boolean);
    return [...new Set(list)].sort();
  }, [stationLookup]);

  const historyAktivasi = useMemo(() => {
    const filterNorm = historyFilter ? String(historyFilter).toLowerCase().trim() : '';
    const result = [];
    for (let i = 0; i < indexedPelangganDashboard.length; i++) {
      const row = indexedPelangganDashboard[i];
      if (row._tAkt !== selectedDate || !row._isAktif) continue;
      if (filterNorm && row._stLower !== filterNorm) continue;
      result.push({ ...row.raw, time: row._timeAkt });
    }
    return result.sort((a, b) => b.time.localeCompare(a.time));
  }, [indexedPelangganDashboard, historyFilter, selectedDate]);

  const historyRegistrasi = useMemo(() => {
    const filterNorm = historyFilter ? String(historyFilter).toLowerCase().trim() : '';
    const result = [];
    for (let i = 0; i < indexedPelangganDashboard.length; i++) {
      const row = indexedPelangganDashboard[i];
      if (row._tRegHistory !== selectedDate) continue;
      if (filterNorm && row._stLower !== filterNorm) continue;

      let sales = row.raw.namaSales || row.raw.sales;
      const isMandiri = !sales || sales === '-' || String(sales).trim().toLowerCase() === 'daftar mandiri';
      if (isMandiri) sales = 'Daftar Mandiri';

      result.push({ ...row.raw, time: row._timeReg, salesDisplay: sales });
    }
    return result.sort((a, b) => b.time.localeCompare(a.time));
  }, [indexedPelangganDashboard, historyFilter, selectedDate]);

  const [petugasMode, setPetugasMode] = useState('aktivasi');

  // --- CHART PETUGAS ---
  const chartPetugasData = useMemo(() => {
    const map = {};

    if (petugasMode === 'kendala') {
      kendalaList.forEach(row => {
        const stasiun = row.stasiun || 'Tanpa Stasiun';
        const pKendala = (row.extractedReporter && row.extractedReporter !== '-') ? row.extractedReporter : 'Tanpa Pelapor';
        if (!map[pKendala]) map[pKendala] = { nama: pKendala, stasiun: stasiun, kendala: 0 };
        map[pKendala].kendala += 1;
      });
    } else if (petugasMode === 'dismantled') {
      const dismantleTechMap = new Map();
      (data.woDispatchData || []).forEach(w => {
        const tipe = String(w?.tipe_wo || w?.tipeWo || '').trim().toUpperCase();
        if (tipe !== 'DISMANTLE') return;
        const cid = String(w?.id_pelanggan || w?.idPelanggan || '').trim().toUpperCase();
        const tech = String(w?.petugas || w?.petugas_username || '').replace(/^@/, '').trim();
        if (!cid || !tech) return;
        const stWo = String(w?.status_wo || w?.statusWo || '').trim().toUpperCase();
        if (!dismantleTechMap.has(cid) || stWo === 'DONE') {
          dismantleTechMap.set(cid, tech);
        }
      });

      dismantledDailyList.forEach(row => {
        const stasiun = row.stasiun || 'Tanpa Stasiun';
        const cid = String(row.idPelanggan || row.id_pelanggan || '').trim().toUpperCase();
        const woInfo = extractDismantleData(row);
        const woTeknisi = woInfo?.reporter && woInfo.reporter !== row.petugasAktivasi && woInfo.reporter !== row.petugasIkr
          ? String(woInfo.reporter).replace(/^@/, '').trim()
          : '';
        const pDis = dismantleTechMap.get(cid) || woTeknisi || 'Tanpa Nama Petugas';
        if (!map[pDis]) map[pDis] = { nama: pDis, stasiun: stasiun, dismantled: 0 };
        map[pDis].dismantled += 1;
      });
    } else {
      for (let i = 0; i < indexedPelangganDashboard.length; i++) {
        const row = indexedPelangganDashboard[i];
        const stasiun = row.raw.stasiun || 'Tanpa Stasiun';

        if (petugasMode === 'aktivasi') {
          const pAkt = row.raw.petugasAktivasi;
          if (pAkt && row._tAkt === selectedDate && row._isAktif) {
            if (!map[pAkt]) map[pAkt] = { nama: pAkt, stasiun: stasiun, aktivasi: 0 };
            map[pAkt].aktivasi += 1;
          }
        } else if (petugasMode === 'ikr') {
          const pIkr = row.raw.petugasIkr;
          if (pIkr && row._tIkr === selectedDate && row._isIkr) {
            if (!map[pIkr]) map[pIkr] = { nama: pIkr, stasiun: stasiun, ikr: 0 };
            map[pIkr].ikr += 1;
          }
        }
      }
    }

    return Object.values(map)
      .sort((a, b) => {
        if (petugasMode === 'aktivasi') return b.aktivasi - a.aktivasi;
        if (petugasMode === 'ikr') return b.ikr - a.ikr;
        if (petugasMode === 'dismantled') return b.dismantled - a.dismantled;
        return b.kendala - a.kendala;
      })
      .map(p => ({
        ...p,
        chartKey: `${p.nama}|${p.stasiun}`
      }));
  }, [indexedPelangganDashboard, kendalaList, dismantledDailyList, petugasMode, selectedDate]);

  const maxNameLength = chartPetugasData.reduce((max, p) => Math.max(max, (p.nama || '').length), 0);
  const dynamicYAxisWidth = Math.min(Math.max(90, maxNameLength * 8 + 20), 200);
  const dynamicHeight = Math.max(300, chartPetugasData.length * 45);

  const modalBastData = useMemo(() => {
    if (partnerBastData.length > 0) return partnerBastData;
    const list = [];
    for (let i = 0; i < indexedPelangganDashboard.length; i++) {
      const p = indexedPelangganDashboard[i];
      if (p._tAkt === selectedDate && p._isAktif) {
        list.push({
          idPelanggan: p.raw.idPelanggan || p.raw.id_pelanggan,
          namaPelanggan: p.raw.namaPelanggan || p.raw.nama_pelanggan,
          stasiun: p.raw.stasiun,
          jam: formatToWibTime(p.raw.tglAktivasi || p.raw.timestampAktivasi)
        });
      }
    }
    return list;
  }, [partnerBastData, indexedPelangganDashboard, selectedDate]);

  const renderStatValue = (actualValue, variant = 'stat') => {
    if (isSyncing) {
      if (variant === 'compact') {
        return <span className="h-3.5 w-4 bg-slate-200/90 animate-pulse rounded inline-block align-middle"></span>;
      }
      if (variant === 'total') {
        return <span className="h-3.5 w-5 bg-blue-300/80 animate-pulse rounded inline-block align-middle ml-1"></span>;
      }
      return <div className="h-5 sm:h-7 w-9 sm:w-14 bg-slate-200/80 animate-pulse rounded inline-block align-middle"></div>;
    }
    return actualValue;
  };

  const hasData = (data.pelangganData && data.pelangganData.length > 0) || (data.stationData && data.stationData.length > 0) || (data.fastKpi && data.fastKpi.totalAktif > 0);

  if (isSyncing && !hasData) {
    return <DashboardSkeleton />;
  }

  return (
    <div className={`w-full ${viewMode === 'dashboard' ? 'space-y-3 sm:space-y-4 lg:space-y-6' : ''} page-enter pb-16 lg:pb-8`}>
      {viewMode === 'dashboard' && (
        <>
          {/* MOBILE ONLY: Welcome Banner Ala mobile.html */}
          <div className="lg:hidden bg-gradient-to-br from-blue-700 to-[#1e3a8a] rounded-xl p-4 text-white shadow-md relative overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative z-10">
              <h2 className="text-base font-bold mb-0.5 tracking-tight">Selamat Datang di OpsTracker!</h2>
              <p className="text-blue-100 text-[10.5px]">Pantau Operasional Desnarum hari ini.</p>
            </div>
            <div className="relative z-10 flex items-center justify-between sm:justify-end gap-2">
              <div className="bg-white/20 px-2.5 py-1.5 rounded-lg border border-white/20 flex items-center gap-1.5 shadow-sm text-white w-full sm:w-auto justify-between sm:justify-start">
                <div className="flex items-center gap-1.5">
                  <Icon name="calendar" size={14} className="text-blue-200" />
                  <span className="text-[10px] font-bold text-blue-200 sm:hidden">Tanggal:</span>
                </div>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="text-[11px] font-bold text-white bg-transparent outline-none cursor-pointer [color-scheme:dark]"
                />
              </div>
            </div>
            <Icon name="activity" size={110} className="absolute -right-6 -bottom-6 text-white opacity-10 pointer-events-none" />
          </div>

          {/* KPI CARDS (2-COL ON MOBILE, 3-COL ON TABLET, 6-COL ON DESKTOP) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3 lg:gap-3.5 xl:gap-4 items-stretch">
            <StatCard
              compact
              className="h-full"
              title="Total Aktivasi HC"
              value={renderStatValue(totalPelangganAktif)}
              icon="activity"
              bg="bg-orange-50"
              iconColor="text-orange-500"
              infoTooltip="Total seluruh Aktivasi HC dari Dashboard E16."
            />

            <StatCard
              compact
              className="h-full"
              title="Aktivasi"
              value={renderStatValue(totalAktivasiHarian)}
              icon="check-circle"
              bg="bg-emerald-50"
              iconColor="text-emerald-500"
              infoTooltip={`Total aktivasi pada tanggal ${formattedDate}`}
            />

            <div
              onClick={() => { if (pendingList.length > 0 && !isSyncing) setShowPendingModal(true); }}
              className={`h-full flex flex-col ${pendingList.length > 0 && !isSyncing ? "cursor-pointer transform transition-all duration-200 hover:scale-[1.02] active:scale-95 rounded-xl ring-2 ring-transparent hover:ring-blue-200" : ""}`}
              title={pendingList.length > 0 && !isSyncing ? "Klik untuk melihat detail pelanggan yang pending" : ""}
            >
              <StatCard
                compact
                className="h-full flex-1"
                title="Pending"
                value={renderStatValue(totalPendingHarian)}
                icon="hourglass"
                bg="bg-blue-50"
                iconColor="text-blue-500"
                infoTooltip={`Total pelanggan berstatus Pending pada tanggal ${formattedDate}`}
              />
            </div>

            <div
              onClick={() => { if (kendalaList.length > 0 && !isSyncing) setShowKendalaModal(true); }}
              className={`h-full flex flex-col ${kendalaList.length > 0 && !isSyncing ? "cursor-pointer transform transition-all duration-200 hover:scale-[1.02] active:scale-95 rounded-xl ring-2 ring-transparent hover:ring-rose-200" : ""}`}
              title={kendalaList.length > 0 && !isSyncing ? "Klik untuk melihat detail pelanggan yang terkendala" : ""}
            >
              <StatCard
                compact
                className="h-full flex-1"
                title="Kendala"
                value={renderStatValue(totalKendalaHarian)}
                icon="alert-triangle"
                bg="bg-rose-50"
                iconColor="text-rose-500"
                infoTooltip={`Total pelanggan yang masih dalam status Kendala`}
              />
            </div>

            <div
              onClick={() => { if (visitList.length > 0 && !isSyncing) setShowVisitModal(true); }}
              className={`h-full flex flex-col ${visitList.length > 0 && !isSyncing ? "cursor-pointer transform transition-all duration-200 hover:scale-[1.02] active:scale-95 rounded-xl ring-2 ring-transparent hover:ring-purple-200" : ""}`}
              title={visitList.length > 0 && !isSyncing ? "Klik untuk melihat detail tiket visit/gangguan" : ""}
            >
              <StatCard
                compact
                className="h-full flex-1"
                title="Visit / Gangguan"
                value={renderStatValue(totalVisitHarian)}
                icon="headset"
                bg="bg-purple-50"
                iconColor="text-purple-500"
                infoTooltip={`Total tiket visit/gangguan pada tanggal ${formattedDate}`}
              />
            </div>

            <div
              onClick={() => { if (totalDismantledHarian > 0 && !isSyncing) setShowDismantledModal(true); }}
              className={`h-full flex flex-col ${totalDismantledHarian > 0 && !isSyncing ? "cursor-pointer transform transition-all duration-200 hover:scale-[1.02] active:scale-95 rounded-xl ring-2 ring-transparent hover:ring-slate-300" : ""}`}
              title={totalDismantledHarian > 0 && !isSyncing ? "Klik untuk melihat rincian pelanggan dismantled" : ""}
            >
              <StatCard
                compact
                className="h-full flex-1"
                title="Dismantle"
                value={renderStatValue(totalDismantledHarian)}
                icon="x-circle"
                bg="bg-slate-100"
                iconColor="text-slate-600"
                infoTooltip={`Total pelanggan yang di-dismantle pada tanggal ${formattedDate}`}
              />
            </div>
          </div>

          {/* --- CARD: REGISTRASI PELANGGAN HARI INI --- */}
          <div className="bg-white p-3.5 sm:p-4 lg:p-5 rounded-xl border border-slate-200/80 relative overflow-hidden">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between mb-3 sm:mb-4 border-b border-slate-50 pb-2.5 sm:pb-3 gap-2.5 sm:gap-3">
              <div className="flex items-center gap-2.5 sm:gap-3">
                <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-blue-50 flex items-center justify-center text-blue-600 shrink-0">
                  <Icon name="user-plus" size={16} className="sm:hidden" />
                  <span className="hidden sm:inline-flex"><Icon name="user-plus" size={20} /></span>
                </div>
                <div>
                  <h3 className="text-[13px] sm:text-[15px] font-bold text-slate-800 tracking-tight leading-snug">Registrasi Pelanggan Hari Ini</h3>
                  <p className="text-[9px] sm:text-[11px] text-slate-400">Total pendaftaran (sales) baru pada {formattedDate}</p>
                </div>
              </div>
              <div className="bg-blue-600 text-white px-2.5 sm:px-4 py-1 sm:py-1.5 rounded-lg text-[10px] sm:text-sm font-bold shadow-sm shadow-blue-500/20 shrink-0 w-full sm:w-auto text-center flex items-center justify-center">
                Total: {renderStatValue(totalRegistrasiHarian, 'total')}
              </div>
            </div>

            {/* Grid Stasiun ala mobile.html */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3">
              {registrasiPerStasiun.map((item, idx) => (
                <div
                  key={idx}
                  onClick={() => {
                    if (item.total > 0 && !isSyncing) setSelectedRegStation(item.stasiun);
                  }}
                  className={`flex justify-between items-center border border-slate-200/80 rounded-lg p-2.5 transition-colors group ${item.total > 0 && !isSyncing ? 'bg-white cursor-pointer hover:bg-blue-50 hover:border-blue-300 active:scale-95' : 'bg-slate-50/60 opacity-80'}`}
                  title={item.total > 0 && !isSyncing ? `Lihat pendaftar dari stasiun ${toProperCase(item.stasiun)}` : "Belum ada pendaftar"}
                >
                  <span className={`text-[9px] sm:text-[11px] font-bold uppercase tracking-wide truncate mr-1.5 ${item.total > 0 ? 'text-slate-700 group-hover:text-blue-700' : 'text-slate-400'}`}>
                    {toProperCase(item.stasiun)}
                  </span>
                  <span className={`text-xs sm:text-base font-black shrink-0 ${item.total > 0 ? 'text-blue-600' : 'text-slate-300'}`}>
                    {renderStatValue(item.total, 'compact')}
                  </span>
                </div>
              ))}
            </div>
          </div>
          {/* --- AKHIR CARD REGISTRASI --- */}

          {/* 2 KOLOM: Raihan & Report */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4 lg:gap-6 items-start">
            {/* RAIHAN AKTIVASI */}
            <div className="bg-white p-3.5 sm:p-5 lg:p-6 rounded-xl border border-slate-200/80 flex flex-col w-full h-full relative">
              {isSyncing && <div className="absolute inset-0 bg-white/80 z-10 rounded-xl flex items-center justify-center"><div className="w-8 h-8 border-4 border-blue-200 border-t-blue-500 rounded-full animate-spin"></div></div>}

              <div className="flex items-center mb-0.5 sm:mb-1 gap-2">
                <Icon name="train" className="text-emerald-500 shrink-0" size={18} />
                <h2 className="text-[13px] sm:text-base lg:text-lg font-bold text-slate-800">Raihan Aktivasi Harian per Stasiun</h2>
              </div>
              <p className="text-slate-400 text-[9.5px] sm:text-xs mb-3.5 sm:mb-6 ml-6 sm:ml-7">Progres aktivasi pada tanggal <span className="font-semibold">{formattedDate}</span></p>
              <div className="w-full flex-1"><TrainChart data={dynamicStationData} /></div>
            </div>

            {/* REPORT PETUGAS */}
            <div className="bg-white p-3.5 sm:p-5 lg:p-6 rounded-xl border border-slate-200/80 flex flex-col h-full relative">
              {isSyncing && <div className="absolute inset-0 bg-white/80 z-10 rounded-xl flex items-center justify-center"><div className="w-8 h-8 border-4 border-blue-200 border-t-blue-500 rounded-full animate-spin"></div></div>}

              <div className="flex justify-between items-start mb-2.5 sm:mb-4 gap-2">
                <div>
                  <h2 className="text-[13px] sm:text-base lg:text-lg font-bold text-slate-800">Report Petugas Lapangan</h2>
                  <p className="text-slate-400 text-[9.5px] sm:text-xs mt-0.5">Data pekerjaan pada <span className="font-semibold">{formattedDate}</span></p>
                </div>

                {/* BAST PARTNER BADGE (POJOK KANAN KARTU) */}
                <div className="flex items-center shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setBastInitialFilter(
                        bastComparison.unbastCount > 0
                          ? 'UNBAST'
                          : (bastComparison.unreportedCount > 0 ? 'UNREPORTED' : 'ALL')
                      );
                      setShowBastModal(true);
                    }}
                    className={`group relative flex items-center gap-2 sm:gap-2.5 px-2.5 py-1.5 sm:px-3 sm:py-1.5 rounded-xl border transition-all duration-200 text-left cursor-pointer active:scale-95 ${bastComparison.hasDiscrepancy
                      ? 'bg-gradient-to-r from-amber-50 via-orange-50 to-amber-100/80 border-amber-300 shadow-xs hover:shadow-md hover:border-amber-400 hover:from-amber-100/70 hover:to-orange-100/90 ring-2 ring-amber-400/25'
                      : 'bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-100/70 border-emerald-200/90 shadow-xs hover:shadow-md hover:border-emerald-300 hover:from-emerald-100/60 hover:to-teal-100/80'
                      }`}
                    title={
                      bastComparison.hasDiscrepancy
                        ? `Perhatian: Terdapat selisih data (${bastComparison.unbastCount > 0
                          ? `${bastComparison.unbastCount} belum BAST`
                          : (bastComparison.unreportedCount > 0 ? `${bastComparison.unreportedCount} belum dilaporkan` : `${bastComparison.diff} data berbeda`)
                        }). Klik untuk melihat komparasi BAST!`
                        : "Klik untuk melihat komparasi dan daftar BAST (Aktivasi Web Partner) hari ini"
                    }
                  >
                    {/* Notif Ping Badge Dot saat ada selisih */}
                    {bastComparison.hasDiscrepancy && (
                      <span className="absolute -top-1.5 -right-1.5 flex h-4 w-4 z-10" title="Ada selisih laporan!">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-4 w-4 bg-amber-500 text-[9px] font-black text-white items-center justify-center shadow-xs">
                          !
                        </span>
                      </span>
                    )}

                    <div className={`w-6 h-6 sm:w-7 sm:h-7 rounded-lg text-white flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform shrink-0 ${bastComparison.hasDiscrepancy ? 'bg-amber-600' : 'bg-emerald-600'
                      }`}>
                      <Icon name={bastComparison.hasDiscrepancy ? 'alert-triangle' : 'check-check'} size={14} className="text-white" />
                    </div>
                    <div className="flex flex-col">
                      <div className="flex items-center gap-1">
                        <span className={`text-[10px] sm:text-[11px] font-black uppercase tracking-wider leading-none ${bastComparison.hasDiscrepancy ? 'text-amber-900' : 'text-emerald-800'
                          }`}>
                          BAST
                        </span>
                        {isSelectedToday && !bastComparison.hasDiscrepancy && (
                          <span className="relative flex h-1.5 w-1.5">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500"></span>
                          </span>
                        )}
                      </div>
                      <span className={`text-[8.5px] sm:text-[9.5px] font-semibold mt-0.5 ${bastComparison.hasDiscrepancy ? (bastComparison.isCrossDateOnly ? 'text-sky-700' : 'text-amber-700') : 'text-emerald-600/90'
                        }`}>
                        {bastComparison.hasDiscrepancy
                          ? (bastComparison.unbastCount > 0
                              ? `${bastComparison.unbastCount} Blm BAST`
                              : (bastComparison.unreportedCount > 0
                                  ? `${bastComparison.unreportedCount} Belum Lapor`
                                  : (bastComparison.crossDateCount > 0 ? `${bastComparison.crossDateCount} Aktivasi kemarin` : 'Ada Selisih')))
                          : (isSelectedToday ? 'Web Partner' : 'Aktivasi')}
                      </span>
                    </div>
                    <div className={`ml-0.5 pl-2 sm:pl-2.5 border-l flex items-baseline ${bastComparison.hasDiscrepancy ? 'border-amber-300/90' : 'border-emerald-200/90'
                      }`}>
                      <span className={`text-sm sm:text-base lg:text-lg font-black font-mono tracking-tight ${bastComparison.hasDiscrepancy ? 'text-amber-950' : 'text-emerald-950'
                        }`}>
                        {isBastLoading ? (
                          <span className={`inline-block w-4 h-4 border-2 border-t-transparent rounded-full animate-spin ${bastComparison.hasDiscrepancy ? 'border-amber-600' : 'border-emerald-600'
                            }`}></span>
                        ) : (
                          bastDisplayCount
                        )}
                      </span>
                    </div>
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-2 mb-3 sm:mb-4">
                {/* Filter Chips Pill */}
                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2">
                  <button
                    onClick={() => setPetugasMode('aktivasi')}
                    className={`px-2.5 sm:px-3.5 py-1.5 sm:py-1 rounded-xl sm:rounded-full text-[11px] sm:text-xs font-bold transition-colors border flex items-center justify-between sm:justify-start ${petugasMode === 'aktivasi' ? 'bg-blue-50 border-blue-200 text-blue-700' : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'}`}
                  >
                    <div className="flex items-center gap-1.5">
                      <div className={`w-1.5 h-1.5 rounded-full ${petugasMode === 'aktivasi' ? 'bg-blue-500' : 'bg-slate-300'}`}></div>
                      Aktivasi
                    </div>
                    <span className={`ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-black ${petugasMode === 'aktivasi' ? 'bg-blue-200 text-blue-800' : 'bg-slate-200 text-slate-500'}`}>
                      {dailyStats.aktivasi}
                    </span>
                  </button>

                  <button
                    onClick={() => setPetugasMode('ikr')}
                    className={`px-2.5 sm:px-3.5 py-1.5 sm:py-1 rounded-xl sm:rounded-full text-[11px] sm:text-xs font-bold transition-colors border flex items-center justify-between sm:justify-start ${petugasMode === 'ikr' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'}`}
                  >
                    <div className="flex items-center gap-1.5">
                      <div className={`w-1.5 h-1.5 rounded-full ${petugasMode === 'ikr' ? 'bg-emerald-500' : 'bg-slate-300'}`}></div>
                      IKR
                    </div>
                    <span className={`ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-black ${petugasMode === 'ikr' ? 'bg-emerald-200 text-emerald-800' : 'bg-slate-200 text-slate-500'}`}>
                      {dailyStats.ikr}
                    </span>
                  </button>

                  <button
                    onClick={() => setPetugasMode('kendala')}
                    className={`px-2.5 sm:px-3.5 py-1.5 sm:py-1 rounded-xl sm:rounded-full text-[11px] sm:text-xs font-bold transition-colors border flex items-center justify-between sm:justify-start ${petugasMode === 'kendala' ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'}`}
                  >
                    <div className="flex items-center gap-1.5">
                      <div className={`w-1.5 h-1.5 rounded-full ${petugasMode === 'kendala' ? 'bg-rose-500' : 'bg-slate-300'}`}></div>
                      Kendala
                    </div>
                    <span className={`ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-black ${petugasMode === 'kendala' ? 'bg-rose-200 text-rose-800' : 'bg-slate-200 text-slate-500'}`}>
                      {totalKendalaHarian}
                    </span>
                  </button>

                  <button
                    onClick={() => setPetugasMode('dismantled')}
                    className={`px-2.5 sm:px-3.5 py-1.5 sm:py-1 rounded-xl sm:rounded-full text-[11px] sm:text-xs font-bold transition-colors border flex items-center justify-between sm:justify-start ${petugasMode === 'dismantled' ? 'bg-slate-200 border-slate-300 text-slate-800' : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'}`}
                  >
                    <div className="flex items-center gap-1.5">
                      <div className={`w-1.5 h-1.5 rounded-full ${petugasMode === 'dismantled' ? 'bg-slate-700' : 'bg-slate-300'}`}></div>
                      Dismantled
                    </div>
                    <span className={`ml-1.5 px-1.5 py-0.5 rounded text-[9px] font-black ${petugasMode === 'dismantled' ? 'bg-slate-300 text-slate-800' : 'bg-slate-200 text-slate-500'}`}>
                      {totalDismantledHarian}
                    </span>
                  </button>
                </div>

                {/* Status / Notifikasi Sinkronisasi & Selisih BAST */}
                <div className="flex flex-wrap items-center gap-2">
                  {/* 1. NOTIFIKASI SELISIH BAST VS REPORT PETUGAS */}
                  {bastComparison.hasDiscrepancy && (
                    <button
                      type="button"
                      onClick={() => {
                        setBastInitialFilter(
                          bastComparison.unbastCount > 0
                            ? 'UNBAST'
                            : (bastComparison.unreportedCount > 0 ? 'UNREPORTED' : 'ALL')
                        );
                        setShowBastModal(true);
                      }}
                      className="text-[10px] sm:text-xs font-bold bg-gradient-to-r from-amber-50 to-orange-50 text-amber-900 px-2.5 py-1.5 rounded-lg border border-amber-300 inline-flex items-center shadow-xs cursor-pointer hover:bg-amber-100 hover:border-amber-400 hover:shadow-sm transition-all group w-max active:scale-95"
                      title="Klik untuk melihat komparasi dan daftar pelanggan selisih BAST"
                    >
                      <span className="relative flex h-2 w-2 mr-1.5 shrink-0">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                      </span>
                      <Icon name="alert-triangle" size={12} className="mr-1.5 text-amber-600 shrink-0" />
                      <span>
                        Selisih BAST:{' '}
                        <span className="font-black text-amber-950 underline decoration-amber-400 underline-offset-2">
                          {bastComparison.unbastCount > 0
                            ? `${bastComparison.unbastCount} Belum BAST`
                            : (bastComparison.unreportedCount > 0
                                ? `${bastComparison.unreportedCount} Belum Lapor`
                                : (bastComparison.crossDateCount > 0
                                    ? `${bastComparison.crossDateCount} Aktivasi kendala kemarin`
                                    : `${bastComparison.diff} Data Berbeda`))}
                        </span>{' '}
                        ({bastComparison.totalBast} BAST vs {bastComparison.totalReported} Report)
                      </span>
                      <Icon name="chevron-right" size={11} className="ml-1.5 text-amber-600 opacity-70 group-hover:translate-x-0.5 transition-transform shrink-0" />
                    </button>
                  )}

                  {/* 2. NOTIFIKASI SELISIH IKR VS AKTIVASI (JIKA ADA) */}
                  {discrepancyList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowDiscrepancyModal(true)}
                      className="text-[10px] sm:text-xs font-bold bg-[#fffbeb] text-[#b45309] px-2.5 py-1.5 rounded-lg border border-[#fcd34d] inline-flex items-center shadow-xs cursor-pointer hover:bg-[#fef3c7] hover:border-amber-400 transition-all group w-max active:scale-95"
                      title="Klik untuk melihat selisih IKR vs Aktivasi"
                    >
                      <Icon name="alert-circle" size={12} className="mr-1.5 text-[#f59e0b] shrink-0" />
                      <span>Selisih IKR vs Aktivasi: {discrepancyList.length} data</span>
                      <Icon name="chevron-right" size={11} className="ml-1 opacity-70 group-hover:translate-x-0.5 transition-transform shrink-0" />
                    </button>
                  )}

                  {/* 3. JIKA SEMUA SINKRON (TIDAK ADA SELISIH BAST DAN TIDAK ADA SELISIH IKR) */}
                  {!bastComparison.hasDiscrepancy && discrepancyList.length === 0 && (
                    <div className="text-[10px] sm:text-xs font-bold bg-emerald-50 text-emerald-700 px-2.5 py-1.5 rounded-lg border border-emerald-200 inline-flex items-center shadow-xs w-max">
                      <Icon name="check-circle" size={12} className="mr-1.5 text-emerald-500 shrink-0" />
                      Semua Data Laporan &amp; BAST Sinkron ({bastComparison.totalReported}/{bastComparison.totalBast})
                    </div>
                  )}
                </div>
              </div>

              {/* MOBILE LIST LEADERBOARD COMPACT */}
              <div className="lg:hidden space-y-2 pt-1 max-h-[280px] overflow-y-auto custom-scrollbar pr-0.5">
                {chartPetugasData.length === 0 ? (
                  <div className="text-center text-[11px] text-slate-400 py-6">Belum ada data {petugasMode} di tanggal ini.</div>
                ) : (
                  (() => {
                    const maxVal = Math.max(...chartPetugasData.map(p => petugasMode === 'aktivasi' ? p.aktivasi : petugasMode === 'ikr' ? p.ikr : petugasMode === 'dismantled' ? p.dismantled : p.kendala), 1);
                    const barColor = petugasMode === 'aktivasi' ? 'bg-blue-600' : petugasMode === 'ikr' ? 'bg-emerald-500' : petugasMode === 'dismantled' ? 'bg-slate-600' : 'bg-rose-500';
                    const textColor = petugasMode === 'aktivasi' ? 'text-blue-700' : petugasMode === 'ikr' ? 'text-emerald-700' : petugasMode === 'dismantled' ? 'text-slate-700' : 'text-rose-700';

                    return chartPetugasData.map((item, idx) => {
                      const currentVal = petugasMode === 'aktivasi' ? item.aktivasi : petugasMode === 'ikr' ? item.ikr : petugasMode === 'dismantled' ? item.dismantled : item.kendala;
                      const percentage = Math.max(4, (currentVal / maxVal) * 100);
                      const displayName = String(item.nama || '').trim() || '-';

                      return (
                        <div key={idx} className="bg-slate-50/70 border border-slate-100 rounded-xl px-2.5 py-2">
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[10px] font-bold text-slate-400 font-mono shrink-0">#{idx + 1}</span>
                              <span className="text-[11px] font-bold text-slate-800 truncate">{displayName}</span>
                              <span className="text-[9px] font-semibold text-slate-500 bg-white border border-slate-200 px-1.5 py-0.5 rounded shrink-0">
                                {toProperCase(item.stasiun)}
                              </span>
                            </div>
                            <span className={`text-xs font-black font-mono shrink-0 ${textColor}`}>{currentVal}</span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-200/80 rounded-full overflow-hidden">
                            <div className={`h-full ${barColor} rounded-full transition-all duration-700 ease-out`} style={{ width: `${percentage}%` }}></div>
                          </div>
                        </div>
                      );
                    });
                  })()
                )}
              </div>

              {/* DESKTOP CHART VIEW (>= lg) ASLI */}
              <div className="hidden lg:block flex-1 relative min-h-[260px] sm:min-h-[300px]">
                <div className="absolute inset-0 overflow-y-auto custom-scrollbar pr-1 sm:pr-2">
                  {chartPetugasData.length > 0 ? (
                    <div style={{ height: `${dynamicHeight}px`, minWidth: '180px', width: '100%' }}>
                      <ResponsiveContainer width="100%" height="100%" minWidth={10} minHeight={10}>
                        <BarChart data={chartPetugasData} layout="vertical" margin={{ left: 0, right: 20, top: 10, bottom: 10 }}>
                          <XAxis type="number" hide />
                          <YAxis dataKey="chartKey" type="category" axisLine={false} tickLine={false} width={dynamicYAxisWidth} tick={<CustomYAxisTick />} />
                          <Tooltip cursor={{ fill: '#f8fafc' }} content={<CustomTooltipPetugas />} />

                          {petugasMode === 'aktivasi' && (
                            <Bar dataKey="aktivasi" name="Aktivasi" fill="#2b63e8" radius={[0, 4, 4, 0]} barSize={16} label={{ position: 'right', fontSize: 11, fontWeight: 'bold', fill: '#1e4ed8' }} isAnimationActive={isInitialChartAnimationActive()} />
                          )}
                          {petugasMode === 'ikr' && (
                            <Bar dataKey="ikr" name="IKR" fill="#10b981" radius={[0, 4, 4, 0]} barSize={16} label={{ position: 'right', fontSize: 11, fontWeight: 'bold', fill: '#10b981' }} isAnimationActive={isInitialChartAnimationActive()} />
                          )}
                          {petugasMode === 'kendala' && (
                            <Bar dataKey="kendala" name="Kendala" fill="#f43f5e" radius={[0, 4, 4, 0]} barSize={16} label={{ position: 'right', fontSize: 11, fontWeight: 'bold', fill: '#f43f5e' }} isAnimationActive={isInitialChartAnimationActive()} />
                          )}
                          {petugasMode === 'dismantled' && (
                            <Bar dataKey="dismantled" name="Dismantled" fill="#475569" radius={[0, 4, 4, 0]} barSize={16} label={{ position: 'right', fontSize: 11, fontWeight: 'bold', fill: '#475569' }} isAnimationActive={isInitialChartAnimationActive()} />
                          )}
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <div className="h-full flex flex-col items-center justify-center text-slate-300 min-h-[200px]">
                      <Icon name="bar-chart-2" size={40} className="mb-2 opacity-20" />
                      <p className="text-xs sm:text-sm font-medium">Belum ada data {petugasMode.toUpperCase()} di tanggal ini</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Tampilan Rollout & PO */}
      {viewMode === 'performansi' && (
        <div className="relative">
          {isSyncing && <div className="absolute inset-0 bg-white/80 z-10 flex items-center justify-center"><div className="w-8 h-8 border-4 border-blue-200 border-t-blue-500 rounded-full animate-spin"></div></div>}

          <ExecutiveRolloutTracker
            dynamicStationData={dynamicStationData}
            totals={totals}
            detailPoData={data.detailPoData}
            pelangganData={data.pelangganData}
            odpData={data.odpData}
            onRefresh={onRefreshSilent || onRefresh}
            onOpenStationModal={(stName) => setSelectedPoStation(stName)}
            formattedDate={formattedDate}
          />
        </div>
      )}

      {/* Riwayat */}
      {viewMode === 'dashboard' && (
        <div className="bg-white rounded-xl border border-slate-200/80 flex flex-col min-h-[300px] relative">
          {isSyncing && <div className="absolute inset-0 bg-white/80 z-10 flex items-center justify-center"><div className="w-8 h-8 border-4 border-blue-200 border-t-blue-500 rounded-full animate-spin"></div></div>}

          <div className="px-3 py-3 sm:px-6 sm:py-4 flex flex-col sm:flex-row justify-between items-stretch sm:items-center border-b border-slate-100 gap-2.5 sm:gap-4">
            <div className="w-full sm:w-auto flex flex-wrap items-center gap-3">
              {/* Segmented Tab: Riwayat Aktivasi & Riwayat Registrasi */}
              <div className="w-full sm:w-auto grid grid-cols-2 sm:flex items-center bg-slate-100 p-1 rounded-xl gap-1 sm:gap-0">
                <button
                  type="button"
                  onClick={() => setHistoryTab('aktivasi')}
                  className={`flex items-center justify-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${historyTab === 'aktivasi'
                    ? 'bg-white text-slate-800 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                    }`}
                >
                  <Icon name="check-circle" size={13} className={`shrink-0 ${historyTab === 'aktivasi' ? 'text-emerald-500' : 'text-slate-400'}`} />
                  <span>Riwayat Aktivasi</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold shrink-0 ${historyTab === 'aktivasi' ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-200 text-slate-500'
                    }`}>
                    {historyAktivasi.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryTab('registrasi')}
                  className={`flex items-center justify-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${historyTab === 'registrasi'
                    ? 'bg-white text-slate-800 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700'
                    }`}
                >
                  <Icon name="user-plus" size={13} className={`shrink-0 ${historyTab === 'registrasi' ? 'text-blue-500' : 'text-slate-400'}`} />
                  <span>Riwayat Registrasi</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold shrink-0 ${historyTab === 'registrasi' ? 'bg-blue-50 text-blue-600' : 'bg-slate-200 text-slate-500'
                    }`}>
                    {historyRegistrasi.length}
                  </span>
                </button>
              </div>

              <span className="bg-slate-50 text-slate-500 text-[10px] font-bold px-3 py-1 rounded-full uppercase tracking-tighter hidden sm:inline-block border border-slate-200">
                {formattedDate}
              </span>
            </div>

            <div className="relative w-full sm:w-48">
              {isHistoryDropdownOpen && (
                <div className="fixed inset-0 z-[55]" onClick={() => setIsHistoryDropdownOpen(false)}></div>
              )}

              <div
                onClick={() => setIsHistoryDropdownOpen(!isHistoryDropdownOpen)}
                className={`w-full px-3 py-2 bg-slate-50 border ${isHistoryDropdownOpen ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-slate-200'} rounded-lg text-xs font-semibold text-slate-600 flex justify-between items-center cursor-pointer transition-all hover:bg-slate-100 relative z-[56] select-none`}
              >
                <div className="flex items-center gap-2 truncate">
                  <Icon name="filter" size={14} className="text-slate-400 shrink-0" />
                  <span className="truncate">{historyFilter || 'Semua Stasiun'}</span>
                </div>
                <Icon name={isHistoryDropdownOpen ? "chevron-up" : "chevron-down"} size={14} className="text-slate-400 shrink-0 ml-2" />
              </div>

              {isHistoryDropdownOpen && (
                <div className="absolute right-0 top-full mt-2 w-full bg-white border border-slate-100 shadow-xl rounded-xl py-1.5 z-[60] animate-dropdown max-h-48 overflow-y-auto">
                  <div
                    onClick={() => { setHistoryFilter(''); setIsHistoryDropdownOpen(false); }}
                    className={`px-4 py-2.5 text-xs cursor-pointer transition-colors flex items-center ${historyFilter === '' ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-600 hover:bg-slate-50 font-medium'}`}
                  >
                    Semua Stasiun
                    {historyFilter === '' && <Icon name="check" size={12} className="ml-auto" />}
                  </div>
                  {uniqueHistoryStations.map((st, i) => (
                    <div
                      key={i}
                      onClick={() => { setHistoryFilter(st); setIsHistoryDropdownOpen(false); }}
                      className={`px-4 py-2.5 text-xs cursor-pointer transition-colors flex items-center ${historyFilter === st ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-600 hover:bg-slate-50 font-medium'}`}
                    >
                      {st}
                      {historyFilter === st && <Icon name="check" size={12} className="ml-auto" />}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-auto max-h-[500px] custom-scrollbar rounded-b-xl">
            <div className="divide-y divide-slate-100 pb-2">
              {historyTab === 'aktivasi' ? (
                historyAktivasi.length > 0 ? (
                  historyAktivasi.map((item, i) => (
                    <div key={i} className="p-3.5 hover:bg-slate-50/80 transition-colors flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
                      <div className="flex items-start gap-3 flex-1 min-w-0 w-full">
                        <div className="p-1.5 rounded-full bg-emerald-50 text-emerald-600 shrink-0 mt-0.5">
                          <Icon name="check-circle" size={16} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-0.5">
                            <h4 className="font-bold text-[12px] sm:text-[13px] text-slate-800 truncate">{item.namaPelanggan || 'Tanpa Nama'}</h4>
                            <span className="px-1.5 py-0.5 bg-slate-100 text-slate-500 text-[8px] sm:text-[9px] font-bold rounded border border-slate-200 shrink-0">
                              {toProperCase(item.stasiun)}
                            </span>
                          </div>
                          <p className="text-[9.5px] sm:text-[11px] text-slate-500 mb-1.5 truncate">{item.alamat || '-'}</p>
                          <div className="flex flex-wrap items-center gap-x-2 sm:gap-x-2.5 gap-y-1 text-[8.5px] sm:text-[11px] font-semibold sm:font-medium text-slate-500 sm:text-slate-600">
                            <span className="flex items-center" title="ID Pelanggan"><Icon name="hash" size={9} className="mr-1 text-slate-400" />{item.idPelanggan || '-'}</span>
                            <span className="text-slate-300 hidden sm:inline">&bull;</span>
                            <span className="flex items-center" title="ODP Aktual"><Icon name="box" size={9} className="mr-1 text-slate-400" />{item.odpAktual || '-'}</span>
                            <span className="text-slate-300 hidden sm:inline">&bull;</span>
                            <span className="flex items-center" title="Port"><Icon name="link" size={9} className="mr-1 text-slate-400" />Port {item.portOdp || '-'}</span>
                            <span className="text-slate-300 hidden sm:inline">&bull;</span>
                            <span className="flex items-center" title="Kabel Precon"><Icon name="git-commit" size={9} className="mr-1 text-slate-400" />{item.kabelPrecon || '-'}</span>
                            <span className="text-slate-300 hidden sm:inline">&bull;</span>
                            <span className="flex items-center text-slate-500" title="SN ONT"><Icon name="cpu" size={9} className="mr-1 text-slate-400" />{item.snOnt || '-'}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-row sm:flex-col items-center sm:items-end justify-between w-[calc(100%-36px)] sm:w-auto shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 gap-1.5 ml-9 sm:ml-0">
                        <div className="text-[8.5px] sm:text-[10px] text-slate-400 font-medium flex items-center">
                          <Icon name="clock" size={9} className="mr-1" />
                          {item.time} WIB
                        </div>
                        <div className="flex items-center gap-1 text-[8.5px] sm:text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-100">
                          <Icon name="user" size={9} />
                          {item.petugasAktivasi || '-'}
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="flex flex-col items-center justify-center p-12 text-center text-slate-400 h-full min-h-[200px]">
                    <Icon name="inbox" size={48} className="mb-3 opacity-20" />
                    <p className="text-sm font-medium">Belum ada riwayat aktivasi {historyFilter ? `untuk ${historyFilter}` : 'di tanggal ini'}</p>
                  </div>
                )
              ) : (
                historyRegistrasi.length > 0 ? (
                  historyRegistrasi.map((item, i) => {
                    const odpName = (item.odpAktual || item.odp || '').trim();
                    const hasOdp = odpName && odpName !== '-';
                    const aktVal = String(item.status_aktivasi || item.aktivasi || item.statusAktivasi || '').trim().toLowerCase();
                    const isSudahAktif = aktVal.includes('sudah') || aktVal === 'aktif' || aktVal === 'done';
                    const isKendala = aktVal.includes('kendala') || String(item.status_ikr || item.ikr || '').trim().toLowerCase().includes('kendala');

                    let badgeInfo = {
                      label: 'Menunggu Instalasi',
                      bg: 'bg-amber-50',
                      text: 'text-amber-700',
                      border: 'border-amber-200',
                      icon: 'clock'
                    };

                    if (isSudahAktif) {
                      badgeInfo = {
                        label: 'Sudah Aktivasi',
                        bg: 'bg-emerald-50',
                        text: 'text-emerald-700',
                        border: 'border-emerald-200',
                        icon: 'check-circle'
                      };
                    } else if (isKendala) {
                      badgeInfo = {
                        label: 'Kendala',
                        bg: 'bg-rose-50',
                        text: 'text-rose-700',
                        border: 'border-rose-200',
                        icon: 'alert-triangle'
                      };
                    }

                    return (
                      <div key={i} className="p-3.5 hover:bg-slate-50/80 transition-colors flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
                        <div className="flex items-start gap-3 flex-1 min-w-0 w-full">
                          <div className="p-1.5 rounded-full bg-blue-50 text-blue-600 shrink-0 mt-0.5">
                            <Icon name="user-plus" size={16} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-0.5">
                              <h4 className="font-bold text-[12px] sm:text-[13px] text-slate-800 truncate">{item.namaPelanggan || 'Tanpa Nama'}</h4>
                              <span className="px-1.5 py-0.5 bg-slate-100 text-slate-500 text-[8px] sm:text-[9px] font-bold rounded border border-slate-200 shrink-0">
                                {toProperCase(item.stasiun)}
                              </span>
                            </div>
                            <p className="text-[9.5px] sm:text-[11px] text-slate-500 mb-1.5 truncate">{item.alamat || '-'}</p>
                            <div className="flex flex-wrap items-center gap-x-2 sm:gap-x-2.5 gap-y-1 text-[8.5px] sm:text-[11px] font-semibold sm:font-medium text-slate-500 sm:text-slate-600">
                              <span className="flex items-center" title="ID Pelanggan"><Icon name="hash" size={9} className="mr-1 text-slate-400" />{item.idPelanggan || '-'}</span>
                              {hasOdp && (
                                <>
                                  <span className="text-slate-300 hidden sm:inline">&bull;</span>
                                  <span className="flex items-center" title="ODP"><Icon name="box" size={9} className="mr-1 text-slate-400" />{odpName}</span>
                                </>
                              )}
                              {(item.paket || item.layanan || item.program) && (
                                <>
                                  <span className="text-slate-300 hidden sm:inline">&bull;</span>
                                  <span className="flex items-center text-slate-500" title="Paket"><Icon name="tag" size={9} className="mr-1 text-slate-400" />{item.paket || item.layanan || item.program}</span>
                                </>
                              )}
                              <span className="text-slate-300 hidden sm:inline">&bull;</span>
                              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] sm:text-[9.5px] font-bold border ${badgeInfo.bg} ${badgeInfo.text} ${badgeInfo.border}`}>
                                <Icon name={badgeInfo.icon} size={9} />
                                {badgeInfo.label}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-row sm:flex-col items-center sm:items-end justify-between w-[calc(100%-36px)] sm:w-auto shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 gap-1.5 ml-9 sm:ml-0">
                          <div className="text-[8.5px] sm:text-[10px] text-slate-400 font-medium flex items-center">
                            <Icon name="clock" size={9} className="mr-1" />
                            {item.time} WIB
                          </div>
                          <div className="flex items-center gap-1 text-[8.5px] sm:text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-100">
                            <Icon name="user" size={9} />
                            {item.salesDisplay}
                          </div>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="flex flex-col items-center justify-center p-12 text-center text-slate-400 h-full min-h-[200px]">
                    <Icon name="inbox" size={48} className="mb-3 opacity-20" />
                    <p className="text-sm font-medium">Belum ada riwayat registrasi {historyFilter ? `untuk ${historyFilter}` : 'di tanggal ini'}</p>
                  </div>
                )
              )}
            </div>
          </div>
        </div>
      )}

      {/* --- MODAL SELISIH LAPORAN --- */}
      <MobileBottomSheet isOpen={showDiscrepancyModal} onClose={() => setShowDiscrepancyModal(false)}>
            <div className="flex items-center justify-between p-3.5 sm:p-5 border-b border-slate-100 bg-slate-50/50 shrink-0">
              <div>
                <h2 className="text-sm sm:text-lg font-bold text-slate-800 flex items-center">
                  <Icon name="alert-circle" size={18} className="mr-2 text-rose-500" />
                  Selisih Laporan Petugas
                </h2>
                <p className="text-[10px] sm:text-xs text-slate-500 mt-0.5 sm:mt-1">Pelanggan dengan status IKR/Aktivasi tidak sinkron pada <span className="font-bold">{formattedDate}</span> ({discrepancyList.length} data).</p>
              </div>
              <button onClick={() => setShowDiscrepancyModal(false)} className="p-1.5 sm:p-2 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-xl transition-colors">
                <Icon name="x" size={18} />
              </button>
            </div>

            <div className="p-3 sm:p-0 overflow-y-auto flex-1 min-h-0 custom-scrollbar bg-slate-50/30">
              {discrepancyList.length > 0 ? (
                <>
                  {/* TAMPILAN MOBILE: KARTU KHUSUS MOBILE */}
                  <div className="sm:hidden space-y-2.5">
                    {discrepancyList.map((cust, idx) => {
                      let badgeStyle = "bg-slate-50 text-slate-700 border-slate-200";
                      if (cust.discrepancyType === 'BELUM REPORT AKTIVASI') badgeStyle = "bg-rose-50 text-rose-700 border-rose-200";
                      else if (cust.discrepancyType === 'AKTIVASI KENDALA KEMARIN') badgeStyle = "bg-emerald-50 text-emerald-700 border-emerald-200";

                      return (
                        <div key={idx} className="bg-white p-3 rounded-xl border border-slate-100 shadow-sm space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h4 className="text-xs font-bold text-slate-800 truncate">{cust.namaPelanggan || 'Tanpa Nama'}</h4>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span className="text-[9px] font-mono font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">{cust.idPelanggan || '-'}</span>
                                <span className="text-[8.5px] uppercase font-bold text-slate-400">{toProperCase(cust.stasiun)}</span>
                              </div>
                            </div>
                            <span className={`px-2 py-0.5 rounded text-[8.5px] font-bold uppercase tracking-wider border shrink-0 ${badgeStyle}`}>
                              {cust.discrepancyType}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-50 text-[10px]">
                            <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                              <span className="text-slate-400 font-bold text-[8px] uppercase block">Petugas IKR</span>
                              <span className="font-semibold text-slate-700">{cust.petugasIkr || '-'}</span>
                            </div>
                            <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                              <span className="text-slate-400 font-bold text-[8px] uppercase block">Petugas Aktivasi</span>
                              <span className="font-semibold text-slate-700">{cust.petugasAktivasi || '-'}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* TAMPILAN DESKTOP: TABEL LEBAR */}
                  <table className="hidden sm:table w-full text-sm text-left">
                    <thead className="bg-slate-100 text-slate-500 font-bold sticky top-0 border-b border-slate-200 text-[10px] uppercase tracking-wider">
                      <tr>
                        <th className="px-6 py-3">ID Pelanggan</th>
                        <th className="px-6 py-3">Nama & Stasiun</th>
                        <th className="px-6 py-3">Petugas IKR</th>
                        <th className="px-6 py-3">Petugas Aktivasi</th>
                        <th className="px-6 py-3">Status Selisih</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {discrepancyList.map((cust, idx) => {
                        let badgeStyle = "bg-slate-50 text-slate-700 border-slate-200";
                        if (cust.discrepancyType === 'BELUM REPORT AKTIVASI') badgeStyle = "bg-rose-50 text-rose-700 border-rose-200";
                        else if (cust.discrepancyType === 'AKTIVASI KENDALA KEMARIN') badgeStyle = "bg-emerald-50 text-emerald-700 border-emerald-200";

                        return (
                          <tr key={idx} className="hover:bg-white transition-colors">
                            <td className="px-6 py-3 font-mono text-xs text-slate-600 font-medium">{cust.idPelanggan || '-'}</td>
                            <td className="px-6 py-3">
                              <div className="font-bold text-slate-800">{cust.namaPelanggan || 'Tanpa Nama'}</div>
                              <div className="text-xs text-slate-500">{toProperCase(cust.stasiun)}</div>
                            </td>
                            <td className="px-6 py-3 text-xs font-medium text-slate-600">
                              {cust.petugasIkr ? <span className="flex items-center gap-1.5"><Icon name="check" size={12} className="text-emerald-500" /> {cust.petugasIkr}</span> : <span className="text-slate-400">-</span>}
                            </td>
                            <td className="px-6 py-3 text-xs font-medium text-slate-600">
                              {cust.petugasAktivasi ? <span className="flex items-center gap-1.5"><Icon name="check" size={12} className="text-emerald-500" /> {cust.petugasAktivasi}</span> : <span className="text-slate-400">-</span>}
                            </td>
                            <td className="px-6 py-3">
                              <span className={`px-2.5 py-1 rounded text-[9px] font-bold uppercase tracking-wider border whitespace-nowrap ${badgeStyle}`}>
                                {cust.discrepancyType}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              ) : null}
            </div>

            <div className="p-3 sm:p-4 border-t border-slate-100 flex justify-end items-center bg-white shrink-0">
              <button onClick={() => setShowDiscrepancyModal(false)} className="w-full sm:w-auto px-5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold text-white bg-slate-800 hover:bg-slate-900 rounded-xl shadow-md transition-all active:scale-95">Tutup</button>
            </div>
      </MobileBottomSheet>

      {/* --- MODAL KENDALA HARIAN --- */}
      <MobileBottomSheet isOpen={showKendalaModal} onClose={() => setShowKendalaModal(false)}>
            <div className="flex items-center justify-between p-3.5 sm:p-5 border-b border-slate-100 bg-slate-50/50 shrink-0">
              <div>
                <h2 className="text-sm sm:text-lg font-bold text-slate-800 flex items-center">
                  <Icon name="alert-triangle" size={18} className="mr-2 text-rose-500" />
                  Daftar Kendala Pada Tanggal Ini
                </h2>
                <p className="text-[10px] sm:text-xs text-slate-500 mt-0.5 sm:mt-1">
                  Daftar pelanggan terkendala pada <span className="font-bold">{formattedDate}</span> ({selectedKendalaStation || kendalaSearchTerm.trim() ? `${filteredKendalaList.length} dari ${kendalaList.length}` : kendalaList.length} data).
                </p>
              </div>
              <button onClick={() => setShowKendalaModal(false)} className="p-1.5 sm:p-2 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-xl transition-colors">
                <Icon name="x" size={18} />
              </button>
            </div>

            <ModalSearchAndStationBar
              searchValue={kendalaSearchTerm}
              onSearchChange={setKendalaSearchTerm}
              counts={kendalaStationCounts}
              selectedStation={selectedKendalaStation}
              onSelectStation={setSelectedKendalaStation}
            />

            <div className="p-3 sm:p-0 overflow-y-auto flex-1 min-h-0 custom-scrollbar bg-slate-50/30">
              {filteredKendalaList.length > 0 ? (
                <>
                  {/* TAMPILAN MOBILE: KARTU LIST KENDALA KHUSUS MOBILE */}
                  <div className="sm:hidden space-y-1.5">
                    {filteredKendalaList.map((cust, idx) => (
                      <div key={idx} className="bg-white p-2.5 rounded-xl border border-slate-100 shadow-xs flex gap-2">
                        <div className="w-7 h-7 rounded-lg bg-rose-50 text-rose-500 flex items-center justify-center shrink-0">
                          <Icon name="alert-triangle" size={13} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex justify-between items-start gap-1.5">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <h4 className="text-xs font-bold text-slate-800 truncate leading-tight">{cust.namaPelanggan || 'Tanpa Nama'}</h4>
                                <span className="text-[9px] font-mono font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded shrink-0">{cust.idPelanggan || '-'}</span>
                              </div>
                              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                <span className="text-[8.5px] uppercase font-bold text-slate-400">{toProperCase(cust.stasiun)}</span>
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider shrink-0 bg-rose-50 text-rose-700 border border-rose-200">
                              KENDALA
                            </span>
                          </div>

                          <div className="flex items-center gap-1 text-[9px] text-slate-500 mt-1">
                            <Icon name="user" size={10} className="text-slate-400" />
                            <span>Pelapor: <strong className={cust.extractedReporter && cust.extractedReporter !== '-' ? "text-slate-700 font-bold" : "text-slate-400 font-normal italic"}>{cust.extractedReporter && cust.extractedReporter !== '-' ? cust.extractedReporter : '-'}</strong></span>
                          </div>

                          <div className="mt-1.5 text-[10px] text-rose-700 bg-rose-50/80 p-2 rounded-lg border border-rose-100/80 leading-snug break-words">
                            <span className="font-bold mr-1 text-rose-800 text-[9px] uppercase">Kendala:</span>
                            {cust.extractedIssue && !String(cust.extractedIssue).includes("GMT+")
                              ? cust.extractedIssue
                              : (cust.catatan || cust.keluhan || 'Tidak ada keterangan kendala')}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* TAMPILAN DESKTOP: TABEL */}
                  <table className="hidden sm:table w-full text-sm text-left">
                    <thead className="bg-slate-100 text-slate-500 font-bold sticky top-0 border-b border-slate-200 text-[10px] uppercase tracking-wider">
                      <tr>
                        <th className="px-6 py-3 w-32">ID Pelanggan</th>
                        <th className="px-6 py-3 w-48">Nama & Stasiun</th>
                        <th className="px-6 py-3 w-40">Pelapor</th>
                        <th className="px-6 py-3">Keterangan Kendala</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredKendalaList.map((cust, idx) => (
                        <tr key={idx} className="hover:bg-white transition-colors">
                          <td className="px-6 py-3 font-mono text-xs text-slate-600 font-medium">{cust.idPelanggan || '-'}</td>
                          <td className="px-6 py-3">
                            <div className="font-bold text-slate-800">{cust.namaPelanggan || 'Tanpa Nama'}</div>
                            <div className="text-xs text-slate-500">{toProperCase(cust.stasiun)}</div>
                          </td>
                          <td className="px-6 py-3 text-xs font-medium text-slate-600">
                            <div className="flex items-center gap-1.5">
                              <Icon name="user" size={12} className="text-slate-400" />
                              <span className={cust.extractedReporter && cust.extractedReporter !== '-' ? "text-slate-700 font-semibold" : "text-slate-400 italic"}>
                                {cust.extractedReporter && cust.extractedReporter !== '-' ? cust.extractedReporter : '-'}
                              </span>
                            </div>
                          </td>
                          <td className="px-6 py-3">
                            <div className="text-xs font-medium text-rose-600 bg-rose-50 p-2.5 rounded-lg border border-rose-100 break-words whitespace-normal leading-relaxed">
                              {cust.extractedIssue && !String(cust.extractedIssue).includes("GMT+")
                                ? cust.extractedIssue
                                : (cust.catatan || cust.keluhan || 'Tidak ada keterangan kendala')}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              ) : null}
            </div>

            <div className="p-3 sm:p-4 border-t border-slate-100 flex justify-end items-center bg-white shrink-0">
              <button onClick={() => setShowKendalaModal(false)} className="w-full sm:w-auto px-5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold text-white bg-slate-800 hover:bg-slate-900 rounded-xl shadow-md transition-all active:scale-95">Tutup</button>
            </div>
      </MobileBottomSheet>

      {/* --- MODAL PENDING HARIAN --- */}
      <MobileBottomSheet isOpen={showPendingModal} onClose={() => setShowPendingModal(false)}>
            <div className="flex items-center justify-between p-3.5 sm:p-5 border-b border-slate-100 bg-slate-50/50 shrink-0">
              <div>
                <h2 className="text-sm sm:text-lg font-bold text-slate-800 flex items-center">
                  <Icon name="hourglass" size={18} className="mr-2 text-blue-500" />
                  Daftar Pending Pada Tanggal Ini
                </h2>
                <p className="text-[10px] sm:text-xs text-slate-500 mt-0.5 sm:mt-1">
                  Daftar pelanggan berstatus pending pada <span className="font-bold">{formattedDate}</span> ({selectedPendingStation || pendingSearchTerm.trim() ? `${filteredPendingList.length} dari ${pendingList.length}` : pendingList.length} data).
                </p>
              </div>
              <button onClick={() => setShowPendingModal(false)} className="p-1.5 sm:p-2 text-slate-400 hover:text-blue-500 hover:bg-blue-50 rounded-xl transition-colors">
                <Icon name="x" size={18} />
              </button>
            </div>

            <ModalSearchAndStationBar
              searchValue={pendingSearchTerm}
              onSearchChange={setPendingSearchTerm}
              counts={pendingStationCounts}
              selectedStation={selectedPendingStation}
              onSelectStation={setSelectedPendingStation}
            />

            <div className="p-3 sm:p-0 overflow-y-auto flex-1 min-h-0 custom-scrollbar bg-slate-50/30">
              {filteredPendingList.length > 0 ? (
                <>
                  {/* TAMPILAN MOBILE: KARTU LIST PENDING KHUSUS MOBILE */}
                  <div className="sm:hidden space-y-1.5">
                    {filteredPendingList.map((cust, idx) => (
                      <div key={idx} className="bg-white p-2.5 rounded-xl border border-slate-100 shadow-xs flex gap-2">
                        <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-500 flex items-center justify-center shrink-0">
                          <Icon name="hourglass" size={13} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex justify-between items-start gap-1.5">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <h4 className="text-xs font-bold text-slate-800 truncate leading-tight">{cust.namaPelanggan || 'Tanpa Nama'}</h4>
                                <span className="text-[9px] font-mono font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded shrink-0">{cust.idPelanggan || '-'}</span>
                              </div>
                              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                <span className="text-[8.5px] uppercase font-bold text-slate-400">{toProperCase(cust.stasiun)}</span>
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider shrink-0 bg-blue-50 text-blue-700 border border-blue-200">
                              PENDING
                            </span>
                          </div>

                          <div className="flex items-center gap-1 text-[9px] text-slate-500 mt-1">
                            <Icon name="user" size={10} className="text-slate-400" />
                            <span>Pelapor: <strong className={cust.extractedPendingReporter && cust.extractedPendingReporter !== '-' ? "text-slate-700 font-bold" : "text-slate-400 font-normal italic"}>{cust.extractedPendingReporter && cust.extractedPendingReporter !== '-' ? cust.extractedPendingReporter : '-'}</strong></span>
                          </div>

                          <div className="mt-1.5 text-[10px] text-blue-700 bg-blue-50/80 p-2 rounded-lg border border-blue-100/80 leading-snug break-words">
                            <span className="font-bold mr-1 text-blue-800 text-[9px] uppercase">Pending:</span>
                            {cust.extractedPendingNote || 'Menunggu jadwal pasang'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* TAMPILAN DESKTOP: TABEL */}
                  <table className="hidden sm:table w-full text-sm text-left">
                    <thead className="bg-slate-100 text-slate-500 font-bold sticky top-0 border-b border-slate-200 text-[10px] uppercase tracking-wider">
                      <tr>
                        <th className="px-6 py-3 w-32">ID Pelanggan</th>
                        <th className="px-6 py-3 w-48">Nama & Stasiun</th>
                        <th className="px-6 py-3 w-40">Pelapor</th>
                        <th className="px-6 py-3">Keterangan Pending</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredPendingList.map((cust, idx) => (
                        <tr key={idx} className="hover:bg-white transition-colors">
                          <td className="px-6 py-3 font-mono text-xs text-slate-600 font-medium">{cust.idPelanggan || '-'}</td>
                          <td className="px-6 py-3">
                            <div className="font-bold text-slate-800">{cust.namaPelanggan || 'Tanpa Nama'}</div>
                            <div className="text-xs text-slate-500">{toProperCase(cust.stasiun)}</div>
                          </td>
                          <td className="px-6 py-3 text-xs font-medium text-slate-600">
                            <div className="flex items-center gap-1.5">
                              <Icon name="user" size={12} className="text-slate-400" />
                              <span className={cust.extractedPendingReporter && cust.extractedPendingReporter !== '-' ? "text-slate-700 font-semibold" : "text-slate-400 italic"}>
                                {cust.extractedPendingReporter && cust.extractedPendingReporter !== '-' ? cust.extractedPendingReporter : '-'}
                              </span>
                            </div>
                          </td>
                          <td className="px-6 py-3">
                            <div className="text-xs font-medium text-blue-700 bg-blue-50 p-2.5 rounded-lg border border-blue-100 break-words whitespace-normal leading-relaxed">
                              {cust.extractedPendingNote || 'Menunggu jadwal pasang'}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              ) : null}
            </div>

            <div className="p-3 sm:p-4 border-t border-slate-100 flex justify-end items-center bg-white shrink-0">
              <button onClick={() => setShowPendingModal(false)} className="w-full sm:w-auto px-5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold text-white bg-slate-800 hover:bg-slate-900 rounded-xl shadow-md transition-all active:scale-95">Tutup</button>
            </div>
      </MobileBottomSheet>

      {/* --- MODAL VISIT / GANGGUAN --- */}
      <MobileBottomSheet isOpen={showVisitModal} onClose={() => setShowVisitModal(false)}>
            <div className="flex items-center justify-between p-3.5 sm:p-5 border-b border-slate-100 bg-slate-50/50 shrink-0">
              <div>
                <h2 className="text-sm sm:text-lg font-bold text-slate-800 flex items-center">
                  <Icon name="headset" size={18} className="mr-2 text-purple-500" />
                  Daftar Tiket Visit / Gangguan
                </h2>
                <p className="text-[10px] sm:text-xs text-slate-500 mt-0.5 sm:mt-1">
                  Daftar tiket visit gangguan pada <span className="font-bold">{formattedDate}</span> ({selectedVisitStation || visitSearchTerm.trim() ? `${filteredVisitList.length} dari ${visitList.length}` : visitList.length} tiket).
                </p>
              </div>
              <button onClick={() => setShowVisitModal(false)} className="p-1.5 sm:p-2 text-slate-400 hover:text-purple-500 hover:bg-purple-50 rounded-xl transition-colors">
                <Icon name="x" size={18} />
              </button>
            </div>

            <ModalSearchAndStationBar
              searchValue={visitSearchTerm}
              onSearchChange={setVisitSearchTerm}
              counts={visitStationCounts}
              selectedStation={selectedVisitStation}
              onSelectStation={setSelectedVisitStation}
            />

            <div className="p-3 sm:p-0 overflow-y-auto flex-1 min-h-0 custom-scrollbar bg-slate-50/30">
              {filteredVisitList.length > 0 ? (
                <>
                  {/* TAMPILAN MOBILE: KARTU LIST VISIT KHUSUS MOBILE */}
                  <div className="sm:hidden space-y-1.5">
                    {filteredVisitList.map((ticket, idx) => {
                      const isDone = ['DONE', 'SELESAI', 'CLOSED', 'CLOSE'].includes(String(ticket.status || '').toUpperCase());
                      const ttrString = isDone ? calculateTTR(ticket.timestamp, ticket.waktuClose) : null;
                      return (
                        <div key={idx} className="bg-white p-2.5 rounded-xl border border-slate-100 shadow-xs flex gap-2">
                          <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${isDone ? 'bg-emerald-50 text-emerald-500' : 'bg-purple-50 text-purple-500'}`}>
                            <Icon name="headset" size={13} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex justify-between items-start gap-1.5">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <h4 className="text-xs font-bold text-slate-800 truncate leading-tight">{ticket.namaPelanggan || 'Tanpa Nama'}</h4>
                                  <span className="text-[9px] font-mono font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded shrink-0">{ticket.idPelanggan || '-'}</span>
                                </div>
                                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                  <span className="text-[8.5px] uppercase font-bold text-slate-400">{toProperCase(ticket.stasiun)}</span>
                                  {(() => {
                                    const woNum = ticket.noWo || ticket.no_wo || '';
                                    const isWo = Boolean(woNum) || String(ticket.tipeVisit || ticket.tipe_visit || '').toUpperCase().includes('WO');
                                    return isWo ? (
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[8px] font-bold font-mono bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                                        {woNum ? `WO: ${woNum}` : 'WO'}
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[8px] font-bold font-mono uppercase bg-purple-50 text-purple-700 border border-purple-200 shrink-0">
                                        PROAKTIF
                                      </span>
                                    );
                                  })()}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {isDone && ttrString && (
                                  <span className="px-1.5 py-0.5 rounded text-[8px] font-bold bg-emerald-100/90 text-emerald-800 border border-emerald-300/80 flex items-center gap-0.5">
                                    <Icon name="clock" size={8} className="text-emerald-600" /> {ttrString}
                                  </span>
                                )}
                                <span className={`px-2 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider shrink-0 ${isDone ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}`}>
                                  {isDone ? 'DONE' : 'OPEN'}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center justify-between text-[9px] text-slate-500 mt-1">
                              <div className="flex items-center gap-1 truncate">
                                <Icon name="user" size={10} className="text-purple-400 shrink-0" />
                                <span className="truncate">Teknisi: <strong className="text-slate-700">{ticket.petugas || '-'}</strong></span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <Icon name="clock" size={10} className="text-slate-400" />
                                <span>{ticket.timestamp ? String(ticket.timestamp).split(/[T ]/)[1]?.substring(0, 5) + ' WIB' : '-'}</span>
                              </div>
                            </div>

                            <div className="mt-1.5 space-y-1">
                              <div className="text-[10px] text-slate-600 bg-slate-50 p-2 rounded-lg border border-slate-100 leading-snug break-words">
                                <span className="font-bold text-rose-600 mr-1">[{ticket.keluhan || 'Gangguan'}]</span>
                                {ticket.catatan || '-'}
                              </div>

                              {ticket.tindakan && (
                                <div className="text-[10px] text-emerald-700 bg-emerald-50/70 p-2 rounded-lg border border-emerald-100 leading-snug break-words">
                                  <span className="font-bold mr-1 text-[9px] uppercase text-emerald-800">Tindakan:</span>
                                  {ticket.tindakan}
                                  {ticket.material && ticket.material !== '-' && <span className="block mt-0.5 text-[9px] text-slate-500">Material: {ticket.material}</span>}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* TAMPILAN DESKTOP: TABEL */}
                  <table className="hidden sm:table w-full text-sm text-left">
                    <thead className="bg-slate-100 text-slate-500 font-bold sticky top-0 border-b border-slate-200 text-[10px] uppercase tracking-wider">
                      <tr>
                        <th className="px-6 py-3 w-32">Waktu</th>
                        <th className="px-6 py-3 w-48">Pelanggan & Stasiun</th>
                        <th className="px-6 py-3">Keluhan & Catatan</th>
                        <th className="px-6 py-3">Tindakan Perbaikan</th>
                        <th className="px-6 py-3 w-28 text-center">Status</th>
                        <th className="px-6 py-3 w-40">Petugas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredVisitList.map((ticket, idx) => {
                        const isTicketDone = ['DONE', 'SELESAI', 'CLOSED', 'CLOSE'].includes(String(ticket.status || '').toUpperCase());
                        const ttrDesk = isTicketDone ? calculateTTR(ticket.timestamp, ticket.waktuClose) : null;
                        return (
                          <tr key={idx} className="hover:bg-white transition-colors">
                            <td className="px-6 py-3 font-mono text-xs text-slate-600 font-medium align-top">
                              {ticket.timestamp ? (() => {
                                const parts = String(ticket.timestamp).split(/[T ]/);
                                return parts[1] ? parts[1].substring(0, 5) + ' WIB' : '-';
                              })() : '-'}
                            </td>
                            <td className="px-6 py-3 align-top">
                              <div className="font-bold text-slate-800">{ticket.namaPelanggan || 'Tanpa Nama'}</div>
                              <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                                {ticket.idPelanggan || '-'} | {toProperCase(ticket.stasiun)}
                              </div>
                              <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                                {(() => {
                                  const woNum = ticket.noWo || ticket.no_wo || '';
                                  const isWo = Boolean(woNum) || String(ticket.tipeVisit || ticket.tipe_visit || '').toUpperCase().includes('WO');
                                  return isWo ? (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold font-mono bg-blue-50 text-blue-700 border border-blue-200 shrink-0 shadow-2xs">
                                      {woNum ? `WO: ${woNum}` : 'WO'}
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold font-mono uppercase bg-purple-50 text-purple-700 border border-purple-200 shrink-0 shadow-2xs">
                                      PROAKTIF
                                    </span>
                                  );
                                })()}
                              </div>
                            </td>
                            <td className="px-6 py-3 align-top">
                              <div className="flex flex-col gap-1.5">
                                <div className="inline-flex items-center gap-1 px-2 py-0.5 bg-rose-50 text-rose-700 font-bold text-[9px] uppercase tracking-wider rounded border border-rose-200 w-max">
                                  <Icon name="alert-triangle" size={10} /> {ticket.keluhan}
                                </div>
                                <p className="text-[11px] font-medium text-slate-600 leading-snug break-words max-w-[200px] whitespace-normal">
                                  {ticket.catatan || '-'}
                                </p>
                              </div>
                            </td>
                            <td className="px-6 py-3 align-top">
                              {isTicketDone ? (
                                ticket.tindakan ? (
                                  <div className="text-[10px] bg-emerald-50/60 p-2 rounded-md border border-emerald-100 text-slate-700 min-w-[150px] max-w-[220px] whitespace-normal break-words">
                                    <div className="flex items-start gap-1.5">
                                      <Icon name="check-circle" size={12} className="text-emerald-600 shrink-0 mt-0.5" />
                                      <div className="flex-1">
                                        <span className="font-semibold text-emerald-800">{ticket.tindakan}</span>
                                        {ticket.material && (
                                          <div className="mt-1 text-slate-500 font-medium flex items-start gap-1 border-t border-emerald-100 pt-1">
                                            <Icon name="box" size={10} className="shrink-0 mt-0.5" />
                                            <span>{ticket.material}</span>
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-[10px] text-slate-400 italic">Diselesaikan tanpa catatan</span>
                                )
                              ) : (
                                <div className="flex items-center gap-1 text-[10px] font-medium text-amber-500 bg-amber-50 px-2 py-1 rounded-md border border-amber-100 w-max">
                                  <Icon name="clock" size={10} className="animate-pulse" /> Menunggu Perbaikan
                                </div>
                              )}
                            </td>
                            <td className="px-6 py-3 text-center align-top pt-4">
                              {!isTicketDone ? (
                                <span className="text-[10px] font-bold text-amber-600 bg-amber-50 border border-amber-200 px-2 py-1 rounded shadow-sm">OPEN</span>
                              ) : (
                                <div className="flex flex-col items-center gap-1">
                                  <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 border border-emerald-200 px-2 py-1 rounded shadow-sm">DONE</span>
                                  {ttrDesk && (
                                    <span className="text-[8px] font-bold text-emerald-800 bg-emerald-100/90 border border-emerald-300/80 px-1 py-0.5 rounded flex items-center gap-0.5 whitespace-nowrap">
                                      <Icon name="clock" size={8} className="text-emerald-600" /> TTR: {ttrDesk}
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="px-6 py-3 text-xs font-medium text-slate-600 align-top pt-4">
                              {ticket.petugas ? (
                                <div className="flex items-center gap-1.5">
                                  <div className="w-6 h-6 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center font-bold text-[10px] shrink-0 shadow-sm">
                                    {ticket.petugas.charAt(0).toUpperCase()}
                                  </div>
                                  <div className="flex flex-col">
                                    <span className="font-bold text-[11px] text-slate-700">{ticket.petugas}</span>
                                    <span className="text-[8px] text-slate-400 uppercase tracking-wider font-bold mt-0.5">Teknisi</span>
                                  </div>
                                </div>
                              ) : (
                                <span className="text-slate-400 italic text-[10px] flex items-center gap-1">
                                  <Icon name="user-minus" size={12} /> Belum Ada
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              ) : null}
            </div>

            <div className="p-3 sm:p-4 border-t border-slate-100 flex justify-end items-center bg-white shrink-0">
              <button onClick={() => setShowVisitModal(false)} className="w-full sm:w-auto px-5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold text-white bg-slate-800 hover:bg-slate-900 rounded-xl shadow-md transition-all active:scale-95">Tutup</button>
            </div>
      </MobileBottomSheet>

      {/* --- MODAL DAFTAR REGISTRASI STASIUN --- */}
      <MobileBottomSheet isOpen={Boolean(selectedRegStation)} onClose={() => setSelectedRegStation(null)}>
            <div className="flex items-center justify-between p-3.5 sm:p-5 border-b border-slate-100 bg-slate-50/50 shrink-0">
              <div>
                <h2 className="text-sm sm:text-lg font-bold text-slate-800 flex items-center">
                  <Icon name="user-plus" size={18} className="mr-2 text-blue-500" />
                  Pendaftar Baru - {toProperCase(selectedRegStation)}
                </h2>
                <p className="text-[10px] sm:text-xs text-slate-500 mt-0.5 sm:mt-1">Daftar pelanggan (sales) pada <span className="font-bold">{formattedDate}</span> ({registrasiList.length} data).</p>
              </div>
              <button onClick={() => setSelectedRegStation(null)} className="p-1.5 sm:p-2 text-slate-400 hover:text-blue-500 hover:bg-blue-50 rounded-xl transition-colors">
                <Icon name="x" size={18} />
              </button>
            </div>

            <div className="p-3 sm:p-0 overflow-y-auto flex-1 min-h-0 custom-scrollbar bg-slate-50/30">
              {registrasiList.length > 0 ? (
                <>
                  {/* TAMPILAN MOBILE: KARTU LIST REGISTRASI KHUSUS MOBILE */}
                  <div className="sm:hidden space-y-2.5">
                    {registrasiList.map((cust, idx) => {
                      let sales = cust.namaSales;
                      const isMandiri = sales === '-' || sales === 'Daftar Mandiri';
                      const isMissing = !sales;
                      if (isMandiri) sales = 'Daftar Mandiri';
                      else if (isMissing) sales = '-';

                      return (
                        <div key={idx} className="bg-white p-3 rounded-xl border border-slate-100 shadow-sm flex items-center justify-between gap-2.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                              <Icon name="user-plus" size={14} />
                            </div>
                            <div className="min-w-0">
                              <h4 className="text-xs font-bold text-slate-800 truncate">{cust.namaPelanggan || 'Tanpa Nama'}</h4>
                              <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                <span className="text-[9px] font-mono font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">{cust.idPelanggan || '-'}</span>
                                <span className="text-[8.5px] uppercase font-bold text-slate-400 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-100">{toProperCase(cust.stasiun)}</span>
                                <span className={`text-[9px] px-1.5 py-0.5 rounded border inline-flex items-center gap-1 ${isMandiri || isMissing
                                  ? 'bg-slate-50 text-slate-500 border-slate-200 italic font-normal'
                                  : 'bg-blue-50 text-blue-700 border-blue-200 font-semibold'
                                  }`}>
                                  <Icon name="user" size={9} className={(isMandiri || isMissing) ? "text-slate-400" : "text-blue-500"} />
                                  {sales}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="text-[9px] font-bold text-blue-700 bg-blue-50 px-2 py-1 rounded-md border border-blue-100 flex items-center gap-1">
                              <Icon name="clock" size={10} className="text-blue-400" />
                              {(() => {
                                const t = String(cust.tanggalRegistrasi || '');
                                const parts = t.split(/[T ]/);
                                const dateStr = parts[0] ? standardizeDate(parts[0]) : '-';
                                const timeStr = parts[1] ? parts[1].substring(0, 5) + ' WIB' : '';
                                return timeStr || dateStr;
                              })()}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* TAMPILAN DESKTOP: TABEL */}
                  <table className="hidden sm:table w-full text-sm text-left">
                    <thead className="bg-slate-100 text-slate-500 font-bold sticky top-0 border-b border-slate-200 text-[10px] uppercase tracking-wider">
                      <tr>
                        <th className="px-6 py-3 w-16 text-center">No</th>
                        <th className="px-6 py-3">ID Pelanggan</th>
                        <th className="px-6 py-3">Nama Pelanggan</th>
                        <th className="px-6 py-3">Nama Sales</th>
                        <th className="px-6 py-3">Stasiun</th>
                        <th className="px-6 py-3">Waktu Registrasi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {registrasiList.map((cust, idx) => {
                        let sales = cust.namaSales;
                        const isMandiri = sales === '-' || sales === 'Daftar Mandiri';
                        const isMissing = !sales;
                        if (isMandiri) sales = 'Daftar Mandiri';
                        else if (isMissing) sales = '-';

                        return (
                          <tr key={idx} className="hover:bg-white transition-colors">
                            <td className="px-6 py-3 text-center text-slate-400 font-medium">{idx + 1}</td>
                            <td className="px-6 py-3 font-mono text-xs text-slate-600 font-medium">{cust.idPelanggan || '-'}</td>
                            <td className="px-6 py-3 font-bold text-slate-800">{cust.namaPelanggan || 'Tanpa Nama'}</td>
                            <td className="px-6 py-3">
                              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border ${isMandiri || isMissing
                                ? 'bg-slate-100 text-slate-500 border-slate-200 italic font-normal'
                                : 'bg-blue-50 text-blue-700 border-blue-200'
                                }`}>
                                <Icon name="user" size={12} className={(isMandiri || isMissing) ? "text-slate-400" : "text-blue-500"} />
                                {sales}
                              </span>
                            </td>
                            <td className="px-6 py-3">
                              <span className="px-2.5 py-1 bg-slate-100 text-slate-600 text-[10px] font-bold uppercase tracking-wider rounded border border-slate-200">
                                {cust.stasiun}
                              </span>
                            </td>
                            <td className="px-6 py-3 text-xs font-medium text-slate-600">
                              <div className="flex items-center gap-1.5 bg-blue-50/50 p-1.5 rounded-lg border border-blue-100 w-max text-blue-700">
                                <Icon name="clock" size={12} className="text-blue-400" />
                                {(() => {
                                  const t = String(cust.tanggalRegistrasi || '');
                                  const parts = t.split(/[T ]/);
                                  const dateStr = parts[0] ? standardizeDate(parts[0]) : '-';
                                  const timeStr = parts[1] ? parts[1].substring(0, 5) + ' WIB' : '';
                                  return timeStr || dateStr;
                                })()}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              ) : (
                <div className="p-10 text-center text-slate-400">Tidak ada data untuk stasiun ini.</div>
              )}
            </div>

            <div className="p-3 sm:p-4 border-t border-slate-100 flex justify-end items-center bg-white shrink-0">
              <button onClick={() => setSelectedRegStation(null)} className="w-full sm:w-auto px-5 py-2 sm:py-2.5 text-xs sm:text-sm font-bold text-white bg-slate-800 hover:bg-slate-900 rounded-xl shadow-md transition-all active:scale-95">Tutup</button>
            </div>
      </MobileBottomSheet>

      {/* --- MODAL DAFTAR DISMANTLED --- */}
      <MobileBottomSheet isOpen={showDismantledModal} onClose={() => setShowDismantledModal(false)} desktopMaxHeightClass="sm:max-h-[95vh]">
            <div className="flex items-center justify-between p-3.5 sm:p-5 border-b border-slate-100 bg-slate-50/50 shrink-0">
              <div>
                <h2 className="text-sm sm:text-lg font-bold text-slate-800 flex items-center">
                  <Icon name="x-circle" size={18} className="mr-2 text-rose-500" />
                  Rincian Pelanggan Dismantled
                </h2>
                <p className="text-[10px] sm:text-xs text-slate-500 mt-0.5 sm:mt-1">
                  Daftar pelanggan di-dismantle pada {formattedDate} ({dismantledDailyList.length} pelanggan).
                </p>
              </div>
              <button onClick={() => setShowDismantledModal(false)} className="p-1.5 sm:p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl transition-colors">
                <Icon name="x" size={18} />
              </button>
            </div>



            {/* Filter Search & Stasiun Summary */}
            <div className="p-2.5 sm:p-4 bg-white border-b border-slate-100 flex flex-col sm:flex-row gap-2 sm:gap-3 items-stretch sm:items-center justify-between shrink-0">
              <div className="relative flex-1">
                <Icon name="search" size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Cari ID, Nama Pelanggan, atau Stasiun..."
                  value={dismantledSearchTerm}
                  onChange={(e) => setDismantledSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 outline-none focus:border-blue-500 focus:bg-white transition-all"
                />
              </div>

              {/* Station Chips */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 custom-scrollbar text-[10px]">
                {dismantledPerStasiun.slice(0, 5).map(([st, cnt], i) => (
                  <span key={i} className="px-2 py-1 bg-slate-100 text-slate-700 font-bold rounded-lg whitespace-nowrap border border-slate-200">
                    {toProperCase(st)}: <span className="text-slate-900">{cnt}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="p-3 sm:p-0 overflow-y-auto flex-1 min-h-0 custom-scrollbar bg-slate-50/30">
              {filteredDismantledList.length > 0 ? (
                <>
                  {/* TAMPILAN MOBILE: KARTU KHUSUS MOBILE */}
                  <div className="sm:hidden space-y-1.5">
                    {filteredDismantledList.map((cust, idx) => {
                      const disDate = getCustomerDismantleDate(cust);
                      const disPetugas = getDismantlePetugas(cust);
                      return (
                        <div key={idx} className="bg-white p-2.5 rounded-xl border border-slate-100 shadow-xs flex gap-2">
                          <div className="w-7 h-7 rounded-lg bg-rose-50 text-rose-500 flex items-center justify-center shrink-0">
                            <Icon name="x-circle" size={13} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-1.5">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <h4 className="text-xs font-bold text-slate-800 truncate leading-tight">{cust.namaPelanggan || 'Tanpa Nama'}</h4>
                                  <span className="text-[9px] font-mono font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded shrink-0">{cust.idPelanggan || '-'}</span>
                                </div>
                                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                  <span className="text-[8.5px] uppercase font-bold text-slate-400">{toProperCase(cust.stasiun)}</span>
                                </div>
                              </div>
                              <span className="px-2 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider border border-slate-300 bg-slate-100 text-slate-700 shrink-0">
                                DISMANTLED
                              </span>
                            </div>

                            <div className="flex items-center justify-between text-[9px] text-slate-500 mt-1 gap-2">
                              <div className="flex items-center gap-1 truncate">
                                <Icon name="server" size={10} className="text-slate-400 shrink-0" />
                                <span className="truncate">{cust.odpAktual || '-'}{cust.portOdp ? ` / P.${cust.portOdp}` : ''}</span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <Icon name="calendar" size={10} className="text-slate-400" />
                                <span>{disDate || '-'}</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 text-[9.5px] text-slate-600 mt-1">
                              <Icon name="user" size={10} className="text-purple-500 shrink-0" />
                              <span className="text-slate-400">Petugas:</span>
                              <span className="font-semibold text-slate-700 truncate">{disPetugas || '-'}</span>
                            </div>

                            {cust.catatan && (
                              <div className="mt-1.5 text-[10px] text-slate-600 bg-slate-50 p-2 rounded-lg border border-slate-100 leading-snug break-words">
                                <span className="font-bold mr-1 text-slate-700 text-[9px] uppercase">Dismantle:</span>
                                {cust.catatan}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* TAMPILAN DESKTOP: TABEL */}
                  <table className="hidden sm:table w-full text-sm text-left">
                    <thead className="bg-slate-100 text-slate-500 font-bold sticky top-0 border-b border-slate-200 text-[10px] uppercase tracking-wider">
                      <tr>
                        <th className="px-4 py-2 w-12 text-center">No</th>
                        <th className="px-4 py-2 w-28">ID Pelanggan</th>
                        <th className="px-4 py-2">Nama & Stasiun</th>
                        <th className="px-4 py-2">ODP & Port</th>
                        <th className="px-4 py-2">Tanggal Dismantle</th>
                        <th className="px-4 py-2">Petugas Dismantle</th>
                        <th className="px-4 py-2">Alamat / Catatan</th>
                        <th className="px-4 py-2 w-24 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredDismantledList.map((cust, idx) => {
                        const disDate = getCustomerDismantleDate(cust);
                        const disPetugas = getDismantlePetugas(cust);
                        return (
                          <tr key={idx} className="hover:bg-slate-50 transition-colors">
                            <td className="px-4 py-2 text-center text-slate-400 font-medium">{idx + 1}</td>
                            <td className="px-4 py-2 font-mono text-[11px] text-slate-600 font-medium">{cust.idPelanggan || '-'}</td>
                            <td className="px-4 py-2">
                              <div className="font-bold text-slate-800 text-[13px]">{cust.namaPelanggan || 'Tanpa Nama'}</div>
                              <div className="text-[11px] text-slate-500">{toProperCase(cust.stasiun)}</div>
                            </td>
                            <td className="px-4 py-2 text-[11px] text-slate-600 font-medium">
                              {cust.odpAktual || '-'}{cust.portOdp ? ` (Port ${cust.portOdp})` : ''}
                            </td>
                            <td className="px-4 py-2 text-[11px] text-slate-700 font-semibold">
                              {disDate || '-'}
                            </td>
                            <td className="px-4 py-2 text-[11px] text-slate-700 font-semibold">
                              {disPetugas ? (
                                <div className="flex items-center gap-1.5">
                                  <Icon name="user" size={12} className="text-slate-400 shrink-0" />
                                  <span>{disPetugas}</span>
                                </div>
                              ) : (
                                <span className="text-slate-400 font-normal">-</span>
                              )}
                            </td>
                            <td className="px-4 py-2 text-[11px] text-slate-500 max-w-xs truncate">
                              {cust.catatan || cust.alamat || '-'}
                            </td>
                            <td className="px-4 py-2 text-center">
                              <span className="px-2 py-0.5 bg-slate-100 text-slate-700 text-[9px] font-bold uppercase tracking-wider rounded border border-slate-300">
                                DISMANTLED
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              ) : (
                <div className="p-10 text-center text-slate-400">
                  <Icon name="x-circle" size={36} className="mx-auto mb-2 text-slate-300 opacity-50" />
                  <p className="text-xs font-bold text-slate-600">Tidak ada data pelanggan yang cocok</p>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Belum ada progres dismantled pada {formattedDate}.
                  </p>
                </div>
              )}
            </div>

            <div className="p-3 sm:p-4 border-t border-slate-100 flex justify-end items-center bg-white shrink-0">
              <button onClick={() => setShowDismantledModal(false)} className="w-full sm:w-auto px-5 py-2 text-xs font-bold text-white bg-slate-800 hover:bg-slate-900 rounded-lg shadow-md transition-all active:scale-95">Tutup</button>
            </div>
      </MobileBottomSheet>

      {/* --- MODAL DETAIL PO RELEASE PER STASIUN (SUPABASE INTEGRATED) --- */}
      <PoReleaseModal
        isOpen={Boolean(selectedPoStation)}
        onClose={() => setSelectedPoStation(null)}
        stasiun={selectedPoStation}
        detailPoList={detailPoList}
        pelangganData={data.pelangganData}
        odpData={data.odpData}
        onRefresh={onRefreshSilent || onRefresh}
      />

      {/* --- MODAL BAST PARTNER & KOMPARASI LAPORAN --- */}
      <BastPartnerModal
        isOpen={showBastModal}
        onClose={() => setShowBastModal(false)}
        bastData={modalBastData}
        pelangganData={data.pelangganData}
        selectedDate={selectedDate}
        formattedDate={formattedDate}
        isLoading={parentBastLoading || isBastLoading}
        isLive={isSelectedToday && partnerBastData.length > 0}
        lastSync={bastLastSync || parentBastLastSync}
        onRefresh={(silent = false) => {
          loadPartnerBast(true, silent);
          if (onRefreshSilent) {
            onRefreshSilent();
          } else if (!silent && onRefresh) {
            onRefresh();
          }
        }}
        initialFilterStatus={bastInitialFilter}
      />

    </div>
  );
}

export default React.memo(DashboardView);
