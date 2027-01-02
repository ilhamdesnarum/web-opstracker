import React, { useState, useEffect, useMemo, useDeferredValue } from 'react';
import ReactDOM from 'react-dom';
import Icon from './Icon';
import GangguanCalendarTable from './GangguanCalendarTable';
import GangguanAnalytics from './GangguanAnalytics';
import { supabase } from '../supabaseClient';
import { logActivity } from '../services/activityLogService';
import {
  toProperCase,
  standardizeDate,
  calculateTTR,
  compressImage,
  formatDirectImageUrl,
  getGoogleDriveThumbnailUrl,
  extractGoogleDriveFileId,
  normalizeStationName,
  isStationMatch
} from '../utils';
import { fetchPartnerVisits, reassignPartnerWorkOrder } from '../services/partnerVisitService';
import { fetchIkrPartnersForOsp, fetchIkrTechniciansForOsp } from '../services/ospTicketService';
import { getTodayWibDateString } from '../services/partnerBastService';
import { sendDispatchPushNotification } from '../services/pushNotificationService';
import { getCachedData } from '../utils/cacheManager';
import { deduplicateVisitData } from '../utils/supabaseParsers';
import {
  parseCoord,
  fetchLatestTechnicianLocations,
  enrichAndSortPetugasWithProximity,
  getNearestRecommendations
} from '../utils/technicianProximity.js';

