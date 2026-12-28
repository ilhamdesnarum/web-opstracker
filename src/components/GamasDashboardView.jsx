import React, { useState, useEffect, useMemo, useRef, useDeferredValue } from 'react';
import ReactDOM from 'react-dom';
import {
  fetchAllOspTickets,
  mapTicketStatus,
  calculateDuration,
  formatDateTimeWib,
  fetchIkrPartnersForOsp,
  fetchIkrTechniciansForOsp,
  reassignOspTicket,
  cancelOspTicket
} from '../services/ospTicketService';
import { logActivity } from '../services/activityLogService';
import { getCachedData } from '../utils/cacheManager';

import Icon from './Icon';
import MobileBottomSheet from './MobileBottomSheet';

// Topologi Rantai Stasiun (Module-level constant agar tidak di-recreate tiap render)
const STATION_CHAIN = [
  { name: "Wadu", abbr: "WDU" },
  { name: "Randublatung", abbr: "RBG" },
  { name: "Sulur", abbr: "SL" },
  { name: "Kradenan", abbr: "KNN" },
  { name: "Brumbung", abbr: "BBG" },
  { name: "Alastua", abbr: "ATA" },
  { name: "Semarang Tawang", abbr: "SMT" },
  { name: "Kaliwungu", abbr: "KLN" },
  { name: "Kalibodri", abbr: "KBD" },
  { name: "Weleri", abbr: "WLR" },
  { name: "Krengseng", abbr: "KNS" },
];

const STATION_LOOKUP = new Map();
STATION_CHAIN.forEach(sc => {
  const lower = sc.name.toLowerCase();
  STATION_LOOKUP.set(lower, sc);
  STATION_LOOKUP.set(sc.abbr.toLowerCase(), sc);
});

function matchStationChain(stName, stationCode, ticketNumber) {
  if (stationCode) {
    const sc = STATION_LOOKUP.get(String(stationCode).toLowerCase());
    if (sc) return sc;
  }
  if (stName) {
    const lower = String(stName).toLowerCase();
    const sc = STATION_LOOKUP.get(lower);
    if (sc) return sc;
    for (let i = 0; i < STATION_CHAIN.length; i++) {
      const s = STATION_CHAIN[i];
      if (lower.includes(s.name.toLowerCase()) || s.name.toLowerCase().includes(lower)) {
        return s;
      }
    }
  }
  if (ticketNumber) {
    for (let i = 0; i < STATION_CHAIN.length; i++) {
      const s = STATION_CHAIN[i];
      if (ticketNumber.includes(`-${s.abbr}-`)) {
        return s;
      }
    }
  }
  return null;
}

