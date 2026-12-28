import React, { useState, useEffect, useRef, useCallback } from 'react';
import ReactDOM from 'react-dom';
import MobileBottomSheet from './components/MobileBottomSheet';
import { supabase } from './supabaseClient';
import Icon from './components/Icon';
import { cleanOdpStr } from './utils';
import { logActivity } from './services/activityLogService';

// Services & Sync
import { fetchPartnerBastToday, getCachedBastToday, getTodayWibDateString } from './services/partnerBastService.js';
import { fetchOpenPartnerVisits } from './services/partnerVisitService.js';
import { syncSalesFromPartnerApi } from './services/partnerSalesService.js';
import { syncNewCustomersFast } from './services/partnerNewCustomerService.js';
import { syncDismantlingFast } from './services/partnerDismantleService.js';
import { syncCanceledCustomersFast } from './services/partnerCancelService.js';
import { syncSuspendCustomersFast } from './services/partnerSuspendService.js';
import { syncOntReplacementsFast } from './services/partnerReinstallationService.js';
import { fetchAllOspTickets } from './services/ospTicketService.js';

// Modular Views & Modals
import LoginView from './components/LoginView';
import DashboardView from './components/DashboardView';
import DatabaseView from './components/DatabaseView';
import WorkOrderView from './components/WorkOrderView';
import { OverviewView } from './components/OverviewView.jsx';
import OkupansiView from './components/OkupansiView';
import DataGangguanView from './components/DataGangguanView';
import CoverageGISView from './components/CoverageGISView.jsx';
import CustomerMapView from './components/CustomerMapView';
import TeamPerformanceView from './components/TeamPerformanceView';
import GamasDashboardView from './components/GamasDashboardView';
import PreRegisterPortalView from './components/PreRegisterPortalView';
import UserManagementView from './components/UserManagementView';
import AiDeceView from './components/AiDeceView';
import WhatsNewModal from './components/WhatsNewModal';
import { VersionUpdateNotifier } from './components/VersionUpdateNotifier';
import OpsAiChatWidget from './components/OpsAiChatWidget';

// Parsers, Cache, & Helpers
import {
  parseSupabaseDocument,
  parseSupabaseOdpDocument,
  parseSupabaseVisitDocument,
  parseSupabasePoRelease,
  parseSupabasePetugasDocument,
  deduplicateVisitData
} from './utils/supabaseParsers.js';
import {
  getCachedData,
  setCachedData,
  scheduleCachedData
} from './utils/cacheManager.js';
import {
  toProperCase,
  getGlobalStatusStr
} from './utils/customerHelpers.js';

