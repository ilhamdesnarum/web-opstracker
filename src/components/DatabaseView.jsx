import React, { useState, useMemo, useEffect, useRef, useDeferredValue } from 'react';
import * as fflate from 'fflate';
import XLSX from 'xlsx-js-style';
import Icon from './Icon';
import WoProgressSummary from './WoProgressSummary';
import { indexProgressWorkOrders, getCustomerProgress } from '../utils/woProgress.mjs';
import ActionModal from './CustomerActionModal';
import MassUpdateModal from './MassUpdateModal';
import MassDeleteModal from './MassDeleteModal';
import { CustomerCoverageModal, QuickScanCoverageModal } from './CoverageModals';
import BroadcastDetailModal from './BroadcastDetailModal';
import CancelStarliteWoModal from './CancelStarliteWoModal';
import SearchableFilterDropdown from './SearchableFilterDropdown';
import MobileBottomSheet from './MobileBottomSheet';
import { supabase } from '../supabaseClient';
import { getCachedData } from '../utils/cacheManager';
import { toProperCase, cleanOdpStr, formatDateDisplay, standardizeDate, getWoDispatchBadgeProps, getWoActionProps, getWoDismantleInfo } from '../utils';
import { getGlobalStatusStr, extractKendalaData, extractPendingData, extractDismantleData, extractSuspendData, getExpDateDisplay, buildCustomerWaLink } from '../utils/customerHelpers';
import { syncDismantlingFast, syncBastDismantledFast } from '../services/partnerDismantleService';
import { syncCanceledCustomersFast } from '../services/partnerCancelService';
import { syncSuspendCustomersFast } from '../services/partnerSuspendService';
import { fetchBroadcastData, getCustomerBroadcastSummary } from '../services/partnerBroadcastService';

