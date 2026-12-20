import { cleanOdpStr, isStationMatch, getWoDispatchBadgeProps, compressImage, formatDirectImageUrl } from '../utils';
import { getGlobalStatusStr } from '../utils/customerHelpers';
import { getCachedData, setCachedData } from '../utils/cacheManager';
import { parseSupabasePetugasDocument } from '../utils/supabaseParsers';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import ReactDOM from 'react-dom';
import { supabase } from '../supabaseClient';
import { logActivity } from '../services/activityLogService';
import Icon from './Icon';
import {
  formatDateDisplay,
  toProperCase,
  cleanDbDate,
  extractKendalaData,
  extractPendingData,
  extractSuspendData
} from '../utils/customerHelpers.js';
import {
  sendTelegramVisitDM,
  sendTelegramAktivasiDM,
  sendTelegramDismantleDM
} from '../services/telegramNotificationService.js';
import {
  fetchWorkOrderByCustomer,
  reassignPartnerWorkOrder
} from '../services/partnerVisitService.js';
import {
  fetchIkrPartnersForOsp,
  fetchIkrTechniciansForOsp
} from '../services/ospTicketService.js';
import { fetchCustomerBastDetail } from '../services/partnerBastService.js';
import { CustomerCoverageModal } from './CoverageModals.jsx';
import {
  parseCoord,
  fetchLatestTechnicianLocations,
  enrichAndSortPetugasWithProximity,
  getNearestRecommendations
} from '../utils/technicianProximity.js';