// --- FUNGSI UTAMA APP ---
function App({ currentUser: propCurrentUser, onLogout }) {
  const [currentUser, setCurrentUser] = useState(() => {
    if (propCurrentUser) return propCurrentUser;
    try {
      const stored = localStorage.getItem('otas_user');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (propCurrentUser) {
      setCurrentUser(propCurrentUser);
    } else {
      try {
        const stored = localStorage.getItem('otas_user');
        if (stored) setCurrentUser(JSON.parse(stored));
      } catch (err) {
        console.warn('Gagal membaca data otas_user:', err);
      }
    }
  }, [propCurrentUser]);

  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [dashboardDate, setDashboardDate] = useState(() => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  });
  const profileDropdownRef = useRef(null);

  // Close profile dropdown saat klik di luar
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (profileDropdownRef.current && !profileDropdownRef.current.contains(event.target)) {
        setIsProfileOpen(false);
      }
    };
    if (isProfileOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [isProfileOpen]);

  // Ekstrak data profil untuk header
  const userDisplayName = currentUser?.nama_lengkap || currentUser?.name || currentUser?.username || 'Superuser';
  const userUsername = currentUser?.username || 'admin';
  const userRole = currentUser?.role || 'user';
  const userSektor = currentUser?.sektor || 'Semua';
  const userStasiun = currentUser?.stasiun || 'Semua';

  const getUserInitials = (name, username) => {
    if (name) {
      const parts = name.trim().split(/\s+/);
      if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
      if (parts[0].length >= 2) return parts[0].substring(0, 2).toUpperCase();
      return parts[0][0].toUpperCase();
    }
    if (username) return username.substring(0, 2).toUpperCase();
    return 'SU';
  };

  const formatRoleLabel = (role) => {
    switch (role) {
      case 'admin': return 'Admin';
      case 'supervisor': return 'Supervisor';
      case 'team_leader': return 'Team Leader';
      case 'helpdesk': return 'Helpdesk';
      case 'teknisi': return 'Teknisi';
      default: return role ? (role.charAt(0).toUpperCase() + role.slice(1)) : 'User';
    }
  };

  const getRoleBadgeClass = (role) => {
    switch (role) {
      case 'admin': return 'bg-purple-50 text-purple-700 border-purple-200';
      case 'supervisor': return 'bg-indigo-50 text-indigo-700 border-indigo-200';
      case 'team_leader': return 'bg-blue-50 text-blue-700 border-blue-200';
      case 'helpdesk': return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'teknisi': return 'bg-teal-50 text-teal-700 border-teal-200';
      default: return 'bg-slate-50 text-slate-700 border-slate-200';
    }
  };

  // Self-healing: Unregister any service workers to prevent cache issues
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then(registrations => {
        for (let registration of registrations) {
          registration.unregister().then(success => {
            if (success) {
              console.log('Unregistered old Service Worker to prevent caching bugs.');
              window.location.reload();
            }
          });
        }
      });
    }
  }, []);

  const tabToPath = {
    'dashboard': '/dashboard',
    'performansi': '/performansi',
    'overview': '/overview',
    'database': '/data-pelanggan',
    'work-order': '/data-work-order',
    'peta-pelanggan': '/peta-pelanggan',
    'okupansi': '/data-okupansi',
    'gangguan': '/data-gangguan',
    'gamas': '/monitoring-gamas',
    'team': '/data-petugas',
    'coverage': '/odp-coverage',
    'aidece': '/customer-lookup',
    'pre-register': '/pre-register',
    'user-management': '/user-management'
  };

  const pathToTab = {
    ...Object.fromEntries(Object.entries(tabToPath).map(([k, v]) => [v, k])),
    '/pre_register': 'pre-register',
    '/pre-register': 'pre-register',
    '/data_work_order': 'work-order',
    '/user-management': 'user-management',
    '/user_management': 'user-management',
    '/management-user': 'user-management'
  };

  // Mengambil tab awal dari URL browser saat refresh (dengan proteksi akses admin)
  const getInitialTab = () => {
    const path = window.location.pathname;
    const initial = pathToTab[path] || 'dashboard';
    if (initial === 'user-management' && userRole !== 'admin') {
      return 'dashboard';
    }
    return initial;
  };

  const [activeTab, setActiveTabState] = useState(getInitialTab());

  // Setter kustom untuk mengubah State dan URL sekaligus
  const setActiveTab = (tab) => {
    // Proteksi: Hanya role admin yang boleh membuka tab user-management
    if (tab === 'user-management' && userRole !== 'admin') {
      tab = 'dashboard';
    }
    setActiveTabState(tab);
    const newPath = tabToPath[tab] || '/dashboard';
    if (window.location.pathname !== newPath) {
      window.history.pushState({ tab }, '', newPath);
    }
  };

  // Mendengarkan tombol Back/Forward browser
  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname;
      let targetTab = pathToTab[path] || 'dashboard';
      if (targetTab === 'user-management' && userRole !== 'admin') {
        targetTab = 'dashboard';
        window.history.replaceState({ tab: 'dashboard' }, '', '/dashboard');
      }
      setActiveTabState(targetTab);
    };
    window.addEventListener('popstate', handlePopState);

    // Saat komponen dimount, paksa sinkronisasi URL awal jika berada di root ('/')
    if (window.location.pathname === '/') {
      window.history.replaceState({ tab: activeTab }, '', tabToPath[activeTab]);
    }

    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeTab, userRole]);

  // Proteksi aktif tab user-management: redirect otomatis jika role bukan admin
  useEffect(() => {
    if (activeTab === 'user-management' && userRole !== 'admin') {
      setActiveTab('dashboard');
    }
  }, [activeTab, userRole]);

  // KEEP-ALIVE TAB CACHE: Menjaga tab yang telah dikunjungi tetap tersimpan di memori (anti-lag & preserve scroll/filters)
  const [visitedTabs, setVisitedTabs] = useState(() => new Set([getInitialTab()]));

  useEffect(() => {
    setVisitedTabs(prev => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });

    // Trigger resize agar peta Leaflet menyesuaikan ukuran instan saat tab dibuka
    if (activeTab === 'peta-pelanggan' || activeTab === 'coverage') {
      const timer = setTimeout(() => {
        window.dispatchEvent(new Event('resize'));
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [activeTab]);

  const [initialDatabaseStatusFilter, setInitialDatabaseStatusFilter] = useState('');
  const [initialDatabaseStationFilter, setInitialDatabaseStationFilter] = useState('');

  // Hitung jumlah tiket visit partner yang OPEN/berjalan untuk live badge di menu Data Gangguan sidebar
  const [openPartnerVisitCount, setOpenPartnerVisitCount] = useState(0);

  // Hitung jumlah tiket gamas aktif (bukan Selesai / Batal) untuk live badge di menu Monitoring Gamas sidebar
  const [activeGamasCount, setActiveGamasCount] = useState(0);
  // Status apakah masih ada tiket gamas yang butuh penanganan di lapangan (merah), atau semuanya sudah Selesai WO / Menunggu Validasi (hijau)
  const [hasUrgentGamas, setHasUrgentGamas] = useState(false);

  // Hitung jumlah registrasi petugas berstatus Pending (khusus Admin) untuk badge sidebar Monitoring Tim & tombol Kelola Petugas
  const [pendingPetugasCount, setPendingPetugasCount] = useState(0);

  const refreshPendingPetugasCount = useCallback(async () => {
    if (userRole !== 'admin') {
      setPendingPetugasCount(0);
      return;
    }
    try {
      const { count, error } = await supabase
        .from('list_petugas')
        .select('id', { count: 'exact', head: true })
        .ilike('status', 'pending');
      if (!error && typeof count === 'number') {
        setPendingPetugasCount(count);
      }
    } catch (_e) { }
  }, [userRole]);

  const refreshOpenPartnerVisits = () => {
    fetchOpenPartnerVisits().then(res => {
      if (res && res.success && typeof res.count === 'number') {
        setOpenPartnerVisitCount(res.count);
      }
    }).catch(() => { });
  };

  const refreshActiveGamasCount = () => {
    fetchAllOspTickets().then(res => {
      if (res && res.success && Array.isArray(res.data)) {
        const active = res.data.filter(t => {
          const st = String(t.status || '').toLowerCase();
          const rawSt = String(t.rawStatus || t.raw?.status || '').toLowerCase();
          return st !== 'selesai' && st !== 'batal' && rawSt !== 'validated' && rawSt !== 'canceled';
        });

        // Cek apakah ada tiket aktif yang perbaikannya masih berlangsung di lapangan (urgent)
        // Jika statusnya 'Menunggu Validasi' atau penugasannya 'Selesai WO' (atau rawStatus done/waiting_validation), perbaikan lapangan sudah selesai
        const isDoneOrWaitingValidation = (t) => {
          const st = String(t.status || '').toLowerCase();
          const rawSt = String(t.rawStatus || t.raw?.status || '').toLowerCase();
          const lastSt = String(t.lastStatus || '').toLowerCase();
          const penugasan = String(t.penugasanBadge || '').toLowerCase();
          const vSt = String(t.visit?.status || '').toLowerCase();
          const vLast = String(t.visit?.last_status || '').toLowerCase();

          return (
            st === 'menunggu validasi' ||
            st === 'done' ||
            rawSt === 'done' ||
            rawSt === 'waiting_validation' ||
            lastSt === 'finish' ||
            lastSt === 'waiting_validation' ||
            penugasan === 'selesai wo' ||
            vSt === 'finish' ||
            vSt === 'waiting_validation' ||
            vLast === 'finish'
          );
        };

        const urgent = active.filter(t => !isDoneOrWaitingValidation(t));

        setActiveGamasCount(active.length);
        setHasUrgentGamas(urgent.length > 0);
      }
    }).catch(() => { });
  };

  // Auto-sync histori penggantian ONT (reinstallation & visit) di latar belakang
  const syncOntReplacementsAuto = useCallback(async () => {
    try {
      const res = await syncOntReplacementsFast();
      if (res && res.success && res.totalCustomers > 0 && res.updatedMap) {
        setData(prev => {
          const nextPelanggan = (prev.pelangganData || []).map(p => {
            const cid = String(p.idPelanggan || '').trim().toUpperCase();
            const upd = res.updatedMap[cid];
            if (!upd) return p;
            return {
              ...p,
              historyPenggantianOnt: upd.historyPenggantianOnt,
              history_penggantian_ont: upd.historyPenggantianOnt,
              ...(upd.snOnt ? { snOnt: upd.snOnt } : {})
            };
          });
          setCachedData('otas_pelanggan_cache_v15', nextPelanggan);
          return { ...prev, pelangganData: nextPelanggan };
        });
      }
    } catch (err) {
      console.warn('[AUTO SYNC ONT] Gagal sinkronisasi histori penggantian ONT:', err?.message || err);
    }
  }, []);

  useEffect(() => {
    refreshPendingPetugasCount();
    if (userRole !== 'admin') return;
    const intervalPendingPetugas = setInterval(() => {
      if (!document.hidden) refreshPendingPetugasCount();
    }, 60000);
    return () => clearInterval(intervalPendingPetugas);
  }, [userRole, refreshPendingPetugasCount]);

  useEffect(() => {
    let isMounted = true;
    refreshOpenPartnerVisits();
    refreshActiveGamasCount();
    const initialOntTimer = setTimeout(() => {
      if (isMounted && !document.hidden) syncOntReplacementsAuto();
    }, 5000);

    const intervalVisits = setInterval(() => {
      if (!document.hidden) refreshOpenPartnerVisits();
    }, 60000);
    const intervalGamas = setInterval(() => {
      if (!document.hidden) refreshActiveGamasCount();
    }, 60000);
    const intervalOnt = setInterval(() => {
      if (!document.hidden) syncOntReplacementsAuto();
    }, 300000);

    return () => {
      isMounted = false;
      clearTimeout(initialOntTimer);
      clearInterval(intervalVisits);
      clearInterval(intervalGamas);
      clearInterval(intervalOnt);
    };
  }, [syncOntReplacementsAuto]);

  // SISTEM INFORMASI FITUR BARU (WHAT'S NEW)
  const CURRENT_APP_VERSION = 'v2.8.0';
  const [isWhatsNewOpen, setIsWhatsNewOpen] = useState(false);
  const [hasUnseenFeatures, setHasUnseenFeatures] = useState(false);

  useEffect(() => {
    try {
      const lastSeen = localStorage.getItem('opstracker_last_seen_version');
      if (lastSeen !== CURRENT_APP_VERSION) {
        setHasUnseenFeatures(true);
        // Munculkan otomatis satu kali setelah 1 detik
        const timer = setTimeout(() => {
          setIsWhatsNewOpen(true);
        }, 1000);
        return () => clearTimeout(timer);
      }
    } catch (e) {
      console.warn('Gagal membaca local storage versi fitur', e);
    }
  }, []);

  const handleCloseWhatsNew = (dontShowAgain = true) => {
    setIsWhatsNewOpen(false);
    if (dontShowAgain) {
      try {
        localStorage.setItem('opstracker_last_seen_version', CURRENT_APP_VERSION);
        setHasUnseenFeatures(false);
      } catch (e) { }
    }
  };

  const handleTryFeatureFromWhatsNew = (targetTab = 'team', dontShowAgain = true) => {
    handleCloseWhatsNew(dontShowAgain);
    if (['team', 'gamas', 'coverage', 'peta-pelanggan', 'dashboard', 'database', 'gangguan', 'overview', 'okupansi'].includes(targetTab)) {
      setActiveTab(targetTab);
    } else {
      setActiveTab('team');
    }
  };
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => typeof window !== 'undefined' ? window.innerWidth >= 1024 : false);
  const [isLoading, setIsLoading] = useState(true);
  const [isBackgroundSyncing, setIsBackgroundSyncing] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('Menghubungkan ke Server...');
  const [showForceClose, setShowForceClose] = useState(false);
  const [fetchError, setFetchError] = useState(null);

  const [data, setData] = useState({
    dailyProgress: [], petugasData: [], odpData: [],
    recentHistory: [], stationData: [], pelangganData: [], visitData: [],
    teknisiData: getCachedData('otas_teknisi_cache') || [],
    woDispatchData: getCachedData('otas_wo_dispatch_cache') || []
  });

  const [lastSyncedTime, setLastSyncedTime] = useState(new Date());
  const [salesSyncToast, setSalesSyncToast] = useState({ show: false, message: '', type: 'success' });

  // --- LIVE BAST PARTNER STARLITE (STATE GLOBAL APP UNTUK AUTO-SYNC) ---
  const [partnerBastData, setPartnerBastData] = useState(() => getCachedBastToday()?.data || []);
  const [isBastLoading, setIsBastLoading] = useState(false);
  const [bastLastSync, setBastLastSync] = useState(() => getCachedBastToday()?.lastSync || null);
  const bastRealtimeDebounceRef = useRef(null);
  const pelangganEventQueueRef = useRef([]);
  const pelangganFlushTimerRef = useRef(null);

  const loadPartnerBast = useCallback(async (force = false, silent = false) => {
    if (!silent) setIsBastLoading(true);
    try {
      const todayWib = getTodayWibDateString();
      const res = await fetchPartnerBastToday(todayWib, force);
      if (res && res.success && Array.isArray(res.data)) {
        if (res.data.length > 0 || res.isComplete) {
          setPartnerBastData(prev => (res.data.length > 0 || res.isComplete ? res.data : prev));
        }
        setBastLastSync(res.lastSync || new Date());
        return res;
      }
    } catch (err) {
      console.warn("Gagal load BAST partner:", err);
    } finally {
      if (!silent) setIsBastLoading(false);
    }
  }, []);

  // Auto-sync BAST setiap 3 menit di latar belakang (dilewati saat tab tidak aktif)
  useEffect(() => {
    loadPartnerBast(false);

    const intervalBast = setInterval(() => {
      if (!document.hidden) {
        loadPartnerBast(true, true);
      }
    }, 180000);

    return () => clearInterval(intervalBast);
  }, [loadPartnerBast]);

  const [coverageTarget, setCoverageTarget] = useState(null);

  const handleGoToCoverage = (lat, lng) => {
    setCoverageTarget({ lat, lng });
    setActiveTab('coverage');
  };

  const handleGoToHistory = (idPelanggan) => {
    sessionStorage.setItem('otas_history_search', idPelanggan);
    setActiveTab('gangguan');
  };

  // ========================================================
  // FUNGSI BARU: UPDATE LOKAL (TANPA LOADING 15 DETIK)
  // ========================================================
  const handleLocalPelangganUpdate = (updatedItems) => {
    const itemsArray = Array.isArray(updatedItems) ? updatedItems : (updatedItems ? [updatedItems] : []);
    if (itemsArray.length === 0) return;
    setData(prevData => {
      const newPelangganData = [...prevData.pelangganData];
      itemsArray.forEach(updatedItem => {
        if (!updatedItem) return;
        const targetId = String(updatedItem.idPelanggan || updatedItem.id_pelanggan || '').trim().toUpperCase();
        if (!targetId) return;
        const idx = newPelangganData.findIndex(p => String(p.idPelanggan || p.id_pelanggan || '').trim().toUpperCase() === targetId);
        if (idx !== -1) {
          // Jika ID ditemukan (Mode Edit/Update Massal), timpa data lamanya
          newPelangganData[idx] = { ...newPelangganData[idx], ...updatedItem };
        } else {
          // Jika ID TIDAK ditemukan (Mode Tambah Pelanggan Baru), sisipkan di baris paling atas
          newPelangganData.unshift(updatedItem);
        }
      });
      setCachedData('otas_pelanggan_cache_v15', newPelangganData);
      return { ...prevData, pelangganData: newPelangganData };
    });
  };

  // ========================================================
  // FUNGSI BARU: HAPUS LOKAL (TANPA LOADING)
  // ========================================================
  const handleLocalPelangganDelete = (deletedIds) => {
    const idsArray = Array.isArray(deletedIds) ? deletedIds : (deletedIds ? [deletedIds] : []);
    if (idsArray.length === 0) return;
    setData(prevData => {
      // 1. Seragamkan ID yang dihapus jadi huruf besar semua & tanpa spasi
      const normalizedDeletedIds = idsArray.map(id => String(id).trim().toUpperCase());

      // 2. Saring data: Buang data yang ID-nya cocok dengan daftar hapus
      const newPelangganData = prevData.pelangganData.filter(p => {
        const currentId = String(p.idPelanggan || p.id_pelanggan || '').trim().toUpperCase();
        return !normalizedDeletedIds.includes(currentId);
      });

      return { ...prevData, pelangganData: newPelangganData };
    });
  };

  // ========================================================
  // FUNGSI BARU: UPDATE PENUGASAN HARIAN WO DISPATCH LOKAL
  // ========================================================
  const handleLocalWoDispatchAdd = (woItem) => {
    if (!woItem) return;
    setData(prevData => {
      const prevWo = prevData.woDispatchData || [];
      const targetId = String(woItem.id_pelanggan || woItem.idPelanggan || '').trim().toUpperCase();
      const targetType = String(woItem.tipe_wo || woItem.tipeWo || '').toUpperCase();
      const filtered = prevWo.filter(w => !(
        String(w.id_pelanggan || w.idPelanggan || '').trim().toUpperCase() === targetId &&
        String(w.tipe_wo || w.tipeWo || '').toUpperCase() === targetType
      ));
      const newWoList = [woItem, ...filtered];
      setCachedData('otas_wo_dispatch_cache', newWoList);
      return {
        ...prevData,
        woDispatchData: newWoList
      };
    });
  };

  const handleLocalWoDispatchDelete = (idOrCustomerId) => {
    if (!idOrCustomerId) return;
    setData(prevData => {
      const prevWo = prevData.woDispatchData || [];
      const newWoList = prevWo.filter(w => {
        if (typeof idOrCustomerId === 'number') {
          return w.id !== idOrCustomerId;
        }
        const wCustId = String(w.id_pelanggan || w.idPelanggan || '').trim().toUpperCase();
        return String(w.id) !== String(idOrCustomerId) && wCustId !== String(idOrCustomerId).trim().toUpperCase();
      });
      setCachedData('otas_wo_dispatch_cache', newWoList);
      return {
        ...prevData,
        woDispatchData: newWoList
      };
    });
  };

  const handleLocalWoDispatchUpdate = (targetIdOrCustId, updateFields) => {
    if (!targetIdOrCustId) return;
    setData(prevData => {
      const prevWo = prevData.woDispatchData || [];
      const newWoList = prevWo.map(w => {
        const matchesId = typeof targetIdOrCustId === 'number' && w.id === targetIdOrCustId;
        const matchesCust = String(w.id_pelanggan || w.idPelanggan || '').trim().toUpperCase() === String(targetIdOrCustId).trim().toUpperCase();
        if (matchesId || matchesCust) {
          return { ...w, ...updateFields };
        }
        return w;
      });
      setCachedData('otas_wo_dispatch_cache', newWoList);
      return {
        ...prevData,
        woDispatchData: newWoList
      };
    });
  };

  // PERBAIKAN: Fungsi penanganan aksi visit lokal (Add, Resolve, Delete) dengan sinkronisasi ke Supabase
  const handleLocalVisitAction = async (actionType, payload) => {
    const now = new Date();
    const localTimestamp = now.getFullYear() + '-' +
      String(now.getMonth() + 1).padStart(2, '0') + '-' +
      String(now.getDate()).padStart(2, '0') + ' ' +
      String(now.getHours()).padStart(2, '0') + ':' +
      String(now.getMinutes()).padStart(2, '0') + ':' +
      String(now.getSeconds()).padStart(2, '0');

    setData(prevData => {
      const newVisitData = [...(prevData.visitData || [])];

      if (actionType === 'add') {
        const rawNoWo = payload.noWo || payload.no_wo || '';
        const rawTipeVisit = payload.tipeVisit || payload.tipe_visit || (rawNoWo ? 'WO_VISIT' : 'PROAKTIF');
        newVisitData.unshift({
          ...payload,
          status: payload.status || 'OPEN',
          timestamp: payload.timestamp || localTimestamp,
          tindakan: payload.tindakan || '',
          material: payload.material || '',
          noWo: rawNoWo,
          no_wo: rawNoWo,
          tipeVisit: rawTipeVisit,
          tipe_visit: rawTipeVisit
        });
      } else if (actionType === 'resolve') {
        const idx = newVisitData.findIndex(v =>
          (v.id && payload.id && v.id === payload.id) ||
          (v.timestamp && payload.timestamp && v.timestamp === payload.timestamp && String(v.idPelanggan) === String(payload.idPelanggan)) ||
          (String(v.idPelanggan) === String(payload.idPelanggan) && v.status === 'OPEN')
        );
        if (idx !== -1) {
          newVisitData[idx] = {
            ...newVisitData[idx],
            status: 'DONE',
            tindakan: payload.tindakan || payload.perbaikan || '',
            material: payload.material || payload.usedMaterials || '',
            penyebab: payload.penyebab || newVisitData[idx].penyebab || '',
            petugas: payload.petugas || newVisitData[idx].petugas || '',
            waktuClose: localTimestamp
          };
        }
      } else if (actionType === 'delete') {
        return {
          ...prevData,
          visitData: newVisitData.filter(v =>
            !(
              (v.id && payload.id && v.id === payload.id) ||
              (v.timestamp && payload.timestamp && v.timestamp === payload.timestamp && String(v.idPelanggan) === String(payload.idPelanggan)) ||
              (String(v.idPelanggan) === String(payload.idPelanggan))
            )
          )
        };
      }

      setCachedData('otas_visit_cache_v5', newVisitData);
      return { ...prevData, visitData: newVisitData };
    });

    // Supabase direct database mutation
    try {
      if (actionType === 'add') {
        const { error: visitInsertErr } = await supabase.from('log_visit').insert({
          timestamp: payload.timestamp || localTimestamp,
          id_pelanggan: payload.idPelanggan || '',
          nama_pelanggan: payload.namaPelanggan || '',
          stasiun: payload.stasiun || '',
          keluhan: payload.keluhan || '',
          catatan: payload.catatan || '',
          status_visit: payload.status || 'OPEN',
          odp: payload.odpAktual || payload.odp || '',
          port: payload.portOdp || payload.port || '',
          sn_ont: payload.snOnt || '',
          nomor_hp: payload.nomorHp || payload.nomor_hp || payload.kontak || '',
          latitude: payload.latitude || '',
          longitude: payload.longitude || '',
          penyebab: payload.penyebab || '',
          perbaikan: payload.tindakan || payload.perbaikan || '',
          used_materials: payload.material || payload.usedMaterials || '',
          petugas: payload.petugas || '',
          evidence: payload.evidence || payload.fotoEvidence || '',
          no_wo: payload.noWo || payload.no_wo || null,
          tipe_visit: payload.tipeVisit || payload.tipe_visit || (payload.noWo ? 'WO_VISIT' : 'PROAKTIF')
        });
        if (visitInsertErr) throw visitInsertErr;

        // Audit Trail Log ke activity_logs
        logActivity({
          module: 'Data Gangguan',
          action: 'BUAT_TIKET_GANGGUAN',
          description: `Membuat tiket gangguan pelanggan ${payload.idPelanggan || '-'} (${payload.namaPelanggan || 'Pelanggan'}) - Keluhan: ${payload.keluhan || '-'}${payload.petugas ? ` - Teknisi: ${payload.petugas}` : ''}`,
          metadata: {
            idPelanggan: payload.idPelanggan,
            namaPelanggan: payload.namaPelanggan,
            stasiun: payload.stasiun,
            keluhan: payload.keluhan,
            petugas: payload.petugas,
            noWo: payload.noWo || payload.no_wo,
            tipeVisit: payload.tipeVisit || payload.tipe_visit
          }
        });
      } else if (actionType === 'resolve') {
        let q = supabase.from('log_visit').update({
          status_visit: 'DONE',
          perbaikan: payload.tindakan || payload.perbaikan || '',
          used_materials: payload.material || payload.usedMaterials || '',
          penyebab: payload.penyebab || '',
          petugas: payload.petugas || '',
          waktu_close: localTimestamp
        });
        if (payload.id) {
          q = q.eq('id', payload.id);
        } else if (payload.idPelanggan) {
          q = q.eq('id_pelanggan', payload.idPelanggan);
          if (payload.timestamp) {
            q = q.eq('timestamp', payload.timestamp);
          }
        }
        await q;

        // Audit Trail Log ke activity_logs
        logActivity({
          module: 'Data Gangguan',
          action: 'RESOLVE_GANGGUAN',
          description: `Menyelesaikan tiket gangguan pelanggan ${payload.idPelanggan || '-'} (${payload.namaPelanggan || 'Pelanggan'}) - Tindakan: ${payload.tindakan || payload.perbaikan || 'Selesai'}`,
          metadata: {
            idPelanggan: payload.idPelanggan,
            namaPelanggan: payload.namaPelanggan,
            tindakan: payload.tindakan || payload.perbaikan,
            material: payload.material || payload.usedMaterials,
            petugas: payload.petugas
          }
        });
      } else if (actionType === 'delete') {
        let q = supabase.from('log_visit').delete();
        if (payload.id) {
          q = q.eq('id', payload.id);
        } else if (payload.idPelanggan) {
          q = q.eq('id_pelanggan', payload.idPelanggan);
          if (payload.timestamp) {
            q = q.eq('timestamp', payload.timestamp);
          }
        }
        await q;

        // Audit Trail Log ke activity_logs
        logActivity({
          module: 'Data Gangguan',
          action: 'HAPUS_TIKET_GANGGUAN',
          description: `Menghapus tiket gangguan pelanggan ${payload.idPelanggan || '-'} (${payload.namaPelanggan || 'Pelanggan'})`,
          metadata: {
            idPelanggan: payload.idPelanggan,
            namaPelanggan: payload.namaPelanggan,
            id: payload.id,
            timestamp: payload.timestamp
          }
        });
      }
    } catch (dbErr) {
      console.warn("Supabase visit sync error:", dbErr);
    }
  };

  // ========================================================
  // ========================================================
  // PERBAIKAN: LOGIKA BACKGROUND FETCHING DENGAN SUPABASE
  // ========================================================
  const fetchAllSupabaseData = async (tableName, selectColumns = '*', orderCol = null, maxPages = 50) => {
    let allData = [];
    let start = 0;
    const limit = 1000; // Limit default PostgREST adalah 1000
    let hasMore = true;
    let pageCount = 0;

    while (hasMore && pageCount < maxPages) {
      let attempts = 0;
      let res = null;

      while (attempts < 3) {
        try {
          let query = supabase
            .from(tableName)
            .select(selectColumns);

          if (orderCol) {
            query = query.order(orderCol, { ascending: true, nullsFirst: false });
          }

          const response = await query.range(start, start + limit - 1);
          if (response.error) throw response.error;
          res = response;
          break;
        } catch (err) {
          attempts++;
          if (attempts >= 3) throw err;
          // Jeda backoff otomatis jika jaringan sesaat terputus / net::ERR_NETWORK_CHANGED
          await new Promise(resolve => setTimeout(resolve, attempts * 800));
        }
      }

      const data = res?.data;
      if (data && data.length > 0) {
        allData = [...allData, ...data];
      }

      pageCount++;
      // Jika data yang didapat kurang dari 1000, berarti sudah di halaman terakhir
      if (!data || data.length < limit) {
        hasMore = false;
      } else {
        start += limit;
      }
    }

    return allData;
  };

  const fetchData = async (force = false) => {
    const isForce = force === true;
    setFetchError(null);
    setShowForceClose(false);
    setLoadingMessage('Menghubungkan ke Database...');

    try {
      if (isForce) {
        setCachedData('otas_pelanggan_cache_v15', null);
        setCachedData('otas_pelanggan_cache_v13', null);
        setCachedData('otas_pelanggan_cache_v12', null);
        setCachedData('otas_odp_cache_v5', null);
        setCachedData('otas_station_cache', null);
        setCachedData('otas_po_release_cache', null);
        setCachedData('otas_detail_po_cache', null);
        setCachedData('otas_visit_cache_v5', null);
        setCachedData('otas_visit_cache_v4', null);
        setCachedData('otas_visit_cache', null);
        setCachedData('otas_visit_cache_v3', null);
        setCachedData('otas_teknisi_cache', null);
        setCachedData('otas_wo_dispatch_cache', null);
      }

      // 1. Cek Data Lokal (Supabase & GAS Cache)
      let parsedPelanggan = getCachedData('otas_pelanggan_cache_v15');
      // Validasi cache pelanggan: total pelanggan riil > 5.000, memiliki updatedAt, dan sudah menyertakan kolom Tagihan/Paket (namaPaket).
      if (parsedPelanggan && (parsedPelanggan.length < 5000 || !parsedPelanggan.some(p => p.updatedAt) || !parsedPelanggan.some(p => p.namaPaket))) {
        parsedPelanggan = null;
        setCachedData('otas_pelanggan_cache_v15', null);
      }

      if (isForce) {
        setCachedData('otas_station_cache', null);
      }

      let parsedOdp = getCachedData('otas_odp_cache_v5');
      let cachedStation = isForce ? null : getCachedData('otas_station_cache');
      let cachedDetailPo = getCachedData('otas_po_release_cache') || getCachedData('otas_detail_po_cache');
      let cachedVisit = getCachedData('otas_visit_cache_v5');
      // Invalidate stale cache jika data visit lama belum menyertakan informasi noWo
      if (cachedVisit && cachedVisit.length > 0 && !cachedVisit.some(v => v.noWo || v.no_wo)) {
        cachedVisit = null;
        setCachedData('otas_visit_cache_v5', null);
      }
      let cachedTeknisi = getCachedData('otas_teknisi_cache');
      // Invalidate stale cache jika data teknisi belum memiliki chatId/username Telegram atau berasal dari list_petugas
      if (cachedTeknisi && cachedTeknisi.length > 0 && !cachedTeknisi.some(t => t.chatId || t.chat_id)) {
        cachedTeknisi = null;
        setCachedData('otas_teknisi_cache', null);
      }
      let cachedWoDispatch = isForce ? null : getCachedData('otas_wo_dispatch_cache');

      const hasCache = parsedPelanggan && parsedOdp && cachedVisit && cachedDetailPo && cachedStation;

      // Jika data sudah ada (dari state atau cache), jangan munculkan layar loading penuh
      if (!hasCache && data.pelangganData.length === 0) {
        setIsLoading(true);
      } else {
        setIsLoading(false);
        setIsBackgroundSyncing(true);
      }

      // Hydrate state langsung jika cache lokal tersedia
      if (parsedPelanggan || parsedOdp || cachedStation || cachedVisit || cachedDetailPo || cachedTeknisi || cachedWoDispatch) {
        setData(prev => ({
          ...prev,
          pelangganData: parsedPelanggan || prev.pelangganData,
          odpData: parsedOdp || prev.odpData,
          stationData: cachedStation?.length > 0 ? cachedStation : prev.stationData,
          detailPoData: cachedDetailPo?.length > 0 ? cachedDetailPo : prev.detailPoData,
          visitData: cachedVisit?.length > 0 ? cachedVisit : prev.visitData,
          teknisiData: cachedTeknisi?.length > 0 ? cachedTeknisi : prev.teknisiData,
          woDispatchData: (cachedWoDispatch && cachedWoDispatch.length > 0) ? cachedWoDispatch : prev.woDispatchData
        }));
      }

      if (!parsedPelanggan || !parsedOdp || !cachedVisit || !cachedDetailPo || !cachedTeknisi || !cachedStation || !cachedWoDispatch || !cachedWoDispatch.length) {
        // Ambil data langsung dari tabel Supabase
        const pelangganColumnsWithBilling = 'id_pelanggan,nama_pelanggan,nomor_hp,alamat,stasiun,odp,port_odp,latitude,longitude,status_ikr,status_aktivasi,tanggal_registrasi,tgl_ikr,tgl_aktivasi,tanggal_kendala,petugas_aktivasi,petugas_ikr,reporter_kendala,issue_kendala,catatan,kabel_precon,sn_ont,foto_rumah_pelanggan,foto_ont_terpasang,tanggal_berakhir,telat_bayar_hari,nama_paket,harga_paket,kecepatan_paket,masa_berlaku,tgl_bayar,tgl_terbit,tgl_jatuh_tempo,pembayaran_ke,status_pembayaran,no_invoice,total_tagihan,lead_sales,brand_ont,pppoe_username,nama_sales,ikr_partner,tahap_pembangunan,tanggal_dismantle,reason_dismantle,foto_dismantle,created_at,updated_at,catatan_pending,reporter_pending,tanggal_pending,catatan_suspend,reporter_suspend,tanggal_suspend,wo_dismantle,status_partner,history_penggantian_ont';
        const pelangganColumnsWithSuspend = 'id_pelanggan,nama_pelanggan,nomor_hp,alamat,stasiun,odp,port_odp,latitude,longitude,status_ikr,status_aktivasi,tanggal_registrasi,tgl_ikr,tgl_aktivasi,tanggal_kendala,petugas_aktivasi,petugas_ikr,reporter_kendala,issue_kendala,catatan,kabel_precon,sn_ont,foto_rumah_pelanggan,foto_ont_terpasang,tanggal_berakhir,telat_bayar_hari,nama_sales,ikr_partner,tahap_pembangunan,tanggal_dismantle,reason_dismantle,foto_dismantle,created_at,updated_at,catatan_pending,reporter_pending,tanggal_pending,catatan_suspend,reporter_suspend,tanggal_suspend,wo_dismantle,status_partner,history_penggantian_ont';
        const pelangganColumnsWithIkrPartner = 'id_pelanggan,nama_pelanggan,nomor_hp,alamat,stasiun,odp,port_odp,latitude,longitude,status_ikr,status_aktivasi,tanggal_registrasi,tgl_ikr,tgl_aktivasi,tanggal_kendala,petugas_aktivasi,petugas_ikr,reporter_kendala,issue_kendala,catatan,kabel_precon,sn_ont,foto_rumah_pelanggan,foto_ont_terpasang,tanggal_berakhir,telat_bayar_hari,nama_sales,ikr_partner,tahap_pembangunan,tanggal_dismantle,reason_dismantle,foto_dismantle,created_at,updated_at,catatan_pending,reporter_pending,tanggal_pending,wo_dismantle,status_partner';
        const pelangganColumnsWithDismantle = 'id_pelanggan,nama_pelanggan,nomor_hp,alamat,stasiun,odp,port_odp,latitude,longitude,status_ikr,status_aktivasi,tanggal_registrasi,tgl_ikr,tgl_aktivasi,tanggal_kendala,petugas_aktivasi,petugas_ikr,reporter_kendala,issue_kendala,catatan,kabel_precon,sn_ont,foto_rumah_pelanggan,foto_ont_terpasang,tanggal_berakhir,telat_bayar_hari,nama_sales,tahap_pembangunan,tanggal_dismantle,reason_dismantle,foto_dismantle,created_at,updated_at,catatan_pending,reporter_pending,tanggal_pending,wo_dismantle,status_partner';
        const pelangganColumnsWithPending = 'id_pelanggan,nama_pelanggan,nomor_hp,alamat,stasiun,odp,port_odp,latitude,longitude,status_ikr,status_aktivasi,tanggal_registrasi,tgl_ikr,tgl_aktivasi,tanggal_kendala,petugas_aktivasi,petugas_ikr,reporter_kendala,issue_kendala,catatan,kabel_precon,sn_ont,foto_rumah_pelanggan,foto_ont_terpasang,tanggal_berakhir,telat_bayar_hari,nama_sales,tahap_pembangunan,tanggal_dismantle,reason_dismantle,foto_dismantle,created_at,updated_at,catatan_pending,reporter_pending,tanggal_pending,status_partner';
        const pelangganColumnsBase = 'id_pelanggan,nama_pelanggan,nomor_hp,alamat,stasiun,odp,port_odp,latitude,longitude,status_ikr,status_aktivasi,tanggal_registrasi,tgl_ikr,tgl_aktivasi,tanggal_kendala,petugas_aktivasi,petugas_ikr,reporter_kendala,issue_kendala,catatan,kabel_precon,sn_ont,foto_rumah_pelanggan,foto_ont_terpasang,tanggal_berakhir,telat_bayar_hari,nama_sales,tahap_pembangunan,tanggal_dismantle,reason_dismantle,foto_dismantle,created_at,updated_at,catatan_pending,reporter_pending,tanggal_pending,status_partner';

        const fetchPelangganSafe = async () => {
          try {
            return await fetchAllSupabaseData('data_pelanggan', pelangganColumnsWithBilling, 'id_pelanggan');
          } catch (_errBilling) {
            try {
              return await fetchAllSupabaseData('data_pelanggan', pelangganColumnsWithSuspend, 'id_pelanggan');
            } catch (_errSuspend) {
              try {
                return await fetchAllSupabaseData('data_pelanggan', pelangganColumnsWithIkrPartner, 'id_pelanggan');
              } catch (_errIkr) {
                try {
                  return await fetchAllSupabaseData('data_pelanggan', pelangganColumnsWithDismantle, 'id_pelanggan');
                } catch (colErr) {
                  try {
                    return await fetchAllSupabaseData('data_pelanggan', pelangganColumnsWithPending, 'id_pelanggan');
                  } catch (_e) {
                    return await fetchAllSupabaseData('data_pelanggan', pelangganColumnsBase, 'id_pelanggan');
                  }
                }
              }
            }
          }
        };
        const odpColumns = 'id,label,latitude,longitude,port_terpakai,tahap_pembangunan,kapasitas,kode_odp,kode_odc,stasiun';

        const [supabasePelanggan, supabaseOdp, supabaseVisit, supabasePo, supabasePetugas, supabaseStations, supabaseWoDispatch] = await Promise.all([
          parsedPelanggan ? Promise.resolve(null) : fetchPelangganSafe(),
          parsedOdp ? Promise.resolve(null) : fetchAllSupabaseData('odp', odpColumns, 'label'),
          fetchAllSupabaseData('log_visit', '*', 'id').catch(() => null),
          cachedDetailPo ? Promise.resolve(null) : fetchAllSupabaseData('po_release', '*', 'id'),
          cachedTeknisi ? Promise.resolve(null) : fetchAllSupabaseData('petugas', '*', 'nama').catch(() => fetchAllSupabaseData('list_petugas', '*', 'full_name')).catch(() => null),
          cachedStation ? Promise.resolve(null) : fetchAllSupabaseData('starlite_station_counts', '*', 'stasiun').catch(() => null),
          fetchAllSupabaseData('log_wo_dispatch', '*', 'id').catch(() => null)
        ]);

        if (supabasePelanggan) {
          parsedPelanggan = supabasePelanggan.map(parseSupabaseDocument);
          setCachedData('otas_pelanggan_cache_v15', parsedPelanggan);
        }
        if (supabaseOdp) {
          const rawParsed = supabaseOdp.map(parseSupabaseOdpDocument);
          const uniq = new Map();
          rawParsed.forEach(o => {
            const k = cleanOdpStr(o.kodeOdp || o.label);
            if (k && !uniq.has(k)) uniq.set(k, o);
          });
          parsedOdp = Array.from(uniq.values());
          setCachedData('otas_odp_cache_v5', parsedOdp);
        }
        if (supabaseVisit && supabaseVisit.length > 0) {
          cachedVisit = deduplicateVisitData(supabaseVisit.map(parseSupabaseVisitDocument));
          setCachedData('otas_visit_cache_v5', cachedVisit);
        }
        if (supabasePo && supabasePo.length > 0) {
          cachedDetailPo = supabasePo.map(parseSupabasePoRelease);
          setCachedData('otas_po_release_cache', cachedDetailPo);
          setCachedData('otas_detail_po_cache', cachedDetailPo);
        }
        if (supabasePetugas && supabasePetugas.length > 0) {
          cachedTeknisi = supabasePetugas.map(parseSupabasePetugasDocument);
          setCachedData('otas_teknisi_cache', cachedTeknisi);
        }
        if (supabaseStations && supabaseStations.length > 0) {
          cachedStation = supabaseStations.map(s => ({
            stasiun: toProperCase(s.stasiun || ''),
            sektor: s.sektor || '',
            activeCount: Number(s.active_count || 0),
            kodeStasiun: s.kode_stasiun || '',
            lastSyncedAt: s.last_synced_at || null
          }));
          setCachedData('otas_station_cache', cachedStation);
        }
        if (supabaseWoDispatch) {
          cachedWoDispatch = supabaseWoDispatch;
          setCachedData('otas_wo_dispatch_cache', cachedWoDispatch);
        }

        setData(prev => ({
          ...prev,
          pelangganData: parsedPelanggan || prev.pelangganData,
          odpData: parsedOdp || prev.odpData,
          stationData: (cachedStation && cachedStation.length > 0) ? cachedStation : prev.stationData,
          detailPoData: cachedDetailPo || prev.detailPoData,
          visitData: cachedVisit || prev.visitData,
          teknisiData: (cachedTeknisi && cachedTeknisi.length > 0) ? cachedTeknisi : prev.teknisiData,
          woDispatchData: cachedWoDispatch || prev.woDispatchData || []
        }));
      }

      // ── TRIGGER SINKRONISASI PARTNER (TARIK CEPAT PELANGGAN BARU, UPDATE NAMA SALES, WO DISMANTLE, & BAST) ──
      if (isForce) {
        setIsBackgroundSyncing(true);
        setSalesSyncToast({
          show: true,
          type: 'syncing',
          message: 'Menyinkronkan data...'
        });

        // Jalankan Sinkronisasi Cepat Pelanggan Baru, nama sales, WO Dismantle, Isolir (Suspend), dan BAST secara paralel
        Promise.allSettled([
          syncNewCustomersFast({
            pelangganList: parsedPelanggan || data.pelangganData,
            maxPagesPerStation: 5
          }),
          syncSalesFromPartnerApi({
            pelangganList: parsedPelanggan || data.pelangganData,
            maxPages: 4
          }),
          syncDismantlingFast({
            pelangganList: parsedPelanggan || data.pelangganData
          }),
          syncSuspendCustomersFast({
            pelangganList: parsedPelanggan || data.pelangganData
          }),
          syncCanceledCustomersFast({
            pelangganList: parsedPelanggan || data.pelangganData
          }),
          syncOntReplacementsFast({
            pelangganList: parsedPelanggan || data.pelangganData
          }),
          loadPartnerBast(true, true)
        ]).then(([newCustSettled, salesSettled, dismantleSettled, suspendSettled, _canceledSettled, ontSettled, bastSettled]) => {
          const newCustRes = newCustSettled.status === 'fulfilled' ? newCustSettled.value : null;
          const salesRes = salesSettled.status === 'fulfilled' ? salesSettled.value : null;
          const dismantleRes = dismantleSettled.status === 'fulfilled' ? dismantleSettled.value : null;
          const suspendRes = suspendSettled.status === 'fulfilled' ? suspendSettled.value : null;
          const ontRes = ontSettled.status === 'fulfilled' ? ontSettled.value : null;
          const bastRes = bastSettled.status === 'fulfilled' ? bastSettled.value : null;

          const totalBaru = newCustRes?.newCount || 0;
          const newActiveCount = newCustRes?.newActiveCount || 0;
          const updatedActiveCount = newCustRes?.updatedActiveCount || 0;
          const updatedWaitingStageCount = newCustRes?.updatedWaitingStageCount || 0;
          const salesUpdatedCount = salesRes?.updatedCount || 0;
          const dismantleUpdatedCount = dismantleRes?.updatedCount || 0;
          const suspendUpdatedCount = suspendRes?.updatedCount || 0;
          const suspendReactivatedCount = suspendRes?.reactivatedCount || 0;
          const ontUpdatedCount = ontRes?.totalCustomers || 0;
          const ontSnUpdatedCount = ontRes?.snUpdatedCount || 0;
          const bastCount = bastRes?.count || bastRes?.data?.length || 0;

          // 1. Jika ada pelanggan baru yang ditarik, status aktif/stage waiting diperbarui, WO dismantle, Isolir/Reaktivasi, atau Histori Ganti ONT diperbarui, ambil ulang data_pelanggan dari Supabase
          if (totalBaru > 0 || updatedActiveCount > 0 || updatedWaitingStageCount > 0 || dismantleUpdatedCount > 0 || suspendUpdatedCount > 0 || suspendReactivatedCount > 0 || ontUpdatedCount > 0) {
            fetchAllSupabaseData('data_pelanggan', '*', 'id_pelanggan').then(freshRows => {
              if (freshRows && freshRows.length > 0) {
                const parsed = freshRows.map(parseSupabaseDocument);
                setCachedData('otas_pelanggan_cache_v15', parsed);
                setData(prev => ({
                  ...prev,
                  pelangganData: parsed
                }));
              }
            }).catch(e => console.warn('[SYNC PARTNER] Gagal refetch pelanggan baru / WO dismantle / Isolir:', e));
          }

          // 2. Perbarui nama sales & IKR partner jika ada yang berubah
          if (salesRes && salesRes.success && (salesUpdatedCount > 0 || (salesRes.salesMap && Object.keys(salesRes.salesMap).length > 0) || (salesRes.ikrMap && Object.keys(salesRes.ikrMap).length > 0))) {
            try {
              if (salesUpdatedCount > 0) {
                logActivity({
                  module: 'Data Pelanggan',
                  action: 'SYNC_PARTNER_SALES',
                  description: `Sinkronisasi Web Partner: Memperbarui nama sales & IKR partner pada ${salesUpdatedCount} pelanggan`,
                  metadata: {
                    totalDiupdate: salesUpdatedCount,
                    sumber: 'API Partner Starlite (Sales & IKR Partner)'
                  }
                });
              }
            } catch (errLog) {
              console.warn('Gagal log sync sales:', errLog);
            }
            const updatedSalesMap = new Map();
            const updatedIkrMap = new Map();

            if (salesRes.updatedList && salesRes.updatedList.length > 0) {
              salesRes.updatedList.forEach(u => {
                const uid = String(u.id_pelanggan).trim().toUpperCase();
                if (u.nama_sales) updatedSalesMap.set(uid, u.nama_sales);
                if (u.ikr_partner) updatedIkrMap.set(uid, u.ikr_partner);
              });
            }
            if (salesRes.salesMap) {
              Object.entries(salesRes.salesMap).forEach(([id, s]) => {
                if (s && s !== 'Daftar Mandiri' && s !== '-') updatedSalesMap.set(String(id).trim().toUpperCase(), s);
              });
            }
            if (salesRes.ikrMap) {
              Object.entries(salesRes.ikrMap).forEach(([id, ikr]) => {
                if (ikr && ikr !== '-') updatedIkrMap.set(String(id).trim().toUpperCase(), ikr);
              });
            }

            setData(prev => {
              let hasChanges = false;
              const nextList = (prev.pelangganData || []).map(p => {
                const id = String(p.idPelanggan || p.id_pelanggan || '').trim().toUpperCase();
                let pSales = p.namaSales || p.nama_sales || '';
                let pIkr = p.ikrPartner || p.ikr_partner || '';
                let itemChanged = false;

                if (updatedSalesMap.has(id)) {
                  const s = updatedSalesMap.get(id);
                  const cur = String(pSales).trim();
                  if (!cur || cur === '-' || cur.toLowerCase() === 'daftar mandiri' || cur !== s) {
                    pSales = s;
                    itemChanged = true;
                  }
                }

                if (updatedIkrMap.has(id)) {
                  const ikrVal = updatedIkrMap.get(id);
                  const curIkr = String(pIkr).trim();
                  if (!curIkr || curIkr === '-' || curIkr !== ikrVal) {
                    pIkr = ikrVal;
                    itemChanged = true;
                  }
                }

                if (itemChanged) {
                  hasChanges = true;
                  return {
                    ...p,
                    namaSales: pSales,
                    nama_sales: pSales,
                    sales: pSales,
                    ikrPartner: pIkr,
                    ikr_partner: pIkr
                  };
                }
                return p;
              });

              if (hasChanges) {
                setCachedData('otas_pelanggan_cache_v15', nextList);
                return { ...prev, pelangganData: nextList };
              }
              return prev;
            });
          }

          // 3. Tampilkan pesan Toast hasil yang komprehensif
          const messageParts = [];
          if (totalBaru > 0) {
            const activeDetail = newActiveCount > 0 ? ` (${newActiveCount} sudah aktif)` : '';
            messageParts.push(`${totalBaru} pelanggan baru berhasil ditarik${activeDetail}`);
          }
          if (updatedActiveCount > 0) {
            messageParts.push(`${updatedActiveCount} status pelanggan diperbarui jadi aktif`);
          }
          if (salesUpdatedCount > 0) {
            messageParts.push(`${salesUpdatedCount} nama sales diperbarui`);
          }
          if (dismantleUpdatedCount > 0) {
            messageParts.push(`${dismantleUpdatedCount} WO Dismantle (Sedang Diambil) diperbarui`);
          }
          if (ontUpdatedCount > 0) {
            const snDetail = ontSnUpdatedCount > 0 ? ` (${ontSnUpdatedCount} SN ONT diperbarui)` : '';
            messageParts.push(`${ontUpdatedCount} riwayat ganti ONT${snDetail}`);
          }
          if (bastCount > 0) {
            messageParts.push(`${bastCount} BAST Aktivasi`);
          }

          let finalMsg = '';
          if (messageParts.length > 0) {
            finalMsg = `Sinkronisasi Selesai! ${messageParts.join(' & ')} dari Web Partner.`;
          } else {
            finalMsg = 'Sinkronisasi selesai! Seluruh data pelanggan, nama sales, WO Dismantle, & BAST Web Partner sudah up-to-date.';
          }

          setSalesSyncToast({
            show: true,
            type: 'success',
            message: finalMsg
          });
          setTimeout(() => setSalesSyncToast(prev => prev.type === 'success' ? { ...prev, show: false } : prev), 5000);
        }).catch(err => {
          console.warn('[SYNC ERROR]:', err);
          setSalesSyncToast({
            show: true,
            type: 'error',
            message: `Sinkronisasi selesai dengan catatan (Gagal: ${err.message || err})`
          });
          setTimeout(() => setSalesSyncToast(prev => prev.type === 'error' ? { ...prev, show: false } : prev), 4000);
        }).finally(() => {
          setIsBackgroundSyncing(false);
        });
      }

      // Selalu tarik data visit terbaru dari Supabase di latar belakang agar tidak terkunci cache 24 jam
      fetchAllSupabaseData('log_visit', '*', 'id').then(supabaseVisit => {
        if (supabaseVisit && supabaseVisit.length > 0) {
          const freshVisit = deduplicateVisitData(supabaseVisit.map(parseSupabaseVisitDocument));
          setCachedData('otas_visit_cache_v5', freshVisit);
          setData(prev => ({
            ...prev,
            visitData: freshVisit
          }));
        }
      }).catch(err => console.warn('Background Supabase Visit fetch fail:', err));

      // Selalu tarik data ODP terbaru dari Supabase di latar belakang agar tidak terkunci cache 24 jam
      fetchAllSupabaseData('odp', 'id,label,latitude,longitude,port_terpakai,tahap_pembangunan,kapasitas,kode_odp,kode_odc,stasiun', 'label').then(supabaseOdp => {
        if (supabaseOdp && supabaseOdp.length > 0) {
          const rawParsed = supabaseOdp.map(parseSupabaseOdpDocument);
          const uniq = new Map();
          rawParsed.forEach(o => {
            const k = cleanOdpStr(o.kodeOdp || o.label);
            if (k && !uniq.has(k)) uniq.set(k, o);
          });
          const freshOdp = Array.from(uniq.values());
          setCachedData('otas_odp_cache_v5', freshOdp);
          setData(prev => ({
            ...prev,
            odpData: freshOdp
          }));
        }
      }).catch(err => console.warn('Background Supabase ODP fetch fail:', err));

      // 2. Finalisasi state murni dari Supabase secara instan
      setData(prev => {
        const currentPelanggan = (parsedPelanggan && parsedPelanggan.length > 0)
          ? parsedPelanggan
          : prev.pelangganData;
        return {
          ...prev,
          stationData: (cachedStation && cachedStation.length > 0) ? cachedStation : prev.stationData,
          detailPoData: (cachedDetailPo && cachedDetailPo.length > 0) ? cachedDetailPo : prev.detailPoData,
          visitData: cachedVisit || prev.visitData,
          teknisiData: (cachedTeknisi && cachedTeknisi.length > 0) ? cachedTeknisi : prev.teknisiData,
          dataKendalaSheet: (currentPelanggan || []).filter(p => getGlobalStatusStr(p) === 'KENDALA'),
          pelangganData: currentPelanggan,
          odpData: parsedOdp || prev.odpData
        };
      });
      setLastSyncedTime(new Date());
      setIsLoading(false);
      setIsBackgroundSyncing(false);

    } catch (err) {
      console.error(err);
      setFetchError(err.message || "Terjadi kesalahan saat menghubungi database.");
      setIsLoading(false);
      setIsBackgroundSyncing(false);
    }
  };

  const fetchDataRef = useRef(fetchData);
  fetchDataRef.current = fetchData;
  const handleDashboardRefresh = useCallback(() => fetchDataRef.current(true), []);

  // --- SINKRONISASI SENYAP DI LATAR BELAKANG (TERKONSOLIDASI 1x UPDATE AGAR BEBAS LAG) ---
  const fetchDataSilent = async () => {
    try {
      const [stationRes, poRes, petugasRes, visitRes, woRes] = await Promise.allSettled([
        fetchAllSupabaseData('starlite_station_counts', '*', 'stasiun'),
        fetchAllSupabaseData('po_release', '*', 'id'),
        fetchAllSupabaseData('petugas', '*', 'nama').catch(() => fetchAllSupabaseData('list_petugas', '*', 'full_name')),
        fetchAllSupabaseData('log_visit', '*', 'id'),
        fetchAllSupabaseData('log_wo_dispatch', '*', 'id')
      ]);

      const updates = {};

      if (stationRes.status === 'fulfilled' && stationRes.value && stationRes.value.length > 0) {
        const freshStation = stationRes.value.map(s => ({
          stasiun: toProperCase(s.stasiun || ''),
          sektor: s.sektor || '',
          activeCount: Number(s.active_count || 0),
          kodeStasiun: s.kode_stasiun || '',
          lastSyncedAt: s.last_synced_at || null
        }));
        scheduleCachedData('otas_station_cache', freshStation);
        updates.stationData = freshStation;
      }

      if (poRes.status === 'fulfilled' && poRes.value && poRes.value.length > 0) {
        const parsedSupabasePo = poRes.value.map(parseSupabasePoRelease);
        scheduleCachedData('otas_po_release_cache', parsedSupabasePo);
        scheduleCachedData('otas_detail_po_cache', parsedSupabasePo);
        updates.detailPoData = parsedSupabasePo;
      }

      if (petugasRes.status === 'fulfilled' && petugasRes.value && petugasRes.value.length > 0) {
        const updatedPetugas = petugasRes.value.map(parseSupabasePetugasDocument);
        scheduleCachedData('otas_teknisi_cache', updatedPetugas);
        updates.teknisiData = updatedPetugas;
      }

      if (visitRes.status === 'fulfilled' && visitRes.value && visitRes.value.length > 0) {
        const freshVisit = deduplicateVisitData(visitRes.value.map(parseSupabaseVisitDocument));
        scheduleCachedData('otas_visit_cache_v5', freshVisit);
        updates.visitData = freshVisit;
      }

      if (woRes.status === 'fulfilled' && woRes.value) {
        scheduleCachedData('otas_wo_dispatch_cache', woRes.value);
        updates.woDispatchData = woRes.value;
      }

      if (Object.keys(updates).length > 0) {
        setData(prev => ({ ...prev, ...updates }));
      }
      setLastSyncedTime(new Date());
    } catch (err) {
      console.error("Silent background sync failed:", err);
    }
  };

  const fetchDataSilentRef = useRef(fetchDataSilent);
  fetchDataSilentRef.current = fetchDataSilent;
  const handleDashboardRefreshSilent = useCallback(() => fetchDataSilentRef.current(), []);

  useEffect(() => {
    try {
      const APP_CACHE_VER = '2.14.6';
      if (localStorage.getItem('otas_app_build_ver') !== APP_CACHE_VER) {
        setCachedData('otas_visit_cache_v5', null);
        setCachedData('otas_odp_cache_v5', null);
        localStorage.setItem('otas_app_build_ver', APP_CACHE_VER);
      }
    } catch (_e) { }
    fetchData();

    // Flush batch event realtime data_pelanggan setiap 600ms (O(1) lookup, bebas freeze saat sync massal)
    const flushPelangganEvents = () => {
      pelangganFlushTimerRef.current = null;
      const events = pelangganEventQueueRef.current.splice(0);
      if (events.length === 0) return;

      let hasActivationChange = false;

      setData(prev => {
        const currentList = prev.pelangganData || [];
        const nextList = [...currentList];
        const indexMap = new Map();
        for (let i = 0; i < nextList.length; i++) {
          const key = String(nextList[i].idPelanggan || '').trim().toUpperCase();
          if (key) indexMap.set(key, i);
        }

        for (let e = 0; e < events.length; e++) {
          const payload = events[e];
          if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
            const updatedItem = parseSupabaseDocument(payload.new);
            const idKey = String(updatedItem.idPelanggan || '').trim().toUpperCase();
            if (!idKey) continue;

            const idx = indexMap.get(idKey);
            if (idx !== undefined) {
              nextList[idx] = { ...nextList[idx], ...updatedItem };
            } else {
              nextList.unshift(updatedItem);
              // Perbarui indexMap hanya jika ada sisipan baru di awal
              indexMap.clear();
              for (let j = 0; j < nextList.length; j++) {
                const k = String(nextList[j].idPelanggan || '').trim().toUpperCase();
                if (k) indexMap.set(k, j);
              }
            }

            const aktStatus = String(payload.new?.status_aktivasi || payload.new?.aktivasi || '').toLowerCase();
            if (aktStatus.includes('sudah') || aktStatus === 'aktif') {
              hasActivationChange = true;
            }
          } else if (payload.eventType === 'DELETE') {
            const deletedKey = String(payload.old?.id_pelanggan || '').trim().toUpperCase();
            const idx = indexMap.get(deletedKey);
            if (idx !== undefined) {
              nextList.splice(idx, 1);
              indexMap.clear();
              for (let j = 0; j < nextList.length; j++) {
                const k = String(nextList[j].idPelanggan || '').trim().toUpperCase();
                if (k) indexMap.set(k, j);
              }
            }
          }
        }

        scheduleCachedData('otas_pelanggan_cache_v15', nextList, 3500);
        return {
          ...prev,
          pelangganData: nextList
        };
      });

      if (hasActivationChange) {
        if (bastRealtimeDebounceRef.current) clearTimeout(bastRealtimeDebounceRef.current);
        bastRealtimeDebounceRef.current = setTimeout(() => {
          loadPartnerBast(true, true);
        }, 3000);
      }
    };

    // Setup Supabase Real-Time Listener untuk data_pelanggan (dengan batching)
    const pelangganChannel = supabase
      .channel('schema-pelanggan-changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'data_pelanggan'
        },
        (payload) => {
          pelangganEventQueueRef.current.push(payload);
          if (!pelangganFlushTimerRef.current) {
            pelangganFlushTimerRef.current = setTimeout(flushPelangganEvents, 600);
          }
        }
      )
      .subscribe();

    // Setup Supabase Real-Time Listener untuk log_visit
    const visitChannel = supabase
      .channel('schema-visit-changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'log_visit'
        },
        (payload) => {
          setData(prev => {
            let newVisitData = [...(prev.visitData || [])];

            if (payload.eventType === 'INSERT') {
              const item = parseSupabaseVisitDocument(payload.new);
              const existingIdx = newVisitData.findIndex(v =>
                (v.id && item.id && v.id === item.id) ||
                (v.idPelanggan === item.idPelanggan && v.timestamp === item.timestamp) ||
                (!v.id && v.idPelanggan === item.idPelanggan)
              );
              if (existingIdx !== -1) {
                newVisitData[existingIdx] = { ...newVisitData[existingIdx], ...item };
              } else {
                newVisitData.unshift(item);
              }
            } else if (payload.eventType === 'UPDATE') {
              const item = parseSupabaseVisitDocument(payload.new);
              const idx = newVisitData.findIndex(v =>
                (v.id && item.id && v.id === item.id) ||
                (v.idPelanggan === item.idPelanggan && v.timestamp === item.timestamp) ||
                (v.idPelanggan === item.idPelanggan)
              );
              if (idx !== -1) {
                newVisitData[idx] = { ...newVisitData[idx], ...item };
              } else {
                newVisitData.unshift(item);
              }
            } else if (payload.eventType === 'DELETE') {
              const deletedId = payload.old?.id;
              newVisitData = newVisitData.filter(v => v.id !== deletedId);
            }

            const cleanVisitData = deduplicateVisitData(newVisitData);
            scheduleCachedData('otas_visit_cache_v5', cleanVisitData);
            return {
              ...prev,
              visitData: cleanVisitData
            };
          });
        }
      )
      .subscribe();

    // Setup Supabase Real-Time Listener untuk odp
    const odpChannel = supabase
      .channel('schema-odp-changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'odp'
        },
        (payload) => {
          setData(prev => {
            let newOdpData = [...(prev.odpData || [])];
            if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
              const updatedOdp = parseSupabaseOdpDocument(payload.new);
              const idx = newOdpData.findIndex(o => {
                if (o.id && updatedOdp.id && String(o.id) === String(updatedOdp.id)) return true;
                const oKey = cleanOdpStr(o.kodeOdp || o.label || o.kode_odp);
                const uKey = cleanOdpStr(updatedOdp.kodeOdp || updatedOdp.label || updatedOdp.kode_odp);
                return Boolean(oKey && uKey && oKey === uKey);
              });
              if (idx !== -1) {
                newOdpData[idx] = { ...newOdpData[idx], ...updatedOdp };
              } else {
                newOdpData.unshift(updatedOdp);
              }
            } else if (payload.eventType === 'DELETE') {
              const deletedId = payload.old?.id;
              const deletedKey = cleanOdpStr(payload.old?.kode_odp || payload.old?.label);
              newOdpData = newOdpData.filter(o => {
                if (deletedId && o.id && String(o.id) === String(deletedId)) return false;
                if (deletedKey && cleanOdpStr(o.kodeOdp || o.label || o.kode_odp) === deletedKey) return false;
                return true;
              });
            }
            scheduleCachedData('otas_odp_cache_v5', newOdpData);
            return {
              ...prev,
              odpData: newOdpData
            };
          });
        }
      )
      .subscribe();

    // Setup Supabase Real-Time Listener untuk po_release
    const poChannel = supabase
      .channel('schema-po-changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'po_release'
        },
        (payload) => {
          setData(prev => {
            let newDetailPo = [...(prev.detailPoData || [])];
            if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
              const updatedPo = parseSupabasePoRelease(payload.new);
              const idx = newDetailPo.findIndex(p => (p.id && updatedPo.id && String(p.id) === String(updatedPo.id)) || (p.noPoRelease === updatedPo.noPoRelease && p.stasiun === updatedPo.stasiun));
              if (idx !== -1) {
                newDetailPo[idx] = { ...newDetailPo[idx], ...updatedPo };
              } else {
                newDetailPo.push(updatedPo);
              }
            } else if (payload.eventType === 'DELETE') {
              const deletedId = payload.old?.id;
              newDetailPo = newDetailPo.filter(p => p.id !== deletedId);
            }
            scheduleCachedData('otas_po_release_cache', newDetailPo);
            scheduleCachedData('otas_detail_po_cache', newDetailPo);
            return {
              ...prev,
              detailPoData: newDetailPo
            };
          });
        }
      )
      .subscribe();
    // Setup Supabase Real-Time Listener untuk petugas
    const petugasChannel = supabase
      .channel('schema-petugas-changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'petugas'
        },
        (payload) => {
          setData(prev => {
            let newPetugasList = [...(prev.teknisiData || [])];
            if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
              const updatedP = parseSupabasePetugasDocument(payload.new);
              const idx = newPetugasList.findIndex(p => (p.id && updatedP.id && String(p.id) === String(updatedP.id)) || (p.nama && updatedP.nama && p.nama.toLowerCase() === updatedP.nama.toLowerCase()));
              if (idx !== -1) {
                newPetugasList[idx] = { ...newPetugasList[idx], ...updatedP };
              } else {
                newPetugasList.push(updatedP);
              }
            } else if (payload.eventType === 'DELETE') {
              const deletedId = payload.old?.id;
              newPetugasList = newPetugasList.filter(p => p.id !== deletedId);
            }
            scheduleCachedData('otas_teknisi_cache', newPetugasList);
            return {
              ...prev,
              teknisiData: newPetugasList
            };
          });
        }
      )
      .subscribe();

    // Setup Supabase Real-Time Listener untuk log_wo_dispatch (Monitoring Harian WO Teknisi)
    const woDispatchChannel = supabase
      .channel('schema-wo-dispatch-changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'log_wo_dispatch'
        },
        (payload) => {
          setData(prev => {
            let newWoList = [...(prev.woDispatchData || [])];
            if (payload.eventType === 'INSERT') {
              const item = payload.new;
              const exists = newWoList.some(w => w.id === item.id);
              if (!exists) newWoList.unshift(item);
            } else if (payload.eventType === 'UPDATE') {
              const item = payload.new;
              const idx = newWoList.findIndex(w => w.id === item.id);
              if (idx !== -1) newWoList[idx] = { ...newWoList[idx], ...item };
              else newWoList.unshift(item);
            } else if (payload.eventType === 'DELETE') {
              const deletedId = payload.old?.id;
              newWoList = newWoList.filter(w => w.id !== deletedId);
            }
            scheduleCachedData('otas_wo_dispatch_cache', newWoList);
            return {
              ...prev,
              woDispatchData: newWoList
            };
          });
        }
      )
      .subscribe();

    // Setup interval sinkronisasi otomatis setiap 2 menit untuk sisa data non-pelanggan (dilewati saat tab tidak aktif)
    const interval = setInterval(() => {
      if (!document.hidden) {
        fetchDataSilent();
      }
    }, 120000);

    return () => {
      if (pelangganFlushTimerRef.current) clearTimeout(pelangganFlushTimerRef.current);
      supabase.removeChannel(pelangganChannel);
      supabase.removeChannel(visitChannel);
      supabase.removeChannel(odpChannel);
      supabase.removeChannel(poChannel);
      supabase.removeChannel(petugasChannel);
      supabase.removeChannel(woDispatchChannel);
      clearInterval(interval);
    };
  }, []);

  return (
    // PERBAIKAN: Menggunakan "fixed inset-0" agar wadah menancap kaku ke 4 sisi layar HP!
    // Ini akan menghilangkan ruang putih kosong di bagian bawah HP selamanya.
    <div className="fixed inset-0 flex overflow-hidden bg-slate-50 text-slate-800 w-full h-full">

      {/* TOP SLIM PROGRESS BAR SAAT MEMUAT / MENYINKRON DATA */}
      {(isLoading || isBackgroundSyncing) && (
        <div className="fixed top-0 left-0 right-0 z-[100] h-1 bg-gradient-to-r from-blue-500 via-cyan-400 to-indigo-500 animate-pulse shadow-sm"></div>
      )}

      {/* OVERLAY HITAM REDUP UNTUK HP (RINGAN & PERFORMA TINGGI) */}
      <div
        className={`fixed inset-0 bg-slate-950/70 z-[1000] lg:hidden transition-opacity duration-200 ${isSidebarOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
        onClick={() => setIsSidebarOpen(false)}
      ></div>

      {/* SIDEBAR: Memanjang penuh dari atas ke bawah (inset-y-0) */}
      <aside className={`bg-[#1B3A8A] text-white border-r border-[#172F73] transition-transform lg:transition-[transform,width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform flex flex-col z-[1010] shadow-lg lg:shadow-none fixed inset-y-0 left-0 lg:relative w-64 ${isSidebarOpen ? 'translate-x-0 lg:w-64' : '-translate-x-full lg:translate-x-0 lg:w-20'}`}>
        <div className={`flex items-center h-14 sm:h-16 border-b border-white/10 shrink-0 transition-colors duration-300 ${isSidebarOpen ? 'px-4 justify-between' : 'justify-center px-2'}`}>
          {isSidebarOpen ? (
            <>
              <div className="flex items-center min-w-0">
                <img
                  src="/desnarum.png"
                  alt="OpsTracker"
                  className="h-8 sm:h-[33px] w-auto max-w-[165px] object-contain select-none"
                />
              </div>
              <button
                onClick={() => setIsSidebarOpen(false)}
                className="p-1.5 text-blue-200 hover:text-white hover:bg-white/10 rounded-lg transition-colors duration-200 hidden lg:block cursor-pointer"
                title="Perkecil Sidebar"
              >
                <Icon name="menu" size={19} />
              </button>
              <button
                onClick={() => setIsSidebarOpen(false)}
                className="p-1.5 text-blue-200 hover:text-white hover:bg-white/10 rounded-lg transition-colors duration-200 lg:hidden cursor-pointer"
                title="Tutup Menu"
              >
                <Icon name="x" size={19} />
              </button>
            </>
          ) : (
            <button
              onClick={() => setIsSidebarOpen(true)}
              className="p-2 text-blue-200 hover:text-white hover:bg-white/10 rounded-xl transition-colors duration-200 hidden lg:flex items-center justify-center cursor-pointer"
              title="Perluas Sidebar"
            >
              <Icon name="menu" size={20} />
            </button>
          )}
        </div>

        <nav className="flex-1 py-3 space-y-1 px-3 overflow-y-auto overscroll-contain custom-scrollbar">
          <div className={`text-xs font-semibold text-blue-200/60 uppercase tracking-wider mb-2 px-3 ${!isSidebarOpen && 'lg:hidden'}`}>
            Menu Utama
          </div>

          {[
            { id: 'dashboard', icon: 'layout-dashboard', label: 'Dashboard' },
            { id: 'performansi', icon: 'bar-chart-2', label: 'Performansi' },
            { id: 'overview', icon: 'line-chart', label: 'Overview' },
            { id: 'database', icon: 'database', label: 'Data Pelanggan' },
            { id: 'work-order', icon: 'clipboard-check', label: 'Data Work Order' },
            { id: 'peta-pelanggan', icon: 'map-pin', label: 'Peta Pelanggan' },
            { id: 'okupansi', icon: 'server', label: 'Data Okupansi' },
            { id: 'gangguan', icon: 'headset', label: 'Data Gangguan' },
            { id: 'gamas', icon: 'activity', label: 'Monitoring Gamas' },
            { id: 'team', icon: 'users', label: 'Monitoring Tim' },
            { id: 'coverage', icon: 'map', label: 'ODP Coverage' },
            { id: 'aidece', icon: 'globe', label: 'AI.DECE Portal' },
            { id: 'pre-register', icon: 'user-plus', label: 'Pre-Register' },
            ...(userRole === 'admin' ? [{ id: 'user-management', icon: 'shield-check', label: 'Management User' }] : []),
          ].map(item => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setInitialDatabaseStatusFilter('');
                  setInitialDatabaseStationFilter('');
                  if (window.innerWidth < 1024) setIsSidebarOpen(false);
                }}
                className={`w-full flex items-center py-2.5 px-3 rounded-lg transition-[background-color,color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group relative cursor-pointer ${!isSidebarOpen ? 'lg:justify-center lg:px-0' : ''
                  } ${isActive
                    ? 'bg-[#2554C7] text-white font-semibold'
                    : 'text-blue-100/85 hover:text-white hover:bg-white/[0.08] font-medium'
                  }`}
                title={item.label}
              >
                <div className={`shrink-0 relative flex items-center justify-center transition-colors duration-200 ${isActive
                  ? 'text-white'
                  : 'text-blue-200/80 group-hover:text-white'
                  }`}>
                  <Icon name={item.icon} size={18} />
                  {/* Dot saat sidebar collapsed jika ada tiket gamas aktif */}
                  {!isSidebarOpen && item.id === 'gamas' && activeGamasCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5">
                      {hasUrgentGamas ? (
                        <>
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500"></span>
                        </>
                      ) : (
                        <>
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                        </>
                      )}
                    </span>
                  )}
                  {/* Dot saat sidebar collapsed jika ada tiket visit open */}
                  {!isSidebarOpen && item.id === 'gangguan' && openPartnerVisitCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500"></span>
                    </span>
                  )}
                  {/* Dot saat sidebar collapsed jika ada registrasi petugas Pending (khusus Admin) */}
                  {!isSidebarOpen && item.id === 'team' && userRole === 'admin' && pendingPetugasCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500"></span>
                    </span>
                  )}
                </div>

                <span className={`ml-3 text-sm whitespace-nowrap ${!isSidebarOpen && 'lg:hidden'}`}>
                  {item.label}
                </span>

                {/* Badge Gamas saat sidebar terbuka (hanya jika ada tiket aktif) */}
                {isSidebarOpen && item.id === 'gamas' && activeGamasCount > 0 && (
                  <span
                    className={`ml-auto flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold ${hasUrgentGamas
                      ? 'bg-rose-500 text-white'
                      : 'bg-emerald-500 text-white'
                      }`}
                    title={
                      hasUrgentGamas
                        ? `${activeGamasCount} Gangguan Massal Aktif`
                        : `${activeGamasCount} Tiket Selesai WO (Menunggu Validasi)`
                    }
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span>
                    <span>{activeGamasCount}</span>
                  </span>
                )}
                {/* Badge Tiket Visit Open saat sidebar terbuka */}
                {isSidebarOpen && item.id === 'gangguan' && openPartnerVisitCount > 0 && (
                  <span
                    className="ml-auto flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-white"
                    title={`${openPartnerVisitCount} Tiket Visit Open`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span>
                    <span>{openPartnerVisitCount}</span>
                  </span>
                )}
                {/* Badge Registrasi Petugas Pending saat sidebar terbuka (khusus Admin) */}
                {isSidebarOpen && item.id === 'team' && userRole === 'admin' && pendingPetugasCount > 0 && (
                  <span
                    className="ml-auto flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-white"
                    title={`${pendingPetugasCount} Registrasi Petugas Menunggu Persetujuan`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span>
                    <span>{pendingPetugasCount}</span>
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Teks Copyright di bawah */}
        <div className="py-3 px-3 text-xs text-blue-200/60 border-t border-white/10 text-center whitespace-nowrap shrink-0">
          {isSidebarOpen ? '\u00A9 2026 Starlite by Desnarum' : 'v2.7'}
        </div>
      </aside>

      {/* MAIN CONTENT */}
      <main className="flex-1 flex flex-col overflow-hidden bg-slate-50 relative w-full min-w-0">

        {activeTab !== 'aidece' ? (
          <header className="bg-white h-14 sm:h-16 flex items-center justify-between px-3 sm:px-6 shrink-0 z-[80] relative">
            <div className="flex items-center gap-2 sm:gap-4 min-w-0 pr-2">
              <button onClick={() => setIsSidebarOpen(true)} className="lg:hidden p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg shrink-0">
                <Icon name="menu" size={22} />
              </button>
              <h1 className="text-xs sm:text-base lg:text-lg font-bold text-slate-800 truncate">
                {activeTab === 'dashboard' && 'Operations Tracker Desnarum'}
                {activeTab === 'performansi' && 'Performansi & Aktivasi Homeconnect'}
                {activeTab === 'overview' && 'Analisis Tren & Pipeline'}
                {activeTab === 'database' && 'Database & Manajemen Pelanggan'}
                {activeTab === 'work-order' && 'Data Work Order Terkonfirmasi'}
                {activeTab === 'peta-pelanggan' && 'Visualisasi Sebaran Pelanggan'}
                {activeTab === 'okupansi' && 'Data Okupansi ODC & ODP'}
                {activeTab === 'gangguan' && 'Data Gangguan & Tiket Visit'}
                {activeTab === 'gamas' && 'Monitoring Gangguan Massal'}
                {activeTab === 'team' && 'Monitoring Performansi Tim Lapangan'}
                {activeTab === 'coverage' && 'Cek Coverage ODP'}
                {activeTab === 'aidece' && 'Customer Lookup'}
                {activeTab === 'pre-register' && 'Portal Pre-Register & Lead Pelanggan'}
                {activeTab === 'user-management' && 'Manajemen User & Hak Akses'}
              </h1>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
              {activeTab === 'dashboard' && (
                <div className="hidden lg:flex items-center bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200 hover:border-blue-400 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 transition-colors cursor-pointer">
                  <input
                    type="date"
                    value={dashboardDate}
                    onChange={(e) => setDashboardDate(e.target.value)}
                    aria-label="Pilih tanggal dashboard"
                    className="text-xs sm:text-sm font-semibold text-slate-700 bg-transparent outline-none cursor-pointer"
                  />
                </div>
              )}
              {/* Tombol Pintar Sinkronisasi & Auto-Sync (Ringkas & Simpel) */}
              <button
                type="button"
                onClick={() => fetchData(true)}
                disabled={isLoading || isBackgroundSyncing}
                className={`flex items-center h-8 sm:h-9 gap-1.5 sm:gap-2 px-2.5 sm:px-3 rounded-xl text-xs font-bold transition-all border shadow-2xs whitespace-nowrap cursor-pointer select-none active:scale-95 ${isBackgroundSyncing
                  ? 'bg-amber-50 text-amber-800 border-amber-200 cursor-wait'
                  : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200/80 hover:border-slate-300'
                  }`}
                title={`Status: Realtime Auto-Sync Aktif\nTerakhir diperbarui: ${lastSyncedTime.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} WIB\nKlik untuk sinkronisasi manual sekarang`}
              >
                {/* Status Dot Realtime */}
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className={`absolute inline-flex h-full w-full rounded-full opacity-75 ${isBackgroundSyncing ? 'bg-amber-400 animate-ping' : 'bg-emerald-400 animate-ping'
                    }`}></span>
                  <span className={`relative inline-flex rounded-full h-2 w-2 ${isBackgroundSyncing ? 'bg-amber-500' : 'bg-emerald-500'
                    }`}></span>
                </span>

                {/* Icon Refresh (Berputar saat Sync) */}
                <span className={`flex items-center justify-center shrink-0 ${(isLoading || isBackgroundSyncing) ? 'animate-spin text-blue-600' : 'text-slate-500'
                  }`}>
                  <Icon name="refresh-cw" size={13} />
                </span>

                {/* Jam Terakhir Sinkron (Ringkas Tanpa Teks Label) */}
                <span className="text-xs font-mono font-bold text-slate-600">
                  {lastSyncedTime.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                </span>
              </button>

              {/* SEPARATOR */}
              <div className="hidden sm:block h-5 w-px bg-slate-200/80 mx-0.5" />

              {/* PROFIL USER HEADER & DROPDOWN */}
              <div className={`relative ${isProfileOpen ? 'z-50' : ''}`} ref={profileDropdownRef}>
                <button
                  type="button"
                  onClick={() => setIsProfileOpen(prev => !prev)}
                  className={`flex items-center gap-2 h-8 sm:h-9 pl-1.5 pr-2.5 py-1 rounded-xl border transition-all cursor-pointer select-none ${isProfileOpen
                    ? 'bg-blue-50/80 border-blue-300 ring-2 ring-blue-500/20 shadow-xs'
                    : 'bg-white border-slate-200/80 hover:bg-slate-50 hover:border-slate-300 shadow-2xs'
                    }`}
                  title={`Profil: ${userDisplayName} (@${userUsername})`}
                >
                  {/* Kiri: Avatar Inisial */}
                  <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-gradient-to-tr from-blue-700 via-blue-600 to-indigo-600 text-white font-extrabold text-[10px] sm:text-[11px] flex items-center justify-center shadow-xs shrink-0 tracking-tight">
                    {getUserInitials(userDisplayName, userUsername)}
                  </div>

                  {/* Kanan: Nama Lengkap Saja */}
                  <span className="hidden sm:inline-block text-xs font-bold text-slate-800 truncate max-w-[120px] md:max-w-[150px]">
                    {userDisplayName}
                  </span>

                  {/* Chevron Icon */}
                  <Icon
                    name="chevron-down"
                    size={13}
                    className={`text-slate-400 transition-transform duration-200 shrink-0 ${isProfileOpen ? 'rotate-180 text-blue-600' : ''}`}
                  />
                </button>

                {/* MENU DROPDOWN PROFIL (Slide-Up di Mobile, Dropdown di Desktop) */}
                {(() => {
                  const isMobileScreen = typeof window !== 'undefined' && window.innerWidth < 640;
                  if (!isProfileOpen && !isMobileScreen) return null;

                  const profileMenuContent = (
                    <>
                    {/* Header Profil */}
                    <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                      <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-blue-700 via-blue-600 to-indigo-600 text-white font-black text-base flex items-center justify-center shadow-md shadow-blue-500/20 shrink-0">
                        {getUserInitials(userDisplayName, userUsername)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="text-sm font-bold text-slate-900 truncate leading-snug" title={userDisplayName}>
                          {userDisplayName}
                        </h4>
                        <p className="text-xs text-slate-500 font-mono font-medium truncate">
                          @{userUsername}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsProfileOpen(false)}
                        className="sm:hidden p-2 rounded-xl bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-700 transition-colors shrink-0 cursor-pointer"
                        title="Tutup"
                      >
                        <Icon name="x" size={16} />
                      </button>
                    </div>

                    {/* Detail Profil: Status, Role, Sektor, Stasiun */}
                    <div className="py-3 space-y-2 text-xs border-b border-slate-100">
                      {/* 1. Status */}
                      <div className="flex items-center justify-between p-2 rounded-xl bg-slate-50/70 border border-slate-100/80">
                        <span className="text-[11px] font-medium text-slate-500">Status</span>
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                          Aktif
                        </span>
                      </div>

                      {/* 2. Role */}
                      <div className="flex items-center justify-between p-2 rounded-xl bg-slate-50/70 border border-slate-100/80">
                        <span className="text-[11px] font-medium text-slate-500">Role</span>
                        <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md border ${getRoleBadgeClass(userRole)}`}>
                          {formatRoleLabel(userRole)}
                        </span>
                      </div>

                      {/* 3. Sektor */}
                      <div className="flex items-center justify-between p-2 rounded-xl bg-slate-50/70 border border-slate-100/80">
                        <span className="text-[11px] font-medium text-slate-500">Sektor</span>
                        <span className="text-[11px] font-bold text-slate-800 text-right truncate">
                          {userSektor && userSektor !== 'Semua' ? (userSektor.startsWith('Sektor') ? userSektor : `Sektor ${userSektor}`) : 'Semua Sektor'}
                        </span>
                      </div>

                      {/* 4. Stasiun */}
                      <div className="flex items-center justify-between p-2 rounded-xl bg-slate-50/70 border border-slate-100/80">
                        <span className="text-[11px] font-medium text-slate-500">Stasiun</span>
                        <span className="text-[11px] font-bold text-slate-800 text-right truncate">
                          {userStasiun || 'Semua Stasiun'}
                        </span>
                      </div>

                      {/* Quick link ke Management User HANYA jika role admin */}
                      {userRole === 'admin' && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab('user-management');
                            setIsProfileOpen(false);
                          }}
                          className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-indigo-50/70 hover:border-indigo-200 border border-transparent text-indigo-700 transition-colors cursor-pointer group mt-1"
                        >
                          <div className="flex items-center gap-2">
                            <Icon name="shield-check" size={14} className="text-indigo-600 group-hover:scale-110 transition-transform" />
                            <span className="font-semibold text-[11px]">Kelola Pengguna Sistem</span>
                          </div>
                          <Icon name="chevron-right" size={13} className="text-indigo-400 group-hover:translate-x-0.5 transition-transform" />
                        </button>
                      )}
                    </div>

                    {/* Tombol Logout */}
                    <div className="pt-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setIsProfileOpen(false);
                          setShowLogoutConfirm(true);
                        }}
                        className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-rose-50/80 hover:bg-rose-100 border border-rose-200/80 text-rose-700 font-bold text-xs transition-all cursor-pointer group active:scale-[0.98]"
                      >
                        <div className="flex items-center gap-2">
                          <Icon name="log-out" size={14} className="text-rose-600 group-hover:-translate-x-0.5 transition-transform" />
                          <span>Keluar dari Akun</span>
                        </div>
                        <Icon name="arrow-right" size={13} className="text-rose-400 group-hover:translate-x-0.5 transition-transform" />
                      </button>
                    </div>
                    </>
                  );

                  if (isMobileScreen) {
                    return (
                      <MobileBottomSheet
                        isOpen={isProfileOpen}
                        onClose={() => setIsProfileOpen(false)}
                        mobileHeightClass="h-auto max-h-[85dvh]"
                        borderClass="border-slate-200"
                        zIndexClass="z-[10000]"
                      >
                        <div className="p-4">
                          {profileMenuContent}
                        </div>
                      </MobileBottomSheet>
                    );
                  }

                  return (
                    <div className="absolute right-0 top-full mt-2 w-80 bg-white rounded-2xl shadow-2xl border border-slate-200/90 p-4 z-[100] animate-in fade-in zoom-in-95 duration-150">
                      {profileMenuContent}
                    </div>
                  );
                })()}
              </div>
            </div>
          </header>
        ) : (
          <div className="lg:hidden absolute top-4 left-4 z-[60]">
            <button onClick={() => setIsSidebarOpen(true)} className="p-2 bg-[#1e3a8a] text-white shadow-xl rounded-xl border border-blue-700/50 flex items-center justify-center">
              <Icon name="menu" size={24} />
            </button>
          </div>
        )}

        {/* MODAL KONFIRMASI KELUAR / LOGOUT */}
        <MobileBottomSheet
          isOpen={showLogoutConfirm}
          onClose={() => setShowLogoutConfirm(false)}
          maxWidthClass="max-w-sm sm:max-w-md"
          mobileHeightClass="h-auto max-h-[85dvh]"
          borderClass="border-slate-200"
          zIndexClass="z-[10000]"
        >
          <div className="p-6 text-center">
              {/* Header Icon */}
              <div className="w-14 h-14 rounded-2xl bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-4 shadow-2xs">
                <Icon name="log-out" size={26} className="text-rose-600" />
              </div>

              {/* Title & Description */}
              <h3 className="text-lg font-extrabold text-slate-800 tracking-tight">
                Konfirmasi Keluar Akun
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 mt-1.5 leading-relaxed">
                Apakah Anda yakin ingin keluar dari sesi kerja sistem ini?
              </p>

              {/* Action Buttons */}
              <div className="flex items-center gap-2.5 pt-4">
                <button
                  type="button"
                  onClick={() => setShowLogoutConfirm(false)}
                  className="flex-1 py-2.5 px-4 rounded-xl border border-slate-200 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs sm:text-sm transition-all cursor-pointer active:scale-95"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowLogoutConfirm(false);
                    if (onLogout) onLogout();
                  }}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs sm:text-sm shadow-md shadow-rose-600/25 transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95"
                >
                  <Icon name="log-out" size={15} />
                  <span>Ya, Keluar</span>
                </button>
              </div>
          </div>
        </MobileBottomSheet>

        {/* WADAH UTAMA KONTEN */}
        <div className={`flex-1 w-full ${activeTab === 'aidece' ? 'p-0 overflow-hidden flex flex-col' : (activeTab === 'peta-pelanggan' || activeTab === 'database' || activeTab === 'work-order') ? 'p-2 sm:p-3 md:p-4 overflow-hidden flex flex-col h-full' : 'overflow-auto p-2.5 sm:p-4 md:p-6 pb-20 sm:pb-16'}`}>
          {fetchError && !isLoading && (
            <div className="max-w-7xl mx-auto mb-6 p-4 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl flex items-start shadow-sm animate-in slide-in-from-top-4">
              <Icon name="alert-circle" className="mr-3 shrink-0 mt-0.5 text-rose-500" size={20} />
              <div>
                <h3 className="font-bold text-sm">Proses Sinkronisasi Terganggu</h3>
                <p className="text-xs mt-1 leading-relaxed">{fetchError}</p>
              </div>
            </div>
          )}

          <div className={`w-full ${(activeTab === 'peta-pelanggan' || activeTab === 'database' || activeTab === 'work-order') ? 'flex-1 flex flex-col h-full min-h-0' : 'min-h-full'}`}>
            {(visitedTabs.has('dashboard') || visitedTabs.has('performansi')) && (
              <div className={(activeTab === 'dashboard' || activeTab === 'performansi') ? 'w-full' : 'hidden'}>
                <DashboardView
                  data={data}
                  isSyncing={isLoading}
                  onRefresh={handleDashboardRefresh}
                  onRefreshSilent={handleDashboardRefreshSilent}
                  viewMode={activeTab}
                  partnerBastData={partnerBastData}
                  isBastLoading={isBastLoading}
                  bastLastSync={bastLastSync}
                  onRefreshBast={loadPartnerBast}
                  selectedDate={dashboardDate}
                  onDateChange={setDashboardDate}
                />
              </div>
            )}
            {visitedTabs.has('overview') && (
              <div className={activeTab === 'overview' ? 'w-full' : 'hidden'}>
                <OverviewView
                  data={data}
                  onGoToDatabase={(statusFilter, stationFilter = '') => {
                    setInitialDatabaseStatusFilter(statusFilter);
                    setInitialDatabaseStationFilter(stationFilter);
                    setActiveTab('database');
                  }}
                />
              </div>
            )}
            {visitedTabs.has('database') && (
              <div className={activeTab === 'database' ? 'w-full flex-1 flex flex-col h-full min-h-0' : 'hidden'}>
                <DatabaseView
                  pelangganData={data.pelangganData}
                  visitData={data.visitData}
                  petugasList={data.teknisiData}
                  odpData={data.odpData}
                  woDispatchData={data.woDispatchData}
                  poReleaseData={data.detailPoData}
                  isLoading={isLoading || (isBackgroundSyncing && (!data.pelangganData || data.pelangganData.length === 0))}
                  onRefresh={() => fetchData(true)}
                  onGoToCoverage={handleGoToCoverage}
                  onGoToHistory={handleGoToHistory}
                  onLocalPelangganUpdate={handleLocalPelangganUpdate}
                  onLocalVisitUpdate={handleLocalVisitAction}
                  onLocalPelangganDelete={handleLocalPelangganDelete}
                  onLocalWoDispatchAdd={handleLocalWoDispatchAdd}
                  onLocalWoDispatchDelete={handleLocalWoDispatchDelete}
                  initialStatusFilter={initialDatabaseStatusFilter}
                  initialStationFilter={initialDatabaseStationFilter}
                  currentUser={currentUser}
                />
              </div>
            )}
            {visitedTabs.has('work-order') && (
              <div className={activeTab === 'work-order' ? 'w-full flex-1 flex flex-col h-full min-h-0' : 'hidden'}>
                <WorkOrderView
                  pelangganData={data.pelangganData}
                  woDispatchData={data.woDispatchData}
                  odpData={data.odpData}
                  petugasList={data.teknisiData}
                  isLoading={isLoading || (isBackgroundSyncing && (!data.pelangganData || data.pelangganData.length === 0))}
                  onRefresh={() => fetchData(true)}
                  onGoToCoverage={handleGoToCoverage}
                  onLocalPelangganUpdate={handleLocalPelangganUpdate}
                  onLocalWoDispatchAdd={handleLocalWoDispatchAdd}
                  onLocalWoDispatchDelete={handleLocalWoDispatchDelete}
                  currentUser={currentUser}
                />
              </div>
            )}
            {visitedTabs.has('peta-pelanggan') && (
              <div className={activeTab === 'peta-pelanggan' ? 'w-full flex-1 flex flex-col h-full min-h-0' : 'hidden'}>
                <CustomerMapView data={data} currentUser={currentUser} />
              </div>
            )}
            {visitedTabs.has('okupansi') && (
              <div className={activeTab === 'okupansi' ? 'w-full' : 'hidden'}>
                <OkupansiView data={data} setData={setData} />
              </div>
            )}
            {visitedTabs.has('gangguan') && (
              <div className={activeTab === 'gangguan' ? 'w-full' : 'hidden'}>
                <DataGangguanView
                  visitData={data.visitData}
                  pelangganData={data.pelangganData}
                  petugasList={data.teknisiData}
                  woDispatchData={data.woDispatchData}
                  onRefresh={() => fetchData(true)}
                  onLocalVisitUpdate={handleLocalVisitAction}
                  onPartnerVisitRefresh={refreshOpenPartnerVisits}
                  onLocalWoDispatchAdd={handleLocalWoDispatchAdd}
                  onLocalWoDispatchUpdate={handleLocalWoDispatchUpdate}
                  onLocalWoDispatchDelete={handleLocalWoDispatchDelete}
                />
              </div>
            )}
            {visitedTabs.has('gamas') && (
              <div className={activeTab === 'gamas' ? 'w-full' : 'hidden'}>
                <GamasDashboardView onGamasUpdate={refreshActiveGamasCount} />
              </div>
            )}
            {visitedTabs.has('team') && (
              <div className={activeTab === 'team' ? 'w-full' : 'hidden'}>
                <TeamPerformanceView
                  teknisiList={data.teknisiData}
                  pelangganData={data.pelangganData}
                  visitData={data.visitData}
                  odpData={data.odpData}
                  woDispatchData={data.woDispatchData}
                  onLocalWoDispatchDelete={handleLocalWoDispatchDelete}
                  isLoading={isLoading || (isBackgroundSyncing && (!data.pelangganData || data.pelangganData.length === 0))}
                  isSyncing={isLoading || isBackgroundSyncing}
                  onRefresh={() => fetchData(true)}
                  onRefreshSilent={fetchDataSilent}
                  currentUser={currentUser}
                  userRole={userRole}
                  pendingPetugasCount={pendingPetugasCount}
                  onPendingPetugasCountChange={setPendingPetugasCount}
                />
              </div>
            )}
            {visitedTabs.has('coverage') && (
              <div className={activeTab === 'coverage' ? 'w-full' : 'hidden'}>
                <CoverageGISView data={data} targetCoords={coverageTarget} />
              </div>
            )}
            {visitedTabs.has('aidece') && (
              <div className={activeTab === 'aidece' ? 'w-full h-full flex flex-col' : 'hidden'}>
                <AiDeceView />
              </div>
            )}
            {visitedTabs.has('pre-register') && (
              <div className={activeTab === 'pre-register' ? 'w-full' : 'hidden'}>
                <PreRegisterPortalView
                  pelangganData={data.pelangganData}
                  odpData={data.odpData}
                  onGoToCoverage={handleGoToCoverage}
                />
              </div>
            )}
            {visitedTabs.has('user-management') && userRole === 'admin' && (
              <div className={activeTab === 'user-management' ? 'w-full' : 'hidden'}>
                <UserManagementView currentUser={currentUser} />
              </div>
            )}
            {activeTab === 'user-management' && userRole !== 'admin' && (
              <div className="w-full min-h-[60vh] flex flex-col items-center justify-center p-8 text-center bg-white rounded-3xl border border-slate-200/80 shadow-sm mt-4">
                <div className="w-16 h-16 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-500 mb-4 shadow-sm">
                  <Icon name="shield-alert" size={32} />
                </div>
                <h3 className="text-xl font-bold text-slate-800 mb-1">Akses Ditolak</h3>
                <p className="text-sm text-slate-500 max-w-md mb-6 leading-relaxed">
                  Halaman Manajemen User & Hak Akses hanya dapat diakses oleh akun dengan peran <strong className="text-slate-700">Administrator</strong>.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('dashboard')}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md transition-all flex items-center gap-2 cursor-pointer"
                >
                  <Icon name="arrow-left" size={14} />
                  Kembali ke Dashboard
                </button>
              </div>
            )}
          </div>
        </div>

        {/* POPUP INFORMASI FITUR BARU (WHAT'S NEW) */}
        {isWhatsNewOpen && (
          <WhatsNewModal
            onClose={handleCloseWhatsNew}
            onTryFeature={handleTryFeatureFromWhatsNew}
          />
        )}
      </main>

      {/* TOAST POP-UP STATUS SINKRONISASI DATA & SALES PARTNER */}
      {salesSyncToast.show && ReactDOM.createPortal(
        <div className={`fixed top-6 left-1/2 transform -translate-x-1/2 z-[9999] bg-white border rounded-full shadow-2xl px-5 py-3 flex items-center gap-3 animate-dropdown transition-all ${salesSyncToast.type === 'syncing' ? 'border-blue-200' :
          salesSyncToast.type === 'success' ? 'border-emerald-200' : 'border-rose-200'
          }`}>
          <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${salesSyncToast.type === 'syncing' ? 'bg-blue-500' :
            salesSyncToast.type === 'success' ? 'bg-emerald-500' : 'bg-rose-500'
            }`}>
            <Icon name={
              salesSyncToast.type === 'syncing' ? "refresh-cw" :
                salesSyncToast.type === 'success' ? "check" : "alert-circle"
            } className={`text-white ${salesSyncToast.type === 'syncing' ? 'animate-spin' : ''}`} size={14} />
          </div>
          <span className="text-sm font-bold text-slate-700">{salesSyncToast.message}</span>
        </div>,
        document.body
      )}

      {/* FLOATING LIVE CHAT OPSTRACKER AI */}
      <OpsAiChatWidget
        currentUser={currentUser}
        activeTab={activeTab}
        pageContext={{
          openPartnerVisitCount,
          activeGamasCount,
          hasUrgentGamas,
          selectedStationFilter: initialDatabaseStationFilter || currentUser?.stasiun || '',
          selectedStatusFilter: initialDatabaseStatusFilter || '',
          userSektor: currentUser?.sektor || ''
        }}
      />

      {/* AUTO-UPDATE NOTIFIER SAAT TAB DIBUKA */}
      <VersionUpdateNotifier />
    </div>
  );
}

// Versi Sesi Login Otentikasi (Naikkan nilai ini jika di masa depan ingin memaksa logout seluruh perangkat secara massal)
const AUTH_SESSION_VERSION = 'v2_multi_role_2026';

export default function AppWrapper() {
  const [isAuthenticated, setIsAuthenticated] = useState(() => {
    try {
      const storedVersion = localStorage.getItem('otas_session_version');
      // Jika versi sesi belum ada atau masih versi lama, bersihkan sesi lama & paksa logout massal!
      if (storedVersion !== AUTH_SESSION_VERSION) {
        localStorage.removeItem('otas_auth');
        localStorage.removeItem('otas_user');
        localStorage.setItem('otas_session_version', AUTH_SESSION_VERSION);
        return false;
      }
      return localStorage.getItem('otas_auth') === 'true';
    } catch {
      return false;
    }
  });

  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const storedVersion = localStorage.getItem('otas_session_version');
      if (storedVersion !== AUTH_SESSION_VERSION) return null;
      const stored = localStorage.getItem('otas_user');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    // Validasi akun di Supabase untuk memastikan user masih aktif, tidak dihapus, dan password tidak berubah
    if (isAuthenticated && currentUser?.username) {
      supabase
        .from('users')
        .select('id, username, role, status, password')
        .eq('username', currentUser.username)
        .maybeSingle()
        .then(({ data, error }) => {
          // Jika akun dihapus, error, nonaktif, atau password database sudah berubah
          const isPasswordMismatch = currentUser.password && data?.password && data.password !== currentUser.password;
          if (error || !data || data.status === 'inactive' || isPasswordMismatch) {
            console.warn('[AUTH] Akun tidak valid, nonaktif, atau password telah diubah. Memaksa logout otomatis...');
            setIsAuthenticated(false);
            setCurrentUser(null);
            localStorage.removeItem('otas_auth');
            localStorage.removeItem('otas_user');
          }
        })
        .catch(() => { });
    }
  }, [isAuthenticated, currentUser?.username, currentUser?.password]);

  if (!isAuthenticated) {
    return <LoginView onLogin={(user) => {
      setIsAuthenticated(true);
      setCurrentUser(user);
      localStorage.setItem('otas_session_version', AUTH_SESSION_VERSION);
      localStorage.setItem('otas_auth', 'true');
      localStorage.setItem('otas_user', JSON.stringify(user));
      logActivity({
        module: 'Autentikasi',
        action: 'LOGIN',
        description: `Pengguna @${user?.username || 'user'} (${user?.name || user?.nama_lengkap || user?.username || 'User'}) berhasil masuk ke sistem`,
        actor: user
      });
    }} />;
  }

  return <App currentUser={currentUser} onLogout={() => {
    logActivity({
      module: 'Autentikasi',
      action: 'LOGOUT',
      description: `Pengguna @${currentUser?.username || 'user'} (${currentUser?.name || currentUser?.nama_lengkap || currentUser?.username || 'User'}) keluar dari sistem`,
      actor: currentUser
    });
    setIsAuthenticated(false);
    setCurrentUser(null);
    localStorage.removeItem('otas_auth');
    localStorage.removeItem('otas_user');
  }} />;
}