export function DatabaseView({ pelangganData, visitData, odpData, woDispatchData = [], woDispatchLoadError = '', poReleaseData = [], onRefresh, onGoToCoverage, onGoToHistory, onLocalPelangganUpdate, onLocalVisitUpdate, onLocalPelangganDelete, onLocalWoDispatchAdd, onLocalWoDispatchDelete, petugasList, initialStatusFilter = '', initialStationFilter = '', isLoading = false, currentUser }) {
  const isPageLoading = Boolean(isLoading || !pelangganData || (Array.isArray(pelangganData) && pelangganData.length === 0 && isLoading));

  const progressWoIndex = useMemo(() => indexProgressWorkOrders(woDispatchData), [woDispatchData]);

  // Map WO Dispatch aktif (belum selesai) per ID Pelanggan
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
          status: status,
          alasanDismantle: w.alasan_dismantle,
          catatan: w.catatan,
          id_pelanggan: w.id_pelanggan || w.idPelanggan,
          tipe_wo: w.tipe_wo || w.tipeWo,
          status_wo: status,
          tindakan: w.tindakan,
          foto_evidence: w.foto_evidence,
          last_progress_at: w.last_progress_at,
          last_progress_type: w.last_progress_type,
          updated_at: w.updated_at
        });
      }
    });
    return map;
  }, [woDispatchData]);

  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const [currentPage, setCurrentPage] = useState(1);
  const [sortAgeOrder, setSortAgeOrder] = useState(null);
  const [sortPartnerWoOrder, setSortPartnerWoOrder] = useState(null);

  // Handler terpusat saat tab filter status diklik:
  // Mereset page dan sub-filter secara synchronous dalam 1 render pass (mencegah double-render & lag)
  const handleSelectStatusFilter = (statusKey) => {
    const isActive = filterStatus && filterStatus.length === 1 && filterStatus[0] === statusKey;
    const newFilter = isActive ? [] : [statusKey];
    setFilterStatus(newFilter);
    setTempFilterStatus(newFilter);
    setCurrentPage(1);
    setOpenKendalaId(null);
    if (!newFilter.includes('READY TO DISMANTLE')) {
      setDismantleWoFilter('ALL');
    }
    if (!newFilter.includes('DISMANTLED')) {
      setDismantledBastFilter('ALL');
    }
    if (!newFilter.includes('KENDALA')) {
      setKendalaPartnerFilter('ALL');
    }
    if (!newFilter.includes('SUSPEND')) {
      setSuspendFollowUpFilter('ALL');
    }
  };

  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [isStationDropdownOpen, setIsStationDropdownOpen] = useState(false);
  const [isStatusDropdownOpen, setIsStatusDropdownOpen] = useState(false);
  const [isSalesDropdownOpen, setIsSalesDropdownOpen] = useState(false);
  const [isPaketDropdownOpen, setIsPaketDropdownOpen] = useState(false);
  const [isDateTypeDropdownOpen, setIsDateTypeDropdownOpen] = useState(false);

  const [filterStation, setFilterStation] = useState(initialStationFilter);
  const [filterSales, setFilterSales] = useState([]);
  const [filterPaket, setFilterPaket] = useState('');
  const [filterStatus, setFilterStatus] = useState(initialStatusFilter ? [initialStatusFilter] : []);
  const [dismantleWoFilter, setDismantleWoFilter] = useState('ALL'); // 'ALL' | 'WITH_WO' | 'WITHOUT_WO'
  const [dismantledBastFilter, setDismantledBastFilter] = useState('ALL'); // 'ALL' | 'BAST_DONE' | 'BAST_PENDING'
  const [kendalaPartnerFilter, setKendalaPartnerFilter] = useState('ALL'); // 'ALL' | 'NEED_APK_CANCEL' | 'APK_CANCELED' | 'CANCELED' | 'NOT_CANCELED'
  const [cancelWoTargets, setCancelWoTargets] = useState([]);
  const [suspendFollowUpFilter, setSuspendFollowUpFilter] = useState('ALL'); // 'ALL' | 'FOLLOWED_UP' | 'NOT_FOLLOWED_UP'
  const [copiedSuspendId, setCopiedSuspendId] = useState(null);
  const [copiedFieldKey, setCopiedFieldKey] = useState(null);
  const handleCopyCellValue = (text, key) => {
    if (!text || text === '-') return;
    try {
      navigator.clipboard.writeText(String(text));
      setCopiedFieldKey(key);
      setTimeout(() => setCopiedFieldKey(prev => prev === key ? null : prev), 1500);
    } catch (_e) {}
  };
  const renderCopyBtn = (text, key, label = 'Salin') => {
    if (!text || text === '-') return null;
    const isCopied = copiedFieldKey === key;
    return (
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); handleCopyCellValue(text, key); }}
        className={`inline-flex items-center justify-center p-0.5 rounded transition-colors shrink-0 cursor-pointer ${isCopied ? 'text-emerald-600' : 'text-slate-300 hover:text-blue-600'}`}
        title={isCopied ? 'Tersalin!' : `${label}: ${text}`}
      >
        <Icon name={isCopied ? 'check' : 'copy'} size={11} />
      </button>
    );
  };
  const [copiedDismantleId, setCopiedDismantleId] = useState(null);
  const [selectedBroadcastItem, setSelectedBroadcastItem] = useState(null);
  const [suspendBroadcastFilter, setSuspendBroadcastFilter] = useState('ALL');
  const [dismantleBroadcastFilter, setDismantleBroadcastFilter] = useState('ALL');
  const [isSyncingBroadcast, setIsSyncingBroadcast] = useState(false);
  const [broadcastSyncTime, setBroadcastSyncTime] = useState(null);
  const [broadcastVersion, setBroadcastVersion] = useState(0);
  const [waitingActivityMap, setWaitingActivityMap] = useState(() => new Map());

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

  const triggerBroadcastSync = async (force = false) => {
    setIsSyncingBroadcast(true);
    try {
      const res = await fetchBroadcastData({ force });
      if (res?.success) {
        setBroadcastSyncTime(new Date());
        setBroadcastVersion(v => v + 1);
      }
    } catch (err) {
      console.warn('Sync broadcast error:', err);
    } finally {
      setIsSyncingBroadcast(false);
    }
  };

  useEffect(() => {
    triggerBroadcastSync(false);
  }, []);

  const handleCopyDismantleReminder = (item) => {
    if (!item) return;
    const idPel = item.idPelanggan || item.id_pelanggan || '-';
    const namaPel = item.namaPelanggan || item.nama_pelanggan || 'Pelanggan';

    const hours = new Date().getHours();
    let salam = 'Selamat Malam';
    if (hours >= 4 && hours < 11) {
      salam = 'Selamat Pagi';
    } else if (hours >= 11 && hours < 15) {
      salam = 'Selamat Siang';
    } else if (hours >= 15 && hours < 18) {
      salam = 'Selamat Sore';
    }

    const text = `${salam} Bapak/Ibu *${namaPel}*,\n\nKami dari tim Customer Care Starlite by Desnarum ingin mengonfirmasi terkait status layanan internet Bapak/Ibu:\n• *ID Pelanggan:* ${idPel}\n• *Nama Pelanggan:* ${namaPel}\n• *Status Layanan:* Ready To Dismantle\n\nSaat ini akses Internet Starlite dinonaktifkan karena masa aktif berlangganan telah berakhir.\n\nApabila Bapak/Ibu masih ingin menikmati layanan internet kembali, Bapak/Ibu bisa melakukan perpanjangan paket / pembayaran langganan melalui tautan berikut:\nhttps://starliteindonesia.com/payment-billing\natau bisa juga langsung via aplikasi Starlite.\n\nNamun, jika memang sudah tidak ingin lanjut berlangganan, bisakah kami bantu jadwalkan untuk penarikan perangkatnya? Mohon infokan hari dan waktu yang sesuai ya.\n\nTerima kasih atas perhatian dan kerjasamanya. 🙏`;

    try {
      if (navigator && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => {
          setCopiedDismantleId(idPel);
          setTimeout(() => setCopiedDismantleId(null), 2000);
        }).catch(() => {
          const ta = document.createElement('textarea');
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          setCopiedDismantleId(idPel);
          setTimeout(() => setCopiedDismantleId(null), 2000);
        });
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopiedDismantleId(idPel);
        setTimeout(() => setCopiedDismantleId(null), 2000);
      }
    } catch (e) {
      console.warn('Copy dismantle reminder error:', e);
    }
  };

  const handleCopySuspendReminder = (item) => {
    if (!item) return;
    const idPel = item.idPelanggan || item.id_pelanggan || '-';
    const namaPel = item.namaPelanggan || item.nama_pelanggan || 'Pelanggan';

    const hours = new Date().getHours();
    let salam = 'Selamat Malam';
    if (hours >= 4 && hours < 11) {
      salam = 'Selamat Pagi';
    } else if (hours >= 11 && hours < 15) {
      salam = 'Selamat Siang';
    } else if (hours >= 15 && hours < 18) {
      salam = 'Selamat Sore';
    }

    const text = `${salam} Bapak/Ibu *${namaPel}*,\n\nKami dari tim Customer Care Starlite by Desnarum ingin menginformasikan terkait layanan internet Bapak/Ibu:\n• *ID Pelanggan:* ${idPel}\n• *Nama Pelanggan:* ${namaPel}\n• *Status Layanan:* Isolir (Suspend)\n\nSaat ini akses Internet Starlite dinonaktifkan karena masa aktif berlangganan telah berakhir. Agar dapat menikmati layanan internet kembali, Bapak/Ibu bisa segera melakukan perpanjangan paket / pembayaran langganan.\n\nPembayaran dapat dilakukan melalui tautan berikut:\nhttps://starliteindonesia.com/payment-billing\natau bisa juga langsung via aplikasi Starlite.\n\nJika ada kendala terkait pembayaran mohon bisa diinfokan, kami dengan senang hati siap membantu.\n\nTerima kasih atas perhatian dan kerjasamanya. 🙏`;

    try {
      if (navigator && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => {
          setCopiedSuspendId(idPel);
          setTimeout(() => setCopiedSuspendId(null), 2000);
        }).catch(() => {
          const ta = document.createElement('textarea');
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          setCopiedSuspendId(idPel);
          setTimeout(() => setCopiedSuspendId(null), 2000);
        });
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopiedSuspendId(idPel);
        setTimeout(() => setCopiedSuspendId(null), 2000);
      }
    } catch (e) {
      console.warn('Copy reminder error:', e);
    }
  };
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [filterDateType, setFilterDateType] = useState('AUTO'); // 'AUTO' | 'AKTIVASI' | 'REGISTRASI' | 'IKR' | 'DISMANTLE'

  const [tempFilterStation, setTempFilterStation] = useState('');
  const [tempFilterSales, setTempFilterSales] = useState([]);
  const [tempFilterPaket, setTempFilterPaket] = useState('');
  const [tempFilterStatus, setTempFilterStatus] = useState([]);
  const [tempFilterStartDate, setTempFilterStartDate] = useState('');
  const [tempFilterEndDate, setTempFilterEndDate] = useState('');
  const [tempFilterDateType, setTempFilterDateType] = useState('AUTO');

  const [actionModal, setActionModal] = useState({ type: null, data: null, initialTask: null });
  const [openKendalaId, setOpenKendalaId] = useState(null);

  const [selectedIds, setSelectedIds] = useState([]);
  const [showMassUpdate, setShowMassUpdate] = useState(false);
  const [showMassDelete, setShowMassDelete] = useState(false); // STATE BARU UNTUK MODAL HAPUS
  const [isQuickScanOpen, setIsQuickScanOpen] = useState(false);
  const [selectedCustomerForCoverage, setSelectedCustomerForCoverage] = useState(null); // POPUP CEK COVERAGE DARI LIST

  const ITEMS_PER_PAGE = 15;

  const statusOptions = [
    { val: '', label: 'Semua Status' },
    { val: 'AKTIF', label: 'Aktif' },
    { val: 'SUSPEND', label: 'Suspend' },
    { val: 'READY TO DISMANTLE', label: 'Ready To Dismantle' },
    { val: 'DISMANTLED', label: 'Dismantled' },
    { val: 'WAITING', label: 'Waiting' },
    { val: 'PENDING', label: 'Pending' },
    { val: 'KENDALA', label: 'Kendala' }
  ];

  const dateTypeOptions = [
    { val: 'AUTO', label: 'Otomatis Sesuai Status' },
    { val: 'AKTIVASI', label: 'Tanggal Aktivasi' },
    { val: 'REGISTRASI', label: 'Tanggal Registrasi' },
    { val: 'IKR', label: 'Tanggal IKR' },
    { val: 'DISMANTLE', label: 'Tanggal Dismantle' }
  ];

  const [isSyncingDismantle, setIsSyncingDismantle] = useState(false);
  const [dismantleSyncTime, setDismantleSyncTime] = useState(null);
  const lastDismantleSyncRef = useRef(0);

  const triggerDismantleSync = async (force = false) => {
    const now = Date.now();
    // Throttle: lewati jika baru saja disinkronkan kurang dari 90 detik lalu, kecuali ditekan manual (force = true)
    if (!force && now - lastDismantleSyncRef.current < 90000) {
      return;
    }
    if (isSyncingDismantle) return;

    try {
      setIsSyncingDismantle(true);
      lastDismantleSyncRef.current = now;

      const res = await syncDismantlingFast({
        pelangganList: pelangganData || []
      });

      if (res && res.success && Array.isArray(res.dismantlingList)) {
        const activeDismantleIds = new Set(res.dismantlingList.map(c => String(c.id_pelanggan || '').trim().toUpperCase()));
        const existingLocalMap = new Map();
        (pelangganData || []).forEach(p => {
          const pId = String(p.idPelanggan || '').trim().toUpperCase();
          if (pId) existingLocalMap.set(pId, p);
        });

        const updatedItems = res.dismantlingList
          .filter(c => {
            const local = existingLocalMap.get(String(c.id_pelanggan || '').trim().toUpperCase());
            if (!local) return true;
            const curStat = String(local.statusAktivasi || local.aktivasi || '').trim().toUpperCase();
            const hasFotoDis = Boolean(local.fotoDismantle && String(local.fotoDismantle).trim() && String(local.fotoDismantle).trim() !== '-');
            return curStat !== 'DISMANTLED' && !hasFotoDis;
          })
          .map(c => ({
            idPelanggan: c.id_pelanggan,
            statusAktivasi: 'Ready To Dismantle',
            aktivasi: 'Ready To Dismantle',
            woDismantle: c.wo_dismantle || c.reason_dismantle,
            telatBayarHari: c.telat_bayar_hari,
            tanggalBerakhir: c.tanggal_berakhir
          }));

        // Reset wo_dismantle yang sudah hilang dari API Partner, namun JANGAN pernah menyentuh pelanggan yang SUDAH DISMANTLED atau AKTIF
        const staleItems = (pelangganData || []).filter(p => {
          const curStat = String(p.statusAktivasi || p.aktivasi || '').trim().toUpperCase();
          const hasFotoDis = Boolean(p.fotoDismantle && String(p.fotoDismantle).trim() && String(p.fotoDismantle).trim() !== '-');
          if (curStat === 'DISMANTLED' || curStat === 'SUDAH' || curStat === 'AKTIF' || hasFotoDis) {
            return false;
          }
          const isDismantling = curStat === 'DISMANTLING' ||
            Boolean(p.woDismantle) || String(p.reasonDismantle || '').includes('[WO DISMANTLE]');
          const pId = String(p.idPelanggan || '').trim().toUpperCase();
          return isDismantling && !activeDismantleIds.has(pId);
        }).map(p => ({
          idPelanggan: p.idPelanggan,
          statusAktivasi: 'Ready To Dismantle',
          aktivasi: 'Ready To Dismantle',
          woDismantle: null,
          reasonDismantle: (p.reasonDismantle || '').replace(/\[WO DISMANTLE\][^\n]*/g, '').trim()
        }));

        if (onLocalPelangganUpdate && (updatedItems.length > 0 || staleItems.length > 0)) {
          onLocalPelangganUpdate([...updatedItems, ...staleItems]);
        }

        // Sinkronkan pembersihan wo_dismantle ke Supabase jika ada pelanggan yang sudah selesai/tidak lagi berstatus dismantling di API
        if (staleItems.length > 0) {
          try {
            const staleIds = staleItems.map(s => s.idPelanggan);
            await supabase.from('data_pelanggan').update({
              wo_dismantle: null
            }).in('id_pelanggan', staleIds);
          } catch (staleErr) {
            console.warn('[RESET STALE WO DISMANTLE SUPABASE ERROR]:', staleErr);
          }
        }

        setDismantleSyncTime(new Date());
      }
    } catch (err) {
      console.warn('[AUTO SYNC DISMANTLE ERROR]:', err);
    } finally {
      setIsSyncingDismantle(false);
    }
  };

  const [isSyncingCancel, setIsSyncingCancel] = useState(false);
  const [cancelSyncTime, setCancelSyncTime] = useState(null);
  const lastCancelSyncRef = useRef(0);

  const [isSyncingBastDismantled, setIsSyncingBastDismantled] = useState(false);
  const [bastDismantledSyncTime, setBastDismantledSyncTime] = useState(null);

  const triggerBastDismantledSync = async () => {
    if (isSyncingBastDismantled) return;

    try {
      setIsSyncingBastDismantled(true);

      const res = await syncBastDismantledFast({
        pelangganList: pelangganData || []
      });

      if (res && res.success) {
        if (Array.isArray(res.updates) && res.updates.length > 0 && onLocalPelangganUpdate) {
          onLocalPelangganUpdate(res.updates);
        }
        setBastDismantledSyncTime(new Date());
      }
    } catch (err) {
      console.warn('[MANUAL SYNC BAST DISMANTLED ERROR]:', err);
    } finally {
      setIsSyncingBastDismantled(false);
    }
  };

  const triggerCancelSync = async (force = false) => {
    const now = Date.now();
    if (!force && now - lastCancelSyncRef.current < 90000) {
      return;
    }
    if (isSyncingCancel) return;

    try {
      setIsSyncingCancel(true);
      lastCancelSyncRef.current = now;

      const res = await syncCanceledCustomersFast({
        pelangganList: pelangganData || [],
        forceFullScan: force
      });

      if (res && res.success && Array.isArray(res.canceledIds) && res.canceledIds.length > 0) {
        const canceledSet = new Set(res.canceledIds.map(id => String(id).toUpperCase().trim()));

        // Cari semua pelanggan di data lokal yang tercatat batal di Starlite namun statusPartner-nya belum 'cancel'
        const itemsToUpdateLocally = (pelangganData || [])
          .filter(p => {
            const pId = String(p.idPelanggan || p.id_pelanggan || '').toUpperCase().trim();
            return canceledSet.has(pId) && String(p.statusPartner || '').toLowerCase() !== 'cancel';
          })
          .map(p => ({
            ...p,
            idPelanggan: p.idPelanggan || p.id_pelanggan,
            statusPartner: 'cancel'
          }));

        if (itemsToUpdateLocally.length > 0 && onLocalPelangganUpdate) {
          onLocalPelangganUpdate(itemsToUpdateLocally);
        }
        setCancelSyncTime(new Date());
      }
    } catch (err) {
      console.warn('[AUTO SYNC CANCEL ERROR]:', err);
    } finally {
      setIsSyncingCancel(false);
    }
  };

  const [isSyncingSuspend, setIsSyncingSuspend] = useState(false);
  const [suspendSyncTime, setSuspendSyncTime] = useState(null);
  const lastSuspendSyncRef = useRef(0);

  const triggerSuspendSync = async (force = false) => {
    const now = Date.now();
    if (!force && now - lastSuspendSyncRef.current < 90000) {
      return;
    }
    if (isSyncingSuspend) return;

    try {
      setIsSyncingSuspend(true);
      lastSuspendSyncRef.current = now;

      const res = await syncSuspendCustomersFast({
        pelangganList: pelangganData || []
      });

      if (res && res.success) {
        const localUpdates = [];

        // 1. Data yang aktif suspend + catatan follow up Vendor Management
        (res.suspendList || []).forEach(item => {
          const upd = {
            idPelanggan: item.id_pelanggan,
            statusAktivasi: 'Suspend',
            aktivasi: 'Suspend',
            telatBayarHari: item.telat_bayar_hari
          };
          if (item.catatan_suspend !== undefined) {
            upd.catatanSuspend = item.catatan_suspend;
            upd.catatan_suspend = item.catatan_suspend;
          }
          if (item.reporter_suspend !== undefined) {
            upd.reporterSuspend = item.reporter_suspend;
            upd.reporter_suspend = item.reporter_suspend;
          }
          if (item.tanggal_suspend !== undefined) {
            upd.tanggalSuspend = item.tanggal_suspend;
            upd.tanggal_suspend = item.tanggal_suspend;
          }
          localUpdates.push(upd);
        });

        // 2. Data yang kembali aktif (lunas)
        // History reminder dihapus agar data lurus
        (res.reactivatedList || []).forEach(item => {
          localUpdates.push({
            idPelanggan: item.id_pelanggan,
            statusAktivasi: 'Sudah',
            aktivasi: 'Sudah',
            statusIkr: 'Sudah',
            ikr: 'Sudah',
            telatBayarHari: 0,
            catatanSuspend: '',
            reporterSuspend: '',
            tanggalSuspend: '',
            catatan_suspend: null,
            reporter_suspend: null,
            tanggal_suspend: null
          });
        });

        if (localUpdates.length > 0 && onLocalPelangganUpdate) {
          onLocalPelangganUpdate(localUpdates);
        }

        setSuspendSyncTime(new Date());
      }
    } catch (err) {
      console.warn('[AUTO SYNC SUSPEND ERROR]:', err);
    } finally {
      setIsSyncingSuspend(false);
    }
  };

  // Sinkronisasi status/stasiun awal jika dipicu dari navigasi luar
  useEffect(() => {
    if (initialStatusFilter) {
      setFilterStatus([initialStatusFilter]);
      setTempFilterStatus([initialStatusFilter]);
      setCurrentPage(1);
    }
  }, [initialStatusFilter]);

  useEffect(() => {
    if (initialStationFilter !== undefined && initialStationFilter !== '') {
      setFilterStation(initialStationFilter);
      setTempFilterStation(initialStationFilter);
      setCurrentPage(1);
    }
  }, [initialStationFilter]);

  useEffect(() => {
    if (!isFilterModalOpen) {
      setIsStationDropdownOpen(false);
      setIsStatusDropdownOpen(false);
      setIsSalesDropdownOpen(false);
      setIsPaketDropdownOpen(false);
    }
  }, [isFilterModalOpen]);

  // =========================================================================
  // HIGH-PERFORMANCE DATA PIPELINE (60 FPS OPTIMIZATION FOR 12,000+ CUSTOMERS)
  // =========================================================================

  // 1. One-time indexing per pelangganData update. Menghindari ratusan ribu string allocation di render loop.
  const indexedPelangganData = useMemo(() => {
    if (!pelangganData || !Array.isArray(pelangganData)) return [];

    return pelangganData.map(item => {
      const rawIkr = String(item.ikr || item.statusIkr || '').trim().toLowerCase();
      const rawAktivasi = String(item.aktivasi || item.statusAktivasi || '').trim().toLowerCase();
      const globalStat = String(getGlobalStatusStr(item)).toUpperCase();

      let finalStatus = 'WAITING';
      if (globalStat.includes('KENDALA')) finalStatus = 'KENDALA';
      else if (rawAktivasi === 'pending' || globalStat === 'PENDING') finalStatus = 'PENDING';
      else if (rawAktivasi === 'sudah' || rawAktivasi === 'aktif') finalStatus = 'AKTIF';
      else if (rawAktivasi === 'ready to dismantle' || rawAktivasi === 'dismantling' || globalStat === 'READY TO DISMANTLE') finalStatus = 'READY TO DISMANTLE';
      else if (rawAktivasi === 'dismantled' || rawAktivasi === 'dismantle' || globalStat === 'DISMANTLED') finalStatus = 'DISMANTLED';
      else if (rawAktivasi === 'suspend') finalStatus = 'SUSPEND';
      else if (rawAktivasi === 'kendala') finalStatus = 'KENDALA';
      else if (rawIkr === 'sudah') finalStatus = 'SUDAH IKR';
      else if (rawIkr === 'belum' || rawIkr === '') finalStatus = 'WAITING';
      else finalStatus = globalStat;

      const stasiunNorm = String(item.stasiun || '').toLowerCase().trim();
      const salesNorm = String(item.namaSales || '').toLowerCase().trim();
      const paketNorm = String(item.namaPaket || '').toLowerCase().trim();
      const custPhone = item.nomorHp || item.telepon || item.nomor_hp || item.kontak || item.noHp || '';
      const cleanPhoneDigits = String(custPhone || '').replace(/\D/g, '');
      const phoneAlt = cleanPhoneDigits.startsWith('62')
        ? `0${cleanPhoneDigits.slice(2)}`
        : (cleanPhoneDigits.startsWith('0') ? `62${cleanPhoneDigits.slice(1)}` : '');
      const searchDigits = `${cleanPhoneDigits} ${phoneAlt}`.trim();
      const searchStr = `${item.idPelanggan || ''} ${item.namaPelanggan || ''} ${item.alamat || ''} ${custPhone} ${searchDigits} ${item.catatan || ''} ${item.catatanWaiting || ''} ${item.catatanPending || ''}`.toLowerCase();

      return {
        ...item,
        _finalStatus: finalStatus,
        _isWaiting: finalStatus.includes('WAITING') && (rawIkr === 'belum' || rawIkr === '' || rawIkr !== 'sudah'),
        _stasiunNorm: stasiunNorm,
        _salesNorm: salesNorm,
        _paketNorm: paketNorm,
        _searchStr: searchStr,
        _searchDigits: searchDigits,
        _custPhone: custPhone
      };
    });
  }, [pelangganData]);

  // 2. Daftar stasiun unik
  const uniqueStations = useMemo(() => {
    if (!indexedPelangganData || indexedPelangganData.length === 0) return [];
    const stationSet = new Set();
    for (let i = 0; i < indexedPelangganData.length; i++) {
      const st = indexedPelangganData[i].stasiun;
      if (st) {
        const proper = String(st).charAt(0).toUpperCase() + String(st).slice(1).toLowerCase();
        stationSet.add(proper);
      }
    }
    return Array.from(stationSet).sort();
  }, [indexedPelangganData]);

  // 3. List sales berdasarkan stasiun terpilih di modal filter
  const availableSalesOptions = useMemo(() => {
    if (!indexedPelangganData || indexedPelangganData.length === 0) return [];
    const targetSt = tempFilterStation ? String(tempFilterStation).toLowerCase().trim() : '';
    const salesSet = new Set();
    for (let i = 0; i < indexedPelangganData.length; i++) {
      const item = indexedPelangganData[i];
      if (targetSt && item._stasiunNorm !== targetSt) continue;
      const s = String(item.namaSales || '').trim();
      if (s && s !== '-') salesSet.add(s);
    }
    return Array.from(salesSet).sort((a, b) => {
      if (a === 'Daftar Mandiri') return 1;
      if (b === 'Daftar Mandiri') return -1;
      return a.localeCompare(b);
    });
  }, [indexedPelangganData, tempFilterStation]);

  // 3b. List nama paket unik
  const uniquePakets = useMemo(() => {
    if (!indexedPelangganData || indexedPelangganData.length === 0) return [];
    const paketSet = new Set();
    let hasEmptyPaket = false;
    for (let i = 0; i < indexedPelangganData.length; i++) {
      const p = String(indexedPelangganData[i].namaPaket || '').trim();
      if (p) paketSet.add(p);
      else hasEmptyPaket = true;
    }
    const sorted = Array.from(paketSet).sort((a, b) => a.localeCompare(b));
    if (hasEmptyPaket) sorted.push('Tanpa Paket');
    return sorted;
  }, [indexedPelangganData]);

  // 4. Perhitungan Seluruh Metrik Status & Sub-kategori dalam SATU SINGLE PASS (Menggantikan 4 loop terpisah)
  const allCounts = useMemo(() => {
    const summary = { WAITING: 0, PENDING: 0, AKTIF: 0, SUSPEND: 0, 'READY TO DISMANTLE': 0, DISMANTLED: 0, KENDALA: 0 };
    const dismantle = { all: 0, withWo: 0, withoutWo: 0 };
    const dismantledBast = { all: 0, bastDone: 0, bastPending: 0 };
    const kendala = { all: 0, needApkCancel: 0, apkCanceled: 0, canceled: 0, notCanceled: 0 };
    const suspend = { all: 0, followedUp: 0, notFollowedUp: 0 };

    if (!indexedPelangganData || indexedPelangganData.length === 0) {
      return { summary, dismantle, kendala, suspend };
    }

    const normStation = filterStation ? String(filterStation).toLowerCase().trim() : '';
    const normSalesSet = filterSales && filterSales.length > 0 ? new Set(filterSales.map(s => String(s).toLowerCase().trim()).filter(Boolean)) : null;
    const normPaket = filterPaket ? String(filterPaket).toLowerCase().trim() : '';
    const hasDateFilter = Boolean(filterStartDate || filterEndDate);

    for (let i = 0; i < indexedPelangganData.length; i++) {
      const item = indexedPelangganData[i];
      if (normStation && item._stasiunNorm !== normStation) continue;
      if (normSalesSet && !normSalesSet.has(item._salesNorm)) continue;
      if (normPaket) {
        if (normPaket === 'tanpa paket') {
          if (item._paketNorm) continue;
        } else if (item._paketNorm !== normPaket) {
          continue;
        }
      }

      const finalStatus = item._finalStatus;

      // Evaluasi filter tanggal jika aktif
      if (hasDateFilter) {
        let targetDateStr = '';
        if (filterDateType === 'AKTIVASI') {
          targetDateStr = standardizeDate(item.tglAktivasi || item.timestampAktivasi || item.tglIkr);
        } else if (filterDateType === 'REGISTRASI') {
          targetDateStr = standardizeDate(item.tanggalRegistrasi || item.createdAt);
        } else if (filterDateType === 'IKR') {
          targetDateStr = standardizeDate(item.tglIkr);
        } else if (filterDateType === 'DISMANTLE') {
          targetDateStr = standardizeDate(item.tanggalDismantle);
        } else {
          if (finalStatus.includes('AKTIF') || finalStatus.includes('DONE')) {
            targetDateStr = standardizeDate(item.tglAktivasi || item.timestampAktivasi || item.tglIkr);
          } else if (finalStatus === 'DISMANTLED') {
            targetDateStr = standardizeDate(item.tanggalDismantle) || standardizeDate(item.tglAktivasi);
          } else if (finalStatus === 'WAITING' || finalStatus === 'KENDALA' || finalStatus === 'PENDING') {
            targetDateStr = standardizeDate(item.tanggalRegistrasi || item.createdAt || item.tanggalKendala);
          } else {
            targetDateStr = standardizeDate(item.tglAktivasi || item.tanggalRegistrasi || item.createdAt);
          }
        }
        if (!targetDateStr) continue;
        if (filterStartDate && targetDateStr < filterStartDate) continue;
        if (filterEndDate && targetDateStr > filterEndDate) continue;
      }

      // Summary counts
      if (summary[finalStatus] !== undefined) {
        summary[finalStatus]++;
      }

      // Sub-kategori Dismantle
      if (finalStatus === 'READY TO DISMANTLE') {
        dismantle.all++;
        const wo = getWoDismantleInfo(item);
        if (wo?.hasWo) dismantle.withWo++;
        else dismantle.withoutWo++;
      }

      // Sub-kategori BAST Dismantled (Sudah BAST vs Belum BAST di Web Partner Starlite)
      if (finalStatus === 'DISMANTLED') {
        dismantledBast.all++;
        const spLow = String(item.statusPartner || '').toLowerCase();
        if (spLow.includes('sudah diambil')) dismantledBast.bastDone++;
        else dismantledBast.bastPending++;
      }

      // Sub-kategori Kendala
      if (finalStatus === 'KENDALA') {
        kendala.all++;
        const sp = String(item.statusPartner || '').toLowerCase();
        if (sp === 'cancel' || sp === 'dibatalkan') {
          kendala.canceled++;
        } else {
          kendala.notCanceled++;
          if (sp.includes('sudah cancel apk') || sp.includes('sudah cancel ikr kit')) kendala.apkCanceled++;
          else if (sp.includes('penugasan ikr') || sp.includes('proses wo')) kendala.needApkCancel++;
        }
      }

      // Sub-kategori Suspend
      if (finalStatus === 'SUSPEND') {
        suspend.all++;
        const { note } = extractSuspendData(item);
        const hasFu = Boolean(note) && note !== 'Belum ada catatan reminder' && String(note).trim() !== '';
        if (hasFu) suspend.followedUp++;
        else suspend.notFollowedUp++;
      }
    }

    return { summary, dismantle, dismantledBast, kendala, suspend };
  }, [indexedPelangganData, filterStation, filterSales, filterPaket, filterStartDate, filterEndDate, filterDateType]);

  const summaryCounts = allCounts.summary;
  const dismantleCounts = allCounts.dismantle;
  const dismantledBastCounts = allCounts.dismantledBast;
  const kendalaCounts = allCounts.kendala;
  const suspendCounts = allCounts.suspend;

  // 5. Metrik broadcast CS Pusat (Dihitung hanya ketika tab Suspend atau Dismantle aktif)
  const suspendBroadcastCounts = useMemo(() => {
    const res = { all: 0, broadcasted: 0, notBroadcasted: 0, lanjut: 0, bayar: 0, tidak: 0, norespon: 0 };
    if (!indexedPelangganData || !filterStatus?.includes('SUSPEND')) return res;

    const normStation = filterStation ? String(filterStation).toLowerCase().trim() : '';
    const normSalesSet = filterSales && filterSales.length > 0 ? new Set(filterSales.map(s => String(s).toLowerCase().trim()).filter(Boolean)) : null;

    for (let i = 0; i < indexedPelangganData.length; i++) {
      const item = indexedPelangganData[i];
      if (item._finalStatus !== 'SUSPEND') continue;
      if (normStation && item._stasiunNorm !== normStation) continue;
      if (normSalesSet && !normSalesSet.has(item._salesNorm)) continue;

      res.all++;
      const bc = getCustomerBroadcastSummary(item._custPhone);
      if (bc?.isBroadcasted) {
        res.broadcasted++;
        if (bc.outcome === 'lanjut') res.lanjut++;
        else if (bc.outcome === 'bayar') res.bayar++;
        else if (bc.outcome === 'tidak') res.tidak++;
        else if (bc.outcome === 'norespon') res.norespon++;
      } else {
        res.notBroadcasted++;
      }
    }
    return res;
  }, [indexedPelangganData, filterStation, filterSales, filterStatus, broadcastVersion]);

  const dismantleBroadcastCounts = useMemo(() => {
    const res = { all: 0, broadcasted: 0, notBroadcasted: 0, lanjut: 0, bayar: 0, tidak: 0, norespon: 0 };
    if (!indexedPelangganData || !filterStatus?.includes('READY TO DISMANTLE')) return res;

    const normStation = filterStation ? String(filterStation).toLowerCase().trim() : '';
    const normSalesSet = filterSales && filterSales.length > 0 ? new Set(filterSales.map(s => String(s).toLowerCase().trim()).filter(Boolean)) : null;

    for (let i = 0; i < indexedPelangganData.length; i++) {
      const item = indexedPelangganData[i];
      if (item._finalStatus !== 'READY TO DISMANTLE') continue;
      if (normStation && item._stasiunNorm !== normStation) continue;
      if (normSalesSet && !normSalesSet.has(item._salesNorm)) continue;

      res.all++;
      const bc = getCustomerBroadcastSummary(item._custPhone);
      if (bc?.isBroadcasted) {
        res.broadcasted++;
        if (bc.outcome === 'lanjut') res.lanjut++;
        else if (bc.outcome === 'bayar') res.bayar++;
        else if (bc.outcome === 'tidak') res.tidak++;
        else if (bc.outcome === 'norespon') res.norespon++;
      } else {
        res.notBroadcasted++;
      }
    }
    return res;
  }, [indexedPelangganData, filterStation, filterSales, filterStatus, broadcastVersion]);

  // 6. FILTERING SUPER CEPAT: Status-First early exit & precalculated properties
  const filteredData = useMemo(() => {
    if (!indexedPelangganData || indexedPelangganData.length === 0) return [];

    const normStation = filterStation ? String(filterStation).toLowerCase().trim() : '';
    const normSalesSet = filterSales && filterSales.length > 0 ? new Set(filterSales.map(s => String(s).toLowerCase().trim()).filter(Boolean)) : null;
    const normPaket = filterPaket ? String(filterPaket).toLowerCase().trim() : '';
    const cleanSearch = (deferredSearchTerm || '').toLowerCase().trim();
    const cleanSearchDigits = cleanSearch && /^[\d\s+\-()]+$/.test(cleanSearch) ? cleanSearch.replace(/\D/g, '') : '';
    const hasStatusFilter = Boolean(filterStatus && filterStatus.length > 0);
    const targetStatus = hasStatusFilter ? filterStatus[0] : null;
    const hasDateFilter = Boolean(filterStartDate || filterEndDate);

    const filtered = [];

    for (let i = 0; i < indexedPelangganData.length; i++) {
      const item = indexedPelangganData[i];
      const finalStatus = item._finalStatus;

      // 1. STATUS FILTER (Paling selektif: dievaluasi pertama agar 90-99% data non-cocok langsung di-skip)
      if (hasStatusFilter) {
        let matchStatus = false;
        if (targetStatus === 'AKTIF') {
          matchStatus = finalStatus.includes('AKTIF') || finalStatus.includes('DONE');
        } else if (targetStatus === 'PENDING') {
          matchStatus = finalStatus === 'PENDING';
        } else if (targetStatus === 'KENDALA') {
          if (finalStatus === 'KENDALA') {
            if (kendalaPartnerFilter === 'NEED_APK_CANCEL') {
              const sp = String(item.statusPartner || '').toLowerCase();
              matchStatus = sp.includes('penugasan ikr') || sp.includes('proses wo');
            } else if (kendalaPartnerFilter === 'APK_CANCELED') {
              const sp = String(item.statusPartner || '').toLowerCase();
              matchStatus = sp.includes('sudah cancel apk') || sp.includes('sudah cancel ikr kit');
            } else if (kendalaPartnerFilter === 'CANCELED') {
              const sp = String(item.statusPartner || '').toLowerCase();
              matchStatus = sp === 'cancel' || sp === 'dibatalkan';
            } else if (kendalaPartnerFilter === 'NOT_CANCELED') {
              const sp = String(item.statusPartner || '').toLowerCase();
              matchStatus = sp !== 'cancel' && sp !== 'dibatalkan';
            } else {
              matchStatus = true;
            }
          }
        } else if (targetStatus === 'READY TO DISMANTLE') {
          if (finalStatus === 'READY TO DISMANTLE') {
            if (dismantleWoFilter === 'WITH_WO') {
              const wo = getWoDismantleInfo(item);
              matchStatus = Boolean(wo?.hasWo);
            } else if (dismantleWoFilter === 'WITHOUT_WO') {
              const wo = getWoDismantleInfo(item);
              matchStatus = !Boolean(wo?.hasWo);
            } else if (dismantleWoFilter === 'WITH_BROADCAST') {
              const bc = getCustomerBroadcastSummary(item._custPhone);
              matchStatus = Boolean(bc?.isBroadcasted);
            } else {
              matchStatus = true;
            }
          }
        } else if (targetStatus === 'DISMANTLED') {
          if (finalStatus === 'DISMANTLED') {
            const spLow = String(item.statusPartner || '').toLowerCase();
            if (dismantledBastFilter === 'BAST_DONE') {
              matchStatus = spLow.includes('sudah diambil');
            } else if (dismantledBastFilter === 'BAST_PENDING') {
              matchStatus = !spLow.includes('sudah diambil');
            } else {
              matchStatus = true;
            }
          }
        } else if (targetStatus === 'SUSPEND') {
          if (finalStatus === 'SUSPEND') {
            if (suspendFollowUpFilter === 'FOLLOWED_UP') {
              const { note } = extractSuspendData(item);
              matchStatus = Boolean(note) && note !== 'Belum ada catatan reminder' && String(note).trim() !== '';
            } else if (suspendFollowUpFilter === 'NOT_FOLLOWED_UP') {
              const { note } = extractSuspendData(item);
              matchStatus = !(Boolean(note) && note !== 'Belum ada catatan reminder' && String(note).trim() !== '');
            } else if (suspendFollowUpFilter === 'WITH_BROADCAST') {
              const bc = getCustomerBroadcastSummary(item._custPhone);
              matchStatus = Boolean(bc?.isBroadcasted);
            } else {
              matchStatus = true;
            }
          }
        } else if (targetStatus === 'WAITING') {
          matchStatus = item._isWaiting;
        } else {
          matchStatus = filterStatus.includes(finalStatus);
        }

        if (!matchStatus) continue;
      }

      // 2. STATION FILTER (O(1) comparison)
      if (normStation && item._stasiunNorm !== normStation) continue;

      // 3. SALES FILTER (O(1) comparison)
      if (normSalesSet && !normSalesSet.has(item._salesNorm)) continue;

      // 3b. PAKET FILTER
      if (normPaket) {
        if (normPaket === 'tanpa paket') {
          if (item._paketNorm) continue;
        } else if (item._paketNorm !== normPaket) {
          continue;
        }
      }

      // 4. SEARCH FILTER (Hanya diproses jika pengguna mengetik pencarian, mendukung ID, Nama, Alamat, & No. HP)
      if (cleanSearch) {
        const matchText = item._searchStr.includes(cleanSearch);
        const matchDigits = cleanSearchDigits && item._searchDigits && item._searchDigits.includes(cleanSearchDigits);
        if (!matchText && !matchDigits) continue;
      }

      // 5. DATE RANGE FILTER
      if (hasDateFilter) {
        let targetDateStr = '';
        if (filterDateType === 'AKTIVASI') {
          targetDateStr = standardizeDate(item.tglAktivasi || item.timestampAktivasi || item.tglIkr);
        } else if (filterDateType === 'REGISTRASI') {
          targetDateStr = standardizeDate(item.tanggalRegistrasi || item.createdAt);
        } else if (filterDateType === 'IKR') {
          targetDateStr = standardizeDate(item.tglIkr);
        } else if (filterDateType === 'DISMANTLE') {
          targetDateStr = standardizeDate(item.tanggalDismantle);
        } else {
          if (finalStatus.includes('AKTIF') || finalStatus.includes('DONE')) {
            targetDateStr = standardizeDate(item.tglAktivasi || item.timestampAktivasi || item.tglIkr);
          } else if (finalStatus === 'DISMANTLED') {
            targetDateStr = standardizeDate(item.tanggalDismantle) || standardizeDate(item.tglAktivasi);
          } else if (finalStatus === 'WAITING' || finalStatus === 'KENDALA' || finalStatus === 'PENDING') {
            targetDateStr = standardizeDate(item.tanggalRegistrasi || item.createdAt || item.tanggalKendala);
          } else {
            targetDateStr = standardizeDate(item.tglAktivasi || item.tanggalRegistrasi || item.createdAt);
          }
        }

        if (!targetDateStr) continue;
        if (filterStartDate && targetDateStr < filterStartDate) continue;
        if (filterEndDate && targetDateStr > filterEndDate) continue;
      }

      filtered.push(item);
    }

    // 6. SORTING INSTAN (Pre-compute metric per baris hasil filter agar tidak lambat)
    if (sortAgeOrder && filtered.length > 0) {
      const parseDateToTimestamp = (raw) => {
        if (!raw) return null;
        let str = String(raw).trim();
        if (!str || str === '-' || str.toLowerCase() === 'null') return null;

        const isoM = str.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[T,\s]+(\d{1,2})[:.](\d{1,2})(?:[:.](\d{1,2}))?)?/);
        if (isoM) {
          const year = parseInt(isoM[1], 10);
          const month = parseInt(isoM[2], 10) - 1;
          const day = parseInt(isoM[3], 10);
          const hour = parseInt(isoM[4] || 0, 10);
          const min = parseInt(isoM[5] || 0, 10);
          const sec = parseInt(isoM[6] || 0, 10);
          const d = new Date(year, month, day, hour, min, sec);
          if (!isNaN(d.getTime())) return d.getTime();
        }

        const m = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})(?:[,\s]+(\d{1,2})[:.](\d{1,2})(?:[:.](\d{1,2}))?)?/);
        if (m) {
          const day = parseInt(m[1], 10);
          const month = parseInt(m[2], 10) - 1;
          let year = parseInt(m[3], 10);
          if (year < 100) year += 2000;
          const hour = parseInt(m[4] || 0, 10);
          const min = parseInt(m[5] || 0, 10);
          const sec = parseInt(m[6] || 0, 10);
          const d = new Date(year, month, day, hour, min, sec);
          if (!isNaN(d.getTime())) return d.getTime();
        }

        const std = standardizeDate(str);
        if (std) {
          const d = new Date(std);
          if (!isNaN(d.getTime())) return d.getTime();
        }

        const d = new Date(str);
        if (!isNaN(d.getTime())) return d.getTime();
        return null;
      };

      const STATUS_ORDER = {
        'WAITING': 1,
        'PENDING': 2,
        'KENDALA': 3,
        'AKTIF': 4,
        'SUSPEND': 5,
        'READY TO DISMANTLE': 6,
        'DISMANTLED': 7
      };

      const getSortMetric = (item) => {
        const st = item._finalStatus;
        if (st === 'AKTIF') {
          return parseDateToTimestamp(item.tglAktivasi || item.timestampAktivasi || item.tglIkr);
        }
        if (st === 'DISMANTLED') {
          return parseDateToTimestamp(item.tanggalDismantle);
        }
        if (st === 'SUSPEND' || st === 'READY TO DISMANTLE') {
          if (item.telatBayarHari !== null && item.telatBayarHari !== undefined && !isNaN(Number(item.telatBayarHari))) {
            return Number(item.telatBayarHari);
          }
          if (item.tanggalBerakhir) {
            const stdDate = standardizeDate(item.tanggalBerakhir);
            if (stdDate) {
              const expDate = new Date(stdDate);
              if (!isNaN(expDate.getTime())) {
                const today = new Date();
                const todayZero = new Date(today.getFullYear(), today.getMonth(), today.getDate());
                const expDateZero = new Date(expDate.getFullYear(), expDate.getMonth(), expDate.getDate());
                return Math.floor((todayZero - expDateZero) / (1000 * 60 * 60 * 24));
              }
            }
          }
          return null;
        }
        if (st === 'WAITING' || st === 'KENDALA' || st === 'PENDING') {
          const rawReg = item.tanggalRegistrasi;
          const regTs = parseDateToTimestamp(rawReg);
          if (regTs !== null) {
            return Date.now() - regTs;
          }
          if (rawReg) {
            const stdDate = standardizeDate(rawReg);
            if (stdDate) {
              const regDate = new Date(stdDate);
              if (!isNaN(regDate.getTime())) {
                return Date.now() - regDate.getTime();
              }
            }
          }
          return null;
        }
        return null;
      };

      const sortMetrics = new Map();
      for (let i = 0; i < filtered.length; i++) {
        sortMetrics.set(filtered[i], getSortMetric(filtered[i]));
      }

      filtered.sort((a, b) => {
        const statusA = a._finalStatus;
        const statusB = b._finalStatus;

        if (statusA !== statusB) {
          const orderA = STATUS_ORDER[statusA] || 99;
          const orderB = STATUS_ORDER[statusB] || 99;
          return sortAgeOrder === 'asc' ? orderA - orderB : orderB - orderA;
        }

        const valA = sortMetrics.get(a);
        const valB = sortMetrics.get(b);

        if (valA === null && valB !== null) return 1;
        if (valB === null && valA !== null) return -1;
        if (valA === null && valB === null) return 0;

        return sortAgeOrder === 'desc' ? valB - valA : valA - valB;
      });
    } else if (sortPartnerWoOrder && filtered.length > 0) {
      const getPartnerWoRank = (item) => {
        const spLower = String(item.statusPartner || '').trim().toLowerCase();
        const payLower = String(item.statusPembayaran || '').trim().toLowerCase();
        if (spLower.includes('proses wo')) return 1;
        if (spLower.includes('penugasan')) return 2;
        if (
          spLower.includes('menunggu pembayaran') ||
          payLower.includes('menunggu pembayaran') ||
          payLower === 'waiting-first-payment'
        ) {
          return 3;
        }
        if (spLower.includes('menunggu jadwal')) return 4;
        if (spLower === 'cancel' || spLower === 'dibatalkan') return 6;
        if (spLower) return 5;
        return 7;
      };

      const rankMap = new Map();
      for (let i = 0; i < filtered.length; i++) {
        rankMap.set(filtered[i], getPartnerWoRank(filtered[i]));
      }

      filtered.sort((a, b) => {
        const rankA = rankMap.get(a);
        const rankB = rankMap.get(b);
        if (rankA === 7 && rankB !== 7) return 1;
        if (rankB === 7 && rankA !== 7) return -1;
        return sortPartnerWoOrder === 'asc' ? rankA - rankB : rankB - rankA;
      });
    }

    return filtered;
  }, [indexedPelangganData, deferredSearchTerm, filterStation, filterSales, filterPaket, filterStatus, sortAgeOrder, sortPartnerWoOrder, dismantleWoFilter, dismantledBastFilter, kendalaPartnerFilter, suspendFollowUpFilter, suspendBroadcastFilter, dismantleBroadcastFilter, broadcastVersion, filterStartDate, filterEndDate, filterDateType]);

  const colorStyles = {
    amber: { active: 'bg-amber-600 border-amber-600 text-white', inactive: 'bg-white border-slate-200 text-slate-700 hover:border-amber-300 hover:bg-amber-50/70', iconActive: 'bg-white/20 text-white', iconInactive: 'bg-amber-100 text-amber-700' },
    blue: { active: 'bg-blue-600 border-blue-600 text-white', inactive: 'bg-white border-slate-200 text-slate-700 hover:border-blue-300 hover:bg-blue-50/70', iconActive: 'bg-white/20 text-white', iconInactive: 'bg-blue-100 text-blue-700' },
    emerald: { active: 'bg-emerald-600 border-emerald-600 text-white', inactive: 'bg-white border-slate-200 text-slate-700 hover:border-emerald-300 hover:bg-emerald-50/70', iconActive: 'bg-white/20 text-white', iconInactive: 'bg-emerald-100 text-emerald-700' },
    orange: { active: 'bg-orange-600 border-orange-600 text-white', inactive: 'bg-white border-slate-200 text-slate-700 hover:border-orange-300 hover:bg-orange-50/70', iconActive: 'bg-white/20 text-white', iconInactive: 'bg-orange-100 text-orange-700' },
    purple: { active: 'bg-purple-600 border-purple-600 text-white', inactive: 'bg-white border-slate-200 text-slate-700 hover:border-purple-300 hover:bg-purple-50/70', iconActive: 'bg-white/20 text-white', iconInactive: 'bg-purple-100 text-purple-700' },
    brown: { active: 'bg-amber-800 border-amber-800 text-white', inactive: 'bg-white border-slate-200 text-slate-700 hover:border-amber-800/30 hover:bg-amber-900/5', iconActive: 'bg-white/20 text-white', iconInactive: 'bg-amber-900/10 text-amber-800' },
    slate: { active: 'bg-slate-700 border-slate-700 text-white', inactive: 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50', iconActive: 'bg-white/20 text-white', iconInactive: 'bg-slate-100 text-slate-700' },
    rose: { active: 'bg-rose-600 border-rose-600 text-white', inactive: 'bg-white border-slate-200 text-slate-700 hover:border-rose-300 hover:bg-rose-50/70', iconActive: 'bg-white/20 text-white', iconInactive: 'bg-rose-100 text-rose-700' }
  };

  const totalPages = Math.ceil(filteredData.length / ITEMS_PER_PAGE);
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const endIndex = startIndex + ITEMS_PER_PAGE;
  const currentData = filteredData.slice(startIndex, endIndex);

  // Pre-index ODP & port terpakai untuk indikator status coverage cepat (radius default 150m)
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

  // Hitung status coverage hanya untuk 15 baris yang sedang tampil (super cepat <1ms)
  const coverageStatusById = useMemo(() => {
    const map = new Map();
    if (parsedOdpsForCoverage.length === 0 || currentData.length === 0) return map;
    const R = 6371e3;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const calcDist = (lat1, lon1, lat2, lon2) => {
      const dLat = toRad(lat2 - lat1);
      const dLon = toRad(lon2 - lon1);
      const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    };

    for (let idx = 0; idx < currentData.length; idx++) {
      const item = currentData[idx];
      const key = item.idPelanggan || idx;
      let lat = parseFloat(String(item.latitude || '').trim().replace(',', '.'));
      let lng = parseFloat(String(item.longitude || '').trim().replace(',', '.'));
      if (lat > 0 && lng < 0) { const t = lat; lat = lng; lng = t; }
      if (isNaN(lat) || isNaN(lng) || (lat === 0 && lng === 0) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
        continue;
      }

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
  }, [currentData, parsedOdpsForCoverage]);

  const activeFilterCount = (filterStation ? 1 : 0) + (filterSales && filterSales.length > 0 ? 1 : 0) + (filterPaket ? 1 : 0) + (filterStatus && filterStatus.length > 0 ? 1 : 0) + (filterStartDate || filterEndDate ? 1 : 0);
  const isWaitingFilterActive = Boolean(
    Array.isArray(filterStatus) &&
    filterStatus.length === 1 &&
    filterStatus[0] === 'WAITING'
  );

  const handleSelectAllOnPage = (e) => {
    if (e.target.checked) {
      const pageIds = currentData.map(item => item.idPelanggan).filter(Boolean);
      const newIds = [...new Set([...selectedIds, ...pageIds])];
      setSelectedIds(newIds);
    } else {
      const pageIds = currentData.map(item => item.idPelanggan);
      setSelectedIds(selectedIds.filter(id => !pageIds.includes(id)));
    }
  };

  const handleSelectRow = (id, isChecked) => {
    if (isChecked) {
      setSelectedIds([...selectedIds, id]);
    } else {
      setSelectedIds(selectedIds.filter(itemId => itemId !== id));
    }
  };

  const isAllPageSelected = currentData.length > 0 && currentData.every(item => selectedIds.includes(item.idPelanggan));

  const [isExporting, setIsExporting] = useState(false);

  // FUNGSI EKSPOR EXCEL DINAMIS
  const handleExportExcel = (customRows = null, customLabel = '') => {
    const rowsToExport = customRows || filteredData;
    if (!rowsToExport || rowsToExport.length === 0) {
      alert("Tidak ada data pelanggan yang cocok untuk diekspor.");
      return;
    }

    setIsExporting(true);
    setTimeout(() => {
      try {
        // Bangun ODP Lookup Map yang mendukung normalisasi alphanumeric, cleanOdpStr, dan pemisahan koma/garis miring
        const odpMap = new Map();
        if (odpData && odpData.length > 0) {
          for (let i = 0; i < odpData.length; i++) {
            const o = odpData[i];
            if (!o) continue;
            const targets = [o.label, o.nama_odp, o.namaOdp, o.kodeOdp, o.kode_odp];
            targets.forEach(t => {
              if (!t) return;
              String(t).split(/[,/]/).forEach(p => {
                const k = String(p).replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
                if (k && !odpMap.has(k)) odpMap.set(k, o);
                const kn = cleanOdpStr(p).replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
                if (kn && !odpMap.has(kn)) odpMap.set(kn, o);
              });
              const fullK = String(t).replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
              if (fullK && !odpMap.has(fullK)) odpMap.set(fullK, o);
              const fullKn = cleanOdpStr(t).replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
              if (fullKn && !odpMap.has(fullKn)) odpMap.set(fullKn, o);
            });
          }
        }

        // Ambil data PO Release (dari props poReleaseData atau cache)
        const activePoList = (poReleaseData && poReleaseData.length > 0)
          ? poReleaseData
          : (getCachedData('otas_po_release_cache') || getCachedData('otas_detail_po_cache') || []);

        const cleanTahapStr = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

        // Helper untuk mencocokkan tahap pembangunan dengan Nomor PO Release
        const resolveNomorPo = (item, tahapVal) => {
          // 1. Jika pelanggan sudah memiliki data no_po_release langsung
          const directCustPo = item.no_po_release || item.noPoRelease || item.noPo;
          if (directCustPo && String(directCustPo).trim()) {
            return String(directCustPo).trim();
          }

          const targetTahap = tahapVal || item.tahapPembangunan || item.tahap_pembangunan || item.tahap || '';
          if (!targetTahap || targetTahap === '-') return '-';

          const cleanT = cleanTahapStr(targetTahap);
          const cleanTNoHp = cleanTahapStr(String(targetTahap).replace(/hp/gi, ''));
          let targetSt = String(item.stasiun || '').toLowerCase().trim();
          if (targetSt === 'tawang') targetSt = 'semarang tawang';

          // Filter PO berdasarkan stasiun pelanggan (jika stasiun terisi)
          const stationPos = targetSt ? activePoList.filter(p => {
            let pSt = String(p.stasiun || '').toLowerCase().trim();
            if (pSt === 'tawang') pSt = 'semarang tawang';
            return pSt === targetSt || targetSt.includes(pSt) || pSt.includes(targetSt);
          }) : activePoList;

          // 1. Pencocokan langsung (exact/normalized) di dalam stasiun
          let matched = stationPos.find(p => {
            const pTahap = p.tahapPembangunan || p.tahap_pembangunan || '';
            const pClean = cleanTahapStr(pTahap);
            const pCleanNoHp = cleanTahapStr(String(pTahap).replace(/hp/gi, ''));
            return pClean === cleanT || pCleanNoHp === cleanTNoHp || pClean === cleanTNoHp || pCleanNoHp === cleanT;
          });

          // 2. Pencocokan langsung (exact/normalized) di seluruh data PO jika stasiun tidak ketemu
          if (!matched) {
            matched = activePoList.find(p => {
              const pTahap = p.tahapPembangunan || p.tahap_pembangunan || '';
              const pClean = cleanTahapStr(pTahap);
              const pCleanNoHp = cleanTahapStr(String(pTahap).replace(/hp/gi, ''));
              return pClean === cleanT || pCleanNoHp === cleanTNoHp || pClean === cleanTNoHp || pCleanNoHp === cleanT;
            });
          }

          // 3. Pencocokan cerdas berdasarkan angka, segmen, dan alias tahap stasiun
          if (!matched && stationPos.length > 0) {
            const isInner = cleanT.includes('innercity') || cleanT.includes('inner city');
            const isPerc = cleanT.includes('percepatan') && !isInner;
            const filteredBySeg = stationPos.filter(p => {
              const seg = String(p.segmen || p.tahapPembangunan || p.tahap_pembangunan || '').toLowerCase();
              if (isInner) return seg.includes('innercity') || seg.includes('inner city');
              if (isPerc) return seg.includes('percepatan');
              return !seg.includes('percepatan') && !seg.includes('innercity');
            });

            const cand = filteredBySeg.length > 0 ? filteredBySeg : stationPos;

            // Ekstrak angka dari nama tahap (misal: 1024 dari 'Percepatan Brumbung 1024', 1152 dari 'Expand Reguler 1152HP', 585 dari '585-Handover')
            const numMatch = targetTahap.match(/\d+/);
            const num = numMatch ? numMatch[0] : '';
            if (num) {
              matched = cand.find(p => cleanTahapStr(p.tahapPembangunan || p.tahap_pembangunan || '').includes(num));
            }

            // Aturan alias khusus per stasiun
            if (!matched) {
              if (targetSt.includes('sulur')) {
                if (cleanT.includes('544')) matched = cand.find(p => cleanTahapStr(p.tahapPembangunan || p.tahap_pembangunan || '') === 'reguler512');
                else if (cleanT.includes('608')) matched = cand.find(p => cleanTahapStr(p.tahapPembangunan || p.tahap_pembangunan || '') === 'reguler512a');
              } else if (targetSt.includes('wadu')) {
                if (cleanT.includes('regulera') || cleanT.includes('regulerb')) matched = cand.find(p => cleanTahapStr(p.tahapPembangunan || p.tahap_pembangunan || '') === 'reguler512a');
                else if (cleanT.includes('regulerc')) matched = cand.find(p => cleanTahapStr(p.tahapPembangunan || p.tahap_pembangunan || '') === 'reguler512b');
              } else if (targetSt.includes('kalibodri')) {
                if (cleanT.includes('kjn') || cleanT.includes('1552')) matched = cand.find(p => cleanTahapStr(p.tahapPembangunan || p.tahap_pembangunan || '').includes('1552'));
                else if (cleanT.includes('duit') || cleanT.includes('512')) matched = cand.find(p => cleanTahapStr(p.tahapPembangunan || p.tahap_pembangunan || '').includes('512'));
              } else if (targetSt.includes('weleri')) {
                if (cleanT.includes('585')) matched = cand.find(p => cleanTahapStr(p.tahapPembangunan || p.tahap_pembangunan || '').includes('585'));
                else if (cleanT.includes('512')) matched = cand.find(p => cleanTahapStr(p.tahapPembangunan || p.tahap_pembangunan || '').includes('512'));
              } else if (targetSt.includes('randublatung')) {
                matched = cand.find(p => cleanTahapStr(p.tahapPembangunan || p.tahap_pembangunan || '').includes('512'));
              }
            }

            // Fallback fase generik Tahap 1, 2, 3, 4
            if (!matched) {
              if (cleanT.includes('tahap1')) {
                matched = cand.find(p => {
                  const pC = cleanTahapStr(p.tahapPembangunan || p.tahap_pembangunan || '');
                  return (pC.includes('512') && !pC.includes('512a') && !pC.includes('512b') && !pC.includes('512c')) || pC.includes('tahap1');
                }) || cand[0];
              } else if (cleanT.includes('tahap2') || cleanT.includes('regulera')) {
                matched = cand.find(p => {
                  const pC = cleanTahapStr(p.tahapPembangunan || p.tahap_pembangunan || '');
                  return pC.includes('512a') || pC.includes('tahap2') || pC.includes('a');
                });
              } else if (cleanT.includes('tahap3') || cleanT.includes('regulerb')) {
                matched = cand.find(p => {
                  const pC = cleanTahapStr(p.tahapPembangunan || p.tahap_pembangunan || '');
                  return pC.includes('512b') || pC.includes('tahap3') || pC.includes('b');
                });
              } else if (cleanT.includes('tahap4') || cleanT.includes('regulerc')) {
                matched = cand.find(p => {
                  const pC = cleanTahapStr(p.tahapPembangunan || p.tahap_pembangunan || '');
                  return pC.includes('512c') || pC.includes('tahap4') || pC.includes('c');
                });
              }
            }

            // Jika hanya ada 1 PO pada segmen tersebut di stasiun
            if (!matched && cand.length === 1) {
              matched = cand[0];
            }
          }

          if (matched) {
            return matched.noPoRelease || matched.no_po_release || '-';
          }
          return '-';
        };

        // Cek apakah dataset yang diekspor adalah khusus Pelanggan Aktif
        const isExportAktifOnly = (filterStatus && filterStatus.length > 0 && filterStatus.every(s => String(s).toUpperCase() === 'AKTIF' || String(s).toLowerCase() === 'sudah')) ||
          String(customLabel || '').toLowerCase().includes('aktif') ||
          (rowsToExport.length > 0 && rowsToExport.every(item => {
            const rawA = String(item.aktivasi || item.statusAktivasi || '').trim().toLowerCase();
            const g = String(getGlobalStatusStr(item)).toUpperCase();
            return rawA === 'sudah' || rawA === 'aktif' || rawA.includes('aktif') || g === 'AKTIF' || g.includes('AKTIF') || g.includes('DONE');
          }));

        // Deteksi apakah ada catatan pending, waiting, kendala, atau dismantle yang relevan di data yang diekspor
        const hasPendingData = !isExportAktifOnly && rowsToExport.some(item => {
          const g = String(getGlobalStatusStr(item)).toUpperCase();
          return g === 'PENDING' || Boolean(item.catatanPending);
        });

        const hasWaitingData = !isExportAktifOnly && rowsToExport.some(item => {
          const g = String(getGlobalStatusStr(item)).toUpperCase();
          return g === 'WAITING' || Boolean(item.catatanWaiting);
        });

        const hasKendalaData = !isExportAktifOnly && rowsToExport.some(item => {
          const g = String(getGlobalStatusStr(item)).toUpperCase();
          return g.includes('KENDALA') || Boolean(item.issueKendala);
        });

        const hasDismantleData = !isExportAktifOnly && rowsToExport.some(item => {
          const rawA = String(item.aktivasi || item.statusAktivasi || '').trim().toLowerCase();
          const g = String(getGlobalStatusStr(item)).toUpperCase();
          return rawA.includes('dismantle') || g.includes('DISMANTLE') || Boolean(item.woDismantle) || Boolean(item.reasonDismantle);
        });

        const exportRows = rowsToExport.map((item, index) => {
          const rawAktivasi = String(item.aktivasi || item.statusAktivasi || '').trim().toLowerCase();
          const globalStat = String(getGlobalStatusStr(item)).toUpperCase();
          let displayStatusStr = 'WAITING';
          if (globalStat.includes('KENDALA')) displayStatusStr = 'KENDALA';
          else if (rawAktivasi === 'pending' || globalStat === 'PENDING') displayStatusStr = 'PENDING';
          else if (rawAktivasi === 'sudah' || rawAktivasi === 'aktif' || globalStat === 'AKTIF') displayStatusStr = 'AKTIF';
          else if (rawAktivasi === 'ready to dismantle' || globalStat === 'READY TO DISMANTLE') displayStatusStr = 'READY TO DISMANTLE';
          else if (rawAktivasi === 'dismantled' || rawAktivasi === 'dismantle' || globalStat === 'DISMANTLED') displayStatusStr = 'DISMANTLED';
          else if (rawAktivasi === 'suspend' || globalStat === 'SUSPEND') displayStatusStr = 'SUSPEND';
          else if (rawAktivasi === 'kendala') displayStatusStr = 'KENDALA';
          else displayStatusStr = getGlobalStatusStr(item);

          const rawOdpStr = String(item.odpAktual || item.odp || item.kodeOdp || '').trim();
          let tahapOdp = '';
          if (rawOdpStr && odpMap.size > 0) {
            const cleanKey = rawOdpStr.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
            const normalizedKey = cleanOdpStr(rawOdpStr).replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
            const matched = odpMap.get(cleanKey) || odpMap.get(normalizedKey);
            if (matched && (matched.tahapPembangunan || matched.tahap_pembangunan)) {
              tahapOdp = matched.tahapPembangunan || matched.tahap_pembangunan;
            }
          }
          if (!tahapOdp) {
            tahapOdp = item.tahapPembangunan || item.tahap_pembangunan || item.tahap || '';
          }

          const nomorPo = resolveNomorPo(item, tahapOdp);

          const rawTglAktivasi = item.tglAktivasi || item.tanggalAktivasi || item.timestampAktivasi || item.tgl_aktivasi || item.tanggal_aktivasi || '';
          let tglAktivasiFormatted = '';
          if (rawTglAktivasi) {
            tglAktivasiFormatted = formatDateDisplay(rawTglAktivasi) || String(rawTglAktivasi).substring(0, 10);
          }

          const row = {
            'No': index + 1,
            'ID Pelanggan': item.idPelanggan || '',
            'Nama Pelanggan': item.namaPelanggan || '',
            'Nomor HP': item.nomorHp ? String(item.nomorHp) : '',
            'Alamat': item.alamat || '',
            'Catatan': item.catatan || '',
            'Stasiun': toProperCase(item.stasiun) || '',
            'ODP': item.odpAktual || item.odp || '',
            'Port ODP': (item.portOdp !== undefined && item.portOdp !== null) ? String(item.portOdp) : '',
            'Tahap Pembangunan': tahapOdp || '-',
            'Nomor PO': nomorPo || '-',
            'Status IKR': item.ikr || item.statusIkr || 'Belum',
            'IKR Partner': item.ikrPartner || item.ikr_partner || '-',
            'Nama Sales': item.namaSales || item.nama_sales || '-',
            'Status Aktivasi': displayStatusStr,
            'Tanggal Aktivasi': tglAktivasiFormatted || '-'
          };

          if (hasPendingData) {
            row['Catatan Pending'] = displayStatusStr === 'PENDING' ? (item.catatanPending || item.issueKendala || '') : (item.catatanPending || '');
          }

          if (hasWaitingData) {
            row['Catatan Waiting'] = displayStatusStr === 'WAITING' ? (item.catatanWaiting || item.catatan || '') : (item.catatanWaiting || '');
          }

          if (hasKendalaData) {
            row['Issue Kendala'] = (displayStatusStr === 'PENDING' || displayStatusStr === 'WAITING') ? '' : (item.issueKendala || '');
          }

          row['Telat Bayar (Hari)'] = (item.telatBayarHari !== null && item.telatBayarHari !== undefined && !isNaN(Number(item.telatBayarHari))) ? Number(item.telatBayarHari) : '';
          row['Tanggal Exp / Berakhir'] = getExpDateDisplay(item);

          if (hasDismantleData) {
            row['WO Dismantle'] = item.woDismantle || '';
            row['Alasan Dismantle'] = item.reasonDismantle || '';
          }

          return row;
        });

        const ws = XLSX.utils.json_to_sheet(exportRows);

        const colWidths = [
          { wch: 6 },  // No
          { wch: 15 }, // ID Pelanggan
          { wch: 28 }, // Nama Pelanggan
          { wch: 18 }, // Nomor HP
          { wch: 40 }, // Alamat
          { wch: 22 }, // Catatan
          { wch: 16 }, // Stasiun
          { wch: 24 }, // ODP
          { wch: 10 }, // Port ODP
          { wch: 22 }, // Tahap Pembangunan
          { wch: 25 }, // Nomor PO
          { wch: 13 }, // Status IKR
          { wch: 24 }, // IKR Partner
          { wch: 20 }, // Nama Sales
          { wch: 22 }, // Status Aktivasi
          { wch: 18 }  // Tanggal Aktivasi
        ];

        if (hasPendingData) {
          colWidths.push({ wch: 25 }); // Catatan Pending
        }
        if (hasKendalaData) {
          colWidths.push({ wch: 25 }); // Issue Kendala
        }

        colWidths.push({ wch: 18 }); // Telat Bayar (Hari)
        colWidths.push({ wch: 24 }); // Tanggal Exp / Berakhir

        if (hasDismantleData) {
          colWidths.push({ wch: 35 }); // WO Dismantle
          colWidths.push({ wch: 30 }); // Alasan Dismantle
        }

        ws['!cols'] = colWidths;

        // Format styling header (Warna Biru Muda)
        if (ws['!ref']) {
          const range = XLSX.utils.decode_range(ws['!ref']);
          for (let C = range.s.c; C <= range.e.c; ++C) {
            const cellAddress = XLSX.utils.encode_cell({ r: 0, c: C });
            if (!ws[cellAddress]) continue;
            ws[cellAddress].s = {
              fill: {
                fgColor: { rgb: "BFDBFE" } // Biru muda lembut (Tailwind Blue-200 / Sky Blue)
              },
              font: {
                name: "Calibri",
                sz: 11,
                bold: true,
                color: { rgb: "1E3A8A" } // Biru tua kontras dan jelas dibaca
              },
              alignment: {
                vertical: "center",
                horizontal: "center",
                wrapText: true
              },
              border: {
                top: { style: "thin", color: { rgb: "93C5FD" } },
                bottom: { style: "medium", color: { rgb: "3B82F6" } },
                left: { style: "thin", color: { rgb: "BFDBFE" } },
                right: { style: "thin", color: { rgb: "BFDBFE" } }
              }
            };
          }
          ws['!rows'] = [{ hpt: 26 }];
        }

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Data Pelanggan");

        let nameParts = ['Data_Pelanggan'];
        if (customLabel) {
          nameParts.push(customLabel);
        } else {
          if (filterStation) nameParts.push(String(filterStation).trim().replace(/\s+/g, '_'));
          if (filterSales && filterSales.length > 0) nameParts.push(filterSales.map(s => String(s).trim().replace(/\s+/g, '_')).join('_'));
          if (filterStatus && filterStatus.length > 0) nameParts.push(filterStatus.join('_').replace(/\s+/g, '-'));
          if (filterStartDate || filterEndDate) nameParts.push(`${filterStartDate || 'Awal'}_sd_${filterEndDate || 'Akhir'}`);
          if (searchTerm) nameParts.push('Search');
          if (!filterStation && (!filterSales || filterSales.length === 0) && (!filterStatus || filterStatus.length === 0) && !filterStartDate && !filterEndDate && !searchTerm) {
            nameParts = ['Data_Semua_Pelanggan'];
          }
        }
        const todayStr = new Date().toISOString().substring(0, 10);
        nameParts.push(todayStr);
        const fileName = `${nameParts.join('_')}.xlsx`;

        // Generate file binary dan freeze baris 1 (Header)
        const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        let finalBuffer = wbout;
        try {
          const unzipped = fflate.unzipSync(new Uint8Array(wbout));
          for (const path in unzipped) {
            if (path.startsWith('xl/worksheets/sheet')) {
              let xml = fflate.strFromU8(unzipped[path]);
              xml = xml.replace(
                /<sheetViews><sheetView workbookViewId="0"\/>/g,
                '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView>'
              );
              unzipped[path] = fflate.strToU8(xml);
            }
          }
          finalBuffer = fflate.zipSync(unzipped);
        } catch (freezeErr) {
          console.warn("Freeze header warning, using standard buffer:", freezeErr);
        }

        const blob = new Blob([finalBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const downloadUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(downloadUrl);
      } catch (err) {
        console.error("Gagal ekspor excel:", err);
        alert("Terjadi kesalahan saat mengekspor data: " + err.message);
      } finally {
        setIsExporting(false);
      }
    }, 50);
  };

  return (
    <div className="w-full h-full flex flex-col page-enter relative min-h-0 md:px-2 pb-2">

      {isFilterModalOpen && (
        <div className="fixed inset-0 z-40" onClick={() => setIsFilterModalOpen(false)}></div>
      )}

      {woDispatchLoadError && (
        <div role="status" className="mb-3 px-3 py-2 border border-amber-200 bg-amber-50 rounded-lg text-xs text-amber-800">
          Data WO gagal disegarkan. Informasi terakhir tetap ditampilkan; progres terbaru belum dapat dipastikan.
        </div>
      )}

      {/* SUMMARY CARDS */}
      <div className="flex overflow-x-auto no-scrollbar sm:grid sm:grid-cols-4 lg:grid-cols-7 gap-2 sm:gap-3.5 mb-2 sm:mb-4 shrink-0">
        {isPageLoading ? (
          Array.from({ length: 7 }).map((_, i) => (
            <div
              key={i}
              className="shrink-0 min-w-[106px] sm:min-w-0 sm:w-full px-2.5 sm:px-4 py-2 sm:py-3 min-h-[48px] sm:min-h-0 rounded-xl sm:rounded-2xl border border-slate-200/80 bg-white flex flex-col justify-between animate-pulse"
            >
              <div className="flex items-center justify-between mb-1 sm:mb-1.5">
                <div className="w-5 h-5 sm:w-8 sm:h-8 rounded-md sm:rounded-xl bg-slate-200/70"></div>
                <div className="h-4 sm:h-6 w-8 sm:w-12 bg-slate-200/80 rounded-md"></div>
              </div>
              <div className="h-2 sm:h-2.5 w-12 sm:w-16 bg-slate-200/60 rounded mt-1"></div>
            </div>
          ))
        ) : (
          [
            { label: 'WAITING', key: 'WAITING', icon: 'clock', color: 'amber' },
            { label: 'PENDING', key: 'PENDING', icon: 'hourglass', color: 'blue' },
            { label: 'AKTIF', key: 'AKTIF', icon: 'check-circle', color: 'emerald' },
            { label: 'KENDALA', key: 'KENDALA', icon: 'alert-triangle', color: 'rose' },
            { label: 'SUSPEND', key: 'SUSPEND', icon: 'pause-circle', color: 'orange' },
            { label: 'DISMANTLE', key: 'READY TO DISMANTLE', icon: 'alert-circle', color: 'brown' },
            { label: 'DISMANTLED', key: 'DISMANTLED', icon: 'x-circle', color: 'slate' }
          ].map((c, i) => {
            const count = summaryCounts[c.key] || 0;
            const isActive = filterStatus && filterStatus.includes(c.key);
            const activeClass = isActive ? colorStyles[c.color].active : colorStyles[c.color].inactive;
            const iconClass = isActive ? colorStyles[c.color].iconActive : colorStyles[c.color].iconInactive;

            return (
              <button
                type="button"
                key={c.key}
                aria-pressed={isActive}
                onClick={() => handleSelectStatusFilter(c.key)}
                className={`shrink-0 min-w-[106px] sm:min-w-0 sm:w-full text-left px-2.5 sm:px-4 py-2 sm:py-3 min-h-[52px] sm:min-h-0 rounded-xl sm:rounded-2xl cursor-pointer transition-all active:scale-[0.98] border flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 ${activeClass}`}
              >
                <div className="flex items-center justify-between gap-1.5 mb-1.5">
                  <div className={`w-6 h-6 sm:w-8 sm:h-8 rounded-md sm:rounded-lg flex items-center justify-center shrink-0 ${iconClass}`}>
                    <Icon name={c.icon} size={13} className="sm:w-[15px] sm:h-[15px]" />
                  </div>
                  <div className={`text-sm sm:text-xl font-black tabular-nums leading-none ${isActive ? 'text-white' : 'text-slate-800'}`}>
                    {count}
                  </div>
                </div>
                <div className={`text-[10px] font-bold uppercase tracking-wider truncate w-full ${isActive ? 'text-white/95' : 'text-slate-500'}`}>
                  {c.label}
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* FILTER CEPAT HELPDESK UNTUK PELANGGAN ISOLIR (SUSPEND) */}
      {filterStatus && filterStatus.includes('SUSPEND') && (
        <div className="bg-gradient-to-r from-orange-500/10 via-orange-50 to-amber-50 border border-orange-300/80 rounded-xl p-2.5 sm:p-3 mb-2.5 sm:mb-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 shadow-xs animate-fade shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-orange-500 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Icon name="pause-circle" size={14} className="text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs sm:text-sm font-black text-orange-950 leading-tight">
                  Status Partner : Pelanggan Isolir (Suspend)
                </h4>
                {isSyncingSuspend ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-orange-900 bg-orange-100/90 px-2 py-0.5 rounded-md border border-orange-300/80 animate-pulse">
                    <Icon name="refresh-cw" size={10} className="animate-spin text-orange-700" />
                    Menyinkronkan API Partner...
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-orange-900 bg-orange-100/90 px-2 py-0.5 rounded-md border border-orange-300/80">
                    <span className="w-1.5 h-1.5 rounded-full bg-orange-600"></span>
                    <span>Sudah Follow Up: {suspendCounts.followedUp}</span>
                  </span>
                )}
              </div>
              <p className="text-[10px] sm:text-xs text-orange-800/80 mt-0.5">
                Monitoring pelanggan isolir berdasarkan status follow up di database OpsTracker.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 w-full sm:w-auto flex-wrap">
            <button
              type="button"
              onClick={() => setSuspendFollowUpFilter('ALL')}
              className={`h-8 px-3 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 cursor-pointer ${suspendFollowUpFilter === 'ALL'
                ? 'bg-orange-600 text-white shadow-xs'
                : 'bg-white text-slate-700 border border-orange-200 hover:bg-orange-50'}`}
            >
              <span>Semua</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold leading-none ${suspendFollowUpFilter === 'ALL' ? 'bg-orange-700 text-white' : 'bg-slate-100 text-slate-600'}`}>
                {suspendCounts.all}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSuspendFollowUpFilter('FOLLOWED_UP')}
              className={`h-8 px-3 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 cursor-pointer ${suspendFollowUpFilter === 'FOLLOWED_UP'
                ? 'bg-orange-600 text-white shadow-xs'
                : 'bg-white text-orange-950 border border-orange-300 hover:bg-orange-100/50'}`}
              title="Pelanggan isolir yang sudah di-follow up / memiliki catatan reminder"
            >
              <span>Sudah Follow Up</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold leading-none ${suspendFollowUpFilter === 'FOLLOWED_UP' ? 'bg-orange-700 text-white' : 'bg-orange-100 text-orange-800'}`}>
                {suspendCounts.followedUp}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSuspendFollowUpFilter('NOT_FOLLOWED_UP')}
              className={`h-8 px-3 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 cursor-pointer ${suspendFollowUpFilter === 'NOT_FOLLOWED_UP'
                ? 'bg-orange-600 text-white shadow-xs'
                : 'bg-white text-slate-700 border border-orange-200 hover:bg-orange-50'}`}
              title="Pelanggan isolir yang belum memiliki catatan reminder / follow up"
            >
              <span>Belum Follow Up</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold leading-none ${suspendFollowUpFilter === 'NOT_FOLLOWED_UP' ? 'bg-orange-700 text-white' : 'bg-slate-100 text-slate-600'}`}>
                {suspendCounts.notFollowedUp}
              </span>
            </button>

            {/* Tombol sinkron cepat status isolir */}
            <button
              type="button"
              onClick={() => triggerSuspendSync(true)}
              disabled={isSyncingSuspend}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-white hover:bg-orange-100/80 text-orange-900 border border-orange-300 transition-all cursor-pointer disabled:opacity-50 shrink-0 shadow-2xs"
              title="Sinkronkan ulang status Isolir sekarang"
            >
              <Icon name="refresh-cw" size={13} className={isSyncingSuspend ? 'animate-spin text-orange-700' : 'text-orange-700'} />
            </button>
          </div>
        </div>
      )}

      {/* FILTER CEPAT HELPDESK UNTUK WO DISMANTLE (SEDANG DIAMBIL) */}
      {filterStatus && filterStatus.includes('READY TO DISMANTLE') && (
        <div className="bg-gradient-to-r from-amber-500/10 via-amber-50 to-orange-50 border border-amber-300/80 rounded-xl p-2.5 sm:p-3 mb-2.5 sm:mb-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 shadow-xs animate-fade shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Icon name="wrench" size={14} className="text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs sm:text-sm font-black text-amber-900 leading-tight">
                  Prioritas : Pelanggan Ready To Dismantle
                </h4>
                {isSyncingDismantle ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-900 bg-amber-100/90 px-2 py-0.5 rounded-md border border-amber-300/80 animate-pulse">
                    <Icon name="refresh-cw" size={10} className="animate-spin text-amber-700" />
                    Sinkronisasi WO API...
                  </span>
                ) : dismantleSyncTime ? (
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-amber-900 bg-amber-100/90 px-2 py-0.5 rounded-md border border-amber-300/80">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-600"></span>
                    <span>Tersinkron: {dismantleCounts.withWo} WO Aktif</span>
                  </span>
                ) : null}
              </div>
              <p className="text-[10px] sm:text-xs text-amber-800/80 mt-0.5">
                ID pelanggan yang sudah muncul WO Dismantle ke teknisi.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 w-full sm:w-auto flex-wrap">
            <button
              type="button"
              onClick={() => setDismantleWoFilter('ALL')}
              className={`h-8 px-3 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 cursor-pointer ${dismantleWoFilter === 'ALL'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-white text-slate-700 border border-amber-200 hover:bg-amber-50'}`}
            >
              <span>Semua</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold leading-none ${dismantleWoFilter === 'ALL' ? 'bg-amber-700 text-white' : 'bg-slate-100 text-slate-600'}`}>
                {dismantleCounts.all}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDismantleWoFilter('WITH_WO')}
              className={`h-8 px-3 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 cursor-pointer ${dismantleWoFilter === 'WITH_WO'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-white text-amber-900 border border-amber-300 hover:bg-amber-100/50'}`}
              title="Pelanggan yang sudah ada WO Dismantle dan ditugaskan ke teknisi"
            >
              <span>Sudah Ada WO</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold leading-none ${dismantleWoFilter === 'WITH_WO' ? 'bg-amber-700 text-white' : 'bg-amber-100 text-amber-800'}`}>
                {dismantleCounts.withWo}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDismantleWoFilter('WITHOUT_WO')}
              className={`h-8 px-3 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 cursor-pointer ${dismantleWoFilter === 'WITHOUT_WO'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-white text-slate-700 border border-amber-200 hover:bg-amber-50'}`}
              title="Pelanggan yang belum diterbitkan WO"
            >
              <span>Belum Ada WO</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold leading-none ${dismantleWoFilter === 'WITHOUT_WO' ? 'bg-amber-700 text-white' : 'bg-slate-100 text-slate-600'}`}>
                {dismantleCounts.withoutWo}
              </span>
            </button>

            {/* Tombol sinkron cepat WO Dismantle */}
            <button
              type="button"
              onClick={() => triggerDismantleSync(true)}
              disabled={isSyncingDismantle}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-white hover:bg-amber-100/80 text-amber-800 border border-amber-300 transition-all cursor-pointer disabled:opacity-50 shrink-0 shadow-2xs"
              title="Sinkronkan ulang WO Dismantle sekarang"
            >
              <Icon name="refresh-cw" size={13} className={isSyncingDismantle ? 'animate-spin text-amber-700' : ''} />
            </button>
          </div>
        </div>
      )}

      {/* FILTER CEPAT HELPDESK UNTUK WO KENDALA (BATAL / CANCEL) */}
      {filterStatus && filterStatus.includes('KENDALA') && (
        <div className="bg-gradient-to-r from-rose-500/10 via-rose-50 to-pink-50 border border-rose-300/80 rounded-xl p-2.5 sm:p-3 mb-2.5 sm:mb-4 flex flex-col gap-2.5 shadow-xs animate-fade shrink-0">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-rose-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Icon name="x-circle" size={14} className="text-white" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-xs sm:text-sm font-black text-rose-900 leading-tight">
                    Status Partner : Pelanggan Dibatalkan (Cancel)
                  </h4>
                  {isSyncingCancel ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-900 bg-rose-100/90 px-2 py-0.5 rounded-md border border-rose-300/80 animate-pulse">
                      <Icon name="refresh-cw" size={10} className="animate-spin text-rose-700" />
                      Sinkronisasi Status Batal...
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-rose-900 bg-rose-100/90 px-2 py-0.5 rounded-md border border-rose-300/80">
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-600"></span>
                      Tersinkron: {kendalaCounts.canceled} Dibatalkan
                    </span>
                  )}
                </div>
                <p className="text-[10px] sm:text-xs text-rose-800/80 mt-0.5">
                  Monitoring WO kendala yang sudah dibatalkan (cancel) atau masih belum dibatalkan di Web Partner Starlite.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 w-full sm:w-auto flex-wrap">
              <button
                type="button"
                onClick={() => setKendalaPartnerFilter('ALL')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${kendalaPartnerFilter === 'ALL'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'bg-white text-slate-700 border border-rose-200 hover:bg-rose-50'}`}
              >
                Semua ({kendalaCounts.all})
              </button>
              <button
                type="button"
                onClick={() => setKendalaPartnerFilter('CANCELED')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${kendalaPartnerFilter === 'CANCELED'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'bg-white text-rose-900 border border-rose-300 hover:bg-rose-100/50'}`}
                title="Pelanggan dengan status cancel di Web Partner"
              >
                <span>Sudah Dibatalkan</span>
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold ${kendalaPartnerFilter === 'CANCELED' ? 'bg-rose-700 text-white' : 'bg-rose-100 text-rose-800'}`}>
                  {kendalaCounts.canceled}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setKendalaPartnerFilter('NOT_CANCELED')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${(kendalaPartnerFilter === 'NOT_CANCELED' || kendalaPartnerFilter === 'NEED_APK_CANCEL' || kendalaPartnerFilter === 'APK_CANCELED')
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'bg-white text-slate-700 border border-rose-200 hover:bg-rose-50'}`}
                title="Pelanggan yang belum berstatus cancel di Web Partner"
              >
                <span>Belum Dibatalkan</span>
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono ml-1 ${(kendalaPartnerFilter === 'NOT_CANCELED' || kendalaPartnerFilter === 'NEED_APK_CANCEL' || kendalaPartnerFilter === 'APK_CANCELED') ? 'bg-rose-700 text-white' : 'bg-slate-100 text-slate-600'}`}>
                  {kendalaCounts.notCanceled}
                </span>
              </button>

              {/* Tombol sinkron cepat status cancel */}
              <button
                type="button"
                onClick={() => triggerCancelSync(true)}
                disabled={isSyncingCancel}
                className="p-1.5 rounded-lg bg-white hover:bg-rose-100/80 text-rose-800 border border-rose-300 transition-all cursor-pointer disabled:opacity-50 shrink-0 shadow-2xs"
                title="Sinkronkan ulang status batal dari Web Partner sekarang"
              >
                <Icon name="refresh-cw" size={13} className={isSyncingCancel ? 'animate-spin text-rose-700' : ''} />
              </button>
            </div>
          </div>

          {(kendalaPartnerFilter === 'NOT_CANCELED' || kendalaPartnerFilter === 'NEED_APK_CANCEL' || kendalaPartnerFilter === 'APK_CANCELED') && (
            <div className="pt-2 border-t border-rose-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 animate-fade">
              <span className="text-[11px] font-semibold text-rose-900/80">
                Sub-filter Belum Dibatalkan (Eskalasi & Cancel IKR Kit):
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setKendalaPartnerFilter('NOT_CANCELED')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${kendalaPartnerFilter === 'NOT_CANCELED'
                    ? 'bg-slate-800 text-white shadow-xs'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'}`}
                >
                  Semua Belum Dibatalkan ({kendalaCounts.notCanceled})
                </button>
                <button
                  type="button"
                  onClick={() => setKendalaPartnerFilter('NEED_APK_CANCEL')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1.5 cursor-pointer ${kendalaPartnerFilter === 'NEED_APK_CANCEL'
                    ? 'bg-violet-600 text-white shadow-xs'
                    : 'bg-white text-violet-900 border border-violet-300 hover:bg-violet-50'}`}
                  title="WO sudah masuk Penugasan/Proses IKR dan siap di-cancel via IKR Kit"
                >
                  <span>Belum Cancel IKR Kit</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold ${kendalaPartnerFilter === 'NEED_APK_CANCEL' ? 'bg-violet-700 text-white' : 'bg-violet-100 text-violet-800'}`}>
                    {kendalaCounts.needApkCancel}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setKendalaPartnerFilter('APK_CANCELED')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1.5 cursor-pointer ${kendalaPartnerFilter === 'APK_CANCELED'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-white text-indigo-900 border border-indigo-300 hover:bg-indigo-50'}`}
                  title="Sudah dicancel di IKR Kit, siap eskalasi cancel final ke Dashboard Mitra"
                >
                  <span>Sudah Cancel IKR Kit</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold ${kendalaPartnerFilter === 'APK_CANCELED' ? 'bg-indigo-700 text-white' : 'bg-indigo-100 text-indigo-800'}`}>
                    {kendalaCounts.apkCanceled}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* FILTER CEPAT STATUS BAST DISMANTLED (SUDAH BAST VS BELUM BAST DI WEB PARTNER STARLITE) */}
      {filterStatus && filterStatus.includes('DISMANTLED') && (
        <div className="bg-gradient-to-r from-sky-500/10 via-blue-50 to-indigo-50 border border-blue-300/80 rounded-xl p-2.5 sm:p-3 mb-2.5 sm:mb-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 shadow-xs animate-fade shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Icon name="check-square" size={14} className="text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs sm:text-sm font-black text-slate-900 leading-tight">
                  Status BAST Dismantled (Web Partner Starlite)
                </h4>
                {isSyncingBastDismantled ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-900 bg-blue-100/90 px-2 py-0.5 rounded-md border border-blue-300/80 animate-pulse">
                    <Icon name="refresh-cw" size={10} className="animate-spin text-blue-700" />
                    Sinkronisasi BAST Starlite...
                  </span>
                ) : bastDismantledSyncTime ? (
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-blue-900 bg-blue-100/90 px-2 py-0.5 rounded-md border border-blue-300/80">
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-600"></span>
                    Tersinkron ({bastDismantledSyncTime.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })})
                  </span>
                ) : null}
              </div>
              <p className="text-[10px] sm:text-xs text-slate-600 mt-0.5">
                Memisahkan pelanggan yang sudah berstatus <span className="font-semibold text-blue-700">Perangkat Sudah Diambil</span> di Starlite dengan yang masih perlu di-BAST Dismantled.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 w-full sm:w-auto flex-wrap">
            <button
              type="button"
              onClick={() => setDismantledBastFilter('ALL')}
              className={`h-8 px-3 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 cursor-pointer ${dismantledBastFilter === 'ALL'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-white text-slate-700 border border-blue-200 hover:bg-blue-50'}`}
            >
              <span>Semua</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold leading-none ${dismantledBastFilter === 'ALL' ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-600'}`}>
                {dismantledBastCounts.all}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDismantledBastFilter('BAST_DONE')}
              className={`h-8 px-3 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 cursor-pointer ${dismantledBastFilter === 'BAST_DONE'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-white text-blue-900 border border-blue-300 hover:bg-blue-100/50'}`}
              title="Sudah berstatus Perangkat Sudah Diambil di Web Partner Starlite"
            >
              <span>Sudah BAST</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold leading-none ${dismantledBastFilter === 'BAST_DONE' ? 'bg-blue-700 text-white' : 'bg-blue-100 text-blue-800'}`}>
                {dismantledBastCounts.bastDone}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setDismantledBastFilter('BAST_PENDING')}
              className={`h-8 px-3 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 cursor-pointer ${dismantledBastFilter === 'BAST_PENDING'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-white text-amber-900 border border-amber-300 hover:bg-amber-50'}`}
              title="Sudah Dismantled di OpsTracker tetapi belum Perangkat Sudah Diambil di Web Partner Starlite"
            >
              <span>Belum BAST</span>
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold leading-none ${dismantledBastFilter === 'BAST_PENDING' ? 'bg-amber-700 text-white' : 'bg-amber-100 text-amber-800'}`}>
                {dismantledBastCounts.bastPending}
              </span>
            </button>

            <button
              type="button"
              onClick={triggerBastDismantledSync}
              disabled={isSyncingBastDismantled}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-white hover:bg-blue-100/80 text-blue-800 border border-blue-300 transition-all cursor-pointer disabled:opacity-50 shrink-0 shadow-2xs"
              title={isSyncingBastDismantled ? 'Menyinkronkan BAST Dismantled...' : 'Sinkronkan status BAST Dismantled dari Web Partner Starlite'}
            >
              <Icon name="refresh-cw" size={13} className={isSyncingBastDismantled ? 'animate-spin text-blue-700' : ''} />
            </button>
          </div>
        </div>
      )}

      {/* Header Actions */}
      <div className="bg-white p-2.5 sm:p-4 rounded-lg sm:rounded-xl border border-slate-200/80 flex flex-col md:flex-row gap-2.5 sm:gap-4 justify-between items-center relative z-50 mb-2.5 sm:mb-4 shrink-0">
        <div className="relative w-full md:w-96 flex-1">
          <Icon name="search" className="absolute left-2.5 sm:left-3 top-1/2 transform -translate-y-1/2 text-slate-400 sm:w-[18px] sm:h-[18px]" size={14} />
          <input
            type="text"
            placeholder="Cari ID Pelanggan, Nama, Alamat, atau No. HP..."
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setCurrentPage(1);
            }}
            className="w-full pl-8 sm:pl-10 pr-3 sm:pr-4 py-1.5 sm:py-2.5 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-all text-xs sm:text-sm"
          />
        </div>

        {/* PILL FILTER TANGGAL AKTIF */}
        {(filterStartDate || filterEndDate) && (
          <div className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-blue-50 border border-blue-200 text-blue-700 rounded-lg text-xs font-semibold shrink-0 animate-fade shadow-2xs">
            <Icon name="calendar" size={13} className="text-blue-500 shrink-0" />
            <span className="truncate max-w-[200px] sm:max-w-xs">
              {filterDateType !== 'AUTO' ? `${dateTypeOptions.find(o => o.val === filterDateType)?.label || 'Tanggal'}: ` : 'Rentang: '}
              {filterStartDate ? formatDateDisplay(filterStartDate) : 'Awal'} s/d {filterEndDate ? formatDateDisplay(filterEndDate) : 'Sekarang'}
            </span>
            <button
              type="button"
              onClick={() => {
                setFilterStartDate('');
                setFilterEndDate('');
                setTempFilterStartDate('');
                setTempFilterEndDate('');
              }}
              className="ml-1 p-0.5 hover:bg-blue-200/60 rounded text-blue-500 hover:text-blue-800 transition-colors"
              title="Hapus filter rentang tanggal"
            >
              <Icon name="x" size={12} />
            </button>
          </div>
        )}

        <div className="flex gap-1.5 sm:gap-2 w-full md:w-auto relative flex-wrap sm:flex-nowrap justify-end">

          {/* Tombol Hapus Pilihan, Hapus Massal & Update Massal (Muncul Jika Ada Yang Dicentang) */}
          {selectedIds.length > 0 && (
            <div className="flex gap-2 mr-2 animate-fade">
              <button
                onClick={() => setSelectedIds([])}
                className="flex items-center justify-center border border-slate-200 bg-white text-slate-500 px-2 sm:px-3 py-1.5 sm:py-2.5 rounded-md sm:rounded-lg text-xs sm:text-sm font-bold hover:bg-slate-100 transition-colors"
                title="Batalkan Pilihan"
              >
                <Icon name="x" size={14} className="sm:w-4 sm:h-4 w-3.5 h-3.5" />
              </button>

              {/* --- TOMBOL HAPUS MASSAL --- */}
              <button
                onClick={() => setShowMassDelete(true)}
                className="flex items-center justify-center gap-1.5 sm:gap-2 bg-slate-800 text-white px-2.5 sm:px-4 py-1.5 sm:py-2.5 rounded-md sm:rounded-lg text-xs sm:text-sm font-bold hover:bg-slate-900 shadow-sm shadow-slate-500/20 transition-colors"
              >
                <Icon name="trash-2" size={14} className="sm:w-4 sm:h-4 w-3.5 h-3.5" /> Hapus ({selectedIds.length})
              </button>

              <button
                onClick={() => setShowMassUpdate(true)}
                className="flex items-center justify-center gap-1.5 sm:gap-2 bg-rose-500 text-white px-2.5 sm:px-4 py-1.5 sm:py-2.5 rounded-md sm:rounded-lg text-xs sm:text-sm font-bold hover:bg-rose-600 shadow-sm shadow-rose-500/20 transition-colors"
              >
                <Icon name="layers" size={14} className="sm:w-4 sm:h-4 w-3.5 h-3.5" /> <span className="hidden sm:inline">Update Status</span><span className="sm:hidden">Update</span> ({selectedIds.length})
              </button>

              {/* TOMBOL EKSPOR PILIHAN (JIKA ADA CENTANGAN) */}
              <button
                onClick={() => {
                  const selectedRows = filteredData.filter(item => selectedIds.includes(item.idPelanggan));
                  handleExportExcel(selectedRows, `Pilihan_${selectedIds.length}_Pelanggan`);
                }}
                disabled={isExporting}
                className="flex items-center justify-center gap-1.5 sm:gap-2 bg-emerald-600 text-white px-2.5 sm:px-4 py-1.5 sm:py-2.5 rounded-md sm:rounded-lg text-xs sm:text-sm font-bold hover:bg-emerald-700 shadow-sm shadow-emerald-500/20 transition-colors disabled:opacity-50"
                title="Ekspor baris yang dipilih ke Excel"
              >
                <Icon name="download" size={14} className="sm:w-4 sm:h-4 w-3.5 h-3.5" />
                <span className="hidden sm:inline">Ekspor Pilihan</span>
                <span className="sm:hidden">Ekspor</span> ({selectedIds.length})
              </button>

              {/* TOMBOL QUICK SCAN COVERAGE PILIHAN (HANYA SAAT FILTER WAITING AKTIF) */}
              {isWaitingFilterActive && (
                <button
                  type="button"
                  onClick={() => setIsQuickScanOpen(true)}
                  className="flex items-center justify-center gap-1.5 sm:gap-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white px-2.5 sm:px-4 py-1.5 sm:py-2.5 rounded-md sm:rounded-lg text-xs sm:text-sm font-bold shadow-sm shadow-amber-500/20 transition-all cursor-pointer animate-fade"
                  title="Quick Scan Coverage Alpro ODP untuk data terpilih"
                >
                  <Icon name="zap" size={14} className="sm:w-4 sm:h-4 w-3.5 h-3.5 fill-current" />
                  <span className="hidden sm:inline">Scan Coverage</span>
                  <span className="sm:hidden">Scan</span> ({selectedIds.length})
                </button>
              )}

              {/* TOMBOL CANCEL WO APK IKR (HANYA SAAT FILTER KENDALA AKTIF) */}
              {filterStatus && filterStatus.includes('KENDALA') && (
                <button
                  type="button"
                  onClick={() => {
                    const targets = filteredData.filter(item => selectedIds.includes(item.idPelanggan));
                    if (targets.length > 0) setCancelWoTargets(targets);
                  }}
                  className="flex items-center justify-center gap-1.5 sm:gap-2 bg-gradient-to-r from-rose-600 to-rose-700 hover:from-rose-700 hover:to-rose-800 text-white px-2.5 sm:px-4 py-1.5 sm:py-2.5 rounded-md sm:rounded-lg text-xs sm:text-sm font-bold shadow-sm shadow-rose-500/20 transition-all cursor-pointer animate-fade"
                  title="Batalkan WO terpilih langsung di APK Starlite IKR"
                >
                  <Icon name="x-circle" size={14} className="sm:w-4 sm:h-4 w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Cancel WO IKR</span>
                  <span className="sm:hidden">Cancel WO</span> ({selectedIds.length})
                </button>
              )}
            </div>
          )}

          <div className="relative flex-1 md:flex-none flex">
            <button
              onClick={() => {
                setIsFilterModalOpen(!isFilterModalOpen);
                if (!isFilterModalOpen) {
                  setTempFilterStation(filterStation);
                  setTempFilterSales(filterSales);
                  setTempFilterPaket(filterPaket);
                  setTempFilterStatus(filterStatus);
                  setTempFilterStartDate(filterStartDate);
                  setTempFilterEndDate(filterEndDate);
                  setTempFilterDateType(filterDateType);
                }
              }}
              className={`w-full flex items-center justify-center gap-1.5 sm:gap-2 border px-3 sm:px-5 py-1.5 sm:py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${activeFilterCount > 0 || isFilterModalOpen ? 'bg-blue-50 border-blue-200 text-blue-700' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}
            >
              <Icon name="filter" size={14} className="sm:w-4 sm:h-4" /> Filter
              {activeFilterCount > 0 && (
                <span className="bg-blue-600 text-white text-[9px] sm:text-[10px] w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full flex items-center justify-center ml-0.5 sm:ml-1">
                  {activeFilterCount}
                </span>
              )}
            </button>

            {(() => {
              const isMobileScreen = typeof window !== 'undefined' && window.innerWidth < 640;
              if (!isFilterModalOpen && !isMobileScreen) return null;

              const filterPanelContent = (
                <>
                {(isStationDropdownOpen || isStatusDropdownOpen || isSalesDropdownOpen || isPaketDropdownOpen || isDateTypeDropdownOpen) && (
                  <div className="fixed inset-0 z-[55]" onClick={(e) => { e.stopPropagation(); setIsStationDropdownOpen(false); setIsStatusDropdownOpen(false); setIsSalesDropdownOpen(false); setIsPaketDropdownOpen(false); setIsDateTypeDropdownOpen(false); }}></div>
                )}

                <div className="flex justify-between items-center mb-4 relative z-[56]">
                  <h3 className="text-sm sm:text-base font-bold text-slate-800 flex items-center">
                    <Icon name="list-filter" size={16} className="mr-2 text-blue-500 sm:w-[18px] sm:h-[18px]" />
                    Filter Data
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setTempFilterStation('');
                      setTempFilterSales([]);
                      setTempFilterPaket('');
                      setTempFilterStatus([]);
                      setTempFilterStartDate('');
                      setTempFilterEndDate('');
                      setTempFilterDateType('AUTO');
                      setFilterStation('');
                      setFilterSales([]);
                      setFilterPaket('');
                      setFilterStatus([]);
                      setFilterStartDate('');
                      setFilterEndDate('');
                      setFilterDateType('AUTO');
                    }}
                    className="text-[11px] sm:text-xs text-rose-600 hover:text-rose-700 font-semibold bg-rose-50 hover:bg-rose-100 border border-rose-200/60 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg transition-colors"
                  >
                    Reset
                  </button>
                </div>

                <div className="space-y-4">
                  {/* GROUP 1: ATRIBUT PELANGGAN (2-KOLOM DI DESKTOP) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-3.5">
                    {/* 1. FILTER STASIUN */}
                    <div className="relative min-w-0">
                      <label className="text-[10px] sm:text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">Stasiun</label>
                      <SearchableFilterDropdown
                        value={tempFilterStation}
                        options={uniqueStations}
                        allLabel="Semua Stasiun"
                        searchPlaceholder="Ketik nama stasiun..."
                        emptyMessage="Tidak ada data stasiun"
                        isOpen={isStationDropdownOpen}
                        onOpen={() => {
                          setIsStationDropdownOpen(true);
                          setIsStatusDropdownOpen(false);
                          setIsSalesDropdownOpen(false);
                          setIsPaketDropdownOpen(false);
                          setIsDateTypeDropdownOpen(false);
                        }}
                        onClose={() => setIsStationDropdownOpen(false)}
                        onSelect={(st) => {
                          setTempFilterStation(st);
                          setTempFilterSales([]);
                        }}
                      />
                    </div>

                    {/* 2. FILTER NAMA SALES (MENGERUCUT SESUAI STASIUN) */}
                    <div className="relative min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label className="text-[10px] sm:text-[11px] font-bold text-slate-500 block uppercase tracking-wider shrink-0">
                          Nama Sales
                        </label>
                        {tempFilterStation && (
                          <span className="text-[9px] sm:text-[10px] text-blue-600 font-semibold bg-blue-50 px-1.5 py-0.5 rounded truncate max-w-[110px]">
                            {toProperCase(tempFilterStation)}
                          </span>
                        )}
                      </div>
                      <SearchableFilterDropdown
                        value={tempFilterSales}
                        options={availableSalesOptions}
                        allLabel="Semua Sales"
                        searchPlaceholder="Ketik nama sales..."
                        emptyMessage={`Tidak ada data sales ${tempFilterStation ? `di ${tempFilterStation}` : ''}`}
                        multiSelect={true}
                        multiLabel="Sales Terpilih"
                        isOpen={isSalesDropdownOpen}
                        onOpen={() => {
                          setIsSalesDropdownOpen(true);
                          setIsStationDropdownOpen(false);
                          setIsPaketDropdownOpen(false);
                          setIsStatusDropdownOpen(false);
                          setIsDateTypeDropdownOpen(false);
                        }}
                        onClose={() => setIsSalesDropdownOpen(false)}
                        onSelect={(sales) => setTempFilterSales(sales)}
                      />
                    </div>

                    {/* 2b. FILTER NAMA PAKET */}
                    <div className="relative min-w-0">
                      <label className="text-[10px] sm:text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">Nama Paket</label>
                      <SearchableFilterDropdown
                        value={tempFilterPaket}
                        options={uniquePakets}
                        allLabel="Semua Paket"
                        searchPlaceholder="Ketik nama paket..."
                        emptyMessage="Tidak ada data paket"
                        isOpen={isPaketDropdownOpen}
                        onOpen={() => {
                          setIsPaketDropdownOpen(true);
                          setIsStationDropdownOpen(false);
                          setIsSalesDropdownOpen(false);
                          setIsStatusDropdownOpen(false);
                          setIsDateTypeDropdownOpen(false);
                        }}
                        onClose={() => setIsPaketDropdownOpen(false)}
                        onSelect={(paket) => setTempFilterPaket(paket)}
                      />
                    </div>

                    {/* 3. FILTER STATUS */}
                    <div className="relative min-w-0">
                      <label className="text-[10px] sm:text-[11px] font-bold text-slate-500 mb-1.5 block uppercase tracking-wider">Status</label>
                      <div
                        onClick={() => {
                          setIsStatusDropdownOpen(!isStatusDropdownOpen);
                          setIsStationDropdownOpen(false);
                          setIsSalesDropdownOpen(false);
                          setIsPaketDropdownOpen(false);
                          setIsDateTypeDropdownOpen(false);
                        }}
                        className={`w-full p-2 sm:p-2.5 bg-slate-50 border ${isStatusDropdownOpen ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-slate-200'} rounded-lg sm:rounded-xl text-xs sm:text-sm font-medium text-slate-700 flex justify-between items-center cursor-pointer transition-all hover:bg-slate-100 relative z-[56] select-none`}
                      >
                        <span className="truncate">
                          {tempFilterStatus.length === 0 ? 'Semua Status' : tempFilterStatus.length === 1 ? statusOptions.find(o => o.val === tempFilterStatus[0])?.label : `${tempFilterStatus.length} Status Terpilih`}
                        </span>
                        <Icon name={isStatusDropdownOpen ? "chevron-up" : "chevron-down"} size={14} className="text-slate-400 shrink-0 sm:w-4 sm:h-4" />
                      </div>

                      {isStatusDropdownOpen && (
                        <div className="absolute top-full left-0 right-0 mt-2 bg-white border border-slate-100 shadow-xl rounded-lg sm:rounded-xl py-1 sm:py-1.5 z-[60] animate-dropdown max-h-40 sm:max-h-48 overflow-y-auto">
                          {statusOptions.map(opt => (
                            <div
                              key={opt.val}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (opt.val === '') {
                                  setTempFilterStatus([]);
                                } else {
                                  if (tempFilterStatus.includes(opt.val)) {
                                    setTempFilterStatus(tempFilterStatus.filter(s => s !== opt.val));
                                  } else {
                                    setTempFilterStatus([...tempFilterStatus, opt.val]);
                                  }
                                }
                              }}
                              className={`px-3 sm:px-3.5 py-2 text-[11px] sm:text-xs cursor-pointer transition-colors flex items-center ${(opt.val === '' && tempFilterStatus.length === 0) || tempFilterStatus.includes(opt.val) ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-600 hover:bg-slate-50'}`}
                            >
                              {opt.label}
                              {((opt.val === '' && tempFilterStatus.length === 0) || tempFilterStatus.includes(opt.val)) && <Icon name="check" size={12} className="ml-auto sm:w-3.5 sm:h-3.5" />}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* GROUP 2: FILTER RENTANG TANGGAL */}
                  <div className="relative bg-slate-50/80 border border-slate-200/70 rounded-xl p-3 sm:p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] sm:text-[11px] font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                        <Icon name="calendar" size={13} className="text-blue-500" /> Rentang Tanggal
                      </label>
                      {(tempFilterStartDate || tempFilterEndDate) && (
                        <button
                          type="button"
                          onClick={() => { setTempFilterStartDate(''); setTempFilterEndDate(''); }}
                          className="text-[10px] sm:text-[11px] text-rose-600 hover:text-rose-700 font-semibold transition-colors"
                        >
                          Hapus Tgl
                        </button>
                      )}
                    </div>

                    {/* Tipe Tanggal (Custom Dropdown) */}
                    <div className="relative">
                      <div
                        onClick={() => {
                          setIsDateTypeDropdownOpen(!isDateTypeDropdownOpen);
                          setIsStationDropdownOpen(false);
                          setIsSalesDropdownOpen(false);
                          setIsPaketDropdownOpen(false);
                          setIsStatusDropdownOpen(false);
                        }}
                        className={`w-full p-2 sm:p-2.5 bg-white border ${isDateTypeDropdownOpen ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-slate-200'} rounded-lg sm:rounded-xl text-xs sm:text-sm font-medium text-slate-700 flex justify-between items-center cursor-pointer transition-all hover:border-slate-300 relative z-[56] select-none`}
                      >
                        <span className="truncate">
                          {dateTypeOptions.find(o => o.val === tempFilterDateType)?.label || 'Otomatis Sesuai Status'}
                        </span>
                        <Icon name={isDateTypeDropdownOpen ? "chevron-up" : "chevron-down"} size={14} className="text-slate-400 shrink-0 sm:w-4 sm:h-4" />
                      </div>

                      {isDateTypeDropdownOpen && (
                        <div className="absolute top-full left-0 right-0 mt-2 bg-white border border-slate-100 shadow-xl rounded-lg sm:rounded-xl py-1 sm:py-1.5 z-[60] animate-dropdown max-h-48 overflow-y-auto">
                          {dateTypeOptions.map(opt => (
                            <div
                              key={opt.val}
                              onClick={() => {
                                setTempFilterDateType(opt.val);
                                setIsDateTypeDropdownOpen(false);
                              }}
                              className={`px-3 sm:px-3.5 py-2 text-[11px] sm:text-xs cursor-pointer transition-colors flex items-center ${tempFilterDateType === opt.val ? 'bg-blue-50 text-blue-600 font-bold' : 'text-slate-600 hover:bg-slate-50'}`}
                            >
                              <span className="truncate">{opt.label}</span>
                              {tempFilterDateType === opt.val && <Icon name="check" size={12} className="ml-auto sm:w-3.5 sm:h-3.5 shrink-0" />}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Inputs Tanggal Dari & Sampai */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="min-w-0">
                        <span className="text-[10px] text-slate-500 font-semibold block mb-1 uppercase tracking-wider">Dari</span>
                        <input
                          type="date"
                          value={tempFilterStartDate}
                          onChange={(e) => setTempFilterStartDate(e.target.value)}
                          className="w-full p-1.5 sm:p-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:ring-1 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                        />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] text-slate-500 font-semibold block mb-1 uppercase tracking-wider">Sampai</span>
                        <input
                          type="date"
                          value={tempFilterEndDate}
                          min={tempFilterStartDate || undefined}
                          onChange={(e) => setTempFilterEndDate(e.target.value)}
                          className="w-full p-1.5 sm:p-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:ring-1 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                        />
                      </div>
                    </div>

                    {/* Quick Preset Buttons */}
                    <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          const now = new Date();
                          const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
                          setTempFilterStartDate(today);
                          setTempFilterEndDate(today);
                        }}
                        className="px-2.5 py-1 bg-white border border-slate-200 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 text-slate-600 rounded-md text-[10px] sm:text-[11px] font-semibold transition-colors"
                      >
                        Hari Ini
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const now = new Date();
                          const end = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
                          const startD = new Date(now.getTime() - 6 * 86400000);
                          const start = `${startD.getFullYear()}-${String(startD.getMonth() + 1).padStart(2, '0')}-${String(startD.getDate()).padStart(2, '0')}`;
                          setTempFilterStartDate(start);
                          setTempFilterEndDate(end);
                        }}
                        className="px-2.5 py-1 bg-white border border-slate-200 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 text-slate-600 rounded-md text-[10px] sm:text-[11px] font-semibold transition-colors"
                      >
                        7 Hari
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const now = new Date();
                          const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
                          const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
                          const end = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
                          setTempFilterStartDate(start);
                          setTempFilterEndDate(end);
                        }}
                        className="px-2.5 py-1 bg-white border border-slate-200 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 text-slate-600 rounded-md text-[10px] sm:text-[11px] font-semibold transition-colors"
                      >
                        Bulan Ini
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const now = new Date();
                          const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
                          const start = `${prevMonth.getFullYear()}-${String(prevMonth.getMonth() + 1).padStart(2, '0')}-01`;
                          const lastDay = new Date(prevMonth.getFullYear(), prevMonth.getMonth() + 1, 0).getDate();
                          const end = `${prevMonth.getFullYear()}-${String(prevMonth.getMonth() + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
                          setTempFilterStartDate(start);
                          setTempFilterEndDate(end);
                        }}
                        className="px-2.5 py-1 bg-white border border-slate-200 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600 text-slate-600 rounded-md text-[10px] sm:text-[11px] font-semibold transition-colors"
                      >
                        Bulan Lalu
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setFilterStation(tempFilterStation);
                      setFilterSales(tempFilterSales);
                      setFilterPaket(tempFilterPaket);
                      setFilterStatus(tempFilterStatus);
                      setFilterStartDate(tempFilterStartDate);
                      setFilterEndDate(tempFilterEndDate);
                      setFilterDateType(tempFilterDateType);
                      setIsFilterModalOpen(false);
                    }}
                    className="w-full bg-blue-600 text-white text-xs sm:text-sm font-bold py-2.5 rounded-lg sm:rounded-xl hover:bg-blue-700 shadow-md shadow-blue-500/20 transition-all transform active:scale-[0.98]"
                  >
                    Terapkan Filter
                  </button>
                </div>
                </>
              );

              if (isMobileScreen) {
                return (
                  <MobileBottomSheet
                    isOpen={isFilterModalOpen}
                    onClose={() => setIsFilterModalOpen(false)}
                    mobileHeightClass="h-auto max-h-[88dvh]"
                    borderClass="border-slate-200"
                  >
                    <div className="p-4 overflow-y-auto custom-scrollbar">
                      {filterPanelContent}
                    </div>
                  </MobileBottomSheet>
                );
              }

              return (
                <div className="absolute right-0 top-full mt-2.5 w-[490px] bg-white border border-slate-200 shadow-2xl rounded-2xl p-5 z-50 origin-top-right animate-dropdown">
                  {filterPanelContent}
                </div>
              );
            })()}
          </div>

          {/* Sembunyikan Tombol Baru Jika Ada Pilihan Massal */}
          {selectedIds.length === 0 && (
            <>
              {/* TOMBOL QUICK SCAN COVERAGE (HANYA MUNCUL SAAT FILTER WAITING AKTIF) */}
              {isWaitingFilterActive && (
                <button
                  type="button"
                  onClick={() => setIsQuickScanOpen(true)}
                  disabled={filteredData.length === 0}
                  className="flex-1 md:flex-none flex items-center justify-center gap-1.5 sm:gap-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white px-2.5 sm:px-4 py-1.5 sm:py-2.5 rounded-lg text-xs sm:text-sm font-semibold shadow-sm shadow-amber-500/20 transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer animate-fade"
                  title={`Quick scan coverage alpro ODP untuk ${filteredData.length} pelanggan Waiting`}
                >
                  <Icon name="zap" size={14} className="sm:w-4 sm:h-4 fill-current" />
                  <span className="hidden sm:inline">Quick Scan</span>
                  <span className="sm:hidden">Scan</span>
                  <span className="bg-amber-700/80 text-white text-[9px] sm:text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold leading-none">
                    {filteredData.length}
                  </span>
                </button>
              )}

              {/* TOMBOL EKSPOR EXCEL DINAMIS (SESUAI FILTER ATAU SEMUA) */}
              <button
                type="button"
                onClick={() => handleExportExcel()}
                disabled={isExporting || filteredData.length === 0}
                className="flex-1 md:flex-none flex items-center justify-center gap-1.5 sm:gap-2 bg-white border border-emerald-200 text-emerald-700 hover:bg-emerald-50 hover:border-emerald-300 px-2.5 sm:px-4 py-1.5 sm:py-2.5 rounded-lg text-xs sm:text-sm font-semibold shadow-xs transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 whitespace-nowrap"
                title={`Ekspor ${filteredData.length} data saat ini ke Excel`}
              >
                <Icon name={isExporting ? "clock" : "download"} size={14} className={`sm:w-4 sm:h-4 shrink-0 ${isExporting ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{isExporting ? 'Mengekspor...' : 'Ekspor Excel'}</span>
                <span className="sm:hidden">{isExporting ? 'Ekspor...' : 'Ekspor'}</span>
                <span className="bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[9px] sm:text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold tabular-nums leading-none">
                  {filteredData.length}
                </span>
              </button>

              <button
                onClick={() => setActionModal({ type: 'add', data: null })}
                className="flex-1 md:flex-none flex items-center justify-center gap-1.5 sm:gap-2 bg-blue-600 text-white px-3 sm:px-5 py-1.5 sm:py-2.5 rounded-lg hover:bg-blue-700 text-xs sm:text-sm font-semibold shadow-sm transition-colors whitespace-nowrap"
              >
                <Icon name="plus" size={14} className="sm:w-4 sm:h-4 shrink-0" />
                <span className="hidden sm:inline">Pelanggan Baru</span>
                <span className="sm:hidden">Tambah</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tabel Data Pelanggan SPA */}
      <div className="flex-1 bg-white rounded-xl border border-slate-200/80 overflow-hidden flex flex-col relative z-30 min-h-0">

        {/* === MOBILE LIST VIEW (CARD) === */}
        <div className="md:hidden flex-1 overflow-y-auto flex flex-col gap-2 p-2 bg-slate-50 min-h-0">
          {isPageLoading ? (
            Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="p-2.5 rounded-xl border border-slate-200/80 bg-white flex flex-col gap-2.5 animate-pulse">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-4 h-4 rounded bg-slate-200 shrink-0"></div>
                    <div className="space-y-1.5 min-w-0">
                      <div className="h-3.5 w-32 bg-slate-200 rounded"></div>
                      <div className="flex items-center gap-1.5">
                        <div className="h-2.5 w-16 bg-slate-100 rounded"></div>
                        <div className="h-2.5 w-14 bg-slate-100 rounded"></div>
                      </div>
                    </div>
                  </div>
                  <div className="h-5 w-16 bg-slate-200 rounded-full shrink-0"></div>
                </div>
                <div className="h-2.5 w-4/5 bg-slate-100 rounded ml-6"></div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-50 ml-6">
                  <div className="flex gap-2">
                    <div className="h-5 w-12 bg-slate-100 rounded"></div>
                    <div className="h-5 w-12 bg-slate-100 rounded"></div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="w-6 h-6 bg-slate-100 rounded-md"></div>
                    <div className="w-6 h-6 bg-slate-100 rounded-md"></div>
                    <div className="w-6 h-6 bg-slate-100 rounded-md"></div>
                  </div>
                </div>
              </div>
            ))
          ) : currentData.length > 0 ? currentData.map((item, idx) => {
            const rawAktivasi = String(item.aktivasi || '').trim().toLowerCase();
            const globalStat = String(getGlobalStatusStr(item)).toUpperCase();
            let displayStatusStr = 'WAITING';

            if (globalStat.includes('KENDALA')) displayStatusStr = 'KENDALA';
            else if (rawAktivasi === 'pending' || globalStat === 'PENDING') displayStatusStr = 'PENDING';
            else if (rawAktivasi === 'sudah') displayStatusStr = 'AKTIF';
            else if (rawAktivasi === 'belum') displayStatusStr = 'WAITING';
            else if (rawAktivasi === 'kendala') displayStatusStr = 'KENDALA';
            else if (rawAktivasi === 'ready to dismantle') displayStatusStr = 'READY TO DISMANTLE';
            else if (rawAktivasi === 'dismantled') displayStatusStr = 'DISMANTLED';
            else if (rawAktivasi === 'suspend') displayStatusStr = 'SUSPEND';
            else displayStatusStr = getGlobalStatusStr(item);

            const { issue, reporter, date } = extractKendalaData(item);
            const { note: pendingNote, reporter: pendingRep, date: pendingDate } = extractPendingData(item);
            const { reason: dismantleReason, reporter: dismantleRep, date: dismantleDate } = extractDismantleData(item);

            let umurWoStr = '';
            let isWoLama = false;
            let waitingBadgeClass = 'bg-emerald-100/90 text-emerald-800 border-emerald-300';
            const isKendalaAktif = displayStatusStr === 'KENDALA' && !['cancel', 'dibatalkan'].includes(String(item.statusPartner || '').trim().toLowerCase());
            if ((displayStatusStr === 'WAITING' || displayStatusStr === 'PENDING' || isKendalaAktif) && (item.tanggalRegistrasi || item.createdAt)) {
              let rawDateObj = null;
              const candidates = [item.tanggalRegistrasi, item.createdAt].filter(Boolean);
              for (const c of candidates) {
                const str = String(c).trim();
                // Jika format ISO memiliki zona waktu eksplisit (mis. ...Z atau +00:00 / +07:00 dari Supabase),
                // gunakan new Date(str) langsung agar tidak salah baca UTC sebagai waktu lokal WIB (selisih 7 jam).
                if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(str)) {
                  const dtIso = new Date(str);
                  if (!isNaN(dtIso.getTime())) {
                    rawDateObj = dtIso;
                    break;
                  }
                }
                const mDmy = str.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})(?:[\sT]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
                if (mDmy) {
                  const [, d, mo, y, h = 0, mi = 0, sec = 0] = mDmy;
                  const dt = new Date(Number(y), Number(mo) - 1, Number(d), Number(h || 0), Number(mi || 0), Number(sec || 0));
                  if (!isNaN(dt.getTime())) {
                    rawDateObj = dt;
                    if (mDmy[4] !== undefined) break;
                  }
                }
                const mYmd = str.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[\sT]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
                if (mYmd) {
                  const [, y, mo, d, h = 0, mi = 0, sec = 0] = mYmd;
                  const dt = new Date(Number(y), Number(mo) - 1, Number(d), Number(h || 0), Number(mi || 0), Number(sec || 0));
                  if (!isNaN(dt.getTime())) {
                    rawDateObj = dt;
                    if (mYmd[4] !== undefined) break;
                  }
                }
                const dt = new Date(str);
                if (!isNaN(dt.getTime())) {
                  rawDateObj = dt;
                  if (str.includes(':') || str.includes('T')) break;
                }
              }

              if (rawDateObj) {
                const now = new Date();
                const elapsedMs = Math.max(0, now.getTime() - rawDateObj.getTime());
                const totalHours = Math.floor(elapsedMs / (1000 * 60 * 60));

                if (totalHours < 24) {
                  // Kurang dari 1 hari (< 24 jam) -> HIJAU
                  umurWoStr = `${totalHours} Jam`;
                  waitingBadgeClass = 'bg-emerald-100/90 text-emerald-800 border-emerald-300';
                  isWoLama = false;
                } else {
                  // 24 jam ke atas -> tampil dalam Hari
                  const totalDays = Math.floor(totalHours / 24);
                  if (totalDays <= 2) {
                    // 1 s/d 2 hari (24 - 71 jam) -> OREN (True Orange)
                    umurWoStr = `${totalDays} Hari`;
                    waitingBadgeClass = 'bg-orange-100 text-orange-700 border-orange-300';
                    isWoLama = false;
                  } else {
                    // Lebih dari 2 hari (>= 72 jam / 3 hari ke atas) -> MERAH
                    umurWoStr = `${totalDays} Hari`;
                    waitingBadgeClass = 'bg-rose-100/90 text-rose-700 border-rose-200';
                    isWoLama = true;
                  }
                }
              }
            }
            let statusColor = "bg-slate-100 text-slate-700 border-slate-200";
            if (displayStatusStr.includes("AKTIF") || displayStatusStr === "DONE") {
              statusColor = "bg-emerald-100 text-emerald-700 border-emerald-200";
            } else if (displayStatusStr === "PENDING" || displayStatusStr.includes("PENDING")) {
              statusColor = "bg-blue-100 text-blue-700 border-blue-200";
            } else if (displayStatusStr.includes("WAITING")) {
              statusColor = "bg-amber-100 text-amber-700 border-amber-200";
            } else if (displayStatusStr.includes("KENDALA")) {
              statusColor = "bg-rose-100 text-rose-700 border-rose-200";
            } else if (displayStatusStr === "SUSPEND") {
              statusColor = "bg-orange-100 text-orange-800 border-orange-200";
            } else if (displayStatusStr === "READY TO DISMANTLE") {
              statusColor = "bg-amber-900/10 text-amber-800 border-amber-800/30";
            } else if (displayStatusStr === "DISMANTLED") {
              statusColor = "bg-slate-100 text-slate-500 border-slate-300 opacity-80 line-through";
            }

            const activeDispatchForWa = item.activeWo || (activeWoMap && activeWoMap.get(String(item.idPelanggan || '').trim().toUpperCase()));
            const confirmMatchForWa = String(activeDispatchForWa?.catatan || item.catatanWaiting || item.catatan || '').match(/\[Terkonfirmasi\s*[:•\-]\s*([^\]]+)\]/i);
            const confirmedLabelForWa = confirmMatchForWa ? confirmMatchForWa[1].trim().replace(/\s*•\s*Jam\s*/gi, ' - ').replace(/\s*•\s*/g, ' - ').replace(/\b(\d{1,2}:\d{2})$/, '$1 WIB') : '';
            const waLink = buildCustomerWaLink(item, displayStatusStr, currentUser, confirmedLabelForWa);

            const isSelected = selectedIds.includes(item.idPelanggan);

            return (
              <div key={item.idPelanggan || idx} className={`p-2.5 rounded-xl border transition-colors ${isSelected ? 'bg-blue-50/70 border-blue-200' : 'bg-white border-slate-200/80'} flex flex-col gap-2`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={(e) => handleSelectRow(item.idPelanggan, e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0"
                    />
                    <div className="min-w-0">
                      <h4 className="text-xs font-black text-slate-800 truncate leading-tight">{item.namaPelanggan || 'Tanpa Nama'}</h4>
                      <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                        {(String(item.statusPartner || '').toLowerCase() === 'cancel' || String(item.statusPartner || '').toLowerCase() === 'dibatalkan') && (
                          <span className="px-1.5 py-0.5 rounded-full text-[8px] font-bold bg-[#e02424] text-white shadow-2xs">
                            Dibatalkan
                          </span>
                        )}
                        {(() => {
                          const woDismantle = getWoDismantleInfo(item);
                          if (woDismantle?.hasWo) {
                            return (
                              <span className="px-1.5 py-0.5 rounded-full text-[8px] font-bold bg-[#8657f1] text-white shadow-2xs">
                                Sedang Diambil
                              </span>
                            );
                          }
                          return null;
                        })()}
                        <span className="text-[9px] font-mono font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded leading-none">{item.idPelanggan || '-'}</span>
                        <span className="text-[9px] uppercase font-bold text-slate-400 leading-none">{toProperCase(item.stasiun)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                    <span className={`px-2 py-0.5 rounded-full text-[8px] font-bold uppercase tracking-wider border ${statusColor}`}>
                      {displayStatusStr === 'READY TO DISMANTLE' ? 'DISMANTLE' : displayStatusStr}
                    </span>
                  </div>
                </div>

                <div className="text-[10px] text-slate-500 leading-snug line-clamp-2 break-words w-full pl-6" title={item.alamat}>
                  {item.alamat || 'Alamat tidak tersedia'}
                </div>

                {/* UNIFIED STATUS CARD (MOBILE) */}
                {(() => {
                  const progress = getCustomerProgress(item, progressWoIndex);
                  if (!['none', 'completed'].includes(progress.state)) {
                    return <WoProgressSummary progress={progress} mobile />;
                  }
                  // 1. PENDING
                  if (displayStatusStr === 'PENDING') {
                    const notePending = pendingNote || item.catatanPending || (item.issueKendala && item.issueKendala !== item.alamat ? item.issueKendala : '');
                    const cleanNotePending = (notePending || '').replace(/^pending\s*[:\-]\s*/i, '').trim();
                    const repPending = pendingRep || item.reporterPending || item.reporter_pending || '';
                    const tglPendingRaw = pendingDate || item.tanggalPending || item.tanggal_pending || '';
                    const tglPendingFormatted = formatDateDisplay(tglPendingRaw);

                    return (
                      <div className="flex flex-col gap-1 text-[9px] font-medium text-blue-900 bg-blue-50 border border-blue-200 p-2 rounded-md ml-6 shadow-2xs">
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="flex items-start gap-1.5 min-w-0 flex-1">
                            <Icon name="hourglass" size={10} className="text-blue-600 shrink-0 mt-0.5" />
                            <span className="flex-1 min-w-0 whitespace-normal leading-tight italic pr-1 text-blue-950">
                              {cleanNotePending || 'Menunggu jadwal pasang'}
                            </span>
                          </div>
                          {umurWoStr && (
                            <span className={`shrink-0 px-1 py-0.5 rounded text-[8px] font-bold flex items-center gap-0.5 shadow-2xs ${isWoLama ? 'bg-rose-100/90 text-rose-700 border border-rose-200' : 'bg-blue-100/90 text-blue-700 border border-blue-200'}`} title="Umur WO dari Tanggal Registrasi">
                              <Icon name="clock" size={8} /> {umurWoStr}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-blue-200/70 text-[8.5px] text-blue-700 font-medium not-italic">
                          <span className="flex items-center gap-1 truncate max-w-[130px]" title={`Pelapor: ${repPending || '-'}`}>
                            <Icon name="user" size={9} className="text-blue-500 shrink-0" />
                            <span className="truncate">{repPending || '-'}</span>
                          </span>
                          <span className="flex items-center gap-1 shrink-0 font-semibold text-blue-600" title={`Tanggal: ${tglPendingFormatted || '-'}`}>
                            <Icon name="calendar" size={9} className="text-blue-500 shrink-0" />
                            <span>{tglPendingFormatted || '-'}</span>
                          </span>
                        </div>
                      </div>
                    );
                  }

                  // 2. KENDALA
                  if (displayStatusStr === 'KENDALA') {
                    const repKendala = reporter || item.reporterKendala || item.reporter_kendala || '';
                    const tglKendalaRaw = date || item.tanggalKendala || item.tanggal_kendala || '';
                    const tglKendalaFormatted = formatDateDisplay(tglKendalaRaw);
                    const displayKendalaText = item.issueKendala || issue || 'Terkendala di lapangan';
                    const cleanKendalaText = (displayKendalaText || '').replace(/^kendala\s*[:\-]\s*/i, '').trim();

                    return (
                      <div className="flex flex-col gap-1 text-[9px] font-medium text-rose-900 bg-rose-50 border border-rose-200 p-2 rounded-md ml-6">
                        <div className="flex items-start gap-1.5">
                          <Icon name="alert-circle" size={10} className="text-rose-600 shrink-0 mt-0.5" />
                          <span className="flex-1 min-w-0 whitespace-normal leading-tight italic pr-1.5 text-rose-950 font-medium">
                            {cleanKendalaText || 'Terkendala di lapangan'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-rose-200/70 text-[8.5px] text-rose-700 font-medium not-italic">
                          <span className="flex items-center gap-1 truncate max-w-[130px]" title={`Pelapor: ${repKendala || '-'}`}>
                            <Icon name="user" size={9} className="text-rose-500 shrink-0" />
                            <span className="truncate">{repKendala || '-'}</span>
                          </span>
                          <span className="flex items-center gap-1 shrink-0 font-semibold text-rose-600" title={`Tanggal: ${tglKendalaFormatted || '-'}`}>
                            <Icon name="calendar" size={9} className="text-rose-500 shrink-0" />
                            <span>{tglKendalaFormatted || '-'}</span>
                          </span>
                        </div>
                      </div>
                    );
                  }

                  // 3. DISMANTLED
                  if (displayStatusStr === 'DISMANTLED' || displayStatusStr === 'DISMANTLE') {
                    const tglDismantleFormatted = formatDateDisplay(dismantleDate);

                    return (
                      <div className="flex flex-col gap-1 text-[9px] font-medium text-slate-800 bg-slate-50 border border-slate-200 p-2 rounded-md ml-6" title={dismantleReason || 'Dismantled'}>
                        <div className="flex items-start gap-1.5">
                          <Icon name="x-circle" size={10} className="text-slate-500 shrink-0 mt-0.5" />
                          <span className="flex-1 min-w-0 whitespace-normal leading-tight italic pr-1.5 text-slate-800 font-medium">
                            {dismantleReason || 'Perangkat dismantled'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 text-[8.5px] text-slate-600 font-medium not-italic">
                          <span className="flex items-center gap-1 truncate max-w-[130px]" title={`Petugas / Teknisi: ${dismantleRep || '-'}`}>
                            <Icon name="user" size={9} className="text-slate-400 shrink-0" />
                            <span className="truncate">{dismantleRep || '-'}</span>
                          </span>
                          <span className="flex items-center gap-1 shrink-0 font-semibold text-slate-600" title={`Tanggal Dismantle: ${tglDismantleFormatted || '-'}`}>
                            <Icon name="calendar" size={9} className="text-slate-400 shrink-0" />
                            <span>{tglDismantleFormatted || '-'}</span>
                          </span>
                        </div>
                      </div>
                    );
                  }

                  // 4. AKTIF
                  if (displayStatusStr === 'AKTIF' || displayStatusStr.includes('AKTIF') || displayStatusStr === 'DONE') {
                    const rawAkt = item.tglAktivasi || item.timestampAktivasi || item.tglIkr;
                    const tglAkt = formatDateDisplay(rawAkt);
                    const repAkt = item.petugasAktivasi || item.petugasIkr || (item.namaSales && item.namaSales !== '-' ? item.namaSales : '-');
                    const rawOdp = (item.odpAktual || item.odp || item.kodeOdp || '').trim();
                    const portOdp = String(item.portOdp || item.port || '').trim();
                    let noteAkt = 'ODP: -';
                    if (rawOdp && rawOdp !== '-') {
                      const odpLabel = rawOdp.toUpperCase().startsWith('ODP') ? rawOdp : `ODP: ${rawOdp}`;
                      noteAkt = portOdp && portOdp !== '-' ? `${odpLabel} (Port ${portOdp})` : odpLabel;
                    } else if (item.catatan && item.catatan !== item.alamat) {
                      noteAkt = `ODP: - • ${item.catatan}`;
                    }

                    return (
                      <div className="flex flex-col gap-1 text-[9px] font-medium text-emerald-950 bg-emerald-50 border border-emerald-200 p-2 rounded-md ml-6" title={noteAkt}>
                        <div className="flex items-start gap-1.5">
                          <Icon name="check-circle" size={10} className="text-emerald-600 shrink-0 mt-0.5" />
                          <span className="flex-1 min-w-0 whitespace-normal leading-tight italic pr-1.5 text-emerald-950 font-medium">
                            {noteAkt}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-emerald-200/70 text-[8.5px] text-emerald-700 font-medium not-italic">
                          <span className="flex items-center gap-1 truncate max-w-[130px]" title={`Petugas: ${repAkt}`}>
                            <Icon name="user" size={9} className="text-emerald-500 shrink-0" />
                            <span className="truncate">{repAkt}</span>
                          </span>
                          <span className="flex items-center gap-1 shrink-0 font-semibold text-emerald-600" title={`Tanggal Aktivasi: ${tglAkt || '-'}`}>
                            <Icon name="calendar" size={9} className="text-emerald-500 shrink-0" />
                            <span>{tglAkt ? `Akt: ${tglAkt}` : '-'}</span>
                          </span>
                        </div>
                      </div>
                    );
                  }

                  // 5. SUSPEND
                  if (displayStatusStr === 'SUSPEND') {
                    const { note: suspendReminderNote, reporter: repSuspendRaw, date: suspendReminderDate } = extractSuspendData(item);
                    const hasReminder = Boolean(suspendReminderNote) && suspendReminderNote !== 'Belum ada catatan reminder';
                    const noteSuspend = hasReminder ? suspendReminderNote : 'Belum ada catatan reminder';
                    const repSuspend = (hasReminder && repSuspendRaw) ? repSuspendRaw : '-';
                    const tglRemindFormatted = (hasReminder && suspendReminderDate) ? formatDateDisplay(suspendReminderDate) : '';

                    return (
                      <div className="flex flex-col gap-1 text-[9px] font-medium text-orange-950 bg-orange-50 border border-orange-200 p-2 rounded-md ml-6 shadow-2xs" title={noteSuspend}>
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="flex items-start gap-1.5 min-w-0 flex-1">
                            <Icon name="pause-circle" size={10} className="text-orange-600 shrink-0 mt-0.5" />
                            <span className={`flex-1 min-w-0 whitespace-normal leading-tight pr-1 ${hasReminder ? 'font-medium text-orange-950 not-italic' : 'italic text-orange-900/60 font-normal'}`}>
                              {noteSuspend}
                            </span>
                          </div>
                          {Number(item.telatBayarHari) > 0 && (
                            <span className="shrink-0 px-1 py-0.5 rounded text-[8px] font-bold bg-rose-100/90 text-rose-700 border border-rose-200 flex items-center gap-0.5 shadow-2xs" title={`Telat bayar ${item.telatBayarHari} hari`}>
                              <Icon name="clock" size={8} className="text-rose-600" />
                              Telat {item.telatBayarHari}h
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-orange-200/70 text-[8.5px] text-orange-800 font-medium not-italic">
                          <span className="flex items-center gap-1 truncate max-w-[130px]" title={`Petugas Follow Up: ${repSuspend}`}>
                            <Icon name="user" size={9} className="text-orange-500 shrink-0" />
                            <span className="truncate">{repSuspend}</span>
                          </span>
                          <span className="flex items-center gap-1 shrink-0 font-semibold text-orange-700" title={`Tanggal Remind: ${tglRemindFormatted || '-'}`}>
                            <Icon name="calendar" size={9} className="text-orange-500 shrink-0" />
                            <span>{tglRemindFormatted ? `Remind: ${tglRemindFormatted}` : '-'}</span>
                          </span>
                        </div>
                      </div>
                    );
                  }

                  // 6. READY TO DISMANTLE
                  if (displayStatusStr === 'READY TO DISMANTLE') {
                    const { note, reporter: reminderReporter, date: reminderDate } = extractSuspendData(item);
                    const hasReminder = Boolean(note) && note !== 'Belum ada catatan reminder';
                    return (
                      <div className="ml-6 flex flex-col gap-1 text-[11px] text-slate-700">
                        <div><span className="text-slate-400">Follow Up: </span>{hasReminder ? note : 'Belum ada catatan reminder'}</div>
                        {hasReminder && reminderReporter && <div className="flex items-center gap-1 text-slate-500"><Icon name="user" size={11} />{reminderReporter}</div>}
                        {hasReminder && reminderDate && <div className="text-slate-500">Tgl: {formatDateDisplay(reminderDate)}</div>}
                      </div>
                    );
                  }
                  // 7. WAITING
                  const rawReg = item.tanggalRegistrasi || item.createdAt;
                  const tglReg = formatDateDisplay(rawReg);
                  const repWaiting = item.petugasIkr || item.petugasAktivasi || (item.namaSales && item.namaSales !== '-' ? item.namaSales : 'Daftar Mandiri');
                  const noteWaiting = item.catatanWaiting || (item.catatan && item.catatan !== item.alamat ? item.catatan : '') || 'Menunggu jadwal pasang';

                  return (
                    <div className="flex flex-col gap-1 text-[9px] font-medium text-amber-950 bg-amber-50 border border-amber-200 p-2 rounded-md ml-6 shadow-2xs" title={noteWaiting}>
                      <div className="flex items-start justify-between gap-1.5">
                        <div className="flex items-start gap-1.5 min-w-0 flex-1">
                          <Icon name="clock" size={10} className="text-amber-600 shrink-0 mt-0.5" />
                          <span className="flex-1 min-w-0 whitespace-normal leading-tight italic pr-1 text-amber-950 font-medium">
                            {noteWaiting}
                          </span>
                        </div>
                        {umurWoStr && (
                          <span className={`shrink-0 px-1 py-0.5 rounded text-[8px] font-bold flex items-center gap-0.5 shadow-2xs border ${waitingBadgeClass}`} title="Umur WO dari Tanggal Registrasi">
                            <Icon name="clock" size={8} /> {umurWoStr}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-amber-200/70 text-[8.5px] text-amber-800 font-medium not-italic">
                        <span className="flex items-center gap-1 truncate max-w-[130px]" title={`Petugas / Sales: ${repWaiting}`}>
                          <Icon name="user" size={10} className="text-amber-600 shrink-0" />
                          <span className="truncate">{repWaiting}</span>
                        </span>
                        <span className="flex items-center gap-1 shrink-0 font-semibold text-amber-800" title={`Tanggal Registrasi: ${tglReg || '-'}`}>
                          <Icon name="calendar" size={10} className="text-amber-600 shrink-0" />
                          <span>{tglReg ? `Reg: ${tglReg}` : '-'}</span>
                        </span>
                      </div>
                    </div>
                  );
                })()}

                {/* Active WO Badge (Mobile) */}
                {(() => {
                  const activeDispatch = item.activeWo || (activeWoMap && activeWoMap.get(String(item.idPelanggan || '').trim().toUpperCase()));
                  if (activeDispatch) {
                    const rawTech = String(activeDispatch.petugas || activeDispatch.username || '').replace(/^@/, '').trim();
                    const techLabel = rawTech || '-';
                    const woType = String(activeDispatch.tipe || activeDispatch.tipe_wo || '').toUpperCase();
                    const woLabel = woType === 'DISMANTLE' ? 'WO Dismantle' : woType === 'VISIT' ? 'WO Visit' : 'WO';
                    const confirmMatch = String(activeDispatch.catatan || activeDispatch.catatan_kendala || '').match(/\[Terkonfirmasi\s*[:•\-]\s*([^\]]+)\]/i);
                    const rawConfirm = confirmMatch ? confirmMatch[1].trim() : '';
                    const confirmedSchedule = rawConfirm
                      ? rawConfirm.replace(/\s*•\s*Jam\s*/gi, ' - ').replace(/\s*•\s*/g, ' - ').replace(/\b(\d{1,2}:\d{2})$/, '$1 WIB')
                      : '';
                    const badgeProps = getWoDispatchBadgeProps(activeDispatch, item);
                    if (badgeProps) {
                      return (
                        <div className="flex flex-col gap-1 ml-6">
                          <div className={`inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-md w-fit border ${badgeProps.badgeClass}`} title={badgeProps.title}>
                            <span>{woLabel}: {techLabel}</span>
                          </div>
                          {confirmedSchedule && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200/80 w-fit" title={`Jadwal terkonfirmasi: ${confirmedSchedule}`}>
                              <Icon name="check" size={10} className="text-emerald-600 shrink-0" />
                              <span><strong className="font-bold">Terkonfirmasi:</strong> <span className="font-medium">{confirmedSchedule}</span></span>
                            </span>
                          )}
                        </div>
                      );
                    }
                  }
                  return null;
                })()}

                <div className="flex items-center justify-between pt-2 border-t border-slate-50 ml-6">
                  <div className="flex gap-2">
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

                    {/* Cek Coverage HANYA untuk status WAITING, PENDING, KENDALA */}
                    {(() => {
                      const normStatus = String(displayStatusStr || '').toUpperCase();
                      const isEligible = normStatus.includes('WAITING') || normStatus.includes('PENDING') || normStatus.includes('KENDALA');
                      if (!isEligible) return null;
                      const covBadge = coverageStatusById.get(item.idPelanggan || idx);
                      return (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setSelectedCustomerForCoverage(item)}
                            className={`flex items-center text-[10px] font-semibold px-1.5 py-1 rounded transition-colors cursor-pointer ${item.latitude && item.longitude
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
                      );
                    })()}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button onClick={() => setActionModal({ type: 'detail', data: item })} className="p-1.5 bg-slate-100 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors flex items-center justify-center" title="Detail Profil">
                      <Icon name="eye" size={12} />
                    </button>
                    {(displayStatusStr === 'WAITING' || displayStatusStr === 'PENDING') && (() => {
                      const activeDispatch = item.activeWo || (activeWoMap && activeWoMap.get(String(item.idPelanggan || '').trim().toUpperCase()));
                      const confirmSrc = activeDispatch?.catatan || activeDispatch?.catatan_kendala || item.catatanWaiting || (item.catatan && item.catatan !== item.alamat ? item.catatan : '');
                      const isConfirmed = /\[Terkonfirmasi[^\]]*\]/i.test(String(confirmSrc || ''));
                      return (
                        <button
                          onClick={() => setActionModal({ type: 'confirm', data: { ...item, activeWo: item.activeWo || activeDispatch } })}
                          className={`p-1.5 rounded transition-colors flex items-center justify-center ${
                            isConfirmed
                              ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                              : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100'
                          }`}
                          title={isConfirmed ? 'Ubah / Hapus Konfirmasi Jadwal' : 'Konfirmasi Jadwal Pemasangan'}
                        >
                          <Icon name="calendar-check" size={12} />
                        </button>
                      );
                    })()}
                    <button onClick={() => setActionModal({ type: 'edit', data: item })} className="p-1.5 bg-slate-100 text-slate-600 hover:text-amber-600 hover:bg-amber-50 rounded transition-colors flex items-center justify-center" title="Edit Data">
                      <Icon name="edit" size={12} />
                    </button>
                    {(() => {
                      const woProps = getWoActionProps(displayStatusStr);
                      return (
                        <button
                          onClick={() => {
                            const activeDispatch = item.activeWo || (activeWoMap && activeWoMap.get(String(item.idPelanggan || '').trim().toUpperCase()));
                            setActionModal({
                              type: 'log',
                              data: { ...item, activeWo: item.activeWo || activeDispatch },
                              initialTask: (activeDispatch?.tipe ? activeDispatch.tipe.toLowerCase() : woProps.task)
                            });
                          }}
                          className={`p-1.5 rounded transition-colors flex items-center justify-center ${woProps.btnClass}`}
                          title={woProps.title}
                        >
                          <Icon name={woProps.icon} size={12} />
                        </button>
                      );
                    })()}
                  </div>
                </div>
              </div>
            );
          }) : (
            <div className="py-12 text-center text-slate-400">
              <Icon name="filter-x" size={48} className="mx-auto mb-4 opacity-20" />
              <p className="font-medium text-slate-600">Pelanggan tidak ditemukan</p>
              <p className="text-xs mt-1">Silakan gunakan kata kunci pencarian atau kriteria filter yang berbeda.</p>
            </div>
          )}
        </div>

        {/* === DESKTOP TABLE VIEW === */}
        <div className="hidden md:block overflow-x-auto overflow-y-auto flex-1 min-h-0">
          <table className="w-full text-sm text-left relative">
            <thead className="sticky top-0 z-30 bg-slate-50 text-slate-500 font-bold shadow-xs outline outline-1 outline-slate-200">
              <tr className="bg-slate-50">
                {/* Kolom Checkbox Header */}
                <th className="px-3 py-3.5 w-12 text-center shrink-0 bg-slate-50">
                  <div className="flex items-center justify-center">
                    <input
                      type="checkbox"
                      checked={isAllPageSelected}
                      onChange={handleSelectAllOnPage}
                      className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                  </div>
                </th>
                <th className="px-3 py-3.5 min-w-[185px] max-w-[230px] text-left text-xs uppercase tracking-wider font-bold whitespace-nowrap bg-slate-50">Informasi Pelanggan</th>
                <th className="px-4 py-3.5 min-w-[200px] max-w-[270px] text-left text-xs uppercase tracking-wider font-bold whitespace-nowrap bg-slate-50">Alamat Pelanggan</th>
                <th
                  className="px-4 py-3.5 min-w-[195px] max-w-[240px] text-left text-xs uppercase tracking-wider font-bold cursor-pointer bg-slate-50 hover:bg-slate-100 transition-colors select-none whitespace-nowrap"
                  title="Urutkan status WO: Proses WO IKR → Penugasan IKR → Menunggu Pembayaran Pertama"
                  onClick={() => {
                    setSortAgeOrder(null);
                    setCurrentPage(1);
                    setSortPartnerWoOrder(prev => prev === 'asc' ? 'desc' : (prev === 'desc' ? null : 'asc'));
                  }}
                >
                  <div className="flex items-center whitespace-nowrap">
                    Tagihan &amp; Paket
                    {sortPartnerWoOrder === 'asc' && <Icon name="chevron-up" size={14} className="ml-1 text-blue-500" />}
                    {sortPartnerWoOrder === 'desc' && <Icon name="chevron-down" size={14} className="ml-1 text-blue-500" />}
                    {!sortPartnerWoOrder && <Icon name="chevrons-up-down" size={14} className="ml-1 text-slate-300" />}
                  </div>
                </th>
                <th className="px-4 py-3.5 min-w-[145px] max-w-[190px] text-left text-xs uppercase tracking-wider font-bold whitespace-nowrap bg-slate-50">Sales &amp; IKR</th>
                <th
                  className="px-4 py-3.5 text-left text-xs uppercase tracking-wider font-bold min-w-[200px] max-w-[260px] cursor-pointer bg-slate-50 hover:bg-slate-100 transition-colors select-none whitespace-nowrap"
                  onClick={() => {
                    setSortPartnerWoOrder(null);
                    setCurrentPage(1);
                    setSortAgeOrder(prev => prev === 'asc' ? 'desc' : (prev === 'desc' ? null : 'asc'));
                  }}
                >
                  <div className="flex items-center whitespace-nowrap">
                    STATUS
                    {sortAgeOrder === 'asc' && <Icon name="chevron-up" size={14} className="ml-1 text-blue-500" />}
                    {sortAgeOrder === 'desc' && <Icon name="chevron-down" size={14} className="ml-1 text-blue-500" />}
                    {!sortAgeOrder && <Icon name="chevrons-up-down" size={14} className="ml-1 text-slate-300" />}
                  </div>
                </th>
                <th className="px-3 py-3.5 w-32 text-center text-xs uppercase tracking-wider font-bold shrink-0 whitespace-nowrap bg-slate-50">AKSI</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isPageLoading ? (
                Array.from({ length: 8 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    {/* Checkbox Skeleton */}
                    <td className="px-3 py-3 text-center w-12">
                      <div className="flex items-center justify-center">
                        <div className="w-4 h-4 rounded bg-slate-200"></div>
                      </div>
                    </td>
                    {/* Informasi Pelanggan Skeleton */}
                    <td className="px-3 py-3 min-w-[185px]">
                      <div className="space-y-1.5">
                        <div className="h-3.5 w-16 bg-slate-200 rounded"></div>
                        <div className="h-4 w-32 bg-slate-200 rounded"></div>
                        <div className="h-3 w-24 bg-slate-100 rounded"></div>
                      </div>
                    </td>
                    {/* Alamat Pelanggan Skeleton */}
                    <td className="px-4 py-3 min-w-[200px] max-w-[270px]">
                      <div className="space-y-1.5">
                        <div className="h-3.5 w-48 bg-slate-200 rounded"></div>
                        <div className="h-3 w-36 bg-slate-100 rounded"></div>
                      </div>
                    </td>
                    {/* Tagihan & Paket Skeleton */}
                    <td className="px-4 py-3 min-w-[175px]">
                      <div className="space-y-1.5">
                        <div className="h-3.5 w-28 bg-slate-200 rounded"></div>
                        <div className="h-3 w-24 bg-slate-100 rounded"></div>
                      </div>
                    </td>
                    {/* Sales & IKR Skeleton */}
                    <td className="px-4 py-3 min-w-[145px]">
                      <div className="space-y-1.5">
                        <div className="h-3.5 w-20 bg-slate-200 rounded"></div>
                        <div className="h-3 w-24 bg-slate-100 rounded"></div>
                      </div>
                    </td>
                    {/* Status Skeleton */}
                    <td className="px-4 py-3 min-w-[200px] max-w-[260px]">
                      <div className="flex items-center gap-2">
                        <div className="h-6 w-20 bg-slate-200 rounded-full"></div>
                        <div className="h-5 w-14 bg-slate-100 rounded-md"></div>
                      </div>
                    </td>
                    {/* Aksi Skeleton */}
                    <td className="px-3 py-3 text-center w-32">
                      <div className="flex justify-center gap-1.5">
                        <div className="w-7 h-7 bg-slate-100 rounded-md"></div>
                        <div className="w-7 h-7 bg-slate-100 rounded-md"></div>
                        <div className="w-7 h-7 bg-slate-100 rounded-md"></div>
                      </div>
                    </td>
                  </tr>
                ))
              ) : currentData.length > 0 ? currentData.map((item, idx) => {
                const rawAktivasi = String(item.aktivasi || '').trim().toLowerCase();
                const globalStat = String(getGlobalStatusStr(item)).toUpperCase();
                let displayStatusStr = 'WAITING';

                if (globalStat.includes('KENDALA')) displayStatusStr = 'KENDALA';
                else if (rawAktivasi === 'pending' || globalStat === 'PENDING') displayStatusStr = 'PENDING';
                else if (rawAktivasi === 'sudah') displayStatusStr = 'AKTIF';
                else if (rawAktivasi === 'belum') displayStatusStr = 'WAITING';
                else if (rawAktivasi === 'kendala') displayStatusStr = 'KENDALA';
                else if (rawAktivasi === 'ready to dismantle') displayStatusStr = 'READY TO DISMANTLE';
                else if (rawAktivasi === 'dismantled') displayStatusStr = 'DISMANTLED';
                else if (rawAktivasi === 'suspend') displayStatusStr = 'SUSPEND';
                else displayStatusStr = getGlobalStatusStr(item);

                const { issue, reporter, date } = extractKendalaData(item);
                const { note: pendingNote, reporter: pendingRep, date: pendingDate } = extractPendingData(item);
                const { reason: dismantleReason, reporter: dismantleRep, date: dismantleDate } = extractDismantleData(item);

                let umurWoStr = '';
                let isWoLama = false;
                let waitingBadgeClass = 'bg-emerald-100/90 text-emerald-800 border-emerald-300';
                const isKendalaAktif = displayStatusStr === 'KENDALA' && !['cancel', 'dibatalkan'].includes(String(item.statusPartner || '').trim().toLowerCase());
                if ((displayStatusStr === 'WAITING' || displayStatusStr === 'PENDING' || isKendalaAktif) && (item.tanggalRegistrasi || item.createdAt)) {
                  let rawDateObj = null;
                  const candidates = [item.tanggalRegistrasi, item.createdAt].filter(Boolean);
                  for (const c of candidates) {
                    const str = String(c).trim();
                    // Jika format ISO memiliki zona waktu eksplisit (mis. ...Z atau +00:00 / +07:00 dari Supabase),
                    // gunakan new Date(str) langsung agar tidak salah baca UTC sebagai waktu lokal WIB (selisih 7 jam).
                    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(str)) {
                      const dtIso = new Date(str);
                      if (!isNaN(dtIso.getTime())) {
                        rawDateObj = dtIso;
                        break;
                      }
                    }
                    const mDmy = str.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})(?:[\sT]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
                    if (mDmy) {
                      const [, d, mo, y, h = 0, mi = 0, sec = 0] = mDmy;
                      const dt = new Date(Number(y), Number(mo) - 1, Number(d), Number(h || 0), Number(mi || 0), Number(sec || 0));
                      if (!isNaN(dt.getTime())) {
                        rawDateObj = dt;
                        if (mDmy[4] !== undefined) break;
                      }
                    }
                    const mYmd = str.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[\sT]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
                    if (mYmd) {
                      const [, y, mo, d, h = 0, mi = 0, sec = 0] = mYmd;
                      const dt = new Date(Number(y), Number(mo) - 1, Number(d), Number(h || 0), Number(mi || 0), Number(sec || 0));
                      if (!isNaN(dt.getTime())) {
                        rawDateObj = dt;
                        if (mYmd[4] !== undefined) break;
                      }
                    }
                    const dt = new Date(str);
                    if (!isNaN(dt.getTime())) {
                      rawDateObj = dt;
                      if (str.includes(':') || str.includes('T')) break;
                    }
                  }

                  if (rawDateObj) {
                    const now = new Date();
                    const elapsedMs = Math.max(0, now.getTime() - rawDateObj.getTime());
                    const totalHours = Math.floor(elapsedMs / (1000 * 60 * 60));

                    if (totalHours < 24) {
                      // Kurang dari 1 hari (< 24 jam) -> HIJAU
                      umurWoStr = `${totalHours} Jam`;
                      waitingBadgeClass = 'bg-emerald-100/90 text-emerald-800 border-emerald-300';
                      isWoLama = false;
                    } else {
                      // 24 jam ke atas -> tampil dalam Hari
                      const totalDays = Math.floor(totalHours / 24);
                      if (totalDays <= 2) {
                        // 1 s/d 2 hari (24 - 71 jam) -> OREN (True Orange)
                        umurWoStr = `${totalDays} Hari`;
                        waitingBadgeClass = 'bg-orange-100 text-orange-700 border-orange-300';
                        isWoLama = false;
                      } else {
                        // Lebih dari 2 hari (>= 72 jam / 3 hari ke atas) -> MERAH
                        umurWoStr = `${totalDays} Hari`;
                        waitingBadgeClass = 'bg-rose-100/90 text-rose-700 border-rose-200';
                        isWoLama = true;
                      }
                    }
                  }
                }
                let statusColor = "bg-slate-100 text-slate-700 border-slate-200";
                if (displayStatusStr.includes("AKTIF") || displayStatusStr === "DONE") {
                  statusColor = "bg-emerald-100 text-emerald-700 border-emerald-200";
                } else if (displayStatusStr === "PENDING" || displayStatusStr.includes("PENDING")) {
                  statusColor = "bg-blue-100 text-blue-700 border-blue-200";
                } else if (displayStatusStr.includes("WAITING")) {
                  statusColor = "bg-amber-100 text-amber-700 border-amber-200";
                } else if (displayStatusStr.includes("KENDALA")) {
                  statusColor = "bg-rose-100 text-rose-700 border-rose-200";
                } else if (displayStatusStr === "SUSPEND") {
                  statusColor = "bg-orange-100 text-orange-800 border-orange-200";
                } else if (displayStatusStr === "READY TO DISMANTLE") {
                  statusColor = "bg-amber-900/10 text-amber-800 border-amber-800/30";
                } else if (displayStatusStr === "DISMANTLED") {
                  statusColor = "bg-slate-100 text-slate-500 border-slate-300 opacity-80 line-through";
                }

                const activeDispatchForWa = item.activeWo || (activeWoMap && activeWoMap.get(String(item.idPelanggan || '').trim().toUpperCase()));
                const confirmMatchForWa = String(activeDispatchForWa?.catatan || item.catatanWaiting || item.catatan || '').match(/\[Terkonfirmasi\s*[:•\-]\s*([^\]]+)\]/i);
                const confirmedLabelForWa = confirmMatchForWa ? confirmMatchForWa[1].trim().replace(/\s*•\s*Jam\s*/gi, ' - ').replace(/\s*•\s*/g, ' - ').replace(/\b(\d{1,2}:\d{2})$/, '$1 WIB') : '';
                const waLink = buildCustomerWaLink(item, displayStatusStr, currentUser, confirmedLabelForWa);

                const isSelected = selectedIds.includes(item.idPelanggan);

                return (
                  <tr key={item.idPelanggan || idx} className={`transition-colors ${isSelected ? 'bg-blue-50/60 hover:bg-blue-50/80' : 'hover:bg-slate-50'}`}>

                    {/* Checkbox Row */}
                    <td className="px-3 py-3 text-center w-12 shrink-0">
                      <div className="flex items-center justify-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => handleSelectRow(item.idPelanggan, e.target.checked)}
                          className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                        />
                      </div>
                    </td>

                    {/* 2. INFORMASI PELANGGAN */}
                    <td className="px-3 py-3 min-w-[185px] max-w-[230px] align-top">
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
                          {waLink ? (
                            <a href={waLink} target="_blank" rel="noreferrer" className="text-[11px] text-emerald-700 hover:text-emerald-800 hover:underline font-medium truncate">
                              {item.nomorHp}
                            </a>
                          ) : (
                            <span className="text-[11px] text-slate-400">-</span>
                          )}
                          {renderCopyBtn(item.nomorHp, `hp-${item.idPelanggan || idx}`, 'Salin No. HP')}
                        </div>
                        {(() => {
                          const tglAktifVal = (displayStatusStr === 'AKTIF' || displayStatusStr === 'DONE' || displayStatusStr === 'SUSPEND' || displayStatusStr === 'READY TO DISMANTLE' || displayStatusStr === 'DISMANTLED')
                            ? (item.tglAktivasi || item.timestampAktivasi || item.tglIkr)
                            : null;
                          const labelTgl = tglAktifVal ? 'Tgl Aktif' : 'Tgl Reg';
                          const rawTgl = tglAktifVal || item.tanggalRegistrasi || item.createdAt;
                          const formattedTgl = formatDateDisplay(rawTgl);
                          return (
                            <div className="text-[10px] text-slate-400 mt-0.5 leading-tight">
                              <span>{labelTgl}: </span>
                              <span className="text-slate-600 font-medium">{formattedTgl || '-'}</span>
                            </div>
                          );
                        })()}
                      </div>
                    </td>

                    {/* 3. ALAMAT PELANGGAN */}
                    <td className="px-4 py-3 min-w-[200px] max-w-[270px] align-top">
                      <div className="flex flex-col gap-1">
                        <div className="flex items-start gap-1">
                          <span className="text-[11px] text-slate-600 leading-snug line-clamp-2 break-words flex-1" title={item.alamat}>
                            {item.alamat || '-'}
                          </span>
                          {renderCopyBtn(item.alamat, `alamat-${item.idPelanggan || idx}`, 'Salin Alamat')}
                        </div>
                        {(() => {
                          const hasCoords = Boolean(item.latitude && item.longitude);
                          const latLongStr = hasCoords ? `${String(item.latitude).trim()}, ${String(item.longitude).trim()}` : '';
                          return (
                            <div className="flex items-center gap-1 min-w-0 text-[10.5px] leading-tight">
                              {hasCoords ? (
                                <>
                                  <span className="font-mono text-slate-600 truncate" title={latLongStr}>{latLongStr}</span>
                                  {renderCopyBtn(latLongStr, `latlng-${item.idPelanggan || idx}`, 'Salin Koordinat')}
                                </>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </div>
                          );
                        })()}
                        <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-0.5">
                          {item.latitude && item.longitude ? (
                            <a href={`https://maps.google.com/?q=${item.latitude},${item.longitude}`} target="_blank" rel="noreferrer" className="inline-flex items-center text-[11px] text-blue-600 hover:text-blue-700 font-semibold transition-colors">
                              <Icon name="map-pin" size={11} className="mr-1 shrink-0" /> Maps
                            </a>
                          ) : (
                            <span className="inline-flex items-center text-[11px] text-slate-400">
                              <Icon name="map-pin" size={11} className="mr-1 shrink-0" /> Maps: -
                            </span>
                          )}

                          {/* Cek Coverage HANYA untuk status WAITING, PENDING, KENDALA */}
                          {(() => {
                            const normStatus = String(displayStatusStr || '').toUpperCase();
                            const isEligible = normStatus.includes('WAITING') || normStatus.includes('PENDING') || normStatus.includes('KENDALA');
                            if (!isEligible) return null;
                            const covBadge = coverageStatusById.get(item.idPelanggan || idx);
                            return (
                              <div className="inline-flex items-center gap-1.5 w-fit">
                                <button
                                  type="button"
                                  onClick={() => setSelectedCustomerForCoverage(item)}
                                  className={`flex items-center text-[11px] font-semibold transition-colors cursor-pointer w-fit ${item.latitude && item.longitude
                                    ? 'text-blue-600 hover:text-blue-800'
                                    : 'text-slate-400 hover:text-slate-600'
                                    }`}
                                  title={item.latitude && item.longitude ? 'Cek Coverage ODP Terdekat' : 'Koordinat belum diisi'}
                                >
                                  <Icon name="radar" size={11} className={`mr-1 shrink-0 ${item.latitude && item.longitude ? 'text-blue-500' : 'text-slate-400'}`} />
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
                            );
                          })()}
                        </div>
                      </div>
                    </td>

                    {/* 4. TAGIHAN & PAKET */}
                    <td className="px-4 py-3 min-w-[195px] max-w-[240px] align-top">
                      <div className="flex flex-col gap-0.5 text-[11px] leading-snug">
                        <div className="truncate" title={item.namaPaket || '-'}>
                          <span className="text-slate-400">Paket: </span>
                          <span className="font-semibold text-slate-700">{item.namaPaket || '-'}</span>
                        </div>
                        {(item.hargaPaket !== null && item.hargaPaket !== undefined) && (
                          <div>
                            <span className="text-slate-400">Harga: </span>
                            <span className="font-medium text-slate-700">Rp {Number(item.hargaPaket).toLocaleString('id-ID')}</span>
                            {item.masaBerlaku ? <span className="text-slate-400"> / {item.masaBerlaku}h</span> : null}
                          </div>
                        )}
                        {item.tglBayar && (
                          <div>
                            <span className="text-slate-400">{(displayStatusStr.includes('AKTIF') || displayStatusStr === 'DONE') ? 'Tgl Bayar: ' : 'Bayar Terakhir: '}</span>
                            <span className="text-slate-700 font-medium">{formatDateDisplay(item.tglBayar)}</span>
                          </div>
                        )}
                        <div>
                          <span className="text-slate-400">Berakhir: </span>
                          <span className={`font-medium ${Number(item.telatBayarHari) > 0 ? 'text-rose-600 font-semibold' : 'text-slate-700'}`}>
                            {getExpDateDisplay(item) || formatDateDisplay(item.tanggalBerakhir) || '-'}
                          </span>
                        </div>
                        {(() => {
                          const sp = String(item.statusPartner || '').trim();
                          const spLower = sp.toLowerCase();
                          const isDibatalkan = spLower === 'cancel' || spLower === 'dibatalkan';
                          const isPreActivationStage = displayStatusStr === 'WAITING' || displayStatusStr === 'PENDING' || displayStatusStr === 'KENDALA';
                          const isWaitingStage = sp && !isDibatalkan && !spLower.includes('menunggu pembayaran') && !spLower.includes('belum bast') && !spLower.includes('sudah cancel apk') && !spLower.includes('sudah cancel ikr kit') && !displayStatusStr.includes('AKTIF') && displayStatusStr !== 'DONE' && displayStatusStr !== 'DISMANTLED';

                          if (isDibatalkan) {
                            return (
                              <div className="mt-1">
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold border bg-[#e02424] text-white border-transparent">
                                  Dibatalkan
                                </span>
                              </div>
                            );
                          }

                          if (spLower.includes('sudah cancel apk') || spLower.includes('sudah cancel ikr kit')) {
                            return (
                              <div className="mt-1">
                                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold border bg-indigo-600 text-white border-transparent" title="Sudah dicancel di IKR Kit, siap eskalasi pembatalan final di Dashboard Mitra">
                                  Sudah Cancel IKR Kit
                                </span>
                              </div>
                            );
                          }

                          if (isPreActivationStage) {
                            const payStatLower = String(item.statusPembayaran || '').toLowerCase();
                            const waitingLabel = (sp && !isDibatalkan)
                              ? sp
                              : ((payStatLower.includes('menunggu pembayaran') || payStatLower === 'waiting-first-payment')
                                  ? 'Menunggu Pembayaran Pertama'
                                  : '');
                            if (!waitingLabel) return null;
                            const waitingBadgeClass = spLower.includes('proses wo')
                              ? 'bg-[#158028] text-white border-transparent'
                              : (spLower.includes('penugasan')
                                  ? 'bg-[#8657f1] text-white border-transparent'
                                  : 'bg-[#0070d2] text-white border-transparent');
                            return (
                              <div className="mt-1">
                                <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap ${waitingBadgeClass}`}>
                                  {waitingLabel}
                                </span>
                              </div>
                            );
                          }

                          const isSedangDiambil = Boolean(getWoDismantleInfo(item)?.hasWo) || spLower.includes('sedang diambil');
                          const isSudahDiambil = displayStatusStr === 'DISMANTLED' && spLower.includes('sudah diambil');
                          const isDismantleStage = displayStatusStr === 'DISMANTLED' && !isSudahDiambil && !isSedangDiambil && (spLower === 'dismantle' || spLower === 'ready-to-dismantle' || spLower.includes('belum bast'));
                          const isIsolirStage = displayStatusStr === 'DISMANTLED' && !isSudahDiambil && !isSedangDiambil && (spLower === 'isolir' || spLower === 'suspend' || spLower === 'suspended');
                          const isInactiveStage = displayStatusStr === 'DISMANTLED' && !isSudahDiambil && !isSedangDiambil && (spLower === 'tidak aktif' || spLower === 'inactive');
                          const isSuspendMenungguBayar = displayStatusStr === 'SUSPEND';
                          const hasPayRow = Boolean(item.pembayaranKe || (item.statusPembayaran && (displayStatusStr.includes('AKTIF') || displayStatusStr === 'DONE')) || (Number(item.telatBayarHari) > 0 && displayStatusStr !== 'SUSPEND'));
                          if (!hasPayRow && !isWaitingStage && !isSedangDiambil && !isSudahDiambil && !isDismantleStage && !isIsolirStage && !isInactiveStage && !isSuspendMenungguBayar) return null;
                          return (
                            <div className="flex flex-col gap-0.5 mt-0.5">
                              {hasPayRow && (
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {item.statusPembayaran && (displayStatusStr.includes('AKTIF') || displayStatusStr === 'DONE') && (
                                    <span className={`text-[10px] font-semibold ${
                                      String(item.statusPembayaran).toLowerCase() === 'settle'
                                        ? 'text-emerald-600'
                                        : (String(item.statusPembayaran).toLowerCase().includes('menunggu pembayaran') || String(item.statusPembayaran).toLowerCase() === 'waiting-first-payment'
                                            ? 'text-blue-600'
                                            : 'text-amber-600')
                                    }`}>
                                      {String(item.statusPembayaran).toLowerCase() === 'settle'
                                        ? 'Lunas'
                                        : (String(item.statusPembayaran).toLowerCase() === 'waiting-first-payment'
                                            ? 'Menunggu Pembayaran Pertama'
                                            : toProperCase(item.statusPembayaran))}
                                    </span>
                                  )}
                                  {item.pembayaranKe && (displayStatusStr.includes('AKTIF') || displayStatusStr === 'DONE' || displayStatusStr === 'SUSPEND' || displayStatusStr.includes('DISMANTLE')) && !String(item.statusPembayaran || '').toLowerCase().includes('menunggu pembayaran') && String(item.statusPembayaran || '').toLowerCase() !== 'waiting-first-payment' ? (
                                    <span className="text-[10.5px] text-slate-400">Pembayaran ke: <span className="text-slate-700 font-medium">{item.pembayaranKe}</span></span>
                                  ) : null}
                                  {Number(item.telatBayarHari) > 0 && displayStatusStr !== 'SUSPEND' && (
                                    <span className="text-[10.5px] font-bold text-rose-600">Telat {item.telatBayarHari} Hari</span>
                                  )}
                                </div>
                              )}
                              {isSedangDiambil && (
                                <div className="mt-1">
                                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold border bg-[#8657f1] text-white border-transparent">
                                    Perangkat Sedang Diambil
                                  </span>
                                </div>
                              )}
                              {isSudahDiambil && (
                                <div className="mt-1">
                                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold border bg-[#0070d2] text-white border-transparent">
                                    Perangkat Sudah Diambil
                                  </span>
                                </div>
                              )}
                              {isDismantleStage && (
                                <div className="mt-1">
                                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold border bg-[#e02424] text-white border-transparent">
                                    Dismantle
                                  </span>
                                </div>
                              )}
                              {isIsolirStage && (
                                <div className="mt-1">
                                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold border bg-[#c2670a] text-white border-transparent">
                                    Isolir
                                  </span>
                                </div>
                              )}
                              {isInactiveStage && (
                                <div className="mt-1">
                                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold border bg-slate-600 text-white border-transparent">
                                    Tidak Aktif
                                  </span>
                                </div>
                              )}
                              {isSuspendMenungguBayar && (
                                <div className="mt-1">
                                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-semibold border bg-[#c2670a] text-white border-transparent">
                                    Menunggu Pembayaran
                                  </span>
                                </div>
                              )}
                              {isWaitingStage && (
                                <div className="text-[10.5px] leading-tight">
                                  <span className={`font-semibold ${
                                    spLower.includes('proses wo') ? 'text-emerald-600' : (spLower.includes('penugasan') ? 'text-violet-600' : 'text-blue-600')
                                  }`}>
                                    {sp}
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </td>

                    {/* 5. SALES & IKR */}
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
                        {(() => {
                          const activeDispatch = item.activeWo || (activeWoMap && activeWoMap.get(String(item.idPelanggan || '').trim().toUpperCase()));
                          const badgeProps = activeDispatch ? getWoDispatchBadgeProps(activeDispatch, item) : null;
                          const woType = String(activeDispatch?.tipe || activeDispatch?.tipe_wo || '').toUpperCase();
                          const separateAssignment = woType === 'VISIT' || woType === 'DISMANTLE';
                          const rawIkrDisplay = String(item.ikrPartner || item.ikr_partner || '').trim();
                          const cleanIkrDisplay = /^desnarum\s+jaya\s+akasha/i.test(rawIkrDisplay) ? '' : rawIkrDisplay;

                          if (badgeProps && separateAssignment) {
                            const rawTech = String(activeDispatch.petugas || activeDispatch.username || '').replace(/^@/, '').trim();
                            const techLabel = rawTech || '-';
                            return (
                              <>
                                <div className="truncate" title={cleanIkrDisplay || '-'}>
                                  <span className="text-slate-400">IKR: </span>
                                  <span className="text-slate-700 font-medium">{cleanIkrDisplay || '-'}</span>
                                </div>
                                <div className="mt-0.5 flex items-center gap-1 flex-wrap">
                                  <span className="text-slate-400">{woType === 'DISMANTLE' ? 'WO Dismantle:' : 'WO Visit:'}</span>
                                  <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border ${badgeProps.badgeClass}`} title={badgeProps.title}>
                                    <span>{techLabel}</span>
                                  </span>
                                </div>
                              </>
                            );
                          }

                          if (badgeProps) {
                            const rawTech = String(activeDispatch.petugas || activeDispatch.username || '').trim();
                            const techLabel = rawTech ? (rawTech.includes(' ') ? rawTech.replace(/^@/, '') : rawTech) : '-';
                            return (
                              <div className="mt-0.5 flex items-center gap-1 flex-wrap">
                                <span className="text-slate-400">IKR:</span>
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border ${badgeProps.badgeClass}`} title={badgeProps.title}>
                                  <span>WO: {techLabel}</span>
                                </span>
                              </div>
                            );
                          }

                          return (
                            <div className="truncate" title={cleanIkrDisplay || '-'}>
                              <span className="text-slate-400">IKR: </span>
                              <span className="text-slate-700 font-medium">{cleanIkrDisplay || '-'}</span>
                            </div>
                          );
                        })()}
                      </div>
                    </td>
                    <td className="px-4 py-3 min-w-[210px] max-w-[270px] align-top">
                      <div className="flex flex-col items-start gap-1.5">
                        {/* BARIS 1: PILL STATUS & AKSI CEPAT */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${statusColor}`}>
                            {displayStatusStr === 'READY TO DISMANTLE' ? 'DISMANTLE' : displayStatusStr}
                          </span>

                          {(displayStatusStr === 'WAITING' || displayStatusStr === 'PENDING' || displayStatusStr === 'KENDALA') && umurWoStr && (
                            <span className={`text-[10px] font-semibold ${isWoLama ? 'text-rose-600' : 'text-slate-500'}`} title={`Umur WO: ${umurWoStr}`}>
                              {umurWoStr}
                            </span>
                          )}

                          {displayStatusStr === 'SUSPEND' && Number(item.telatBayarHari) > 0 && (
                            <span className="text-[10px] font-semibold text-rose-600" title={`Telat bayar ${item.telatBayarHari} hari`}>
                              {item.telatBayarHari} Hari
                            </span>
                          )}
                        </div>

                        {/* BARIS 2: KETERANGAN BERSIH (TANPA KOTAK CARD & TANPA ODP) */}
                        {(() => {
                          const progress = getCustomerProgress(item, progressWoIndex);
                          if (!['none', 'completed'].includes(progress.state)) {
                            return <WoProgressSummary progress={progress} />;
                          }
                          if (displayStatusStr === 'AKTIF' || displayStatusStr.includes('AKTIF') || displayStatusStr === 'DONE') {
                            const repAkt = item.petugasAktivasi || item.petugasIkr || (item.namaSales && item.namaSales !== '-' ? item.namaSales : '-');
                            return (
                              <div className="text-[11px] leading-snug text-slate-600">
                                <span className="text-slate-400">Petugas: </span>
                                <span className="font-medium text-slate-700">{repAkt}</span>
                              </div>
                            );
                          }

                          let label = 'Catatan';
                          let noteText = '-';
                          let metaUser = '';
                          let metaDateLabel = 'Tgl';
                          let metaDate = '';

                          if (displayStatusStr === 'PENDING') {
                            const notePending = pendingNote || item.catatanPending || (item.issueKendala && item.issueKendala !== item.alamat ? item.issueKendala : '');
                            noteText = (notePending || '').replace(/^pending\s*[:\-]\s*/i, '').trim() || 'Menunggu jadwal pasang';
                            metaUser = pendingRep || item.reporterPending || item.reporter_pending || '-';
                            metaDate = formatDateDisplay(pendingDate || item.tanggalPending || item.tanggal_pending || '');
                            label = 'Pending';
                          } else if (displayStatusStr === 'KENDALA') {
                            const displayKendalaText = item.issueKendala || issue || 'Terkendala di lapangan';
                            noteText = (displayKendalaText || '').replace(/^kendala\s*[:\-]\s*/i, '').trim() || 'Terkendala di lapangan';
                            metaUser = reporter || item.reporterKendala || item.reporter_kendala || '-';
                            metaDate = formatDateDisplay(date || item.tanggalKendala || item.tanggal_kendala || '');
                            label = 'Kendala';
                          } else if (displayStatusStr === 'DISMANTLED' || displayStatusStr === 'DISMANTLE') {
                            noteText = dismantleReason || 'Perangkat dismantled';
                            metaUser = dismantleRep || '-';
                            metaDate = formatDateDisplay(dismantleDate);
                            label = 'Alasan';
                          } else if (displayStatusStr === 'SUSPEND' || displayStatusStr === 'READY TO DISMANTLE') {
                            const { note: suspendReminderNote, reporter: repSuspendRaw, date: suspendReminderDate } = extractSuspendData(item);
                            const hasReminder = Boolean(suspendReminderNote) && suspendReminderNote !== 'Belum ada catatan reminder';
                            noteText = hasReminder ? suspendReminderNote : 'Belum ada catatan reminder';
                            metaUser = (hasReminder && repSuspendRaw) ? repSuspendRaw : '-';
                            metaDate = (hasReminder && suspendReminderDate) ? formatDateDisplay(suspendReminderDate) : '';
                            label = 'Follow Up';
                          } else {
                            const rawNoteWaiting = item.catatanWaiting || (item.catatan && item.catatan !== item.alamat ? item.catatan : '');
                            noteText = rawNoteWaiting ? String(rawNoteWaiting).replace(/\s*•?\s*\[Terkonfirmasi[^\]]*\]/gi, '').trim() : '';
                            label = 'Catatan';
                            const actLog = waitingActivityMap.get(String(item.idPelanggan || '').trim().toUpperCase());
                            const waitingUser = actLog?.user || item.petugasIkr || item.petugasAktivasi || item.reporterPending || item.reporterKendala || '';
                            if (noteText || waitingUser) {
                              metaUser = waitingUser || '-';
                              metaDateLabel = 'Tgl';
                              metaDate = formatDateDisplay(actLog?.date || item.updatedAt || item.createdAt || '');
                            } else {
                              metaUser = '';
                              metaDate = '';
                            }
                          }

                          return (
                            <div className="flex flex-col gap-0.5 text-[11px] leading-snug w-full">
                              {noteText && (
                                <div className="line-clamp-2 break-words text-slate-700" title={noteText}>
                                  <span className="text-slate-400">{label}: </span>
                                  <span className="font-medium">{noteText}</span>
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
                                    <span className="shrink-0" title={`${metaDateLabel}: ${metaDate}`}>
                                      <span className="text-slate-400">{metaDateLabel}: </span>
                                      <span className="text-slate-600 font-medium">{metaDate}</span>
                                    </span>
                                  )}
                                </div>
                              )}
                              {(() => {
                                const activeDispatch = item.activeWo || (activeWoMap && activeWoMap.get(String(item.idPelanggan || '').trim().toUpperCase()));
                                const confirmSource = activeDispatch?.catatan || activeDispatch?.catatan_kendala || item.catatanWaiting || (item.catatan && item.catatan !== item.alamat ? item.catatan : '');
                                const confirmMatch = String(confirmSource || '').match(/\[Terkonfirmasi\s*[:•\-]\s*([^\]]+)\]/i);
                                const rawConfirm = confirmMatch ? confirmMatch[1].trim() : '';
                                const confirmedSchedule = rawConfirm
                                  ? rawConfirm.replace(/\s*•\s*Jam\s*/gi, ' - ').replace(/\s*•\s*/g, ' - ').replace(/\b(\d{1,2}:\d{2})$/, '$1 WIB')
                                  : '';
                                if (!confirmedSchedule) return null;
                                return (
                                  <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200/80 w-fit" title={`Jadwal terkonfirmasi: ${confirmedSchedule}`}>
                                    <Icon name="check" size={10} className="text-emerald-600 shrink-0" />
                                    <span><strong className="font-bold">Terkonfirmasi:</strong> <span className="font-medium">{confirmedSchedule}</span></span>
                                  </span>
                                );
                              })()}
                            </div>
                          );
                        })()}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-center w-32 shrink-0 whitespace-nowrap">
                      <div className="flex justify-center items-center gap-1 opacity-90 group-hover:opacity-100 transition-opacity">
                        {(displayStatusStr === 'WAITING' || displayStatusStr === 'PENDING') && (() => {
                          const activeDispatch = item.activeWo || (activeWoMap && activeWoMap.get(String(item.idPelanggan || '').trim().toUpperCase()));
                          const confirmSrc = activeDispatch?.catatan || activeDispatch?.catatan_kendala || item.catatanWaiting || (item.catatan && item.catatan !== item.alamat ? item.catatan : '');
                          const isConfirmed = /\[Terkonfirmasi[^\]]*\]/i.test(String(confirmSrc || ''));
                          return (
                            <button
                              type="button"
                              onClick={() => setActionModal({ type: 'confirm', data: { ...item, activeWo: item.activeWo || activeDispatch } })}
                              className={`p-1.5 rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                                isConfirmed
                                  ? 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-2xs'
                                  : 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100'
                              }`}
                              title={isConfirmed ? 'Ubah / Hapus Konfirmasi Jadwal' : 'Konfirmasi Jadwal Pemasangan'}
                              aria-label={`Konfirmasi jadwal ${item.namaPelanggan || item.idPelanggan}`}
                            >
                              <Icon name="calendar-check" size={15} />
                            </button>
                          );
                        })()}
                        {(() => {
                          const woProps = getWoActionProps(displayStatusStr);
                          return (
                            <button
                              type="button"
                              onClick={() => {
                                const activeDispatch = item.activeWo || (activeWoMap && activeWoMap.get(String(item.idPelanggan || '').trim().toUpperCase()));
                                setActionModal({
                                  type: 'log',
                                  data: { ...item, activeWo: item.activeWo || activeDispatch },
                                  initialTask: (activeDispatch?.tipe ? activeDispatch.tipe.toLowerCase() : woProps.task)
                                });
                              }}
                              className={`p-1.5 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${woProps.btnClass}`}
                              title={woProps.title}
                              aria-label={woProps.title}
                            >
                              <Icon name={woProps.icon} size={15} />
                            </button>
                          );
                        })()}
                        {displayStatusStr === 'KENDALA' && (() => {
                          const spLowRow = String(item.statusPartner || '').toLowerCase();
                          if (!spLowRow.includes('penugasan ikr') && !spLowRow.includes('proses wo')) return null;
                          return (
                            <button
                              type="button"
                              onClick={() => setCancelWoTargets([item])}
                              className="p-1.5 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                              title="Batalkan WO di APK Starlite IKR"
                              aria-label={`Batalkan WO IKR ${item.namaPelanggan || item.idPelanggan}`}
                            >
                              <Icon name="x-circle" size={15} />
                            </button>
                          );
                        })()}
                        <button type="button" onClick={() => setActionModal({ type: 'edit', data: item })} className="p-1.5 bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" title="Edit Data" aria-label={`Edit data ${item.namaPelanggan || item.idPelanggan}`}><Icon name="edit" size={15} /></button>
                        <button type="button" onClick={() => setActionModal({ type: 'detail', data: item })} className="p-1.5 bg-slate-100 text-slate-600 hover:bg-slate-200 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500" title="Detail Profil" aria-label={`Detail profil ${item.namaPelanggan || item.idPelanggan}`}><Icon name="chevron-right" size={15} /></button>
                      </div>
                    </td>
                  </tr>
                );
              }) : (
                <tr>
                  <td colSpan="7" className="px-6 py-16 text-center text-slate-400">
                    <Icon name="filter-x" size={48} className="mx-auto mb-4 opacity-20" />
                    <p className="font-medium text-slate-600">Pelanggan tidak ditemukan</p>
                    <p className="text-xs mt-1">Silakan gunakan kata kunci pencarian atau kriteria filter yang berbeda.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="shrink-0 mt-auto px-3 sm:px-4 py-2.5 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center justify-start gap-2 sm:gap-2.5 text-xs text-slate-500">
          <div className="flex items-center gap-1.5 sm:order-2">
            <button
              onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
              disabled={isPageLoading || currentPage === 1}
              className="px-3 sm:px-3.5 py-1.5 border border-slate-200 bg-white font-bold rounded-md hover:bg-slate-50 shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
            >
              Prev
            </button>
            <button
              onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
              disabled={isPageLoading || currentPage === totalPages || totalPages === 0}
              className="px-3 sm:px-3.5 py-1.5 border border-slate-200 bg-white font-bold rounded-md hover:bg-slate-50 shadow-2xs disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
            >
              Next
            </button>
          </div>
          {isPageLoading ? (
            <span className="flex items-center gap-2 text-slate-500 font-medium sm:order-1">
              <span className="w-3.5 h-3.5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></span>
              Memuat data pelanggan...
            </span>
          ) : (
            <span className="bg-white px-2.5 sm:px-3 py-1.5 rounded-md border border-slate-200 shadow-2xs text-slate-600 tabular-nums text-[11px] sm:text-xs sm:order-1">
              <strong className="text-slate-800">{filteredData.length > 0 ? startIndex + 1 : 0}-{Math.min(endIndex, filteredData.length)}</strong> / <strong className="text-slate-800">{filteredData.length.toLocaleString('id-ID')}</strong>
              <span className="hidden sm:inline mx-2 text-slate-300">|</span>
              <span className="hidden sm:inline">Hal <strong className="text-slate-800">{currentPage}</strong> / {totalPages || 1}</span>
            </span>
          )}
        </div>

        {/* MODAL AKSI (PASTIKAN SEMUA KABEL TERSAMBUNG DI SINI) */}
        {actionModal.type && (
          <ActionModal
            type={actionModal.type}
            data={actionModal.data}
            initialTask={actionModal.initialTask}
            onClose={(shouldRefresh) => {
              setActionModal({ type: null, data: null, initialTask: null });
              if (shouldRefresh === true) onRefresh();
            }}
            onGoToCoverage={onGoToCoverage}
            visitData={visitData}
            onGoToHistory={onGoToHistory}

            // Kabel penghubung aksi lokal
            onLocalPelangganUpdate={onLocalPelangganUpdate}
            onLocalVisitUpdate={onLocalVisitUpdate}
            onLocalWoDispatchAdd={onLocalWoDispatchAdd}
            onLocalWoDispatchDelete={onLocalWoDispatchDelete}
            woDispatchData={woDispatchData}
            petugasList={petugasList}
            odpData={odpData}
            detailPoData={poReleaseData || []}
            currentUser={currentUser}
          />
        )}

        {/* --- RENDER MODAL UPDATE MASSAL --- */}
        {showMassUpdate && (
          <MassUpdateModal
            selectedData={pelangganData.filter(item => selectedIds.includes(item.idPelanggan))}
            onClose={(shouldRefresh) => {
              setShowMassUpdate(false);
              setSelectedIds([]); // Kosongkan pilihan otomatis saat modal ditutup
              if (shouldRefresh === true) {
                onRefresh();
              }
            }}
            onLocalPelangganUpdate={onLocalPelangganUpdate}
            currentUser={currentUser}
          />
        )}

        {/* --- RENDER MODAL HAPUS MASSAL --- */}
        {showMassDelete && (
          <MassDeleteModal
            selectedData={pelangganData.filter(item => selectedIds.includes(item.idPelanggan))}
            onClose={(shouldRefresh) => {
              setShowMassDelete(false);
              setSelectedIds([]); // Kosongkan pilihan otomatis saat modal ditutup
              if (shouldRefresh === true) {
                onRefresh();
              }
            }}
            onLocalPelangganDelete={onLocalPelangganDelete}
          />
        )}

        {/* --- RENDER MODAL QUICK SCAN COVERAGE --- */}
        {isQuickScanOpen && (
          <QuickScanCoverageModal
            customers={selectedIds.length > 0 ? filteredData.filter(item => selectedIds.includes(item.idPelanggan)) : filteredData}
            allCustomers={pelangganData}
            odpData={odpData}
            initialFilterStatus={filterStatus}
            onClose={() => setIsQuickScanOpen(false)}
            onLocalPelangganUpdate={onLocalPelangganUpdate}
            currentUser={currentUser}
          />
        )}

        {/* --- RENDER MODAL CEK COVERAGE PELANGGAN LANGSUNG DARI LIST --- */}
        {selectedCustomerForCoverage && (
          <CustomerCoverageModal
            customer={selectedCustomerForCoverage}
            odpData={odpData}
            onClose={() => setSelectedCustomerForCoverage(null)}
          />
        )}

        {/* --- RENDER MODAL DETAIL RIWAYAT BROADCAST CS PUSAT --- */}
        {selectedBroadcastItem && (
          <BroadcastDetailModal
            isOpen={Boolean(selectedBroadcastItem)}
            onClose={() => setSelectedBroadcastItem(null)}
            data={selectedBroadcastItem}
          />
        )}

        {/* --- RENDER MODAL CANCEL WO APK STARLITE IKR --- */}
        <CancelStarliteWoModal
          isOpen={cancelWoTargets.length > 0}
          customers={cancelWoTargets}
          onClose={() => {
            setCancelWoTargets([]);
          }}
          onSuccess={(updatedIds) => {
            if (Array.isArray(updatedIds) && updatedIds.length > 0 && onLocalPelangganUpdate) {
              const idSet = new Set(updatedIds.map(id => String(id).toUpperCase().trim()));
              const updatedRows = (pelangganData || [])
                .filter(p => idSet.has(String(p.idPelanggan || p.id_pelanggan || '').toUpperCase().trim()))
                .map(p => ({
                  ...p,
                  idPelanggan: p.idPelanggan || p.id_pelanggan,
                  statusPartner: 'Sudah Cancel IKR Kit',
                }));
              if (updatedRows.length > 0) {
                onLocalPelangganUpdate(updatedRows);
              }
            }
            setSelectedIds([]);
          }}
        />

        {/* MODAL AKSI (PASTIKAN SEMUA KABEL TERSAMBUNG DI SINI) */}

      </div>
    </div>
  );
}

export default DatabaseView;