export default function DataGangguanView({
  visitData,
  pelangganData = [],
  petugasList = [],
  woDispatchData = [],
  onRefresh,
  onLocalVisitUpdate,
  onPartnerVisitRefresh,
  onLocalWoDispatchAdd,
  onLocalWoDispatchUpdate,
  onLocalWoDispatchDelete
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const [statusFilter, setStatusFilter] = useState('');
  const [stationFilter, setStationFilter] = useState('');
  const [timeFilter, setTimeFilter] = useState('hari_ini');
  const [tipeVisitFilter, setTipeVisitFilter] = useState(''); // '' | 'PARTNER' | 'PROAKTIF'

  // EFEK PENANGKAP NAVIGASI RIWAYAT DARI MODAL INPUT VISIT
  useEffect(() => {
    const historyId = sessionStorage.getItem('otas_history_search');
    if (historyId) {
      setSearchTerm(historyId);
      setStatusFilter('DONE');
      setStationFilter('');
      setTimeFilter('');
      setTipeVisitFilter('');
      sessionStorage.removeItem('otas_history_search');
    }
  }, []);

  // STATE UNTUK CUSTOM DROPDOWN
  const [isStatusDropdownOpen, setIsStatusDropdownOpen] = useState(false);
  const [isStationDropdownOpen, setIsStationDropdownOpen] = useState(false);
  const [isTimeDropdownOpen, setIsTimeDropdownOpen] = useState(false);
  const [isTipeDropdownOpen, setIsTipeDropdownOpen] = useState(false);

  // ========== MAP PENUGASAN DARI ACTIVITY LOGS (FALLBACK DATA LAMA) ==========
  const [activityAssignedMap, setActivityAssignedMap] = useState(() => new Map());
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data: logs, error } = await supabase
          .from('activity_logs')
          .select('created_at, user_name, username, action, metadata')
          .in('action', ['TUGASKAN_WO_VISIT', 'BUAT_TIKET_GANGGUAN'])
          .order('created_at', { ascending: false })
          .limit(1000);
        if (error || !Array.isArray(logs) || cancelled) return;
        const map = new Map();
        logs.forEach((log) => {
          const actor = String(log.user_name || log.username || '').replace(/^@/, '').trim();
          if (!actor) return;
          const meta = log.metadata && typeof log.metadata === 'object' ? log.metadata : {};
          const rawId = meta.id_pelanggan || meta.idPelanggan || '';
          const id = String(rawId).trim().toUpperCase();
          if (!id) return;
          const tgl = standardizeDate(meta.tanggal_wo || log.created_at || '');
          // Logs urut terbaru -> simpan entry pertama yang ditemukan (prioritas TUGASKAN_WO_VISIT / terbaru)
          if (tgl && !map.has(`${id}_${tgl}`)) map.set(`${id}_${tgl}`, actor);
          if (!map.has(id)) map.set(id, actor);
        });
        if (!cancelled) setActivityAssignedMap(map);
      } catch (err) {
        console.warn('Gagal memuat log penugasan activity_logs:', err);
      }
    })();
    return () => { cancelled = true; };
  }, [visitData?.length]);

  // ========== STATE PARTNER VISIT INTEGRATION (WEB MITRA) ==========
  const [partnerVisits, setPartnerVisits] = useState([]);
  const [isPartnerLoading, setIsPartnerLoading] = useState(false);
  const [partnerLastSync, setPartnerLastSync] = useState(null);
  const [partnerError, setPartnerError] = useState(null);
  const [partnerFilterMode, setPartnerFilterMode] = useState('need_input'); // 'need_input' | 'open' | 'all'
  const [isPartnerCardCollapsed, setIsPartnerCardCollapsed] = useState(false);

  // ========== STATE PENUGASAN / ALIHKAN IKR KE WEB PARTNER ==========
  const [reassignVisitTarget, setReassignVisitTarget] = useState(null);
  const [ikrPartners, setIkrPartners] = useState([]);
  const [selectedPartnerId, setSelectedPartnerId] = useState('');
  const [loadingPartners, setLoadingPartners] = useState(false);
  const [ikrTechs, setIkrTechs] = useState([]);
  const [selectedIkrId, setSelectedIkrId] = useState('');
  const [ikrSearch, setIkrSearch] = useState('');
  const [loadingTechs, setLoadingTechs] = useState(false);
  const [reassignSubmitting, setReassignSubmitting] = useState(false);
  const [reassignError, setReassignError] = useState('');
  const [visitActionToast, setVisitActionToast] = useState(null);

  const loadTechsForPartnerVisit = async (partnerId, preferredIkrId = '') => {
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

  const openReassignVisitModal = async (partnerTicket) => {
    if (!partnerTicket) return;
    const initialPartnerId = partnerTicket.ikrPartnerId ? String(partnerTicket.ikrPartnerId) : '';
    const initialIkrId = partnerTicket.ikrId ? String(partnerTicket.ikrId) : '';

    setReassignVisitTarget(partnerTicket);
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
      if (!validPartner && partnerTicket.stationName) {
        const stLower = String(partnerTicket.stationName).trim().toLowerCase();
        const stAlias = stLower === 'semarang tawang' ? 'tawang' : stLower;
        const matchedPartner = partnerList.find((p) => {
          const pName = String(p.name || '').toLowerCase();
          return pName.includes(`st-${stAlias}`) || pName.includes(stAlias) || pName.includes(stLower);
        });
        if (matchedPartner) validPartner = String(matchedPartner.id);
      }
      setSelectedPartnerId(validPartner);
      await loadTechsForPartnerVisit(validPartner, initialIkrId);
    } catch (_err) {
      setIkrPartners([]);
      await loadTechsForPartnerVisit('', initialIkrId);
    } finally {
      setLoadingPartners(false);
    }
  };

  const handleVisitPartnerChange = async (nextPartnerId) => {
    setSelectedPartnerId(nextPartnerId);
    setSelectedIkrId('');
    setReassignError('');
    await loadTechsForPartnerVisit(nextPartnerId);
  };

  const filteredVisitIkrTechs = useMemo(() => {
    const q = ikrSearch.trim().toLowerCase();
    if (!q) return ikrTechs;
    return ikrTechs.filter((tech) => String(tech.name || '').toLowerCase().includes(q));
  }, [ikrTechs, ikrSearch]);

  const handleSubmitReassignVisit = async () => {
    if (!reassignVisitTarget || !selectedIkrId) {
      setReassignError('Pilih teknisi IKR terlebih dahulu.');
      return;
    }
    setReassignSubmitting(true);
    setReassignError('');
    try {
      await reassignPartnerWorkOrder(reassignVisitTarget.id, selectedIkrId);
      const chosenTech = ikrTechs.find((t) => String(t.id) === String(selectedIkrId));
      const techName = chosenTech?.name || selectedIkrId;
      const isReassign = Boolean(reassignVisitTarget.teknisiName && reassignVisitTarget.teknisiName !== '-');

      logActivity?.({
        module: 'Data Gangguan',
        action: isReassign ? 'VISIT_REASSIGN_IKR' : 'VISIT_ASSIGN_IKR',
        targetId: reassignVisitTarget.ticketNumber || reassignVisitTarget.id,
        description: `${isReassign ? 'Alihkan' : 'Tugaskan'} WO Visit ${reassignVisitTarget.ticketNumber} (${reassignVisitTarget.customerId || '-'} - ${reassignVisitTarget.customerName || '-'}) ke IKR ${techName}`
      });

      setVisitActionToast({
        type: 'success',
        message: `WO ${reassignVisitTarget.ticketNumber} berhasil ditugaskan ke ${techName}.`
      });
      setReassignVisitTarget(null);
      await loadPartnerVisits();
    } catch (err) {
      setReassignError(err?.message || 'Gagal menugaskan teknisi IKR.');
    } finally {
      setReassignSubmitting(false);
    }
  };

  useEffect(() => {
    if (!visitActionToast) return;
    const timer = setTimeout(() => setVisitActionToast(null), 5000);
    return () => clearTimeout(timer);
  }, [visitActionToast]);

  useEffect(() => {
    if (!reassignVisitTarget) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !reassignSubmitting) {
        setReassignVisitTarget(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [reassignVisitTarget, reassignSubmitting]);

  const loadPartnerVisits = async () => {
    setIsPartnerLoading(true);
    setPartnerError(null);
    try {
      const res = await fetchPartnerVisits();
      if (res && res.success) {
        const partnerList = res.data || [];
        setPartnerVisits(partnerList);
        setPartnerLastSync(res.lastSync || new Date());
        if (typeof onPartnerVisitRefresh === 'function') onPartnerVisitRefresh();

        // REKONSILIASI OTOMATIS: Update no_wo dan tipe_visit di Supabase jika ada tiket pelanggan yang terbit WO di Web Partner
        if (partnerList.length > 0 && Array.isArray(visitData)) {
          partnerList.forEach(async (pt) => {
            const pId = String(pt.customerId || '').trim().toUpperCase();
            const normPId = pId.replace(/O/g, '0');
            const pName = String(pt.customerName || '').trim().toLowerCase();
            if ((!pId && !pName) || !pt.ticketNumber) return;

            const ptDate = pt.dateFormatted || standardizeDate(pt.createdAt || '');
            const targetVisits = visitData.filter(v => {
              const vId = String(v.idPelanggan || '').trim().toUpperCase();
              const vNormId = vId.replace(/O/g, '0');
              const vName = String(v.namaPelanggan || '').trim().toLowerCase();
              const isMatch = (pId && (vId === pId || vNormId === normPId)) || (pName && pName !== 'tanpa nama' && vName === pName);
              const vStatus = String(v.status || '').toUpperCase();
              const isOpenVisit = !['DONE', 'SELESAI', 'CLOSED', 'CLOSE'].includes(vStatus);
              const vDate = standardizeDate(v.timestamp || '');
              const isSameDay = Boolean(vDate && ptDate && vDate === ptDate);
              const needsUpdate = (!v.noWo && !v.no_wo) && (isOpenVisit || isSameDay);
              return isMatch && needsUpdate;
            });

            for (const targetVisit of targetVisits) {
              if (targetVisit && targetVisit.id) {
                try {
                  await supabase.from('log_visit')
                    .update({ no_wo: pt.ticketNumber, tipe_visit: pt.tipeVisitCode || 'WO_VISIT' })
                    .eq('id', targetVisit.id);
                } catch (_e) { }
              }
            }
          });
        }
      } else {
        setPartnerError(res?.error || 'Gagal memuat data dari Partner API');
      }
    } catch (err) {
      setPartnerError(err.message || 'Terjadi kesalahan jaringan');
    } finally {
      setIsPartnerLoading(false);
    }
  };

  useEffect(() => {
    loadPartnerVisits();
  }, []);

  const todayWib = useMemo(() => getTodayWibDateString(), []);

  // Pre-index pelangganData ke Map O(1) terpisah agar tidak dibuat ulang tiap kali visit berubah
  const customerMap = useMemo(() => {
    const map = new Map();
    if (!pelangganData || !Array.isArray(pelangganData)) return map;
    for (let i = 0; i < pelangganData.length; i++) {
      const p = pelangganData[i];
      if (p && p.idPelanggan) {
        map.set(String(p.idPelanggan).trim().toUpperCase(), p);
      }
    }
    return map;
  }, [pelangganData]);

  // Pre-index visitData untuk pengecekan tiket partner O(1) instan
  const opsTrackerVisitMap = useMemo(() => {
    const map = new Map();
    if (!visitData || !Array.isArray(visitData)) return map;
    for (let i = 0; i < visitData.length; i++) {
      const v = visitData[i];
      if (!v) continue;
      const vCustId = String(v.idPelanggan || '').trim().toLowerCase();
      if (!vCustId) continue;
      let entry = map.get(vCustId);
      if (!entry) {
        entry = { hasOpen: false, dates: new Set() };
        map.set(vCustId, entry);
      }
      const isDone = ['DONE', 'SELESAI', 'CLOSED', 'CLOSE'].includes(String(v.status || '').toUpperCase());
      if (!isDone) entry.hasOpen = true;
      if (v.timestamp) {
        const vDate = standardizeDate(v.timestamp);
        if (vDate) entry.dates.add(vDate);
      }
    }
    return map;
  }, [visitData]);

  // Cek apakah tiket pelanggan ini sudah tercatat di OpsTracker (O(1) lookup)
  const isTicketAlreadyInOpsTracker = (partnerTicket) => {
    const custId = String(partnerTicket.customerId || '').trim().toLowerCase();
    if (!custId) return false;
    const entry = opsTrackerVisitMap.get(custId);
    if (!entry) return false;
    if (entry.hasOpen) return true;
    const ticketDate = partnerTicket.dateFormatted || '';
    if (ticketDate && entry.dates.has(ticketDate)) return true;
    if (entry.dates.has(todayWib)) return true;
    return false;
  };

  // Handler pemicu otomatis form input tiket baru
  const handleTriggerNewTicketFromPartner = (partnerTicket) => {
    const custId = String(partnerTicket.customerId || '').trim();

    // 1. Cari pelanggan di database lokal via customerMap O(1)
    const normCustId = custId.toUpperCase();
    const matchedCust = customerMap.get(normCustId) || customerMap.get(normCustId.replace(/O/g, '0'));

    if (matchedCust) {
      setNewTicketSelectedPelanggan(matchedCust);
    } else {
      setNewTicketSelectedPelanggan({
        idPelanggan: custId,
        namaPelanggan: partnerTicket.customerName,
        stasiun: partnerTicket.stationName,
        odpAktual: partnerTicket.odp,
        telepon: partnerTicket.customerPhone,
        alamat: partnerTicket.customerAddress
      });
    }

    // 2. Mapping jenis keluhan (termasuk Rebinding ONT & Ganti / Replacement ONT)
    let matchedKeluhan = 'Tindak Lanjut Visit Teknisi';
    const rawCategory = (
      (partnerTicket.problemCategory || '') + ' ' +
      (partnerTicket.subProblemCategory || '') + ' ' +
      (partnerTicket.problemDescription || '') + ' ' +
      (partnerTicket.notes || '')
    ).toLowerCase();

    if (partnerTicket.taskType === 'rebinding' || rawCategory.includes('rebinding') || rawCategory.includes('binding ulang')) {
      matchedKeluhan = 'Binding Ulang ONT';
    } else if (partnerTicket.taskType === 'reinstallation' || rawCategory.includes('reinstallation') || rawCategory.includes('replacement') || rawCategory.includes('ganti ont')) {
      matchedKeluhan = 'Ganti / Replacement ONT';
    } else if (rawCategory.includes('los') || rawCategory.includes('merah')) {
      matchedKeluhan = 'Modem LOS / Nyala Merah';
    } else if (rawCategory.includes('mati') || rawCategory.includes('no internet') || rawCategory.includes('tidak ada internet')) {
      matchedKeluhan = 'Tidak Ada Internet';
    } else if (rawCategory.includes('putus-putus') || rawCategory.includes('lambat') || rawCategory.includes('slow')) {
      matchedKeluhan = 'Koneksi Putus-Putus / Lambat';
    } else if (rawCategory.includes('kabel') || rawCategory.includes('jatuh')) {
      matchedKeluhan = 'Kabel Putus / Jatuh';
    } else if (rawCategory.includes('modem rusak') || rawCategory.includes('perangkat')) {
      matchedKeluhan = 'Perangkat Mati / Modem Rusak';
    }

    setNewTicketKeluhan(matchedKeluhan);

    // 3. Isi deskripsi / catatan dengan keluhan dari Partner (misal 'Internet Mati')
    let cleanProblem = '';
    if (partnerTicket.problemCategory) {
      cleanProblem = String(partnerTicket.problemCategory).replace(/^\d+[\.\-\s]*/, '').trim();
    }
    if (!cleanProblem && partnerTicket.notes) {
      cleanProblem = String(partnerTicket.notes).trim();
    }
    if (!cleanProblem && partnerTicket.problemDescription) {
      cleanProblem = String(partnerTicket.problemDescription).trim();
    }
    if (!cleanProblem) {
      cleanProblem = matchedKeluhan || 'Internet Mati';
    }

    setNewTicketCatatan(cleanProblem);

    // 4. Tugaskan teknisi hanya jika di Web Partner sudah ada teknisi lapangan spesifik
    const fieldTechName = (partnerTicket.teknisiName && partnerTicket.teknisiName !== '-')
      ? String(partnerTicket.teknisiName).trim()
      : '';

    if (fieldTechName) {
      const candidate = fieldTechName.toLowerCase();
      const matchedPtg = (petugasList || []).find(ptg => {
        const ptgNama = String(ptg.nama || '').trim().toLowerCase();
        if (ptgNama.length < 3 || ptgNama === 'ba') return false;
        return candidate.includes(ptgNama) || ptgNama.includes(candidate);
      });
      if (matchedPtg) {
        setNewTicketPetugas(matchedPtg.nama || matchedPtg.username);
      } else {
        setNewTicketPetugas(fieldTechName);
      }
    } else {
      // Belum ada teknisi lapangan di partner -> biarkan kosong agar operator memilih sendiri
      setNewTicketPetugas('');
    }

    setNewTicketPetugasSearch('');
    setNewTicketSearch('');
    setNewTicketNoWo(partnerTicket.ticketNumber || '');
    setNewTicketTipeVisit(partnerTicket.tipeVisitCode || 'WO_VISIT');
    setNewTicketPartnerVisit(partnerTicket);
    setSelectedNewTicketStarliteIkrId(partnerTicket.ikrId ? String(partnerTicket.ikrId) : '');
    setShowManualVisitStarlitePicker(false);
    preloadStarliteVisitLists(partnerTicket);
    setNewTicketIsKeluhanOpen(false);
    setNewTicketIsPetugasOpen(false);
    setNewTicketError('');
    setShowNewTicketModal(true);
  };

  // Filter list yang memenuhi kriteria tampilan WO Visit Open:
  // 1. Tiket OPEN dari rentang H-2 s/d Hari Ini (tetap dimonitor jika belum selesai)
  // 2. Tiket SELESAI HANYA yang selesai pada Hari Ini saja
  const validPartnerVisits = useMemo(() => {
    const list = partnerVisits || [];
    return list.filter(t => {
      if (t.isOpen) {
        // Tiket open dari H-2, H-1, maupun Hari Ini semuanya ditampilkan
        return true;
      }
      if (t.isDone) {
        // Tiket selesai HANYA jika selesai pada hari ini
        const doneDate = t.doneDateFormatted || t.dateFormatted || '';
        return doneDate === todayWib;
      }
      return false;
    });
  }, [partnerVisits, todayWib]);

  const partnerStats = useMemo(() => {
    const list = validPartnerVisits || [];
    const openTickets = [];
    let needInputCount = 0;
    let doneTodayCount = 0;
    let recordedCount = 0;

    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (t.isOpen) {
        openTickets.push(t);
        if (isTicketAlreadyInOpsTracker(t)) {
          recordedCount++;
        } else {
          needInputCount++;
        }
      }
      if (t.isDone) {
        doneTodayCount++;
      }
    }
    return { total: list.length, openTickets, needInputCount, recordedCount, doneTodayCount };
  }, [validPartnerVisits, opsTrackerVisitMap, todayWib]);

  const displayedPartnerVisits = useMemo(() => {
    const list = validPartnerVisits || [];
    if (partnerFilterMode === 'need_input') {
      return list.filter(t => t.isOpen && !isTicketAlreadyInOpsTracker(t));
    }
    if (partnerFilterMode === 'open') {
      return list.filter(t => t.isOpen);
    }
    // Tab 'all' -> menampilkan seluruh list valid (semua tiket open H-2 s/d hari ini + selesai hari ini saja)
    return list;
  }, [validPartnerVisits, partnerFilterMode, opsTrackerVisitMap, todayWib]);

  // Pagination State for Data Gangguan
  const [currentPageVisit, setCurrentPageVisit] = useState(1);
  const ITEMS_PER_PAGE_VISIT = 10;

  // STATE UNTUK MODAL SELESAI & HAPUS
  const [isResolving, setIsResolving] = useState(false);
  const [resolveTarget, setResolveTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const [resolveTindakan, setResolveTindakan] = useState('');
  const [resolveMaterial, setResolveMaterial] = useState('');
  const [resolveError, setResolveError] = useState('');
  const [selectedEvidenceModal, setSelectedEvidenceModal] = useState(null);
  const setSelectedEvidenceUrl = (val) => {
    if (!val) {
      setSelectedEvidenceModal(null);
    } else if (typeof val === 'string') {
      setSelectedEvidenceModal({ url: val, type: 'laporan' });
    } else {
      setSelectedEvidenceModal(val);
    }
  };

  // ========== STATE MODAL INPUT TIKET BARU ==========
  const [showNewTicketModal, setShowNewTicketModal] = useState(false);
  const [newTicketSearch, setNewTicketSearch] = useState('');
  const deferredNewTicketSearch = useDeferredValue(newTicketSearch);
  const [newTicketSelectedPelanggan, setNewTicketSelectedPelanggan] = useState(null);
  const [newTicketKeluhan, setNewTicketKeluhan] = useState('');
  const [newTicketCatatan, setNewTicketCatatan] = useState('');
  const [newTicketPetugas, setNewTicketPetugas] = useState('');
  const [newTicketPetugasSearch, setNewTicketPetugasSearch] = useState('');
  const [newTicketNoWo, setNewTicketNoWo] = useState('');
  const [newTicketTipeVisit, setNewTicketTipeVisit] = useState('PROAKTIF');
  const [newTicketIsKeluhanOpen, setNewTicketIsKeluhanOpen] = useState(false);
  const [newTicketIsPetugasOpen, setNewTicketIsPetugasOpen] = useState(false);
  const [newTicketIsSaving, setNewTicketIsSaving] = useState(false);
  const [newTicketError, setNewTicketError] = useState('');
  const [newTicketSuccess, setNewTicketSuccess] = useState(false);

  // Unified Starlite WO + list_petugas state untuk Modal Input Tiket Baru (Partner Visit)
  const [masterPetugasList, setMasterPetugasList] = useState([]);
  const [techLocationsIndex, setTechLocationsIndex] = useState({ byId: new Map(), byName: new Map(), byNick: new Map(), list: [] });
  const [isLoadingTechLoc, setIsLoadingTechLoc] = useState(false);
  const [newTicketPetugasSortMode, setNewTicketPetugasSortMode] = useState('nearest');
  const [newTicketPartnerVisit, setNewTicketPartnerVisit] = useState(null);
  const [selectedNewTicketStarliteIkrId, setSelectedNewTicketStarliteIkrId] = useState('');
  const [showManualVisitStarlitePicker, setShowManualVisitStarlitePicker] = useState(false);
  const [allVisitStarliteTechs, setAllVisitStarliteTechs] = useState([]);

  const refreshNewTicketTechLocations = async () => {
    setIsLoadingTechLoc(true);
    try {
      const idx = await fetchLatestTechnicianLocations(supabase);
      setTechLocationsIndex(idx);
    } finally {
      setIsLoadingTechLoc(false);
    }
  };

  useEffect(() => {
    if (showNewTicketModal) {
      refreshNewTicketTechLocations();
    }
  }, [showNewTicketModal]);

  useEffect(() => {
    let active = true;
    supabase
      .from('list_petugas')
      .select('*')
      .order('full_name', { ascending: true })
      .then(({ data: dbMaster, error }) => {
        if (!active || error || !Array.isArray(dbMaster)) return;
        const parsed = dbMaster
          .filter((r) => !r.status || String(r.status).toLowerCase() === 'aktif')
          .map((r) => ({
            id: r.id,
            nama: r.full_name || r.nick_name || '',
            nickName: r.nick_name || '',
            nik: r.nik || '',
            role: r.role || '',
            stasiun: r.area_kerja || '',
            akunIkr: r.akun_ikr || '',
            partnerIkrId: r.partner_ikr_id || '',
            username: r.akun_ikr || r.nick_name || ''
          }));
        setMasterPetugasList(parsed);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const preloadStarliteVisitLists = async (partnerTicket) => {
    try {
      const [partners, allTechs] = await Promise.all([
        ikrPartners.length > 0 ? Promise.resolve(ikrPartners) : fetchIkrPartnersForOsp().catch(() => []),
        allVisitStarliteTechs.length > 0 ? Promise.resolve(allVisitStarliteTechs) : fetchIkrTechniciansForOsp('').catch(() => [])
      ]);
      const partnerList = Array.isArray(partners) ? partners : [];
      if (ikrPartners.length === 0 && partnerList.length > 0) setIkrPartners(partnerList);
      const techList = Array.isArray(allTechs) ? allTechs : [];
      if (allVisitStarliteTechs.length === 0 && techList.length > 0) setAllVisitStarliteTechs(techList);

      let validPartner = partnerTicket?.ikrPartnerId && partnerList.some((p) => String(p.id) === String(partnerTicket.ikrPartnerId))
        ? String(partnerTicket.ikrPartnerId)
        : '';
      if (!validPartner && partnerTicket?.stationName) {
        const stLower = String(partnerTicket.stationName).trim().toLowerCase();
        const stAlias = stLower === 'semarang tawang' ? 'tawang' : stLower;
        const matchedPartner = partnerList.find((p) => {
          const pName = String(p.name || '').toLowerCase();
          return pName.includes(`st-${stAlias}`) || pName.includes(stAlias) || pName.includes(stLower);
        });
        if (matchedPartner) validPartner = String(matchedPartner.id);
      }
      setSelectedPartnerId(validPartner);
      if (validPartner) {
        await loadTechsForPartnerVisit(validPartner, partnerTicket?.ikrId ? String(partnerTicket.ikrId) : '');
      }
    } catch (_e) {}
  };

  // Evidence Foto Upload di Modal Input Tiket Baru
  const [newTicketEvidenceFile, setNewTicketEvidenceFile] = useState(null);
  const [newTicketEvidencePreview, setNewTicketEvidencePreview] = useState('');
  const [newTicketIsCompressing, setNewTicketIsCompressing] = useState(false);
  const [newTicketIsDragging, setNewTicketIsDragging] = useState(false);
  const newTicketFileInputRef = React.useRef(null);

  const processNewTicketEvidenceFile = async (file, defaultName = 'evidence-foto.jpg') => {
    if (!file) return;
    if (!file.type || !file.type.startsWith('image/')) {
      setNewTicketError('Format file tidak didukung. Harap pilih gambar (JPG, PNG, WEBP).');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setNewTicketError('Ukuran foto maksimal 25 MB.');
      return;
    }
    setNewTicketIsCompressing(true);
    setNewTicketError('');
    try {
      const namedFile = file.name ? file : new File([file], defaultName, { type: file.type || 'image/png' });
      const compressed = await compressImage(namedFile, { maxWidth: 1600, maxHeight: 1600, quality: 0.82 });
      setNewTicketEvidenceFile(compressed);
      if (newTicketEvidencePreview && newTicketEvidencePreview.startsWith('blob:')) {
        URL.revokeObjectURL(newTicketEvidencePreview);
      }
      setNewTicketEvidencePreview(URL.createObjectURL(compressed));
    } catch (err) {
      setNewTicketEvidenceFile(file);
      setNewTicketEvidencePreview(URL.createObjectURL(file));
    } finally {
      setNewTicketIsCompressing(false);
    }
  };

  const handleNewTicketEvidenceChange = (e) => {
    const file = e.target?.files?.[0];
    if (file) processNewTicketEvidenceFile(file, file.name);
  };

  const handleNewTicketEvidenceDrop = (e) => {
    e.preventDefault();
    setNewTicketIsDragging(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) processNewTicketEvidenceFile(file, file.name);
  };

  // Listener Paste Gambar Langsung dari Clipboard saat modal input tiket aktif (Screenshot WA Web, Win+Shift+S)
  useEffect(() => {
    if (!showNewTicketModal) return;

    const handlePaste = (e) => {
      const items = e.clipboardData?.items;
      if (!items || !items.length) return;

      for (let i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.startsWith('image/')) {
          const file = items[i].getAsFile();
          if (file) {
            e.preventDefault();
            const nowStr = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
            const fileName = `screenshot-wa-${nowStr}.png`;
            processNewTicketEvidenceFile(file, fileName);
            setNewTicketError('');
            break;
          }
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('paste', handlePaste);
    };
  }, [showNewTicketModal, newTicketEvidencePreview]);

  const handleNewTicketEvidenceRemove = () => {
    if (newTicketEvidencePreview && newTicketEvidencePreview.startsWith('blob:')) {
      URL.revokeObjectURL(newTicketEvidencePreview);
    }
    setNewTicketEvidenceFile(null);
    setNewTicketEvidencePreview('');
    if (newTicketFileInputRef.current) {
      newTicketFileInputRef.current.value = '';
    }
  };

  const keluhanOptions = [
    "Modem LOS / Nyala Merah",
    "Tidak Ada Internet",
    "Koneksi Putus-Putus / Lambat",
    "Kabel Putus / Jatuh",
    "Perangkat Mati / Modem Rusak",
    "Ganti / Replacement ONT",
    "Binding Ulang ONT",
    "Tindak Lanjut Visit Teknisi",
    "Lainnya"
  ];

  const filteredPelangganSuggestions = useMemo(() => {
    const q = deferredNewTicketSearch.trim().toLowerCase();
    if (!q || q.length < 2 || !pelangganData) return [];
    const results = [];
    for (let i = 0; i < pelangganData.length; i++) {
      const p = pelangganData[i];
      if (!p) continue;
      const stAkt = String(p.statusAktivasi || p.status_aktivasi || '').trim().toUpperCase();
      const stIkr = String(p.statusIkr || p.status_ikr || '').trim().toUpperCase();
      const stPart = String(p.statusPartner || p.status_partner || '').trim().toUpperCase();
      const combined = `${stAkt} ${stIkr} ${stPart}`;

      // Hanya izinkan 3 status: Aktif, Isolir / Suspend, dan Ready to Dismantle
      const isAlreadyDismantled = stAkt === 'DISMANTLED' || stPart === 'DISMANTLED';
      const isKendalaOrCancel =
        combined.includes('KENDALA') ||
        combined.includes('CANCEL') ||
        combined.includes('BATAL');
      const isAktif =
        stAkt === 'AKTIF' ||
        stAkt === 'ACTIVE' ||
        stIkr === 'AKTIF' ||
        stIkr === 'ACTIVE' ||
        stPart === 'AKTIF' ||
        stPart === 'ACTIVE';
      const isSuspendOrIsolir =
        combined.includes('SUSPEND') ||
        combined.includes('ISOLIR');
      const isReadyDismantle =
        (combined.includes('READY') && combined.includes('DISMANTLE')) ||
        combined.includes('DISMANTLING');

      if (isAlreadyDismantled || isKendalaOrCancel || !(isAktif || isSuspendOrIsolir || isReadyDismantle)) {
        continue;
      }

      const idMatch = p.idPelanggan && String(p.idPelanggan).toLowerCase().includes(q);
      const nameMatch = p.namaPelanggan && String(p.namaPelanggan).toLowerCase().includes(q);
      if (idMatch || nameMatch) {
        results.push(p);
        if (results.length >= 8) break; // Early exit once 8 matches found!
      }
    }
    return results;
  }, [deferredNewTicketSearch, pelangganData]);

  const newTicketHasCustomerCoords = useMemo(() => {
    return parseCoord(newTicketSelectedPelanggan?.latitude) !== null && parseCoord(newTicketSelectedPelanggan?.longitude) !== null;
  }, [newTicketSelectedPelanggan?.latitude, newTicketSelectedPelanggan?.longitude]);

  const effectiveNewTicketPetugasList = useMemo(() => {
    const baseList = masterPetugasList.length > 0 ? masterPetugasList : (petugasList || []);
    const custStation = String(newTicketSelectedPelanggan?.stasiun || newTicketPartnerVisit?.stationName || '').trim();
    return enrichAndSortPetugasWithProximity(baseList, techLocationsIndex, {
      custLat: newTicketSelectedPelanggan?.latitude,
      custLng: newTicketSelectedPelanggan?.longitude,
      custStation,
      sortMode: newTicketHasCustomerCoords ? newTicketPetugasSortMode : 'station',
      isStationMatchFn: isStationMatch
    });
  }, [masterPetugasList, petugasList, techLocationsIndex, newTicketSelectedPelanggan?.latitude, newTicketSelectedPelanggan?.longitude, newTicketSelectedPelanggan?.stasiun, newTicketPartnerVisit?.stationName, newTicketHasCustomerCoords, newTicketPetugasSortMode]);

  const newTicketNearestRecommendations = useMemo(() => {
    if (!newTicketHasCustomerCoords) return [];
    return getNearestRecommendations(effectiveNewTicketPetugasList, { limit: 3, maxMeters: 30000 });
  }, [newTicketHasCustomerCoords, effectiveNewTicketPetugasList]);

  const selectedNewTicketPetugasObj = useMemo(() => {
    if (!newTicketPetugas) return null;
    const q = String(newTicketPetugas).trim().toLowerCase();
    return effectiveNewTicketPetugasList.find((p) =>
      String(p.nama || '').trim().toLowerCase() === q ||
      String(p.akunIkr || '').trim().toLowerCase() === q
    ) || null;
  }, [newTicketPetugas, effectiveNewTicketPetugasList]);

  const filteredPetugasList = useMemo(() => {
    if (!newTicketPetugasSearch.trim()) return effectiveNewTicketPetugasList;
    const q = newTicketPetugasSearch.toLowerCase();
    return effectiveNewTicketPetugasList.filter(ptg =>
      String(ptg.nama || '').toLowerCase().includes(q) ||
      String(ptg.username || '').toLowerCase().includes(q) ||
      String(ptg.stasiun || '').toLowerCase().includes(q) ||
      String(ptg.akunIkr || '').toLowerCase().includes(q) ||
      String(ptg.role || '').toLowerCase().includes(q)
    );
  }, [newTicketPetugasSearch, effectiveNewTicketPetugasList]);

  const selectedNewTicketMasterPetugas = useMemo(() => {
    if (!newTicketPetugas || !newTicketPartnerVisit || masterPetugasList.length === 0) return null;
    const q = String(newTicketPetugas).trim().toLowerCase();
    return masterPetugasList.find((p) =>
      String(p.nama || '').trim().toLowerCase() === q ||
      String(p.akunIkr || '').trim().toLowerCase() === q
    ) || null;
  }, [newTicketPetugas, newTicketPartnerVisit, masterPetugasList]);

  useEffect(() => {
    if (!newTicketPartnerVisit?.id || !newTicketPartnerVisit?.isOpen) return;
    if (!newTicketPetugas) {
      setSelectedNewTicketStarliteIkrId(newTicketPartnerVisit.ikrId ? String(newTicketPartnerVisit.ikrId) : '');
      return;
    }
    if (selectedNewTicketMasterPetugas?.partnerIkrId) {
      setSelectedNewTicketStarliteIkrId(String(selectedNewTicketMasterPetugas.partnerIkrId));
      return;
    }
    const pool = [...ikrTechs, ...allVisitStarliteTechs];
    if (pool.length === 0) return;
    const q = String(selectedNewTicketMasterPetugas?.akunIkr || newTicketPetugas).trim().toLowerCase();
    const exact = pool.find((t) => String(t.name || '').trim().toLowerCase() === q);
    if (exact) {
      setSelectedNewTicketStarliteIkrId(String(exact.id));
    }
  }, [newTicketPetugas, selectedNewTicketMasterPetugas, newTicketPartnerVisit, ikrTechs, allVisitStarliteTechs]);

  const selectedNewTicketStarliteIkrName = useMemo(() => {
    if (!selectedNewTicketStarliteIkrId) return '';
    if (selectedNewTicketMasterPetugas?.akunIkr && String(selectedNewTicketMasterPetugas.partnerIkrId || '') === String(selectedNewTicketStarliteIkrId)) {
      return selectedNewTicketMasterPetugas.akunIkr;
    }
    const found = [...ikrTechs, ...allVisitStarliteTechs].find((t) => String(t.id) === String(selectedNewTicketStarliteIkrId));
    return found?.name || newTicketPartnerVisit?.teknisiName || '';
  }, [selectedNewTicketStarliteIkrId, selectedNewTicketMasterPetugas, ikrTechs, allVisitStarliteTechs, newTicketPartnerVisit]);

  const resetNewTicketModal = () => {
    setNewTicketSearch('');
    setNewTicketSelectedPelanggan(null);
    setNewTicketKeluhan('');
    setNewTicketCatatan('');
    setNewTicketPetugas('');
    setNewTicketPetugasSearch('');
    setNewTicketNoWo('');
    setNewTicketTipeVisit('PROAKTIF');
    setNewTicketPartnerVisit(null);
    setSelectedNewTicketStarliteIkrId('');
    setShowManualVisitStarlitePicker(false);
    setNewTicketIsKeluhanOpen(false);
    setNewTicketIsPetugasOpen(false);
    setNewTicketIsSaving(false);
    setNewTicketError('');
    setNewTicketSuccess(false);
    if (newTicketEvidencePreview && newTicketEvidencePreview.startsWith('blob:')) {
      URL.revokeObjectURL(newTicketEvidencePreview);
    }
    setNewTicketEvidenceFile(null);
    setNewTicketEvidencePreview('');
    if (newTicketFileInputRef.current) {
      newTicketFileInputRef.current.value = '';
    }
  };

  const handleNewTicketSubmit = async () => {
    if (newTicketIsSaving) return;
    if (!newTicketSelectedPelanggan) { setNewTicketError('Pilih pelanggan terlebih dahulu!'); return; }
    if (!newTicketKeluhan) { setNewTicketError('Keluhan pelanggan wajib dipilih!'); return; }
    if (!newTicketCatatan.trim()) { setNewTicketError('Deskripsi / catatan wajib diisi!'); return; }
    const cleanNoWo = String(newTicketNoWo || '').trim();
    const cleanTipeVisit = newTicketTipeVisit || (cleanNoWo ? 'WO_VISIT' : 'PROAKTIF');
    const p = newTicketSelectedPelanggan;

    // Evidence foto HANYA wajib untuk tiket mandiri (WO Proaktif) dari laporan chat WA pelanggan.
    // Untuk tiket WO Partner dari Portal Mitra, evidence TIDAK diwajibkan karena data otomatis dari mitra.
    if (!cleanNoWo && !newTicketEvidenceFile && !newTicketEvidencePreview) {
      setNewTicketError('Evidence foto laporan pelanggan wajib diunggah!');
      return;
    }

    // PROTEKTOR 1: Cek apakah nomor WO sudah terdaftar sebelumnya
    if (cleanNoWo) {
      const isWoExist = (visitData || []).some(v => (v.noWo === cleanNoWo || v.no_wo === cleanNoWo));
      if (isWoExist) {
        setNewTicketError(`Nomor WO "${cleanNoWo}" sudah pernah tercatat di OpsTracker!`);
        return;
      }
    }

    // PROTEKTOR 2: Cek apakah pelanggan masih memiliki tiket visit OPEN yang belum selesai
    const activeOpenTicket = (visitData || []).find(v =>
      String(v.idPelanggan).trim().toUpperCase() === String(p.idPelanggan).trim().toUpperCase() &&
      !['DONE', 'SELESAI', 'CLOSED', 'CLOSE'].includes(String(v.status || '').toUpperCase())
    );
    if (activeOpenTicket) {
      setNewTicketError(`Pelanggan ${p.idPelanggan} (${p.namaPelanggan}) masih memiliki tiket visit aktif (OPEN) yang belum selesai!`);
      return;
    }

    setNewTicketIsSaving(true);
    setNewTicketError('');

    let usernamePetugas = String(newTicketPetugas || '').replace(/^@+/, '').trim();
    const listTeknisi = masterPetugasList.length > 0
      ? masterPetugasList
      : ((petugasList && petugasList.length > 0) ? petugasList : (getCachedData('otas_teknisi_cache') || []));
    if (usernamePetugas && listTeknisi.length > 0) {
      const qTech = usernamePetugas.toLowerCase();
      const tk = listTeknisi.find(t =>
        String(t.nama || t.full_name || '').trim().toLowerCase() === qTech ||
        String(t.username || '').replace(/^@+/, '').trim().toLowerCase() === qTech ||
        String(t.nickName || t.nick_name || '').trim().toLowerCase() === qTech ||
        String(t.akunIkr || t.akun_ikr || '').trim().toLowerCase() === qTech
      );
      if (tk && (tk.nama || tk.full_name)) {
        usernamePetugas = String(tk.nama || tk.full_name).replace(/^@+/, '').trim();
      }
    }

    const now = new Date();
    const localTimestamp = now.getFullYear() + '-' +
      String(now.getMonth() + 1).padStart(2, '0') + '-' +
      String(now.getDate()).padStart(2, '0') + ' ' +
      String(now.getHours()).padStart(2, '0') + ':' +
      String(now.getMinutes()).padStart(2, '0') + ':' +
      String(now.getSeconds()).padStart(2, '0');

    // Upload foto evidence ke Supabase Storage (bucket evidence_laporan) jika ada
    let uploadedEvidence = '';
    if (newTicketEvidenceFile) {
      try {
        const ext = newTicketEvidenceFile.name ? (newTicketEvidenceFile.name.split('.').pop() || 'jpg').toLowerCase() : 'jpg';
        const cleanId = String(p.idPelanggan || 'cust').replace(/[^a-zA-Z0-9_-]/g, '_');
        const fileName = `${cleanId}_${Date.now()}.${ext}`;
        const storagePath = fileName;

        const { error: upErr } = await supabase.storage
          .from('evidence_laporan')
          .upload(storagePath, newTicketEvidenceFile, {
            contentType: newTicketEvidenceFile.type || 'image/jpeg',
            upsert: true
          });

        if (!upErr) {
          const { data: pubData } = supabase.storage.from('evidence_laporan').getPublicUrl(storagePath);
          uploadedEvidence = pubData?.publicUrl || '';
        }
      } catch (errUp) {
        console.warn("Gagal upload evidence photo:", errUp);
      }
    }

    const assignedByName = (() => {
      try {
        const u = JSON.parse(localStorage.getItem('otas_user') || '{}');
        return String(u?.name || u?.username || '').replace(/^@/, '').trim();
      } catch { return ''; }
    })();

    const payload = {
      idPelanggan: p.idPelanggan || '',
      namaPelanggan: p.namaPelanggan || '',
      stasiun: p.stasiun || '',
      keluhan: newTicketKeluhan,
      catatan: newTicketCatatan,
      snOnt: p.snOnt || '',
      odpAktual: p.odpAktual || p.kodeOdp || '',
      portOdp: p.portOdp || '',
      nomorHp: p.nomorHp || '',
      latitude: p.latitude || '',
      longitude: p.longitude || '',
      petugas: usernamePetugas,
      assignedBy: usernamePetugas ? assignedByName : '',
      evidence: uploadedEvidence || '',
      fotoEvidence: uploadedEvidence || '',
      status: 'OPEN',
      timestamp: localTimestamp,
      noWo: cleanNoWo,
      no_wo: cleanNoWo,
      tipeVisit: cleanTipeVisit,
      tipe_visit: cleanTipeVisit
    };

    try {
      if (onLocalVisitUpdate) {
        await onLocalVisitUpdate('add', payload);
      } else {
        const { error: sbErr } = await supabase.from('log_visit').insert({
          timestamp: localTimestamp,
          id_pelanggan: payload.idPelanggan,
          nama_pelanggan: payload.namaPelanggan,
          stasiun: payload.stasiun,
          keluhan: payload.keluhan,
          catatan: payload.catatan,
          status_visit: 'OPEN',
          odp: payload.odpAktual,
          port: payload.portOdp,
          sn_ont: payload.snOnt,
          nomor_hp: payload.nomorHp,
          latitude: payload.latitude,
          longitude: payload.longitude,
          petugas: payload.petugas,
          assigned_by: payload.assignedBy || null,
          evidence: uploadedEvidence || '',
          no_wo: cleanNoWo || null,
          tipe_visit: cleanTipeVisit
        });
        if (sbErr) throw sbErr;

        logActivity({
          module: 'Data Gangguan',
          action: 'BUAT_TIKET_GANGGUAN',
          description: `Membuat tiket gangguan pelanggan ${payload.idPelanggan || '-'} (${payload.namaPelanggan || 'Pelanggan'}) - Keluhan: ${payload.keluhan || '-'}${payload.petugas ? ` - Teknisi: ${payload.petugas}` : ''}`,
          metadata: payload
        });
      }

      // DUAL WRITE: Sinkronkan ke log_wo_dispatch jika ada penugasan petugas
      if (usernamePetugas) {
        const woVisitPayload = {
          tanggal_wo: localTimestamp.split(' ')[0],
          tipe_wo: 'VISIT',
          id_pelanggan: payload.idPelanggan,
          nama_pelanggan: payload.namaPelanggan,
          stasiun: payload.stasiun,
          alamat: p.alamat || null,
          nomor_hp: payload.nomorHp || null,
          odp: payload.odpAktual || null,
          port: payload.portOdp || null,
          sn_ont: payload.snOnt || null,
          latitude: payload.latitude ? String(payload.latitude).replace(/^'+/, '').trim() : null,
          longitude: payload.longitude ? String(payload.longitude).replace(/^'+/, '').trim() : null,
          petugas: payload.petugas,
          petugas_username: usernamePetugas,
          assigned_by: payload.assignedBy || null,
          status_wo: 'DISPATCHED',
          foto_evidence: uploadedEvidence || null,
          catatan: `[${payload.keluhan}] ${payload.catatan}`
        };

        const { data: woData, error: woErr } = await supabase
          .from('log_wo_dispatch')
          .insert([woVisitPayload])
          .select();

        if (woErr) console.warn("Supabase log_wo_dispatch insert warning:", woErr);
        if (onLocalWoDispatchAdd) {
          onLocalWoDispatchAdd(woData && woData[0] ? woData[0] : woVisitPayload);
        }

        sendDispatchPushNotification({
          targetUsername: usernamePetugas,
          tipeWo: 'VISIT',
          idPelanggan: payload.idPelanggan,
          namaPelanggan: payload.namaPelanggan,
          alamat: p.alamat || '',
          stasiun: payload.stasiun
        });

        logActivity({
          module: 'Penugasan WO',
          action: 'TUGASKAN_WO_VISIT',
          description: `Menugaskan WO Visit kepada teknisi ${usernamePetugas} untuk pelanggan ${payload.idPelanggan} (${payload.namaPelanggan}) - Keluhan: ${payload.keluhan}`,
          metadata: woVisitPayload
        });
      }

      // Sinkronkan penugasan IKR ke API Partner Starlite sekaligus dalam 1 proses jika berasal dari WO Partner
      if (newTicketPartnerVisit?.id && newTicketPartnerVisit?.isOpen && selectedNewTicketStarliteIkrId) {
        await reassignPartnerWorkOrder(newTicketPartnerVisit.id, selectedNewTicketStarliteIkrId);
        logActivity({
          module: 'Data Gangguan',
          action: 'VISIT_ASSIGN_IKR',
          targetId: newTicketPartnerVisit.ticketNumber || newTicketPartnerVisit.id,
          description: `Menugaskan WO Visit Starlite ${newTicketPartnerVisit.ticketNumber} (${payload.idPelanggan}) ke IKR ${selectedNewTicketStarliteIkrName || selectedNewTicketStarliteIkrId}`
        });
      }

      setNewTicketIsSaving(false);
      setNewTicketSuccess(true);
      setTimeout(() => {
        setShowNewTicketModal(false);
        resetNewTicketModal();
        if (typeof onRefresh === 'function') onRefresh();
        loadPartnerVisits();
      }, 1500);
    } catch (err) {
      console.warn("Supabase insert error:", err);
      setNewTicketIsSaving(false);
      setNewTicketError('Gagal menyimpan tiket: ' + (err.message || err));
    }
  };

  const statusOptionsList = [
    { val: '', label: 'Semua Tiket' },
    { val: 'OPEN', label: 'Tiket Aktif (OPEN)' },
    { val: 'DONE', label: 'Tiket Selesai (DONE)' }
  ];

  const tipeOptionsList = [
    { val: '', label: 'Semua Tipe WO' },
    { val: 'PARTNER', label: 'WO Partner' },
    { val: 'PROAKTIF', label: 'WO Proaktif' }
  ];

  const timeOptionsList = [
    { val: '', label: 'Semua Waktu' },
    { val: 'hari_ini', label: 'Hari Ini' },
    { val: 'minggu_ini', label: 'Minggu Ini' },
    { val: 'bulan_ini', label: 'Bulan Ini' }
  ];

  const uniqueStations = useMemo(() => {
    const defaultStations = ["Alastua", "Brumbung", "Kalibodri", "Kaliwungu", "Kradenan", "Krengseng", "Randublatung", "Semarang Tawang", "Sulur", "Wadu", "Weleri"];
    const rawStations = (visitData || []).map(v => normalizeStationName(v.stasiun)).filter(Boolean);
    return [...new Set([...defaultStations, ...rawStations])].sort();
  }, [visitData]);

  const parseTimestampMs = (tStr) => {
    if (!tStr) return 0;
    const str = String(tStr).trim();
    const dmyMatch = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
    if (dmyMatch) {
      const d = parseInt(dmyMatch[1], 10);
      const m = parseInt(dmyMatch[2], 10) - 1;
      const y = parseInt(dmyMatch[3], 10);
      const hh = parseInt(dmyMatch[4] || '0', 10);
      const mm = parseInt(dmyMatch[5] || '0', 10);
      const ss = parseInt(dmyMatch[6] || '0', 10);
      return new Date(y, m, d, hh, mm, ss).getTime();
    }
    const ymdMatch = str.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
    if (ymdMatch) {
      const y = parseInt(ymdMatch[1], 10);
      const m = parseInt(ymdMatch[2], 10) - 1;
      const d = parseInt(ymdMatch[3], 10);
      const hh = parseInt(ymdMatch[4] || '0', 10);
      const mm = parseInt(ymdMatch[5] || '0', 10);
      const ss = parseInt(ymdMatch[6] || '0', 10);
      return new Date(y, m, d, hh, mm, ss).getTime();
    }
    const parsed = Date.parse(str);
    return isNaN(parsed) ? 0 : parsed;
  };

  // Map foto_evidence & assigned_by dari log_wo_dispatch
  const { woDispatchEvidenceMap, woDispatchAssignedMap } = useMemo(() => {
    const evMap = new Map();
    const assignedMap = new Map();
    (woDispatchData || []).forEach(w => {
      if (!w) return;
      const tipe = String(w.tipe_wo || w.tipeWo || '').toUpperCase();
      if (tipe && tipe !== 'VISIT') return;
      const id = String(w.id_pelanggan || w.idPelanggan || '').trim().toUpperCase();
      if (!id) return;
      const tgl = standardizeDate(w.tanggal_wo || w.tanggalWo || w.created_at || '');
      const ev = w.foto_evidence || w.fotoEvidence || '';
      if (ev) {
        if (tgl && !evMap.has(`${id}_${tgl}`)) evMap.set(`${id}_${tgl}`, ev);
        if (!evMap.has(id)) evMap.set(id, ev);
      }
      let actor = String(w.assigned_by || w.assignedBy || '').replace(/^@/, '').trim();
      if (!actor && w.catatan) {
        const noteStr = String(w.catatan);
        const mDispatch = noteStr.match(/\[?Ditugaskan oleh\s+([^\]•]+)\]?/i);
        if (mDispatch && mDispatch[1]) {
          actor = mDispatch[1].replace(/^@/, '').trim();
        } else {
          const mPickup = noteStr.match(/\[Pickup Mandiri\]\s*(?:Diambil alih oleh\s+([^•\]]+))?/i);
          if (mPickup) {
            const pName = mPickup[1] ? mPickup[1].replace(/^@/, '').trim() : '';
            actor = pName ? `${pName} (Pickup Mandiri)` : 'Pickup Mandiri';
          }
        }
      }
      if (actor) {
        if (tgl && !assignedMap.has(`${id}_${tgl}`)) assignedMap.set(`${id}_${tgl}`, actor);
        if (!assignedMap.has(id)) assignedMap.set(id, actor);
      }
    });
    return { woDispatchEvidenceMap: evMap, woDispatchAssignedMap: assignedMap };
  }, [woDispatchData]);

  const enrichedVisitData = useMemo(() => {
    if (!visitData || !Array.isArray(visitData)) return [];

    const partnerMap = new Map();
    const partnerNameMap = new Map();
    (partnerVisits || []).forEach(pv => {
      const pId = String(pv.customerId || '').trim().toUpperCase();
      if (pId) {
        partnerMap.set(pId, pv);
        const normId = pId.replace(/O/g, '0');
        partnerMap.set(normId, pv);
      }
      const pName = String(pv.customerName || '').trim().toLowerCase();
      if (pName && pName !== 'tanpa nama') {
        partnerNameMap.set(pName, pv);
      }
    });

    const petugasNameMap = new Map();
    const registerTechName = (t) => {
      if (!t) return;
      const fullName = String(t.nama || t.full_name || '').replace(/^@+/, '').trim();
      if (!fullName) return;
      [t.nama, t.full_name, t.nickName, t.nick_name, t.username, t.akunIkr, t.akun_ikr].forEach((alias) => {
        const key = String(alias || '').replace(/^@+/, '').trim().toLowerCase();
        if (key && !petugasNameMap.has(key)) {
          petugasNameMap.set(key, fullName);
        }
      });
    };
    (masterPetugasList || []).forEach(registerTechName);
    (petugasList || []).forEach(registerTechName);

    const cleanVisits = deduplicateVisitData(visitData);
    return cleanVisits.map(item => {
      const custId = String(item.idPelanggan || '').trim().toUpperCase();
      const normCustId = custId.replace(/O/g, '0');
      const custName = String(item.namaPelanggan || '').trim().toLowerCase();
      const customer = customerMap.get(custId) || customerMap.get(normCustId);
      const partnerTicket = partnerMap.get(custId) || partnerMap.get(normCustId) || partnerNameMap.get(custName);
      const itemStatus = String(item.status || '').toUpperCase();
      const isItemOpen = !['DONE', 'SELESAI', 'CLOSED', 'CLOSE'].includes(itemStatus);
      const itemDate = standardizeDate(item.timestamp || '');
      const partnerDate = partnerTicket ? (partnerTicket.dateFormatted || standardizeDate(partnerTicket.createdAt || '')) : '';
      const isSamePartnerDay = Boolean(itemDate && partnerDate && itemDate === partnerDate);
      const canAttachPartnerWo = Boolean(partnerTicket && !item.noWo && !item.no_wo && (isItemOpen || isSamePartnerDay));

      const resolvedNoWo = item.noWo || item.no_wo || (canAttachPartnerWo ? partnerTicket.ticketNumber : '');
      const rawTipe = String(item.tipeVisit || item.tipe_visit || '').trim();
      const rawTipeUpper = rawTipe.toUpperCase();
      const resolvedTipeVisit = rawTipeUpper === 'WO_REBINDING' || rawTipeUpper === 'WO_REPLACEMENT'
        ? rawTipeUpper
        : (canAttachPartnerWo && partnerTicket?.tipeVisitCode)
          ? partnerTicket.tipeVisitCode
          : (resolvedNoWo || rawTipeUpper.includes('WO'))
            ? 'WO_VISIT'
            : (rawTipe || 'PROAKTIF');

      const resolvedStation = normalizeStationName(item.stasiun || customer?.stasiun || '');
      const rawPetugas = String(item.petugas || '').trim();
      const cleanPetugasKey = rawPetugas.replace(/^@+/, '').trim().toLowerCase();
      const resolvedPetugas = rawPetugas
        ? (petugasNameMap.get(cleanPetugasKey) || rawPetugas.replace(/^@+/, '').trim())
        : '';

      let res = {
        ...item,
        petugas: resolvedPetugas,
        stasiun: resolvedStation || item.stasiun || '',
        noWo: resolvedNoWo,
        no_wo: resolvedNoWo,
        tipeVisit: resolvedTipeVisit,
        tipe_visit: resolvedTipeVisit,
        _partnerVisit: partnerTicket && partnerTicket.isOpen ? partnerTicket : null
      };

      if (customer) {
        res = {
          ...res,
          nomorHp: item.nomorHp || customer.nomorHp || '',
          latitude: item.latitude || customer.latitude || '',
          longitude: item.longitude || customer.longitude || '',
          odpAktual: item.odpAktual || customer.odpAktual || customer.kodeOdp || '',
          portOdp: item.portOdp || item.port || customer.portOdp || '',
          snOnt: item.snOnt || customer.snOnt || '',
          alamat: item.alamat || customer.alamat || ''
        };
      }

      // Pre-compute nilai untuk filtering & sorting instan tanpa overhead di render loop
      const visitStdDate = res.timestamp ? standardizeDate(res.timestamp) : '';
      const idUpper = String(res.idPelanggan || '').trim().toUpperCase();
      res.assignedBy =
        res.assignedBy ||
        (idUpper && visitStdDate ? woDispatchAssignedMap.get(`${idUpper}_${visitStdDate}`) : '') ||
        (idUpper ? woDispatchAssignedMap.get(idUpper) : '') ||
        (idUpper && visitStdDate ? activityAssignedMap.get(`${idUpper}_${visitStdDate}`) : '') ||
        (idUpper ? activityAssignedMap.get(idUpper) : '') ||
        '';
      res._stdDate = visitStdDate;
      res._timeMs = parseTimestampMs(res.timestamp);
      res._searchStr = `${res.namaPelanggan || ''} ${res.idPelanggan || ''} ${res.keluhan || ''} ${res.petugas || ''} ${res.assignedBy || ''} ${res.odpAktual || ''}`.toLowerCase();
      res._isDone = ['DONE', 'SELESAI', 'CLOSED', 'CLOSE'].includes(String(res.status || '').toUpperCase());
      res._isWo = Boolean(res.noWo || res.no_wo) || String(res.tipeVisit || '').toUpperCase().includes('WO');

      // Menentukan bukti foto: Evidence Laporan Pelanggan vs Evidence Perbaikan Teknisi
      const woDispatchEvidence =
        (idUpper && visitStdDate ? woDispatchEvidenceMap.get(`${idUpper}_${visitStdDate}`) : '') ||
        (idUpper ? woDispatchEvidenceMap.get(idUpper) : '') ||
        '';
      const rawFotoEvidence = item.fotoEvidence || item.foto_evidence || woDispatchEvidence || '';
      const rawEvidence = item.evidence || '';

      if (res._isDone) {
        const isSameAsReportPhoto =
          (rawFotoEvidence && rawEvidence === rawFotoEvidence) ||
          String(rawEvidence).includes('/evidence_laporan/');

        if (isSameAsReportPhoto) {
          // Belum ada foto perbaikan terpisah; foto yang tersimpan adalah evidence laporan awal
          res.evidenceLaporan = rawFotoEvidence || rawEvidence;
          res.evidencePerbaikan = '';
        } else {
          // Tiket Selesai dengan foto perbaikan terpisah dari teknisi
          res.evidencePerbaikan = rawEvidence;
          res.evidenceLaporan = rawFotoEvidence || '';
        }
      } else {
        // Tiket Belum Selesai (Aktif/Open):
        // Foto yang terlampir saat ini adalah Evidence Laporan (kendala/laporan pelanggan saat tiket dibuat)
        res.evidenceLaporan = rawFotoEvidence || rawEvidence;
        res.evidencePerbaikan = '';
      }

      return res;
    });
  }, [visitData, customerMap, partnerVisits, woDispatchEvidenceMap, woDispatchAssignedMap, activityAssignedMap, masterPetugasList, petugasList]);

  const baseFilteredData = useMemo(() => {
    if (!enrichedVisitData || !Array.isArray(enrichedVisitData)) return [];
    const today = new Date();
    const todayStr = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');

    const day = today.getDay();
    const diff = today.getDate() - day + (day === 0 ? -6 : 1);
    const startOfWeek = new Date(today);
    startOfWeek.setDate(diff);
    const startOfWeekStr = startOfWeek.getFullYear() + '-' + String(startOfWeek.getMonth() + 1).padStart(2, '0') + '-' + String(startOfWeek.getDate()).padStart(2, '0');
    const startOfMonthStr = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-01';

    const q = deferredSearchTerm.trim().toLowerCase();
    const stationLower = stationFilter.toLowerCase();

    return enrichedVisitData.filter(item => {
      if (q && !item._searchStr.includes(q)) return false;

      if (statusFilter !== '') {
        if (statusFilter === 'DONE') {
          if (!item._isDone) return false;
        } else {
          if (item._isDone) return false;
        }
      }

      if (stationFilter !== '') {
        if (!isStationMatch(item.stasiun, stationFilter)) return false;
      }

      if (timeFilter !== '') {
        const itemDateStr = item._stdDate;
        if (timeFilter === 'hari_ini' && itemDateStr !== todayStr) return false;
        if (timeFilter === 'minggu_ini' && (itemDateStr < startOfWeekStr || itemDateStr > todayStr)) return false;
        if (timeFilter === 'bulan_ini' && (itemDateStr < startOfMonthStr || itemDateStr > todayStr)) return false;
      }

      return true;
    });
  }, [enrichedVisitData, deferredSearchTerm, statusFilter, stationFilter, timeFilter]);

  const { totalWoPartnerCount, totalProaktifCount } = useMemo(() => {
    let wo = 0;
    let proaktif = 0;
    for (let i = 0; i < baseFilteredData.length; i++) {
      if (baseFilteredData[i]._isWo) wo++;
      else proaktif++;
    }
    return { totalWoPartnerCount: wo, totalProaktifCount: proaktif };
  }, [baseFilteredData]);

  const filteredData = useMemo(() => {
    const result = baseFilteredData.filter(item => {
      return tipeVisitFilter === '' ? true : (tipeVisitFilter === 'PARTNER' ? item._isWo : !item._isWo);
    });

    // Urutkan dari yang paling baru (Newest timestamp first) via _timeMs (O(1) subtraction)
    return result.sort((a, b) => b._timeMs - a._timeMs);
  }, [baseFilteredData, tipeVisitFilter]);

  // Reset pagination when filters change
  useEffect(() => {
    setCurrentPageVisit(1);
  }, [searchTerm, statusFilter, stationFilter, timeFilter, tipeVisitFilter]);

  // Pagination Variables
  const totalPagesVisit = Math.ceil(filteredData.length / ITEMS_PER_PAGE_VISIT);
  const startIndexVisit = (currentPageVisit - 1) * ITEMS_PER_PAGE_VISIT;
  const endIndexVisit = startIndexVisit + ITEMS_PER_PAGE_VISIT;
  const currentDataVisit = filteredData.slice(startIndexVisit, endIndexVisit);

  const handleResolve = async () => {
    if (!resolveTarget) return;
    if (!resolveTindakan.trim()) {
      setResolveError('Form Tindakan Perbaikan wajib diisi!');
      return;
    }

    setIsResolving(true);
    setResolveError('');

    const payload = {
      id: resolveTarget.id,
      timestamp: resolveTarget.timestamp,
      idPelanggan: resolveTarget.idPelanggan,
      namaPelanggan: resolveTarget.namaPelanggan,
      stasiun: resolveTarget.stasiun,
      tindakan: resolveTindakan,
      material: resolveMaterial,
      penyebab: resolveTarget.penyebab || '',
      petugas: resolveTarget.petugas || ''
    };

    try {
      // 1. Eksekusi update langsung ke Supabase dan state lokal untuk log_visit
      if (onLocalVisitUpdate) {
        await onLocalVisitUpdate('resolve', payload);
      }

      // 2. DUAL WRITE: Update juga di log_wo_dispatch agar WO selesai & hilang dari badge aktif di Database Pelanggan
      const nowIso = new Date().toISOString();
      const woUpdatePayload = {
        status_wo: 'DONE',
        tindakan: resolveTindakan,
        material: resolveMaterial || null,
        waktu_close: nowIso,
        updated_at: nowIso
      };

      const { error: woCloseErr } = await supabase
        .from('log_wo_dispatch')
        .update(woUpdatePayload)
        .eq('id_pelanggan', payload.idPelanggan)
        .eq('status_wo', 'DISPATCHED');

      if (woCloseErr) console.warn("Supabase log_wo_dispatch close warning:", woCloseErr);

      if (onLocalWoDispatchUpdate) {
        onLocalWoDispatchUpdate(payload.idPelanggan, woUpdatePayload);
      }

      // 3. Sukses, tutup modal
      setTimeout(() => {
        setIsResolving(false);
        setResolveTarget(null);
        setResolveTindakan('');
        setResolveMaterial('');
      }, 300);
    } catch (err) {
      console.error("Gagal menyelesaikan tiket:", err);
      setIsResolving(false);
      setResolveError(err.message || 'Gagal menyimpan perubahan.');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setIsProcessing(true);

    try {
      // 1. Eksekusi hapus di Supabase dan state lokal untuk log_visit
      if (onLocalVisitUpdate) {
        await onLocalVisitUpdate('delete', deleteTarget);
      }

      // 2. DUAL WRITE: Hapus penugasan terkait di log_wo_dispatch jika berstatus DISPATCHED
      if (deleteTarget.idPelanggan) {
        const { error: woDelErr } = await supabase
          .from('log_wo_dispatch')
          .delete()
          .eq('id_pelanggan', deleteTarget.idPelanggan)
          .eq('tipe_wo', 'VISIT')
          .eq('status_wo', 'DISPATCHED');

        if (woDelErr) console.warn("Supabase log_wo_dispatch delete warning:", woDelErr);

        if (onLocalWoDispatchDelete) {
          onLocalWoDispatchDelete(deleteTarget.idPelanggan);
        }
      }

      // 3. Sukses, tutup modal
      setTimeout(() => {
        setDeleteTarget(null);
        setIsProcessing(false);
      }, 300);
    } catch (err) {
      console.error("Gagal menghapus tiket:", err);
      setIsProcessing(false);
      alert('Gagal menghapus data: ' + (err.message || 'Error'));
    }
  };

  // STATE UNTUK COLLAPSE SECTION KALENDER & ANALISA
  const [isCalendarOpen, setIsCalendarOpen] = useState(true);
  const [isAnalyticsOpen, setIsAnalyticsOpen] = useState(true);

  // HANDLER CROSS-FILTER DARI KALENDER KE TABEL TIKET
  const handleFilterFromCalendar = (stationName, dateStr) => {
    if (stationName) setStationFilter(stationName);
    if (dateStr) {
      setSearchTerm(dateStr);
      setTimeFilter('');
    }
    const el = document.getElementById('section-tickets');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

  // KPI METRICS PERHITUNGAN (Single-pass O(N) loop menggunakan pre-computed properties)
  const kpiStats = useMemo(() => {
    const list = enrichedVisitData || [];
    const total = list.length;
    let done = 0;
    let open = 0;
    let thisMonth = 0;
    let totalMin = 0;
    let countMin = 0;

    const now = new Date();
    const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    for (let i = 0; i < total; i++) {
      const v = list[i];
      if (v._isDone) {
        done++;
        if (v._timeMs && v.waktuClose) {
          const tClose = parseTimestampMs(v.waktuClose);
          if (tClose && tClose >= v._timeMs) {
            const diff = Math.floor((tClose - v._timeMs) / 60000);
            if (diff >= 0 && diff < 10080) {
              totalMin += diff;
              countMin++;
            }
          }
        }
      } else {
        open++;
      }

      if (v._stdDate && v._stdDate.startsWith(ym)) {
        thisMonth++;
      }
    }

    const pct = total > 0 ? ((done / total) * 100).toFixed(1) : '0';

    let avgTTR = '-';
    if (countMin > 0) {
      const avg = Math.round(totalMin / countMin);
      if (avg < 60) avgTTR = `${avg} Menit`;
      else avgTTR = `${Math.floor(avg / 60)}j ${avg % 60}m`;
    }

    return { total, done, open, pct, thisMonth, avgTTR };
  }, [enrichedVisitData]);

  const toggleDropdown = (dropdownName) => {
    setIsStatusDropdownOpen(dropdownName === 'status' ? !isStatusDropdownOpen : false);
    setIsStationDropdownOpen(dropdownName === 'station' ? !isStationDropdownOpen : false);
    setIsTimeDropdownOpen(dropdownName === 'time' ? !isTimeDropdownOpen : false);
    setIsTipeDropdownOpen(dropdownName === 'tipe' ? !isTipeDropdownOpen : false);
  };

  const handleFilterActiveTickets = () => {
    if (statusFilter === 'OPEN') {
      // Toggle off jika sudah aktif
      setStatusFilter('');
      setTimeFilter('hari_ini');
    } else {
      // Filter ke semua tiket aktif (semua waktu agar semua tiket aktif terlihat)
      setStatusFilter('OPEN');
      setTimeFilter('');
      setStationFilter('');
      setSearchTerm('');
      setCurrentPageVisit(1);
    }
    setTimeout(() => {
      document.getElementById('section-tickets')?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  return (
    <div className="max-w-[1440px] w-full mx-auto flex flex-col page-enter relative pb-12 space-y-5">

      {/* POPUP KONFIRMASI HAPUS (MODAL MERAH) */}
      {deleteTarget && ReactDOM.createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/60 animate-fade" onClick={() => !isProcessing && setDeleteTarget(null)}></div>
          <div className="bg-white rounded-3xl shadow-2xl p-0 relative z-10 max-w-sm w-full animate-modal overflow-hidden border border-slate-100 text-center">

            {/* LOADING OVERLAY DI DALAM MODAL HAPUS */}
            {isProcessing && (
              <div className="absolute inset-0 bg-white/95 z-50 flex flex-col items-center justify-center animate-fade">
                <div className="w-12 h-12 border-4 border-rose-100 border-t-rose-600 rounded-full animate-spin mb-3 shadow-md"></div>
                <h3 className="text-sm font-bold text-slate-800">Menghapus Data...</h3>
                <p className="text-[10px] font-semibold text-slate-500 mt-1 flex items-center gap-1.5 animate-pulse">
                  <Icon name="refresh-cw" size={10} className="animate-spin" />
                  Mensinkronisasi dengan server
                </p>
              </div>
            )}

            <div className="bg-rose-600 p-6 text-center relative overflow-hidden">
              <div className="w-14 h-14 bg-white/20 rounded-full flex items-center justify-center mx-auto mb-3 border border-white/30">
                <Icon name="trash-2" size={28} className="text-white" />
              </div>
              <h3 className="text-xl font-black text-white tracking-wide">Hapus Tiket Visit</h3>
            </div>
            <div className="p-7">
              <p className="text-sm text-slate-600 mb-6 font-medium leading-relaxed">
                Hapus tiket visit pelanggan <b className="text-slate-800">{deleteTarget.namaPelanggan}</b>? Tindakan ini akan menghapus log dari database.
              </p>
              <div className="flex gap-3">
                <button onClick={() => setDeleteTarget(null)} disabled={isProcessing} className="flex-1 py-3 rounded-xl font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors disabled:opacity-50">Batal</button>
                <button onClick={handleDelete} disabled={isProcessing} className="flex-1 py-3 rounded-xl font-bold text-white bg-rose-600 hover:bg-rose-700 shadow-md shadow-rose-500/30 transition-all active:scale-95 disabled:opacity-50">Ya, Hapus</button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* POPUP KONFIRMASI SELESAIKAN TIKET */}
      {resolveTarget && ReactDOM.createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/60 animate-fade" onClick={() => !isResolving && setResolveTarget(null)}></div>
          <div className="bg-white rounded-3xl shadow-2xl p-0 relative z-10 max-w-lg w-full animate-modal overflow-hidden border border-slate-100">

            {/* LOADING OVERLAY DI DALAM MODAL SELESAI */}
            {isResolving && (
              <div className="absolute inset-0 bg-white/95 z-50 flex flex-col items-center justify-center animate-fade">
                <div className="w-12 h-12 border-4 border-emerald-100 border-t-emerald-600 rounded-full animate-spin mb-3 shadow-md"></div>
                <h3 className="text-sm font-bold text-slate-800">Menyimpan Perbaikan...</h3>
                <p className="text-[10px] font-semibold text-slate-500 mt-1 flex items-center gap-1.5 animate-pulse">
                  <Icon name="refresh-cw" size={10} className="animate-spin" />
                  Mensinkronisasi dengan server
                </p>
              </div>
            )}

            <div className="bg-emerald-600 p-6 text-center relative overflow-hidden">
              <div className="w-14 h-14 bg-white/20 rounded-full flex items-center justify-center mx-auto mb-3 relative z-10 border border-white/30"><Icon name="check-circle" size={28} className="text-white" /></div>
              <h3 className="text-xl font-black text-white relative z-10 tracking-wide">Penyelesaian Tiket</h3>
            </div>
            <div className="p-7">
              {resolveError && <div className="bg-rose-50 border border-rose-200 text-rose-600 text-xs p-3 rounded-xl mb-5 flex items-start"><Icon name="alert-circle" size={16} className="mr-2 shrink-0" /><span>{resolveError}</span></div>}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 mb-5 text-left flex justify-between items-center">
                <div><span className="text-[10px] font-bold text-slate-400 font-mono mb-1 block">{resolveTarget.idPelanggan}</span><p className="font-bold text-slate-800 text-sm">{resolveTarget.namaPelanggan}</p></div>
                <div className="text-right"><span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-1 block">Keluhan</span><span className="text-[10px] font-bold text-rose-700 bg-rose-100 border border-rose-200 px-2 py-1 rounded uppercase">{resolveTarget.keluhan}</span></div>
              </div>
              <div className="space-y-4 mb-7 text-left">
                <div><label className="text-[11px] font-bold text-slate-600 uppercase mb-1.5 block">Tindakan Perbaikan <span className="text-rose-500">*</span></label>
                  <textarea value={resolveTindakan} onChange={(e) => setResolveTindakan(e.target.value)} disabled={isResolving} placeholder="Tindakan yang dilakukan teknisi..." className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm focus:border-emerald-500 outline-none disabled:bg-slate-50 disabled:text-slate-400" rows="3"></textarea></div>
                <div><label className="text-[11px] font-bold text-slate-600 uppercase mb-1.5 block">Material Digunakan</label>
                  <input type="text" value={resolveMaterial} onChange={(e) => setResolveMaterial(e.target.value)} disabled={isResolving} placeholder="Misal: 50m Dropcore, 2 Fastcon..." className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm outline-none disabled:bg-slate-50 disabled:text-slate-400" /></div>
              </div>
              <div className="flex gap-3">
                <button onClick={() => setResolveTarget(null)} disabled={isResolving} className="flex-1 py-3.5 rounded-xl font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors disabled:opacity-50">Batal</button>
                <button onClick={handleResolve} disabled={isResolving} className="flex-1 py-3.5 rounded-xl font-bold text-white bg-emerald-600 hover:bg-emerald-700 shadow-lg flex items-center justify-center gap-2 disabled:opacity-50">Simpan & Selesai</button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ============================================================ */}
      {/* MODAL INPUT TIKET BARU */}
      {/* ============================================================ */}
      {showNewTicketModal && ReactDOM.createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-950/70 animate-fade" onClick={() => !newTicketIsSaving && (setShowNewTicketModal(false), resetNewTicketModal())}></div>

          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-xl relative z-10 animate-modal flex flex-col border border-slate-100 overflow-hidden">

            {/* Loading Overlay */}
            {newTicketIsSaving && (
              <div className="absolute inset-0 bg-white/95 z-[100] flex flex-col items-center justify-center rounded-2xl">
                {/* Animated ring */}
                <div className="relative w-20 h-20 mb-6">
                  <div className="absolute inset-0 rounded-full border-4 border-amber-100"></div>
                  <div className="absolute inset-0 rounded-full border-4 border-transparent border-t-amber-500 animate-spin"></div>
                  <div className="absolute inset-2 rounded-full bg-amber-50 flex items-center justify-center">
                    <Icon name="headset" size={22} className="text-amber-500" />
                  </div>
                </div>
                <h3 className="text-base font-bold text-slate-800 mb-1">Menyimpan Tiket...</h3>
                <p className="text-xs text-slate-400 font-medium animate-pulse flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping inline-block"></span>
                  Mensinkronisasi dengan server
                </p>
              </div>
            )}

            {/* Success Overlay */}
            {newTicketSuccess && (
              <div className="absolute inset-0 bg-white/95 z-[100] flex flex-col items-center justify-center rounded-2xl">
                <div className="relative mb-5">
                  <div className="w-20 h-20 rounded-full bg-emerald-100 flex items-center justify-center shadow-inner">
                    <Icon name="check-circle" size={40} className="text-emerald-500" />
                  </div>
                  <div className="absolute -bottom-1 -right-1 w-7 h-7 bg-emerald-500 rounded-full flex items-center justify-center shadow-md">
                    <Icon name="check" size={14} className="text-white" />
                  </div>
                </div>
                <h3 className="text-lg font-bold text-slate-800 mb-1">Tiket Berhasil Dibuat!</h3>
                <p className="text-sm text-slate-500">Tiket visit telah tercatat ke sistem.</p>
              </div>
            )}

            {/* Header Modal */}
            <div className="bg-gradient-to-r from-amber-500 to-orange-500 p-5 relative overflow-hidden">
              <div className="absolute top-0 right-0 opacity-10 transform translate-x-4 -translate-y-2">
                <Icon name="headset" size={100} className="text-white" />
              </div>
              <div className="flex items-center justify-between relative z-10">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center border border-white/30">
                    <Icon name="plus-circle" size={22} className="text-white" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-white tracking-tight leading-none">Input Tiket Baru</h2>
                    <p className="text-amber-100 text-[11px] font-medium mt-0.5">Buat tiket visit / gangguan pelanggan</p>
                  </div>
                </div>
                <button onClick={() => { setShowNewTicketModal(false); resetNewTicketModal(); }} disabled={newTicketIsSaving} className="p-2 text-white/70 hover:text-white hover:bg-white/20 rounded-lg transition-colors">
                  <Icon name="x" size={20} />
                </button>
              </div>
            </div>

            {/* Body Modal */}
            <div className="p-6 pb-24 space-y-5 overflow-y-auto custom-scrollbar max-h-[70vh]">

              {newTicketError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-3 animate-fade">
                  <Icon name="alert-circle" size={16} className="text-rose-500 shrink-0 mt-0.5" />
                  <p className="text-xs font-medium text-rose-700">{newTicketError}</p>
                </div>
              )}

              {/* 1. PENCARIAN PELANGGAN */}
              <div className="relative z-[80]">
                <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">
                  Cari Pelanggan <span className="text-rose-500">*</span>
                </label>
                {newTicketSelectedPelanggan ? (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 flex items-start justify-between gap-3 animate-fade">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 bg-emerald-100 rounded-full flex items-center justify-center shrink-0">
                        <Icon name="user-check" size={18} className="text-emerald-600" />
                      </div>
                      <div>
                        <p className="font-bold text-slate-800 text-sm">{newTicketSelectedPelanggan.namaPelanggan}</p>
                        <p className="text-[10px] font-mono text-slate-400 mt-0.5">
                          {newTicketSelectedPelanggan.idPelanggan}{newTicketSelectedPelanggan.stasiun ? ` • ${toProperCase(newTicketSelectedPelanggan.stasiun)}` : ''}
                        </p>
                        {newTicketSelectedPelanggan.odpAktual && <p className="text-[10px] text-slate-400">ODP: {newTicketSelectedPelanggan.odpAktual}</p>}
                      </div>
                    </div>
                    <button onClick={() => { setNewTicketSelectedPelanggan(null); setNewTicketSearch(''); }} className="p-1.5 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-colors shrink-0">
                      <Icon name="x" size={14} />
                    </button>
                  </div>
                ) : (
                  <div className="relative">
                    <Icon name="search" size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={newTicketSearch}
                      onChange={e => setNewTicketSearch(e.target.value)}
                      placeholder="Ketik ID atau nama pelanggan (min. 2 karakter)..."
                      className="w-full pl-9 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 focus:bg-white transition-all"
                      autoFocus
                    />
                    {filteredPelangganSuggestions.length > 0 && (
                      <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 shadow-xl rounded-xl py-1.5 z-[90] animate-dropdown overflow-y-auto max-h-52 custom-scrollbar">
                        {filteredPelangganSuggestions.map((p, i) => (
                          <div
                            key={i}
                            onClick={() => { setNewTicketSelectedPelanggan(p); setNewTicketSearch(''); }}
                            className="px-4 py-3 cursor-pointer hover:bg-amber-50 border-b border-slate-50 last:border-0 flex flex-col group transition-all"
                          >
                            <span className="font-bold text-slate-800 text-sm group-hover:text-amber-700">{p.namaPelanggan}</span>
                            <span className="text-[10px] text-slate-400 font-mono mt-0.5">
                              {p.idPelanggan}{p.stasiun ? ` • ${toProperCase(p.stasiun)}` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {newTicketSearch.length >= 2 && filteredPelangganSuggestions.length === 0 && (
                      <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 shadow-xl rounded-xl p-4 z-[90] text-center">
                        <p className="text-xs text-slate-400 italic">Pelanggan tidak ditemukan.</p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* JIKA BERASAL DARI PORTAL MITRA: TAMPILKAN INFO NOMOR WO SEBAGAI BADGE/INFO */}
              {newTicketNoWo ? (
                <div className="flex items-center justify-between p-3 bg-blue-50/80 border border-blue-200 rounded-xl animate-fade">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center shrink-0">
                      <Icon name="ticket" size={15} />
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider block leading-tight">Nomor WO</span>
                      <span className="text-xs font-mono font-bold text-slate-800">{newTicketNoWo}</span>
                    </div>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-700 border border-blue-200">
                    Partner Visit
                  </span>
                </div>
              ) : null}

              {/* 2. PILIH KELUHAN */}
              <div className="relative z-[70]">
                <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">
                  Keluhan Pelanggan <span className="text-rose-500">*</span>
                </label>
                {newTicketIsKeluhanOpen && <div className="fixed inset-0 z-[65]" onClick={() => setNewTicketIsKeluhanOpen(false)}></div>}
                <div
                  onClick={() => setNewTicketIsKeluhanOpen(!newTicketIsKeluhanOpen)}
                  className={`w-full p-3 bg-white border ${newTicketIsKeluhanOpen ? 'border-amber-500 ring-2 ring-amber-500/20' : 'border-slate-200'} rounded-xl text-sm font-semibold text-slate-700 flex justify-between items-center cursor-pointer transition-all`}
                >
                  <span className={newTicketKeluhan ? 'text-slate-800' : 'text-slate-400 font-normal'}>{newTicketKeluhan || '-- Pilih jenis keluhan --'}</span>
                  <Icon name={newTicketIsKeluhanOpen ? 'chevron-up' : 'chevron-down'} size={16} className="text-slate-400 shrink-0 ml-2" />
                </div>
                {newTicketIsKeluhanOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-100 shadow-2xl rounded-xl py-1.5 z-[75] animate-dropdown overflow-y-auto max-h-48 custom-scrollbar">
                    {keluhanOptions.map((opt, i) => (
                      <div
                        key={i}
                        onClick={() => { setNewTicketKeluhan(opt); setNewTicketIsKeluhanOpen(false); }}
                        className={`px-4 py-2.5 text-sm cursor-pointer transition-colors flex items-center ${newTicketKeluhan === opt ? 'bg-amber-50 text-amber-700 font-bold' : 'text-slate-600 hover:bg-slate-50 font-medium'}`}
                      >
                        {opt}{newTicketKeluhan === opt && <Icon name="check" size={14} className="ml-auto text-amber-600" />}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 3. PENUGASAN PETUGAS */}
              <div className="relative z-[60]">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-[11px] font-bold text-slate-500 block uppercase tracking-wider">
                    Tugaskan Teknisi <span className="text-slate-400 font-normal text-[10px] normal-case">(Opsional)</span>
                  </label>
                  {newTicketHasCustomerCoords && (
                    <div className="flex items-center gap-1">
                      <div className="inline-flex items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200/80">
                        <button
                          type="button"
                          onClick={() => setNewTicketPetugasSortMode('nearest')}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer flex items-center gap-1 ${
                            newTicketPetugasSortMode === 'nearest'
                              ? 'bg-white text-blue-700 shadow-2xs'
                              : 'text-slate-500 hover:text-slate-700'
                          }`}
                          title="Urutkan berdasarkan posisi teknisi terdekat dari lokasi pelanggan"
                        >
                          <Icon name="navigation" size={10} />
                          <span>Terdekat</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewTicketPetugasSortMode('station')}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                            newTicketPetugasSortMode === 'station'
                              ? 'bg-white text-blue-700 shadow-2xs'
                              : 'text-slate-500 hover:text-slate-700'
                          }`}
                          title="Urutkan berdasarkan stasiun kerja yang sama"
                        >
                          Stasiun
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={refreshNewTicketTechLocations}
                        disabled={isLoadingTechLoc}
                        className="p-1 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer disabled:opacity-50"
                        title="Perbarui jarak posisi teknisi"
                      >
                        <Icon name="refresh-cw" size={11} className={isLoadingTechLoc ? 'animate-spin text-blue-600' : ''} />
                      </button>
                    </div>
                  )}
                </div>
                {newTicketIsPetugasOpen && <div className="fixed inset-0 z-[55]" onClick={() => setNewTicketIsPetugasOpen(false)}></div>}

                <div className="relative">
                  <input
                    type="text"
                    value={newTicketIsPetugasOpen ? newTicketPetugasSearch : (newTicketPetugas || '')}
                    onChange={(e) => {
                      setNewTicketPetugasSearch(e.target.value);
                      if (!newTicketIsPetugasOpen) setNewTicketIsPetugasOpen(true);
                    }}
                    onFocus={() => {
                      setNewTicketPetugasSearch('');
                      setNewTicketIsPetugasOpen(true);
                    }}
                    placeholder="-- Ketik atau pilih nama teknisi --"
                    className={`w-full p-3 pr-10 bg-white border ${newTicketIsPetugasOpen ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-slate-200'} rounded-xl text-sm font-semibold focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all text-slate-700 cursor-text`}
                  />
                  <div
                    className="absolute right-0 top-0 bottom-0 px-4 flex items-center cursor-pointer"
                    onClick={() => setNewTicketIsPetugasOpen(!newTicketIsPetugasOpen)}
                  >
                    <Icon name={newTicketIsPetugasOpen ? 'chevron-up' : 'chevron-down'} size={16} className="text-slate-400" />
                  </div>

                  {newTicketIsPetugasOpen && (
                    <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200/90 shadow-xl rounded-xl p-1.5 z-[65] animate-dropdown overflow-y-auto overscroll-contain max-h-60 custom-scrollbar space-y-0.5">
                      <div onClick={() => { setNewTicketPetugas(''); setNewTicketPetugasSearch(''); setNewTicketIsPetugasOpen(false); }} className={`px-3 py-2 rounded-lg text-xs cursor-pointer flex items-center transition-colors ${!newTicketPetugas ? 'bg-blue-50 text-blue-700 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}>
                        -- Kosongkan / Belum Ditugaskan --
                        {!newTicketPetugas && <Icon name="check" size={14} className="ml-auto text-blue-600" />}
                      </div>
                      {filteredPetugasList.map((ptg, i) => {
                        const isMasterCard = masterPetugasList.length > 0;
                        const isSelected = newTicketPetugas === ptg.nama;
                        const custSt = newTicketSelectedPelanggan?.stasiun || newTicketPartnerVisit?.stationName || '';
                        const isSameStation = Boolean(ptg._isSameStation || (custSt && ptg.stasiun && isStationMatch(ptg.stasiun, custSt)));
                        const distPillCls = ptg._isLocToday
                          ? (ptg._distanceMeters <= 3000
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                            : 'bg-sky-50 text-sky-700 border-sky-200/80')
                          : 'bg-slate-100 text-slate-500 border-slate-200/70';

                        return (
                          <div
                            key={ptg.id || i}
                            onClick={() => { setNewTicketPetugas(ptg.nama); setNewTicketPetugasSearch(''); setNewTicketIsPetugasOpen(false); }}
                            className={`px-3 py-2 rounded-lg cursor-pointer flex items-center justify-between gap-2.5 transition-colors border ${
                              isSelected ? 'bg-blue-50/90 border-blue-200 text-blue-800' : 'border-transparent hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            {isMasterCard ? (
                              <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2 min-w-0">
                                  <span className={`text-[13px] leading-tight truncate ${isSelected ? 'font-bold text-blue-800' : 'font-semibold text-slate-800'}`}>
                                    {ptg.nama}
                                  </span>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {ptg._distanceLabel && (
                                      <span
                                        className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border font-bold leading-none ${distPillCls}`}
                                        title={ptg._freshnessLabel ? `Update posisi ${ptg._freshnessLabel}` : 'Jarak posisi terakhir'}
                                      >
                                        <Icon name="navigation" size={9} />
                                        {ptg._distanceLabel}
                                      </span>
                                    )}
                                    {ptg.stasiun && (
                                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-semibold leading-none ${
                                        isSameStation ? 'bg-emerald-100/80 text-emerald-800' : 'bg-slate-100 text-slate-600'
                                      }`}>
                                        {ptg.stasiun}
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                    {ptg.role && (() => {
                                      const rLower = String(ptg.role).toLowerCase();
                                      const roleCls = rLower.includes('provisioning')
                                        ? 'bg-cyan-100/80 text-cyan-800'
                                        : (rLower.includes('assurance') || rLower.includes('sat'))
                                          ? 'bg-amber-100/80 text-amber-800'
                                          : 'bg-indigo-100/80 text-indigo-800';
                                      return (
                                        <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold leading-none ${roleCls}`}>
                                          {ptg.role}
                                        </span>
                                      );
                                    })()}
                                    {ptg.akunIkr ? (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold leading-none">
                                        {ptg.akunIkr}
                                      </span>
                                    ) : (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100/70 text-slate-400 font-medium leading-none italic">
                                        Belum Link IKR
                                      </span>
                                    )}
                                  </div>
                                  {ptg._freshnessLabel && (
                                    <span className={`text-[10px] shrink-0 font-medium ${ptg._isLocFresh ? 'text-emerald-600' : 'text-slate-400'}`}>
                                      {ptg._freshnessLabel}
                                    </span>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <div className="flex flex-col min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-sm font-medium truncate">{ptg.nama}</span>
                                  {ptg._distanceLabel && (
                                    <span className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border font-bold leading-none shrink-0 ${distPillCls}`}>
                                      <Icon name="navigation" size={9} />
                                      {ptg._distanceLabel}
                                    </span>
                                  )}
                                </div>
                                <span className="text-[10px] text-slate-400 font-normal">
                                  {ptg.username || ''}{ptg.username && ptg.stasiun ? ' • ' : ''}{ptg.stasiun ? toProperCase(ptg.stasiun) : ''}{ptg._freshnessLabel ? ` • ${ptg._freshnessLabel}` : ''}
                                </span>
                              </div>
                            )}
                            {isSelected && <Icon name="check" size={14} className="text-blue-600 shrink-0" />}
                          </div>
                        );
                      })}
                      {filteredPetugasList.length === 0 && (
                        <div className="px-3 py-4 text-xs text-slate-400 italic text-center">
                          Teknisi tidak ditemukan
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {newTicketHasCustomerCoords && newTicketNearestRecommendations.length > 0 && (
                  <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide flex items-center gap-1 mr-0.5">
                      <Icon name="navigation" size={10} className="text-emerald-600" />
                      Terdekat:
                    </span>
                    {newTicketNearestRecommendations.map((rec, idx) => {
                      const isPicked = newTicketPetugas === rec.nama;
                      const shortLabel = rec.nickName || String(rec.nama || '').split(' ').slice(0, 2).join(' ');
                      return (
                        <button
                          key={rec.id || idx}
                          type="button"
                          onClick={() => {
                            setNewTicketPetugas(rec.nama);
                            setNewTicketPetugasSearch('');
                            setNewTicketIsPetugasOpen(false);
                          }}
                          title={`${rec.nama}${rec.role ? ` (${rec.role})` : ''} · Jarak ~${rec._distanceLabel}${rec._freshnessLabel ? ` · Update ${rec._freshnessLabel}` : ''}`}
                          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer border ${
                            isPicked
                              ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/70'
                          }`}
                        >
                          {rec._isLocFresh && (
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isPicked ? 'bg-emerald-300' : 'bg-emerald-500'}`} />
                          )}
                          <span className="truncate max-w-[110px]">{shortLabel}</span>
                          <span className={`text-[10px] font-bold ${isPicked ? 'text-blue-100' : 'text-emerald-700'}`}>
                            {rec._distanceLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {newTicketHasCustomerCoords && selectedNewTicketPetugasObj?._distanceLabel && (
                  <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-600">
                    <Icon name="map-pin" size={12} className={selectedNewTicketPetugasObj._isLocToday ? 'text-emerald-600 shrink-0' : 'text-slate-400 shrink-0'} />
                    <span>
                      Posisi terakhir <strong className="text-slate-800">~{selectedNewTicketPetugasObj._distanceLabel}</strong> dari pelanggan
                      {selectedNewTicketPetugasObj._freshnessLabel ? (
                        <span className="text-slate-400"> · Update {selectedNewTicketPetugasObj._freshnessLabel}</span>
                      ) : null}
                    </span>
                  </div>
                )}
              </div>

              {/* STARLITE PARTNER WO STATUS BAR (SAAT INPUT DARI WO VISIT PARTNER) */}
              {newTicketPartnerVisit && newTicketPartnerVisit.isOpen && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/60 px-3 py-2.5 text-xs space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Icon name="link" size={13} className="text-blue-600 shrink-0" />
                      <span className="font-bold text-slate-700 whitespace-nowrap">Starlite WO</span>
                      <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 font-mono text-[10px] font-bold truncate">
                        {newTicketPartnerVisit.ticketNumber}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowManualVisitStarlitePicker((v) => !v)}
                      className="text-[11px] font-bold text-blue-600 hover:text-blue-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {showManualVisitStarlitePicker ? 'Tutup' : (selectedNewTicketStarliteIkrName ? 'Ubah' : 'Pilih Akun')}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-[11px] text-slate-600">
                    <span className="whitespace-nowrap">Tugaskan ke akun IKR:</span>
                    {selectedNewTicketStarliteIkrName ? (
                      <strong className="text-slate-800 break-words">{selectedNewTicketStarliteIkrName}</strong>
                    ) : (
                      <span className="text-amber-700 font-semibold">
                        {newTicketPetugas ? 'Belum cocok (pilih manual)' : 'Belum ditugaskan'}
                      </span>
                    )}
                  </div>

                  {showManualVisitStarlitePicker && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1.5 border-t border-blue-200/70">
                      <select
                        value={selectedPartnerId}
                        onChange={async (e) => {
                          const nextPid = e.target.value;
                          setSelectedPartnerId(nextPid);
                          setSelectedNewTicketStarliteIkrId('');
                          await loadTechsForPartnerVisit(nextPid);
                        }}
                        disabled={newTicketIsSaving || loadingTechs}
                        className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500 text-slate-700"
                      >
                        <option value="">Semua Mitra ({ikrPartners.length})</option>
                        {ikrPartners.map((p) => (
                          <option key={p.id} value={String(p.id)}>{p.name}</option>
                        ))}
                      </select>
                      <select
                        value={selectedNewTicketStarliteIkrId}
                        onChange={(e) => setSelectedNewTicketStarliteIkrId(e.target.value)}
                        disabled={newTicketIsSaving || loadingTechs}
                        className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500 text-slate-800"
                      >
                        <option value="">
                          {loadingTechs ? 'Memuat teknisi...' : '-- Pilih Akun IKR --'}
                        </option>
                        {(ikrTechs.length > 0 ? ikrTechs : allVisitStarliteTechs).map((t) => (
                          <option key={t.id} value={String(t.id)}>{t.name}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {/* 4. DESKRIPSI / CATATAN */}
              <div>
                <label className="text-[11px] font-bold text-slate-500 mb-1 block uppercase tracking-wider">
                  Deskripsi / Catatan <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows="2"
                  value={newTicketCatatan}
                  onChange={e => setNewTicketCatatan(e.target.value)}
                  placeholder="Catat detail keluhan pelanggan, situasi di lapangan, atau instruksi kepada teknisi..."
                  className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition-all resize-none h-[68px]"
                />
              </div>

              {/* 5. EVIDENCE FOTO LAPORAN PELANGGAN (1 FOTO) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                    Evidence Laporan Pelanggan {newTicketNoWo ? (
                      <span className="text-slate-400 font-normal lowercase text-[10px]">(opsional)</span>
                    ) : (
                      <span className="text-rose-500">*</span>
                    )}
                  </label>
                  {newTicketEvidencePreview && (
                    <button
                      type="button"
                      onClick={handleNewTicketEvidenceRemove}
                      disabled={newTicketIsSaving}
                      className="text-[11px] font-semibold text-rose-500 hover:text-rose-700 transition-colors flex items-center gap-1 cursor-pointer"
                    >
                      <Icon name="trash-2" size={12} /> Hapus Foto
                    </button>
                  )}
                </div>

                <input
                  type="file"
                  ref={newTicketFileInputRef}
                  onChange={handleNewTicketEvidenceChange}
                  accept="image/*"
                  className="hidden"
                  disabled={newTicketIsSaving}
                />

                {newTicketEvidencePreview ? (
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-2.5">
                    <div className="relative group shrink-0 w-12 h-12 rounded-lg overflow-hidden border border-slate-200 bg-slate-100 shadow-2xs">
                      <img
                        src={formatDirectImageUrl(newTicketEvidencePreview)}
                        alt="Preview Evidence"
                        className="w-full h-full object-cover"
                      />
                      <div
                        onClick={() => setSelectedEvidenceUrl(newTicketEvidencePreview)}
                        className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity cursor-pointer text-white"
                        title="Perbesar Foto"
                      >
                        <Icon name="maximize-2" size={14} />
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-slate-700 truncate">
                        {newTicketEvidenceFile?.name || 'evidence-foto.jpg'}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-[10px] text-slate-400">
                          {newTicketEvidenceFile?.size ? `${(newTicketEvidenceFile.size / 1024).toFixed(0)} KB • ` : ''}Foto terpilih
                        </span>
                        <span className="text-slate-300">•</span>
                        <button
                          type="button"
                          onClick={() => newTicketFileInputRef.current?.click()}
                          disabled={newTicketIsSaving}
                          className="text-[11px] font-bold text-blue-600 hover:text-blue-700 hover:underline flex items-center gap-0.5 cursor-pointer"
                        >
                          <Icon name="refresh-cw" size={10} /> Ganti
                        </button>
                        <span className="text-slate-300">•</span>
                        <button
                          type="button"
                          onClick={() => setSelectedEvidenceUrl(newTicketEvidencePreview)}
                          className="text-[11px] font-bold text-slate-600 hover:text-slate-800 hover:underline flex items-center gap-0.5 cursor-pointer"
                        >
                          <Icon name="eye" size={10} /> Lihat
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    onClick={() => !newTicketIsSaving && newTicketFileInputRef.current?.click()}
                    onDragOver={(e) => { e.preventDefault(); setNewTicketIsDragging(true); }}
                    onDragLeave={() => setNewTicketIsDragging(false)}
                    onDrop={handleNewTicketEvidenceDrop}
                    className={`w-full py-2.5 px-3 border-2 border-dashed rounded-xl transition-all flex items-center justify-center gap-2.5 text-center cursor-pointer ${newTicketIsDragging
                      ? 'border-amber-500 bg-amber-50/50'
                      : 'border-slate-200 bg-slate-50/60 hover:bg-amber-50/30 hover:border-amber-400'
                      } ${newTicketIsSaving ? 'opacity-50 cursor-not-allowed' : ''}`}
                  >
                    <div className="w-7 h-7 rounded-full bg-white border border-slate-200 shadow-2xs flex items-center justify-center text-amber-500 shrink-0">
                      <Icon name="camera" size={14} />
                    </div>
                    <div className="text-left flex-1 min-w-0">
                      <p className="text-xs font-bold text-slate-700 leading-tight">
                        {newTicketIsCompressing ? 'Mengompresi foto...' : 'Upload / Paste Foto Laporan'}
                      </p>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        Klik file, tarik foto, atau paste gambar (Ctrl+V)
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Footer Modal */}
            <div className="p-4 sm:p-5 border-t border-slate-100 bg-white shrink-0 space-y-3">
              {newTicketError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2.5 animate-fade">
                  <Icon name="alert-circle" size={15} className="text-rose-500 shrink-0 mt-0.5" />
                  <p className="text-xs font-semibold text-rose-700 leading-snug">{newTicketError}</p>
                </div>
              )}
              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => { setShowNewTicketModal(false); resetNewTicketModal(); }}
                  disabled={newTicketIsSaving}
                  className="px-5 py-2.5 text-sm font-bold text-slate-500 hover:bg-slate-100 rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleNewTicketSubmit}
                  disabled={newTicketIsSaving || newTicketIsCompressing}
                  className="px-6 py-2.5 text-sm font-bold text-white bg-amber-500 hover:bg-amber-600 rounded-xl shadow-md shadow-amber-500/30 transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 cursor-pointer"
                >
                  <Icon name={newTicketIsSaving ? 'loader-2' : 'save'} size={16} className={newTicketIsSaving ? 'animate-spin' : ''} />
                  {newTicketIsSaving ? 'Menyimpan...' : 'Buat Tiket'}
                </button>
              </div>
            </div>

          </div>
        </div>,
        document.body
      )}

      {/* ============================================================ */}
      {/* 1. SECTION KPI STATS & QUICK JUMP ANCHORS */}
      {/* ============================================================ */}
      <div id="section-kpi" className="space-y-3 shrink-0">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
          {/* Card 1: Total Tiket */}
          <div
            onClick={() => {
              setStatusFilter('');
              setTimeFilter('');
              setStationFilter('');
              setSearchTerm('');
              setCurrentPageVisit(1);
              setTimeout(() => document.getElementById('section-tickets')?.scrollIntoView({ behavior: 'smooth' }), 60);
            }}
            className="bg-white rounded-xl p-3 sm:p-5 border border-slate-200/80 flex items-center justify-between transition-all cursor-pointer"
          >
            <div className="min-w-0">
              <p className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider">Total Tiket</p>
              <p className="text-xl sm:text-2xl font-black text-slate-800 tracking-tight mt-0.5">{kpiStats.total}</p>
              <p className="text-[10px] text-blue-600 font-bold mt-1 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                {kpiStats.thisMonth} Tiket Bulan Ini
              </p>
            </div>
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 border border-blue-100/60 shadow-2xs">
              <Icon name="headset" size={20} />
            </div>
          </div>

          {/* Card 2: Tingkat Selesai */}
          <div
            onClick={() => {
              if (statusFilter === 'DONE') {
                setStatusFilter('');
                setTimeFilter('hari_ini');
              } else {
                setStatusFilter('DONE');
                setTimeFilter('');
                setStationFilter('');
                setSearchTerm('');
                setCurrentPageVisit(1);
              }
              setTimeout(() => document.getElementById('section-tickets')?.scrollIntoView({ behavior: 'smooth' }), 60);
            }}
            className="bg-white rounded-xl p-3 sm:p-5 border border-slate-200/80 flex items-center justify-between transition-all cursor-pointer"
          >
            <div className="min-w-0">
              <p className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider">Tingkat Selesai</p>
              <p className="text-xl sm:text-2xl font-black text-emerald-600 tracking-tight mt-0.5">{kpiStats.pct}%</p>
              <p className="text-[10px] text-slate-500 font-semibold mt-1">
                {kpiStats.done} dari {kpiStats.total} Selesai
              </p>
            </div>
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 border border-emerald-100/60 shadow-2xs">
              <Icon name="check-circle" size={20} />
            </div>
          </div>

          {/* Card 3: Rata-rata TTR */}
          <div className="bg-white rounded-xl p-3 sm:p-5 border border-slate-200/80 flex items-center justify-between transition-all">
            <div className="min-w-0">
              <p className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider">Rata-rata TTR</p>
              <p className="text-xl sm:text-2xl font-black text-purple-600 tracking-tight mt-0.5">{kpiStats.avgTTR}</p>
              <p className="text-[10px] text-slate-500 font-semibold mt-1">
                Waktu Penyelesaian
              </p>
            </div>
            <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0 border border-purple-100/60 shadow-2xs">
              <Icon name="clock" size={20} />
            </div>
          </div>

          {/* Card 4: Tiket Aktif / Open */}
          <div
            onClick={handleFilterActiveTickets}
            className="bg-white rounded-xl p-3 sm:p-5 border border-slate-200/80 flex items-center justify-between transition-all cursor-pointer"
          >
            <div className="min-w-0">
              <p className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider">Tiket Aktif (OPEN)</p>
              <p className={`text-xl sm:text-2xl font-black tracking-tight mt-0.5 ${kpiStats.open > 0 ? 'text-rose-600' : 'text-slate-800'}`}>
                {kpiStats.open}
              </p>
              <p className={`text-[10px] font-bold mt-1 ${kpiStats.open > 0 ? 'text-rose-500' : 'text-emerald-600'}`}>
                {kpiStats.open > 0 ? 'Perlu Ditindaklanjuti' : 'Semua Selesai'}
              </p>
            </div>
            <div className={`w-10 h-10 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center shrink-0 border shadow-2xs ${kpiStats.open > 0 ? 'bg-rose-50 text-rose-600 border-rose-200' : 'bg-slate-50 text-slate-400 border-slate-200'}`}>
              <Icon name="alert-triangle" size={20} />
            </div>
          </div>
        </div>
      </div>

      {/* ============================================================ */}
      {/* 1.5. SECTION TIKET VISIT PARTNER (WEB MITRA) */}
      {/* ============================================================ */}
      <div id="section-partner-visits" className="bg-white rounded-2xl border border-slate-200/80 mb-5 overflow-hidden transition-all duration-200">
        {/* Top Header Banner */}
        <div className="p-4 sm:p-5 border-b border-slate-100 bg-linear-to-r from-amber-500/5 via-orange-500/5 to-transparent flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center shrink-0 border border-amber-500/20 shadow-2xs">
              <Icon name="radio" size={20} className="text-amber-600 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-black text-slate-800 tracking-tight">
                  WO Visit Open
                </h2>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-300">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                  Portal Mitra
                </span>
                {partnerStats.needInputCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 animate-pulse">
                    <Icon name="alert-circle" size={12} />
                    {partnerStats.needInputCount} Perlu Diinput ke OpsTracker
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Visit, Ganti ONT & Rebinding ONT Portal Mitra
                {partnerLastSync && (
                  <span className="text-slate-400 ml-1.5 font-medium">
                    • Terakhir dicek {partnerLastSync.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} WIB
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Action buttons & counters */}
          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap justify-between sm:justify-end shrink-0">
            {/* Quick filter pills */}
            <div className="flex items-center p-0.5 bg-slate-100 rounded-xl border border-slate-200/60 text-xs font-bold whitespace-nowrap">
              <button
                type="button"
                onClick={() => setPartnerFilterMode('need_input')}
                className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${partnerFilterMode === 'need_input'
                  ? 'bg-white text-amber-700 shadow-2xs font-extrabold'
                  : 'text-slate-600 hover:text-slate-800'
                  }`}
              >
                <span>Perlu Input</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${partnerStats.needInputCount > 0
                  ? 'bg-rose-500 text-white font-black'
                  : 'bg-slate-200 text-slate-600'
                  }`}>
                  {partnerStats.needInputCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPartnerFilterMode('open')}
                className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${partnerFilterMode === 'open'
                  ? 'bg-white text-blue-700 shadow-2xs font-extrabold'
                  : 'text-slate-600 hover:text-slate-800'
                  }`}
              >
                <span>WO Open</span>
                <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-200 text-slate-600">
                  {partnerStats.openTickets.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPartnerFilterMode('all')}
                className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${partnerFilterMode === 'all'
                  ? 'bg-white text-slate-900 shadow-2xs font-extrabold'
                  : 'text-slate-600 hover:text-slate-800'
                  }`}
              >
                <span>Semua</span>
                <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-200 text-slate-600">
                  {partnerStats.total}
                </span>
              </button>
            </div>

            {/* Refresh Button */}
            <button
              type="button"
              onClick={loadPartnerVisits}
              disabled={isPartnerLoading}
              title="Sinkronkan Ulang dari Web Partner"
              className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 active:scale-95 transition-all disabled:opacity-50 cursor-pointer"
            >
              <Icon name="refresh-cw" size={16} className={isPartnerLoading ? 'animate-spin text-amber-600' : ''} />
            </button>

            {/* Collapse toggle */}
            <button
              type="button"
              onClick={() => setIsPartnerCardCollapsed(!isPartnerCardCollapsed)}
              title={isPartnerCardCollapsed ? "Buka Kartu" : "Tutup Kartu"}
              className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-all cursor-pointer"
            >
              <Icon name={isPartnerCardCollapsed ? "chevron-down" : "chevron-up"} size={16} />
            </button>
          </div>
        </div>

        {/* Card Body */}
        {!isPartnerCardCollapsed && (
          <div className="p-4 sm:p-5">
            {/* Error / Maintenance State */}
            {partnerError && (
              <div className={`mb-4 p-3.5 rounded-xl flex items-center justify-between text-xs border ${partnerError.includes('503') || partnerError.includes('pemeliharaan')
                ? 'bg-amber-50/80 border-amber-200 text-amber-800'
                : 'bg-rose-50 border-rose-200 text-rose-700'
                }`}>
                <div className="flex items-center gap-2.5">
                  <Icon
                    name={partnerError.includes('503') || partnerError.includes('pemeliharaan') ? 'alert-circle' : 'alert-triangle'}
                    size={18}
                    className={partnerError.includes('503') || partnerError.includes('pemeliharaan') ? 'text-amber-600 shrink-0' : 'text-rose-600 shrink-0'}
                  />
                  <div>
                    <span className="font-bold">{partnerError}</span>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Pencatatan dan operasional tiket di OpsTracker tetap berjalan normal.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={loadPartnerVisits}
                  className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-bold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer shrink-0 ml-3"
                >
                  Cek Ulang
                </button>
              </div>
            )}

            {/* Loading State */}
            {isPartnerLoading && (partnerVisits || []).length === 0 ? (
              <div className="py-10 flex flex-col items-center justify-center text-slate-400 gap-3">
                <Icon name="loader" size={26} className="animate-spin text-amber-500" />
                <p className="text-xs font-semibold">Mengambil data tiket visit hari ini dari Web Partner...</p>
              </div>
            ) : displayedPartnerVisits.length === 0 ? (
              <div className="py-8 text-center flex flex-col items-center justify-center bg-slate-50/70 border border-dashed border-slate-200 rounded-xl px-4">
                <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mb-2">
                  <Icon name="check" size={20} />
                </div>
                <p className="text-sm font-bold text-slate-700">
                  {partnerFilterMode === 'need_input'
                    ? 'Semua tiket visit yang open sudah tercatat di OpsTracker!'
                    : partnerFilterMode === 'open'
                      ? 'Tidak ada tiket WO visit yang masih open saat ini.'
                      : 'Tidak ada tiket visit pada kategori filter ini.'}
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  {partnerFilterMode === 'need_input' && partnerStats.total > 0
                    ? `Total ${partnerStats.total} tiket aktif/selesai hari ini terpantau (${partnerStats.recordedCount} tercatat di OpsTracker).`
                    : 'Seluruh tiket kunjungan gangguan termonitor dengan baik.'}
                </p>
                {partnerFilterMode === 'need_input' && partnerStats.total > 0 && (
                  <button
                    type="button"
                    onClick={() => setPartnerFilterMode('all')}
                    className="mt-3 px-3 py-1.5 text-xs font-bold text-blue-600 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors cursor-pointer"
                  >
                    Lihat Semua ({partnerStats.total} Tiket)
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {displayedPartnerVisits.map((item) => {
                  const isRecorded = isTicketAlreadyInOpsTracker(item);
                  return (
                    <div
                      key={item.id}
                      className={`p-4 rounded-xl border transition-all duration-150 flex flex-col justify-between ${isRecorded
                        ? 'bg-slate-50/60 border-slate-200/80 opacity-85 hover:opacity-100'
                        : 'bg-white border-amber-300/80 shadow-xs hover:shadow-md hover:border-amber-400'
                        }`}
                    >
                      <div>
                        {/* Header item: ID Pelanggan + Status Partner */}
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="px-2 py-0.5 rounded-md font-mono text-xs font-black bg-blue-50 text-blue-700 border border-blue-200">
                              {item.customerId || '-'}
                            </span>
                            {item.stationName && (
                              <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                {item.stationName}
                              </span>
                            )}
                            {item.taskLabel && item.taskType !== 'visit' && (
                              <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${item.taskBadgeColor || 'bg-slate-100 text-slate-700 border-slate-200'}`}>
                                {item.taskLabel}
                              </span>
                            )}
                          </div>
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${item.badgeColor || 'bg-slate-100 text-slate-700'}`}>
                            {item.statusLabel}
                          </span>
                        </div>

                        {/* Nama Pelanggan */}
                        <div className="mb-2">
                          <h3 className="text-sm font-black text-slate-800 tracking-tight leading-snug">
                            {item.customerName || 'Pelanggan Tanpa Nama'}
                          </h3>
                          <div className="text-[11px] text-slate-400 flex items-center gap-2 mt-0.5 flex-wrap">
                            <span>WO: {item.ticketNumber}</span>
                            {item.dateFormatted && (
                              <>
                                <span>•</span>
                                <span className={item.dateFormatted !== todayWib ? 'font-bold text-amber-600' : ''}>
                                  {item.dateFormatted === todayWib ? 'Hari Ini' : item.dateFormatted}
                                </span>
                              </>
                            )}
                            {item.timeFormatted && (
                              <>
                                <span>•</span>
                                <span>{item.timeFormatted}</span>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Kendala / Masalah */}
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 mb-3 text-xs">
                          <div className="font-bold text-slate-700 flex items-center gap-1.5">
                            <Icon name="alert-circle" size={13} className="text-rose-500 shrink-0" />
                            <span className="line-clamp-1">{item.problemCategory || 'Kategori tidak spesifik'}</span>
                          </div>
                          {(item.problemDescription || item.notes) && (
                            <p className="text-[11px] text-slate-500 mt-1 line-clamp-2 italic">
                              "{item.problemDescription || item.notes}"
                            </p>
                          )}
                          {item.odp && (
                            <div className="mt-1.5 pt-1.5 border-t border-slate-200/60 flex items-center gap-2 text-[10px] text-slate-500 font-mono">
                              <span>ODP: <strong className="text-slate-700">{item.odp}</strong>{item.port ? ` / P${item.port}` : ''}</span>
                              {item.snOnt && <span>• SN: {item.snOnt}</span>}
                            </div>
                          )}
                        </div>

                        {/* Info Teknisi / Lead */}
                        <div className="text-[11px] text-slate-500 mb-3 flex items-center justify-between">
                          <span className="truncate">
                            Lead: <strong className="text-slate-700">{item.leadName || '-'}</strong>
                          </span>
                          {item.teknisiName && item.teknisiName !== '-' && (
                            <span className="truncate">
                              Teknisi: <strong className="text-slate-700">{item.teknisiName}</strong>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Action Button */}
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                        {isRecorded ? (
                          <>
                            {item.isOpen && (
                              <button
                                type="button"
                                onClick={() => openReassignVisitModal(item)}
                                className={`px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shrink-0 border ${
                                  item.teknisiName && item.teknisiName !== '-'
                                    ? 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
                                    : 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600 shadow-2xs'
                                }`}
                                title={item.teknisiName && item.teknisiName !== '-' ? 'Alihkan Teknisi IKR di Web Partner' : 'Tugaskan Teknisi IKR di Web Partner'}
                              >
                                <Icon name="user-check" size={14} />
                                <span>{item.teknisiName && item.teknisiName !== '-' ? 'Alihkan' : 'Tugaskan'}</span>
                              </button>
                            )}
                            <div className="flex-1 py-2 px-3 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold flex items-center justify-center gap-1.5">
                              <Icon name="check" size={14} className="text-emerald-600" />
                              <span>Sudah Tercatat di OpsTracker</span>
                            </div>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleTriggerNewTicketFromPartner(item)}
                            className="w-full py-2 px-3 rounded-xl bg-linear-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 active:scale-[0.98] text-white text-xs font-bold shadow-2xs hover:shadow transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Icon name="zap" size={14} className="text-white fill-white" />
                            <span>{item.isOpen ? 'Input & Tugaskan' : 'Input ke OpsTracker'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
      {/* 2. UNIFIED CONTAINER: DAFTAR TIKET VISIT GANGGUAN */}
      {/* ============================================================ */}
      <div id="section-tickets" className="bg-white rounded-2xl border border-slate-200/80 relative z-20 flex flex-col mb-5">
        {/* HEADER KARTU: Judul + Counter + Tombol Input Baru */}
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white rounded-t-2xl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 border border-blue-100">
              <Icon name="list" size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  Daftar Tiket Visit Gangguan
                </h2>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums bg-slate-100 text-slate-700 border border-slate-200/80">
                  {filteredData.length} Tiket
                </span>
                {totalProaktifCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setTipeVisitFilter(prev => prev === 'PROAKTIF' ? '' : 'PROAKTIF')}
                    title="Klik untuk filter tiket Proaktif"
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums transition-colors flex items-center gap-1.5 cursor-pointer ${tipeVisitFilter === 'PROAKTIF'
                      ? 'bg-purple-600 text-white border border-purple-600'
                      : 'bg-purple-50 text-purple-700 border border-purple-200/80 hover:bg-purple-100'
                      }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${tipeVisitFilter === 'PROAKTIF' ? 'bg-white' : 'bg-purple-500'}`}></span>
                    <span>{totalProaktifCount} Proaktif</span>
                  </button>
                )}
                {totalWoPartnerCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setTipeVisitFilter(prev => prev === 'PARTNER' ? '' : 'PARTNER')}
                    title="Klik untuk filter tiket WO Partner"
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums transition-colors flex items-center gap-1.5 cursor-pointer ${tipeVisitFilter === 'PARTNER'
                      ? 'bg-blue-600 text-white border border-blue-600'
                      : 'bg-blue-50 text-blue-700 border border-blue-200/80 hover:bg-blue-100'
                      }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${tipeVisitFilter === 'PARTNER' ? 'bg-white' : 'bg-blue-500'}`}></span>
                    <span>{totalWoPartnerCount} WO Partner</span>
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Monitoring dan kelola penanganan tiket perbaikan gangguan teknisi
              </p>
            </div>
          </div>

          <button
            id="btn-input-tiket-baru"
            onClick={() => setShowNewTicketModal(true)}
            className="flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors active:scale-95 whitespace-nowrap shrink-0 w-full sm:w-auto cursor-pointer"
          >
            <Icon name="plus-circle" size={17} />
            <span>Input Tiket Baru</span>
          </button>
        </div>

        {/* TOOLBAR FILTER & PENCARIAN */}
        <div className="p-3.5 sm:p-4 bg-white border-b border-slate-100 flex flex-col lg:flex-row gap-3 items-start lg:items-center justify-between relative z-30">
          {/* Pencarian Teks */}
          <div className="relative w-full lg:w-96 shrink-0">
            <Icon name="search" className="absolute left-3.5 top-1/2 transform -translate-y-1/2 text-slate-400" size={16} />
            <input
              type="text"
              placeholder="Cari ID, Nama Pelanggan, atau Keluhan..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-4 py-2.5 bg-slate-50/70 focus:bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 text-base sm:text-sm transition-colors placeholder:text-slate-400"
            />
          </div>

          {/* Custom Filters */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-2.5 w-full lg:w-auto">
            {/* 1. FILTER STASIUN */}
            <div className={`relative w-full sm:w-36 lg:w-44 ${isStationDropdownOpen ? 'z-[62]' : 'z-[60]'}`}>
              {isStationDropdownOpen && <div className="fixed inset-0 z-[55]" onClick={() => setIsStationDropdownOpen(false)}></div>}
              <div
                onClick={() => toggleDropdown('station')}
                className={`w-full px-3 py-2.5 sm:px-3.5 bg-white border ${isStationDropdownOpen ? 'border-blue-500 ring-2 ring-blue-500/15' : 'border-slate-200 hover:border-slate-300'} rounded-xl text-xs font-semibold flex justify-between items-center cursor-pointer transition-colors relative z-[56]`}
              >
                <div className="flex items-center gap-1.5 sm:gap-2 truncate">
                  <Icon name="map-pin" size={14} className="text-slate-400 shrink-0" />
                  <span className="truncate text-slate-700">{stationFilter || 'Semua Stasiun'}</span>
                </div>
                <Icon name={isStationDropdownOpen ? "chevron-up" : "chevron-down"} size={14} className="text-slate-400 shrink-0 ml-1" />
              </div>

              {isStationDropdownOpen && (
                <div className="absolute right-0 sm:left-0 top-full mt-1.5 min-w-[150px] w-full sm:w-max bg-white border border-slate-100 shadow-xl rounded-xl py-1.5 z-[60] animate-dropdown overflow-y-auto max-h-56">
                  <div onClick={() => { setStationFilter(''); setIsStationDropdownOpen(false); }} className={`px-4 py-2 text-xs cursor-pointer transition-colors flex items-center whitespace-nowrap ${stationFilter === '' ? 'bg-blue-50 text-blue-700 font-bold' : 'text-slate-600 hover:bg-slate-50'}`}>
                    Semua Stasiun {stationFilter === '' && <Icon name="check" size={12} className="ml-auto pl-3 text-blue-600" />}
                  </div>
                  {uniqueStations.map(st => (
                    <div key={st} onClick={() => { setStationFilter(st); setIsStationDropdownOpen(false); }} className={`px-4 py-2 text-xs cursor-pointer transition-colors flex items-center whitespace-nowrap ${stationFilter === st ? 'bg-blue-50 text-blue-700 font-bold' : 'text-slate-600 hover:bg-slate-50'}`}>
                      {st} {stationFilter === st && <Icon name="check" size={12} className="ml-auto pl-3 text-blue-600" />}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 2. FILTER WAKTU */}
            <div className={`relative w-full sm:w-36 lg:w-44 ${isTimeDropdownOpen ? 'z-[62]' : 'z-[60]'}`}>
              {isTimeDropdownOpen && <div className="fixed inset-0 z-[55]" onClick={() => setIsTimeDropdownOpen(false)}></div>}
              <div
                onClick={() => toggleDropdown('time')}
                className={`w-full px-3 py-2.5 sm:px-3.5 bg-white border ${isTimeDropdownOpen ? 'border-blue-500 ring-2 ring-blue-500/15' : 'border-slate-200 hover:border-slate-300'} rounded-xl text-xs font-semibold flex justify-between items-center cursor-pointer transition-colors relative z-[56]`}
              >
                <div className="flex items-center gap-1.5 sm:gap-2 truncate">
                  <Icon name="calendar" size={14} className="text-slate-400 shrink-0" />
                  <span className="truncate text-slate-700">{timeOptionsList.find(o => o.val === timeFilter)?.label || 'Semua Waktu'}</span>
                </div>
                <Icon name={isTimeDropdownOpen ? "chevron-up" : "chevron-down"} size={14} className="text-slate-400 shrink-0 ml-1" />
              </div>

              {isTimeDropdownOpen && (
                <div className="absolute right-0 sm:left-0 top-full mt-1.5 min-w-[150px] w-full sm:w-max bg-white border border-slate-100 shadow-xl rounded-xl py-1.5 z-[60] animate-dropdown overflow-hidden">
                  {timeOptionsList.map(opt => (
                    <div key={opt.val} onClick={() => { setTimeFilter(opt.val); setIsTimeDropdownOpen(false); }} className={`px-4 py-2 text-xs cursor-pointer transition-colors flex items-center whitespace-nowrap ${timeFilter === opt.val ? 'bg-blue-50 text-blue-700 font-bold' : 'text-slate-600 hover:bg-slate-50'}`}>
                      {opt.label} {timeFilter === opt.val && <Icon name="check" size={12} className="ml-auto pl-3 text-blue-600" />}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 3. FILTER STATUS */}
            <div className={`relative w-full sm:w-40 lg:w-48 col-span-2 sm:col-span-1 ${isStatusDropdownOpen ? 'z-[62]' : 'z-[60]'}`}>
              {isStatusDropdownOpen && <div className="fixed inset-0 z-[55]" onClick={() => setIsStatusDropdownOpen(false)}></div>}
              <div
                onClick={() => toggleDropdown('status')}
                className={`w-full px-3 py-2.5 sm:px-3.5 bg-white border ${isStatusDropdownOpen ? 'border-blue-500 ring-2 ring-blue-500/15' : 'border-slate-200 hover:border-slate-300'} rounded-xl text-xs font-semibold flex justify-between items-center cursor-pointer transition-colors relative z-[56]`}
              >
                <span className="truncate text-slate-700">
                  {statusOptionsList.find(o => o.val === statusFilter)?.label || 'Semua Tiket'}
                </span>
                <Icon name={isStatusDropdownOpen ? "chevron-up" : "chevron-down"} size={14} className="text-slate-400 shrink-0 ml-2" />
              </div>

              {isStatusDropdownOpen && (
                <div className="absolute right-0 sm:left-0 top-full mt-1.5 min-w-[150px] w-full sm:w-max bg-white border border-slate-100 shadow-xl rounded-xl py-1.5 z-[60] animate-dropdown overflow-hidden">
                  {statusOptionsList.map(opt => (
                    <div key={opt.val} onClick={() => { setStatusFilter(opt.val); setIsStatusDropdownOpen(false); }} className={`px-4 py-2.5 text-xs cursor-pointer transition-colors flex items-center whitespace-nowrap ${statusFilter === opt.val ? 'bg-blue-50 text-blue-700 font-bold' : 'text-slate-600 hover:bg-slate-50'}`}>
                      {opt.label} {statusFilter === opt.val && <Icon name="check" size={14} className="ml-auto pl-3 text-blue-600" />}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 4. FILTER TIPE WO */}
            <div className={`relative w-full sm:w-36 lg:w-44 col-span-2 sm:col-span-1 ${isTipeDropdownOpen ? 'z-[62]' : 'z-[60]'}`}>
              {isTipeDropdownOpen && <div className="fixed inset-0 z-[55]" onClick={() => setIsTipeDropdownOpen(false)}></div>}
              <div
                onClick={() => toggleDropdown('tipe')}
                className={`w-full px-3 py-2.5 sm:px-3.5 bg-white border ${isTipeDropdownOpen ? 'border-blue-500 ring-2 ring-blue-500/15' : 'border-slate-200 hover:border-slate-300'} rounded-xl text-xs font-semibold flex justify-between items-center cursor-pointer transition-colors relative z-[56]`}
              >
                <div className="flex items-center gap-1.5 truncate">
                  <Icon name={tipeVisitFilter === 'PARTNER' ? "ticket" : (tipeVisitFilter === 'PROAKTIF' ? "zap" : "layers")} size={14} className={tipeVisitFilter === 'PARTNER' ? "text-blue-500 shrink-0" : (tipeVisitFilter === 'PROAKTIF' ? "text-purple-500 shrink-0" : "text-slate-400 shrink-0")} />
                  <span className="truncate text-slate-700">
                    {tipeOptionsList.find(o => o.val === tipeVisitFilter)?.label || 'Semua Tipe WO'}
                  </span>
                </div>
                <Icon name={isTipeDropdownOpen ? "chevron-up" : "chevron-down"} size={14} className="text-slate-400 shrink-0 ml-1" />
              </div>

              {isTipeDropdownOpen && (
                <div className="absolute right-0 sm:left-0 top-full mt-1.5 min-w-[150px] w-full sm:w-max bg-white border border-slate-100 shadow-xl rounded-xl py-1.5 z-[60] animate-dropdown overflow-hidden">
                  {tipeOptionsList.map(opt => (
                    <div key={opt.val} onClick={() => { setTipeVisitFilter(opt.val); setIsTipeDropdownOpen(false); }} className={`px-4 py-2.5 text-xs cursor-pointer transition-colors flex items-center whitespace-nowrap ${tipeVisitFilter === opt.val ? 'bg-blue-50 text-blue-700 font-bold' : 'text-slate-600 hover:bg-slate-50'}`}>
                      {opt.label} {tipeVisitFilter === opt.val && <Icon name="check" size={14} className="ml-auto pl-3 text-blue-600" />}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>


        {/* TAMPILAN MOBILE: KARTU TIKET KHUSUS MOBILE */}
        <div className="sm:hidden p-2.5 sm:p-3 space-y-2.5 sm:space-y-3 overflow-y-auto flex-1 custom-scrollbar min-h-0">
          {currentDataVisit.map((item, idx) => {
            let waLink = "";
            if (item.nomorHp) {
              let no = String(item.nomorHp).replace(/\D/g, '');
              if (no.startsWith('0')) no = '62' + no.substring(1);
              waLink = `https://wa.me/${no}`;
            }

            const tStr = String(item.timestamp || '');
            let displayDate = '-';
            let displayTime = '';
            if (tStr) {
              const parts = tStr.split(/[T ]/);
              const parsedDate = parts[0] ? standardizeDate(parts[0]) : '';
              if (parsedDate) {
                const dateParts = parsedDate.split('-');
                if (dateParts.length === 3) {
                  const y = dateParts[0];
                  const m = parseInt(dateParts[1], 10);
                  const d = parseInt(dateParts[2], 10);
                  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Ags', 'Sep', 'Okt', 'Nov', 'Des'];
                  displayDate = `${d} ${months[m - 1]} ${y}`;
                } else {
                  displayDate = parsedDate;
                }
              }
              if (parts[1]) {
                displayTime = parts[1].substring(0, 5) + ' WIB';
              }
            }

            const isDone = ['DONE', 'SELESAI', 'CLOSED', 'CLOSE'].includes(String(item.status || '').toUpperCase());
            const ttrString = isDone ? calculateTTR(item.timestamp, item.waktuClose) : null;

            return (
              <div key={idx} className="bg-white p-3 rounded-xl border border-slate-200/80 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <h4 className="text-xs font-bold text-slate-800 truncate">{item.namaPelanggan || 'Tanpa Nama'}</h4>
                      <span className="text-[9px] font-mono font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded shrink-0">{item.idPelanggan || '-'}</span>
                    </div>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <span className="text-[8.5px] uppercase font-bold text-slate-400 shrink-0">{toProperCase(item.stasiun)}</span>
                      {(() => {
                        const woNum = item.noWo || item.no_wo || '';
                        const tipeUpper = String(item.tipeVisit || item.tipe_visit || '').toUpperCase();
                        const isWo = Boolean(woNum) || tipeUpper.includes('WO');
                        return (
                          <>
                            {isWo ? (
                              <span
                                className="inline-flex items-center px-1.5 py-0.5 rounded text-[8.5px] font-bold font-mono bg-blue-50 text-blue-700 border border-blue-200 max-w-[160px] truncate"
                                title={woNum ? `WO: ${woNum}` : 'WO'}
                              >
                                {woNum ? `WO: ${woNum.length > 18 ? `${woNum.slice(0, 8)}...${woNum.slice(-4)}` : woNum}` : 'WO'}
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[8.5px] font-bold font-mono uppercase bg-purple-50 text-purple-700 border border-purple-200 shrink-0">
                                PROAKTIF
                              </span>
                            )}
                            {tipeUpper === 'WO_REBINDING' && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[8.5px] font-bold bg-teal-50 text-teal-700 border border-teal-200 shrink-0">
                                Rebinding ONT
                              </span>
                            )}
                            {tipeUpper === 'WO_REPLACEMENT' && (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[8.5px] font-bold bg-violet-50 text-violet-700 border border-violet-200 shrink-0">
                                Ganti ONT
                              </span>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isDone && ttrString && (
                      <span className="px-1.5 py-0.5 rounded text-[8px] font-bold bg-emerald-100/90 text-emerald-800 border border-emerald-300/80 flex items-center gap-1">
                        <Icon name="clock" size={9} className="text-emerald-600" /> TTR: {ttrString}
                      </span>
                    )}
                    <span className={`px-2 py-0.5 rounded text-[8px] font-bold uppercase tracking-wider ${isDone ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}`}>
                      {isDone ? 'DONE' : 'OPEN'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[9px] text-slate-500 pt-1 border-t border-slate-50">
                  <div className="flex items-center gap-1">
                    <Icon name="clock" size={10} className="text-blue-500" />
                    <span>{displayDate} {displayTime && `\u2022 ${displayTime}`}</span>
                  </div>
                  <div className="flex flex-col items-end gap-0.5 text-right">
                    <div className="flex items-center gap-1">
                      <Icon name="user" size={10} className="text-purple-500" />
                      <span className="font-semibold text-slate-700">{item.petugas || 'Belum Ada'}</span>
                    </div>
                    {item.assignedBy && (
                      <span className="text-[8.5px] text-slate-400">
                        Assigned by: <span className="font-medium text-slate-600">{item.assignedBy}</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Keluhan & Catatan */}
                <div className="text-[10px] text-slate-700 bg-slate-50 p-2.5 rounded-lg border border-slate-100 space-y-1">
                  <div className="flex items-center gap-1 text-rose-600 font-bold">
                    <Icon name="alert-triangle" size={11} />
                    <span>{item.keluhan || 'Gangguan'}</span>
                  </div>
                  <p className="text-[9.5px] text-slate-600 leading-snug">{item.catatan || '-'}</p>
                  {item.evidenceLaporan && (
                    <div className="pt-1.5 border-t border-slate-200/60 flex items-center justify-between">
                      <span className="text-[9px] text-blue-700 font-bold uppercase tracking-wider">Evidence Laporan:</span>
                      <button
                        type="button"
                        onClick={() => setSelectedEvidenceModal({
                          url: item.evidenceLaporan,
                          type: 'laporan',
                          title: `Evidence Laporan - ${item.namaPelanggan || 'Pelanggan'}`
                        })}
                        className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[9.5px] font-bold rounded border border-blue-200 transition-colors cursor-pointer"
                      >
                        <Icon name="image" size={11} className="text-blue-500" />
                        <span>Lihat Foto Laporan</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Perbaikan & Tindakan */}
                {isDone && (item.tindakan || item.perbaikan || item.evidencePerbaikan) && (
                  <div className="text-[10px] text-emerald-800 bg-emerald-50/70 p-2.5 rounded-lg border border-emerald-100 space-y-1">
                    <div className="flex items-center gap-1 font-bold text-[8.5px] uppercase tracking-wider text-emerald-700">
                      <Icon name="check-circle" size={11} />
                      <span>Tindakan:</span>
                    </div>
                    <p className="text-[9.5px] font-medium leading-snug">{item.tindakan || item.perbaikan || 'Selesai ditangani'}</p>
                    {(item.material || item.usedMaterials) && (
                      <p className="text-[9px] text-slate-500 pt-1 border-t border-emerald-100/60 mt-1">Material: {item.material || item.usedMaterials}</p>
                    )}
                    {item.evidencePerbaikan && (
                      <div className="pt-1.5 border-t border-emerald-200/60 flex items-center justify-between">
                        <span className="text-[9px] text-emerald-700 font-bold uppercase tracking-wider">Evidence Perbaikan:</span>
                        <button
                          type="button"
                          onClick={() => setSelectedEvidenceModal({
                            url: item.evidencePerbaikan,
                            type: 'perbaikan',
                            title: `Evidence Perbaikan - ${item.namaPelanggan || 'Pelanggan'}`
                          })}
                          className="inline-flex items-center gap-1 px-2 py-0.5 bg-white hover:bg-emerald-100 text-emerald-800 text-[9.5px] font-bold rounded border border-emerald-300 transition-colors cursor-pointer"
                        >
                          <Icon name="image" size={11} className="text-emerald-600" />
                          <span>Lihat Foto Perbaikan</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Aksi & Kontak */}
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-50">
                  <div className="flex items-center gap-2">
                    {waLink && (
                      <a href={waLink} target="_blank" rel="noreferrer" className="p-1.5 bg-emerald-50 text-emerald-600 rounded-lg text-[10px] font-bold flex items-center gap-1 border border-emerald-200">
                        <Icon name="phone" size={11} /> WA
                      </a>
                    )}
                    {item.latitude && item.longitude && (
                      <a href={`https://maps.google.com/?q=${item.latitude},${item.longitude}`} target="_blank" rel="noreferrer" className="p-1.5 bg-blue-50 text-blue-600 rounded-lg text-[10px] font-bold flex items-center gap-1 border border-blue-200">
                        <Icon name="map-pin" size={11} /> Peta
                      </a>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {!isDone ? (
                      <button
                        onClick={() => setResolveTarget(item)}
                        className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-[10px] font-bold flex items-center gap-1 shadow-sm active:scale-95 transition-all"
                      >
                        <Icon name="check-circle" size={11} /> Selesaikan
                      </button>
                    ) : null}
                    <button
                      onClick={() => setDeleteTarget(item)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                      title="Hapus Tiket"
                    >
                      <Icon name="trash-2" size={13} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          {currentDataVisit.length === 0 && enrichedVisitData.length === 0 && (
            <div className="py-12 text-center text-slate-400 bg-slate-50 rounded-xl border border-slate-100">
              <Icon name="inbox" size={32} className="mx-auto mb-2 text-slate-300" />
              <p className="text-xs font-bold text-slate-500">Belum ada data tiket gangguan di server</p>
            </div>
          )}
          {currentDataVisit.length === 0 && enrichedVisitData.length > 0 && (
            <div className="py-12 text-center text-slate-400 bg-slate-50 rounded-xl border border-slate-100">
              <Icon name="search" size={32} className="mx-auto mb-2 text-slate-300" />
              <p className="text-xs font-bold text-slate-500">Tidak ada data tiket yang sesuai filter saat ini</p>
            </div>
          )}
        </div>

        {/* TAMPILAN DESKTOP: TABEL PENUH */}
        <div className="hidden sm:block overflow-x-auto flex-1 custom-scrollbar">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50/80 text-slate-500 font-semibold border-b border-slate-200/80 text-[11.5px] uppercase tracking-wider sticky top-0 z-10">
              <tr>
                <th className="px-4 py-3">Pelanggan &amp; Waktu</th>
                <th className="px-4 py-3">Keluhan &amp; Catatan</th>
                <th className="px-4 py-3">Perbaikan</th>
                <th className="px-4 py-3">Data Teknis</th>
                <th className="px-4 py-3 text-center">Petugas</th>
                <th className="px-4 py-3 text-center w-[148px] min-w-[148px]">Status &amp; Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {currentDataVisit.map((item, idx) => {

                let waLink = "";
                if (item.nomorHp) {
                  let no = String(item.nomorHp).replace(/\D/g, '');
                  if (no.startsWith('0')) no = '62' + no.substring(1);
                  waLink = `https://wa.me/${no}`;
                }

                const tStr = String(item.timestamp || '');
                let displayDate = '-';
                let displayTime = '';
                if (tStr) {
                  const parts = tStr.split(/[T ]/);
                  const parsedDate = parts[0] ? standardizeDate(parts[0]) : '';
                  if (parsedDate) {
                    const dateParts = parsedDate.split('-');
                    if (dateParts.length === 3) {
                      const y = dateParts[0];
                      const m = parseInt(dateParts[1], 10);
                      const d = parseInt(dateParts[2], 10);
                      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Ags', 'Sep', 'Okt', 'Nov', 'Des'];
                      displayDate = `${d} ${months[m - 1]} ${y}`;
                    } else {
                      displayDate = parsedDate;
                    }
                  }
                  if (parts[1]) {
                    displayTime = parts[1].substring(0, 5) + ' WIB';
                  }
                }

                const isItemDone = ['DONE', 'SELESAI', 'CLOSED', 'CLOSE'].includes(String(item.status || '').toUpperCase());
                const ttrItemString = isItemDone ? calculateTTR(item.timestamp, item.waktuClose) : null;

                return (
                  <tr key={idx} className="hover:bg-slate-50/70 group transition-colors">
                    {/* 1. PELANGGAN, WAKTU & KONTAK */}
                    <td className="px-4 py-3.5 align-top min-w-[215px] max-w-[245px]">
                      <div className="flex items-center gap-1.5 flex-wrap mb-1">
                        <span className="font-mono text-[11.5px] font-semibold text-slate-500 tabular-nums">
                          {item.idPelanggan || '-'}
                        </span>
                        {(() => {
                          const woNum = item.noWo || item.no_wo || '';
                          const tipeUpper = String(item.tipeVisit || item.tipe_visit || '').toUpperCase();
                          const isWo = Boolean(woNum) || tipeUpper.includes('WO');
                          return (
                            <>
                              {isWo ? (
                                <span
                                  className="inline-flex items-center px-1.5 py-0.5 rounded text-[10.5px] font-semibold tabular-nums bg-blue-50 text-blue-700 border border-blue-200/80 max-w-[180px] truncate"
                                  title={woNum ? `WO: ${woNum}` : 'WO'}
                                >
                                  {woNum ? `WO: ${woNum.length > 18 ? `${woNum.slice(0, 8)}...${woNum.slice(-4)}` : woNum}` : 'WO'}
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10.5px] font-semibold uppercase tracking-wide bg-purple-50 text-purple-700 border border-purple-200/80">
                                  PROAKTIF
                                </span>
                              )}
                              {tipeUpper === 'WO_REBINDING' && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-teal-50 text-teal-700 border border-teal-200/80">
                                  Rebinding ONT
                                </span>
                              )}
                              {tipeUpper === 'WO_REPLACEMENT' && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-violet-50 text-violet-700 border border-violet-200/80">
                                  Ganti ONT
                                </span>
                              )}
                            </>
                          );
                        })()}
                      </div>

                      <div className="font-semibold text-slate-900 text-[13.5px] leading-snug">
                        {item.namaPelanggan || 'Tanpa Nama'}
                      </div>

                      <div className="mt-1 flex items-center gap-3 text-[11.5px]">
                        {waLink ? (
                          <a href={waLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-emerald-600 hover:text-emerald-700 font-medium tabular-nums transition-colors">
                            <Icon name="phone" size={11.5} /> {item.nomorHp}
                          </a>
                        ) : (
                          <span className="text-slate-400 inline-flex items-center gap-1"><Icon name="phone" size={11.5} /> -</span>
                        )}
                        {item.latitude && item.longitude && (
                          <a href={`https://maps.google.com/?q=${item.latitude},${item.longitude}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-700 font-medium transition-colors">
                            <Icon name="map-pin" size={11.5} /> Peta
                          </a>
                        )}
                      </div>

                      <div className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-slate-500 tabular-nums">
                        <span className="font-medium text-slate-500">{displayDate}</span>
                        {displayTime && (
                          <>
                            <span className="text-slate-300">·</span>
                            <span className="text-blue-600 font-medium">{displayTime}</span>
                          </>
                        )}
                      </div>
                    </td>

                    {/* 2. KELUHAN & CATATAN */}
                    <td className="px-4 py-3.5 align-top min-w-[205px] max-w-[265px]">
                      <div className="space-y-1.5">
                        <div className="text-[11.5px] text-slate-800 font-medium leading-relaxed break-words whitespace-normal">
                          <span className="text-[10.5px] font-semibold uppercase tracking-wide text-rose-600 mr-1.5">Keluhan:</span>
                          {item.keluhan || 'Tanpa Keluhan'}
                        </div>

                        <div className="text-[11.5px] text-slate-600 leading-relaxed break-words whitespace-normal">
                          <span className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400 mr-1.5">Catatan:</span>
                          {item.catatan || '-'}
                        </div>

                        {item.evidenceLaporan && (
                          <div className="pt-0.5">
                            <button
                              type="button"
                              onClick={() => setSelectedEvidenceModal({
                                url: item.evidenceLaporan,
                                type: 'laporan',
                                title: `Evidence Laporan - ${item.namaPelanggan || 'Pelanggan'}`
                              })}
                              className="inline-flex items-center gap-1.5 px-2 py-1 bg-white hover:bg-blue-50 text-blue-600 text-[11.5px] font-semibold rounded-lg border border-slate-200 hover:border-blue-200 transition-colors cursor-pointer"
                              title="Lihat foto evidence laporan kendala pelanggan"
                            >
                              <Icon name="image" size={12.5} className="text-blue-500" />
                              <span>Evidence Laporan</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </td>

                    {/* 3. PERBAIKAN */}
                    <td className="px-4 py-3.5 align-top min-w-[215px] max-w-[275px]">
                      {isItemDone && (item.tindakan || item.perbaikan || item.evidencePerbaikan) ? (
                        <div className="space-y-1.5">
                          <div className="text-[11.5px] text-slate-800 font-medium leading-relaxed break-words whitespace-normal">
                            <span className="text-[10.5px] font-semibold uppercase tracking-wide text-emerald-700 mr-1.5">Tindakan:</span>
                            {item.tindakan || item.perbaikan || 'Selesai ditangani'}
                          </div>

                          {(item.material || item.usedMaterials) && (
                            <div className="text-[11.5px] text-slate-600 leading-relaxed break-words whitespace-normal">
                              <span className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-400 mr-1.5">Material:</span>
                              {item.material || item.usedMaterials}
                            </div>
                          )}

                          {item.evidencePerbaikan && (
                            <div className="pt-0.5">
                              <button
                                type="button"
                                onClick={() => setSelectedEvidenceModal({
                                  url: item.evidencePerbaikan,
                                  type: 'perbaikan',
                                  title: `Evidence Perbaikan - ${item.namaPelanggan || 'Pelanggan'}`
                                })}
                                className="inline-flex items-center gap-1.5 px-2 py-1 bg-white hover:bg-emerald-50 text-emerald-700 text-[11.5px] font-semibold rounded-lg border border-slate-200 hover:border-emerald-200 transition-colors cursor-pointer"
                                title="Lihat foto evidence hasil perbaikan teknisi"
                              >
                                <Icon name="check-circle" size={12.5} className="text-emerald-600" />
                                <span>Evidence Perbaikan</span>
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-slate-400 text-[11.5px]">
                          <Icon name="clock" size={11.5} className="text-slate-300 shrink-0" />
                          <span>Belum diselesaikan</span>
                        </span>
                      )}
                    </td>

                    {/* 4. DATA TEKNIS */}
                    <td className="px-4 py-3.5 align-top whitespace-nowrap">
                      <div className="space-y-1 text-[11.5px]">
                        <div className="flex items-center gap-2">
                          <span className="text-slate-400 font-semibold w-12">Stasiun</span>
                          <span className="font-semibold text-slate-700">{toProperCase(item.stasiun) || '-'}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-slate-400 font-semibold w-12">ODP</span>
                          <span className="font-mono font-semibold text-slate-700 tabular-nums">
                            {item.kodeOdp || item.odpAktual || '-'} (P.{item.port || item.portOdp || '-'})
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-slate-400 font-semibold w-12">SN</span>
                          <span className="font-mono font-medium text-slate-600 tabular-nums">{item.snOnt || '-'}</span>
                        </div>
                      </div>
                    </td>

                    {/* 5. PETUGAS */}
                    <td className="px-4 py-3.5 align-top text-center whitespace-nowrap">
                      {item.petugas ? (
                        <div className="inline-flex flex-col items-center">
                          <div className="w-7 h-7 rounded-full bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center font-semibold text-[11.5px] mb-1">
                            {String(item.petugas).charAt(0).toUpperCase()}
                          </div>
                          <span className="text-[11.5px] font-medium text-slate-700">{item.petugas}</span>
                          {item.assignedBy && (
                            <span className="text-[10px] text-slate-400 mt-0.5">
                              Assigned by: <span className="font-medium text-slate-600">{item.assignedBy}</span>
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11.5px] text-slate-400">-</span>
                      )}
                    </td>

                    {/* 6. STATUS & AKSI */}
                    <td className="px-4 py-3.5 text-center align-top w-[148px] min-w-[148px]">
                      <div className="flex flex-col gap-1.5 items-center w-full">
                        {!isItemDone && item._partnerVisit?.isOpen && (
                          <button
                            type="button"
                            onClick={() => openReassignVisitModal(item._partnerVisit)}
                            className={`flex items-center justify-center gap-1.5 w-full py-1.5 px-2.5 whitespace-nowrap rounded-lg transition-colors text-[10.5px] font-semibold border cursor-pointer ${
                              item._partnerVisit.teknisiName && item._partnerVisit.teknisiName !== '-'
                                ? 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
                                : 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600'
                            }`}
                            title={item._partnerVisit.teknisiName && item._partnerVisit.teknisiName !== '-' ? 'Alihkan Teknisi IKR di Web Partner' : 'Tugaskan Teknisi IKR di Web Partner'}
                          >
                            <Icon name="user-check" size={12} className="shrink-0" />
                            <span>{item._partnerVisit.teknisiName && item._partnerVisit.teknisiName !== '-' ? 'Alihkan IKR' : 'Tugaskan IKR'}</span>
                          </button>
                        )}

                        {!isItemDone ? (
                          <button
                            onClick={() => setResolveTarget(item)}
                            className="flex items-center justify-center gap-1.5 w-full py-1.5 px-2.5 whitespace-nowrap bg-amber-50 hover:bg-emerald-50 text-amber-700 hover:text-emerald-700 border border-amber-200/80 hover:border-emerald-300 rounded-lg transition-colors group cursor-pointer"
                            title="Klik untuk menyelesaikan tiket"
                          >
                            <Icon name="clock" size={13} className="group-hover:hidden shrink-0" />
                            <Icon name="check-circle" size={13} className="hidden group-hover:block shrink-0" />
                            <span className="text-[10.5px] font-semibold uppercase tracking-wide group-hover:hidden">OPEN</span>
                            <span className="text-[10.5px] font-semibold uppercase tracking-wide hidden group-hover:block">Selesaikan</span>
                          </button>
                        ) : (
                          <div className="flex flex-col items-center justify-center gap-1 w-full">
                            <span className="inline-flex items-center justify-center gap-1 w-full py-1.5 px-2.5 whitespace-nowrap bg-emerald-50 text-emerald-700 border border-emerald-200/80 rounded-lg text-[10.5px] font-semibold uppercase tracking-wide">
                              <Icon name="check" size={12} className="shrink-0" /> Selesai
                            </span>
                            {ttrItemString && (
                              <span className="text-[10.5px] font-medium text-slate-500 tabular-nums">
                                TTR: {ttrItemString}
                              </span>
                            )}
                          </div>
                        )}

                        <button
                          onClick={() => setDeleteTarget(item)}
                          className="flex items-center justify-center gap-1 w-full py-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all text-[10.5px] font-semibold opacity-0 group-hover:opacity-100 cursor-pointer"
                        >
                          <Icon name="trash-2" size={12} /> Hapus
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {currentDataVisit.length === 0 && enrichedVisitData.length === 0 && (
                <tr>
                  <td colSpan="6" className="px-4 py-16 text-center">
                    <div className="flex flex-col items-center justify-center text-slate-400">
                      <Icon name="inbox" size={32} className="mb-3 text-slate-300" />
                      <p className="text-sm font-bold text-slate-500">Belum ada data tiket gangguan di server</p>
                    </div>
                  </td>
                </tr>
              )}
              {currentDataVisit.length === 0 && enrichedVisitData.length > 0 && (
                <tr>
                  <td colSpan="6" className="px-4 py-16 text-center">
                    <div className="flex flex-col items-center justify-center text-slate-400">
                      <Icon name="search" size={32} className="mb-3 text-slate-300" />
                      <p className="text-sm font-bold text-slate-500">Tidak ada data tiket yang sesuai filter saat ini</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* PAGINATION FOOTER */}
        {filteredData.length > 0 && (
          <div className="bg-slate-50/40 border-t border-slate-100 px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2 shrink-0 z-10">
            <span className="text-[11px] sm:text-xs text-slate-500 font-semibold tabular-nums whitespace-nowrap">
              {filteredData.length > 0 ? startIndexVisit + 1 : 0}-{Math.min(endIndexVisit, filteredData.length)} <span className="font-normal text-slate-400">dari</span> {filteredData.length} <span className="hidden sm:inline font-normal text-slate-400">tiket</span>
            </span>

            <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200/80 shadow-xs">
              <button
                onClick={() => setCurrentPageVisit(prev => Math.max(prev - 1, 1))}
                disabled={currentPageVisit === 1}
                aria-label="Halaman sebelumnya"
                className="w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-blue-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <Icon name="chevron-left" size={14} />
              </button>

              <div className="flex items-center gap-0.5">
                {Array.from({ length: Math.min(5, totalPagesVisit) }, (_, i) => {
                  let pageNum;
                  if (totalPagesVisit <= 5) {
                    pageNum = i + 1;
                  } else if (currentPageVisit <= 3) {
                    pageNum = i + 1;
                  } else if (currentPageVisit >= totalPagesVisit - 2) {
                    pageNum = totalPagesVisit - 4 + i;
                  } else {
                    pageNum = currentPageVisit - 2 + i;
                  }

                  return (
                    <button
                      key={pageNum}
                      onClick={() => setCurrentPageVisit(pageNum)}
                      className={`min-w-[28px] h-7 sm:min-w-[32px] sm:h-8 px-1.5 text-xs font-bold rounded-lg transition-colors tabular-nums ${currentPageVisit === pageNum
                        ? 'bg-blue-600 text-white shadow-sm shadow-blue-500/25'
                        : 'text-slate-600 hover:bg-slate-100'
                        }`}
                    >
                      {pageNum}
                    </button>
                  );
                })}
              </div>

              <button
                onClick={() => setCurrentPageVisit(prev => Math.min(prev + 1, totalPagesVisit))}
                disabled={currentPageVisit === totalPagesVisit}
                aria-label="Halaman berikutnya"
                className="w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-blue-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <Icon name="chevron-right" size={14} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ============================================================ */}
      {/* 3. SECTION KALENDER GANGGUAN PER STASIUN */}
      {/* ============================================================ */}
      <div id="section-calendar" className="pt-1">
        <GangguanCalendarTable
          visitData={enrichedVisitData}
          onFilterTicketList={handleFilterFromCalendar}
          onPreviewEvidence={setSelectedEvidenceModal}
        />
      </div>

      {/* ============================================================ */}
      {/* 4. SECTION ANALISA & GRAFIK TREN BULANAN */}
      {/* ============================================================ */}
      <div id="section-analytics" className="pt-1">
        <GangguanAnalytics
          visitData={enrichedVisitData}
        />
      </div>

      {/* ============================================================ */}
      {/* MODAL LIGHTBOX PREVIEW EVIDENCE FOTO */}
      {/* ============================================================ */}
      {selectedEvidenceModal && (
        <EvidenceLightboxModal
          evidence={selectedEvidenceModal}
          onClose={() => setSelectedEvidenceModal(null)}
        />
      )}

      {/* Toast Feedback Penugasan Visit */}
      {visitActionToast && typeof document !== 'undefined' && ReactDOM.createPortal(
        <div className="fixed bottom-5 right-5 z-[100020] max-w-sm">
          <div className={`flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-xs font-semibold ${
            visitActionToast.type === 'success'
              ? 'bg-emerald-600 text-white border-emerald-500'
              : 'bg-rose-600 text-white border-rose-500'
          }`}>
            <Icon name={visitActionToast.type === 'success' ? 'check-circle' : 'alert-circle'} size={15} />
            <span>{visitActionToast.message}</span>
            <button
              type="button"
              onClick={() => setVisitActionToast(null)}
              className="ml-2 opacity-80 hover:opacity-100 cursor-pointer"
            >
              <Icon name="x" size={13} />
            </button>
          </div>
        </div>,
        document.body
      )}

      {/* Modal Tugaskan / Alihkan Penugasan IKR (Work Order Visit) */}
      {reassignVisitTarget && typeof document !== 'undefined' && ReactDOM.createPortal(
        <div
          className="fixed inset-0 z-[100010] flex items-center justify-center bg-slate-950/75 p-4"
          onClick={() => !reassignSubmitting && setReassignVisitTarget(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600">
                  <Icon name="user-check" size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {reassignVisitTarget.teknisiName && reassignVisitTarget.teknisiName !== '-' ? 'Alihkan Penugasan IKR' : 'Tugaskan Teknisi IKR'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    WO {reassignVisitTarget.ticketNumber} · {reassignVisitTarget.stationName || '-'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={reassignSubmitting}
                onClick={() => setReassignVisitTarget(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Icon name="x" size={16} />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">Pelanggan</span>
                  <span className="font-semibold text-slate-800">
                    {reassignVisitTarget.customerId || '-'} · {reassignVisitTarget.customerName || '-'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500">IKR Saat Ini</span>
                  <span className="font-semibold text-slate-800">
                    {reassignVisitTarget.teknisiName && reassignVisitTarget.teknisiName !== '-' ? reassignVisitTarget.teknisiName : 'Belum Ditugaskan'}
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
                  onChange={(e) => handleVisitPartnerChange(e.target.value)}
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
                    {loadingTechs ? 'Memuat...' : `${filteredVisitIkrTechs.length} teknisi`}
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
                  ) : filteredVisitIkrTechs.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-400">Tidak ada teknisi yang cocok.</div>
                  ) : (
                    filteredVisitIkrTechs.map((tech) => {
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
                onClick={() => setReassignVisitTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200/70 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={reassignSubmitting || !selectedIkrId}
                onClick={handleSubmitReassignVisit}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Icon name="send" size={13} />
                <span>
                  {reassignSubmitting
                    ? 'Mengirim...'
                    : (reassignVisitTarget.teknisiName && reassignVisitTarget.teknisiName !== '-' ? 'Alihkan Teknisi' : 'Kirim Penugasan')}
                </span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

    </div>
  );
}

/**
 * Modal Lightbox untuk Menampilkan Foto Evidence
 * Membedakan secara tegas Evidence Laporan Pelanggan vs Evidence Perbaikan Teknisi
 * Mendukung direct stream Google Drive (lh3.googleusercontent.com) & fallback thumbnail
 */
function EvidenceLightboxModal({ evidence, onClose }) {
  const targetUrl = typeof evidence === 'string'
    ? evidence
    : (evidence?.url || '');
  const type = typeof evidence === 'object' && evidence?.type ? evidence.type : 'laporan';
  const customTitle = typeof evidence === 'object' && evidence?.title ? evidence.title : null;

  const isPerbaikan = type === 'perbaikan';
  const defaultTitle = isPerbaikan ? 'Foto Evidence Perbaikan Teknisi' : 'Foto Evidence Laporan Pelanggan';
  const modalTitle = customTitle || defaultTitle;

  const [currentSrc, setCurrentSrc] = useState(() => formatDirectImageUrl(targetUrl));
  const [hasTriedFallback, setHasTriedFallback] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isError, setIsError] = useState(false);

  const fileId = extractGoogleDriveFileId(targetUrl);
  const isDrive = Boolean(fileId);

  useEffect(() => {
    setCurrentSrc(formatDirectImageUrl(targetUrl));
    setHasTriedFallback(false);
    setIsLoading(true);
    setIsError(false);
  }, [targetUrl]);

  // Support tombol ESC untuk menutup
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleImageError = () => {
    if (isDrive && !hasTriedFallback) {
      setHasTriedFallback(true);
      setCurrentSrc(getGoogleDriveThumbnailUrl(targetUrl));
    } else {
      setIsLoading(false);
      setIsError(true);
    }
  };

  const handleImageLoad = () => {
    setIsLoading(false);
    setIsError(false);
  };

  return ReactDOM.createPortal(
    <div
      className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-slate-950/75 animate-fade"
      onClick={onClose}
    >
      <div
        className="relative max-w-3xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl flex flex-col border border-slate-200 animate-modal"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 bg-slate-50">
          <div className="flex items-center gap-2 flex-wrap">
            <Icon
              name={isPerbaikan ? "check-circle" : "image"}
              size={16}
              className={isPerbaikan ? "text-emerald-600" : "text-blue-600"}
            />
            <span className="text-xs font-bold text-slate-800">{modalTitle}</span>
            <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full ${
              isPerbaikan ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-blue-100 text-blue-700 border border-blue-200'
            }`}>
              {isPerbaikan ? 'Evidence Perbaikan' : 'Evidence Laporan'}
            </span>
            {isDrive && (
              <span className="px-2 py-0.5 bg-slate-100 text-slate-600 text-[10px] font-medium rounded-full flex items-center gap-1 border border-slate-200">
                <Icon name="cloud" size={10} />
                Google Drive
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <a
              href={targetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-white rounded-lg transition-colors text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              title="Buka foto ukuran penuh di tab baru / Google Drive"
            >
              <Icon name="external-link" size={14} />
              <span className="text-[11px] hidden sm:inline">Buka Tautan Asli</span>
            </a>
            <button
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
              title="Tutup (Esc)"
            >
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>

        {/* Body Image Container */}
        <div className="p-4 bg-slate-950/5 flex items-center justify-center min-h-[300px] max-h-[75vh] overflow-auto relative">
          {isLoading && !isError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-50/70 z-10">
              <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
              <span className="text-xs font-medium text-slate-600">Memuat foto...</span>
            </div>
          )}

          {isError ? (
            <div className="flex flex-col items-center justify-center p-6 text-center max-w-md bg-white rounded-xl border border-slate-200 shadow-xs my-4">
              <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mb-3">
                <Icon name="alert-triangle" size={24} />
              </div>
              <h4 className="text-sm font-bold text-slate-800 mb-1">
                {isDrive ? 'Akses Foto Google Drive Dibatasi' : 'Gagal Memuat Foto'}
              </h4>
              <p className="text-xs text-slate-500 mb-4 leading-relaxed">
                {isDrive
                  ? 'Foto tersimpan di Google Drive dan memerlukan izin akses akun Google yang berwenang untuk dapat melihat.'
                  : 'File gambar tidak dapat dimuat langsung atau tautan tidak valid.'}
              </p>
              <a
                href={targetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex items-center gap-2 px-4 py-2 ${
                  isPerbaikan ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-blue-600 hover:bg-blue-700'
                } text-white rounded-lg text-xs font-bold shadow-xs transition-transform active:scale-95 cursor-pointer`}
              >
                <Icon name="external-link" size={14} />
                <span>Buka Langsung di {isDrive ? 'Google Drive' : 'Tab Baru'}</span>
              </a>
            </div>
          ) : (
            <img
              src={currentSrc}
              alt={modalTitle}
              onLoad={handleImageLoad}
              onError={handleImageError}
              className={`max-w-full max-h-[70vh] rounded-lg object-contain shadow-sm border border-slate-200 transition-opacity duration-200 ${
                isLoading ? 'opacity-0' : 'opacity-100'
              }`}
            />
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}