// MODAL AKSI (ADD, EDIT, LOG GANGGUAN, DETAIL PELANGGAN)
// ==========================================
function ActionModal({ type, data, initialTask = null, onClose, onGoToCoverage, visitData = [], onGoToHistory, onLocalPelangganUpdate, onLocalVisitUpdate, onLocalWoDispatchAdd, onLocalWoDispatchDelete, woDispatchData = [], petugasList = [], odpData = [], detailPoData = [], currentUser }) {
  const todayDateStr = useMemo(() => new Date().toISOString().split('T')[0], []);

  // State Tampilan BAST Starlite (Detail Profil Pelanggan)
  const [showBastView, setShowBastView] = useState(false);
  const [bastLoading, setBastLoading] = useState(false);
  const [bastError, setBastError] = useState('');
  const [bastDetail, setBastDetail] = useState(null);
  const [bastZoomPhoto, setBastZoomPhoto] = useState(null);

  const loadBastDetail = useCallback(async (forceRefresh = false) => {
    const cid = String(data?.idPelanggan || data?.id_pelanggan || '').trim();
    if (!cid) {
      setBastError('ID Pelanggan tidak ditemukan.');
      return;
    }
    if (!forceRefresh && bastDetail && String(bastDetail.customerId || '').toUpperCase() === cid.toUpperCase()) {
      return;
    }
    setBastLoading(true);
    setBastError('');
    try {
      const res = await fetchCustomerBastDetail(cid);
      if (res?.success && res?.data) {
        setBastDetail(res.data);
      } else {
        setBastError(res?.error || 'Data BAST tidak ditemukan di Portal Mitra.');
      }
    } catch (err) {
      setBastError(err?.message || 'Gagal memuat data BAST.');
    } finally {
      setBastLoading(false);
    }
  }, [data, bastDetail]);

  const handleToggleBastView = () => {
    if (showBastView) {
      setShowBastView(false);
      return;
    }
    setShowBastView(true);
    loadBastDetail(false);
  };

  const activeUser = useMemo(() => {
    if (currentUser) return currentUser;
    try {
      const stored = localStorage.getItem('otas_user');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  }, [currentUser]);

  const activeReporter = useMemo(() => {
    if (!activeUser) return 'Superuser';
    if (activeUser.name || activeUser.nama_lengkap) {
      return activeUser.name || activeUser.nama_lengkap;
    }
    if (activeUser.username) {
      return activeUser.username.startsWith('@') ? activeUser.username : `@${activeUser.username}`;
    }
    return 'Superuser';
  }, [activeUser]);

  // Cari WO dispatch aktif untuk pelanggan ini dari data.activeWo atau woDispatchData
  const activeDispatch = useMemo(() => {
    if (data?.activeWo) {
      return {
        id: data.activeWo.id || null,
        petugas: data.activeWo.petugas || '',
        username: data.activeWo.username || (data.activeWo.petugas?.startsWith('@') ? data.activeWo.petugas : `@${data.activeWo.petugas}`),
        tanggal: data.activeWo.tanggal || '',
        tipe: String(data.activeWo.tipe || 'AKTIVASI').toUpperCase(),
        status: String(data.activeWo.status || 'DISPATCHED').toUpperCase(),
        catatan: data.activeWo.catatan || '',
        alasanDismantle: data.activeWo.alasanDismantle || '',
        fotoEvidence: data.activeWo.fotoEvidence || data.activeWo.foto_evidence || data.activeWo.evidence || ''
      };
    }
    const targetId = String(data?.idPelanggan || data?.id_pelanggan || '').trim().toUpperCase();
    if (!targetId || !woDispatchData || !Array.isArray(woDispatchData)) return null;
    const found = woDispatchData.find(w => {
      const wid = String(w.id_pelanggan || w.idPelanggan || '').trim().toUpperCase();
      const stat = String(w.status_wo || w.statusWo || 'DISPATCHED').toUpperCase();
      return wid === targetId && stat !== 'DONE' && stat !== 'CANCELLED';
    });
    if (!found) return null;
    const u = found.petugas_username || found.petugas || '';
    const uname = u ? (u.startsWith('@') ? u : `@${u}`) : '';
    return {
      id: found.id,
      petugas: found.petugas || '',
      username: uname,
      tanggal: found.tanggal_wo || found.tanggalWo || '',
      tipe: String(found.tipe_wo || found.tipeWo || 'AKTIVASI').toUpperCase(),
      status: String(found.status_wo || found.statusWo || 'DISPATCHED').toUpperCase(),
      catatan: found.catatan || '',
      alasanDismantle: found.alasan_dismantle || '',
      fotoEvidence: found.foto_evidence || found.fotoEvidence || found.evidence || ''
    };
  }, [data, woDispatchData]);

  // Tipe penugasan WO operasional (visit, aktivasi, dismantle)
  const initialWoTask = useMemo(() => {
    if (activeDispatch?.tipe) {
      const t = activeDispatch.tipe.toLowerCase();
      if (t.includes('dismantle')) return 'dismantle';
      if (t.includes('visit')) return 'visit';
      return 'aktivasi';
    }
    if (initialTask) return initialTask;
    const rawAkt = String(data?.aktivasi || '').trim().toLowerCase();
    const globalStat = String(getGlobalStatusStr(data || {})).toUpperCase();
    if (rawAkt === 'ready to dismantle' || rawAkt === 'suspend' || rawAkt === 'dismantled' || globalStat.includes('DISMANTLE') || globalStat.includes('SUSPEND')) {
      return 'dismantle';
    }
    if (rawAkt === 'belum' || rawAkt === 'waiting' || rawAkt === 'pending' || rawAkt === 'kendala' || globalStat === 'WAITING' || globalStat === 'PENDING' || globalStat.includes('KENDALA')) {
      return 'aktivasi';
    }
    return 'visit';
  }, [initialTask, data, activeDispatch]);

  const isWaitingOrPendingCustomer = useMemo(() => {
    const rawAkt = String(data?.aktivasi || '').trim().toLowerCase();
    const globalStat = String(getGlobalStatusStr(data || {})).trim().toUpperCase();
    return (
      rawAkt === 'belum' ||
      rawAkt === 'waiting' ||
      rawAkt === 'pending' ||
      globalStat === 'WAITING' ||
      globalStat === 'PENDING'
    );
  }, [data]);

  const isActiveCustomer = useMemo(() => {
    const rawAkt = String(data?.aktivasi || '').trim().toLowerCase();
    const globalStat = String(getGlobalStatusStr(data || {})).trim().toUpperCase();
    return (
      rawAkt === 'sudah' ||
      rawAkt === 'aktif' ||
      globalStat === 'AKTIF' ||
      globalStat === 'DONE'
    );
  }, [data]);

  const isReadyToDismantleCustomer = useMemo(() => {
    const rawAkt = String(data?.aktivasi || '').trim().toLowerCase();
    const globalStat = String(getGlobalStatusStr(data || {})).trim().toUpperCase();
    return (
      rawAkt === 'ready to dismantle' ||
      rawAkt === 'dismantle' ||
      rawAkt === 'suspend' ||
      globalStat === 'READY TO DISMANTLE' ||
      globalStat === 'DISMANTLE' ||
      globalStat === 'DISMANTLING' ||
      globalStat === 'SUSPEND'
    );
  }, [data]);

  const [woTaskType, setWoTaskType] = useState(
    isWaitingOrPendingCustomer
      ? 'aktivasi'
      : (isActiveCustomer ? 'visit' : (isReadyToDismantleCustomer ? 'dismantle' : initialWoTask))
  );

  useEffect(() => {
    if (isWaitingOrPendingCustomer) {
      setWoTaskType('aktivasi');
      if (activeDispatch?.petugas) {
        setFormData(prev => ({
          ...prev,
          petugas: activeDispatch.petugas,
          catatanAktivasi: activeDispatch.catatan || prev.catatanAktivasi
        }));
      }
      return;
    }
    if (isActiveCustomer) {
      setWoTaskType('visit');
      if (activeDispatch?.petugas) {
        setFormData(prev => ({
          ...prev,
          petugas: activeDispatch.petugas
        }));
      }
      return;
    }
    if (isReadyToDismantleCustomer) {
      setWoTaskType('dismantle');
      if (activeDispatch?.petugas) {
        setFormData(prev => ({
          ...prev,
          petugas: activeDispatch.petugas,
          tanggalDismantle: activeDispatch.tanggal ? (activeDispatch.tanggal.includes('T') ? activeDispatch.tanggal.split('T')[0] : activeDispatch.tanggal.split(' ')[0]) : prev.tanggalDismantle,
          alasanDismantle: activeDispatch.alasanDismantle || prev.alasanDismantle,
          catatanDismantle: activeDispatch.catatan || prev.catatanDismantle
        }));
      }
      return;
    }
    if (activeDispatch) {
      if (activeDispatch.tipe) {
        const t = activeDispatch.tipe.toLowerCase();
        if (t.includes('dismantle')) setWoTaskType('dismantle');
        else if (t.includes('visit')) setWoTaskType('visit');
        else setWoTaskType('aktivasi');
      }
      if (activeDispatch.petugas) {
        setFormData(prev => ({
          ...prev,
          petugas: activeDispatch.petugas,
          tanggalDismantle: activeDispatch.tanggal ? (activeDispatch.tanggal.includes('T') ? activeDispatch.tanggal.split('T')[0] : activeDispatch.tanggal.split(' ')[0]) : prev.tanggalDismantle,
          alasanDismantle: activeDispatch.alasanDismantle || prev.alasanDismantle,
          catatanDismantle: activeDispatch.catatan || prev.catatanDismantle,
          catatanAktivasi: activeDispatch.catatan || prev.catatanAktivasi
        }));
      }
    } else if (initialTask) {
      setWoTaskType(initialTask);
    } else if (data) {
      const rawAkt = String(data?.aktivasi || '').trim().toLowerCase();
      const globalStat = String(getGlobalStatusStr(data || {})).toUpperCase();
      if (rawAkt === 'ready to dismantle' || rawAkt === 'suspend' || rawAkt === 'dismantled' || globalStat.includes('DISMANTLE') || globalStat.includes('SUSPEND')) {
        setWoTaskType('dismantle');
      } else if (rawAkt === 'belum' || rawAkt === 'waiting' || rawAkt === 'kendala' || globalStat.includes('KENDALA')) {
        setWoTaskType('aktivasi');
      } else {
        setWoTaskType('visit');
      }
    }
  }, [initialTask, data, activeDispatch, isWaitingOrPendingCustomer, isActiveCustomer, isReadyToDismantleCustomer]);

  const initialPendingInfo = useMemo(() => extractPendingData(data), [data]);
  const initialKendalaInfo = useMemo(() => extractKendalaData(data), [data]);
  const initialSuspendInfo = useMemo(() => extractSuspendData(data), [data]);

  const resolveInitialAktivasi = () => {
    if (type === 'add') return data?.aktivasi || '';
    const globalStat = String(getGlobalStatusStr(data || {})).trim().toUpperCase();
    if (globalStat === 'PENDING') return 'Pending';
    if (globalStat.includes('KENDALA')) return 'Kendala';
    if (globalStat === 'SUSPEND') return 'Suspend';
    if (globalStat === 'READY TO DISMANTLE' || globalStat === 'DISMANTLING') return 'Ready To Dismantle';
    if (globalStat === 'DISMANTLED' || globalStat === 'DISMANTLE') return 'Dismantled';
    if (globalStat === 'AKTIF' || globalStat === 'DONE') return 'Sudah';
    if (globalStat.includes('WAITING')) return 'Belum';
    return data?.aktivasi || '';
  };

  const getLocalYMD = (offsetDays = 0) => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const stripWaitingConfirmTag = (str) =>
    String(str || '').replace(/\s*•?\s*\[Terkonfirmasi[^\]]*\]/gi, '').trim();

  const parseWaitingConfirmTag = (str) => {
    const m = String(str || '').match(/\[Terkonfirmasi\s*[:•\-]\s*([^\]]+)\]/i);
    if (!m) return { isConfirmed: false, dateYMD: todayDateStr, timeHHMM: '' };
    const body = m[1].trim();
    const timeMatch = body.match(/(\d{1,2})[:.](\d{2})/);
    const timeHHMM = timeMatch ? `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}` : '';
    const monthNames = ['jan', 'feb', 'mar', 'apr', 'mei', 'jun', 'jul', 'agu', 'sep', 'okt', 'nov', 'des'];
    const dateMatch = body.match(/(\d{1,2})\s+([a-zA-Z]{3})/);
    let dateYMD = todayDateStr;
    if (dateMatch) {
      const dd = dateMatch[1].padStart(2, '0');
      const mIdx = monthNames.indexOf(dateMatch[2].toLowerCase());
      if (mIdx >= 0) {
        const yyyy = new Date().getFullYear();
        dateYMD = `${yyyy}-${String(mIdx + 1).padStart(2, '0')}-${dd}`;
      }
    }
    return { isConfirmed: true, dateYMD, timeHHMM };
  };

  const buildWaitingConfirmTag = (dateYMD, timeHHMM) => {
    const parts = [];
    if (dateYMD) {
      const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
      const dObj = new Date(`${dateYMD}T00:00:00`);
      if (!isNaN(dObj.getTime())) {
        parts.push(`${String(dObj.getDate()).padStart(2, '0')} ${monthLabels[dObj.getMonth()]}`);
      }
    }
    if (timeHHMM) {
      parts.push(`${timeHHMM} WIB`);
    }
    if (parts.length === 0) return '[Terkonfirmasi]';
    return `[Terkonfirmasi: ${parts.join(' - ')}]`;
  };

  const initialWaitingConfirm = useMemo(() => {
    const rawSource = data?.catatanWaiting || data?.catatan || activeDispatch?.catatan || '';
    const parsed = parseWaitingConfirmTag(rawSource);
    if (!parsed.isConfirmed && type === 'confirm') {
      const janjiMatch = String(data?.catatanPending || data?.issueKendala || '').match(/Janji\s*Pasang\s*[:\-]\s*(\d{4}-\d{2}-\d{2})/i);
      if (janjiMatch && janjiMatch[1]) {
        return { isConfirmed: false, dateYMD: janjiMatch[1], timeHHMM: '' };
      }
    }
    return parsed;
  }, [data, activeDispatch, todayDateStr, type]);

  const [isWaitingConfirmed, setIsWaitingConfirmed] = useState(
    type === 'confirm' ? true : initialWaitingConfirm.isConfirmed
  );
  const [waitingConfirmDate, setWaitingConfirmDate] = useState(initialWaitingConfirm.dateYMD);
  const [waitingConfirmTime, setWaitingConfirmTime] = useState(initialWaitingConfirm.timeHHMM);

  const [formData, setFormData] = useState({
    idPelanggan: data?.idPelanggan || '',
    namaPelanggan: data?.namaPelanggan || '',
    namaSales: data?.namaSales || '',
    alamat: data?.alamat || '',
    stasiun: data?.stasiun || '',
    nomorHp: data?.nomorHp || '',
    odpAktual: data?.odpAktual || data?.odp || data?.kodeOdp || '',
    portOdp: data?.portOdp || '',
    kabelPrecon: data?.kabelPrecon || data?.kabel_precon || data?.pemakaian_precon || '',
    tahapPembangunan: data?.tahapPembangunan || data?.tahap_pembangunan || '',
    snOnt: data?.snOnt || '',
    latitude: data?.latitude || '',
    longitude: data?.longitude || '',
    aktivasi: resolveInitialAktivasi(),
    catatan: data?.catatan || '', // Field Catatan Pelanggan Baru
    catatanPending: data?.catatanPending || (String(getGlobalStatusStr(data || {})).toUpperCase() === 'PENDING' ? (data?.issueKendala || initialPendingInfo.note || '') : ''),
    catatanWaiting: data?.catatanWaiting || (String(getGlobalStatusStr(data || {})).toUpperCase() === 'WAITING' ? (data?.catatan || '') : ''),
    catatanSuspend: data?.catatanSuspend || data?.catatan_suspend || initialSuspendInfo.note || '',
    reporterSuspend: data?.reporterSuspend || data?.reporter_suspend || initialSuspendInfo.reporter || '',
    tanggalSuspend: (data?.tanggalSuspend || data?.tanggal_suspend || initialSuspendInfo.date) ? (String(data?.tanggalSuspend || data?.tanggal_suspend || initialSuspendInfo.date).includes('T') ? String(data?.tanggalSuspend || data?.tanggal_suspend || initialSuspendInfo.date).split('T')[0] : String(data?.tanggalSuspend || data?.tanggal_suspend || initialSuspendInfo.date).split(' ')[0]) : todayDateStr,
    issueKendala: data?.issueKendala || initialKendalaInfo.issue || '',
    reporterPending: data?.reporterPending || data?.reporter_pending || initialPendingInfo.reporter || '',
    tanggalPending: (data?.tanggalPending || data?.tanggal_pending || initialPendingInfo.date) ? (String(data?.tanggalPending || data?.tanggal_pending || initialPendingInfo.date).includes('T') ? String(data?.tanggalPending || data?.tanggal_pending || initialPendingInfo.date).split('T')[0] : String(data?.tanggalPending || data?.tanggal_pending || initialPendingInfo.date).split(' ')[0]) : todayDateStr,
    reporterKendala: data?.reporterKendala || data?.reporter_kendala || initialKendalaInfo.reporter || '',
    tanggalKendala: (data?.tanggalKendala || data?.tanggal_kendala || initialKendalaInfo.date) ? (String(data?.tanggalKendala || data?.tanggal_kendala || initialKendalaInfo.date).includes('T') ? String(data?.tanggalKendala || data?.tanggal_kendala || initialKendalaInfo.date).split('T')[0] : String(data?.tanggalKendala || data?.tanggal_kendala || initialKendalaInfo.date).split(' ')[0]) : todayDateStr,
    keluhan: 'Modem LOS / Nyala Merah',
    catatanKendala: '',
    petugas: activeDispatch?.petugas || data?.activeWo?.petugas || data?.petugasIkr || data?.petugasAktivasi || '',
    petugasIkr: data?.petugasIkr || '',
    ikrPartner: data?.ikrPartner || data?.ikr_partner || '',
    petugasAktivasi: data?.petugasAktivasi || '',
    tglIkr: data?.tglIkr ? (String(data.tglIkr).includes('T') ? data.tglIkr.split('T')[0] : String(data.tglIkr).split(' ')[0]) : todayDateStr,
    tanggalDismantle: (activeDispatch?.tanggal || data?.tanggalDismantle) ? (String(activeDispatch?.tanggal || data.tanggalDismantle).includes('T') ? String(activeDispatch?.tanggal || data.tanggalDismantle).split('T')[0] : String(activeDispatch?.tanggal || data.tanggalDismantle).split(' ')[0]) : '',
    reasonDismantle: data?.reasonDismantle || '',
    alasanDismantle: activeDispatch?.alasanDismantle || 'Permintaan Berhenti Langganan',
    catatanAktivasi: activeDispatch?.tipe === 'AKTIVASI'
      ? (activeDispatch.catatan || '')
      : (data?.catatanWaiting || (data?.catatan && data?.catatan !== data?.alamat ? data.catatan : '') || ''),
    catatanDismantle: activeDispatch?.tipe === 'DISMANTLE' ? (activeDispatch.catatan || '') : ''
  });

  const [isSaving, setIsSaving] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [message, setMessage] = useState(null);

  const [internalData, setInternalData] = useState(data || {});
  const [editingField, setEditingField] = useState(null);
  const [editValue, setEditValue] = useState('');
  const [showCoveragePopup, setShowCoveragePopup] = useState(false);
  const [showConfirmDeleteWo, setShowConfirmDeleteWo] = useState(false);

  // State Integrasi Starlite Partner API untuk WO Aktivasi (task=installation)
  const [starliteInstallWo, setStarliteInstallWo] = useState(null);
  const [loadingStarliteInstallWo, setLoadingStarliteInstallWo] = useState(false);
  const [starliteWoError, setStarliteWoError] = useState('');
  const [starlitePartners, setStarlitePartners] = useState([]);
  const [selectedStarlitePartnerId, setSelectedStarlitePartnerId] = useState('');
  const [starliteIkrTechs, setStarliteIkrTechs] = useState([]);
  const [allStarliteIkrTechs, setAllStarliteIkrTechs] = useState([]);
  const [loadingStarliteTechs, setLoadingStarliteTechs] = useState(false);
  const [selectedStarliteIkrId, setSelectedStarliteIkrId] = useState('');
  const [showManualStarlitePicker, setShowManualStarlitePicker] = useState(false);
  const [starliteReloadKey, setStarliteReloadKey] = useState(0);

  const loadStarliteTechsForAktivasi = async (partnerId, preferredIkrId = '') => {
    setLoadingStarliteTechs(true);
    try {
      let list = await fetchIkrTechniciansForOsp(partnerId || '');
      if ((!list || list.length === 0) && partnerId) {
        list = await fetchIkrTechniciansForOsp('');
      }
      const safeList = Array.isArray(list) ? list : [];
      setStarliteIkrTechs(safeList);
      if (preferredIkrId && safeList.some((t) => String(t.id) === String(preferredIkrId))) {
        setSelectedStarliteIkrId(String(preferredIkrId));
      }
    } catch (_err) {
      setStarliteIkrTechs([]);
    } finally {
      setLoadingStarliteTechs(false);
    }
  };

  useEffect(() => {
    let active = true;
    const isStarliteTask = woTaskType === 'aktivasi' || woTaskType === 'dismantle';
    if ((type !== 'log' && type !== 'wo') || !isStarliteTask || !internalData?.idPelanggan) {
      return;
    }

    const starliteTaskParam = woTaskType === 'dismantle' ? 'dismantle' : 'installation';

    const initStarliteAktivasi = async () => {
      setLoadingStarliteInstallWo(true);
      setStarliteWoError('');
      try {
        const [wo, partners] = await Promise.all([
          fetchWorkOrderByCustomer(internalData.idPelanggan, starliteTaskParam),
          fetchIkrPartnersForOsp().catch(() => [])
        ]);
        if (!active) return;

        setStarliteInstallWo(wo);
        const partnerList = Array.isArray(partners) ? partners : [];
        setStarlitePartners(partnerList);

        let validPartner = wo?.ikrPartnerId && partnerList.some((p) => String(p.id) === String(wo.ikrPartnerId))
          ? String(wo.ikrPartnerId)
          : '';
        const stationCandidate = wo?.stationName || toProperCase(internalData?.stasiun || '');
        if (!validPartner && stationCandidate) {
          const stLower = String(stationCandidate).trim().toLowerCase();
          const stAlias = stLower === 'semarang tawang' ? 'tawang' : stLower;
          const matchedPartner = partnerList.find((p) => {
            const pName = String(p.name || '').toLowerCase();
            return pName.includes(`st-${stAlias}`) || pName.includes(stAlias) || pName.includes(stLower);
          });
          if (matchedPartner) validPartner = String(matchedPartner.id);
        }

        setSelectedStarlitePartnerId(validPartner);
        setSelectedStarliteIkrId(wo?.ikrId ? String(wo.ikrId) : '');
        setShowManualStarlitePicker(false);

        if (wo) {
          const detectedIkr = wo.ikrName
            ? String(wo.ikrName).trim()
            : (wo.leadName ? `Lead: ${String(wo.leadName).trim()}` : '');
          const currentIkr = String(internalData?.ikrPartner || internalData?.ikr_partner || '').trim();
          const isLegacyPartnerName = /^desnarum\s+jaya\s+akasha/i.test(currentIkr);
          if (detectedIkr && (currentIkr !== detectedIkr || isLegacyPartnerName)) {
            supabase
              .from('data_pelanggan')
              .update({ ikr_partner: detectedIkr })
              .eq('id_pelanggan', internalData.idPelanggan)
              .then(() => {
                if (active && onLocalPelangganUpdate) {
                  onLocalPelangganUpdate([{
                    ...internalData,
                    ikrPartner: detectedIkr,
                    ikr_partner: detectedIkr
                  }]);
                }
              })
              .catch(() => {});
          }
        }

        if (wo?.id && !wo?.isClosed) {
          const [, allTechs] = await Promise.all([
            loadStarliteTechsForAktivasi(validPartner, wo?.ikrId ? String(wo.ikrId) : ''),
            fetchIkrTechniciansForOsp('').catch(() => [])
          ]);
          if (active) {
            setAllStarliteIkrTechs(Array.isArray(allTechs) ? allTechs : []);
          }
        }
      } catch (err) {
        if (active) {
          setStarliteInstallWo(null);
          setStarliteWoError(err?.message || 'Gagal terhubung ke API Starlite.');
        }
      } finally {
        if (active) setLoadingStarliteInstallWo(false);
      }
    };

    initStarliteAktivasi();
    return () => { active = false; };
  }, [type, woTaskType, internalData?.idPelanggan, internalData?.stasiun, starliteReloadKey]);

  // State Input Evidence Laporan (Upload 1 Foto)
  const [evidenceFile, setEvidenceFile] = useState(null);
  const [evidencePreview, setEvidencePreview] = useState(activeDispatch?.fotoEvidence || '');
  const [isCompressingEvidence, setIsCompressingEvidence] = useState(false);
  const [isUploadingEvidence, setIsUploadingEvidence] = useState(false);
  const [isDraggingEvidence, setIsDraggingEvidence] = useState(false);
  const [showEvidenceZoom, setShowEvidenceZoom] = useState(false);
  const evidenceInputRef = useRef(null);

  // Sinkronkan preview jika activeDispatch membawa foto_evidence
  useEffect(() => {
    if (activeDispatch?.fotoEvidence) {
      setEvidencePreview(activeDispatch.fotoEvidence);
    }
  }, [activeDispatch]);

  // Bersihkan URL object saat unmount / preview diganti
  useEffect(() => {
    return () => {
      if (evidencePreview && evidencePreview.startsWith('blob:')) {
        URL.revokeObjectURL(evidencePreview);
      }
    };
  }, [evidencePreview]);

  const processEvidenceFile = async (file, defaultName = 'evidence-foto.jpg') => {
    if (!file) return;
    if (!file.type || !file.type.startsWith('image/')) {
      setMessage({ type: 'error', text: 'Format file tidak didukung. Harap pilih gambar (JPG, PNG, WEBP).' });
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setMessage({ type: 'error', text: 'Ukuran foto maksimal 25 MB.' });
      return;
    }

    setIsCompressingEvidence(true);
    setMessage(null);
    try {
      const namedFile = file.name ? file : new File([file], defaultName, { type: file.type || 'image/png' });
      const compressed = await compressImage(namedFile, { maxWidth: 1600, maxHeight: 1600, quality: 0.82 });
      setEvidenceFile(compressed);
      if (evidencePreview && evidencePreview.startsWith('blob:')) {
        URL.revokeObjectURL(evidencePreview);
      }
      setEvidencePreview(URL.createObjectURL(compressed));
    } catch (err) {
      console.warn("Gagal kompresi foto evidence:", err);
      setEvidenceFile(file);
      setEvidencePreview(URL.createObjectURL(file));
    } finally {
      setIsCompressingEvidence(false);
    }
  };

  const handleEvidenceChange = (e) => {
    const file = e.target?.files?.[0];
    if (file) processEvidenceFile(file, file.name);
  };

  const handleEvidenceDrop = (e) => {
    e.preventDefault();
    setIsDraggingEvidence(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) processEvidenceFile(file, file.name);
  };

  // Listener Paste Gambar Langsung dari Clipboard (Screenshot WA Web, Win+Shift+S, Snipping Tool)
  useEffect(() => {
    if (woTaskType !== 'visit') return;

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
            processEvidenceFile(file, fileName);
            setMessage({ type: 'success', text: 'Foto evidence berhasil di-paste dari clipboard!' });
            setTimeout(() => setMessage(null), 3500);
            break;
          }
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('paste', handlePaste);
    };
  }, [woTaskType, evidencePreview]);

  const handleRemoveEvidence = () => {
    if (evidencePreview && evidencePreview.startsWith('blob:')) {
      URL.revokeObjectURL(evidencePreview);
    }
    setEvidenceFile(null);
    setEvidencePreview('');
    if (evidenceInputRef.current) {
      evidenceInputRef.current.value = '';
    }
  };

  // Sinkronkan internalData saat prop data diperbarui
  useEffect(() => {
    if (data) setInternalData(data);
  }, [data]);

  // State asynchronous untuk mengambil tahap_pembangunan ODP jika tidak ada di memori
  const [asyncOdpTahap, setAsyncOdpTahap] = useState(null);

  // Mencari data ODP di odpData lokal secara instan
  const matchedOdpFromLocal = useMemo(() => {
    const rawOdpStr = String(internalData.kodeOdp || internalData.odpAktual || internalData.odp || data?.odpAktual || data?.odp || data?.kodeOdp || '').trim();
    if (!rawOdpStr || !odpData || !odpData.length) return null;
    const cleanKey = cleanOdpStr(rawOdpStr);
    const simpleKey = rawOdpStr.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();

    return odpData.find(o => {
      const k1 = cleanOdpStr(o.kodeOdp || o.kode_odp || o.label);
      if (k1 && k1 === cleanKey) return true;
      const k2 = String(o.label || o.kodeOdp || o.kode_odp || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      return Boolean(k2 && k2 === simpleKey);
    }) || null;
  }, [internalData.kodeOdp, internalData.odpAktual, internalData.odp, data, odpData]);

  // Fetch ke Supabase 'odp' jika belum ditemukan di odpData lokal
  useEffect(() => {
    const rawOdpStr = String(internalData.kodeOdp || internalData.odpAktual || internalData.odp || data?.odpAktual || data?.odp || data?.kodeOdp || '').trim();
    if (!rawOdpStr) {
      setAsyncOdpTahap(null);
      return;
    }

    if (matchedOdpFromLocal && (matchedOdpFromLocal.tahapPembangunan || matchedOdpFromLocal.tahap_pembangunan)) {
      setAsyncOdpTahap(matchedOdpFromLocal.tahapPembangunan || matchedOdpFromLocal.tahap_pembangunan);
      return;
    }

    let isMounted = true;
    const fetchTahapFromDb = async () => {
      try {
        const { data: dbOdp } = await supabase
          .from('odp')
          .select('tahap_pembangunan,kode_odp,label')
          .or(`kode_odp.eq.${rawOdpStr},label.eq.${rawOdpStr}`)
          .limit(1)
          .maybeSingle();

        if (isMounted && dbOdp && dbOdp.tahap_pembangunan) {
          setAsyncOdpTahap(dbOdp.tahap_pembangunan);
        }
      } catch (_e) { }
    };

    fetchTahapFromDb();
    return () => { isMounted = false; };
  }, [internalData.kodeOdp, internalData.odpAktual, internalData.odp, data, matchedOdpFromLocal]);

  // Tahap Pembangunan efektif dari kode ODP (prioritas ODP, fallback internalData / data)
  const effectiveTahapPembangunan = useMemo(() => {
    if (matchedOdpFromLocal && (matchedOdpFromLocal.tahapPembangunan || matchedOdpFromLocal.tahap_pembangunan)) {
      return matchedOdpFromLocal.tahapPembangunan || matchedOdpFromLocal.tahap_pembangunan;
    }
    if (asyncOdpTahap) {
      return asyncOdpTahap;
    }
    return internalData.tahapPembangunan || internalData.tahap_pembangunan || data?.tahapPembangunan || data?.tahap_pembangunan || '-';
  }, [matchedOdpFromLocal, asyncOdpTahap, internalData.tahapPembangunan, internalData.tahap_pembangunan, data]);

  // Opsi tahap pembangunan resmi dari PO Release milik stasiun pelanggan ini
  const customerStationTahapOptions = useMemo(() => {
    const custStation = internalData.stasiun || data?.stasiun;
    let poList = (detailPoData && detailPoData.length > 0)
      ? detailPoData
      : (getCachedData('otas_po_release_cache') || getCachedData('otas_detail_po_cache') || []);

    if (custStation) {
      poList = poList.filter(p => isStationMatch(p.stasiun, custStation));
    }
    const set = new Set();
    poList.forEach(p => {
      const t = String(p.tahapPembangunan || p.tahap_pembangunan || '').trim();
      if (t) set.add(t);
    });
    // Fallback jika belum terload dari PO Release
    if (set.size === 0 && odpData && odpData.length > 0) {
      let filteredOdp = odpData;
      if (custStation) {
        filteredOdp = odpData.filter(o => isStationMatch(o.stasiun, custStation));
      }
      filteredOdp.forEach(o => {
        const t = String(o.tahapPembangunan || o.tahap_pembangunan || '').trim();
        if (t) set.add(t);
      });
    }
    return Array.from(set).sort();
  }, [internalData.stasiun, data?.stasiun, detailPoData, odpData]);

  // Fungsi memicu modal konfirmasi kustom pembatalan WO
  const handleDeleteWo = () => {
    if (!activeDispatch) return;
    setShowConfirmDeleteWo(true);
  };

  // Eksekusi membatalkan & menghapus penugasan WO dari log_wo_dispatch
  const executeDeleteWo = async () => {
    if (!activeDispatch) return;
    const custId = data?.idPelanggan || internalData?.idPelanggan || '';

    setIsSaving(true);
    setMessage(null);

    try {
      const targetId = String(custId).trim().toUpperCase();
      let delQuery = supabase.from('log_wo_dispatch').delete();
      if (activeDispatch.id) {
        delQuery = delQuery.eq('id', activeDispatch.id);
      } else {
        delQuery = delQuery.eq('id_pelanggan', targetId);
      }
      const { error: sbErr } = await delQuery;
      if (sbErr) throw sbErr;

      // Jika WO Dismantle, bersihkan juga wo_dismantle di data_pelanggan
      if (activeDispatch?.tipe === 'DISMANTLE') {
        try {
          const { error: resetErr } = await supabase.from('data_pelanggan').update({ wo_dismantle: null }).eq('id_pelanggan', targetId);
          if (resetErr && resetErr.code === '42703') {
            await supabase.from('data_pelanggan').update({ reason_dismantle: null }).eq('id_pelanggan', targetId);
          }
        } catch (_e) { }
      }

      // Update state lokal & cache
      if (onLocalWoDispatchDelete) {
        onLocalWoDispatchDelete(activeDispatch.id || targetId);
      }
      if (onLocalPelangganUpdate) {
        onLocalPelangganUpdate([{
          ...data,
          ...internalData,
          activeWo: null,
          woDismantle: null
        }]);
      }

      // Audit Trail Log ke activity_logs
      logActivity({
        module: 'Penugasan WO',
        action: 'BATALKAN_WO',
        description: `Membatalkan penugasan WO (${activeDispatch?.tipe || 'WO'}) untuk pelanggan ${targetId} (${data?.namaPelanggan || internalData?.namaPelanggan || ''})`,
        metadata: {
          idPelanggan: targetId,
          namaPelanggan: data?.namaPelanggan || internalData?.namaPelanggan,
          tipe: activeDispatch?.tipe,
          petugas: activeDispatch?.petugas
        }
      });

      setShowConfirmDeleteWo(false);
      setIsSaving(false);
      setIsSuccess(true);
      setTimeout(() => onClose(false), 1200);
    } catch (err) {
      console.error("Gagal menghapus penugasan WO:", err);
      setIsSaving(false);
      setShowConfirmDeleteWo(false);
      setMessage({ type: 'error', text: err.message || 'Gagal menghapus penugasan WO' });
    }
  };

  // Status tampilan global untuk badge profil
  const displayStatusStr = useMemo(() => {
    const rawAkt = String(internalData?.aktivasi || '').trim().toLowerCase();
    const globalStat = String(getGlobalStatusStr(internalData || {})).toUpperCase();
    if (globalStat.includes('KENDALA')) return 'KENDALA';
    if (rawAkt === 'sudah') return 'AKTIF';
    if (rawAkt === 'belum') return 'WAITING';
    if (rawAkt === 'kendala') return 'KENDALA';
    if (rawAkt === 'ready to dismantle') return 'READY TO DISMANTLE';
    if (rawAkt === 'dismantled') return 'DISMANTLED';
    if (rawAkt === 'suspend') return 'SUSPEND';
    return getGlobalStatusStr(internalData || {});
  }, [internalData]);

  // <--- STATE UNTUK DROPDOWN PETUGAS & POSISI TEKNISI TERDEKAT
  const [isPetugasOpen, setIsPetugasOpen] = useState(false);
  const [petugasSearch, setPetugasSearch] = useState('');
  const [directPetugasList, setDirectPetugasList] = useState([]);
  const [masterPetugasList, setMasterPetugasList] = useState([]);
  const [techLocationsIndex, setTechLocationsIndex] = useState({ byId: new Map(), byName: new Map(), byNick: new Map(), list: [] });
  const [isLoadingTechLoc, setIsLoadingTechLoc] = useState(false);
  const [petugasSortMode, setPetugasSortMode] = useState('nearest'); // 'nearest' | 'station'

  const loadTechLocations = useCallback(async () => {
    setIsLoadingTechLoc(true);
    try {
      const idx = await fetchLatestTechnicianLocations(supabase);
      setTechLocationsIndex(idx);
    } finally {
      setIsLoadingTechLoc(false);
    }
  }, []);

  // Ambil daftar petugas dari 'list_petugas' (utama, terhubung ke APK OpsTracker Mobile & akun IKR Starlite) & 'petugas' (fallback)
  useEffect(() => {
    let isMounted = true;
    const fetchDirectPetugas = async () => {
      try {
        const [{ data: dbPetugas, error }, { data: dbMaster, error: errMaster }] = await Promise.all([
          supabase.from('petugas').select('*').order('nama', { ascending: true }),
          supabase.from('list_petugas').select('*').order('full_name', { ascending: true })
        ]);
        if (!error && dbPetugas && dbPetugas.length > 0 && isMounted) {
          const parsed = dbPetugas.map(parseSupabasePetugasDocument);
          setDirectPetugasList(parsed);
          setCachedData('otas_teknisi_cache', parsed);
        }
        if (!errMaster && Array.isArray(dbMaster) && isMounted) {
          const parsedMaster = dbMaster
            .filter((r) => !r.status || String(r.status).toLowerCase() === 'aktif')
            .map((r) => ({
              id: r.id,
              nama: r.full_name || r.nick_name || '',
              nickName: r.nick_name || '',
              nik: r.nik || '',
              role: r.role || '',
              stasiun: r.area_kerja || '',
              sektor: r.sektor || '',
              email: r.email || '',
              noHp: r.kontak_hp || '',
              akunIkr: r.akun_ikr || '',
              akun_ikr: r.akun_ikr || '',
              partnerIkrId: r.partner_ikr_id || '',
              partner_ikr_id: r.partner_ikr_id || '',
              chatId: r.chat_id || '',
              chat_id: r.chat_id || '',
              username: r.akun_ikr || r.nick_name || ''
            }));
          setMasterPetugasList(parsedMaster);
        }
      } catch (err) {
        console.warn('Fetch direct petugas modal error:', err);
      }
    };
    fetchDirectPetugas();
    if (type === 'log') {
      loadTechLocations();
    }
    return () => { isMounted = false; };
  }, [type, loadTechLocations]);

  const hasCustomerCoords = useMemo(() => {
    return parseCoord(internalData?.latitude) !== null && parseCoord(internalData?.longitude) !== null;
  }, [internalData?.latitude, internalData?.longitude]);

  const effectivePetugasList = useMemo(() => {
    let baseList = [];
    if (masterPetugasList.length > 0) {
      baseList = masterPetugasList;
    } else if (directPetugasList && directPetugasList.length > 0) {
      baseList = directPetugasList;
    } else if (petugasList && Array.isArray(petugasList) && petugasList.length > 0) {
      baseList = petugasList;
    } else {
      try {
        const cached = getCachedData('otas_teknisi_cache');
        if (cached && Array.isArray(cached) && cached.length > 0) baseList = cached;
      } catch (_e) { }
    }

    return enrichAndSortPetugasWithProximity(baseList, techLocationsIndex, {
      custLat: internalData?.latitude,
      custLng: internalData?.longitude,
      custStation: internalData?.stasiun || '',
      sortMode: hasCustomerCoords ? petugasSortMode : 'station',
      isStationMatchFn: isStationMatch
    });
  }, [masterPetugasList, directPetugasList, petugasList, techLocationsIndex, internalData?.latitude, internalData?.longitude, internalData?.stasiun, hasCustomerCoords, petugasSortMode]);

  const nearestPetugasRecommendations = useMemo(() => {
    if (!hasCustomerCoords) return [];
    return getNearestRecommendations(effectivePetugasList, { limit: 3, maxMeters: 30000 });
  }, [hasCustomerCoords, effectivePetugasList]);

  const filteredPetugasForLog = useMemo(() => {
    if (!effectivePetugasList || !Array.isArray(effectivePetugasList)) return [];
    if (!petugasSearch.trim()) return effectivePetugasList;
    const q = petugasSearch.toLowerCase().trim();
    return effectivePetugasList.filter(ptg => {
      const nama = String(ptg.nama || '').toLowerCase();
      const nick = String(ptg.nickName || '').toLowerCase();
      const username = String(ptg.username || '').toLowerCase();
      const stasiun = String(ptg.stasiun || '').toLowerCase();
      const akunIkr = String(ptg.akunIkr || '').toLowerCase();
      const role = String(ptg.role || '').toLowerCase();
      const nik = String(ptg.nik || '').toLowerCase();
      return nama.includes(q) || nick.includes(q) || username.includes(q) || stasiun.includes(q) || akunIkr.includes(q) || role.includes(q) || nik.includes(q);
    });
  }, [effectivePetugasList, petugasSearch]);

  const selectedPetugasObj = useMemo(() => {
    if (!formData.petugas || !effectivePetugasList || effectivePetugasList.length === 0) return null;
    const pName = String(formData.petugas).trim().toLowerCase();
    const cleanP = pName.replace(/^@/, '');
    const firstWord = cleanP.split(' ')[0];
    const matches = effectivePetugasList.filter(t =>
      String(t.nama || '').trim().toLowerCase() === pName ||
      String(t.username || '').replace(/^@/, '').toLowerCase() === cleanP ||
      String(t.id || '') === pName
    );
    if (matches.length > 0) {
      return matches.find(t => Boolean(t.chatId || t.chat_id)) || matches[0];
    }
    // Fallback: pencocokan parsial berdasarkan kata utuh agar tidak salah cocokkan substring (mis. "setyo" vs "prasetyo")
    const firstWordRegex = firstWord.length >= 3
      ? new RegExp(`\\b${firstWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
      : null;
    const partialMatches = effectivePetugasList.filter(t => {
      const tNama = String(t.nama || '').toLowerCase();
      const tUser = String(t.username || '').replace(/^@/, '').toLowerCase();
      return (
        (tNama && cleanP && (tNama.includes(cleanP) || cleanP.includes(tNama))) ||
        (tUser && cleanP && (tUser.includes(cleanP) || cleanP.includes(tUser))) ||
        (firstWordRegex && (firstWordRegex.test(tNama) || firstWordRegex.test(tUser)))
      );
    });
    if (partialMatches.length > 0) {
      return partialMatches.find(t => Boolean(t.chatId || t.chat_id)) || partialMatches[0];
    }
    return null;
  }, [formData.petugas, effectivePetugasList]);

  // Auto-match Akun IKR Starlite dari teknisi OpsTracker yang dipilih (utamakan partner_ikr_id langsung dari list_petugas)
  useEffect(() => {
    if (!starliteInstallWo?.id || starliteInstallWo.isClosed) return;

    const rawInput = String(formData.petugas || '').trim();
    if (!rawInput) return;

    if (selectedPetugasObj?.partnerIkrId || selectedPetugasObj?.partner_ikr_id) {
      setSelectedStarliteIkrId(String(selectedPetugasObj.partnerIkrId || selectedPetugasObj.partner_ikr_id));
      return;
    }

    const pool = starliteIkrTechs.length > 0 ? starliteIkrTechs : allStarliteIkrTechs;
    const fullPool = [...starliteIkrTechs, ...allStarliteIkrTechs];
    if (fullPool.length === 0) return;

    const candidates = [
      selectedPetugasObj?.akun_ikr,
      selectedPetugasObj?.akunIkr,
      selectedPetugasObj?.nama,
      rawInput
    ]
      .map((v) => String(v || '').trim().toLowerCase())
      .filter(Boolean);

    const findMatch = (list) => {
      for (const q of candidates) {
        const exact = list.find((t) => String(t.name || '').trim().toLowerCase() === q);
        if (exact) return exact;
      }
      for (const q of candidates) {
        const words = q.split(/\s+/).filter((w) => w.length >= 3);
        if (words.length === 0) continue;
        const partial = list.find((t) => {
          const tName = String(t.name || '').trim().toLowerCase();
          return tName.includes(q) || q.includes(tName) || words.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(tName));
        });
        if (partial) return partial;
      }
      return null;
    };

    const matched = findMatch(pool) || findMatch(fullPool);
    if (matched) {
      setSelectedStarliteIkrId(String(matched.id));
    } else if (starliteInstallWo.ikrId) {
      setSelectedStarliteIkrId(String(starliteInstallWo.ikrId));
    } else {
      setSelectedStarliteIkrId('');
    }
  }, [formData.petugas, selectedPetugasObj, starliteInstallWo, starliteIkrTechs, allStarliteIkrTechs]);

  const selectedStarliteIkrName = useMemo(() => {
    if (!selectedStarliteIkrId) return '';
    if (selectedPetugasObj?.akunIkr && String(selectedPetugasObj.partnerIkrId || '') === String(selectedStarliteIkrId)) {
      return selectedPetugasObj.akunIkr;
    }
    const found = [...starliteIkrTechs, ...allStarliteIkrTechs].find((t) => String(t.id) === String(selectedStarliteIkrId));
    return found?.name || starliteInstallWo?.ikrName || '';
  }, [selectedStarliteIkrId, selectedPetugasObj, starliteIkrTechs, allStarliteIkrTechs, starliteInstallWo]);

  // STATE UNTUK CUSTOM DROPDOWN KELUHAN
  const [isKeluhanOpen, setIsKeluhanOpen] = useState(false);
  const keluhanOptionsList = [
    "Modem LOS / Nyala Merah",
    "Tidak Ada Internet",
    "Koneksi Putus-Putus / Lambat",
    "Kabel Putus / Jatuh",
    "Perangkat Mati / Modem Rusak",
    "Tindak Lanjut Visit Teknisi",
    "Lainnya"
  ];

  // STATE UNTUK CUSTOM DROPDOWN STASIUN (ADD/EDIT)
  const [isStationOpen, setIsStationOpen] = useState(false);
  const stationOptionsList = [
    "Alastua", "Brumbung", "Kalibodri", "Kaliwungu",
    "Kradenan", "Krengseng", "Randublatung", "Semarang Tawang",
    "Sulur", "Wadu", "Weleri"
  ];

  // STATE UNTUK CUSTOM DROPDOWN STATUS PELANGGAN (EDIT/ADD)
  const [isStatusOpen, setIsStatusOpen] = useState(false);
  const statusTriggerRef = useRef(null);
  const [statusDropdownPos, setStatusDropdownPos] = useState({ top: 0, bottom: 0, left: 0, width: 0, maxHeight: 320, openUp: false });

  const updateStatusDropdownPos = useCallback(() => {
    if (statusTriggerRef.current) {
      const rect = statusTriggerRef.current.getBoundingClientRect();
      const zoom = parseFloat(window.getComputedStyle(document.body).zoom) || 1;

      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      // Buka ke atas jika ruang di bawah tombol kurang dari 300px dan ruang atas lebih luas
      const openUp = spaceBelow < 300 && spaceAbove > spaceBelow;

      // Konversi koordinat viewport ke zoom coordinates document.body agar pas sempurna
      const adjustedLeft = rect.left / zoom;
      const adjustedWidth = rect.width / zoom;
      const adjustedTop = (rect.bottom + 6) / zoom;
      const adjustedBottom = (window.innerHeight - rect.top + 6) / zoom;
      const maxH = openUp ? Math.min(340, (spaceAbove - 20) / zoom) : Math.min(340, (spaceBelow - 20) / zoom);

      setStatusDropdownPos({
        top: adjustedTop,
        bottom: adjustedBottom,
        left: adjustedLeft,
        width: adjustedWidth,
        maxHeight: maxH,
        openUp
      });
    }
  }, []);

  useEffect(() => {
    if (!isStatusOpen) return;
    updateStatusDropdownPos();

    const handleScrollOrResize = () => updateStatusDropdownPos();
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [isStatusOpen, updateStatusDropdownPos]);

  const statusOptions = [
    { value: 'Sudah', label: 'Aktif', bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200', icon: 'check-circle' },
    { value: 'Belum', label: 'Waiting', bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200', icon: 'clock' },
    { value: 'Pending', label: 'Pending', bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200', icon: 'hourglass' },
    { value: 'Suspend', label: 'Suspend', bg: 'bg-orange-50', text: 'text-orange-600', border: 'border-orange-200', icon: 'pause-circle' },
    { value: 'Ready To Dismantle', label: 'Ready To Dismantle', bg: 'bg-orange-50', text: 'text-orange-800', border: 'border-orange-200', icon: 'alert-triangle' },
    { value: 'Dismantled', label: 'Dismantled', bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-300', icon: 'x-circle' },
    { value: 'Kendala', label: 'Kendala', bg: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-200', icon: 'alert-circle' }
  ];

  const currentStatusOption = statusOptions.find(opt => {
    const val = String(formData.aktivasi || '').trim().toUpperCase();
    const optVal = String(opt.value).toUpperCase();
    if (optVal === val) return true;
    if (val === 'WAITING' && optVal === 'BELUM') return true;
    if (val === 'AKTIF' && optVal === 'SUDAH') return true;
    return false;
  }) || {
    label: '-- Pilih Status --', bg: 'bg-slate-50', text: 'text-slate-500', border: 'border-slate-200', icon: 'help-circle'
  };

  const currentNormStatus = useMemo(() => {
    const val = String(formData.aktivasi !== undefined ? formData.aktivasi : (data?.aktivasi || '')).trim().toUpperCase();
    if (val === 'PENDING') return 'PENDING';
    if (val === 'KENDALA' || val.includes('KENDALA')) return 'KENDALA';
    if (val === 'READY TO DISMANTLE' || val === 'DISMANTLING') return 'READY TO DISMANTLE';
    if (val === 'DISMANTLED' || val === 'DISMANTLE') return 'DISMANTLED';
    if (val === 'SUSPEND') return 'SUSPEND';
    if (val === 'SUDAH' || val === 'AKTIF') return 'AKTIF';
    if (val === 'BELUM' || val === 'WAITING') return 'WAITING';
    const globalStat = String(getGlobalStatusStr(data || {})).toUpperCase();
    if (globalStat.includes('KENDALA')) return 'KENDALA';
    if (globalStat.includes('PENDING')) return 'PENDING';
    if (globalStat.includes('DISMANTLE')) return 'READY TO DISMANTLE';
    if (globalStat.includes('SUSPEND')) return 'SUSPEND';
    if (globalStat.includes('AKTIF')) return 'AKTIF';
    return 'WAITING';
  }, [formData.aktivasi, data]);

  // Dismantle hanya berlaku untuk status READY TO DISMANTLE dan DISMANTLED (SUSPEND BUKAN dismantle)
  const isDismantleStatus = useMemo(() => {
    return currentNormStatus === 'READY TO DISMANTLE' || currentNormStatus === 'DISMANTLED';
  }, [currentNormStatus]);

  const riwayatSelesai = useMemo(() => {
    if (!visitData || !Array.isArray(visitData)) return [];
    return visitData.filter(v => String(v.idPelanggan) === String(data?.idPelanggan) && v.status === 'DONE');
  }, [visitData, data]);

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = 'auto'; };
  }, []);

  let title = ""; let icon = "";
  if (type === 'edit') { title = "Edit Data Pelanggan"; icon = "edit"; }
  else if (type === 'confirm') { title = "Konfirmasi Jadwal Pemasangan"; icon = "calendar-check"; }
  else if (type === 'add') { title = "Tambah Pelanggan Baru"; icon = "user-plus"; }
  else if (type === 'log') {
    if (woTaskType === 'aktivasi') { title = "Penugasan WO: Aktivasi / IKR Baru"; icon = "zap"; }
    else if (woTaskType === 'dismantle') { title = "Penugasan WO: Dismantle / Tarik Perangkat"; icon = "package-minus"; }
    else { title = "Penugasan WO: Visit / Gangguan"; icon = "wrench"; }
  }
  else if (type === 'detail') { title = "Detail Profil Pelanggan"; icon = "user"; }

  const formatDateStr = (dateStr) => {
    if (!dateStr) return '-';
    return formatDateDisplay(dateStr) || dateStr;
  };

  const getDriveDirectUrl = (url) => {
    if (!url) return null;
    const match = url.match(/[-\w]{25,}/);
    if (match) return `https://drive.google.com/thumbnail?id=${match[0]}&sz=w800`;
    return url;
  };

  const handleInlineEdit = (fieldKey, value) => {
    setEditingField(fieldKey);
    setEditValue((value === '-' ? '' : value) || '');
  };

  const saveInlineEdit = async (fieldKey) => {
    if (editValue === (internalData[fieldKey] || '')) {
      setEditingField(null);
      return;
    }

    setIsSaving(true);

    const payload = { ...internalData, [fieldKey]: editValue };
    if (fieldKey === 'aktivasi') {
      const nextAktUp = String(editValue || '').trim().toUpperCase();
      const isPostActivation =
        nextAktUp === 'AKTIF' ||
        nextAktUp === 'SUDAH' ||
        nextAktUp === 'SUSPEND' ||
        nextAktUp === 'DISMANTLED' ||
        nextAktUp === 'DISMANTLE' ||
        nextAktUp === 'DISMANTLING' ||
        nextAktUp.includes('READY');
      payload.ikr = isPostActivation ? 'Sudah' : editValue;
    }
    if (fieldKey === 'odpAktual' && editValue) {
      const cleanKey = cleanOdpStr(editValue);
      const simpleKey = String(editValue).replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      const matched = odpData?.find(o => {
        const k1 = cleanOdpStr(o.kodeOdp || o.kode_odp || o.label);
        if (k1 && k1 === cleanKey) return true;
        const k2 = String(o.label || o.kodeOdp || o.kode_odp || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
        return Boolean(k2 && k2 === simpleKey);
      });
      if (matched && (matched.tahapPembangunan || matched.tahap_pembangunan)) {
        payload.tahapPembangunan = matched.tahapPembangunan || matched.tahap_pembangunan;
      }
    }

    try {
      const formatTgl = (tgl) => {
        if (!tgl) return '';
        if (tgl.includes('T')) {
          let f = tgl.replace('T', ' ');
          if (f.length === 16) f += ':00';
          return f;
        }
        return tgl;
      };

      let finalAktivasi = payload.aktivasi;
      let finalIkr = payload.ikr;
      const finalAktUp = String(finalAktivasi || '').trim().toUpperCase();
      if (finalAktivasi === 'Waiting') { finalAktivasi = 'Belum'; finalIkr = 'Belum'; }
      else if (finalAktivasi === 'Aktif') { finalAktivasi = 'Sudah'; finalIkr = 'Sudah'; }
      else if (
        finalAktUp === 'SUDAH' ||
        finalAktUp === 'SUSPEND' ||
        finalAktUp === 'DISMANTLED' ||
        finalAktUp === 'DISMANTLE' ||
        finalAktUp === 'DISMANTLING' ||
        finalAktUp.includes('READY')
      ) {
        finalIkr = 'Sudah';
      }

      const isWaitingStatus = String(finalAktivasi || '').trim().toUpperCase() === 'WAITING' || String(finalAktivasi || '').trim().toUpperCase() === 'BELUM';
      const isPendingStatus = String(finalAktivasi || '').trim().toUpperCase() === 'PENDING';
      const isKendalaStatus = String(finalAktivasi || '').trim().toUpperCase() === 'KENDALA';
      const isSuspendStatus = String(finalAktivasi || '').trim().toUpperCase() === 'SUSPEND';

      const finalInlineRepPending = isPendingStatus
        ? ((payload.reporterPending && payload.reporterPending !== initialPendingInfo.reporter) ? payload.reporterPending : (activeReporter || payload.reporterPending || 'Superuser'))
        : null;
      const finalInlineTglPending = isPendingStatus
        ? todayDateStr
        : null;

      const finalInlineRepKendala = isKendalaStatus
        ? ((payload.reporterKendala && payload.reporterKendala !== initialKendalaInfo.reporter) ? payload.reporterKendala : (activeReporter || payload.reporterKendala || 'Superuser'))
        : null;
      const finalInlineTglKendala = isKendalaStatus
        ? todayDateStr
        : null;

      const finalInlineRepSuspend = isSuspendStatus
        ? ((payload.reporterSuspend && payload.reporterSuspend !== initialSuspendInfo.reporter) ? payload.reporterSuspend : (activeReporter || payload.reporterSuspend || 'Superuser'))
        : null;
      const finalInlineTglSuspend = isSuspendStatus
        ? todayDateStr
        : null;

      const updateData = {
        nomor_hp: payload.nomorHp,
        alamat: payload.alamat,
        latitude: payload.latitude ? String(payload.latitude).replace(/^'+/, '').trim().replace(',', '.') : null,
        longitude: payload.longitude ? String(payload.longitude).replace(/^'+/, '').trim().replace(',', '.') : null,
        odp: payload.odpAktual,
        port_odp: payload.portOdp,
        sn_ont: payload.snOnt,
        kabel_precon: payload.kabelPrecon,
        status_aktivasi: finalAktivasi,
        status_ikr: finalIkr,
        tgl_aktivasi: formatTgl(payload.tglAktivasi),
        tgl_ikr: formatTgl(payload.tglIkr),
        petugas_aktivasi: payload.petugasAktivasi,
        petugas_ikr: payload.petugasIkr,
        catatan: isWaitingStatus ? (payload.catatanWaiting || payload.catatan || null) : (payload.catatan || null),
        catatan_pending: isPendingStatus ? (payload.catatanPending || null) : null,
        reporter_pending: finalInlineRepPending,
        tanggal_pending: isPendingStatus ? cleanDbDate(finalInlineTglPending || todayDateStr) : null,
        issue_kendala: isKendalaStatus ? (payload.issueKendala || null) : (isWaitingStatus ? null : (payload.issueKendala || null)),
        tanggal_kendala: isKendalaStatus ? cleanDbDate(finalInlineTglKendala || todayDateStr) : null,
        reporter_kendala: finalInlineRepKendala,
        tanggal_dismantle: isDismantleStatus ? cleanDbDate(payload.tanggalDismantle || todayDateStr) : null,
        reason_dismantle: isDismantleStatus ? (payload.reasonDismantle || null) : null,
        catatan_suspend: isSuspendStatus ? (payload.catatanSuspend || null) : null,
        reporter_suspend: isSuspendStatus ? finalInlineRepSuspend : null,
        tanggal_suspend: isSuspendStatus ? cleanDbDate(finalInlineTglSuspend || todayDateStr) : null
      };
      if (payload.namaSales !== undefined) updateData.nama_sales = payload.namaSales;
      if (payload.stasiun !== undefined) updateData.stasiun = payload.stasiun;
      if (payload.namaPelanggan !== undefined) updateData.nama_pelanggan = payload.namaPelanggan;
      if (payload.tahapPembangunan !== undefined) updateData.tahap_pembangunan = payload.tahapPembangunan;
      if (payload.ikrPartner !== undefined) updateData.ikr_partner = payload.ikrPartner;

      let { error } = await supabase.from('data_pelanggan').update(updateData).eq('id_pelanggan', payload.idPelanggan);
      if (error && (error.code === '42703' || error.code === 'PGRST204' || String(error.message || '').includes('catatan_pending') || String(error.message || '').includes('catatan_suspend') || String(error.message || '').includes('reporter_suspend') || String(error.message || '').includes('reporter_pending'))) {
        const fallbackData = { ...updateData };
        delete fallbackData.catatan_pending;
        delete fallbackData.reporter_pending;
        delete fallbackData.tanggal_pending;
        delete fallbackData.catatan_suspend;
        delete fallbackData.reporter_suspend;
        delete fallbackData.tanggal_suspend;
        if (isPendingStatus && payload.catatanPending) {
          fallbackData.issue_kendala = payload.catatanPending;
        }
        const res = await supabase.from('data_pelanggan').update(fallbackData).eq('id_pelanggan', payload.idPelanggan);
        error = res.error;
      }

      if (error) throw error;

      setIsSaving(false);
      const safeUpdatedLocal = {
        ...payload,
        aktivasi: finalAktivasi,
        status_aktivasi: finalAktivasi,
        ikr: finalIkr,
        status_ikr: finalIkr,
        catatanWaiting: isWaitingStatus ? (payload.catatanWaiting || payload.catatan || '') : (payload.catatanWaiting || ''),
        catatan: isWaitingStatus ? (payload.catatanWaiting || payload.catatan || '') : (payload.catatan || ''),
        catatanPending: isPendingStatus ? (payload.catatanPending || '') : '',
        reporterPending: isPendingStatus ? (finalInlineRepPending || '') : '',
        tanggalPending: isPendingStatus ? (finalInlineTglPending || '') : '',
        reporter_pending: isPendingStatus ? (finalInlineRepPending || '') : '',
        tanggal_pending: isPendingStatus ? (finalInlineTglPending || '') : '',
        catatanSuspend: isSuspendStatus ? (payload.catatanSuspend || '') : '',
        reporterSuspend: isSuspendStatus ? (finalInlineRepSuspend || '') : '',
        tanggalSuspend: isSuspendStatus ? (finalInlineTglSuspend || '') : '',
        reporter_suspend: isSuspendStatus ? (finalInlineRepSuspend || '') : '',
        tanggal_suspend: isSuspendStatus ? (finalInlineTglSuspend || '') : '',
        issueKendala: isWaitingStatus ? '' : (payload.issueKendala || ''),
        reporterKendala: isKendalaStatus ? (finalInlineRepKendala || '') : '',
        tanggalKendala: isKendalaStatus ? (finalInlineTglKendala || '') : '',
        reporter_kendala: isKendalaStatus ? (finalInlineRepKendala || '') : '',
        tanggal_kendala: isKendalaStatus ? (finalInlineTglKendala || '') : ''
      };
      if (onLocalPelangganUpdate) onLocalPelangganUpdate([safeUpdatedLocal]);
      setInternalData(safeUpdatedLocal);
      setEditingField(null);

      // Audit Trail Log ke activity_logs
      try {
        const isStatusField = editingField === 'aktivasi' || editingField === 'ikr';
        const oldVal = internalData[editingField];
        const newVal = payload[editingField];
        logActivity({
          module: 'Data Pelanggan',
          action: isStatusField ? 'UPDATE_STATUS' : 'UPDATE_PELANGGAN',
          description: isStatusField
            ? `Mengubah status "${editingField}" pelanggan ${payload.idPelanggan} (${payload.namaPelanggan || ''}) dari "${oldVal || '-'}" menjadi "${newVal || '-'}" (Detail Modal)`
            : `Memperbarui field "${editingField}" pada pelanggan ${payload.idPelanggan} (${payload.namaPelanggan || ''}) (Detail Modal)`,
          metadata: {
            idPelanggan: payload.idPelanggan,
            namaPelanggan: payload.namaPelanggan,
            field: editingField,
            nilaiSebelumnya: oldVal || null,
            nilaiBaru: newVal || null
          }
        });
      } catch (logErr) {
        console.warn('Gagal mencatat log detail edit:', logErr);
      }
    } catch (err) {
      setIsSaving(false);
      setMessage({ type: 'error', text: 'Database Error: ' + err.message });
    }
  };

  const renderEditableDetailRow = ({ label, fieldKey, fullWidth = false, options = null, type = 'text', readOnly = false, valueOverride = null }) => {
    const isEditing = editingField === fieldKey;
    const value = valueOverride !== null ? valueOverride : internalData[fieldKey];

    return (
      <div className={`flex flex-col border-b border-slate-100 pb-2 relative group min-w-0 ${fullWidth ? 'col-span-2' : ''}`}>
        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">{label}</span>
        {isEditing ? (
          <div className="flex items-center gap-2 mt-1 relative z-[60]">
            {options ? (
              <select value={editValue} onChange={e => setEditValue(e.target.value)} disabled={isSaving} className="flex-1 p-1.5 text-sm border border-slate-300 rounded focus:ring-1 focus:ring-blue-500 bg-white">
                <option value="">-- Pilih --</option>
                {options.map((opt, optIdx) => (
                  <option key={`${opt.value || opt}-${optIdx}`} value={opt.value || opt}>{opt.label || opt}</option>
                ))}
              </select>
            ) : (
              <input type={type} value={editValue} onChange={e => setEditValue(e.target.value)} disabled={isSaving} placeholder={`Ketik ${label.toLowerCase()}...`} className="flex-1 p-1.5 text-sm border border-slate-300 rounded focus:ring-1 focus:ring-blue-500" />
            )}
            <button disabled={isSaving} onClick={() => saveInlineEdit(fieldKey)} className="p-1.5 bg-emerald-100 text-emerald-600 rounded hover:bg-emerald-200 disabled:opacity-50 transition-colors"><Icon name="check" size={14} /></button>
            <button disabled={isSaving} onClick={() => setEditingField(null)} className="p-1.5 bg-rose-100 text-rose-600 rounded hover:bg-rose-200 disabled:opacity-50 transition-colors"><Icon name="x" size={14} /></button>
          </div>
        ) : (
          <div className="flex items-center justify-between min-w-0">
            <span className="text-sm font-semibold text-slate-800 break-words pr-6 min-w-0 [overflow-wrap:anywhere]">{value || '-'}</span>
            {!readOnly && fieldKey && (
              <button onClick={() => handleInlineEdit(fieldKey, value)} className="text-slate-400 hover:text-blue-500 transition-colors opacity-100 lg:opacity-0 lg:group-hover:opacity-100 absolute right-0 top-1/2 mt-1 bg-white p-1 rounded-md shadow-sm border border-slate-100">
                <Icon name="edit-2" size={14} />
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const autoResizeTextarea = (el) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  };

  const syncWaitingConfirmToNote = (nextConfirmed, nextDate, nextTime) => {
    setIsWaitingConfirmed(nextConfirmed);
    setWaitingConfirmDate(nextDate);
    setWaitingConfirmTime(nextTime);
    setFormData(prev => {
      const baseWaiting = stripWaitingConfirmTag(prev.catatanWaiting || '');
      const baseGeneral = stripWaitingConfirmTag(prev.catatan || '');
      const baseAktivasi = stripWaitingConfirmTag(prev.catatanAktivasi || '');
      if (!nextConfirmed) {
        return {
          ...prev,
          catatanWaiting: baseWaiting,
          catatan: baseGeneral,
          catatanAktivasi: baseAktivasi
        };
      }
      const tag = buildWaitingConfirmTag(nextDate, nextTime);
      return {
        ...prev,
        catatanWaiting: baseWaiting ? `${baseWaiting} • ${tag}` : tag,
        catatan: baseGeneral,
        catatanAktivasi: baseAktivasi ? `${baseAktivasi} • ${tag}` : tag,
        ...(nextDate ? { tglIkr: nextDate } : {})
      };
    });
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => {
      const next = { ...prev, [name]: value };
      if (name === 'odpAktual' && value) {
        const cleanKey = cleanOdpStr(value);
        const simpleKey = String(value).replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
        const matched = odpData?.find(o => {
          const k1 = cleanOdpStr(o.kodeOdp || o.kode_odp || o.label);
          if (k1 && k1 === cleanKey) return true;
          const k2 = String(o.label || o.kodeOdp || o.kode_odp || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
          return Boolean(k2 && k2 === simpleKey);
        });
        if (matched && (matched.tahapPembangunan || matched.tahap_pembangunan)) {
          next.tahapPembangunan = matched.tahapPembangunan || matched.tahap_pembangunan;
        }
      }
      return next;
    });
  };

  const handleSave = async (_e, overrideConfirmed = null) => {
    try {
      // --- LOGIKA WO OPERASIONAL (VISIT, AKTIVASI, DISMANTLE) ---
      if (type === 'log') {
        const listTeknisi = (directPetugasList && directPetugasList.length > 0)
          ? directPetugasList
          : ((petugasList && petugasList.length > 0) ? petugasList : effectivePetugasList);
        let usernamePetugas = formData.petugas;
        if (formData.petugas && listTeknisi.length > 0) {
          const cleanInput = String(formData.petugas).replace(/^@/, '').toLowerCase().trim();
          const firstWord = cleanInput.split(' ')[0];
          let matches = listTeknisi.filter(t =>
            String(t.username || '').replace(/^@/, '').toLowerCase().trim() === cleanInput ||
            String(t.nama || '').trim().toLowerCase() === cleanInput ||
            String(t.nama || '').trim().toLowerCase() === String(formData.petugas).trim().toLowerCase()
          );
          if (matches.length === 0) {
            matches = listTeknisi.filter(t => {
              const tNama = String(t.nama || '').toLowerCase();
              const tUser = String(t.username || '').replace(/^@/, '').toLowerCase();
              return (
                (tNama && cleanInput && (tNama.includes(cleanInput) || cleanInput.includes(tNama))) ||
                (tUser && cleanInput && (tUser.includes(cleanInput) || cleanInput.includes(tUser))) ||
                (firstWord.length >= 3 && (tNama.includes(firstWord) || tUser.includes(firstWord)))
              );
            });
          }
          const teknisiTerpilih = matches.find(t => Boolean(t.chatId || t.chat_id)) || matches[0];
          if (teknisiTerpilih && teknisiTerpilih.username) {
            usernamePetugas = teknisiTerpilih.username.startsWith('@')
              ? teknisiTerpilih.username
              : '@' + teknisiTerpilih.username;
          }
        }

        // Helper: Ambil data pelanggan lengkap (gabungan formData, data lokal, dan Supabase master data_pelanggan)
        const getCompleteCustomerPayload = async (extraFields = {}) => {
          let custAlamat = formData.alamat || data.alamat || data.alamat_pelanggan || data.alamat_pemasangan || '';
          let custHp = formData.nomorHp || data.nomorHp || data.nomor_hp || '';
          let custOdp = formData.odpAktual || data.odpAktual || data.odp || data.kodeOdp || data.kode_odp || '';
          let custPort = formData.portOdp || data.portOdp || data.port_odp || data.port || '';
          let custLat = formData.latitude || data.latitude || '';
          let custLng = formData.longitude || data.longitude || '';
          let custSn = formData.snOnt || data.snOnt || data.sn_ont || data.sn || '';
          let custNama = formData.namaPelanggan || data.namaPelanggan || data.nama_pelanggan || '';
          let custStasiun = formData.stasiun || data.stasiun || '';

          const targetId = String(data.idPelanggan || data.id_pelanggan || '').trim().toUpperCase();

          // Jika ada field penting yang belum lengkap di memori, ambil dari master data_pelanggan
          if (targetId && (!custAlamat || !custOdp || !custHp || !custLat || !custSn)) {
            try {
              const { data: dbCust } = await supabase
                .from('data_pelanggan')
                .select('nama_pelanggan,stasiun,alamat,nomor_hp,odp,port_odp,latitude,longitude,sn_ont')
                .eq('id_pelanggan', targetId)
                .maybeSingle();
              if (dbCust) {
                if (!custNama) custNama = dbCust.nama_pelanggan || '';
                if (!custStasiun) custStasiun = dbCust.stasiun || '';
                if (!custAlamat) custAlamat = dbCust.alamat || '';
                if (!custHp) custHp = dbCust.nomor_hp || '';
                if (!custOdp) custOdp = dbCust.odp || '';
                if (!custPort) custPort = dbCust.port_odp || '';
                if (!custLat) custLat = dbCust.latitude || '';
                if (!custLng) custLng = dbCust.longitude || '';
                if (!custSn) custSn = dbCust.sn_ont || '';
              }
            } catch (_e) { }
          }

          return {
            id_pelanggan: targetId,
            nama_pelanggan: custNama,
            stasiun: custStasiun,
            alamat: custAlamat || null,
            nomor_hp: custHp || null,
            odp: custOdp || null,
            port: custPort || null,
            latitude: custLat ? String(custLat).replace(/^'+/, '').trim() : null,
            longitude: custLng ? String(custLng).replace(/^'+/, '').trim() : null,
            sn_ont: custSn || null,
            petugas: usernamePetugas,
            petugas_username: usernamePetugas,
            status_wo: 'DISPATCHED',
            ...extraFields
          };
        };

        // 1. TUGAS VISIT GANGGUAN
        if (woTaskType === 'visit') {
          if (!formData.catatanKendala.trim()) {
            setMessage({ type: 'error', text: 'Deskripsi kendala wajib diisi!' });
            return;
          }
          if (!evidenceFile && !evidencePreview) {
            setMessage({ type: 'error', text: 'Evidence foto laporan pelanggan wajib diunggah!' });
            return;
          }
          setIsSaving(true);
          setMessage(null);

          const now = new Date();
          const localTimestamp = now.getFullYear() + '-' +
            String(now.getMonth() + 1).padStart(2, '0') + '-' +
            String(now.getDate()).padStart(2, '0') + ' ' +
            String(now.getHours()).padStart(2, '0') + ':' +
            String(now.getMinutes()).padStart(2, '0') + ':' +
            String(now.getSeconds()).padStart(2, '0');
          const tglWo = localTimestamp.split(' ')[0];

          // Upload foto evidence ke Supabase Storage jika ada file yang dipilih
          let uploadedEvidenceUrl = evidenceFile ? '' : (evidencePreview || '');
          if (evidenceFile) {
            setIsUploadingEvidence(true);
            try {
              const ext = evidenceFile.name ? (evidenceFile.name.split('.').pop() || 'jpg').toLowerCase() : 'jpg';
              const cleanId = String(internalData.idPelanggan || data?.idPelanggan || 'cust').replace(/[^a-zA-Z0-9_-]/g, '_');
              const fileName = `${cleanId}_${Date.now()}.${ext}`;
              const storagePath = `evidence/${fileName}`;

              const { error: upErr } = await supabase.storage
                .from('kmz-master')
                .upload(storagePath, evidenceFile, {
                  contentType: evidenceFile.type || 'image/jpeg',
                  upsert: true
                });

              if (upErr) {
                console.warn("Upload evidence photo warning:", upErr);
              } else {
                const { data: pubData } = supabase.storage
                  .from('kmz-master')
                  .getPublicUrl(storagePath);
                uploadedEvidenceUrl = pubData?.publicUrl || '';
              }
            } catch (errUp) {
              console.warn("Gagal upload foto evidence ke storage:", errUp);
            } finally {
              setIsUploadingEvidence(false);
            }
          }

          const woVisitPayload = await getCompleteCustomerPayload({
            tanggal_wo: tglWo,
            tipe_wo: 'VISIT',
            catatan: `[${formData.keluhan || 'Keluhan'}] ${formData.catatanKendala || ''}`,
            foto_evidence: uploadedEvidenceUrl || null
          });

          const payload = {
            idPelanggan: woVisitPayload.id_pelanggan,
            namaPelanggan: woVisitPayload.nama_pelanggan,
            stasiun: woVisitPayload.stasiun,
            keluhan: formData.keluhan || '',
            catatan: formData.catatanKendala || '',
            snOnt: woVisitPayload.sn_ont || '',
            odpAktual: woVisitPayload.odp || '',
            portOdp: woVisitPayload.port || '',
            nomorHp: woVisitPayload.nomor_hp || '',
            alamat: woVisitPayload.alamat || '',
            latitude: woVisitPayload.latitude || '',
            longitude: woVisitPayload.longitude || '',
            petugas: usernamePetugas,
            evidence: uploadedEvidenceUrl || '',
            fotoEvidence: uploadedEvidenceUrl || '',
            timestamp: localTimestamp
          };

          const finalizeSuccessLog = () => {
            try { if (onLocalVisitUpdate) onLocalVisitUpdate('add', payload); } catch (e) { console.error("Abaikan error tabel:", e); }
            setIsSaving(false);
            setIsSuccess(true);
            setTimeout(() => onClose(true), 1500);
          };

          // Simpan ke log_wo_dispatch untuk monitoring harian
          const { error: woVisitErr } = await supabase.from('log_wo_dispatch').insert([woVisitPayload]);
          if (woVisitErr) console.warn("Supabase log_wo_dispatch visit insert warning:", woVisitErr);
          if (onLocalWoDispatchAdd) onLocalWoDispatchAdd(woVisitPayload);
          if (onLocalPelangganUpdate) {
            onLocalPelangganUpdate([{
              ...data,
              activeWo: {
                petugas: usernamePetugas,
                tanggal: woVisitPayload.tanggal_wo,
                tipe: 'VISIT',
                status: 'DISPATCHED',
                fotoEvidence: uploadedEvidenceUrl || null
              }
            }]);
          }

          sendTelegramVisitDM(payload, listTeknisi);

          // Audit Trail Log ke activity_logs
          logActivity({
            module: 'Penugasan WO',
            action: 'TUGASKAN_WO_VISIT',
            description: `Menugaskan WO Visit kepada teknisi ${usernamePetugas || '-'} untuk pelanggan ${woVisitPayload.id_pelanggan} (${woVisitPayload.nama_pelanggan}) - Keluhan: ${formData.keluhan || '-'}`,
            metadata: {
              idPelanggan: woVisitPayload.id_pelanggan,
              namaPelanggan: woVisitPayload.nama_pelanggan,
              stasiun: woVisitPayload.stasiun,
              teknisi: usernamePetugas,
              keluhan: formData.keluhan,
              catatan: formData.catatanKendala,
              evidence: uploadedEvidenceUrl || null
            }
          });

          finalizeSuccessLog();
          return;
        }

        // 2. TUGAS AKTIVASI / IKR
        if (woTaskType === 'aktivasi') {
          if (!formData.petugas || !String(formData.petugas).trim()) {
            setMessage({ type: 'error', text: 'Pilih atau tentukan teknisi IKR yang ditugaskan terlebih dahulu!' });
            return;
          }
          setIsSaving(true);
          setMessage(null);

          const formatTgl = (tgl) => {
            if (!tgl) return null;
            if (tgl.includes('T')) {
              let f = tgl.replace('T', ' ');
              if (f.length === 16) f += ':00';
              return f;
            }
            if (/^\d{4}-\d{2}-\d{2}$/.test(tgl)) return `${tgl} 09:00:00`;
            return tgl;
          };

          const tglIkrFormatted = formatTgl(formData.tglIkr);
          const tglWo = formData.tglIkr || new Date().toISOString().split('T')[0];
          const cleanAktNote = stripWaitingConfirmTag(formData.catatanAktivasi || '');
          const aktivasiConfirmTag = isWaitingConfirmed ? buildWaitingConfirmTag(waitingConfirmDate, waitingConfirmTime) : '';
          const finalCatatanAktivasi = cleanAktNote && aktivasiConfirmTag
            ? `${cleanAktNote} • ${aktivasiConfirmTag}`
            : (cleanAktNote || aktivasiConfirmTag);

          const baseCustomerNote = stripWaitingConfirmTag(data?.catatan || '');
          const catatanBaru = finalCatatanAktivasi
            ? (baseCustomerNote ? `${baseCustomerNote} • ${finalCatatanAktivasi}` : finalCatatanAktivasi)
            : baseCustomerNote;

          // Catatan: Pada data_pelanggan, kita TIDAK mengisi petugas_ikr atau petugas_aktivasi
          // agar kolom permanen tetap bersih dan fokus pada reporting final saat selesai aktif.
          const updateData = {
            tgl_ikr: tglIkrFormatted,
            catatan: catatanBaru || null
          };

          const woAktivasiPayload = await getCompleteCustomerPayload({
            tanggal_wo: tglWo,
            tipe_wo: 'AKTIVASI',
            catatan: finalCatatanAktivasi || ''
          });

          const doSaveAktivasi = async () => {
            try {
              // 1. Simpan penugasan harian ke log_wo_dispatch
              const { error: woErr } = await supabase.from('log_wo_dispatch').insert([woAktivasiPayload]);
              if (woErr) throw woErr;
              if (onLocalWoDispatchAdd) onLocalWoDispatchAdd(woAktivasiPayload);

              // 2. Simpan catatan & tgl_ikr ke data_pelanggan (tanpa mengisi petugas_ikr / petugas_aktivasi)
              const { error: sbErr } = await supabase.from('data_pelanggan').update(updateData).eq('id_pelanggan', data.idPelanggan);
              if (sbErr) console.warn("Update data_pelanggan tgl/catatan:", sbErr);

              // 3. Update lokal dengan penanda activeWo agar UI langsung menampilkan badge penugasan
              const localUpdated = {
                ...data,
                tglIkr: tglIkrFormatted,
                catatan: catatanBaru,
                catatanWaiting: catatanBaru,
                activeWo: {
                  petugas: usernamePetugas,
                  tanggal: tglWo,
                  tipe: 'AKTIVASI',
                  status: 'DISPATCHED',
                  catatan: finalCatatanAktivasi || ''
                }
              };

              if (onLocalPelangganUpdate) onLocalPelangganUpdate([localUpdated]);

              // Sinkronkan penugasan IKR ke API Partner Starlite jika WO task=installation masih open & teknisi Starlite dipilih
              let syncedStarliteIkrName = '';
              if (starliteInstallWo?.id && !starliteInstallWo.isClosed && selectedStarliteIkrId) {
                await reassignPartnerWorkOrder(starliteInstallWo.id, selectedStarliteIkrId);
                const chosenStarliteTech = [...starliteIkrTechs, ...allStarliteIkrTechs].find((t) => String(t.id) === String(selectedStarliteIkrId));
                syncedStarliteIkrName = chosenStarliteTech?.name || selectedStarliteIkrName || '';
                if (syncedStarliteIkrName) {
                  await supabase
                    .from('data_pelanggan')
                    .update({ ikr_partner: syncedStarliteIkrName })
                    .eq('id_pelanggan', data.idPelanggan);
                  localUpdated.ikrPartner = syncedStarliteIkrName;
                  localUpdated.ikr_partner = syncedStarliteIkrName;
                  if (onLocalPelangganUpdate) onLocalPelangganUpdate([localUpdated]);
                }
                logActivity({
                  module: 'Penugasan WO',
                  action: 'SYNC_STARLITE_WO_AKTIVASI',
                  description: `Sinkronisasi penugasan WO Aktivasi Starlite ${starliteInstallWo.ticketNumber} (${woAktivasiPayload.id_pelanggan}) ke IKR ${syncedStarliteIkrName || selectedStarliteIkrId}`,
                  metadata: {
                    workOrderId: starliteInstallWo.id,
                    ticketNumber: starliteInstallWo.ticketNumber,
                    ikrId: selectedStarliteIkrId,
                    ikrName: syncedStarliteIkrName
                  }
                });
              }

              const telePayload = {
                idPelanggan: woAktivasiPayload.id_pelanggan,
                namaPelanggan: woAktivasiPayload.nama_pelanggan,
                stasiun: woAktivasiPayload.stasiun,
                alamat: woAktivasiPayload.alamat || '',
                latitude: woAktivasiPayload.latitude || '',
                longitude: woAktivasiPayload.longitude || '',
                nomorHp: woAktivasiPayload.nomor_hp || '',
                odpAktual: woAktivasiPayload.odp || '',
                portOdp: woAktivasiPayload.port || '',
                tglIkr: formData.tglIkr || '',
                catatan: finalCatatanAktivasi || '',
                petugas: usernamePetugas
              };
              sendTelegramAktivasiDM(telePayload, listTeknisi);

              // Audit Trail Log ke activity_logs
              logActivity({
                module: 'Penugasan WO',
                action: 'TUGASKAN_WO_AKTIVASI',
                description: `Menugaskan WO Aktivasi/IKR kepada teknisi ${usernamePetugas || '-'} untuk pelanggan ${woAktivasiPayload.id_pelanggan} (${woAktivasiPayload.nama_pelanggan})`,
                metadata: {
                  idPelanggan: woAktivasiPayload.id_pelanggan,
                  namaPelanggan: woAktivasiPayload.nama_pelanggan,
                  stasiun: woAktivasiPayload.stasiun,
                  teknisi: usernamePetugas,
                  tglIkr: formData.tglIkr,
                  catatan: formData.catatanAktivasi
                }
              });

              setIsSaving(false);
              setIsSuccess(true);
              setTimeout(() => onClose(false), 1500);
            } catch (err) {
              console.error("Gagal simpan WO Aktivasi:", err);
              setIsSaving(false);
              setMessage({ type: 'error', text: err.message || 'Gagal menyimpan penugasan WO Aktivasi' });
            }
          };

          doSaveAktivasi();
          return;
        }

        // 3. TUGAS DISMANTLE / TARIK PERANGKAT
        if (woTaskType === 'dismantle') {
          if (!formData.petugas || !String(formData.petugas).trim()) {
            setMessage({ type: 'error', text: 'Pilih atau tentukan teknisi penarikan dismantle terlebih dahulu!' });
            return;
          }
          setIsSaving(true);
          setMessage(null);

          const tglDismantle = formData.tanggalDismantle || new Date().toISOString().split('T')[0];
          const woStr = `[WO DISMANTLE] Teknisi: ${usernamePetugas}${formData.catatanDismantle?.trim() ? ` | Catatan: ${formData.catatanDismantle.trim()}` : ''}`;
          const reasonPure = formData.alasanDismantle || 'Permintaan Berhenti Langganan';

          const updateData = {
            status_aktivasi: 'Ready To Dismantle',
            tanggal_dismantle: tglDismantle,
            wo_dismantle: woStr,
            reason_dismantle: reasonPure
          };
          if (formData.snOnt && formData.snOnt.trim()) {
            updateData.sn_ont = formData.snOnt.trim();
          }

          const woDismantlePayload = await getCompleteCustomerPayload({
            tanggal_wo: tglDismantle,
            tipe_wo: 'DISMANTLE',
            catatan: formData.catatanDismantle || 'WO Dismantle perangkat pelanggan',
            alasan_dismantle: reasonPure
          });

          const doSaveDismantle = async () => {
            try {
              // 1. Simpan penugasan harian ke log_wo_dispatch
              const { error: woDismantleErr } = await supabase.from('log_wo_dispatch').insert([woDismantlePayload]);
              if (woDismantleErr) console.warn("Supabase log_wo_dispatch dismantle insert warning:", woDismantleErr);
              if (onLocalWoDispatchAdd) onLocalWoDispatchAdd(woDismantlePayload);

              // 2. Update status data_pelanggan
              let { error: sbErr } = await supabase.from('data_pelanggan').update(updateData).eq('id_pelanggan', data.idPelanggan);
              if (sbErr && sbErr.code === '42703' && updateData.wo_dismantle) {
                const fallbackUpdate = {
                  ...updateData,
                  reason_dismantle: `${updateData.wo_dismantle} | Alasan: ${updateData.reason_dismantle}`
                };
                delete fallbackUpdate.wo_dismantle;
                const { error: fbErr } = await supabase.from('data_pelanggan').update(fallbackUpdate).eq('id_pelanggan', data.idPelanggan);
                if (fbErr) throw fbErr;
              } else if (sbErr) {
                throw sbErr;
              }

              const localUpdated = {
                ...data,
                aktivasi: 'Ready To Dismantle',
                statusAktivasi: 'Ready To Dismantle',
                status_aktivasi: 'Ready To Dismantle',
                tanggalDismantle: tglDismantle,
                tanggal_dismantle: tglDismantle,
                woDismantle: woStr,
                reasonDismantle: reasonPure,
                reason_dismantle: reasonPure,
                ...(formData.snOnt && formData.snOnt.trim() ? { snOnt: formData.snOnt.trim(), sn_ont: formData.snOnt.trim() } : {}),
                activeWo: {
                  petugas: usernamePetugas,
                  tanggal: tglDismantle,
                  tipe: 'DISMANTLE',
                  status: 'DISPATCHED'
                }
              };

              if (onLocalPelangganUpdate) onLocalPelangganUpdate([localUpdated]);

              // Sinkronkan penugasan IKR ke API Partner Starlite jika WO task=dismantle masih open & teknisi Starlite dipilih
              let syncedStarliteIkrName = '';
              if (starliteInstallWo?.id && !starliteInstallWo.isClosed && selectedStarliteIkrId) {
                await reassignPartnerWorkOrder(starliteInstallWo.id, selectedStarliteIkrId);
                const chosenStarliteTech = [...starliteIkrTechs, ...allStarliteIkrTechs].find((t) => String(t.id) === String(selectedStarliteIkrId));
                syncedStarliteIkrName = chosenStarliteTech?.name || selectedStarliteIkrName || '';
                if (syncedStarliteIkrName) {
                  await supabase
                    .from('data_pelanggan')
                    .update({ ikr_partner: syncedStarliteIkrName })
                    .eq('id_pelanggan', data.idPelanggan);
                  localUpdated.ikrPartner = syncedStarliteIkrName;
                  localUpdated.ikr_partner = syncedStarliteIkrName;
                  if (onLocalPelangganUpdate) onLocalPelangganUpdate([localUpdated]);
                }
                logActivity({
                  module: 'Penugasan WO',
                  action: 'SYNC_STARLITE_WO_DISMANTLE',
                  description: `Sinkronisasi penugasan WO Dismantle Starlite ${starliteInstallWo.ticketNumber} (${woDismantlePayload.id_pelanggan}) ke IKR ${syncedStarliteIkrName || selectedStarliteIkrId}`,
                  metadata: {
                    workOrderId: starliteInstallWo.id,
                    ticketNumber: starliteInstallWo.ticketNumber,
                    ikrId: selectedStarliteIkrId,
                    ikrName: syncedStarliteIkrName
                  }
                });
              }

              const telePayload = {
                idPelanggan: woDismantlePayload.id_pelanggan,
                namaPelanggan: woDismantlePayload.nama_pelanggan,
                stasiun: woDismantlePayload.stasiun,
                alamat: woDismantlePayload.alamat || '',
                latitude: woDismantlePayload.latitude || '',
                longitude: woDismantlePayload.longitude || '',
                nomorHp: woDismantlePayload.nomor_hp || '',
                snOnt: woDismantlePayload.sn_ont || '',
                tanggalDismantle: tglDismantle,
                reasonDismantle: formData.alasanDismantle || 'Permintaan Berhenti Langganan',
                catatan: formData.catatanDismantle || '',
                petugas: usernamePetugas
              };
              sendTelegramDismantleDM(telePayload, listTeknisi);

              // Audit Trail Log ke activity_logs
              logActivity({
                module: 'Penugasan WO',
                action: 'TUGASKAN_WO_DISMANTLE',
                description: `Menugaskan WO Dismantle/Tarik Perangkat kepada teknisi ${usernamePetugas || '-'} untuk pelanggan ${woDismantlePayload.id_pelanggan} (${woDismantlePayload.nama_pelanggan}) - Alasan: ${formData.alasanDismantle || '-'}`,
                metadata: {
                  idPelanggan: woDismantlePayload.id_pelanggan,
                  namaPelanggan: woDismantlePayload.nama_pelanggan,
                  stasiun: woDismantlePayload.stasiun,
                  teknisi: usernamePetugas,
                  alasan: formData.alasanDismantle,
                  catatan: formData.catatanDismantle
                }
              });

              setIsSaving(false);
              setIsSuccess(true);
              setTimeout(() => onClose(false), 1500);
            } catch (err) {
              console.error("Gagal simpan WO Dismantle:", err);
              setIsSaving(false);
              setMessage({ type: 'error', text: err.message || 'Gagal menyimpan penugasan WO Dismantle' });
            }
          };

          doSaveDismantle();
          return;
        }
      } // <--- KURUNG KURAWAL INI YANG SEBELUMNYA HILANG

      // --- LOGIKA PELANGGAN BARU ---
      if (type === 'add') {
        if (!formData.idPelanggan.trim() || !formData.namaPelanggan.trim() || !formData.stasiun.trim()) {
          setMessage({ type: 'error', text: 'ID Pelanggan, Nama, dan Stasiun wajib diisi!' }); return;
        }
        setIsSaving(true); setMessage(null);

        const nowIso = new Date().toISOString();
        const formattedId = String(formData.idPelanggan).trim().toUpperCase();

        const isPendingAdd = String(formData.aktivasi || '').trim().toUpperCase() === 'PENDING';
        const isKendalaAdd = String(formData.aktivasi || '').trim().toUpperCase() === 'KENDALA';
        const supabaseAddPayload = {
          id_pelanggan: formattedId,
          nama_pelanggan: formData.namaPelanggan || '',
          alamat: formData.alamat || '',
          stasiun: formData.stasiun || '',
          nomor_hp: formData.nomorHp || '',
          nama_sales: formData.namaSales || 'Daftar Mandiri',
          odp: String(formData.odpAktual || '').trim().toUpperCase(),
          port_odp: formData.portOdp || '',
          kabel_precon: formData.kabelPrecon || '',
          tahap_pembangunan: formData.tahapPembangunan || '',
          latitude: formData.latitude ? String(formData.latitude).replace(/^'+/, '').trim().replace(',', '.') : '',
          longitude: formData.longitude ? String(formData.longitude).replace(/^'+/, '').trim().replace(',', '.') : '',
          status_ikr: isPendingAdd ? 'Pending' : (isKendalaAdd ? 'Kendala' : 'Belum'),
          status_aktivasi: formData.aktivasi || 'Belum',
          catatan: formData.catatan || '',
          catatan_pending: isPendingAdd ? (formData.catatanPending || '') : null,
          reporter_pending: isPendingAdd ? (formData.reporterPending || activeReporter) : null,
          tanggal_pending: isPendingAdd ? (formData.tanggalPending || todayDateStr) : null,
          issue_kendala: isKendalaAdd ? (formData.issueKendala || '') : (isPendingAdd ? null : (formData.issueKendala || '')),
          reporter_kendala: isKendalaAdd ? (formData.reporterKendala || activeReporter) : null,
          tanggal_kendala: isKendalaAdd ? (formData.tanggalKendala || todayDateStr) : null,
          tanggal_dismantle: isDismantleStatus ? (formData.tanggalDismantle || null) : null,
          reason_dismantle: isDismantleStatus ? (formData.reasonDismantle || null) : null,
          created_at: nowIso,
          updated_at: nowIso
        };

        const finalizeSuccessAdd = () => {
          try {
            if (onLocalPelangganUpdate) {
              onLocalPelangganUpdate([{
                ...formData,
                idPelanggan: formattedId,
                ikr: isPendingAdd ? 'Pending' : (isKendalaAdd ? 'Kendala' : 'Belum'),
                aktivasi: formData.aktivasi || 'Belum',
                catatanPending: isPendingAdd ? (formData.catatanPending || '') : '',
                reporterPending: isPendingAdd ? (formData.reporterPending || activeReporter) : '',
                tanggalPending: isPendingAdd ? (formData.tanggalPending || todayDateStr) : '',
                reporter_pending: isPendingAdd ? (formData.reporterPending || activeReporter) : '',
                tanggal_pending: isPendingAdd ? (formData.tanggalPending || todayDateStr) : '',
                issueKendala: isKendalaAdd ? (formData.issueKendala || '') : '',
                reporterKendala: isKendalaAdd ? (formData.reporterKendala || activeReporter) : '',
                tanggalKendala: isKendalaAdd ? (formData.tanggalKendala || todayDateStr) : '',
                reporter_kendala: isKendalaAdd ? (formData.reporterKendala || activeReporter) : '',
                tanggal_kendala: isKendalaAdd ? (formData.tanggalKendala || todayDateStr) : ''
              }]);
            }
          } catch (e) { console.error(e); }
          setIsSaving(false); setIsSuccess(true);
          setTimeout(() => onClose(false), 1500);
        };

        const doAdd = async () => {
          try {
            // 1. Simpan langsung ke Supabase
            let { error: sbErr } = await supabase.from('data_pelanggan').insert([supabaseAddPayload]);
            if (sbErr && (sbErr.code === '42703' || String(sbErr.message || '').includes('catatan_pending') || String(sbErr.message || '').includes('reporter_pending'))) {
              const fallbackAdd = { ...supabaseAddPayload };
              delete fallbackAdd.catatan_pending;
              delete fallbackAdd.reporter_pending;
              delete fallbackAdd.tanggal_pending;
              if (isPendingAdd && formData.catatanPending) {
                fallbackAdd.issue_kendala = formData.catatanPending;
              }
              const res = await supabase.from('data_pelanggan').insert([fallbackAdd]);
              sbErr = res.error;
            }
            if (sbErr) throw sbErr;

            finalizeSuccessAdd();

            // Audit Trail Log ke activity_logs
            try {
              logActivity({
                module: 'Data Pelanggan',
                action: 'TAMBAH_PELANGGAN',
                description: `Menambahkan pelanggan baru: ${formattedId} (${formData.namaPelanggan || 'Tanpa Nama'}) di stasiun ${formData.stasiun || '-'}`,
                metadata: {
                  idPelanggan: formattedId,
                  namaPelanggan: formData.namaPelanggan || '',
                  stasiun: formData.stasiun || '',
                  alamat: formData.alamat || '',
                  statusAktivasi: formData.aktivasi || 'Belum',
                  catatan: formData.catatan || null,
                  nomorHp: formData.nomorHp || null,
                  namaSales: formData.namaSales || null
                }
              });
            } catch (logErr) {
              console.warn('Gagal mencatat log tambah pelanggan:', logErr);
            }
          } catch (err) {
            console.error("Add customer error:", err);
            setIsSaving(false);
            setMessage({ type: 'error', text: err.message || 'Gagal menyimpan data pelanggan ke sistem.' });
          }
        };

        doAdd();
        return;
      } // <--- KURUNG KURAWAL INI JUGA SEBELUMNYA HILANG

      // --- LOGIKA EDIT DATA BIASA ---
      setIsSaving(true); setMessage(null);

      const cleanWaitingNote = stripWaitingConfirmTag(formData.catatanWaiting || '');
      const cleanGeneralNote = stripWaitingConfirmTag(formData.catatan || '');
      const effectiveConfirmed = overrideConfirmed !== null ? overrideConfirmed : isWaitingConfirmed;
      const waitingConfirmTag = effectiveConfirmed ? buildWaitingConfirmTag(waitingConfirmDate, waitingConfirmTime) : '';
      const combinedWaitingNote = cleanWaitingNote && waitingConfirmTag
        ? `${cleanWaitingNote} • ${waitingConfirmTag}`
        : (cleanWaitingNote || waitingConfirmTag);

      // Hanya status pra-aktivasi (Waiting/Pending/Kendala) yang menyamakan IKR dengan Aktivasi.
      // Untuk pelanggan pernah aktif (Aktif/Suspend/Ready To Dismantle/Dismantled), status_ikr WAJIB tetap 'Sudah'.
      const nextFormAktUp = String(formData.aktivasi || '').trim().toUpperCase();
      const isPostActivationEdit =
        nextFormAktUp === 'AKTIF' ||
        nextFormAktUp === 'SUDAH' ||
        nextFormAktUp === 'SUSPEND' ||
        nextFormAktUp === 'DISMANTLED' ||
        nextFormAktUp === 'DISMANTLE' ||
        nextFormAktUp === 'DISMANTLING' ||
        nextFormAktUp.includes('READY');

      const updatePayload = {
        ...formData,
        catatan: cleanGeneralNote,
        catatanWaiting: combinedWaitingNote,
        ikr: isPostActivationEdit ? 'Sudah' : formData.aktivasi
      };

      let finalAktivasi = updatePayload.aktivasi;
      let finalIkr = updatePayload.ikr;
      if (finalAktivasi === 'Waiting') { finalAktivasi = 'Belum'; finalIkr = 'Belum'; }
      else if (finalAktivasi === 'Aktif') { finalAktivasi = 'Sudah'; finalIkr = 'Sudah'; }
      else if (isPostActivationEdit) { finalIkr = 'Sudah'; }

      const isWaitingUpdate = String(finalAktivasi || '').trim().toUpperCase() === 'WAITING' || String(finalAktivasi || '').trim().toUpperCase() === 'BELUM';
      const isPendingUpdate = String(finalAktivasi || '').trim().toUpperCase() === 'PENDING';
      const isKendalaUpdate = String(finalAktivasi || '').trim().toUpperCase() === 'KENDALA';
      const isSuspendUpdate = String(finalAktivasi || '').trim().toUpperCase() === 'SUSPEND';

      const oldStatusUpper = String(getGlobalStatusStr(data || {})).toUpperCase();
      const isPendingChanged = isPendingUpdate && (
        oldStatusUpper !== 'PENDING' ||
        String(updatePayload.catatanPending || '').trim() !== String(data?.catatanPending || data?.catatan_pending || '').trim() ||
        (!data?.reporterPending && !data?.reporter_pending)
      );
      const isKendalaChanged = isKendalaUpdate && (
        oldStatusUpper !== 'KENDALA' ||
        String(updatePayload.issueKendala || '').trim() !== String(data?.issueKendala || data?.issue_kendala || '').trim() ||
        (!data?.reporterKendala && !data?.reporter_kendala)
      );
      const isSuspendChanged = isSuspendUpdate && (
        oldStatusUpper !== 'SUSPEND' ||
        String(updatePayload.catatanSuspend || '').trim() !== String(data?.catatanSuspend || data?.catatan_suspend || '').trim() ||
        (!data?.reporterSuspend && !data?.reporter_suspend)
      );

      const finalReporterPending = isPendingUpdate
        ? (updatePayload.reporterPending || (isPendingChanged ? activeReporter : (data?.reporterPending || data?.reporter_pending || activeReporter)))
        : null;
      const finalTanggalPending = isPendingUpdate
        ? (updatePayload.tanggalPending || (isPendingChanged ? todayDateStr : (data?.tanggalPending || data?.tanggal_pending || todayDateStr)))
        : null;

      const finalReporterKendala = isKendalaUpdate
        ? (updatePayload.reporterKendala || (isKendalaChanged ? activeReporter : (data?.reporterKendala || data?.reporter_kendala || activeReporter)))
        : null;
      const finalTanggalKendala = isKendalaUpdate
        ? (updatePayload.tanggalKendala || (isKendalaChanged ? todayDateStr : (data?.tanggalKendala || data?.tanggal_kendala || todayDateStr)))
        : null;

      const finalReporterSuspend = isSuspendUpdate
        ? (updatePayload.reporterSuspend || (isSuspendChanged ? activeReporter : (data?.reporterSuspend || data?.reporter_suspend || activeReporter)))
        : null;
      const finalTanggalSuspend = isSuspendUpdate
        ? (updatePayload.tanggalSuspend || (isSuspendChanged ? todayDateStr : (data?.tanggalSuspend || data?.tanggal_suspend || todayDateStr)))
        : null;

      const finalCatatanPendingWithConfirm = isPendingUpdate
        ? (cleanGeneralNote && waitingConfirmTag ? `${cleanGeneralNote} • ${waitingConfirmTag}` : (cleanGeneralNote || waitingConfirmTag))
        : cleanGeneralNote;

      const nextActiveWoNote = activeDispatch
        ? (waitingConfirmTag
            ? (stripWaitingConfirmTag(activeDispatch.catatan || '') ? `${stripWaitingConfirmTag(activeDispatch.catatan || '')} • ${waitingConfirmTag}` : waitingConfirmTag)
            : stripWaitingConfirmTag(activeDispatch.catatan || ''))
        : '';

      const finalizeSuccessEdit = () => {
        try {
          const localPayload = {
            ...updatePayload,
            aktivasi: finalAktivasi,
            status_aktivasi: finalAktivasi,
            ikr: finalIkr,
            status_ikr: finalIkr,
            ...(activeDispatch ? { activeWo: { ...activeDispatch, catatan: nextActiveWoNote } } : {}),
            catatanWaiting: isWaitingUpdate ? (updatePayload.catatanWaiting || updatePayload.catatan || '') : (isPendingUpdate ? finalCatatanPendingWithConfirm : (updatePayload.catatanWaiting || '')),
            catatan: isWaitingUpdate ? (updatePayload.catatanWaiting || updatePayload.catatan || '') : finalCatatanPendingWithConfirm,
            catatanPending: isPendingUpdate ? (updatePayload.catatanPending || '') : '',
            catatanSuspend: isSuspendUpdate ? (updatePayload.catatanSuspend || '') : '',
            reporterSuspend: isSuspendUpdate ? (finalReporterSuspend || '') : '',
            reporter_suspend: isSuspendUpdate ? (finalReporterSuspend || '') : '',
            tanggalSuspend: isSuspendUpdate ? (finalTanggalSuspend || '') : '',
            tanggal_suspend: isSuspendUpdate ? (finalTanggalSuspend || '') : '',
            reporterPending: isPendingUpdate ? (finalReporterPending || '') : '',
            tanggalPending: isPendingUpdate ? (finalTanggalPending || '') : '',
            reporter_pending: isPendingUpdate ? (finalReporterPending || '') : '',
            tanggal_pending: isPendingUpdate ? (finalTanggalPending || '') : '',
            issueKendala: isKendalaUpdate ? (updatePayload.issueKendala || '') : (isWaitingUpdate ? '' : (updatePayload.issueKendala || '')),
            reporterKendala: isKendalaUpdate ? (finalReporterKendala || '') : '',
            tanggalKendala: isKendalaUpdate ? (finalTanggalKendala || '') : '',
            reporter_kendala: isKendalaUpdate ? (finalReporterKendala || '') : '',
            tanggal_kendala: isKendalaUpdate ? (finalTanggalKendala || '') : ''
          };
          if (onLocalPelangganUpdate) onLocalPelangganUpdate([{ ...data, ...localPayload }]);
        } catch (e) { console.error(e); }
        setIsSaving(false); setIsSuccess(true);
        setTimeout(() => onClose(false), 1500);
      };

      const doUpdate = async () => {
        try {
          const formatTgl = (tgl) => {
            if (!tgl) return null;
            if (tgl.includes('T')) {
              let f = tgl.replace('T', ' ');
              if (f.length === 16) f += ':00';
              return f;
            }
            return tgl;
          };

          const updateData = {
            nomor_hp: updatePayload.nomorHp,
            alamat: updatePayload.alamat,
            latitude: updatePayload.latitude ? String(updatePayload.latitude).replace(/^'+/, '').trim().replace(',', '.') : null,
            longitude: updatePayload.longitude ? String(updatePayload.longitude).replace(/^'+/, '').trim().replace(',', '.') : null,
            odp: updatePayload.odpAktual,
            port_odp: updatePayload.portOdp,
            sn_ont: updatePayload.snOnt,
            kabel_precon: updatePayload.kabelPrecon,
            status_aktivasi: finalAktivasi,
            status_ikr: finalIkr,
            tgl_aktivasi: formatTgl(updatePayload.tglAktivasi),
            tgl_ikr: formatTgl(updatePayload.tglIkr),
            petugas_aktivasi: updatePayload.petugasAktivasi,
            petugas_ikr: updatePayload.petugasIkr,
            catatan: isWaitingUpdate ? (updatePayload.catatanWaiting || updatePayload.catatan || null) : (finalCatatanPendingWithConfirm || null),
            catatan_pending: isPendingUpdate ? (updatePayload.catatanPending || null) : null,
            reporter_pending: finalReporterPending,
            tanggal_pending: isPendingUpdate ? cleanDbDate(finalTanggalPending || todayDateStr) : null,
            issue_kendala: isKendalaUpdate ? (updatePayload.issueKendala || null) : (isWaitingUpdate ? null : (updatePayload.issueKendala || null)),
            tanggal_kendala: isKendalaUpdate ? cleanDbDate(finalTanggalKendala || todayDateStr) : null,
            reporter_kendala: finalReporterKendala,
            tanggal_dismantle: isDismantleStatus ? cleanDbDate(updatePayload.tanggalDismantle || todayDateStr) : null,
            reason_dismantle: isDismantleStatus ? (updatePayload.reasonDismantle || null) : null,
            catatan_suspend: isSuspendUpdate ? (updatePayload.catatanSuspend || null) : null,
            reporter_suspend: isSuspendUpdate ? finalReporterSuspend : null,
            tanggal_suspend: isSuspendUpdate ? cleanDbDate(finalTanggalSuspend || todayDateStr) : null,
            updated_at: new Date().toISOString()
          };
          if (updatePayload.namaSales !== undefined) updateData.nama_sales = updatePayload.namaSales;
          if (updatePayload.stasiun !== undefined) updateData.stasiun = updatePayload.stasiun;
          if (updatePayload.namaPelanggan !== undefined) updateData.nama_pelanggan = updatePayload.namaPelanggan;
          if (updatePayload.tahapPembangunan !== undefined) updateData.tahap_pembangunan = updatePayload.tahapPembangunan;
          if (updatePayload.ikrPartner !== undefined) updateData.ikr_partner = updatePayload.ikrPartner;

          // Pengaman Anti-Stale Tab: cek data terbaru di Supabase sebelum menimpa
          // agar edit catatan/konfirmasi dari tab lama tidak membalikkan laporan lapangan yang baru masuk
          if (isWaitingUpdate && oldStatusUpper === 'WAITING') {
            const { data: freshRow } = await supabase
              .from('data_pelanggan')
              .select('status_ikr,status_aktivasi,odp,sn_ont,petugas_ikr,petugas_aktivasi')
              .eq('id_pelanggan', updatePayload.idPelanggan)
              .maybeSingle();

            if (freshRow) {
              const freshAktUpper = String(freshRow.status_aktivasi || '').trim().toUpperCase();
              const freshIkrUpper = String(freshRow.status_ikr || '').trim().toUpperCase();
              const alreadyReportedInDb =
                ['SUDAH', 'AKTIF', 'SUSPEND', 'DISMANTLED', 'DISMANTLE', 'READY TO DISMANTLE', 'DISMANTLING'].includes(freshAktUpper) ||
                freshIkrUpper === 'SUDAH' ||
                (!updatePayload.odpAktual && Boolean(String(freshRow.odp || '').trim())) ||
                (!updatePayload.snOnt && Boolean(String(freshRow.sn_ont || '').trim()));

              if (alreadyReportedInDb) {
                const techInfo = freshRow.petugas_aktivasi || freshRow.petugas_ikr;
                throw new Error(`Data pelanggan ini baru saja dilaporkan/diperbarui di lapangan${techInfo ? ` (${techInfo})` : ''}. Refresh halaman dulu agar laporan teknisi tidak tertimpa.`);
              }
            }
          }

          let { error } = await supabase.from('data_pelanggan').update(updateData).eq('id_pelanggan', updatePayload.idPelanggan);
          if (error && (error.code === '42703' || String(error.message || '').includes('catatan_pending') || String(error.message || '').includes('catatan_suspend') || String(error.message || '').includes('reporter_suspend') || String(error.message || '').includes('tanggal_suspend') || String(error.message || '').includes('reporter_pending'))) {
            const fallbackData = { ...updateData };
            delete fallbackData.catatan_pending;
            delete fallbackData.reporter_pending;
            delete fallbackData.tanggal_pending;
            delete fallbackData.catatan_suspend;
            delete fallbackData.reporter_suspend;
            delete fallbackData.tanggal_suspend;
            if (isPendingUpdate && updatePayload.catatanPending) {
              fallbackData.issue_kendala = updatePayload.catatanPending;
            }
            if (isSuspendUpdate && updatePayload.catatanSuspend) {
              fallbackData.issue_kendala = updatePayload.catatanSuspend;
            }
            const res = await supabase.from('data_pelanggan').update(fallbackData).eq('id_pelanggan', updatePayload.idPelanggan);
            error = res.error;
          }

          if (error) throw error;

          // Sinkronkan tag [Terkonfirmasi: ...] ke log_wo_dispatch aktif jika sedang dalam status Waiting atau Pending
          if ((isWaitingUpdate || isPendingUpdate) && activeDispatch?.id) {
            try {
              await supabase
                .from('log_wo_dispatch')
                .update({ catatan: nextActiveWoNote })
                .eq('id', activeDispatch.id);
              if (onLocalWoDispatchAdd) {
                const fullExistingWo = (woDispatchData || []).find(w => w.id === activeDispatch.id) || {};
                onLocalWoDispatchAdd({
                  ...fullExistingWo,
                  id: activeDispatch.id,
                  id_pelanggan: fullExistingWo.id_pelanggan || updatePayload.idPelanggan,
                  tipe_wo: fullExistingWo.tipe_wo || activeDispatch.tipe || 'AKTIVASI',
                  petugas: fullExistingWo.petugas || activeDispatch.petugas,
                  petugas_username: fullExistingWo.petugas_username || activeDispatch.username,
                  tanggal_wo: fullExistingWo.tanggal_wo || activeDispatch.tanggal,
                  status_wo: fullExistingWo.status_wo || activeDispatch.status || 'DISPATCHED',
                  catatan: nextActiveWoNote
                });
              }
            } catch (syncWoErr) {
              console.warn('Sinkronisasi catatan konfirmasi ke log_wo_dispatch gagal:', syncWoErr);
            }
          }

          finalizeSuccessEdit();

          // Audit Trail Log ke activity_logs
          try {
            const oldStatus = String(getGlobalStatusStr(data || {})).toUpperCase();
            const newStatus = String(getGlobalStatusStr({
              ...data,
              ...updatePayload,
              aktivasi: finalAktivasi,
              ikr: finalIkr,
              statusAktivasi: finalAktivasi,
              statusIkr: finalIkr,
              issueKendala: isKendalaUpdate ? (updatePayload.issueKendala || '') : (isWaitingUpdate ? '' : (updatePayload.issueKendala || ''))
            })).toUpperCase();
            const isStatusChanged = oldStatus !== newStatus;

            const alasanKet = isWaitingUpdate
              ? (updatePayload.catatanWaiting || updatePayload.catatan || null)
              : isPendingUpdate
                ? (updatePayload.catatanPending || updatePayload.issueKendala || null)
                : isKendalaUpdate
                  ? (updatePayload.issueKendala || null)
                  : isDismantleStatus
                    ? (updatePayload.reasonDismantle || null)
                    : (updatePayload.catatan || null);

            const statusDesc = isStatusChanged
              ? `Mengubah status pelanggan ${updatePayload.idPelanggan} (${updatePayload.namaPelanggan || data?.namaPelanggan || ''}) dari ${oldStatus} menjadi ${newStatus}${alasanKet ? ` (Catatan: "${alasanKet}")` : ''}`
              : `Memperbarui data pelanggan ${updatePayload.idPelanggan} (${updatePayload.namaPelanggan || data?.namaPelanggan || ''})${alasanKet ? ` (Catatan: "${alasanKet}")` : ''}`;

            logActivity({
              module: 'Data Pelanggan',
              action: isStatusChanged ? 'UPDATE_STATUS' : 'UPDATE_PELANGGAN',
              description: statusDesc,
              metadata: {
                idPelanggan: updatePayload.idPelanggan,
                namaPelanggan: updatePayload.namaPelanggan || data?.namaPelanggan || '',
                stasiun: updatePayload.stasiun || data?.stasiun || '',
                statusSebelumnya: oldStatus,
                statusBaru: newStatus,
                statusBerubah: isStatusChanged,
                alasanPerubahan: alasanKet,
                catatanWaiting: updatePayload.catatanWaiting || null,
                catatanPending: updatePayload.catatanPending || null,
                reporterPending: updatePayload.reporterPending || null,
                tanggalPending: updatePayload.tanggalPending || null,
                issueKendala: updatePayload.issueKendala || null,
                reporterKendala: updatePayload.reporterKendala || null,
                tanggalKendala: updatePayload.tanggalKendala || null,
                alasanDismantle: updatePayload.reasonDismantle || null,
                tanggalDismantle: updatePayload.tanggalDismantle || null,
                petugasIkr: updatePayload.petugasIkr || null,
                petugasAktivasi: updatePayload.petugasAktivasi || null,
                odpAktual: updatePayload.odpAktual || null,
                portOdp: updatePayload.portOdp || null
              }
            });
          } catch (logErr) {
            console.warn('Gagal mencatat log edit pelanggan:', logErr);
          }
        } catch (err) {
          setIsSaving(false);
          setMessage({ type: 'error', text: 'Database Error: ' + err.message });
        }
      };

      doUpdate();

    } catch (fatalError) {
      console.error("Fatal error during save:", fatalError);
      setIsSaving(false);
      setMessage({ type: 'error', text: fatalError?.message || 'Terjadi kesalahan sistem internal.' });
    }
  };

  const modalContent = (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-2.5 sm:p-6">
      <div className="absolute inset-0 bg-slate-900/60 animate-fade" onClick={() => !isSaving && onClose(false)}></div>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl relative z-10 animate-modal flex flex-col max-h-[85vh] sm:max-h-[90vh] overflow-hidden">

        {isSaving && (
          <div className="absolute inset-0 bg-white/95 z-[999] flex flex-col items-center justify-center animate-fade">
            <div className="w-14 h-14 border-4 border-blue-100 border-t-blue-600 rounded-full animate-spin mb-4 shadow-md"></div>
            <h3 className="text-base font-bold text-slate-800">
              {type === 'add'
                ? 'Menyimpan Pelanggan Baru...'
                : type === 'log'
                  ? (woTaskType === 'aktivasi'
                    ? 'Menyimpan & Mengirim WO Aktivasi...'
                    : woTaskType === 'dismantle'
                      ? 'Menyimpan & Mengirim WO Dismantle...'
                      : 'Membuat Tiket Visit...')
                  : 'Menyimpan Perubahan...'}
            </h3>
          </div>
        )}

        {/* LAYAR NOTIFIKASI SUKSES (TAMBAHKAN KODE INI) */}
        {isSuccess && (
          <div className="absolute inset-0 bg-white/95 z-[1000] flex flex-col items-center justify-center animate-fade">
            <div className="w-20 h-20 bg-emerald-100 text-emerald-500 rounded-full flex items-center justify-center mb-5 shadow-lg border-4 border-white transform transition-transform animate-bounce">
              <Icon name="check" size={40} strokeWidth={3} />
            </div>
            <h2 className="text-2xl font-black text-slate-800 tracking-tight">Berhasil!</h2>
            <p className="text-sm font-medium text-slate-500 mt-2">
              {type === 'log'
                ? (woTaskType === 'aktivasi'
                  ? 'Penugasan WO Aktivasi / IKR berhasil disimpan.'
                  : woTaskType === 'dismantle'
                    ? 'Penugasan WO Dismantle berhasil disimpan.'
                    : 'Tiket visit berhasil dibuat & diteruskan.')
                : 'Data Telah Tersimpan.'}
            </p>
          </div>
        )}

        <div className="flex items-center justify-between p-3.5 sm:p-5 border-b border-slate-100 bg-slate-50/50 shrink-0">
          <h2 className="text-sm sm:text-lg font-bold text-slate-800 flex items-center">
            <Icon
              name={icon}
              size={18}
              className={`mr-2 ${type === 'confirm'
                ? 'text-emerald-600'
                : type === 'log'
                ? (woTaskType === 'aktivasi'
                  ? 'text-emerald-600'
                  : woTaskType === 'dismantle'
                    ? 'text-orange-600'
                    : 'text-rose-600')
                : 'text-blue-600'
                }`}
            />
            {title}
          </h2>
          <button onClick={() => !isSaving && onClose(false)} disabled={isSaving} className="p-1.5 sm:p-2 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-colors disabled:opacity-50"><Icon name="x" size={18} /></button>
        </div>

        <div className="p-3.5 sm:p-6 overflow-y-auto flex-1 custom-scrollbar relative">

          {/* ======================================================== */}
          {/* TAMPILAN SHORTCUT KONFIRMASI JADWAL PEMASANGAN           */}
          {/* ======================================================== */}
          {type === 'confirm' && (
            <div className="space-y-4">
              {message && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-start gap-3">
                  <Icon name="alert-circle" size={18} className="text-rose-500 shrink-0 mt-0.5" />
                  <p className="text-xs font-medium leading-relaxed text-rose-700">{message.text}</p>
                </div>
              )}

              {/* Info Ringkas Pelanggan */}
              <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-xs text-slate-600">{internalData.idPelanggan || '-'}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-amber-100 text-amber-700 border border-amber-200">
                      {getGlobalStatusStr(internalData || {})}
                    </span>
                  </div>
                  <p className="font-bold text-sm text-slate-900 truncate">{internalData.namaPelanggan || '-'}</p>
                  <p className="text-[11px] text-slate-500 line-clamp-2">{internalData.alamat || '-'}</p>
                </div>
                <div className="text-right shrink-0 text-[11px]">
                  <span className="text-slate-400 block">Stasiun</span>
                  <span className="font-bold text-slate-700">{toProperCase(internalData.stasiun) || '-'}</span>
                </div>
              </div>

              {/* Box Konfirmasi Jadwal */}
              <div className={`rounded-xl border p-3.5 transition-colors ${isWaitingConfirmed ? 'bg-emerald-50/70 border-emerald-200' : 'bg-slate-50/70 border-slate-200'}`}>
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isWaitingConfirmed}
                    onChange={(e) => syncWaitingConfirmToNote(e.target.checked, waitingConfirmDate, waitingConfirmTime)}
                    disabled={isSaving}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                  />
                  <div>
                    <span className={`text-xs font-bold block ${isWaitingConfirmed ? 'text-emerald-900' : 'text-slate-700'}`}>
                      Sudah dikonfirmasi pemasangan ke pelanggan
                    </span>
                    <span className="text-[11px] text-slate-500 block">
                      {isWaitingConfirmed
                        ? 'Pelanggan akan masuk ke daftar Data Work Order (Terkonfirmasi)'
                        : 'Hapus centang untuk membatalkan konfirmasi jadwal'}
                    </span>
                  </div>
                </label>

                {isWaitingConfirmed && (
                  <div className="mt-3 pt-3 border-t border-emerald-200/70 grid grid-cols-1 sm:grid-cols-2 gap-3 animate-fade">
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-bold text-slate-600 block">Tanggal Janjian</span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => syncWaitingConfirmToNote(true, todayDateStr, waitingConfirmTime)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${waitingConfirmDate === todayDateStr ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
                        >
                          Hari Ini
                        </button>
                        <button
                          type="button"
                          onClick={() => syncWaitingConfirmToNote(true, getLocalYMD(1), waitingConfirmTime)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${waitingConfirmDate === getLocalYMD(1) ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
                        >
                          Besok
                        </button>
                        <input
                          type="date"
                          value={waitingConfirmDate}
                          onChange={(e) => syncWaitingConfirmToNote(true, e.target.value, waitingConfirmTime)}
                          disabled={isSaving}
                          className="flex-1 min-w-[130px] px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 focus:outline-none focus:border-emerald-500"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-[11px] font-bold text-slate-600 block">Jam Janjian dengan Pelanggan</span>
                      <div className="flex items-center gap-1 flex-wrap">
                        {['09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00'].map(tOpt => (
                          <button
                            key={tOpt}
                            type="button"
                            onClick={() => syncWaitingConfirmToNote(true, waitingConfirmDate, waitingConfirmTime === tOpt ? '' : tOpt)}
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold border transition-colors cursor-pointer ${waitingConfirmTime === tOpt ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
                          >
                            {tOpt}
                          </button>
                        ))}
                        <input
                          type="time"
                          value={waitingConfirmTime}
                          onChange={(e) => syncWaitingConfirmToNote(true, waitingConfirmDate, e.target.value)}
                          disabled={isSaving}
                          className="px-2 py-0.5 bg-white border border-slate-200 rounded-lg text-[11px] font-semibold text-slate-700 focus:outline-none focus:border-emerald-500"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* TAMPILAN DETAIL PROFIL */}
          {/* ======================================================== */}
          {type === 'detail' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 mb-6">
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-14 h-14 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center text-xl font-bold shrink-0">
                    {(internalData.namaPelanggan || 'A').charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-xl text-slate-800 leading-tight truncate">{internalData.namaPelanggan || 'Tanpa Nama'}</h3>
                    <p className="text-sm text-slate-500 font-mono">{internalData.idPelanggan || 'ID Tidak Diketahui'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleToggleBastView}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors shrink-0 cursor-pointer ${
                    showBastView
                      ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300'
                      : 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200'
                  }`}
                >
                  <Icon name={showBastView ? 'arrow-left' : 'file-check'} size={14} />
                  <span>{showBastView ? 'Kembali ke Profil' : 'Lihat BAST'}</span>
                </button>
              </div>

              {showBastView ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                    <div>
                      <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">Informasi BAST Starlite</h4>
                      <p className="text-[11px] text-slate-500">Validasi ODP, SN ONT & foto dokumentasi langsung dari Portal Mitra</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => loadBastDetail(true)}
                      disabled={bastLoading}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                    >
                      <Icon name="refresh-cw" size={12} className={bastLoading ? 'animate-spin text-blue-600' : ''} />
                      <span>Muat Ulang</span>
                    </button>
                  </div>

                  {bastLoading ? (
                    <div className="py-12 flex flex-col items-center justify-center text-slate-400 gap-2.5 bg-slate-50 rounded-xl border border-slate-100">
                      <Icon name="loader" size={24} className="animate-spin text-blue-600" />
                      <span className="text-xs font-semibold text-slate-500">Mengambil data & foto BAST dari Starlite...</span>
                    </div>
                  ) : bastError ? (
                    <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <Icon name="alert-circle" size={16} className="shrink-0" />
                        <span className="font-semibold">{bastError}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => loadBastDetail(true)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 font-bold hover:bg-rose-100 shrink-0 cursor-pointer"
                      >
                        Coba Lagi
                      </button>
                    </div>
                  ) : bastDetail ? (
                    <>
                      {/* Ringkasan Validasi ODP / Port / SN ONT */}
                      {(() => {
                        const localOdp = cleanOdpStr(internalData.odpAktual || '');
                        const bastOdp = cleanOdpStr(bastDetail.odp || '');
                        const odpMatch = Boolean(localOdp && bastOdp && localOdp === bastOdp);
                        const odpMismatch = Boolean(localOdp && bastOdp && localOdp !== bastOdp);

                        const localPort = String(internalData.portOdp || '').replace(/\D/g, '');
                        const bastPort = String(bastDetail.port || '').replace(/\D/g, '');
                        const portMismatch = Boolean(localPort && bastPort && localPort !== bastPort);

                        const localSn = String(internalData.snOnt || '').trim().toUpperCase();
                        const bastSn = String(bastDetail.snOnt || '').trim().toUpperCase();
                        const snMismatch = Boolean(localSn && bastSn && localSn !== bastSn);

                        return (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                            <div>
                              <div className="flex items-center justify-between gap-1 mb-0.5">
                                <span className="text-[10px] font-bold text-slate-400 uppercase">ODP & Port (BAST)</span>
                                {odpMatch && !portMismatch && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">Sesuai</span>
                                )}
                                {(odpMismatch || portMismatch) && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-300">Selisih Report</span>
                                )}
                              </div>
                              <div className="font-mono font-bold text-slate-800 break-all">
                                {bastDetail.odp || '-'}{bastDetail.port ? ` / Port ${bastDetail.port}` : ''}
                              </div>
                              {(odpMismatch || portMismatch) && (
                                <div className="text-[10.5px] text-amber-700 mt-0.5">
                                  OpsTracker: <span className="font-mono font-semibold">{internalData.odpAktual || '-'}{internalData.portOdp ? ` / P${internalData.portOdp}` : ''}</span>
                                </div>
                              )}
                            </div>

                            <div>
                              <div className="flex items-center justify-between gap-1 mb-0.5">
                                <span className="text-[10px] font-bold text-slate-400 uppercase">SN ONT & Precon</span>
                                {snMismatch && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-300">SN Berbeda</span>
                                )}
                              </div>
                              <div className="font-mono font-bold text-slate-800">
                                {bastDetail.snOnt || '-'}
                                {bastDetail.brandOnt ? <span className="ml-1.5 text-[10.5px] font-sans font-semibold uppercase text-slate-500">({bastDetail.brandOnt})</span> : null}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                Precon: <strong className="text-slate-700">{bastDetail.precon || '-'}</strong>
                                {bastDetail.opmSummary ? <span className="ml-2">• OPM: <strong className="text-blue-700">{bastDetail.opmSummary}</strong></span> : null}
                              </div>
                            </div>

                            <div className="sm:col-span-2 pt-2 border-t border-slate-200/70 flex items-center justify-between gap-2 flex-wrap text-[11px] text-slate-600">
                              <span>Nama IKR: <strong className="text-slate-800">{bastDetail.ikrName || '-'}</strong></span>
                              {bastDetail.doneAt && (
                                <span>Selesai IKR: <strong className="text-slate-800">{formatDateDisplay(bastDetail.doneAt)}</strong></span>
                              )}
                            </div>
                          </div>
                        );
                      })()}

                      {/* Galeri Foto BAST */}
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2 block">
                          Dokumentasi Foto BAST ({bastDetail.photos?.length || 0} Foto)
                        </span>
                        {bastDetail.photos && bastDetail.photos.length > 0 ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            {bastDetail.photos.map((photo) => (
                              <div key={photo.key} className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs flex flex-col">
                                <div className="relative aspect-video bg-slate-100 group overflow-hidden">
                                  <img
                                    src={photo.url}
                                    alt={photo.label}
                                    loading="lazy"
                                    onClick={() => setBastZoomPhoto(photo)}
                                    className={`w-full h-full cursor-zoom-in transition-transform duration-300 group-hover:scale-105 ${photo.key === 'sign' ? 'object-contain bg-white p-2' : 'object-cover'}`}
                                    onError={(e) => {
                                      e.target.onerror = null;
                                      e.target.src = 'https://placehold.co/600x400/e2e8f0/64748b?text=Gagal+Memuat+Foto';
                                    }}
                                  />
                                  <div className="absolute top-2 left-2 flex items-center gap-1.5">
                                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-900/75 text-white">
                                      {photo.label}
                                    </span>
                                    {photo.badge && (
                                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-600 text-white font-mono">
                                        {photo.badge}
                                      </span>
                                    )}
                                  </div>
                                  <div className="absolute bottom-2 right-2 flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setBastZoomPhoto(photo)}
                                      className="px-2 py-1 rounded-lg text-[10px] font-bold bg-white/95 text-slate-800 border border-slate-200 hover:bg-white shadow-xs cursor-pointer"
                                    >
                                      Lihat Foto
                                    </button>
                                    <a
                                      href={photo.url}
                                      target="_blank"
                                      rel="noreferrer"
                                      title="Buka di Tab Baru"
                                      className="p-1.5 rounded-lg bg-white/95 text-slate-700 border border-slate-200 hover:bg-white shadow-xs"
                                    >
                                      <Icon name="external-link" size={12} />
                                    </a>
                                  </div>
                                </div>
                                {photo.caption && (
                                  <div className="px-2.5 py-1.5 text-[10px] text-slate-500 bg-slate-50 border-t border-slate-100 truncate" title={photo.caption}>
                                    {photo.caption}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="py-8 rounded-xl border border-dashed border-slate-200 bg-slate-50 text-center text-xs text-slate-400 font-semibold">
                            Belum ada foto BAST yang diunggah di Portal Mitra untuk pelanggan ini.
                          </div>
                        )}
                      </div>
                    </>
                  ) : null}

                  {/* Lightbox Zoom Foto BAST */}
                  {bastZoomPhoto && (
                    <div
                      onClick={() => setBastZoomPhoto(null)}
                      className="fixed inset-0 z-[100] bg-slate-900/80 flex items-center justify-center p-4"
                    >
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="relative max-w-4xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl border border-slate-200"
                      >
                        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm text-slate-800">{bastZoomPhoto.label}</span>
                              {bastZoomPhoto.badge && (
                                <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 font-mono">
                                  {bastZoomPhoto.badge}
                                </span>
                              )}
                            </div>
                            {bastZoomPhoto.caption && (
                              <p className="text-[11px] text-slate-500 truncate mt-0.5">{bastZoomPhoto.caption}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <a
                              href={bastZoomPhoto.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100"
                            >
                              <Icon name="external-link" size={13} />
                              <span>Buka Asli</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => setBastZoomPhoto(null)}
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                            >
                              <Icon name="x" size={18} />
                            </button>
                          </div>
                        </div>
                        <div className="bg-slate-950 flex items-center justify-center max-h-[75vh] overflow-auto p-2">
                          <img
                            src={bastZoomPhoto.url}
                            alt={bastZoomPhoto.label}
                            className="max-h-[72vh] w-auto object-contain rounded"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-3">
                {renderEditableDetailRow({ label: "Stasiun", fieldKey: "stasiun", options: stationOptionsList })}
                {renderEditableDetailRow({ label: "ID Pelanggan", fieldKey: "idPelanggan" })}
                {renderEditableDetailRow({ label: "Nama Sales", fieldKey: "namaSales" })}
                {renderEditableDetailRow({ label: "Nomor HP", fieldKey: "nomorHp" })}
                {renderEditableDetailRow({ label: "Alamat", fieldKey: "alamat", fullWidth: true })}
                {renderEditableDetailRow({ label: "Latitude", fieldKey: "latitude" })}
                {renderEditableDetailRow({ label: "Longitude", fieldKey: "longitude" })}
                {renderEditableDetailRow({ label: "Catatan", fieldKey: "catatan", fullWidth: true })}
                {String(internalData.aktivasi || '').trim().toUpperCase() === 'PENDING' ? (
                  <>
                    {renderEditableDetailRow({ label: "Catatan Update Pending", fieldKey: "catatanPending", fullWidth: true })}
                    {renderEditableDetailRow({ label: "Reporter Pending", fieldKey: "reporterPending", valueOverride: internalData.reporterPending || internalData.reporter_pending || '-' })}
                    {renderEditableDetailRow({ label: "Tanggal Pending", fieldKey: "tanggalPending", type: "date", valueOverride: (internalData.tanggalPending || internalData.tanggal_pending) ? formatDateDisplay(internalData.tanggalPending || internalData.tanggal_pending) : '-' })}
                  </>
                ) : (String(internalData.aktivasi || '').trim().toUpperCase() === 'WAITING' || String(internalData.aktivasi || '').trim().toUpperCase() === 'BELUM') ? (
                  renderEditableDetailRow({ label: "Catatan Waiting", fieldKey: "catatanWaiting", fullWidth: true })
                ) : (String(internalData.aktivasi || '').trim().toUpperCase() === 'KENDALA' || String(internalData.aktivasi || '').includes('KENDALA')) ? (
                  <>
                    {renderEditableDetailRow({ label: "Issue / Kendala", fieldKey: "issueKendala", fullWidth: true })}
                    {renderEditableDetailRow({ label: "Reporter Kendala", fieldKey: "reporterKendala", valueOverride: internalData.reporterKendala || internalData.reporter_kendala || '-' })}
                    {renderEditableDetailRow({ label: "Tanggal Kendala", fieldKey: "tanggalKendala", type: "date", valueOverride: (internalData.tanggalKendala || internalData.tanggal_kendala) ? formatDateDisplay(internalData.tanggalKendala || internalData.tanggal_kendala) : '-' })}
                  </>
                ) : null}

                <div className="md:col-span-2 border-b-2 border-slate-100 mt-2 mb-1"></div>
                {renderEditableDetailRow({ label: "Status IKR", fieldKey: "ikr", options: statusOptions })}
                {renderEditableDetailRow({ label: "Tanggal IKR", fieldKey: "tglIkr", valueOverride: formatDateStr(internalData.tglIkr) })}
                {renderEditableDetailRow({ label: "Status Aktivasi", fieldKey: "aktivasi", options: statusOptions })}
                {renderEditableDetailRow({ label: "Tanggal Aktivasi", fieldKey: "tglAktivasi", valueOverride: formatDateStr(internalData.tglAktivasi) })}
                {['DISMANTLED', 'DISMANTLE'].includes(String(internalData.aktivasi).toUpperCase()) ? (
                  <>
                    {internalData.tanggalDismantle && renderEditableDetailRow({ label: "Tanggal Dismantle", fieldKey: "tanggalDismantle", valueOverride: internalData.tanggalDismantle ? (formatDateDisplay(internalData.tanggalDismantle) || internalData.tanggalDismantle) : '-' })}
                    {internalData.reasonDismantle && renderEditableDetailRow({ label: "Alasan Dismantle", fieldKey: "reasonDismantle", fullWidth: true })}
                  </>
                ) : (
                  <>
                    {internalData.tanggalBerakhir && renderEditableDetailRow({ label: "Tanggal Berakhir", fieldKey: "tanggalBerakhir", valueOverride: internalData.tanggalBerakhir ? (formatDateDisplay(internalData.tanggalBerakhir) || internalData.tanggalBerakhir) : '-' })}
                    {(internalData.telatBayarHari !== null && internalData.telatBayarHari !== undefined) && renderEditableDetailRow({ label: "Telat Bayar", fieldKey: "telatBayarHari", valueOverride: `${internalData.telatBayarHari} Hari` })}
                  </>
                )}
                <div className="md:col-span-2 border-b-2 border-slate-100 mt-2 mb-1"></div>
                {renderEditableDetailRow({ label: "SN ONT", fieldKey: "snOnt", fullWidth: true })}
                {renderEditableDetailRow({ label: "KODE ODP", fieldKey: "odpAktual", valueOverride: internalData.kodeOdp || internalData.odpAktual })}
                {renderEditableDetailRow({ label: "Port ODP", fieldKey: "portOdp" })}
                {renderEditableDetailRow({ label: "Kabel Precon", fieldKey: "kabelPrecon" })}
                {renderEditableDetailRow({
                  label: "Tahap Pembangunan",
                  fieldKey: "tahapPembangunan",
                  valueOverride: effectiveTahapPembangunan,
                  options: customerStationTahapOptions
                })}
                {String(internalData.aktivasi || '').trim().toUpperCase() !== 'PENDING' && !String(internalData.aktivasi || '').includes('KENDALA') && (
                  <>
                    <div className="md:col-span-2 border-b-2 border-slate-100 mt-2 mb-1"></div>
                    {renderEditableDetailRow({ label: "Petugas IKR", fieldKey: "petugasIkr" })}
                    {renderEditableDetailRow({ label: "Petugas Aktivasi", fieldKey: "petugasAktivasi" })}
                    {renderEditableDetailRow({ label: "IKR Partner", fieldKey: "ikrPartner", valueOverride: internalData.ikrPartner || internalData.ikr_partner || '-' })}
                  </>
                )}

                {/* RIWAYAT PENGGANTIAN ONT (JIKA ADA) */}
                {(() => {
                  const ontHistory = Array.isArray(internalData.historyPenggantianOnt)
                    ? internalData.historyPenggantianOnt
                    : (Array.isArray(internalData.history_penggantian_ont)
                      ? internalData.history_penggantian_ont
                      : (typeof internalData.history_penggantian_ont === 'string' && internalData.history_penggantian_ont.trim().startsWith('[')
                        ? (() => { try { return JSON.parse(internalData.history_penggantian_ont); } catch { return []; } })()
                        : []));

                  if (!ontHistory || ontHistory.length === 0) return null;

                  return (
                    <div className="md:col-span-2 mt-3 pt-3 border-t border-slate-200">
                      <div className="flex items-center justify-between mb-2.5">
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-lg bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600">
                            <Icon name="refresh-cw" size={13} />
                          </div>
                          <span className="text-[11px] font-bold text-slate-800 uppercase tracking-wider">
                            Riwayat Penggantian ONT
                          </span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 text-indigo-700 border border-indigo-200">
                          {ontHistory.length}x Penggantian
                        </span>
                      </div>

                      <div className="space-y-2.5">
                        {ontHistory.map((item, hIdx) => {
                          const isDone = item.status === 'Selesai' || item.status === 'done';
                          return (
                            <div key={item.id_wo || hIdx} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-2">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-1.5">
                                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border ${isDone ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : 'bg-rose-100 text-rose-800 border-rose-300'}`}>
                                    {item.status || 'Selesai'}
                                  </span>
                                  {item.tipe_tugas && (
                                    <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-slate-200/80 text-slate-700 border border-slate-300/70">
                                      {item.tipe_tugas}
                                    </span>
                                  )}
                                  <span className="font-semibold text-slate-700 text-[11px]">
                                    {item.tanggal_selesai || item.tanggal_wo || '-'}
                                  </span>
                                </div>
                                {item.teknisi && (
                                  <span className="text-[11px] text-slate-500 font-medium flex items-center gap-1">
                                    <Icon name="user" size={11} className="text-slate-400" />
                                    Teknisi: <strong className="text-slate-700">{item.teknisi}</strong>
                                  </span>
                                )}
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-slate-200/70 text-[11px]">
                                <div className="space-y-0.5">
                                  <div className="text-[10px] uppercase font-bold text-slate-400">SN ONT Baru (Aktif)</div>
                                  <div className="font-mono font-bold text-indigo-700 bg-indigo-50/80 px-2 py-1 rounded border border-indigo-200 inline-block">
                                    {item.sn_ont_baru || internalData.snOnt || '-'} {item.brand_ont ? `(${item.brand_ont})` : ''}
                                  </div>
                                </div>
                                {item.sn_ont_lama && (
                                  <div className="space-y-0.5">
                                    <div className="text-[10px] uppercase font-bold text-slate-400">SN ONT Lama (Sebelum Ganti)</div>
                                    <div className="font-mono font-medium text-slate-500 bg-slate-100 px-2 py-1 rounded border border-slate-200 inline-block line-through">
                                      {item.sn_ont_lama}
                                    </div>
                                  </div>
                                )}
                              </div>

                              {(item.catatan || item.odp) && (
                                <div className="flex items-center justify-between gap-2 text-[10.5px] text-slate-500 pt-1 border-t border-slate-200/60">
                                  {item.catatan && (
                                    <span className="truncate" title={item.catatan}>
                                      Catatan: <em className="text-slate-600 not-italic font-medium">"{item.catatan}"</em>
                                    </span>
                                  )}
                                  {item.odp && (
                                    <span className="shrink-0 font-mono text-[10px] bg-slate-200/70 px-1.5 py-0.5 rounded text-slate-700">
                                      ODP: {item.odp} {item.port_odp ? `P:${item.port_odp}` : ''}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {/* FOTO DOKUMENTASI */}
                <div className="md:col-span-2 mt-4">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2 block">Foto Dokumentasi</span>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {internalData.fotoRumahPelanggan ? (
                      <a href={internalData.fotoRumahPelanggan} target="_blank" rel="noreferrer" className="block group relative rounded-xl overflow-hidden border border-slate-200 bg-slate-50 aspect-video shadow-sm">
                        <img src={getDriveDirectUrl(internalData.fotoRumahPelanggan)} alt="Foto Rumah Pelanggan" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" onError={(e) => { e.target.onerror = null; e.target.src = 'https://placehold.co/600x400/e2e8f0/64748b?text=Gagal+Memuat+Foto'; }} />
                        <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/20 transition-colors flex items-center justify-center">
                          <Icon name="external-link" className="text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow-md" size={28} />
                        </div>
                        <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-slate-900/80 to-transparent p-2">
                          <span className="text-[10px] text-white font-medium drop-shadow">Rumah Pelanggan</span>
                        </div>
                      </a>
                    ) : (
                      <div className="rounded-xl border-2 border-slate-200 border-dashed bg-slate-50 aspect-video flex flex-col items-center justify-center text-slate-400 relative"><Icon name="image-off" size={28} className="mb-2 opacity-40" /><span className="text-xs font-semibold">Foto Rumah Belum Ada</span></div>
                    )}
                    {internalData.fotoOntTerpasang ? (
                      <a href={internalData.fotoOntTerpasang} target="_blank" rel="noreferrer" className="block group relative rounded-xl overflow-hidden border border-slate-200 bg-slate-50 aspect-video shadow-sm">
                        <img src={getDriveDirectUrl(internalData.fotoOntTerpasang)} alt="Foto ONT Terpasang" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" onError={(e) => { e.target.onerror = null; e.target.src = 'https://placehold.co/600x400/e2e8f0/64748b?text=Gagal+Memuat+Foto'; }} />
                        <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/20 transition-colors flex items-center justify-center">
                          <Icon name="external-link" className="text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow-md" size={28} />
                        </div>
                        <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-slate-900/80 to-transparent p-2">
                          <span className="text-[10px] text-white font-medium drop-shadow">ONT Terpasang</span>
                        </div>
                      </a>
                    ) : (
                      <div className="rounded-xl border-2 border-slate-200 border-dashed bg-slate-50 aspect-video flex flex-col items-center justify-center text-slate-400 relative"><Icon name="image-off" size={28} className="mb-2 opacity-40" /><span className="text-xs font-semibold">Foto ONT Belum Ada</span></div>
                    )}
                    {internalData.fotoDismantle && (
                      <a href={internalData.fotoDismantle} target="_blank" rel="noreferrer" className="block group relative rounded-xl overflow-hidden border border-slate-300 bg-slate-100 aspect-video shadow-sm md:col-span-2">
                        <img src={getDriveDirectUrl(internalData.fotoDismantle)} alt="Foto ONT Dismantle" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" onError={(e) => { e.target.onerror = null; e.target.src = 'https://placehold.co/600x400/e2e8f0/64748b?text=Gagal+Memuat+Foto+Dismantle'; }} />
                        <div className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/20 transition-colors flex items-center justify-center">
                          <Icon name="external-link" className="text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow-md" size={28} />
                        </div>
                        <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-slate-900/80 to-transparent p-2">
                          <span className="text-[10px] text-white font-medium drop-shadow">Foto ONT Dismantle</span>
                        </div>
                      </a>
                    )}
                  </div>
                </div>
              </div>
              )}
            </div>
          )}

          {/* ======================================================== */}
          {/* TAMPILAN FORM UNTUK EDIT DATA & TAMBAH PELANGGAN BARU */}
          {/* ======================================================== */}
          {(type === 'edit' || type === 'add') && (
            <div className="space-y-4 pb-8">
              {message && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-start gap-3 mb-4 animate-fade">
                  <Icon name="alert-circle" size={18} className="text-rose-500 shrink-0 mt-0.5" />
                  <p className="text-xs font-medium leading-relaxed text-rose-700">{message.text}</p>
                </div>
              )}

              {type === 'add' && (
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg flex items-start gap-3 mb-4">
                  <Icon name="info" size={18} className="text-blue-500 shrink-0 mt-0.5" />
                  <p className="text-xs text-blue-700 leading-relaxed">
                    Lengkapi form di bawah ini untuk menambahkan data pelanggan baru ke dalam sistem.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

                {/* Dismantle Fields (HANYA MUNCUL JIKA STATUS DISMANTLE / SUSPEND) */}
                {isDismantleStatus && (
                  <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 mb-2 animate-fade">
                    <label className="block relative z-[80]">
                      <span className="text-[11px] font-bold text-rose-500 mb-1.5 flex items-center gap-1 uppercase tracking-wider"><Icon name="calendar" size={14} /> Tanggal Dismantle</span>
                      <input type="date" name="tanggalDismantle" value={formData.tanggalDismantle || todayDateStr} onChange={handleInputChange} disabled={isSaving} className="w-full p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-sm text-rose-700 font-bold focus:ring-2 focus:ring-rose-500 outline-none" />
                    </label>
                    <label className="block relative z-[80]">
                      <span className="text-[11px] font-bold text-rose-500 mb-1.5 flex items-center gap-1 uppercase tracking-wider"><Icon name="alert-circle" size={14} /> Alasan Dismantle</span>
                      <input type="text" name="reasonDismantle" placeholder="Cth: Pindah rumah, nunggak, dll" value={formData.reasonDismantle || ''} onChange={handleInputChange} disabled={isSaving} className="w-full p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-sm text-rose-700 font-bold placeholder-rose-300 focus:ring-2 focus:ring-rose-500 outline-none" />
                    </label>
                  </div>
                )}

                {/* 1. CUSTOM DROPDOWN STASIUN (Paling Atas Sesuai Request) */}
                <div className="md:col-span-2 relative z-[90]">
                  <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">
                    Stasiun {type === 'add' && <span className="text-rose-500">*</span>}
                  </label>
                  {isStationOpen && <div className="fixed inset-0 z-[85]" onClick={() => setIsStationOpen(false)}></div>}
                  <div
                    onClick={() => !isSaving && setIsStationOpen(!isStationOpen)}
                    className={`w-full p-2.5 bg-slate-50 border ${isStationOpen ? 'border-blue-500 ring-1 ring-blue-500' : 'border-slate-200'} rounded-lg text-sm font-medium flex justify-between items-center transition-colors ${isSaving ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-slate-100'}`}
                  >
                    <span className={formData.stasiun ? 'text-slate-800' : 'text-slate-400'}>
                      {formData.stasiun || '-- Pilih Stasiun --'}
                    </span>
                    <Icon name={isStationOpen ? "chevron-up" : "chevron-down"} size={16} className="text-slate-400 shrink-0" />
                  </div>

                  {isStationOpen && !isSaving && (
                    <div className="absolute left-0 right-0 top-[100%] mt-1 bg-white border border-slate-200 shadow-xl rounded-lg py-1 z-[95] animate-dropdown overflow-y-auto max-h-48 custom-scrollbar">
                      {stationOptionsList.map((st, i) => (
                        <div
                          key={i}
                          onClick={() => { setFormData(prev => ({ ...prev, stasiun: st })); setIsStationOpen(false); }}
                          className={`px-3 py-2 text-sm cursor-pointer transition-colors flex items-center ${formData.stasiun === st ? 'bg-blue-50 text-blue-700 font-bold' : 'text-slate-600 hover:bg-slate-50'}`}
                        >
                          {st}{formData.stasiun === st && <Icon name="check" size={14} className="ml-auto text-blue-600" />}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 2. ID Pelanggan (Hanya di mode Tambah Baru) */}
                {type === 'add' && (
                  <div className="md:col-span-2">
                    <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">
                      ID Pelanggan <span className="text-rose-500">*</span>
                    </label>
                    <input type="text" name="idPelanggan" value={formData.idPelanggan} onChange={handleInputChange} disabled={isSaving} placeholder="Misal: AW1234" className="w-full p-2.5 bg-white border border-slate-300 rounded-lg text-sm font-bold focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 uppercase" />
                  </div>
                )}

                {/* 3. Nama Pelanggan */}
                <div>
                  <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">Nama Pelanggan {type === 'add' && <span className="text-rose-500">*</span>}</label>
                  <input type="text" name="namaPelanggan" value={formData.namaPelanggan} onChange={handleInputChange} disabled={isSaving} className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors disabled:opacity-50" />
                </div>

                {/* 4. No Handphone */}
                <div>
                  <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">No Handphone</label>
                  <input type="text" name="nomorHp" value={formData.nomorHp} onChange={handleInputChange} disabled={isSaving} className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors disabled:opacity-50" />
                </div>

                {/* 4B. Nama Sales */}
                {type === 'add' && (
                  <div className="md:col-span-2">
                    <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">Nama Sales <span className="text-slate-400 font-medium normal-case">(Default: Daftar Mandiri)</span></label>
                    <input type="text" name="namaSales" value={formData.namaSales || ''} onChange={handleInputChange} disabled={isSaving} placeholder="Misal: Izul kradenan (Kosongkan jika Daftar Mandiri)" className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors disabled:opacity-50" />
                  </div>
                )}

                {/* 5. Alamat Lengkap */}
                <div className="md:col-span-2">
                  <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">Alamat Lengkap</label>
                  <textarea rows="2" name="alamat" value={formData.alamat} onChange={handleInputChange} disabled={isSaving} className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors disabled:opacity-50 resize-y"></textarea>
                </div>

                {/* 6. ODP & Port (DISEMBUNYIKAN SAAT TAMBAH BARU ATAU STATUS WAITING / PENDING) */}
                {type !== 'add' && !['WAITING', 'PENDING'].includes(currentNormStatus) && (
                  <>
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[11px] font-bold text-slate-500 block uppercase tracking-wider">ODP Aktual</label>
                        <button
                          type="button"
                          onClick={() => setShowCoveragePopup(true)}
                          className="text-[10px] font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1 transition-colors"
                        >
                          <Icon name="radar" size={12} /> Cek Coverage Terdekat
                        </button>
                      </div>
                      <input type="text" name="odpAktual" value={formData.odpAktual} onChange={handleInputChange} disabled={isSaving} className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors disabled:opacity-50" />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">Port ODP</label>
                      <input type="text" name="portOdp" value={formData.portOdp} onChange={handleInputChange} disabled={isSaving} className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors disabled:opacity-50" />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">Kabel Precon</label>
                      <input type="text" name="kabelPrecon" value={formData.kabelPrecon || ''} onChange={handleInputChange} disabled={isSaving} placeholder="Cth: 50m, 100m..." className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors disabled:opacity-50" />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[11px] font-bold text-slate-500 block uppercase tracking-wider">Tahap Pembangunan</label>
                        <span className="text-[10px] text-purple-600 font-semibold flex items-center gap-1">
                          <Icon name="lock" size={10} /> Terkunci PO Release
                        </span>
                      </div>
                      <select
                        name="tahapPembangunan"
                        value={formData.tahapPembangunan || ''}
                        onChange={handleInputChange}
                        disabled={isSaving}
                        className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        <option value="">-- Pilih Tahap Pembangunan (PO Release) --</option>
                        {customerStationTahapOptions.map(t => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                        {formData.tahapPembangunan && !customerStationTahapOptions.includes(formData.tahapPembangunan) && (
                          <option value={formData.tahapPembangunan}>{formData.tahapPembangunan}</option>
                        )}
                      </select>
                    </div>
                  </>
                )}

                {/* 7. Koordinat Map */}
                <div>
                  <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">Latitude</label>
                  <input type="text" name="latitude" value={formData.latitude} onChange={handleInputChange} disabled={isSaving} className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors disabled:opacity-50" />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">Longitude</label>
                  <input type="text" name="longitude" value={formData.longitude} onChange={handleInputChange} disabled={isSaving} className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors disabled:opacity-50" />
                </div>

                {/* 8. CATATAN UMUM */}
                <div className="md:col-span-2">
                  <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">Catatan</label>
                  <textarea rows="2" name="catatan" value={formData.catatan} onChange={handleInputChange} disabled={isSaving} placeholder="Opsional: Tulis catatan administratif..." className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors disabled:opacity-50 resize-y"></textarea>
                </div>

                {/* 8C. FIELD OPERASIONAL DINAMIS UNTUK STATUS AKTIF/LAINNYA */}
                {type !== 'add' && !['WAITING', 'PENDING', 'KENDALA'].includes(currentNormStatus) && (
                  <>
                    <div>
                      <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">Petugas IKR</label>
                      <input type="text" name="petugasIkr" value={formData.petugasIkr || ''} onChange={handleInputChange} disabled={isSaving} placeholder="Ketik nama petugas IKR..." className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors disabled:opacity-50" />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">Petugas Aktivasi</label>
                      <input type="text" name="petugasAktivasi" value={formData.petugasAktivasi || ''} onChange={handleInputChange} disabled={isSaving} placeholder="Ketik nama petugas aktivasi..." className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors disabled:opacity-50" />
                    </div>
                    <div className="md:col-span-2">
                      <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">IKR Partner</label>
                      <input type="text" name="ikrPartner" value={formData.ikrPartner || ''} onChange={handleInputChange} disabled={isSaving} placeholder="Ketik nama IKR partner..." className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors disabled:opacity-50" />
                    </div>
                  </>
                )}

                {/* 9. CUSTOM DROPDOWN STATUS PELANGGAN + CATATAN STATUS BERDAMPINGAN */}
                {(() => {
                  const hasStatusNote = type !== 'add' && ['WAITING', 'PENDING', 'SUSPEND', 'KENDALA'].includes(currentNormStatus);
                  return (
                    <div className={`md:col-span-2 pt-3 border-t border-slate-100 mt-1 grid grid-cols-1 ${hasStatusNote ? 'md:grid-cols-2' : ''} gap-4 items-start relative z-[80]`}>
                      <div className="relative">
                        <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">
                          Status Pelanggan <span className="text-slate-400 font-medium normal-case ml-1">({type === 'add' ? 'Aktivasi' : 'Update Status'})</span>
                        </label>

                        <div
                          ref={statusTriggerRef}
                          onClick={() => {
                            if (isSaving) return;
                            if (!isStatusOpen) updateStatusDropdownPos();
                            setIsStatusOpen(!isStatusOpen);
                          }}
                          className={`w-full p-2.5 rounded-lg border flex items-center justify-between transition-all cursor-pointer select-none ${currentStatusOption.bg} ${currentStatusOption.border} ${isSaving ? 'opacity-50 cursor-not-allowed' : 'hover:ring-2 hover:ring-offset-1 hover:ring-blue-500/20'}`}
                        >
                          <div className={`flex items-center gap-2 text-sm font-bold min-w-0 truncate ${currentStatusOption.text}`}>
                            <Icon name={currentStatusOption.icon} size={16} className="shrink-0" />
                            <span className="truncate">{currentStatusOption.label}</span>
                          </div>
                          <Icon name={isStatusOpen ? "chevron-up" : "chevron-down"} size={16} className={`opacity-70 shrink-0 ${currentStatusOption.text}`} />
                        </div>

                        {isStatusOpen && !isSaving && ReactDOM.createPortal(
                          <>
                            {/* Backdrop transparan untuk menutup saat klik di luar dropdown */}
                            <div
                              className="fixed inset-0 z-[10005]"
                              onClick={() => setIsStatusOpen(false)}
                            />
                            <div
                              style={{
                                position: 'fixed',
                                top: statusDropdownPos.openUp ? 'auto' : `${statusDropdownPos.top}px`,
                                bottom: statusDropdownPos.openUp ? `${statusDropdownPos.bottom}px` : 'auto',
                                left: `${statusDropdownPos.left}px`,
                                width: statusDropdownPos.width ? `${statusDropdownPos.width}px` : 'auto',
                                maxHeight: `${Math.min(statusDropdownPos.maxHeight || 240, 240)}px`,
                                zIndex: 10006
                              }}
                              className="bg-white border border-slate-200 shadow-2xl rounded-xl p-1.5 overflow-y-auto overscroll-contain animate-fade custom-scrollbar"
                            >
                              <div className="flex flex-col gap-0.5">
                                {statusOptions.map((opt, i) => {
                                  const isSelected = formData.aktivasi === opt.value;
                                  return (
                                    <button
                                      type="button"
                                      key={i}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setFormData(prev => {
                                          const updated = { ...prev, aktivasi: opt.value };
                                          if (opt.value === 'Pending') {
                                            updated.reporterPending = activeReporter || updated.reporterPending;
                                            updated.tanggalPending = todayDateStr;
                                          } else if (opt.value === 'Kendala') {
                                            updated.reporterKendala = activeReporter || updated.reporterKendala;
                                            updated.tanggalKendala = todayDateStr;
                                          }
                                          return updated;
                                        });
                                        setIsStatusOpen(false);
                                      }}
                                      className={`w-full text-left px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors flex items-center justify-between gap-2 group/opt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                                        isSelected
                                          ? `${opt.bg} ${opt.border}`
                                          : 'border-transparent hover:bg-slate-50 hover:border-slate-200/80'
                                      }`}
                                    >
                                      <div className="flex items-center gap-2 min-w-0">
                                        <div className={`p-1 rounded-md border shrink-0 ${isSelected ? `bg-white/80 border-transparent ${opt.text}` : `${opt.bg} ${opt.border} ${opt.text}`}`}>
                                          <Icon name={opt.icon} size={13} />
                                        </div>
                                        <span className={`text-xs sm:text-sm font-semibold truncate ${isSelected ? opt.text : 'text-slate-700 group-hover/opt:text-slate-900'}`}>
                                          {opt.label}
                                        </span>
                                      </div>
                                      {isSelected && <Icon name="check" size={14} className={`shrink-0 ${opt.text}`} />}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </>,
                          document.body
                        )}
                      </div>

                      {/* KOLOM KANAN: TANGGAL (PENDING/KENDALA) ATAU CATATAN (WAITING/SUSPEND) */}
                      {hasStatusNote && currentNormStatus === 'WAITING' && (
                        <div className="animate-fade">
                          <label className="text-[11px] font-bold text-amber-700 mb-1.5 flex items-center gap-1.5 uppercase tracking-wider">
                            <Icon name="clock" size={13} className="text-amber-600" /> Catatan Update Waiting
                          </label>
                          <textarea
                            ref={autoResizeTextarea}
                            rows="1"
                            name="catatanWaiting"
                            value={formData.catatanWaiting || ''}
                            onChange={handleInputChange}
                            onInput={(e) => autoResizeTextarea(e.target)}
                            disabled={isSaving}
                            placeholder="Cth: Aktivasi sore nnti jam 4 sore, dsb..."
                            className="w-full p-2.5 bg-amber-50/70 border border-amber-200 rounded-lg text-sm leading-5 font-medium text-amber-900 placeholder:text-amber-400 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-colors disabled:opacity-50 max-h-40 overflow-y-auto resize-none"
                          ></textarea>
                        </div>
                      )}

                      {hasStatusNote && currentNormStatus === 'PENDING' && (
                        <div className="animate-fade">
                          <label className="text-[11px] font-bold text-blue-600 mb-1.5 flex items-center gap-1.5 uppercase tracking-wider">
                            <Icon name="calendar" size={13} className="text-blue-500" /> Tanggal Pending
                          </label>
                          <input
                            type="date"
                            name="tanggalPending"
                            value={formData.tanggalPending || todayDateStr}
                            onChange={handleInputChange}
                            disabled={isSaving}
                            className="w-full p-2.5 bg-blue-50/70 border border-blue-200 rounded-lg text-sm font-bold text-blue-900 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors disabled:opacity-50 cursor-pointer"
                          />
                        </div>
                      )}

                      {hasStatusNote && currentNormStatus === 'KENDALA' && (
                        <div className="animate-fade">
                          <label className="text-[11px] font-bold text-rose-600 mb-1.5 flex items-center gap-1.5 uppercase tracking-wider">
                            <Icon name="calendar" size={13} className="text-rose-500" /> Tanggal Kendala
                          </label>
                          <input
                            type="date"
                            name="tanggalKendala"
                            value={formData.tanggalKendala || todayDateStr}
                            onChange={handleInputChange}
                            disabled={isSaving}
                            className="w-full p-2.5 bg-rose-50/70 border border-rose-200 rounded-lg text-sm font-bold text-rose-900 focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-500 transition-colors disabled:opacity-50 cursor-pointer"
                          />
                        </div>
                      )}

                      {hasStatusNote && currentNormStatus === 'SUSPEND' && (
                        <div className="animate-fade">
                          <label className="text-[11px] font-bold text-orange-600 mb-1.5 flex items-center gap-1.5 uppercase tracking-wider">
                            <Icon name="pause-circle" size={13} className="text-orange-500" /> Catatan Reminder Suspend (Helpdesk)
                          </label>
                          <textarea
                            ref={autoResizeTextarea}
                            rows="1"
                            name="catatanSuspend"
                            value={formData.catatanSuspend || ''}
                            onChange={handleInputChange}
                            onInput={(e) => autoResizeTextarea(e.target)}
                            disabled={isSaving}
                            placeholder="Cth: Sudah di-remind tgl 16-11 via WA, pelanggan janji bayar tanggal 20..."
                            className="w-full p-2.5 bg-orange-50/70 border border-orange-200 rounded-lg text-sm leading-5 font-medium text-orange-950 placeholder:text-orange-400 focus:outline-none focus:border-orange-500 focus:ring-1 focus:ring-orange-500 transition-colors disabled:opacity-50 max-h-40 overflow-y-auto resize-none"
                          ></textarea>
                        </div>
                      )}

                      {/* BARIS BAWAH PENUH: CATATAN PENDING / ISSUE KENDALA */}
                      {hasStatusNote && currentNormStatus === 'PENDING' && (
                        <div className="md:col-span-2 animate-fade">
                          <label className="text-[11px] font-bold text-blue-600 mb-1.5 flex items-center gap-1.5 uppercase tracking-wider">
                            <Icon name="hourglass" size={13} className="text-blue-500" /> Catatan Update Pending
                          </label>
                          <textarea
                            ref={autoResizeTextarea}
                            rows="2"
                            name="catatanPending"
                            value={formData.catatanPending || ''}
                            onChange={handleInputChange}
                            onInput={(e) => autoResizeTextarea(e.target)}
                            disabled={isSaving}
                            placeholder="Cth: Pelanggan sedang di luar kota, reschedule instalasi minggu depan..."
                            className="w-full min-h-[62px] p-2.5 bg-blue-50/70 border border-blue-200 rounded-lg text-sm leading-5 font-medium text-blue-900 placeholder:text-blue-300 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors disabled:opacity-50 max-h-40 overflow-y-auto resize-none"
                          ></textarea>
                        </div>
                      )}

                      {hasStatusNote && currentNormStatus === 'KENDALA' && (
                        <div className="md:col-span-2 animate-fade">
                          <label className="text-[11px] font-bold text-rose-500 mb-1.5 flex items-center gap-1.5 uppercase tracking-wider">
                            <Icon name="alert-circle" size={13} className="text-rose-500" /> Issue / Kendala
                          </label>
                          <textarea
                            ref={autoResizeTextarea}
                            rows="2"
                            name="issueKendala"
                            value={formData.issueKendala || ''}
                            onChange={handleInputChange}
                            onInput={(e) => autoResizeTextarea(e.target)}
                            disabled={isSaving}
                            placeholder="Opsional: Tulis kendala yang dialami di lapangan..."
                            className="w-full min-h-[62px] p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-sm leading-5 font-medium text-rose-900 placeholder:text-rose-300 focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-500 transition-colors disabled:opacity-50 max-h-40 overflow-y-auto resize-none"
                          ></textarea>
                        </div>
                      )}
                    </div>
                  );
                })()}

              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* TAMPILAN WO OPERASIONAL: VISIT, AKTIVASI, DISMANTLE */}
          {/* ======================================================== */}
          {type === 'log' && (
            <div className="space-y-4 pb-4">
              {message && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-start gap-3">
                  <Icon name="alert-circle" size={18} className="text-rose-500 shrink-0 mt-0.5" />
                  <p className="text-xs font-medium leading-relaxed text-rose-700">{message.text}</p>
                </div>
              )}

              {/* TAB PILL SWITCHER TUGAS WO (WAITING/PENDING, AKTIF, & READY TO DISMANTLE LANGSUNG SESUAI STATUS) */}
              {!isWaitingOrPendingCustomer && !isActiveCustomer && !isReadyToDismantleCustomer && (
                <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={woTaskType === 'visit'}
                    onClick={() => { setWoTaskType('visit'); setMessage(null); }}
                    className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${woTaskType === 'visit'
                      ? 'bg-rose-600 text-white shadow-sm shadow-rose-500/30'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                  >
                    <Icon name="wrench" size={14} />
                    <span>WO Visit Gangguan</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={woTaskType === 'aktivasi'}
                    onClick={() => { setWoTaskType('aktivasi'); setMessage(null); }}
                    className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${woTaskType === 'aktivasi'
                      ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-500/30'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                  >
                    <Icon name="zap" size={14} />
                    <span>WO Aktivasi / IKR</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={woTaskType === 'dismantle'}
                    onClick={() => { setWoTaskType('dismantle'); setMessage(null); }}
                    className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${woTaskType === 'dismantle'
                      ? 'bg-orange-600 text-white shadow-sm shadow-orange-500/30'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                  >
                    <Icon name="package-minus" size={14} />
                    <span>WO Dismantle</span>
                  </button>
                </div>
              )}

              {/* BANNER NOTIFIKASI JIKA ADA PENUGASAN WO AKTIF */}
              {activeDispatch && (
                <div className="p-3 sm:p-3.5 bg-amber-50/90 border border-amber-300 rounded-xl flex items-center justify-between gap-3 shadow-2xs animate-fade">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-2xs">
                      <Icon name={getWoDispatchBadgeProps(activeDispatch, internalData)?.icon || 'zap'} size={15} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-extrabold text-amber-950">
                          Penugasan WO Aktif ({activeDispatch.tipe || 'WO'})
                        </span>
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-200/90 text-amber-900 font-bold uppercase">
                          {activeDispatch.status || 'DISPATCHED'}
                        </span>
                        {activeDispatch.tanggal && (
                          <span className="text-[10px] text-amber-700">
                            · {activeDispatch.tanggal}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-amber-800 truncate mt-0.5">
                        Teknisi Ditugaskan: <strong className="text-amber-950 font-black">{selectedPetugasObj?.nama || activeDispatch.petugas}</strong> {activeDispatch.username && <span className="font-semibold text-amber-900">({activeDispatch.username})</span>}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleDeleteWo}
                    disabled={isSaving}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white transition-all shadow-sm flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50 active:scale-95"
                    title="Batalkan dan hapus penugasan WO ini"
                  >
                    <Icon name="trash-2" size={13} />
                    <span>Hapus WO</span>
                  </button>
                </div>
              )}

              {/* CONTEXTUAL BANNER */}
              {woTaskType === 'visit' && (
                <div className="p-3 bg-rose-50/70 border border-rose-200/80 rounded-xl flex items-start gap-2.5">
                  <Icon name="info" size={16} className="text-rose-600 shrink-0 mt-0.5" />
                  <p className="text-xs text-rose-800 leading-relaxed font-medium">
                    Catat keluhan gangguan pelanggan dan tugaskan teknisi lapangan untuk investigasi ke lokasi. Detail gangguan, tikor, dan evidence otomatis masuk ke aplikasi OpsTracker Mobile teknisi.
                  </p>
                </div>
              )}
              {woTaskType === 'aktivasi' && (
                <div className="p-3 bg-emerald-50/70 border border-emerald-200/80 rounded-xl flex items-start gap-2.5">
                  <Icon name="info" size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                  <p className="text-xs text-emerald-800 leading-relaxed font-medium">
                    Tugaskan teknisi IKR untuk penarikan drop core dan aktivasi ONT pelanggan baru. Detail pelanggan, tikor, ODP, dan jadwal instalasi otomatis masuk ke aplikasi OpsTracker Mobile teknisi.
                  </p>
                </div>
              )}
              {woTaskType === 'dismantle' && (
                <div className="p-3 bg-orange-50/70 border border-orange-200/80 rounded-xl flex items-start gap-2.5">
                  <Icon name="info" size={16} className="text-orange-600 shrink-0 mt-0.5" />
                  <p className="text-xs text-orange-800 leading-relaxed font-medium">
                    Tugaskan teknisi untuk penarikan perangkat ONT dan adaptor di lokasi pelanggan, serta memperbarui status sistem ke Ready To Dismantle. Penugasan otomatis masuk ke aplikasi OpsTracker Mobile teknisi.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* KOLOM KIRI: DATA PELANGGAN */}
                <div className="bg-slate-50 p-5 rounded-xl border border-slate-200 shadow-inner h-max">
                  <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-200">
                    <div className="flex items-center gap-2">
                      <Icon name="file-text" size={16} className="text-slate-500" />
                      <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">Data Pelanggan</h3>
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full uppercase bg-slate-200/80 text-slate-700">
                      {displayStatusStr === 'READY TO DISMANTLE' ? 'DISMANTLE' : displayStatusStr}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                    {renderEditableDetailRow({ label: "Nama Pelanggan", fieldKey: "namaPelanggan", fullWidth: true, readOnly: true })}
                    {renderEditableDetailRow({ label: "ID Pelanggan", fieldKey: "idPelanggan", readOnly: true })}
                    {renderEditableDetailRow({ label: "Stasiun", fieldKey: "stasiun", readOnly: true, valueOverride: toProperCase(internalData.stasiun) })}
                    {renderEditableDetailRow({ label: "Nomor HP", fieldKey: "nomorHp", fullWidth: true, readOnly: true })}
                    {/* KODE ODP & PORT (Diberi ruang penuh agar Port bergeser ke kanan dan tidak menumpuk) */}
                    <div className="col-span-2 flex items-center justify-between border-b border-slate-100 pb-2">
                      <div className="flex flex-col min-w-0 pr-4 flex-1">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Kode ODP</span>
                        <span className="text-sm font-semibold text-slate-800 break-all select-all" title={internalData.kodeOdp || internalData.odpAktual}>
                          {internalData.kodeOdp || internalData.odpAktual || '-'}
                        </span>
                      </div>
                      <div className="flex flex-col items-start shrink-0 pl-4 min-w-[64px] text-left">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Port</span>
                        <span className="text-sm font-bold text-slate-800">
                          {internalData.portOdp || '-'}
                        </span>
                      </div>
                    </div>
                    {renderEditableDetailRow({ label: "SN ONT", fieldKey: "snOnt", fullWidth: true, readOnly: true })}
                    {renderEditableDetailRow({ label: "Lat / Long", fieldKey: "latitude", readOnly: true, valueOverride: `${internalData.latitude || '-'} , ${internalData.longitude || '-'}`, fullWidth: true })}
                  </div>
                </div>

                {/* KOLOM KANAN: FORM BERDASARKAN woTaskType */}
                <div className="space-y-4">
                  {/* SELECTOR TUGASKAN TEKNISI (SHARED UNTUK SEMUA TIPE) */}
                  <div className="relative z-[60]">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                        {woTaskType === 'aktivasi' ? 'Tugaskan Teknisi IKR' : woTaskType === 'dismantle' ? 'Tugaskan Teknisi Penarikan' : 'Tugaskan Teknisi'}
                        {woTaskType === 'visit' ? (
                          <span className="text-slate-400 font-normal text-[10px] normal-case ml-1">(Opsional)</span>
                        ) : (
                          <span className="text-rose-500 ml-1">*</span>
                        )}
                      </label>
                      {hasCustomerCoords && (
                        <div className="flex items-center gap-1">
                          <div className="inline-flex items-center rounded-lg bg-slate-100 p-0.5 border border-slate-200/80">
                            <button
                              type="button"
                              onClick={() => setPetugasSortMode('nearest')}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer flex items-center gap-1 ${
                                petugasSortMode === 'nearest'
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
                              onClick={() => setPetugasSortMode('station')}
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                                petugasSortMode === 'station'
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
                            onClick={loadTechLocations}
                            disabled={isLoadingTechLoc}
                            className="p-1 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer disabled:opacity-50"
                            title="Perbarui jarak posisi teknisi"
                          >
                            <Icon name="refresh-cw" size={11} className={isLoadingTechLoc ? 'animate-spin text-blue-600' : ''} />
                          </button>
                        </div>
                      )}
                    </div>
                    {isPetugasOpen && <div className="fixed inset-0 z-[55]" onClick={() => { setIsPetugasOpen(false); setPetugasSearch(''); }}></div>}

                    <div className="relative">
                      <input
                        type="text"
                        value={isPetugasOpen ? petugasSearch : (selectedPetugasObj?.nama || formData.petugas || '')}
                        onChange={(e) => {
                          setPetugasSearch(e.target.value);
                          if (!isPetugasOpen) setIsPetugasOpen(true);
                        }}
                        onFocus={() => {
                          setPetugasSearch('');
                          setIsPetugasOpen(true);
                        }}
                        placeholder="-- Ketik atau pilih nama teknisi --"
                        className={`w-full p-3 pr-10 bg-white border ${isPetugasOpen ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-slate-200'} rounded-xl text-sm font-semibold focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 shadow-sm transition-all text-slate-700 cursor-text`}
                        disabled={isSaving}
                      />
                      <div
                        className="absolute right-0 top-0 bottom-0 px-4 flex items-center cursor-pointer"
                        onClick={() => !isSaving && setIsPetugasOpen(!isPetugasOpen)}
                      >
                        <Icon name={isPetugasOpen ? 'chevron-up' : 'chevron-down'} size={16} className="text-slate-400" />
                      </div>

                      {isPetugasOpen && !isSaving && (
                        <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200/90 shadow-xl rounded-xl p-1.5 z-[65] animate-dropdown overflow-y-auto overscroll-contain max-h-64 custom-scrollbar space-y-0.5">
                          {woTaskType === 'visit' && (
                            <div
                              onClick={() => { setFormData(prev => ({ ...prev, petugas: '' })); setPetugasSearch(''); setIsPetugasOpen(false); }}
                              className={`px-3 py-2 rounded-lg text-xs cursor-pointer flex items-center transition-colors ${!formData.petugas ? 'bg-blue-50 text-blue-700 font-bold' : 'text-slate-500 hover:bg-slate-50'}`}
                            >
                              <span>-- Kosongkan / Belum Ditugaskan --</span>
                              {!formData.petugas && <Icon name="check" size={14} className="ml-auto text-blue-600" />}
                            </div>
                          )}
                          {filteredPetugasForLog.map((ptg, i) => {
                            const isMasterCard = masterPetugasList.length > 0;
                            const isSelected = formData.petugas === ptg.nama;
                            const isSameStation = Boolean(ptg._isSameStation || (internalData?.stasiun && ptg.stasiun && isStationMatch(ptg.stasiun, internalData.stasiun)));
                            const distPillCls = ptg._isLocToday
                              ? (ptg._distanceMeters <= 3000
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                                : 'bg-sky-50 text-sky-700 border-sky-200/80')
                              : 'bg-slate-100 text-slate-500 border-slate-200/70';

                            return (
                              <div
                                key={ptg.id || i}
                                onClick={() => { setFormData(prev => ({ ...prev, petugas: ptg.nama })); setPetugasSearch(ptg.nama); setIsPetugasOpen(false); }}
                                className={`px-3 py-2 rounded-lg cursor-pointer flex items-center justify-between gap-2.5 transition-colors border ${
                                  isSelected
                                    ? 'bg-blue-50/90 border-blue-200 text-blue-800'
                                    : 'border-transparent hover:bg-slate-50 text-slate-700'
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
                                            isSameStation
                                              ? 'bg-emerald-100/80 text-emerald-800'
                                              : 'bg-slate-100 text-slate-600'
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
                                      <span className="text-[13px] font-semibold truncate">{ptg.nama}</span>
                                      {ptg._distanceLabel && (
                                        <span className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded border font-bold leading-none shrink-0 ${distPillCls}`}>
                                          <Icon name="navigation" size={9} />
                                          {ptg._distanceLabel}
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[10.5px] text-slate-400 font-normal">
                                      {`${ptg.username || 'Tanpa Username'} · ${ptg.stasiun || 'Semua Stasiun'}${ptg._freshnessLabel ? ` · ${ptg._freshnessLabel}` : ''}`}
                                    </span>
                                  </div>
                                )}
                                {isSelected && <Icon name="check" size={14} className="text-blue-600 shrink-0" />}
                              </div>
                            );
                          })}
                          {filteredPetugasForLog.length === 0 && (
                            <div className="px-3 py-4 text-xs text-slate-400 italic text-center">
                              Teknisi tidak ditemukan
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* QUICK-PICK REKOMENDASI POSISI TEKNISI TERDEKAT */}
                    {hasCustomerCoords && nearestPetugasRecommendations.length > 0 && (
                      <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide flex items-center gap-1 mr-0.5">
                          <Icon name="navigation" size={10} className="text-emerald-600" />
                          Terdekat:
                        </span>
                        {nearestPetugasRecommendations.map((rec, idx) => {
                          const isPicked = formData.petugas === rec.nama;
                          const shortLabel = rec.nickName || String(rec.nama || '').split(' ').slice(0, 2).join(' ');
                          return (
                            <button
                              key={rec.id || idx}
                              type="button"
                              disabled={isSaving}
                              onClick={() => {
                                setFormData(prev => ({ ...prev, petugas: rec.nama }));
                                setPetugasSearch(rec.nama);
                                setIsPetugasOpen(false);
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

                    {/* INFO JARAK TEKNISI TERPILIH */}
                    {hasCustomerCoords && selectedPetugasObj?._distanceLabel && (
                      <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-600">
                        <Icon name="map-pin" size={12} className={selectedPetugasObj._isLocToday ? 'text-emerald-600 shrink-0' : 'text-slate-400 shrink-0'} />
                        <span>
                          Posisi terakhir <strong className="text-slate-800">~{selectedPetugasObj._distanceLabel}</strong> dari pelanggan
                          {selectedPetugasObj._freshnessLabel ? (
                            <span className="text-slate-400"> · Update {selectedPetugasObj._freshnessLabel}</span>
                          ) : null}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* FORM KHUSUS WO VISIT */}
                  {woTaskType === 'visit' && (
                    <>
                      <div className="relative z-[50]">
                        <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">Keluhan Pelanggan <span className="text-rose-500">*</span></label>
                        {isKeluhanOpen && <div className="fixed inset-0 z-[45]" onClick={() => setIsKeluhanOpen(false)}></div>}
                        <div
                          onClick={() => !isSaving && setIsKeluhanOpen(!isKeluhanOpen)}
                          className={`w-full p-3 bg-white border ${isKeluhanOpen ? 'border-amber-500 ring-2 ring-amber-500/20' : 'border-slate-200'} rounded-xl text-sm font-bold text-slate-700 flex justify-between items-center transition-all shadow-sm ${isSaving ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-slate-50'}`}
                        >
                          <span className="truncate">{formData.keluhan}</span>
                          <Icon name={isKeluhanOpen ? "chevron-up" : "chevron-down"} size={16} className="text-slate-400 shrink-0 ml-2" />
                        </div>
                        {isKeluhanOpen && !isSaving && (
                          <div className="absolute left-0 right-0 top-full mt-2 bg-white border border-slate-100 shadow-2xl rounded-xl py-1.5 z-[55] animate-dropdown overflow-y-auto max-h-48 custom-scrollbar">
                            {keluhanOptionsList.map((opt, i) => (
                              <div
                                key={i} onClick={() => { setFormData(prev => ({ ...prev, keluhan: opt })); setIsKeluhanOpen(false); }}
                                className={`px-4 py-2.5 text-sm cursor-pointer transition-colors flex items-center ${formData.keluhan === opt ? 'bg-amber-50 text-amber-700 font-bold' : 'text-slate-600 hover:bg-slate-50 font-medium'}`}
                              >
                                {opt}{formData.keluhan === opt && <Icon name="check" size={14} className="ml-auto text-amber-600" />}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="text-[11px] font-bold text-slate-500 mb-1 block uppercase tracking-wider">Deskripsi / Catatan Gangguan <span className="text-rose-500">*</span></label>
                        <textarea
                          rows="2" name="catatanKendala" value={formData.catatanKendala} onChange={handleInputChange}
                          placeholder="Misal: LOS merah sejak pagi, Modem mati total, dll..."
                          className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-sm font-medium focus:outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20 transition-all shadow-sm resize-none h-[68px]" disabled={isSaving}
                        ></textarea>
                      </div>

                      {/* EVIDENCE FOTO LAPORAN PELANGGAN */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                            Evidence Laporan Pelanggan <span className="text-rose-500">*</span>
                          </label>
                          {evidencePreview && (
                            <button
                              type="button"
                              onClick={handleRemoveEvidence}
                              disabled={isSaving}
                              className="text-[11px] font-semibold text-rose-500 hover:text-rose-700 transition-colors flex items-center gap-1 cursor-pointer"
                            >
                              <Icon name="trash-2" size={12} /> Hapus Foto
                            </button>
                          )}
                        </div>

                        <input
                          type="file"
                          ref={evidenceInputRef}
                          onChange={handleEvidenceChange}
                          accept="image/*"
                          className="hidden"
                          disabled={isSaving}
                        />

                        {evidencePreview ? (
                          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-2.5">
                            <div className="relative group shrink-0 w-12 h-12 rounded-lg overflow-hidden border border-slate-200 bg-slate-100 shadow-2xs">
                              <img
                                src={formatDirectImageUrl(evidencePreview)}
                                alt="Preview Evidence"
                                className="w-full h-full object-cover"
                              />
                              <div
                                onClick={() => setShowEvidenceZoom(true)}
                                className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity cursor-pointer text-white"
                                title="Perbesar Foto"
                              >
                                <Icon name="maximize-2" size={14} />
                              </div>
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold text-slate-700 truncate">
                                {evidenceFile?.name || 'evidence-foto.jpg'}
                              </p>
                              <div className="flex items-center gap-2 mt-0.5">
                                <span className="text-[10px] text-slate-400">
                                  {evidenceFile?.size ? `${(evidenceFile.size / 1024).toFixed(0)} KB • ` : ''}Foto terpilih
                                </span>
                                <span className="text-slate-300">•</span>
                                <button
                                  type="button"
                                  onClick={() => evidenceInputRef.current?.click()}
                                  disabled={isSaving}
                                  className="text-[11px] font-bold text-blue-600 hover:text-blue-700 hover:underline flex items-center gap-0.5 cursor-pointer"
                                >
                                  <Icon name="refresh-cw" size={10} /> Ganti
                                </button>
                                <span className="text-slate-300">•</span>
                                <button
                                  type="button"
                                  onClick={() => setShowEvidenceZoom(true)}
                                  className="text-[11px] font-bold text-slate-600 hover:text-slate-800 hover:underline flex items-center gap-0.5 cursor-pointer"
                                >
                                  <Icon name="eye" size={10} /> Lihat
                                </button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div
                            onClick={() => !isSaving && evidenceInputRef.current?.click()}
                            onDragOver={(e) => { e.preventDefault(); setIsDraggingEvidence(true); }}
                            onDragLeave={() => setIsDraggingEvidence(false)}
                            onDrop={handleEvidenceDrop}
                            className={`w-full py-2.5 px-3 border-2 border-dashed rounded-xl transition-all flex items-center justify-center gap-2.5 text-center cursor-pointer ${isDraggingEvidence
                              ? 'border-rose-500 bg-rose-50/50'
                              : 'border-slate-200 hover:border-rose-400 bg-slate-50/60 hover:bg-rose-50/30'
                              } ${isSaving ? 'opacity-50 cursor-not-allowed' : ''}`}
                          >
                            <div className="w-7 h-7 rounded-full bg-white border border-slate-200 shadow-2xs flex items-center justify-center text-rose-500 shrink-0">
                              <Icon name="camera" size={14} />
                            </div>
                            <div className="text-left flex-1 min-w-0">
                              <p className="text-xs font-bold text-slate-700 leading-tight">
                                {isCompressingEvidence ? 'Mengompresi foto...' : 'Upload / Paste Foto Laporan'}
                              </p>
                              <p className="text-[10px] text-slate-400 mt-0.5">
                                Klik file, tarik foto, atau paste gambar (Ctrl+V)
                              </p>
                            </div>
                          </div>
                        )}
                      </div>

                      {riwayatSelesai.length > 0 && (
                        <div className="flex items-center justify-between bg-amber-50 p-3.5 rounded-xl border border-amber-200 shadow-sm animate-fade">
                          <div className="flex items-center gap-2.5">
                            <div className="p-1.5 bg-amber-100 rounded-lg text-amber-600"><Icon name="history" size={16} /></div>
                            <div>
                              <span className="text-[11px] font-bold text-amber-800 block leading-tight">Pernah Gangguan</span>
                              <span className="text-[9px] font-semibold text-amber-600/80 uppercase tracking-wider">{riwayatSelesai.length} Tiket Selesai</span>
                            </div>
                          </div>
                          <button onClick={() => { onClose(false); if (onGoToHistory) onGoToHistory(internalData.idPelanggan); }} className="text-[10px] font-bold text-amber-700 bg-white hover:bg-amber-100 px-3 py-2 rounded-lg transition-colors border border-amber-300 shadow-sm active:scale-95">Lihat Riwayat</button>
                        </div>
                      )}
                    </>
                  )}

                  {/* SINKRONISASI PENUGASAN IKR KE STARLITE PARTNER API (UNTUK AKTIVASI & DISMANTLE) */}
                  {(woTaskType === 'aktivasi' || woTaskType === 'dismantle') && (
                    <div className={`rounded-xl border px-3 py-2.5 text-xs ${
                      starliteInstallWo && !starliteInstallWo.isClosed
                        ? 'bg-blue-50/60 border-blue-200'
                        : starliteInstallWo?.isDone
                          ? 'bg-emerald-50/60 border-emerald-200'
                          : starliteWoError
                            ? 'bg-rose-50/60 border-rose-200'
                            : 'bg-slate-50/80 border-slate-200'
                    }`}>
                      {loadingStarliteInstallWo ? (
                        <div className="flex items-center justify-between gap-2 text-slate-500">
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            <Icon name="link" size={13} className="text-slate-400" />
                            Mengecek WO Starlite...
                          </span>
                        </div>
                      ) : starliteInstallWo && !starliteInstallWo.isClosed ? (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <Icon name="link" size={13} className="text-blue-600 shrink-0" />
                              <span className="font-bold text-slate-700 whitespace-nowrap">Starlite WO</span>
                              <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 font-mono text-[10px] font-bold truncate">
                                {starliteInstallWo.ticketNumber}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setShowManualStarlitePicker((v) => !v)}
                              className="text-[11px] font-bold text-blue-600 hover:text-blue-800 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {showManualStarlitePicker ? 'Tutup' : (selectedStarliteIkrName ? 'Ubah' : 'Pilih Akun')}
                            </button>
                          </div>

                          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 text-[11px] text-slate-600">
                            <span className="whitespace-nowrap">Tugaskan ke akun IKR:</span>
                            {selectedStarliteIkrName ? (
                              <strong className="text-slate-800 break-words">{selectedStarliteIkrName}</strong>
                            ) : (
                              <span className="text-amber-700 font-semibold">
                                {formData.petugas ? 'Belum cocok (pilih manual)' : 'Belum ditugaskan'}
                              </span>
                            )}
                          </div>

                          {showManualStarlitePicker && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1.5 border-t border-blue-200/70">
                              <select
                                value={selectedStarlitePartnerId}
                                onChange={async (e) => {
                                  const nextPid = e.target.value;
                                  setSelectedStarlitePartnerId(nextPid);
                                  setSelectedStarliteIkrId('');
                                  await loadStarliteTechsForAktivasi(nextPid);
                                }}
                                disabled={isSaving || loadingStarliteTechs}
                                className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500 text-slate-700"
                              >
                                <option value="">Semua Mitra ({starlitePartners.length})</option>
                                {starlitePartners.map((p) => (
                                  <option key={p.id} value={String(p.id)}>{p.name}</option>
                                ))}
                              </select>
                              <select
                                value={selectedStarliteIkrId}
                                onChange={(e) => setSelectedStarliteIkrId(e.target.value)}
                                disabled={isSaving || loadingStarliteTechs}
                                className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500 text-slate-800"
                              >
                                <option value="">
                                  {loadingStarliteTechs ? 'Memuat teknisi...' : '-- Pilih Akun IKR --'}
                                </option>
                                {(starliteIkrTechs.length > 0 ? starliteIkrTechs : allStarliteIkrTechs).map((t) => (
                                  <option key={t.id} value={String(t.id)}>{t.name}</option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      ) : starliteInstallWo?.isDone ? (
                        <div className="flex items-center justify-between gap-2 text-[11px] text-emerald-800">
                          <span className="inline-flex items-center gap-1.5 font-semibold truncate">
                            <Icon name="check-circle" size={13} className="text-emerald-600 shrink-0" />
                            Starlite WO {starliteInstallWo.ticketNumber} · Selesai
                          </span>
                          <strong className="shrink-0">{starliteInstallWo.ikrName || '-'}</strong>
                        </div>
                      ) : starliteWoError ? (
                        <div className="flex items-center justify-between gap-2 text-[11px] text-rose-700">
                          <span className="truncate">{starliteWoError}</span>
                          <button
                            type="button"
                            onClick={() => setStarliteReloadKey((k) => k + 1)}
                            className="font-bold underline shrink-0 cursor-pointer"
                          >
                            Coba Lagi
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                          <span>
                            {woTaskType === 'dismantle'
                              ? 'WO Dismantle di Starlite belum terbit untuk pelanggan ini.'
                              : 'WO Starlite belum terbit (menunggu pembayaran pertama)'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setStarliteReloadKey((k) => k + 1)}
                            className="font-semibold text-slate-600 hover:text-slate-800 underline shrink-0 cursor-pointer"
                          >
                            Cek Ulang
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* FORM KHUSUS WO AKTIVASI / IKR */}
                  {woTaskType === 'aktivasi' && (
                    <>

                      <div>
                        <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">
                          Target Tanggal IKR / Aktivasi <span className="text-emerald-600">*</span>
                        </label>
                        <input
                          type="date"
                          name="tglIkr"
                          value={formData.tglIkr}
                          onChange={handleInputChange}
                          disabled={isSaving}
                          className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm font-semibold text-slate-700 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-all shadow-sm"
                        />
                      </div>

                      <div className="p-3 bg-emerald-50/50 border border-emerald-100 rounded-xl flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Icon name="network" size={16} className="text-emerald-600" />
                          <span className="text-xs font-bold text-slate-700">Titik Terminasi ODP</span>
                        </div>
                        <span className="text-xs font-bold text-emerald-700">
                          {internalData.kodeOdp || internalData.odpAktual || 'Belum Ditentukan'} {internalData.portOdp ? `(Port ${internalData.portOdp})` : ''}
                        </span>
                      </div>

                      <div>
                        <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">
                          Catatan / Instruksi Pemasangan <span className="text-slate-400 font-normal text-[10px] normal-case">(Opsional)</span>
                        </label>
                        <textarea
                          rows="3"
                          name="catatanAktivasi"
                          value={formData.catatanAktivasi}
                          onChange={handleInputChange}
                          placeholder="Misal: Pelanggan minta dipasang siang jam 13:00, hubungi nomor HP sebelum meluncur, jalur kabel via tiang depan rumah..."
                          className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm font-medium focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-all shadow-sm resize-none"
                          disabled={isSaving}
                        ></textarea>
                      </div>

                      {/* KONFIRMASI JADWAL PEMASANGAN KE PELANGGAN */}
                      <div className={`rounded-xl border p-3 transition-colors ${isWaitingConfirmed ? 'bg-emerald-50/70 border-emerald-200' : 'bg-slate-50/70 border-slate-200/80'}`}>
                        <label className="flex items-start gap-2.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={isWaitingConfirmed}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              const nextDate = checked ? (waitingConfirmDate || formData.tglIkr || getLocalYMD(0)) : waitingConfirmDate;
                              syncWaitingConfirmToNote(checked, nextDate, waitingConfirmTime);
                            }}
                            disabled={isSaving}
                            className="mt-0.5 w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0"
                          />
                          <div className="flex-1 min-w-0">
                            <span className={`text-xs font-bold block leading-tight ${isWaitingConfirmed ? 'text-emerald-800' : 'text-slate-700'}`}>
                              Sudah dikonfirmasi pemasangan ke pelanggan
                            </span>
                            <span className="text-[10.5px] text-slate-500 block mt-0.5">
                              Centang jika pelanggan sudah dihubungi &amp; sepakat jadwal
                            </span>
                          </div>
                        </label>

                        {isWaitingConfirmed && (
                          <div className="mt-2.5 pt-2.5 border-t border-emerald-200/70 space-y-2.5">
                            <div>
                              <span className="text-[10.5px] font-semibold text-slate-600 block mb-1">Tanggal Janjian</span>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                {[
                                  { label: 'Hari Ini', val: getLocalYMD(0) },
                                  { label: 'Besok', val: getLocalYMD(1) }
                                ].map(opt => (
                                  <button
                                    key={opt.label}
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() => syncWaitingConfirmToNote(true, opt.val, waitingConfirmTime)}
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                      waitingConfirmDate === opt.val
                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                        : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-300'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                                <input
                                  type="date"
                                  value={waitingConfirmDate}
                                  disabled={isSaving}
                                  onChange={(e) => syncWaitingConfirmToNote(true, e.target.value, waitingConfirmTime)}
                                  className="px-2 py-1 bg-white border border-slate-200 rounded-lg text-[11px] font-medium text-slate-700 focus:outline-none focus:border-emerald-500"
                                />
                              </div>
                            </div>

                            <div>
                              <span className="text-[10.5px] font-semibold text-slate-600 block mb-1">Jam Janjian dengan Pelanggan</span>
                              <div className="flex items-center gap-1 flex-wrap">
                                {['09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00'].map(jam => (
                                  <button
                                    key={jam}
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() => syncWaitingConfirmToNote(true, waitingConfirmDate, waitingConfirmTime === jam ? '' : jam)}
                                    className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold border transition-colors cursor-pointer tabular-nums ${
                                      waitingConfirmTime === jam
                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                        : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-300'
                                    }`}
                                  >
                                    {jam}
                                  </button>
                                ))}
                                <input
                                  type="time"
                                  value={waitingConfirmTime}
                                  disabled={isSaving}
                                  onChange={(e) => syncWaitingConfirmToNote(true, waitingConfirmDate, e.target.value)}
                                  className="px-2 py-1 bg-white border border-slate-200 rounded-lg text-[10.5px] font-medium text-slate-700 focus:outline-none focus:border-emerald-500 tabular-nums"
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  {/* FORM KHUSUS WO DISMANTLE */}
                  {woTaskType === 'dismantle' && (
                    <>
                      <div>
                        <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">
                          Target Tanggal Penarikan <span className="text-orange-600">*</span>
                        </label>
                        <input
                          type="date"
                          name="tanggalDismantle"
                          value={formData.tanggalDismantle}
                          onChange={handleInputChange}
                          disabled={isSaving}
                          className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm font-semibold text-slate-700 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 transition-all shadow-sm"
                        />
                      </div>

                      <div>
                        <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">
                          SN ONT Target Perangkat <span className="text-slate-400 font-normal text-[10px] normal-case">(Opsional)</span>
                        </label>
                        <input
                          type="text"
                          name="snOnt"
                          value={formData.snOnt}
                          onChange={handleInputChange}
                          placeholder="SN ONT (cth: ZTEG..., HWTC...)"
                          disabled={isSaving}
                          className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm font-semibold text-slate-700 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 transition-all shadow-sm"
                        />
                      </div>

                      <div>
                        <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">
                          Alasan Penarikan <span className="text-orange-600">*</span>
                        </label>
                        <select
                          name="alasanDismantle"
                          value={formData.alasanDismantle}
                          onChange={handleInputChange}
                          disabled={isSaving}
                          className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm font-semibold text-slate-700 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 transition-all shadow-sm"
                        >
                          <option value="Permintaan Berhenti Langganan">Permintaan Berhenti Langganan</option>
                          <option value="Tunggakan Pembayaran">Tunggakan Pembayaran</option>
                          <option value="Pindah Domisili / Relokasi">Pindah Domisili / Relokasi</option>
                          <option value="Kendala Jaringan / LOS Permanen">Kendala Jaringan / LOS Permanen</option>
                          <option value="Lainnya">Lainnya</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">
                          Catatan / Instruksi Penarikan <span className="text-slate-400 font-normal text-[10px] normal-case">(Opsional)</span>
                        </label>
                        <textarea
                          rows="3"
                          name="catatanDismantle"
                          value={formData.catatanDismantle}
                          onChange={handleInputChange}
                          placeholder="Misal: Amankan modem ONT + adaptor power, pastikan surat serah terima ditandatangani pelanggan..."
                          className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm font-medium focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 transition-all shadow-sm resize-none"
                          disabled={isSaving}
                        ></textarea>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        {type !== 'detail' ? (
          <div className="p-4 sm:p-5 border-t border-slate-100 flex justify-between items-center bg-slate-50 mt-auto shrink-0 z-[60] relative">
            <div>
              {type === 'log' && activeDispatch && (
                <button
                  type="button"
                  onClick={handleDeleteWo}
                  disabled={isSaving}
                  className="px-3.5 py-2 text-xs font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 border border-rose-200 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 active:scale-95 shadow-2xs"
                  title="Batalkan dan hapus penugasan WO pelanggan ini"
                >
                  <Icon name="trash-2" size={14} />
                  <span>Hapus Penugasan WO</span>
                </button>
              )}
              {type === 'confirm' && initialWaitingConfirm.isConfirmed && (
                <button
                  type="button"
                  onClick={() => handleSave(null, false)}
                  disabled={isSaving}
                  className="px-3.5 py-2 text-xs font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 border border-rose-200 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 active:scale-95 shadow-2xs"
                  title="Hapus status terkonfirmasi dan keluarkan dari Data Work Order"
                >
                  <Icon name="trash-2" size={14} />
                  <span>Hapus Konfirmasi</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <button onClick={() => !isSaving && onClose(false)} disabled={isSaving} className="px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition-colors disabled:opacity-50">Batal</button>
              <button
                onClick={handleSave}
                disabled={isSaving || (type === 'log' && woTaskType === 'visit' && (!formData.catatanKendala.trim() || (!evidenceFile && !evidencePreview)))}
                className={`px-6 py-2.5 text-sm font-bold text-white rounded-xl shadow-md transition-all transform active:scale-95 disabled:opacity-50 flex items-center ${type === 'add'
                  ? 'bg-blue-600 hover:bg-blue-700 shadow-blue-500/30'
                  : type === 'confirm'
                    ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-500/30'
                    : type === 'log'
                    ? (woTaskType === 'aktivasi'
                      ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-500/30'
                      : woTaskType === 'dismantle'
                        ? 'bg-orange-600 hover:bg-orange-700 shadow-orange-500/30'
                        : 'bg-rose-600 hover:bg-rose-700 shadow-rose-500/30')
                    : 'bg-blue-600 hover:bg-blue-700 shadow-blue-500/30'
                  }`}
              >
                <Icon name="send" size={15} className="mr-1.5" />
                {type === 'add'
                  ? 'Simpan Pelanggan Baru'
                  : type === 'confirm'
                    ? (isWaitingConfirmed ? 'Simpan Konfirmasi' : 'Hapus Konfirmasi')
                    : type === 'log'
                    ? (woTaskType === 'aktivasi'
                      ? (isSaving ? 'Menyimpan & Mengirim WO...' : (activeDispatch ? 'Perbarui WO Aktivasi' : 'Kirim WO Aktivasi'))
                      : woTaskType === 'dismantle'
                        ? (isSaving ? 'Menyimpan & Mengirim WO...' : (activeDispatch ? 'Perbarui WO Dismantle' : 'Kirim WO Dismantle'))
                        : (isSaving ? (isUploadingEvidence ? 'Mengupload Evidence...' : 'Menyimpan & Mengirim WO...') : (activeDispatch ? 'Perbarui WO Visit' : 'Kirim WO Visit')))
                    : 'Simpan Perubahan'}
              </button>
            </div>
          </div>
        ) : (
          <div className="p-5 border-t border-slate-100 flex justify-between items-center bg-slate-50 mt-auto shrink-0">
            <div>
              {(() => {
                const normStatus = String(getGlobalStatusStr(internalData || {})).toUpperCase();
                const isEligible = normStatus.includes('WAITING') || normStatus.includes('PENDING') || normStatus.includes('KENDALA');
                if (!isEligible) return null;
                return (
                  <button
                    type="button"
                    onClick={() => setShowCoveragePopup(true)}
                    className="px-4 py-2.5 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-md shadow-blue-500/30 transition-all flex items-center gap-2 transform active:scale-95"
                  >
                    <Icon name="radar" size={16} /> Cek Coverage ODP
                  </button>
                );
              })()}
            </div>
            <button onClick={() => onClose(false)} className="px-6 py-2.5 text-sm font-bold text-white bg-slate-800 hover:bg-slate-900 rounded-xl shadow-md transition-all transform active:scale-95">Tutup</button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {ReactDOM.createPortal(modalContent, document.body)}
      {showCoveragePopup && (
        <CustomerCoverageModal
          customer={type === 'edit' ? formData : internalData}
          odpData={odpData}
          onSelectOdp={(code) => {
            if (type === 'edit') {
              const matched = odpData?.find(o => cleanOdpStr(o.kodeOdp || o.kode_odp || o.label) === cleanOdpStr(code));
              setFormData(prev => ({
                ...prev,
                odpAktual: code,
                ...(matched && (matched.tahapPembangunan || matched.tahap_pembangunan) ? { tahapPembangunan: matched.tahapPembangunan || matched.tahap_pembangunan } : {})
              }));
            }
            setShowCoveragePopup(false);
          }}
          onClose={() => setShowCoveragePopup(false)}
        />
      )}
      {/* MODAL KONFIRMASI HAPUS PENUGASAN WO (CUSTOM ELEGAN DI DEPAN MODAL PENUGASAN) */}
      {showConfirmDeleteWo && ReactDOM.createPortal(
        <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-slate-950/75 animate-fade">
          <div className="absolute inset-0" onClick={() => !isSaving && setShowConfirmDeleteWo(false)}></div>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-modal border border-slate-100 relative z-10">
            <div className="p-5 flex flex-col items-center text-center">
              <div className="w-14 h-14 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center mb-3.5 shadow-xs">
                <Icon name="alert-triangle" size={28} />
              </div>
              <h3 className="text-lg font-black text-slate-800 mb-1.5">Batalkan Penugasan WO?</h3>
              <p className="text-xs text-slate-500 mb-3.5 leading-relaxed">
                Anda yakin ingin membatalkan dan menghapus penugasan <strong>WO {activeDispatch?.tipe || ''}</strong> untuk pelanggan berikut?
              </p>

              {/* CARD DETAIL WO */}
              <div className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-left space-y-1.5 mb-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-400 font-medium">Pelanggan:</span>
                  <strong className="text-slate-800 truncate max-w-[190px]">{data?.namaPelanggan || internalData?.namaPelanggan || '-'}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400 font-medium">ID Pelanggan:</span>
                  <span className="font-mono font-bold text-slate-700">{data?.idPelanggan || internalData?.idPelanggan || '-'}</span>
                </div>
                {activeDispatch?.petugas && (
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-medium">Teknisi:</span>
                    <span className="font-bold text-blue-700">{activeDispatch.petugas}</span>
                  </div>
                )}
                {activeDispatch?.tanggal && (
                  <div className="flex justify-between">
                    <span className="text-slate-400 font-medium">Tanggal WO:</span>
                    <span className="text-slate-700 font-semibold">{formatDateDisplay(activeDispatch.tanggal)}</span>
                  </div>
                )}
              </div>

              <div className="w-full bg-rose-50 border border-rose-100 rounded-xl p-2.5 text-[11px] text-rose-800 text-left">
                <span className="font-bold block mb-0.5">Perhatian:</span>
                Tindakan ini akan menghapus tiket penugasan teknisi dan status pelanggan akan dikembalikan.
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 border-t border-slate-100 flex gap-2.5 justify-end">
              <button
                type="button"
                onClick={() => setShowConfirmDeleteWo(false)}
                disabled={isSaving}
                className="px-4 py-2 rounded-xl text-slate-600 font-bold hover:bg-slate-200 transition-colors text-xs cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={executeDeleteWo}
                disabled={isSaving}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold shadow-md flex items-center gap-1.5 transition-all text-xs cursor-pointer disabled:opacity-70 active:scale-95"
              >
                {isSaving ? (
                  <><Icon name="loader" size={13} className="animate-spin" /> Menghapus...</>
                ) : (
                  <><Icon name="trash-2" size={13} /> Ya, Hapus Penugasan</>
                )}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      {/* MODAL ZOOM EVIDENCE FOTO */}
      {showEvidenceZoom && evidencePreview && ReactDOM.createPortal(
        <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-slate-950/75 animate-fade" onClick={() => setShowEvidenceZoom(false)}>
          <div className="relative max-w-3xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl flex flex-col border border-slate-200 animate-modal" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 bg-slate-50">
              <div className="flex items-center gap-2">
                <Icon name="image" size={16} className="text-rose-600" />
                <span className="text-xs font-bold text-slate-800">Preview Evidence Laporan Pelanggan</span>
              </div>
              <div className="flex items-center gap-2">
                {evidencePreview && !evidencePreview.startsWith('blob:') && (
                  <a
                    href={evidencePreview}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-white rounded-lg transition-colors text-xs font-bold flex items-center gap-1 cursor-pointer"
                    title="Buka foto ukuran penuh di tab baru"
                  >
                    <Icon name="external-link" size={14} />
                  </a>
                )}
                <button onClick={() => setShowEvidenceZoom(false)} className="p-1.5 text-slate-400 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer">
                  <Icon name="x" size={16} />
                </button>
              </div>
            </div>
            <div className="p-4 bg-slate-950/5 flex items-center justify-center min-h-[250px] max-h-[75vh] overflow-auto">
              <img src={formatDirectImageUrl(evidencePreview)} alt="Zoom Evidence" className="max-w-full max-h-[70vh] rounded-lg object-contain shadow-sm border border-slate-200" />
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

export { ActionModal };
export default ActionModal;