export default function GamasDashboardView({ onGamasUpdate }) {
  // State data dihidrasi dari persistent cache agar render pertama kali langsung instan (0ms blank/spinner)
  const [tickets, setTickets] = useState(() => {
    const cached = typeof window !== 'undefined' ? getCachedData('otas_osp_tickets_cache_v2') : null;
    return Array.isArray(cached?.data) ? cached.data : (Array.isArray(cached) ? cached : []);
  });
  const [isLoading, setIsLoading] = useState(() => {
    const cached = typeof window !== 'undefined' ? getCachedData('otas_osp_tickets_cache_v2') : null;
    const hasData = (Array.isArray(cached?.data) && cached.data.length > 0) || (Array.isArray(cached) && cached.length > 0);
    return !hasData;
  });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);
  const [autoSync, setAutoSync] = useState(true);

  // Filters state
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [statusFilter, setStatusFilter] = useState('Open'); // 'Open' (default) | 'Semua' | status name
  const [stationFilter, setStationFilter] = useState('');
  const [oltBrandFilter, setOltBrandFilter] = useState('');
  const [slaFilter, setSlaFilter] = useState(''); // 'compliant' | 'breached' | ''
  const [selectedStationNode, setSelectedStationNode] = useState(null);

  // Modal Detail State
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [modalActiveTab, setModalActiveTab] = useState('summary'); // 'summary' | 'visit' | 'photos' | 'timeline'
  const [copiedTicketId, setCopiedTicketId] = useState(null);

  // Modal Penugasan / Alihkan IKR State
  const [reassignTarget, setReassignTarget] = useState(null);
  const [ikrPartners, setIkrPartners] = useState([]);
  const [selectedPartnerId, setSelectedPartnerId] = useState('');
  const [loadingPartners, setLoadingPartners] = useState(false);
  const [ikrTechs, setIkrTechs] = useState([]);
  const [selectedIkrId, setSelectedIkrId] = useState('');
  const [ikrSearch, setIkrSearch] = useState('');
  const [loadingTechs, setLoadingTechs] = useState(false);
  const [reassignSubmitting, setReassignSubmitting] = useState(false);
  const [reassignError, setReassignError] = useState('');

  // Modal Konfirmasi Pembatalan Tiket State
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelSubmitting, setCancelSubmitting] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [actionToast, setActionToast] = useState(null);

  const loadTechsForPartner = async (partnerId, preferredIkrId = '') => {
    setLoadingTechs(true);
    try {
      let list = await fetchIkrTechniciansForOsp(partnerId || '');
      if ((!list || list.length === 0) && partnerId) {
        list = await fetchIkrTechniciansForOsp('');
      }
      setIkrTechs(Array.isArray(list) ? list : []);
      if (preferredIkrId && Array.isArray(list) && list.some((tech) => String(tech.id) === String(preferredIkrId))) {
        setSelectedIkrId(String(preferredIkrId));
      }
    } catch (err) {
      setIkrTechs([]);
      setReassignError(err?.message || 'Gagal memuat daftar teknisi IKR.');
    } finally {
      setLoadingTechs(false);
    }
  };

  const openReassignModal = async (ticket) => {
    if (!ticket) return;
    const initialPartnerId = ticket.ikrPartnerId ? String(ticket.ikrPartnerId) : '';
    const initialIkrId = ticket.ikrId ? String(ticket.ikrId) : '';

    setReassignTarget(ticket);
    setSelectedPartnerId(initialPartnerId);
    setSelectedIkrId(initialIkrId);
    setIkrSearch('');
    setReassignError('');
    setLoadingPartners(true);

    try {
      const partners = await fetchIkrPartnersForOsp();
      const partnerList = Array.isArray(partners) ? partners : [];
      setIkrPartners(partnerList);
      let validPartner = initialPartnerId && partnerList.some((p) => String(p.id) === initialPartnerId)
        ? initialPartnerId
        : '';
      if (!validPartner && ticket.stationName) {
        const stLower = String(ticket.stationName).trim().toLowerCase();
        const stAlias = stLower === 'semarang tawang' ? 'tawang' : stLower;
        const matchedPartner = partnerList.find((p) => {
          const pName = String(p.name || '').toLowerCase();
          return pName.includes(`st-${stAlias}`) || pName.includes(stAlias) || pName.includes(stLower);
        });
        if (matchedPartner) validPartner = String(matchedPartner.id);
      }
      setSelectedPartnerId(validPartner);
      await loadTechsForPartner(validPartner, initialIkrId);
    } catch (err) {
      setIkrPartners([]);
      await loadTechsForPartner('', initialIkrId);
    } finally {
      setLoadingPartners(false);
    }
  };

  const handlePartnerChange = async (nextPartnerId) => {
    setSelectedPartnerId(nextPartnerId);
    setSelectedIkrId('');
    setReassignError('');
    await loadTechsForPartner(nextPartnerId);
  };

  const filteredIkrTechs = useMemo(() => {
    const q = ikrSearch.trim().toLowerCase();
    if (!q) return ikrTechs;
    return ikrTechs.filter((tech) => String(tech.name || '').toLowerCase().includes(q));
  }, [ikrTechs, ikrSearch]);

  const handleSubmitReassign = async () => {
    if (!reassignTarget || !selectedIkrId) {
      setReassignError('Pilih teknisi IKR terlebih dahulu.');
      return;
    }
    setReassignSubmitting(true);
    setReassignError('');
    try {
      await reassignOspTicket(reassignTarget.id, selectedIkrId);
      const chosenTech = ikrTechs.find((t) => String(t.id) === String(selectedIkrId));
      const techName = chosenTech?.name || selectedIkrId;
      const isReassign = Boolean(reassignTarget.teknisiName && reassignTarget.teknisiName !== '-');

      logActivity?.({
        action: isReassign ? 'GAMAS_REASSIGN_IKR' : 'GAMAS_ASSIGN_IKR',
        targetId: reassignTarget.ticketNumber || reassignTarget.id,
        details: `${isReassign ? 'Alihkan' : 'Tugaskan'} tiket OSP ${reassignTarget.ticketNumber} (${reassignTarget.stationName}) ke IKR ${techName}`
      });

      setActionToast({
        type: 'success',
        message: `Tiket ${reassignTarget.ticketNumber} berhasil ditugaskan ke ${techName}.`
      });
      setReassignTarget(null);
      if (selectedTicket?.id === reassignTarget.id) {
        setSelectedTicket(null);
      }
      await loadTickets(true);
    } catch (err) {
      setReassignError(err?.message || 'Gagal menugaskan teknisi IKR.');
    } finally {
      setReassignSubmitting(false);
    }
  };

  const handleConfirmCancelTicket = async () => {
    if (!cancelTarget) return;
    setCancelSubmitting(true);
    setCancelError('');
    try {
      await cancelOspTicket(cancelTarget.id);
      logActivity?.({
        action: 'GAMAS_CANCEL_TICKET',
        targetId: cancelTarget.ticketNumber || cancelTarget.id,
        details: `Batalkan tiket OSP ${cancelTarget.ticketNumber} (${cancelTarget.stationName})`
      });
      setActionToast({
        type: 'success',
        message: `Tiket ${cancelTarget.ticketNumber} berhasil dibatalkan.`
      });
      const cancelledId = cancelTarget.id;
      setCancelTarget(null);
      if (selectedTicket?.id === cancelledId) {
        setSelectedTicket(null);
      }
      await loadTickets(true);
    } catch (err) {
      setCancelError(err?.message || 'Gagal membatalkan tiket OSP.');
    } finally {
      setCancelSubmitting(false);
    }
  };

  useEffect(() => {
    if (!actionToast) return;
    const timer = setTimeout(() => setActionToast(null), 5000);
    return () => clearTimeout(timer);
  }, [actionToast]);

  // Lock body scroll and handle Escape key when modal is open
  useEffect(() => {
    if (selectedTicket || reassignTarget || cancelTarget) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      const handleKeyDown = (e) => {
        if (e.key === 'Escape') {
          if (cancelTarget && !cancelSubmitting) setCancelTarget(null);
          else if (reassignTarget && !reassignSubmitting) setReassignTarget(null);
          else if (selectedTicket) setSelectedTicket(null);
        }
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => {
        document.body.style.overflow = originalOverflow;
        window.removeEventListener('keydown', handleKeyDown);
      };
    }
  }, [selectedTicket, reassignTarget, cancelTarget, cancelSubmitting, reassignSubmitting]);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  // Load Data from Partner API
  const loadTickets = async (isManual = false) => {
    if (isManual) setIsRefreshing(true);
    setErrorMessage(null);
    try {
      const res = await fetchAllOspTickets(isManual);
      if (res.success) {
        setTickets(res.data || []);
        setLastSyncTime(res.lastSync || new Date());
        if (typeof onGamasUpdate === 'function') {
          onGamasUpdate();
        }
      } else {
        setErrorMessage(res.error || "Gagal memuat data dari Partner API");
      }
    } catch (err) {
      setErrorMessage(err.message || "Terjadi kesalahan saat memuat data");
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadTickets();
  }, []);

  // Auto-refresh timer every 60 seconds if enabled
  useEffect(() => {
    if (!autoSync) return;
    const interval = setInterval(() => {
      loadTickets(false);
    }, 60000);
    return () => clearInterval(interval);
  }, [autoSync]);

  // Status mapping constants matching Partner Dashboard
  const STATUS_CONFIGS = [
    { key: 'Menunggu Ditugaskan', label: 'Menunggu Ditugaskan', color: 'amber', icon: 'clock', bg: 'bg-amber-500' },
    { key: 'Ditugaskan ke IKR', label: 'Ditugaskan ke IKR', color: 'blue', icon: 'users', bg: 'bg-blue-600' },
    { key: 'Diproses IKR', label: 'Diproses IKR', color: 'purple', icon: 'wrench', bg: 'bg-purple-600' },
    { key: 'Menunggu Validasi', label: 'Menunggu Validasi', color: 'sky', icon: 'check-square', bg: 'bg-sky-500' },
    { key: 'Selesai', label: 'Selesai', color: 'emerald', icon: 'check-circle-2', bg: 'bg-emerald-600' },
    { key: 'Batal', label: 'Batal', color: 'rose', icon: 'x-circle', bg: 'bg-rose-500' },
  ];

  // Sanitize tickets & pre-compute flags and search strings
  const sanitizedTickets = useMemo(() => {
    return tickets.map(t => {
      let status = t.status;
      let penugasanBadge = t.penugasanBadge;
      let penugasanColor = t.penugasanColor;

      const rawSt = String(t.rawStatus || t.raw?.status || '').toLowerCase();
      const isWaitingValidation = status === 'Menunggu Validasi' || status === 'Done' || status === 'done' || rawSt === 'done';

      if (isWaitingValidation && status !== 'Selesai' && status !== 'Batal') {
        status = 'Menunggu Validasi';
        penugasanBadge = 'Selesai WO';
        penugasanColor = 'bg-emerald-50 text-emerald-700 border-emerald-300';
      }

      const isClosed = status === 'Selesai' || status === 'Batal';
      const isFieldGamasActive = !isClosed && status !== 'Menunggu Validasi' && penugasanBadge !== 'Selesai WO';
      const isWaitingVal = status === 'Menunggu Validasi' || penugasanBadge === 'Selesai WO';
      const matchedStation = matchStationChain(t.stationName, t.stationCode, t.ticketNumber);

      const searchStr = `${t.ticketNumber || ''} ${t.stationName || ''} ${t.oltName || ''} ${t.ipOlt || ''} ${t.leadName || ''} ${t.teknisiName || ''} ${t.notes || ''} ${t.city || ''} ${t.oltBrand || ''}`.toLowerCase();

      return {
        ...t,
        status,
        penugasanBadge,
        penugasanColor,
        _isClosed: isClosed,
        _isFieldGamasActive: isFieldGamasActive,
        _isWaitingValidation: isWaitingVal,
        _matchedStation: matchedStation,
        _stationLower: (t.stationName || '').toLowerCase(),
        _searchStr: searchStr
      };
    });
  }, [tickets]);

  // Single-pass status metrics, open/active counts, and distinct dropdown options
  const {
    statusCounts,
    totalOpenTickets,
    totalActiveFieldGamas,
    totalWaitingValidation,
    distinctStations,
    distinctBrands
  } = useMemo(() => {
    const counts = {
      'Semua': sanitizedTickets.length,
      'Menunggu Ditugaskan': 0,
      'Ditugaskan ke IKR': 0,
      'Diproses IKR': 0,
      'Menunggu Validasi': 0,
      'Selesai': 0,
      'Batal': 0,
    };
    let open = 0;
    let activeField = 0;
    let waitingVal = 0;
    const stationsSet = new Set();
    const brandsSet = new Set();

    for (let i = 0; i < sanitizedTickets.length; i++) {
      const t = sanitizedTickets[i];
      if (counts[t.status] !== undefined) {
        counts[t.status]++;
      }
      if (!t._isClosed) {
        open++;
        if (t._isFieldGamasActive) activeField++;
        if (t._isWaitingValidation) waitingVal++;
      }
      if (t.stationName && t.stationName !== '-') stationsSet.add(t.stationName);
      if (t.oltBrand && t.oltBrand !== '-') brandsSet.add(t.oltBrand);
    }

    return {
      statusCounts: counts,
      totalOpenTickets: open,
      totalActiveFieldGamas: activeField,
      totalWaitingValidation: waitingVal,
      distinctStations: Array.from(stationsSet).sort(),
      distinctBrands: Array.from(brandsSet).sort()
    };
  }, [sanitizedTickets]);

  // Topology Station Stats (Active Gamas per station) via O(1) matchedStation
  const stationTopologyMap = useMemo(() => {
    const map = {};
    for (let i = 0; i < STATION_CHAIN.length; i++) {
      const st = STATION_CHAIN[i];
      map[st.name.toLowerCase()] = {
        total: 0,
        active: 0,
        activeTickets: []
      };
    }

    for (let i = 0; i < sanitizedTickets.length; i++) {
      const t = sanitizedTickets[i];
      const matched = t._matchedStation;
      if (matched) {
        const key = matched.name.toLowerCase();
        const entry = map[key];
        if (entry) {
          entry.total += 1;
          if (t._isFieldGamasActive) {
            entry.active += 1;
            entry.activeTickets.push(t);
          }
        }
      }
    }

    return map;
  }, [sanitizedTickets]);

  // Filtered tickets
  const filteredTickets = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    const activeSt = selectedStationNode || stationFilter;
    const fLower = activeSt ? activeSt.toLowerCase() : '';

    return sanitizedTickets.filter(t => {
      // 1. Status Filter
      if (statusFilter === 'Open') {
        if (t._isClosed) return false;
      } else if (statusFilter !== 'Semua' && t.status !== statusFilter) {
        return false;
      }

      // 2. Station Filter (from dropdown or topology node click)
      if (fLower) {
        const stLower = t._stationLower;
        if (!stLower.includes(fLower) && !fLower.includes(stLower)) {
          return false;
        }
      }

      // 3. OLT Brand Filter
      if (oltBrandFilter && t.oltBrand !== oltBrandFilter) {
        return false;
      }

      // 4. SLA Filter
      if (slaFilter === 'compliant' && t.isSlaBreached) return false;
      if (slaFilter === 'breached' && !t.isSlaBreached) return false;

      // 5. Search query (1 string lookup)
      if (q && !t._searchStr.includes(q)) {
        return false;
      }

      return true;
    });
  }, [sanitizedTickets, statusFilter, stationFilter, selectedStationNode, oltBrandFilter, slaFilter, deferredSearchQuery]);

  // Paginated Tickets
  const totalPages = Math.ceil(filteredTickets.length / pageSize) || 1;
  const paginatedTickets = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredTickets.slice(start, start + pageSize);
  }, [filteredTickets, currentPage]);

  const handleCopyTicket = (ticketNumber) => {
    navigator.clipboard.writeText(ticketNumber);
    setCopiedTicketId(ticketNumber);
    setTimeout(() => setCopiedTicketId(null), 2000);
  };

  const handleExportCsv = () => {
    if (filteredTickets.length === 0) {
      alert("Tidak ada data untuk diekspor!");
      return;
    }
    const headers = [
      "Nomor Tiket", "Status", "Stasiun", "OLT", "Brand", "IP OLT",
      "Catatan", "Dampak Pelanggan", "Lead IKR", "Teknisi IKR",
      "Waktu Mulai Gangguan", "Waktu Selesai", "Durasi (TTR)", "SLA Breached (>12 Jam)"
    ];
    const rows = filteredTickets.map(t => [
      `"${t.ticketNumber}"`,
      `"${t.status}"`,
      `"${t.stationName}"`,
      `"${t.oltName}"`,
      `"${t.oltBrand}"`,
      `"${t.ipOlt}"`,
      `"${(t.notes || '').replace(/"/g, '""')}"`,
      t.customerImpacted,
      `"${t.leadName}"`,
      `"${t.teknisiName}"`,
      `"${t.startTimeFormatted}"`,
      `"${t.finishTimeFormatted}"`,
      `"${t.durationText}"`,
      t.isSlaBreached ? "Ya" : "Tidak"
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Tiket_Gamas_OSP_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Status badge styling helper
  const renderStatusBadge = (status) => {
    switch (status) {
      case 'Ditugaskan ke IKR':
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/80">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse"></span>
            Ditugaskan ke IKR
          </span>
        );
      case 'Menunggu Ditugaskan':
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/80">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
            Menunggu Ditugaskan
          </span>
        );
      case 'Diproses IKR':
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-purple-50 text-purple-700 border border-purple-200/80">
            <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-pulse"></span>
            Diproses IKR
          </span>
        );
      case 'Menunggu Validasi':
      case 'Done':
      case 'done':
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-300/80">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
            Menunggu Validasi
          </span>
        );
      case 'Selesai':
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
            Selesai
          </span>
        );
      case 'Batal':
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/80">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
            Batal
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-slate-100 text-slate-700 border border-slate-200/80">
            {status}
          </span>
        );
    }
  };

  const formatLogState = (state) => {
    switch (String(state || '').toLowerCase()) {
      case 'assigned':
        return 'Ditugaskan ke IKR';
      case 'check_olt_odc':
        return 'Pemeriksaan OLT / ODC Lapangan';
      case 'finish':
        return 'Pekerjaan Selesai (WO Finish)';
      case 'validated':
        return 'Divalidasi & Selesai';
      case 'pending':
        return 'Tiket Baru Dibuat';
      case 'process':
        return 'Sedang Diproses IKR';
      case 'cancel':
        return 'Tiket Dibatalkan';
      default:
        return String(state || '-').toUpperCase();
    }
  };

  const formatLogActor = (log) => {
    const table = String(log.user_source_table || '').toLowerCase();
    const uid = String(log.user_id || '').trim();

    if (table === 'user_crm') {
      if (!uid || uid === '' || uid === 'null') {
        return 'Sistem Otomatis CRM / NMS Starlite';
      }
      return `NOC / Helpdesk Starlite (User #${uid})`;
    }
    if (table === 'ikr') {
      return 'Petugas / Teknisi IKR Lapangan';
    }
    if (uid) {
      return `User #${uid}`;
    }
    return 'Sistem Otomatis';
  };

  return (
    <div className="space-y-6 pb-12 animate-fade">
      {/* ────────────────────────────────────────────────────────── */}
      {/* 1. HEADER & LIVE SYNC CONTROLS */}
      {/* ────────────────────────────────────────────────────────── */}
      <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-slate-200/80 flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-4">
        <div className="flex items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0">
              <Icon name="activity" size={18} />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2 flex-wrap">
                <span className="truncate">Monitoring Gangguan Massal (OSP)</span>
                <span className="hidden sm:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/80">
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse"></span>
                  Partner API Live
                </span>
              </h1>
              <p className="hidden sm:block text-xs text-slate-500 mt-0.5">
                Sistem pemantauan tiket gangguan jaringan massal (OSP) Starlite &amp; pelacakan SLA 12 Jam
              </p>
            </div>
          </div>

          <span className="sm:hidden inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/80 shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse"></span>
            Live
          </span>
        </div>

        {/* Action Controls */}
        <div className="flex items-center justify-between sm:justify-end gap-2 w-full md:w-auto pt-2.5 md:pt-0 border-t md:border-t-0 border-slate-100">
          <div className="flex items-center gap-1.5 sm:gap-2 bg-slate-50 border border-slate-200/80 px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-semibold text-slate-600 tabular-nums min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${totalActiveFieldGamas > 0 ? 'bg-rose-500 animate-pulse' : 'bg-emerald-500'}`}></span>
            <span className="truncate">
              {totalActiveFieldGamas > 0
                ? `${totalActiveFieldGamas} Gangguan Aktif`
                : totalWaitingValidation > 0
                  ? `Normal (${totalWaitingValidation} Validasi)`
                  : 'Semua Stasiun Normal'}
            </span>
          </div>

          {lastSyncTime && (
            <span className="text-[11.5px] font-medium text-slate-400 tabular-nums hidden lg:inline-block">
              Sync: {lastSyncTime.toLocaleTimeString('id-ID')} WIB
            </span>
          )}

          <button
            onClick={() => loadTickets(true)}
            disabled={isRefreshing}
            className="flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Icon name="refresh-cw" size={14} className={isRefreshing ? "animate-spin" : ""} />
            <span>{isRefreshing ? 'Sync...' : 'Sinkronkan'}</span>
          </button>
        </div>
      </div>

      {/* Error Banner */}
      {errorMessage && (
        <div className="p-4 bg-rose-50 border border-rose-200/80 rounded-2xl flex items-center justify-between text-xs text-rose-700 font-medium">
          <div className="flex items-center gap-2">
            <Icon name="alert-triangle" size={16} className="text-rose-500 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button onClick={() => loadTickets(true)} className="px-3 py-1 bg-rose-600 text-white rounded-lg font-semibold hover:bg-rose-700 cursor-pointer">
            Coba Lagi
          </button>
        </div>
      )}

      {/* ────────────────────────────────────────────────────────── */}
      {/* 2. TOP METRIC STAT CARDS */}
      {/* ────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3">
        {STATUS_CONFIGS.map((sc) => {
          const count = statusCounts[sc.key] || 0;
          const isSelected = statusFilter === sc.key;

          const colorClasses = {
            amber: { border: 'border-slate-200/80', text: 'text-amber-600', bg: 'bg-amber-50', activeRing: 'border-amber-400 bg-amber-50/40' },
            blue: { border: 'border-slate-200/80', text: 'text-blue-600', bg: 'bg-blue-50', activeRing: 'border-blue-400 bg-blue-50/40' },
            purple: { border: 'border-slate-200/80', text: 'text-purple-600', bg: 'bg-purple-50', activeRing: 'border-purple-400 bg-purple-50/40' },
            sky: { border: 'border-slate-200/80', text: 'text-sky-600', bg: 'bg-sky-50', activeRing: 'border-sky-400 bg-sky-50/40' },
            emerald: { border: 'border-slate-200/80', text: 'text-emerald-600', bg: 'bg-emerald-50', activeRing: 'border-emerald-400 bg-emerald-50/40' },
            rose: { border: 'border-slate-200/80', text: 'text-rose-600', bg: 'bg-rose-50', activeRing: 'border-rose-400 bg-rose-50/40' },
          }[sc.color];

          return (
            <div
              key={sc.key}
              onClick={() => {
                setStatusFilter(isSelected ? 'Open' : sc.key);
                setCurrentPage(1);
              }}
              className={`p-2.5 sm:p-3.5 rounded-xl sm:rounded-2xl border transition-colors cursor-pointer bg-white ${isSelected ? colorClasses.activeRing : `${colorClasses.border} hover:border-slate-300`}`}
            >
              <div className="flex items-center justify-between mb-1 sm:mb-1.5">
                <span className="text-lg sm:text-2xl font-bold text-slate-900 tracking-tight tabular-nums">{count}</span>
                <div className={`w-6 h-6 sm:w-8 sm:h-8 rounded-lg sm:rounded-xl ${colorClasses.bg} ${colorClasses.text} flex items-center justify-center shrink-0`}>
                  <Icon name={sc.icon} size={13} />
                </div>
              </div>
              <h3 className="text-[10px] sm:text-[11.5px] font-semibold text-slate-500 truncate leading-tight" title={sc.label}>
                {sc.label}
              </h3>
            </div>
          );
        })}
      </div>

      {/* ────────────────────────────────────────────────────────── */}
      {/* 3. PETA JARINGAN STASIUN (LIVE TOPOLOGY CHAIN) */}
      {/* ────────────────────────────────────────────────────────── */}
      <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-slate-200/80">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2 sm:mb-4">
          <div className="flex items-center gap-2 min-w-0">
            <div className="p-1.5 bg-blue-50 text-blue-600 rounded-lg shrink-0">
              <Icon name="network" size={16} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold text-slate-800 flex items-center gap-2 flex-wrap">
                <span>Peta Jaringan Stasiun (Live OSP Topology)</span>
                <span className="hidden sm:inline-block text-[10px] font-semibold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">
                  Klik stasiun untuk filter tiket
                </span>
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-3 text-[11px] sm:text-xs font-bold shrink-0">
            <span className="flex items-center gap-1.5 text-emerald-600 whitespace-nowrap">
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span> Normal
            </span>
            <span className="flex items-center gap-1.5 text-rose-600 whitespace-nowrap">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0"></span> Terdampak Gamas
            </span>
            {selectedStationNode && (
              <button
                onClick={() => setSelectedStationNode(null)}
                className="text-[11px] px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-md transition-colors shrink-0"
              >
                Reset ✕
              </button>
            )}
          </div>
        </div>

        {/* Horizontal Chain Container */}
        <div className="overflow-x-auto no-scrollbar pt-1 pb-1">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-[880px] sm:min-w-[980px] justify-between pt-3 sm:pt-5 pb-1 sm:pb-3 px-1 sm:px-2">
            {STATION_CHAIN.map((st, index) => {
              const stat = stationTopologyMap[st.name.toLowerCase()] || { active: 0, total: 0, activeTickets: [] };
              const isAffected = stat.active > 0;
              const isSelected = selectedStationNode?.toLowerCase() === st.name.toLowerCase();

              return (
                <React.Fragment key={st.abbr}>
                  {/* Station Node Card */}
                  <div
                    onClick={() => {
                      setSelectedStationNode(isSelected ? null : st.name);
                      setCurrentPage(1);
                    }}
                    className={`relative flex flex-col items-center justify-center p-3 rounded-2xl border transition-colors cursor-pointer min-w-[82px] max-w-[95px] flex-1 text-center group ${isSelected
                        ? 'ring-2 ring-blue-500/30 bg-blue-50/50 border-blue-500'
                        : isAffected
                          ? 'border-rose-300 bg-rose-50/60 hover:border-rose-400'
                          : 'border-slate-200/80 bg-white hover:border-emerald-300'
                      }`}
                  >
                    {/* Active pulse badge */}
                    {isAffected && (
                      <span className="absolute -top-2.5 -right-1 z-10 px-2 py-0.5 rounded-full text-[9.5px] font-bold tabular-nums bg-rose-500 text-white pointer-events-none select-none">
                        {stat.active} Gamas
                      </span>
                    )}

                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center mb-1.5 transition-colors ${isAffected
                        ? 'bg-rose-500 text-white'
                        : 'bg-emerald-50 text-emerald-600 border border-emerald-200/80 group-hover:bg-emerald-100 group-hover:text-emerald-700'
                      }`}>
                      <Icon name="radio" size={14} className={isAffected ? "text-white" : "text-emerald-600"} />
                    </div>

                    <span className="text-[11.5px] font-bold tracking-tight text-slate-800 leading-none">
                      {st.abbr}
                    </span>
                    <span className="text-[10px] font-medium text-slate-500 truncate w-full mt-0.5">
                      {st.name}
                    </span>

                    <span className={`text-[9.5px] font-semibold mt-1 px-1.5 py-0.5 rounded ${isAffected
                        ? 'text-rose-700 bg-rose-100'
                        : 'text-emerald-700 bg-emerald-50'
                      }`}>
                      {isAffected ? 'Gamas' : 'Normal'}
                    </span>
                  </div>

                  {/* Connector between stations */}
                  {index < STATION_CHAIN.length - 1 && (
                    <div className="flex-1 h-0.5 max-w-[20px] bg-slate-200 relative">
                      <div className="absolute right-0 top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-slate-300"></div>
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </div>

      {/* ────────────────────────────────────────────────────────── */}
      {/* 4. FILTER TABS & SEARCH BAR (SESUAI GAMBAR 2 DARI MITRA) */}
      {/* ────────────────────────────────────────────────────────── */}
      <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-slate-200/80 space-y-3 sm:space-y-4">
        {/* Status Pills Filter */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {/* Default Pill: Tiket Open (Belum Selesai / Close) */}
          <button
            onClick={() => { setStatusFilter('Open'); setCurrentPage(1); }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold tabular-nums whitespace-nowrap transition-colors cursor-pointer ${statusFilter === 'Open'
                ? 'bg-blue-600 text-white border border-blue-600'
                : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80'
              }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${statusFilter === 'Open' ? 'bg-amber-300 animate-pulse' : 'bg-amber-500'}`}></span>
            Tiket Open ({totalOpenTickets})
          </button>

          <button
            onClick={() => { setStatusFilter('Semua'); setCurrentPage(1); }}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold tabular-nums whitespace-nowrap transition-colors cursor-pointer ${statusFilter === 'Semua'
                ? 'bg-blue-600 text-white border border-blue-600'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border border-transparent'
              }`}
          >
            Semua ({statusCounts['Semua'] || 0})
          </button>

          {STATUS_CONFIGS.map(sc => (
            <button
              key={sc.key}
              onClick={() => { setStatusFilter(sc.key); setCurrentPage(1); }}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold tabular-nums whitespace-nowrap transition-colors cursor-pointer ${statusFilter === sc.key
                  ? 'bg-blue-600 text-white border border-blue-600'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border border-transparent'
                }`}
            >
              {sc.label} ({statusCounts[sc.key] || 0})
            </button>
          ))}
        </div>

        {/* Search & Select Filters */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3 pt-2 border-t border-slate-100">
          {/* Search Box */}
          <div className="relative col-span-2">
            <Icon name="search" size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
              placeholder="Cari Nomor Tiket, Stasiun, OLT, IP, Petugas..."
              className="w-full pl-9 pr-8 py-2 bg-slate-50/70 border border-slate-200 rounded-xl text-base sm:text-xs font-medium text-slate-700 outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-colors"
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                ✕
              </button>
            )}
          </div>

          {/* Stasiun Dropdown */}
          <div>
            <select
              value={stationFilter}
              onChange={(e) => {
                setStationFilter(e.target.value);
                setSelectedStationNode(null);
                setCurrentPage(1);
              }}
              className="w-full py-2 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none focus:bg-white focus:border-blue-500"
            >
              <option value="">Semua Stasiun</option>
              {distinctStations.map(st => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </div>

          {/* OLT Brand Dropdown */}
          <div>
            <select
              value={oltBrandFilter}
              onChange={(e) => { setOltBrandFilter(e.target.value); setCurrentPage(1); }}
              className="w-full py-2 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none focus:bg-white focus:border-blue-500"
            >
              <option value="">Semua Brand OLT</option>
              {distinctBrands.map(b => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </div>

          {/* Reset Filter (hanya muncul jika ada filter aktif) */}
          {(statusFilter !== 'Open' || stationFilter || selectedStationNode || oltBrandFilter || searchQuery || slaFilter) && (
            <div className="col-span-2 lg:col-span-4 flex justify-end">
              <button
                onClick={() => {
                  setStatusFilter('Open');
                  setStationFilter('');
                  setSelectedStationNode(null);
                  setOltBrandFilter('');
                  setSlaFilter('');
                  setSearchQuery('');
                  setCurrentPage(1);
                }}
                className="py-1.5 px-3 bg-rose-50 text-rose-600 hover:bg-rose-100 border border-rose-200/80 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                title="Reset Semua Filter ke Tampilan Default (Tiket Open)"
              >
                Reset Filter
              </button>
            </div>
          )}
        </div>

        {/* Active Filter Indicator */}
        {(selectedStationNode || stationFilter) && (
          <div className="flex items-center gap-2 px-3 py-1.5 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-700 font-semibold">
            <Icon name="map-pin" size={13} className="text-blue-500" />
            <span>Filter Aktif Stasiun: <strong>{selectedStationNode || stationFilter}</strong></span>
            <button
              onClick={() => { setSelectedStationNode(null); setStationFilter(''); }}
              className="ml-auto text-blue-500 hover:text-blue-800 font-bold"
            >
              ✕ Hapus
            </button>
          </div>
        )}
      </div>

      {/* ────────────────────────────────────────────────────────── */}
      {/* 5. DATA TABLE (DESKTOP) & CARD LIST (MOBILE) */}
      {/* ────────────────────────────────────────────────────────── */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        {/* Mobile Card List (< sm) */}
        <div className="sm:hidden p-2.5 space-y-2.5 bg-slate-50/50">
          {isLoading ? (
            <div className="py-12 text-center text-slate-400 bg-white rounded-xl border border-slate-200/80">
              <div className="flex flex-col items-center justify-center gap-3">
                <div className="w-7 h-7 border-3 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
                <span className="font-semibold text-xs">Menghubungkan ke Starlite Partner API...</span>
              </div>
            </div>
          ) : paginatedTickets.length === 0 ? (
            <div className="py-12 px-4 text-center text-slate-400 bg-white rounded-xl border border-slate-200/80">
              <div className="flex flex-col items-center justify-center gap-2">
                <Icon name={statusFilter === 'Open' ? "check-circle-2" : "inbox"} size={32} className={statusFilter === 'Open' ? "text-emerald-400" : "text-slate-300"} />
                <span className="font-semibold text-xs text-slate-700">
                  {statusFilter === 'Open' ? 'Tidak ada tiket gangguan massal aktif (Open)' : 'Tidak ada tiket ditemukan'}
                </span>
                <span className="text-[11px] text-slate-500">
                  {statusFilter === 'Open'
                    ? 'Klik tab "Semua" untuk melihat riwayat tiket.'
                    : 'Coba sesuaikan pencarian atau filter status.'}
                </span>
              </div>
            </div>
          ) : (
            paginatedTickets.map((t) => (
              <div key={t.id} className="bg-white rounded-xl border border-slate-200/80 p-3 shadow-2xs space-y-2.5">
                {/* Baris Atas: Nomor Tiket + Status */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-bold text-slate-900 text-xs tabular-nums truncate">
                        {t.ticketNumber}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyTicket(t.ticketNumber)}
                        className="text-slate-400 hover:text-blue-600 transition-colors cursor-pointer shrink-0"
                        title="Salin nomor tiket"
                      >
                        <Icon name={copiedTicketId === t.ticketNumber ? "check" : "copy"} size={12} className={copiedTicketId === t.ticketNumber ? "text-emerald-500" : ""} />
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap mt-1 text-[11px]">
                      <span className="font-bold text-slate-800">{t.stationName}</span>
                      <span className="text-slate-300">·</span>
                      <span className="font-semibold text-indigo-700">{t.oltBrand}</span>
                      <span className="font-medium text-slate-600">{t.oltName}</span>
                    </div>
                    {t.ipOlt && t.ipOlt !== '-' && (
                      <div className="text-[10px] font-mono text-slate-400 mt-0.5 tabular-nums">
                        IP: {t.ipOlt}
                      </div>
                    )}
                  </div>
                  <div className="shrink-0">
                    {renderStatusBadge(t.status)}
                  </div>
                </div>

                {/* Catatan & Dampak Pelanggan */}
                {(t.notes || t.customerImpacted > 0) && (
                  <div className="bg-slate-50 border border-slate-100 rounded-xl px-2.5 py-2 space-y-1.5">
                    {t.notes && (
                      <p className="text-[11px] font-medium text-slate-700 leading-snug break-words line-clamp-3">
                        {t.notes}
                      </p>
                    )}
                    {t.customerImpacted > 0 && (
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold tabular-nums bg-rose-50 text-rose-700 border border-rose-200/80">
                        <Icon name="users" size={10} />
                        <span>{t.customerImpacted} Pelanggan Terdampak</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Info IKR & SLA */}
                <div className="flex items-center justify-between gap-2 text-[10.5px] pt-0.5">
                  <div className="flex items-center gap-1.5 min-w-0 truncate">
                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-semibold border shrink-0 ${t.penugasanColor}`}>
                      {t.penugasanBadge}
                    </span>
                    <span className="font-semibold text-slate-700 truncate">
                      {t.teknisiName && t.teknisiName !== '-' ? t.teknisiName : t.leadName}
                    </span>
                  </div>
                  <span className={`inline-flex items-center gap-1 font-bold tabular-nums shrink-0 ${t.isSlaBreached ? 'text-rose-600' : 'text-emerald-600'}`}>
                    <Icon name="clock" size={10} />
                    <span>{t.durationText}</span>
                  </span>
                </div>

                {/* Baris Bawah: Waktu & Tombol Aksi */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <span className="text-[10px] text-slate-400 font-medium tabular-nums truncate">
                    {t.startTimeFormatted}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {t.latitude && t.longitude && (
                      <a
                        href={`https://maps.google.com/?q=${t.latitude},${t.longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-emerald-50 text-emerald-700 border border-slate-200 rounded-lg text-[10.5px] font-semibold"
                      >
                        <Icon name="map-pin" size={11} />
                        <span>Peta</span>
                      </a>
                    )}
                    {!t._isClosed && (
                      <button
                        type="button"
                        onClick={() => openReassignModal(t)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10.5px] font-semibold border cursor-pointer ${
                          t.teknisiName && t.teknisiName !== '-'
                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            : 'bg-blue-600 text-white border-blue-600'
                        }`}
                      >
                        <Icon name="user-check" size={11} />
                        <span>{t.teknisiName && t.teknisiName !== '-' ? 'Alihkan' : 'Tugaskan'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => { setSelectedTicket(t); setModalActiveTab('summary'); }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-blue-50 text-blue-600 border border-slate-200 rounded-lg text-[10.5px] font-semibold cursor-pointer"
                    >
                      <Icon name="eye" size={11} />
                      <span>Detail</span>
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop Table (>= sm) */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50/80 text-[11.5px] font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-200/80">
                <th className="py-3 px-4 text-center w-[112px] min-w-[112px]">Aksi</th>
                <th className="py-3 px-4 min-w-[205px]">Informasi Tiket</th>
                <th className="py-3 px-4 min-w-[200px]">Catatan / Gejala</th>
                <th className="py-3 px-4 min-w-[200px]">Informasi Stasiun</th>
                <th className="py-3 px-4 min-w-[175px]">Informasi OLT</th>
                <th className="py-3 px-4 min-w-[190px]">Informasi IKR</th>
                <th className="py-3 px-4 min-w-[175px]">SLA (12 Jam)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[11.5px]">
              {isLoading ? (
                <tr>
                  <td colSpan="7" className="py-16 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center gap-3">
                      <div className="w-8 h-8 border-3 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
                      <span className="font-semibold text-xs">Menghubungkan ke Starlite Partner API...</span>
                    </div>
                  </td>
                </tr>
              ) : paginatedTickets.length === 0 ? (
                <tr>
                  <td colSpan="7" className="py-16 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Icon name={statusFilter === 'Open' ? "check-circle-2" : "inbox"} size={36} className={statusFilter === 'Open' ? "text-emerald-400" : "text-slate-300"} />
                      <span className="font-semibold text-sm text-slate-700">
                        {statusFilter === 'Open' ? 'Tidak ada tiket gangguan massal yang aktif (Open)' : 'Tidak ada tiket ditemukan'}
                      </span>
                      <span className="text-xs text-slate-500">
                        {statusFilter === 'Open'
                          ? 'Seluruh tiket telah selesai atau ditutup. Klik tab "Semua" untuk melihat seluruh riwayat tiket.'
                          : 'Coba sesuaikan pencarian atau filter status yang dipilih'}
                      </span>
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedTickets.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70 transition-colors">
                    {/* 1. AKSI */}
                    <td className="py-3.5 px-4 align-top text-center w-[112px] min-w-[112px]">
                      <div className="flex flex-col gap-1.5 items-center w-full">
                        {!t._isClosed && (
                          <button
                            onClick={() => openReassignModal(t)}
                            className={`inline-flex items-center justify-center gap-1.5 w-full px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer border ${
                              t.teknisiName && t.teknisiName !== '-'
                                ? 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
                                : 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600 shadow-2xs'
                            }`}
                            title={t.teknisiName && t.teknisiName !== '-' ? 'Alihkan Penugasan Teknisi IKR' : 'Tugaskan Teknisi IKR'}
                          >
                            <Icon name="user-check" size={12} />
                            <span>{t.teknisiName && t.teknisiName !== '-' ? 'Alihkan' : 'Tugaskan'}</span>
                          </button>
                        )}

                        <button
                          onClick={() => { setSelectedTicket(t); setModalActiveTab('summary'); }}
                          className="inline-flex items-center justify-center gap-1.5 w-full px-2.5 py-1.5 bg-white hover:bg-blue-50 text-blue-600 border border-slate-200 hover:border-blue-200 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer"
                        >
                          <Icon name="eye" size={12} />
                          <span>Detail</span>
                        </button>

                        {t.latitude && t.longitude && (
                          <a
                            href={`https://maps.google.com/?q=${t.latitude},${t.longitude}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center justify-center gap-1 w-full px-2.5 py-1 bg-white hover:bg-emerald-50 text-emerald-700 border border-slate-200 hover:border-emerald-200 rounded-lg text-[11px] font-semibold transition-colors"
                            title="Buka Peta Lokasi Perbaikan"
                          >
                            <Icon name="map-pin" size={11} />
                            <span>Peta</span>
                          </a>
                        )}
                      </div>
                    </td>

                    {/* 2. INFORMASI TIKET */}
                    <td className="py-3.5 px-4 align-top space-y-1.5">
                      <div>
                        {renderStatusBadge(t.status)}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-semibold text-slate-800 text-[11.5px] tabular-nums">
                          {t.ticketNumber}
                        </span>
                        <button
                          onClick={() => handleCopyTicket(t.ticketNumber)}
                          className="text-slate-400 hover:text-blue-600 transition-colors cursor-pointer"
                          title="Salin nomor tiket"
                        >
                          <Icon name={copiedTicketId === t.ticketNumber ? "check" : "copy"} size={12} className={copiedTicketId === t.ticketNumber ? "text-emerald-500" : ""} />
                        </button>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate max-w-[200px]" title={`PIC NOC: ${t.picNoc}`}>
                        PIC: <span className="text-slate-600 font-medium">{t.picNoc}</span>
                      </div>
                    </td>

                    {/* 3. CATATAN & DAMPAK */}
                    <td className="py-3.5 px-4 align-top space-y-1.5 max-w-[260px]">
                      <p className="text-[11.5px] font-semibold text-slate-800 whitespace-pre-wrap leading-relaxed break-words">
                        {t.notes}
                      </p>
                      {t.customerImpacted > 0 && (
                        <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold tabular-nums bg-rose-50 text-rose-700 border border-rose-200/80">
                          <Icon name="users" size={11} />
                          <span>{t.customerImpacted} Pelanggan Terdampak</span>
                        </div>
                      )}
                    </td>

                    {/* 4. INFORMASI STASIUN */}
                    <td className="py-3.5 px-4 align-top space-y-1.5">
                      <div>
                        <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide block">Nama Stasiun</span>
                        <span className="text-[11.5px] font-semibold text-slate-800">{t.stationName}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide block">Nama Mitra</span>
                        <span className="text-[11px] text-slate-600 leading-snug truncate max-w-[210px] block" title={t.partnerName}>
                          {t.partnerName}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-slate-400">
                        {t.city} · {t.province}
                      </div>
                    </td>

                    {/* 5. INFORMASI OLT */}
                    <td className="py-3.5 px-4 align-top space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Brand:</span>
                        <span className="px-1.5 py-0.5 rounded text-[10.5px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/80">
                          {t.oltBrand}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide block">Nama OLT</span>
                        <span className="font-semibold text-slate-800 text-[11.5px]">{t.oltName}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide block">Host / IP</span>
                        <span className="font-mono text-[11.5px] text-slate-600 font-medium tabular-nums">{t.ipOlt}</span>
                      </div>
                    </td>

                    {/* 6. INFORMASI IKR */}
                    <td className="py-3.5 px-4 align-top space-y-1.5">
                      <div>
                        <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide block mb-0.5">Penugasan</span>
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${t.penugasanColor}`}>
                          {t.penugasanBadge}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide block">Nama IKR Lead</span>
                        <span className="text-[11.5px] font-semibold text-slate-800">{t.leadName}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide block">Nama IKR Reguler</span>
                        <span className="text-[11.5px] text-slate-600">{t.teknisiName}</span>
                      </div>
                    </td>

                    {/* 7. SLA (12 JAM) */}
                    <td className="py-3.5 px-4 align-top space-y-1.5 whitespace-nowrap">
                      <div className="tabular-nums">
                        <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide block">Mulai Gangguan</span>
                        <span className="text-[11.5px] font-semibold text-slate-800">{t.startTimeFormatted}</span>
                      </div>
                      <div className="tabular-nums">
                        <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide block">Selesai Gangguan</span>
                        <span className="text-[11.5px] font-medium text-slate-700">{t.finishTimeFormatted}</span>
                      </div>
                      <div className="tabular-nums">
                        <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wide block">Durasi / TTR</span>
                        <span className={`text-[11.5px] font-semibold ${t.isSlaBreached ? 'text-rose-600' : 'text-emerald-600'}`}>
                          {t.durationText}
                        </span>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Table Footer with Pagination */}
        <div className="py-3 px-3 sm:px-4 bg-slate-50/70 border-t border-slate-200/80 flex items-center justify-between gap-2 text-xs text-slate-500 font-medium tabular-nums">
          <span className="text-[11px] sm:text-xs whitespace-nowrap">
            <strong className="text-slate-700">{filteredTickets.length > 0 ? (currentPage - 1) * pageSize + 1 : 0}-{Math.min(currentPage * pageSize, filteredTickets.length)}</strong> dari <strong className="text-slate-700">{filteredTickets.length}</strong> <span className="hidden sm:inline">tiket</span>
          </span>

          <div className="flex items-center gap-1 sm:gap-1.5">
            <button
              onClick={() => setCurrentPage(p => Math.max(p - 1, 1))}
              disabled={currentPage === 1}
              className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-40 font-semibold transition-colors cursor-pointer text-[11px] sm:text-xs"
            >
              Prev
            </button>
            <span className="px-2 sm:px-3 py-1 font-semibold text-slate-700 text-[11px] sm:text-xs whitespace-nowrap">
              {currentPage} / {totalPages}
            </span>
            <button
              onClick={() => setCurrentPage(p => Math.min(p + 1, totalPages))}
              disabled={currentPage === totalPages}
              className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-40 font-semibold transition-colors cursor-pointer text-[11px] sm:text-xs"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* ────────────────────────────────────────────────────────── */}
      {/* 6. MODAL DETAIL TIKET OSP */}
      {/* ────────────────────────────────────────────────────────── */}
      <MobileBottomSheet
        isOpen={!!selectedTicket}
        onClose={() => setSelectedTicket(null)}
        maxWidthClass="max-w-3xl"
        desktopMaxHeightClass="sm:h-[620px] sm:max-h-[90vh]"
        borderClass="border border-slate-100"
        zIndexClass="z-[10000]"
      >
        {selectedTicket && (
          <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
            {/* Modal Header */}
            <div className="px-4 py-3 sm:p-5 border-b border-slate-100 flex items-start sm:items-center justify-between gap-2 bg-slate-50/50 shrink-0">
              <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20 shrink-0">
                  <Icon name="file-text" size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-black text-sm sm:text-base text-slate-800 font-mono tracking-tight truncate">
                      {selectedTicket.ticketNumber}
                    </h3>
                    <div className="shrink-0 whitespace-nowrap">
                      {renderStatusBadge(selectedTicket.status)}
                    </div>
                  </div>
                  <p className="text-[11px] sm:text-xs text-slate-500 font-medium truncate mt-0.5">
                    Stasiun {selectedTicket.stationName} • {selectedTicket.oltName}
                  </p>
                </div>
              </div>

              <button
                onClick={() => setSelectedTicket(null)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-400 hover:text-slate-700 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Modal Tabs */}
            <div className="flex items-center border-b border-slate-100 px-3.5 sm:px-5 gap-3 sm:gap-5 text-[11px] sm:text-xs font-bold bg-white shrink-0 overflow-x-auto no-scrollbar whitespace-nowrap">
              <button
                onClick={() => setModalActiveTab('summary')}
                className={`py-2.5 sm:py-3 border-b-2 transition-colors shrink-0 cursor-pointer ${modalActiveTab === 'summary' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-400 hover:text-slate-700'
                  }`}
              >
                Ringkasan Tiket
              </button>
              <button
                onClick={() => setModalActiveTab('visit')}
                className={`py-2.5 sm:py-3 border-b-2 transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer ${modalActiveTab === 'visit' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-400 hover:text-slate-700'
                  }`}
              >
                <span>Hasil Visit Lapangan</span>
                {selectedTicket.hasVisit && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                )}
              </button>
              <button
                onClick={() => setModalActiveTab('photos')}
                className={`py-2.5 sm:py-3 border-b-2 transition-colors shrink-0 cursor-pointer ${modalActiveTab === 'photos' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-400 hover:text-slate-700'
                  }`}
              >
                Foto Dokumentasi
              </button>
              <button
                onClick={() => setModalActiveTab('timeline')}
                className={`py-2.5 sm:py-3 border-b-2 transition-colors shrink-0 cursor-pointer ${modalActiveTab === 'timeline' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-400 hover:text-slate-700'
                  }`}
              >
                Riwayat Log ({selectedTicket.logs.length})
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-6 overflow-y-auto space-y-4 sm:space-y-5 text-xs flex-1 min-h-0 scrollbar-thin">
              {/* TAB 1: SUMMARY */}
              {modalActiveTab === 'summary' && (
                <div className="space-y-4">
                  {/* Catatan Alert Box */}
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
                      Catatan / Gejala Gangguan
                    </span>
                    <p className="text-sm font-bold text-slate-800 leading-snug whitespace-pre-wrap">
                      "{selectedTicket.notes}"
                    </p>
                    {selectedTicket.customerImpacted > 0 && (
                      <div className="mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
                        <Icon name="users" size={13} />
                        <span>Impact: {selectedTicket.customerImpacted} Pelanggan Terdampak</span>
                      </div>
                    )}
                  </div>

                  {/* DETAIL PELANGGAN TERDAMPAK (JIKA TERCATAT OLEH NOC) */}
                  {selectedTicket.affectedCustomers && selectedTicket.affectedCustomers.length > 0 && (
                    <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50/40 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="font-bold text-rose-800 text-xs flex items-center gap-1.5">
                          <Icon name="users" size={14} className="text-rose-600" />
                          Rincian Pelanggan Terdampak ({selectedTicket.affectedCustomers.length} Pelanggan)
                        </h4>
                        <span className="text-[10px] font-bold text-rose-600 bg-rose-100 px-2 py-0.5 rounded-full">
                          Data Terinci dari NOC
                        </span>
                      </div>

                      <div className="overflow-x-auto rounded-xl border border-rose-200/80 bg-white max-h-48 scrollbar-thin">
                        <table className="w-full text-left text-xs border-collapse">
                          <thead>
                            <tr className="bg-rose-50/80 text-[10px] font-bold text-rose-700 uppercase border-b border-rose-100 sticky top-0">
                              <th className="py-2 px-3">ID Pelanggan</th>
                              <th className="py-2 px-3">Nama Pelanggan</th>
                              <th className="py-2 px-3">Serial Number (SN)</th>
                              <th className="py-2 px-3 text-right">Redaman (RX)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-rose-50 text-[11px]">
                            {selectedTicket.affectedCustomers.map((c, cIdx) => (
                              <tr key={cIdx} className="hover:bg-rose-50/50 transition-colors">
                                <td className="py-2 px-3 font-mono font-bold text-slate-800">{c.id}</td>
                                <td className="py-2 px-3 font-semibold text-slate-700">{c.name}</td>
                                <td className="py-2 px-3 font-mono text-[10.5px] text-slate-600">{c.sn}</td>
                                <td className="py-2 px-3 text-right font-mono font-bold text-rose-600">{c.rx}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Grid 2 Columns */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Card 1: Data OLT & Stasiun */}
                    <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-2.5">
                      <h4 className="font-bold text-slate-800 text-xs border-b border-slate-100 pb-2 flex items-center gap-1.5">
                        <Icon name="server" size={14} className="text-blue-500" />
                        Informasi Jaringan & OLT
                      </h4>
                      <div className="space-y-1.5">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Stasiun:</span>
                          <span className="font-bold text-slate-700">{selectedTicket.stationName} ({selectedTicket.stationCode || '-'})</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Nama OLT:</span>
                          <span className="font-mono font-bold text-slate-800">{selectedTicket.oltName}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Brand OLT:</span>
                          <span className="font-bold text-indigo-600">{selectedTicket.oltBrand}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">IP Host OLT:</span>
                          <span className="font-mono font-bold text-slate-700">{selectedTicket.ipOlt}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">VLAN Internet:</span>
                          <span className="font-mono text-slate-700">{selectedTicket.vlanInet || '-'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Wilayah:</span>
                          <span className="font-medium text-slate-700">{selectedTicket.city}, {selectedTicket.province}</span>
                        </div>
                      </div>
                    </div>

                    {/* Card 2: Personel IKR */}
                    <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-2.5">
                      <h4 className="font-bold text-slate-800 text-xs border-b border-slate-100 pb-2 flex items-center gap-1.5">
                        <Icon name="user-check" size={14} className="text-emerald-500" />
                        Petugas & Penugasan IKR
                      </h4>
                      <div className="space-y-1.5">
                        <div className="flex justify-between gap-3">
                          <span className="text-slate-400 shrink-0">Mitra IKR:</span>
                          <span className="font-bold text-slate-700 text-right break-words">
                            {selectedTicket.partnerName}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Lead IKR:</span>
                          <span className="font-bold text-slate-800">{selectedTicket.leadName}</span>
                        </div>
                        {selectedTicket.leadPhone && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Kontak Lead:</span>
                            <a href={`https://wa.me/${selectedTicket.leadPhone}`} target="_blank" rel="noreferrer" className="text-emerald-600 font-bold hover:underline">
                              {selectedTicket.leadPhone}
                            </a>
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span className="text-slate-400">Teknisi Lapangan:</span>
                          <span className="font-bold text-slate-800">{selectedTicket.teknisiName}</span>
                        </div>
                        {selectedTicket.teknisiPhone && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Kontak Teknisi:</span>
                            <a href={`https://wa.me/${selectedTicket.teknisiPhone}`} target="_blank" rel="noreferrer" className="text-emerald-600 font-bold hover:underline">
                              {selectedTicket.teknisiPhone}
                            </a>
                          </div>
                        )}
                        <div className="flex justify-between border-t border-slate-100 pt-1.5">
                          <span className="text-slate-400">PIC Pelapor NOC:</span>
                          <span className="font-medium text-slate-700 text-right truncate max-w-[170px]" title={selectedTicket.picNoc}>
                            {selectedTicket.picNoc}
                          </span>
                        </div>
                        {selectedTicket.canceledByUser && selectedTicket.canceledByUser !== '-' && (
                          <div className="flex justify-between">
                            <span className="text-slate-400">Dibatalkan Oleh:</span>
                            <span className="font-medium text-rose-600 text-right truncate max-w-[170px]" title={selectedTicket.canceledByUser}>
                              {selectedTicket.canceledByUser}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* SLA Box */}
                  <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Pelacakan Waktu SLA (Batas 12 Jam)</span>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="font-bold text-slate-800 text-xs">Mulai: {selectedTicket.startTimeFormatted}</span>
                        <span>•</span>
                        <span className="font-bold text-slate-800 text-xs">Selesai: {selectedTicket.finishTimeFormatted}</span>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl text-xs font-black ${selectedTicket.isSlaBreached ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'
                        }`}>
                        <Icon name={selectedTicket.isSlaBreached ? "alert-circle" : "check"} size={13} />
                        {selectedTicket.isSlaBreached ? `Melebihi SLA (${selectedTicket.durationText})` : `Sesuai SLA (${selectedTicket.durationText})`}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: VISIT DETAILS */}
              {modalActiveTab === 'visit' && (
                <div className="space-y-4">
                  {selectedTicket.hasVisit ? (
                    <>
                      {/* Status Visit & Koordinat */}
                      <div className="p-4 rounded-2xl bg-blue-50/50 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider block">Status Visit Lapangan</span>
                          <span className="text-sm font-black text-slate-800 uppercase">
                            {selectedTicket.visit.status || '-'} ({selectedTicket.visit.last_status || '-'})
                          </span>
                        </div>
                        {selectedTicket.latitude && selectedTicket.longitude && (
                          <a
                            href={`https://maps.google.com/?q=${selectedTicket.latitude},${selectedTicket.longitude}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white rounded-xl font-bold text-xs shadow-md shadow-blue-500/20 hover:bg-blue-700 transition-colors"
                          >
                            <Icon name="map-pin" size={13} />
                            <span>Buka Google Maps ({selectedTicket.latitude.toFixed(4)}, {selectedTicket.longitude.toFixed(4)})</span>
                          </a>
                        )}
                      </div>

                      {/* Kerusakan & Tindakan */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-2">
                          <h4 className="font-bold text-rose-600 text-xs flex items-center gap-1.5 border-b border-slate-100 pb-2">
                            <Icon name="alert-triangle" size={14} />
                            Pemeriksaan Kerusakan
                          </h4>
                          <div>
                            <span className="text-slate-400 block text-[10px] font-bold uppercase">Lokasi Masalah:</span>
                            <span className="font-bold text-slate-800">{selectedTicket.checkDamage?.lokasi_masalah || '-'}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 block text-[10px] font-bold uppercase">Penyebab Masalah:</span>
                            <span className="font-bold text-rose-600">{selectedTicket.checkDamage?.penyebab_masalah || '-'}</span>
                          </div>
                        </div>

                        <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-2">
                          <h4 className="font-bold text-emerald-600 text-xs flex items-center gap-1.5 border-b border-slate-100 pb-2">
                            <Icon name="check-circle" size={14} />
                            Tindakan Perbaikan
                          </h4>
                          <div>
                            <span className="text-slate-400 block text-[10px] font-bold uppercase">Resolusi Masalah:</span>
                            <span className="font-bold text-slate-800">{selectedTicket.action?.resolusi_masalah || '-'}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 block text-[10px] font-bold uppercase">Detail Resolusi:</span>
                            <span className="font-medium text-slate-700">{selectedTicket.action?.detail_resolusi_masalah || '-'}</span>
                          </div>
                        </div>
                      </div>

                      {/* Timeline Visit */}
                      <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-1.5">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Waktu Eksekusi Visit</span>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-slate-700">
                          <div>
                            <span className="text-[10px] text-slate-400 block font-semibold">Mulai:</span>
                            <span className="font-bold">{formatDateTimeWib(selectedTicket.visit.start_at)}</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 block font-semibold">Selesai:</span>
                            <span className="font-bold">{formatDateTimeWib(selectedTicket.visit.done_at)}</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 block font-semibold">Divalidasi:</span>
                            <span className="font-bold">{formatDateTimeWib(selectedTicket.visit.validate_at)}</span>
                          </div>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="h-full min-h-[300px] flex flex-col items-center justify-center text-center text-slate-400 py-12">
                      <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
                        <Icon name="info" size={24} />
                      </div>
                      <p className="font-bold text-sm text-slate-700">Belum ada data visit</p>
                      <p className="text-xs text-slate-400 mt-1 max-w-xs">Tiket ini belum dieksekusi atau belum ada laporan visit lapangan.</p>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: PHOTOS */}
              {modalActiveTab === 'photos' && (
                <div className="space-y-4">
                  {selectedTicket.hasVisit ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* OLT / ODC */}
                      <div className="border border-slate-200 rounded-2xl p-3 bg-slate-50 space-y-2">
                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">1. Kondisi OLT / ODC</span>
                        <div className="bg-slate-200/60 rounded-xl aspect-video flex items-center justify-center overflow-hidden">
                          {selectedTicket.checkOltOdc?.foto_kondisi_olt_odc_url ? (
                            <span className="text-[11px] font-mono text-slate-500 p-2 break-all text-center">
                              {selectedTicket.checkOltOdc.foto_kondisi_olt_odc_url}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">Tidak ada foto</span>
                          )}
                        </div>
                      </div>

                      {/* Lokasi Sebelum */}
                      <div className="border border-slate-200 rounded-2xl p-3 bg-slate-50 space-y-2">
                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">2. Gangguan Sebelum Perbaikan</span>
                        <div className="bg-slate-200/60 rounded-xl aspect-video flex items-center justify-center overflow-hidden">
                          {selectedTicket.checkDamage?.foto_lokasi_gangguan_sebelum_perbaikan_url ? (
                            <span className="text-[11px] font-mono text-slate-500 p-2 break-all text-center">
                              {selectedTicket.checkDamage.foto_lokasi_gangguan_sebelum_perbaikan_url}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">Tidak ada foto</span>
                          )}
                        </div>
                      </div>

                      {/* OPM Sebelum */}
                      <div className="border border-slate-200 rounded-2xl p-3 bg-slate-50 space-y-2">
                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">3. OPM Sebelum Perbaikan</span>
                        <div className="bg-slate-200/60 rounded-xl aspect-video flex items-center justify-center overflow-hidden">
                          {selectedTicket.checkDamage?.foto_opm_sebelum_perbaikan_url ? (
                            <span className="text-[11px] font-mono text-slate-500 p-2 break-all text-center">
                              {selectedTicket.checkDamage.foto_opm_sebelum_perbaikan_url}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">Tidak ada foto</span>
                          )}
                        </div>
                      </div>

                      {/* Sesudah Perbaikan */}
                      <div className="border border-slate-200 rounded-2xl p-3 bg-slate-50 space-y-2">
                        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">4. Lokasi Sesudah Perbaikan</span>
                        <div className="bg-slate-200/60 rounded-xl aspect-video flex items-center justify-center overflow-hidden">
                          {selectedTicket.action?.foto_lokasi_gangguan_setelah_perbaikan_url ? (
                            <span className="text-[11px] font-mono text-slate-500 p-2 break-all text-center">
                              {selectedTicket.action.foto_lokasi_gangguan_setelah_perbaikan_url}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">Tidak ada foto</span>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="h-full min-h-[300px] flex flex-col items-center justify-center text-center text-slate-400 py-12">
                      <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
                        <Icon name="image" size={24} />
                      </div>
                      <p className="font-bold text-sm text-slate-700">Belum ada foto dokumentasi</p>
                      <p className="text-xs text-slate-400 mt-1 max-w-xs">Foto akan otomatis tampil setelah teknisi mengunggah dokumentasi visit.</p>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: TIMELINE / LOGS */}
              {modalActiveTab === 'timeline' && (
                <div className="space-y-4">
                  {selectedTicket.logs.length > 0 ? (
                    <div className="relative pl-6 space-y-6 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                      {selectedTicket.logs.map((log, idx) => (
                        <div key={log.id || idx} className="relative">
                          <div className="absolute -left-6 top-1 w-5 h-5 rounded-full bg-blue-600 border-4 border-white text-white flex items-center justify-center shadow-sm">
                            <span className="w-1.5 h-1.5 rounded-full bg-white"></span>
                          </div>
                          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                                {formatLogState(log.state)}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400 bg-white px-2 py-0.5 rounded-md border border-slate-200">
                                {formatDateTimeWib(log.created_at)}
                              </span>
                            </div>

                            {log.notes && (
                              <p className="text-slate-700 font-medium text-xs leading-relaxed whitespace-pre-wrap bg-white/80 p-2.5 rounded-xl border border-slate-100">
                                {log.notes}
                              </p>
                            )}

                            <div className="flex items-center gap-1.5 text-[10.5px] text-slate-500 font-medium pt-0.5">
                              <Icon name="user-check" size={12} className="text-slate-400 shrink-0" />
                              <span>Dicatat oleh: <strong className="text-slate-700">{formatLogActor(log)}</strong></span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="h-full min-h-[300px] flex flex-col items-center justify-center text-center text-slate-400 py-12">
                      <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
                        <Icon name="list" size={24} />
                      </div>
                      <p className="font-bold text-sm text-slate-700">Tidak ada riwayat log</p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-4 py-3 sm:p-4 border-t border-slate-100 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
              <div className="flex items-center justify-between sm:justify-start gap-2">
                <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10.5px] font-semibold bg-white border border-slate-200 text-slate-600 shadow-2xs">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                  Terhubung ke Partner API Starlite
                </span>
                <button
                  type="button"
                  onClick={() => handleCopyTicket(selectedTicket.id)}
                  className="text-[10.5px] font-medium text-slate-500 hover:text-slate-700 hover:bg-slate-100 px-2 py-1 rounded-md transition-colors flex items-center gap-1 cursor-pointer"
                  title={`ID Tiket: ${selectedTicket.id}`}
                >
                  <Icon name={copiedTicketId === selectedTicket.id ? "check" : "copy"} size={11} className={copiedTicketId === selectedTicket.id ? "text-emerald-500" : ""} />
                  <span>{copiedTicketId === selectedTicket.id ? "ID Tersalin!" : "Salin ID Tiket"}</span>
                </button>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                {!selectedTicket._isClosed && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setCancelError('');
                        setCancelTarget(selectedTicket);
                      }}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-xl font-bold text-xs transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Icon name="x-circle" size={13} />
                      <span>Batalkan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openReassignModal(selectedTicket)}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition-colors shadow-sm cursor-pointer whitespace-nowrap"
                    >
                      <Icon name="user-check" size={13} />
                      <span>{selectedTicket.teknisiName && selectedTicket.teknisiName !== '-' ? 'Alihkan IKR' : 'Tugaskan IKR'}</span>
                    </button>
                  </>
                )}
                <button
                  onClick={() => setSelectedTicket(null)}
                  className="flex-1 sm:flex-none px-4 sm:px-5 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl font-bold text-xs transition-colors shadow-sm cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        )}
      </MobileBottomSheet>

      {/* Toast Feedback */}
      {actionToast && ReactDOM.createPortal(
        <div className="fixed bottom-5 right-5 z-[100020] max-w-sm">
          <div className={`flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-xs font-semibold ${
            actionToast.type === 'success'
              ? 'bg-emerald-600 text-white border-emerald-500'
              : 'bg-rose-600 text-white border-rose-500'
          }`}>
            <Icon name={actionToast.type === 'success' ? 'check-circle' : 'alert-circle'} size={15} />
            <span>{actionToast.message}</span>
            <button
              type="button"
              onClick={() => setActionToast(null)}
              className="ml-2 opacity-80 hover:opacity-100 cursor-pointer"
            >
              <Icon name="x" size={13} />
            </button>
          </div>
        </div>,
        document.body
      )}

      {/* Modal Tugaskan / Alihkan Penugasan IKR */}
      <MobileBottomSheet
        isOpen={!!reassignTarget}
        onClose={() => !reassignSubmitting && setReassignTarget(null)}
        maxWidthClass="max-w-lg"
        desktopMaxHeightClass="sm:max-h-[90vh]"
        borderClass="border border-slate-200"
        zIndexClass="z-[100010]"
      >
        {reassignTarget && (
          <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600">
                  <Icon name="user-check" size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {reassignTarget.teknisiName && reassignTarget.teknisiName !== '-' ? 'Alihkan Penugasan IKR' : 'Tugaskan Teknisi IKR'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Tiket {reassignTarget.ticketNumber} · {reassignTarget.stationName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={reassignSubmitting}
                onClick={() => setReassignTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Icon name="x" size={16} />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">OLT / Host</span>
                  <span className="font-semibold text-slate-800">{reassignTarget.oltName || '-'}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">IKR Saat Ini</span>
                  <span className="font-semibold text-slate-800">
                    {reassignTarget.teknisiName && reassignTarget.teknisiName !== '-' ? reassignTarget.teknisiName : 'Belum Ditugaskan'}
                  </span>
                </div>
              </div>

              {/* Partner Selector */}
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                  Mitra IKR (Opsional Filter)
                </label>
                <select
                  value={selectedPartnerId}
                  onChange={(e) => handlePartnerChange(e.target.value)}
                  disabled={loadingPartners || reassignSubmitting}
                  className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-slate-800"
                >
                  <option value="">Semua Mitra IKR ({loadingPartners ? 'memuat...' : ikrPartners.length})</option>
                  {ikrPartners.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Technician Search & List */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Pilih Teknisi IKR *
                  </label>
                  <span className="text-[11px] text-slate-400">
                    {loadingTechs ? 'Memuat...' : `${filteredIkrTechs.length} teknisi`}
                  </span>
                </div>

                <div className="relative mb-2">
                  <Icon name="search" size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={ikrSearch}
                    onChange={(e) => setIkrSearch(e.target.value)}
                    placeholder="Cari nama teknisi IKR..."
                    disabled={reassignSubmitting}
                    className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-slate-800"
                  />
                </div>

                <div className="border border-slate-200 rounded-xl max-h-52 overflow-y-auto divide-y divide-slate-100 bg-white">
                  {loadingTechs ? (
                    <div className="p-4 text-center text-xs text-slate-400">Memuat daftar teknisi dari Partner API...</div>
                  ) : filteredIkrTechs.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-400">Tidak ada teknisi yang cocok.</div>
                  ) : (
                    filteredIkrTechs.map((tech) => {
                      const isSelected = String(selectedIkrId) === String(tech.id);
                      return (
                        <button
                          key={tech.id}
                          type="button"
                          disabled={reassignSubmitting}
                          onClick={() => {
                            setSelectedIkrId(String(tech.id));
                            setReassignError('');
                          }}
                          className={`w-full px-3.5 py-2.5 text-left text-xs flex items-center justify-between transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-blue-50 text-blue-700 font-semibold'
                              : 'hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <span className="truncate">{tech.name}</span>
                          {isSelected && <Icon name="check" size={14} className="text-blue-600 shrink-0" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {reassignError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
                  <Icon name="alert-circle" size={14} className="shrink-0" />
                  <span>{reassignError}</span>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={reassignSubmitting}
                onClick={() => setReassignTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200/70 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={reassignSubmitting || !selectedIkrId}
                onClick={handleSubmitReassign}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Icon name="send" size={13} />
                <span>
                  {reassignSubmitting
                    ? 'Mengirim...'
                    : (reassignTarget.teknisiName && reassignTarget.teknisiName !== '-' ? 'Alihkan Teknisi' : 'Kirim Penugasan')}
                </span>
              </button>
            </div>
          </div>
        )}
      </MobileBottomSheet>

      {/* Modal Konfirmasi Batalkan Tiket OSP */}
      <MobileBottomSheet
        isOpen={!!cancelTarget}
        onClose={() => !cancelSubmitting && setCancelTarget(null)}
        maxWidthClass="max-w-md"
        desktopMaxHeightClass="sm:max-h-[90vh]"
        borderClass="border border-slate-200"
        zIndexClass="z-[100015]"
      >
        {cancelTarget && (
          <div className="flex flex-col">
            <div className="p-5 space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center text-rose-600 shrink-0">
                  <Icon name="alert-triangle" size={19} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Batalkan Tiket Gangguan Massal?</h3>
                  <p className="text-xs text-slate-500">
                    Tiket <span className="font-semibold text-slate-700">{cancelTarget.ticketNumber}</span> ({cancelTarget.stationName}) akan dibatalkan langsung di Partner Starlite.
                  </p>
                </div>
              </div>

              {cancelError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
                  <Icon name="alert-circle" size={14} className="shrink-0" />
                  <span>{cancelError}</span>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={cancelSubmitting}
                onClick={() => setCancelTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200/70 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
              >
                Kembali
              </button>
              <button
                type="button"
                disabled={cancelSubmitting}
                onClick={handleConfirmCancelTicket}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition-colors shadow-sm cursor-pointer disabled:opacity-50"
              >
                <Icon name="x-circle" size={13} />
                <span>{cancelSubmitting ? 'Membatalkan...' : 'Ya, Batalkan Tiket'}</span>
              </button>
            </div>
          </div>
        )}
      </MobileBottomSheet>
    </div>
  );
}
